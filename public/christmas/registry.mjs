import { checkCoverage } from './coverage.mjs';
import { AUTHORITY } from './authority.mjs';
import { EVENT } from './attendance.mjs';
import { sha256 } from './legacy.mjs';

export const CLOSE = Date.parse('2026-12-21T00:00:00+09:00');
export const API = '/christmas/api/';
export const EVENT_ID = EVENT;
export const ZERO = '0'.repeat(64);
const signer = { name: 'ECDSA', hash: 'SHA-256' };
const curve = { name: 'ECDSA', namedCurve: 'P-256' };
export const encode = (data) =>
  btoa(String.fromCharCode(...new Uint8Array(data)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
function decode(text) {
  if (typeof text !== 'string' || !/^[a-zA-Z0-9_-]{1,180}$/.test(text)) throw Error('서명 형식이 다릅니다.');
  const bytes = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  if (encode(bytes) !== text) throw Error('서명 인코딩이 다릅니다.');
  return bytes;
}
export const digestBody = (data) => sha256(JSON.stringify(data));
const bytes = (data) => new TextEncoder().encode(JSON.stringify(data));
export async function checkSignature(key, body, signature) {
  try {
    const pub = await crypto.subtle.importKey('spki', decode(key), curve, false, ['verify']);
    return await crypto.subtle.verify(signer, pub, decode(signature), bytes(body));
  } catch {
    return false;
  }
}
export const signBody = async (key, body) => encode(await crypto.subtle.sign(signer, key, bytes(body)));
export const keyId = async (key) => (await sha256(key)).slice(0, 48);
export const freshId = () => encode(crypto.getRandomValues(new Uint8Array(18)));
export const validKey = (key) => typeof key === 'string' && /^[a-zA-Z0-9_-]{122}$/.test(key);
export const validWord = (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
export const validToken = (x) => typeof x === 'string' && /^[a-zA-Z0-9_-]{24}$/.test(x);
export const fields = (data, keys) =>
  !!data &&
  typeof data === 'object' &&
  !Array.isArray(data) &&
  Object.keys(data).sort().join(',') === keys.split(' ').sort().join(',');

export const permitBody = ({ key, issued, until }) => [EVENT, 'pair-once-v1', key, issued, until];
export async function checkPermit(permit, authority = AUTHORITY) {
  if (
    !fields(permit, 'key issued until signature') ||
    !validKey(permit.key) ||
    !Number.isSafeInteger(permit.issued) ||
    !Number.isSafeInteger(permit.until) ||
    permit.issued < 1 ||
    permit.until <= permit.issued ||
    permit.until - permit.issued > 14 * 86400000 ||
    !(await checkSignature(authority, permitBody(permit), permit.signature))
  ) {
    throw Error('방송 기기 한 대를 승인할 수 있는 서명이 아닙니다.');
  }
  return permit;
}
export const deviceBody = ({ key, action, at, permit, nonce }) =>
  permit
    ? [EVENT, 'paired-device-v1', key, action, at, nonce, permitBody(permit), permit.signature]
    : [EVENT, 'device', key, action, at];
export async function checkDevice(auth, authority = AUTHORITY) {
  // Historical entries remain verifiable after the one-use invitation itself has expired.
  if (auth?.permit) {
    const permit = await checkPermit(auth.permit, authority);
    if (auth.action !== 'approve' || !validToken(auth.nonce) || auth.at < permit.issued || auth.at >= permit.until)
      throw Error('기기 승인 범위 또는 시각이 다릅니다.');
    authority = permit.key;
  }
  if (
    !fields(auth, auth?.permit ? 'key action at signature permit nonce' : 'key action at signature') ||
    !validKey(auth.key) ||
    !['approve', 'revoke'].includes(auth.action) ||
    !Number.isSafeInteger(auth.at) ||
    !(await checkSignature(authority, deviceBody(auth), auth.signature))
  )
    throw Error('방송 기기 등록 서명을 확인할 수 없습니다.');
  return auth;
}

// The second format also binds the pre-close commitment and the counts collected from each post.
const beforeHash = '70e37144561b40a36d67eb12ec9d98af48b1eeb41f13b3e632402141be9e3c9b';
// Preserve the exact roster, image classes and both timestamped captures for the announced closing date.
const closedId = '8e87cf058806a23a15fe50872c4c47993aa3b37158e0e30356705c10b29f57b0';
export const evidenceBody = ({ asOf, entries, classes, counts, coverage }) => [
  EVENT,
  coverage ? 'attendance-v2' : 'attendance-v1',
  asOf,
  entries,
  classes,
  counts,
  ...(coverage ? [coverage] : []),
];
export async function checkEvidence(data, authority = AUTHORITY) {
  if (
    !fields(
      data,
      data?.coverage ? 'asOf entries classes counts signature coverage' : 'asOf entries classes counts signature',
    ) ||
    !Number.isSafeInteger(data.asOf) ||
    !Array.isArray(data.entries) ||
    !Array.isArray(data.classes) ||
    !Array.isArray(data.counts) ||
    !(await checkSignature(authority, evidenceBody(data), data.signature))
  )
    throw Error('출석 집계 서명을 확인할 수 없습니다.');
  const [articles, images, unique, confirmed, extra, excluded] = data.counts;
  if (
    data.counts.length !== 6 ||
    data.counts.some((n) => !Number.isSafeInteger(n) || n < 0) ||
    articles !== data.entries.length ||
    images !== data.classes.length ||
    unique !== confirmed + extra ||
    images !== unique + excluded
  )
    throw Error('출석 집계 수치가 서로 다릅니다.');
  const slots = new Map(),
    pictures = new Map(),
    pixels = new Map(),
    teamTotals = [0, 0, 0];
  for (const row of data.classes) {
    if (!Array.isArray(row) || row.length !== 4 || row.some((v) => !Number.isSafeInteger(v) || v < 1))
      throw Error('출석 자료 형식이 다릅니다.');
    const [team, slot, photo, decoded] = row;
    if (
      team > 3 ||
      (pictures.has(photo) && pictures.get(photo) !== slot) ||
      (pixels.has(decoded) && pixels.get(decoded) !== slot) ||
      (slots.has(slot) && slots.get(slot) !== team)
    )
      throw Error('다른 출석에 같은 사진이 들어 있습니다.');
    if (!slots.has(slot)) teamTotals[team - 1]++;
    slots.set(slot, team);
    pictures.set(photo, slot);
    pixels.set(decoded, slot);
  }
  if (slots.size !== unique || pictures.size !== unique || pixels.size !== unique)
    throw Error('중복 사진과 인정 출석 수가 다릅니다.');
  const members = [0, 0, 0],
    total = [0, 0, 0];
  let last = '';
  for (const row of data.entries) {
    if (!Array.isArray(row) || row.length !== 3) throw Error('집계 형식이 올바르지 않습니다.');
    const [name, count, team] = row;
    if (
      typeof name !== 'string' ||
      name <= last ||
      !Number.isSafeInteger(count) ||
      count <= 0 ||
      ![1, 2, 3].includes(team)
    )
      throw Error('닉네임이 중복되거나 공 배정이 다릅니다.');
    last = name;
    total[team - 1] += count;
    members[team - 1]++;
  }
  if (teamTotals.some((v, i) => !v || v !== total[i])) throw Error('팀별 출석과 공의 수가 다릅니다.');
  const id = await digestBody(evidenceBody(data));
  let coverage;
  if (data.coverage) {
    coverage = await checkCoverage(data, CLOSE);
    if ((await digestBody(data.coverage[0])) !== beforeHash)
      throw Error('마감 전에 공개한 게시판 대조 기록이 다릅니다.');
    if (data.asOf >= CLOSE && id !== closedId) throw Error('공개한 마감 명단이나 출석 증빙이 달라졌습니다.');
  }
  return {
    coverage,
    members,
    total,
    unique,
    images,
    excluded,
    confirmed,
    extra,
    asOf: data.asOf,
    closed: data.asOf >= CLOSE,
    id,
  };
}
export const intentBody = ({ key, token, action, at, evidence, code, stamp, rank, proof, version }) => [
  EVENT,
  version ? 'official-v2' : 'official-v1',
  key,
  token,
  action,
  at,
  evidence,
  code,
  stamp,
  rank,
  proof,
  ...(version ? [version] : []),
];
export async function checkIntent(intent) {
  if (
    !fields(
      intent,
      'key token action at evidence code stamp rank proof signature' + (intent?.version ? ' version' : ''),
    ) ||
    (intent.version !== undefined &&
      (typeof intent.version !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(intent.version))) ||
    !validKey(intent.key) ||
    !validToken(intent.token) ||
    !Number.isSafeInteger(intent.at) ||
    !validWord(intent.evidence) ||
    typeof intent.code !== 'string' ||
    intent.code.length > 120 ||
    typeof intent.stamp !== 'string' ||
    intent.stamp.length > 5500 ||
    (intent.action === 'reserve'
      ? intent.rank !== 0 || intent.proof !== '' || !intent.stamp
      : intent.action !== 'reveal' ||
        ![1, 2, 3].includes(intent.rank) ||
        !validWord(intent.proof) ||
        intent.stamp !== '') ||
    !(await checkSignature(intent.key, intentBody(intent), intent.signature))
  )
    throw Error('방송 요청 서명이 올바르지 않습니다.');
}
export const logHash = ({ sequence, previous, at, status, device, intent }) =>
  digestBody([
    EVENT,
    'entry-v1',
    sequence,
    previous,
    at,
    status,
    deviceBody(device),
    device.signature,
    intentBody(intent),
    intent.signature,
  ]);
export const practiceBody = ({ key, token, rank, version }) => [EVENT, 'practice-v1', key, token, rank, version];
export async function practiceRequest(raw) {
  if (
    !fields(raw, 'key token rank version signature') ||
    !validKey(raw.key) ||
    !validToken(raw.token) ||
    ![1, 2, 3].includes(raw.rank) ||
    typeof raw.version !== 'string' ||
    !/^\d{12}$/.test(raw.version) ||
    !(await checkSignature(raw.key, practiceBody(raw), raw.signature))
  )
    throw Error('데모 요청 서명을 확인하지 못했습니다.');
  return keyId(raw.key);
}
