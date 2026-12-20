import { DurableObject } from 'cloudflare:workers';
import {
  API,
  digestBody,
  fields,
  freshId,
  EVENT_ID,
  checkDevice,
  checkEvidence,
  keyId,
  logHash,
  practiceRequest,
} from '../../public/christmas/registry.mjs';
import { checkCapsule, signedRequest, signedMatch } from '../../public/christmas/pairing.mjs';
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
const sampleSizes = { 202612201842: [100, 37, 101], 202612210000: [100, 37, 102] };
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
    const path = url.pathname.slice(API.length);
    const post = req.method === 'POST';
    // A verifier opened outside this origin can only read the same two public resources as a spectator.
    const publicRead = !post && ['official', 'evidence'].includes(path);
    if (!publicRead && origin && origin !== url.origin) return fail('등록된 사이트에서만 사용할 수 있습니다.', 403);
    if (!post && path === 'evidence') {
      const runtime = env.CF_VERSION_METADATA;
      const version = runtime ? { id: runtime.id, timestamp: runtime.timestamp } : null;
      return Response.json(
        { event: EVENT_ID, snapshot, version },
        { headers: { ...headers, 'Access-Control-Allow-Origin': '*' } },
      );
    }
    let box = 'official:' + EVENT_ID,
      payload;
    if (post) {
      if (!['device', 'official', 'demo', 'pair'].includes(path)) return fail('등록되지 않은 경로입니다.', 404);
      try {
        payload = await readJson(req);
        if (path === 'official' && env.CF_VERSION_METADATA?.id && payload?.version !== env.CF_VERSION_METADATA.id)
          return fail('방송 기기가 확인한 서버 버전이 바뀌었습니다. 다시 확인하세요.', 409);
        if (path === 'demo') box = 'demo:' + (await practiceRequest(payload));
      } catch {
        return fail('서명 또는 요청 형식을 확인해 주세요.');
      }
    } else if (/^demo\/[a-f0-9]{64}$/.test(path)) box = 'demo:' + path.slice(5, 53);
    else if (!/^device\/[a-f0-9]{48}$/.test(path) && path !== 'official') return fail('등록되지 않은 경로입니다.', 404);
    const stub = env.DRAW_BOOK.getByName(box);
    const source =
      path === 'pair' && payload?.kind === 'request'
        ? await digestBody([
            EVENT_ID,
            'pair-limit',
            Math.floor(Date.now() / 600000),
            req.headers.get('cf-connecting-ip'),
          ])
        : null;
    return stub.handle(path, post, payload ?? null, url.searchParams.get('start'), source);
  },
};

export class DrawBook extends DurableObject {
  async handle(path, post, data, start, source) {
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
      return Response.json(
        { event: EVENT_ID, entries, count: book.count, head: book.head },
        { headers: { ...headers, 'Access-Control-Allow-Origin': '*' } },
      );
    }
    if (path === 'demo') return this.practice(data);
    if (path === 'pair') return this.pair(data, source);
    if (path === 'device') {
      if (data?.permit) return fail('방송 화면의 번호로만 승인할 수 있습니다.', 403);
      try {
        await checkDevice(data);
      } catch {
        return fail('진행자 서명이 다릅니다.', 403);
      }
      const slot = 'device:' + (await keyId(data.key));
      if (data.action === 'approve' && kv.get('invitation')) return fail('메일의 승인 링크를 사용하세요.', 403);
      if (Math.abs(Date.now() - data.at) > 90000 || data.at <= (kv.get(slot)?.at ?? 0))
        return fail('이미 처리했거나 만료된 요청입니다.', 409);
      if (data.action === 'revoke')
        kv.put(
          'waiting',
          (kv.get('waiting') ?? []).filter((r) => r.key !== data.key),
        );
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

  async pair(data, source) {
    const store = this.ctx.storage,
      kv = store.kv;
    const kind = data?.kind;
    const invalid = () => fail('승인 서명 또는 요청 시각을 확인해 주세요.', 403);
    const missing = () => fail('유효한 승인 링크가 아닙니다. 최근 메일에서 다시 열어 주세요.', 403);
    const expired = () => fail('이 승인 링크는 기간이 지났습니다.', 410);
    const consumed = () => fail('이미 방송 기기 한 대를 승인한 링크입니다.', 409);
    const mismatch = () => fail('일치하는 요청이 없습니다. 방송 화면의 새 번호를 확인하세요.', 404);
    const active = (now) => (kv.get('waiting') ?? []).filter((r) => r.until > now);
    if (kind === 'install') {
      try {
        await checkCapsule(data);
      } catch {
        return invalid();
      }
      const old = kv.get('invitation'),
        now = Date.now();
      if (data.permit.issued > now + 5000 || now - data.permit.issued > 90000 || data.permit.until <= now)
        return invalid();
      if (old?.id === data.id && !old.used) return reply({ id: old.id });
      if (old && old.permit.issued >= data.permit.issued) return fail('더 최근 발급 기록이 있습니다.', 409);
      kv.put('invitation', data);
      kv.delete('guesses');
      return reply({ id: data.id });
    }
    if (kind === 'open') {
      const current = kv.get('invitation');
      if (!fields(data, 'kind id') || !current || current.id !== data.id) return missing();
      if (current.used) return consumed();
      const now = Date.now();
      if (current.permit.until <= now) return expired();
      return reply({ capsule: current, now });
    }
    if (kind === 'match') {
      if (!(await signedMatch(data))) return invalid();
      const now = Date.now(),
        current = kv.get('invitation');
      if (!current || current.permit.key !== data.key) return missing();
      if (current.used) return consumed();
      if (current.permit.until <= now) return expired();
      if (Math.abs(now - data.at) > 90000) return invalid();
      const recent = (kv.get('guesses') ?? []).filter((t) => now - t < 60000);
      if (recent.length >= 6) return fail('번호를 여러 번 확인했습니다. 1분 뒤 다시 시도해 주세요.', 429);
      const found = active(now).find((r) => r.code === data.code);
      if (!found) {
        kv.put('guesses', [...recent, now]);
        return mismatch();
      }
      const { key, nonce, code, until } = found;
      return reply({ key, nonce, code, until, now });
    }
    if (kind === 'confirm') {
      const grant = data.grant;
      if (!fields(data, 'kind grant') || !grant?.permit) return invalid();
      try {
        await checkDevice(grant);
      } catch {
        return invalid();
      }
      const slot = 'device:' + (await keyId(grant.key));
      // All reads after signature verification and the consume-and-bind write form one synchronous transaction.
      return store.transactionSync(() => {
        const current = kv.get('invitation');
        if (!current || current.permit.signature !== grant.permit.signature || current.permit.key !== grant.permit.key)
          return missing();
        if (current.used) return consumed();
        const now = Date.now();
        if (current.permit.until <= now) return expired();
        if (Math.abs(now - grant.at) > 90000 || (kv.get(slot)?.at ?? 0) >= grant.at) return invalid();
        const row = active(now).find((r) => r.key === grant.key && r.nonce === grant.nonce);
        if (!row || row.at > grant.at || kv.get('book')?.reveals.length === 3) return mismatch();
        kv.put(slot, grant);
        kv.put('invitation', { id: current.id, permit: current.permit, used: true });
        kv.delete('guesses');
        kv.delete('waiting');
        return reply({ action: 'approve', nonce: grant.nonce });
      });
    }
    if (!(await signedRequest(data))) return invalid();
    const slot = 'device:' + (await keyId(data.key));
    const now = Date.now();
    if (Math.abs(now - data.at) > 90000) return invalid();
    const device = kv.get(slot);
    if (device?.action === 'approve') return reply({ action: 'approve', device });
    const current = kv.get('invitation');
    if (kv.get('book')?.reveals.length === 3 || current?.used) return reply({ action: 'closed' });
    const rows = active(now);
    let row = rows.find((r) => r.key === data.key);
    if (kind === 'cancel') {
      if (!row || data.token !== row.nonce) return mismatch();
      kv.put(
        'waiting',
        rows.filter((r) => r !== row),
      );
      return reply({ action: 'none' });
    }
    if (!row && kind === 'request') {
      if (!current || current.permit.until <= now)
        return fail('승인 링크가 아직 준비되지 않았거나 만료되었습니다.', 409);
      if (rows.length >= 128 || rows.filter((r) => r.source === source).length >= 8)
        return fail('승인 요청이 많습니다. 잠시 후 다시 시도해 주세요.', 429);
      let code;
      do {
        let value;
        do {
          value = crypto.getRandomValues(new Uint32Array(1))[0];
        } while (value >= 4200000000);
        code = String(value % 100000000).padStart(8, '0');
      } while (rows.some((r) => r.code === code));
      row = {
        key: data.key,
        nonce: freshId(),
        code,
        at: now,
        until: Math.min(current.permit.until, now + 600000),
        source,
      };
      kv.put('waiting', [...rows, row]);
    }
    if (!row) return reply({ action: 'none' });
    return reply({ action: 'waiting', code: row.code, nonce: row.nonce, until: row.until, now });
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
