import { nistTime } from './nist.mjs';
import { verifyQuicknet } from './vendor/public-tools.mjs';

export const PUBLIC = 'kurone-christmas-quicknet-v4';
export const TIMED = 'kurone-christmas-quicknet-v5';
export const MIXED = 'kurone-christmas-nist-quicknet-v6';
export const isTimed = (data) => data?.algorithm === TIMED || data?.algorithm === MIXED;
export const INTERVALS = [6, 12, 30, 60, 120];
export const usesDrand = (data) => data.algorithm === PUBLIC || isTimed(data);
export const QUICKNET = '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971';
// Pin the League of Entropy quicknet identity from /v2/beacons/quicknet/info.
// A relay may supply bytes, but cannot select the public key or the schedule.
const publicKey =
  '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d106451' +
  '0d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a';
const genesis = 1692803367000;
const period = 3000;
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const bytes = (str) => Uint8Array.from(str.match(/../g), (s) => parseInt(s, 16));
const digest = async (value) => new Uint8Array(await crypto.subtle.digest('SHA-256', value));
const relays = [
  'https://api.drand.sh/v2/beacons/quicknet/rounds/',
  'https://api2.drand.sh/v2/beacons/quicknet/rounds/',
  'https://drand.cloudflare.com/' + QUICKNET + '/public/',
];

export function validRound(round) {
  return Number.isSafeInteger(round) && round > 0 && round <= 0xffffffff;
}

export function roundTime(round) {
  if (!validRound(round)) throw Error('공개 난수 회차를 확인해 주세요.');
  return genesis + (round - 1) * period;
}

export function kstRound(value) {
  const text = String(value).trim().replace(/ KST$/, '').replace(' ', 'T');
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(text))
    throw Error('한국 시각을 연도-월-일 시:분:초 순서로 입력하세요.');
  const time = text.length === 16 ? text + ':00' : text;
  const utc = Date.parse(time + '+09:00');
  if (!Number.isFinite(utc) || new Date(utc + 9 * 3600000).toISOString().slice(0, 19) !== time)
    throw Error('달력에 있는 날짜와 24시간제 시각을 입력하세요.');
  const first = (utc - genesis) / period + 1;
  if (!Number.isInteger(first)) throw Error('첫 공개 시각의 초는 00, 03, 06처럼 3초 단위로 입력하세요.');
  if (!validRound(first)) throw Error('Quicknet 운영 기간 안의 시각을 입력하세요.');
  return first;
}

// The timestamp and the public announcement must precede the earlier source, not just the finishing slot.
export function firstRelease({ round, mixed }) {
  return mixed ? nistTime(roundTime(round)) : roundTime(round);
}

export function checkLead(first, now = Date.now(), mixed = false) {
  if (mixed && firstRelease({ round: first, mixed }) - now < 30000)
    throw Error('NIST 공개까지 30초가 필요합니다. 첫 drand 회차를 3분 이상 뒤로 지정하세요.');
  if (roundTime(first) - now < 30000) throw Error('지정한 첫 공개 시각보다 30초 이상 앞서 확정해 주세요.');
}

export function roundSource(round) {
  if (!validRound(round)) throw Error('공개 난수 회차를 확인해 주세요.');
  return relays[0] + round;
}

export function watchCode(record) {
  if (isTimed(record)) {
    const { round, interval } = record.beacon;
    return [record.algorithm === MIXED ? 'K6' : 'K5', round, interval, record.quotas.join('-'), record.commitment].join(
      '.',
    );
  }
  return 'K4.' + record.beacon.round + '.' + record.commitment;
}

export function scheduledRound(first, interval, rank) {
  if (!validRound(first) || !INTERVALS.includes(interval) || !Number.isInteger(rank) || rank < 1 || rank > 10000)
    throw Error('공개 간격과 회차를 확인해 주세요.');
  const round = first + (rank - 1) * (interval / 3);
  if (!validRound(round)) throw Error('마지막 공개 회차가 범위를 벗어났어요.');
  return round;
}

export function roundFor(record, rank) {
  const { round, interval } = record.beacon;
  return isTimed(record) ? scheduledRound(round, interval, rank) : round;
}

export function verificationLink(record, origin) {
  if (!usesDrand(record) || record.kind !== 'result' || !/^[a-f0-9]{64}$/.test(record.proof))
    throw Error('완료된 공개 난수 추첨만 검증 링크를 만들 수 있어요.');
  const base = new URL(origin);
  // Do not leak a local file path, private query string, names or counts of individual authors.
  const path = base.protocol === 'https:' ? base.origin + base.pathname : 'https://unnie.best/christmas/';
  return path + '#watch=' + watchCode(record) + '&proof=' + record.proof;
}

export function readVerificationLink(value) {
  try {
    const { protocol, hash } = new URL(value);
    if (!['https:', 'http:'].includes(protocol)) return null;
    const match = /^#watch=([a-z0-9.-]+)&proof=([a-f0-9]{64})$/i.exec(hash);
    if (match && parseCode(match[1])) return { code: match[1], proof: match[2].toLowerCase() };
  } catch {
    // Only canonical web links may fill both fields. Plain codes use the ordinary parser below.
  }
  return null;
}

export function parseCode(value) {
  let code = value.trim();
  if (/^https?:\/\//i.test(code)) {
    try {
      code = new URL(code).hash.slice(1).replace(/^watch=/, '');
    } catch {
      return null;
    }
  }
  const timed = /^K[56]\.([1-9]\d{0,9})\.([1-9]\d{0,2})\.([1-9]\d{0,3}-[1-9]\d{0,3}-[1-9]\d{0,3})\.([a-f0-9]{64})$/i;
  const next = timed.exec(code);
  if (next) {
    const round = Number(next[1]);
    const interval = Number(next[2]);
    const quotas = next[3].split('-').map(Number);
    try {
      scheduledRound(
        round,
        interval,
        quotas.reduce((a, b) => a + b),
      );
      const parsed = { round, interval, quotas, commitment: next[4].toLowerCase() };
      if (code[1] === '6') {
        if (quotas.some((q) => q !== 1)) return null;
        parsed.mixed = true;
        firstRelease(parsed);
      }
      return parsed;
    } catch {
      return null;
    }
  }
  const match = /^K4\.([1-9]\d{0,9})\.([a-f0-9]{64})$/i.exec(code);
  if (!match || !validRound(Number(match[1]))) return null;
  return { round: Number(match[1]), commitment: match[2].toLowerCase() };
}

export async function verifyPulse(raw, expectedRound) {
  const round = raw?.round,
    signature = raw?.signature;
  if (!validRound(round) || round !== expectedRound) throw Error('예약한 공개 난수 회차가 아닙니다.');
  if (['chain', 'chain_hash'].some((key) => Object.hasOwn(raw, key) && raw[key] !== QUICKNET))
    throw Error('예약한 Quicknet 네트워크가 아닙니다.');
  if (typeof signature !== 'string' || !/^[0-9a-f]{96}$/.test(signature))
    throw Error('공개 난수 서명 형식이 잘못됐어요.');
  const sig = bytes(signature);
  const message = new Uint8Array(8);
  new DataView(message.buffer).setBigUint64(0, BigInt(round), false);
  const signed = await digest(message);
  let verified = false;
  try {
    verified = verifyQuicknet(sig, signed, bytes(publicKey));
  } catch {
    // Invalid compressed points and well-formed bad signatures both fail closed.
  }
  if (!verified) throw Error('drand Quicknet 서명이 일치하지 않습니다.');
  const randomness = hex(await digest(sig));
  if (Object.hasOwn(raw, 'randomness') && raw.randomness !== randomness)
    throw Error('서명으로 계산한 공개 난수와 달라요.');
  return Object.freeze({ chain: QUICKNET, round, signature, randomness });
}

export async function fetchPulse(round, signal) {
  const latest = round === 'latest';
  if (!latest && !validRound(round)) throw Error('공개 난수 회차를 확인해 주세요.');
  let stale = false;
  for (const base of relays) {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 4200);
    try {
      const res = await fetch(base + round, {
        signal: controller.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        cache: 'no-store',
      });
      if (!res.ok) continue;
      const body = await res.text();
      if (body.length > 8192) continue;
      const raw = JSON.parse(body);
      const pulse = await verifyPulse(raw, latest ? raw?.round : round);
      signal?.throwIfAborted();
      if (latest && Math.abs(roundTime(pulse.round) - Date.now()) > 15000) {
        stale = true;
        continue;
      }
      return pulse;
    } catch {
      signal?.throwIfAborted();
      // All relays are asked for exactly the same target round, even after an invalid answer.
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  if (stale) throw Error('기기 시간과 drand 시각이 달라요. 자동 시간 설정을 확인하고 다시 시도하세요.');
  if (latest) throw Error('drand 시각을 확인할 수 없어요. 연결 후 명단을 다시 확정해 주세요.');
  throw Error('공개 난수 서명을 확인하지 못했어요. 같은 회차로 다시 받거나 원본을 넣어 주세요.');
}

export async function reserveRound(seconds, signal, fixed, mixed = false) {
  if (fixed !== undefined) checkLead(fixed, Date.now(), mixed);
  else if (!(mixed ? [180, 300, 600] : [30, 60, 180]).includes(seconds))
    throw Error('공개 난수 대기 시간을 정해 주세요.');
  const latest = await fetchPulse('latest', signal);
  if (fixed !== undefined) {
    // An announced schedule must never slide forward when the clock or relay runs late.
    checkLead(fixed, Math.max(Date.now(), roundTime(latest.round)), mixed);
    return fixed;
  }
  const local = Math.floor((Date.now() - genesis) / period) + 1;
  const first = Math.max(latest.round, local) + (seconds * 1000) / period + 1;
  if (mixed) checkLead(first, Date.now(), true);
  return first;
}
