import { MIXED, isTimed, parseCode, firstRelease, watchCode } from './beacon.mjs';
import { timestampQuery, verifyTimeReply } from './vendor/time-tools.mjs';

// Both anchors come from timestampAuthorities in Sigstore's production trusted_root.json.
// A saved draw never gets to choose the authority, the clock or the timestamping policy.
const authority = 'https://timestamp.sigstore.dev/api/v1/timestamp';
const leaf = '85f927bc07ab62cac3b44356c10efc81b2c6883fda7ab9e6d870d9d13acd05b7';
const root =
  'MIIB9zCCAXygAwIBAgIUV7f0GLDOoEzIh8LXSW80OJiUp14wCgYIKoZIzj0EAwMw' +
  'OTEVMBMGA1UEChMMc2lnc3RvcmUuZGV2MSAwHgYDVQQDExdzaWdzdG9yZS10c2Et' +
  'c2VsZnNpZ25lZDAeFw0yNTA0MDgwNjU5NDNaFw0zNTA0MDYwNjU5NDNaMDkxFTAT' +
  'BgNVBAoTDHNpZ3N0b3JlLmRldjEgMB4GA1UEAxMXc2lnc3RvcmUtdHNhLXNlbGZz' +
  'aWduZWQwdjAQBgcqhkjOPQIBBgUrgQQAIgNiAAQUQNtfRT/ou3YATa6wB/kKTe70' +
  'cfJwyRIBovMnt8RcJph/COE82uyS6FmppLLL1VBPGcPfpQPYJNXzWwi8icwhKQ6W' +
  '/Qe2h3oebBb2FHpwNJDqo+TMaC/tdfkv/ElJB72jRTBDMA4GA1UdDwEB/wQEAwIB' +
  'BjASBgNVHRMBAf8ECDAGAQH/AgEAMB0GA1UdDgQWBBSY7AHvf7tR/9SVHm+KiJhT' +
  'B4nOvzAKBggqhkjOPQQDAwNpADBmAjEAwGEGrfGZR1cen1R8/DTVMI943LssZmJR' +
  'tDp/i7SfGHmGRP6gRbuj9vOK3b67Z0QQAjEAuT2H673LQEaHTcyQSZrkp4mX7Wwk' +
  'mF+sVbkYY5mXN+RMH13KUEHHOqASaemYWK/E';
const decode = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
const encode = (data) => btoa(String.fromCharCode(...data));
const encodeCode = (code) => new TextEncoder().encode(code);
const trustedFrom = Date.parse('2025-07-04T00:00:00Z');

export function canonicalCode(parsed) {
  if (!parsed.interval) return ['K4', parsed.round, parsed.commitment].join('.');
  return [parsed.mixed ? 'K6' : 'K5', parsed.round, parsed.interval, parsed.quotas.join('-'), parsed.commitment].join(
    '.',
  );
}

export async function verifyStamp(code, stamp) {
  const header = parseCode(code);
  if (!header?.interval || canonicalCode(header) !== code) throw Error('K6 또는 K5 사전 검증 코드를 확인해 주세요.');
  const issued = await verifyTimestamp(code, stamp);
  // The TSA declares a one-second accuracy window in addition to the public lead.
  if (issued + 16000 > firstRelease(header)) throw Error('첫 난수 공개 전에 확보한 시각 증명이 아닙니다.');
  return issued;
}

export async function verifyTimestamp(code, stamp) {
  if (typeof stamp !== 'string' || !stamp.length || stamp.length > 5500) throw Error('시각 증명이 없거나 너무 큽니다.');
  let issued;
  try {
    const bytes = decode(stamp);
    if (encode(bytes) !== stamp) throw Error();
    issued = await verifyTimeReply(bytes, encodeCode(code), decode(root), leaf);
  } catch {
    throw Error('Sigstore 시각 증명이 이 사전 코드와 맞지 않아요.');
  }
  if (!Number.isSafeInteger(issued) || issued < trustedFrom) throw Error('인증서의 서명 시각을 확인해 주세요.');
  return issued;
}

export async function issueStamp(code, signal) {
  const parsed = parseCode(code);
  if (!parsed?.interval || canonicalCode(parsed) !== code) throw Error('예약 정보가 올바르지 않아요.');
  const stamp = await timestamp(code, signal);
  await verifyStamp(code, stamp);
  signal?.throwIfAborted();
  if (Date.now() + 15000 > firstRelease(parsed)) throw Error('공유할 시간이 부족해요. 명단을 다시 확정하세요.');
  return stamp;
}

export async function timestamp(code, signal) {
  const body = await timestampQuery(encodeCode(code));
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 8500);
  let stamp;
  try {
    const response = await fetch(authority, {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/timestamp-query' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw Error();
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || bytes.length > 4096) throw Error();
    stamp = encode(bytes);
  } catch {
    signal?.throwIfAborted();
    throw Error('Sigstore 시각 증명을 받지 못했어요. 연결을 확인한 뒤 다시 확정해 주세요.');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
  return stamp;
}

export function publicTicket(record) {
  if (!isTimed(record) || !record.stamp) throw Error('시각 증명이 없는 추첨입니다.');
  // The public ticket deliberately excludes all roster data and private file paths.
  return { algorithm: record.algorithm, kind: 'receipt', code: watchCode(record), stamp: record.stamp };
}

export async function verifyTicket(ticket, expected = '') {
  if (
    !isTimed(ticket) ||
    ticket.kind !== 'receipt' ||
    typeof ticket.code !== 'string' ||
    Object.keys(ticket).sort().join(',') !== 'algorithm,code,kind,stamp'
  )
    throw Error('명단이 없는 K6 또는 K5 예약 증명 파일을 선택하세요.');
  const issued = await verifyStamp(ticket.code, ticket.stamp);
  const previous = parseCode(expected);
  const target = parseCode(ticket.code);
  if ((ticket.algorithm === MIXED) !== Boolean(target.mixed)) throw Error('예약 증명의 추첨 방식이 다릅니다.');
  if (
    expected.trim() &&
    (previous ? canonicalCode(previous) !== ticket.code : expected.trim().toLowerCase() !== target.commitment)
  )
    throw Error('방송에서 받은 사전 코드와 예약 증명이 달라요.');
  return { issued, code: ticket.code, stamp: ticket.stamp };
}
