import {
  API,
  checkEvidence,
  encode,
  freshId,
  intentBody,
  keyId,
  practiceBody,
  signBody,
  validWord,
} from './registry.mjs';
import { snapshot } from './snapshot.mjs';
import { verifyBook } from './ledger.mjs';
import { DEMO_VERSION, demoRosters } from './scene.mjs';

export const connected =
  typeof location !== 'undefined' && (location.origin === 'https://unnie.best' || location.hostname === 'localhost');

async function api(path, data, signal) {
  if (!connected) throw Error('서버 기록은 unnie.best의 온라인 추첨기에서 확인할 수 있습니다.');
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 15000);
  try {
    const res = await fetch(API + path, {
      method: data ? 'POST' : 'GET',
      headers: data ? { 'Content-Type': 'application/json' } : undefined,
      body: data ? JSON.stringify(data) : undefined,
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    if (!res.headers.get('content-type')?.startsWith('application/json'))
      throw Error('공식 기록 서버의 응답을 확인할 수 없습니다.');
    const result = await res.json();
    if (!res.ok) throw Error(result.error || '기록 서버에 접속하지 못했습니다.');
    return result;
  } catch (e) {
    signal?.throwIfAborted();
    if (controller.signal.aborted || e instanceof TypeError)
      throw Error('기록 서버 연결이 끊겼습니다. 같은 요청으로 다시 시도하세요.');
    throw e;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

// A non-extractable browser key names a practice history, not a person. A separate key needs explicit approval to host.
const pending = new Map();
async function openIdentity(scope) {
  const generated = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const fresh = {
    key: encode(await crypto.subtle.exportKey('spki', generated.publicKey)),
    privateKey: generated.privateKey,
  };
  const failure = () => Error('이 브라우저가 추첨 기록용 키를 보관할 수 없습니다. 사이트 저장 공간을 확인하세요.');
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('kurone-christmas-2026', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('keys');
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () => reject(failure());
  });
  try {
    return await new Promise((resolve, reject) => {
      // One read/write transaction handles simultaneous first visits from two tabs.
      const tx = db.transaction('keys', 'readwrite');
      const store = tx.objectStore('keys'),
        req = store.get(scope);
      req.onsuccess = () => {
        if (!req.result) store.add(fresh, scope);
      };
      tx.oncomplete = () => resolve(req.result ?? fresh);
      tx.onabort = tx.onerror = () => reject(failure());
    });
  } finally {
    db.close();
  }
}
function identity(scope) {
  if (!pending.has(scope))
    pending.set(
      scope,
      openIdentity(scope).catch((e) => {
        pending.delete(scope);
        throw e;
      }),
    );
  return pending.get(scope);
}
export async function presenter(signal) {
  const { key } = await identity('presenter');
  const result = await api('device/' + (await keyId(key)), null, signal);
  return {
    approved: result.action === 'approve',
    command: 'cd ~/unnie-game && node scripts/christmas-host.mjs approve ' + key,
  };
}

export async function officialRequest(ticket, evidence, winner, signal, token = freshId()) {
  const { key, privateKey } = await identity('presenter');
  const intent = {
    key,
    token,
    at: Date.now(),
    action: winner ? 'reveal' : 'reserve',
    evidence,
    code: ticket.code,
    stamp: winner ? '' : ticket.stamp,
    rank: winner?.rank ?? 0,
    proof: winner?.proof ?? '',
  };
  intent.signature = await signBody(privateKey, intentBody(intent));
  const entry = await api('official', intent, signal);
  if (entry?.intent?.signature !== intent.signature) throw Error('보낸 요청과 접수된 기록이 서로 다릅니다.');
  return entry;
}

async function readHistory(signal) {
  for (let pass = 0; pass < 3; pass++) {
    const log = await api('official', null, signal);
    if (!Array.isArray(log.entries) || !Number.isSafeInteger(log.count) || log.count < 0)
      throw Error('공식 기록 응답이 올바르지 않습니다.');
    while (log.entries.length < log.count) {
      const more = await api('official?start=' + log.entries.length, null, signal);
      if (more.count !== log.count || more.head !== log.head) break;
      if (!more.entries?.length) throw Error('공식 기록의 일부가 없습니다.');
      log.entries.push(...more.entries);
    }
    if (log.entries.length === log.count) return log;
  }
  throw Error('새 요청이 접수되고 있습니다. 잠시 후에 기록을 다시 확인합니다.');
}

const anchorKey = 'kurone.christmas.2026.head';
function retainAnchor(log) {
  let previous;
  try {
    previous = JSON.parse(localStorage.getItem(anchorKey));
  } catch {
    return false;
  }
  if (previous?.count > 0 && log.entries[previous.count - 1]?.hash !== previous.head)
    throw Error('전에 확인했던 공식 기록이 사라지거나 변경됐습니다.');
  try {
    if (log.count) localStorage.setItem(anchorKey, JSON.stringify({ count: log.count, head: log.head }));
  } catch {
    return false;
  }
  return true;
}

export async function readOfficial(signal) {
  const [log, summary] = await Promise.all([readHistory(signal), checkEvidence(snapshot)]);
  const book = await verifyBook(log, snapshot, summary);
  signal?.throwIfAborted();
  return { log, summary, book, pinned: retainAnchor(log) };
}

export function practiceSource() {
  const token = freshId();
  return async (rank) => {
    const { key, privateKey } = await identity('practice');
    const data = { key, token, rank, version: DEMO_VERSION };
    data.signature = await signBody(privateKey, practiceBody(data));
    const value = await api('demo', data);
    if (!validWord(value.id) || !validWord(value.word) || value.rank !== rank || !value.id.startsWith(await keyId(key)))
      throw Error('데모 회차가 일치하지 않습니다.');
    return value;
  };
}

export async function readPractice(record, signal) {
  const receipt = await api('demo/' + record.id, null, signal);
  const number = Number.parseInt(record.id.slice(48), 16);
  const roster = demoRosters.get(receipt.version);
  if (
    !roster ||
    !receipt.version ||
    record.challenge !== roster.challenge ||
    JSON.stringify(record.entries) !== JSON.stringify(roster.entries) ||
    JSON.stringify(record.quotas) !== JSON.stringify(roster.quotas)
  )
    throw Error('확인한 데모 명단과 다릅니다.');
  if (
    receipt.id !== record.id ||
    !Number.isSafeInteger(number) ||
    number < 1 ||
    !Number.isSafeInteger(receipt.started) ||
    !Number.isSafeInteger(receipt.finished) ||
    receipt.started < number ||
    receipt.finished < 0 ||
    receipt.finished > receipt.started ||
    !Array.isArray(receipt.words) ||
    receipt.words.length > 3 ||
    receipt.words.some((x) => !validWord(x)) ||
    record.winners.some((w, i) => w.nonce !== receipt.words[i])
  )
    throw Error('데모 서버 기록과 화면의 난수가 다릅니다.');
  return { ...receipt, number };
}
