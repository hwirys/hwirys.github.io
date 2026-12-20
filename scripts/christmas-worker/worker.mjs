import { DurableObject } from 'cloudflare:workers';
import {
  API,
  EVENT_ID,
  checkDevice,
  checkEvidence,
  keyId,
  logHash,
  practiceRequest,
} from '../../public/christmas/registry.mjs';
import { blankBook, addLine, classify, validateRequest } from '../../public/christmas/ledger.mjs';
import { deviceWord } from '../../public/christmas/uniform.mjs';
import { snapshot } from '../../public/christmas/snapshot.mjs';

const headers = {
  'Cache-Control': 'private, no-store, no-transform',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};
const reply = (data, status = 200) => Response.json(data, { status, headers });
const fail = (msg, status = 400) => reply({ error: msg }, status);
const pageSize = 32;
const sampleSizes = { 202612201842: [100, 37, 101] };
const nonceKey = (token) => 'request:' + token;

async function readJson(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers.get('content-type') ?? '')) throw Error();
  const reader = req.body?.getReader();
  if (!reader) throw Error();
  const buffer = new Uint8Array(9000);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > buffer.length) {
      await reader.cancel();
      throw Error();
    }
    buffer.set(value, length);
    length += value.length;
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith(API)) return env.ASSETS.fetch(req);
    if (!['GET', 'POST'].includes(req.method)) return fail('지원하지 않는 요청입니다.', 405);
    const origin = req.headers.get('origin');
    if (origin && origin !== url.origin) return fail('등록된 사이트에서만 사용할 수 있습니다.', 403);
    const path = url.pathname.slice(API.length);
    const post = req.method === 'POST';
    let box = 'official:' + EVENT_ID,
      payload;
    if (post) {
      if (!['device', 'official', 'demo'].includes(path)) return fail('등록되지 않은 경로입니다.', 404);
      try {
        payload = await readJson(req);
        if (path === 'demo') box = 'demo:' + (await practiceRequest(payload));
      } catch {
        return fail('서명 또는 요청 형식을 확인해 주세요.');
      }
    } else if (/^demo\/[a-f0-9]{64}$/.test(path)) box = 'demo:' + path.slice(5, 53);
    else if (!/^device\/[a-f0-9]{48}$/.test(path) && path !== 'official') return fail('등록되지 않은 경로입니다.', 404);
    const stub = env.DRAW_BOOK.getByName(box);
    return stub.handle(path, post, payload ?? null, url.searchParams.get('start'));
  },
};

export class DrawBook extends DurableObject {
  async handle(path, post, data, start) {
    const store = this.ctx.storage,
      kv = store.kv;
    if (!post) {
      if (path.startsWith('demo/')) {
        const seq = Number.parseInt(path.slice(53), 16);
        const record = kv.get('run:' + seq);
        if (!record || record.id !== path.slice(5)) return fail('연습 번호를 찾을 수 없습니다.', 404);
        return reply({ ...record, started: kv.get('started'), finished: kv.get('finished') ?? 0 });
      }
      if (path.startsWith('device/')) return reply({ action: kv.get('device:' + path.slice(7))?.action ?? 'none' });
      const book = kv.get('book') ?? blankBook();
      const offset = Number(start ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > book.count) return fail('기록 위치를 확인하세요.');
      const entries = [];
      for (let i = offset; i < Math.min(offset + pageSize, book.count); i++) entries.push(kv.get('line:' + (i + 1)));
      return reply({ event: EVENT_ID, entries, count: book.count, head: book.head });
    }
    if (path === 'demo') return this.practice(data);
    if (path === 'device') {
      try {
        await checkDevice(data);
      } catch {
        return fail('진행자 서명이 다릅니다.', 403);
      }
      const slot = 'device:' + (await keyId(data.key));
      if (Math.abs(Date.now() - data.at) > 90000 || data.at <= (kv.get(slot)?.at ?? 0))
        return fail('이미 처리했거나 만료된 요청입니다.', 409);
      kv.put(slot, data);
      return reply({ action: data.action });
    }
    const slot = 'device:' + (await keyId(String(data?.key)));
    const device = kv.get(slot);
    if (!device || device.action !== 'approve') return fail('승인된 방송 기기만 예약할 수 있습니다.', 403);
    // Signature checks can yield. The final read, sequence assignment, and conditional insert must be serialized.
    let summary;
    try {
      await validateRequest(device, data, Date.now());
      summary = await checkEvidence(snapshot);
    } catch {
      return fail('서명, 발급 시각 또는 명단이 일치하지 않습니다.', 403);
    }
    if (!summary.closed) return fail('마감 집계가 공개될 때까지 공식 예약을 받지 않습니다.', 409);
    return this.ctx.blockConcurrencyWhile(async () => {
      const token = nonceKey(data.token);
      if (kv.get(slot)?.signature !== device.signature) return fail('기기 권한이 변경되었습니다.', 403);
      const already = kv.get(token);
      if (already) {
        const initial = kv.get('line:' + already);
        if (initial.intent.signature !== data.signature) return fail('다른 요청과 같은 번호입니다.', 409);
        return reply(initial);
      }
      const book = kv.get('book') ?? blankBook();
      const at = Date.now();
      if (Math.abs(at - data.at) > 90000) return fail('요청이 만료되었습니다.', 409);
      const status = await classify(book, data, at, snapshot, summary);
      const entry = { sequence: book.count + 1, previous: book.head, at, status, device, intent: data };
      entry.hash = await logHash(entry);
      store.transactionSync(() => {
        kv.put('line:' + entry.sequence, entry);
        kv.put(token, entry.sequence);
        kv.put('book', addLine(book, entry));
      });
      return reply(entry);
    });
  }

  async practice(data) {
    const sizes = sampleSizes[data.version];
    if (!sizes) return fail('연습 명단을 업데이트하세요.');
    const channel = await keyId(data.key);
    const store = this.ctx.storage,
      kv = store.kv;
    // Generate the next word on the server, inside the same transaction that records the attempt.
    return store.transactionSync(() => {
      const slot = nonceKey(data.token);
      let seq = kv.get(slot);
      const started = kv.get('started') ?? 0;
      if (!seq && data.rank !== 1) return fail('첫 번째 팀부터 시작하세요.', 409);
      if (!seq) seq = started + 1;
      const id = channel + seq.toString(16).padStart(16, '0');
      const record = kv.get('run:' + seq) ?? { id, version: data.version, at: Date.now(), words: [] };
      if (record.version !== data.version || data.rank > record.words.length + 1)
        return fail('연습 순서가 다릅니다.', 409);
      if (record.words.length < data.rank) {
        if (data.rank === 1) {
          kv.put(slot, seq);
          kv.put('started', seq);
        }
        record.words.push(deviceWord(sizes[data.rank - 1]));
        kv.put('run:' + seq, record);
        if (data.rank === 3) kv.put('finished', (kv.get('finished') ?? 0) + 1);
      }
      return reply({ id, rank: data.rank, word: record.words[data.rank - 1] });
    });
  }
}
