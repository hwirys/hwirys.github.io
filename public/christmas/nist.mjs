// NIST Beacon 2.0, production chain 2. Pin the DER certificate identifier, SPKI and validity period.
// A saved record must never be able to supply its own verification key.
const service = 'https://beacon.nist.gov/beacon/2.0/';
const base = service + 'chain/2/pulse/';
export const certificate =
  '5b6386e6ac8a993bac8d99d6549deda44af82f2fa4a0e9c0025b6474ab0cbfca' +
  'b67bfff264fda41aac003b0c9ee7fb77d2938dc0f286fb73cc8fa79864ec0c18';
const spki =
  'MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAygESdXMhyShfuVRwM/aD1FhSmzqqeV4kbIi1lGbDMn26' +
  '82R81Fx8B8NS+FO+Sn1h9Az/Ee5oB8n6F6r4dTsUbTvGCU4x07tIh/iYTlkZnv250hyr6z+0QFKoXBgQZMX4mdcq' +
  'CFI743ZMUD+Q8NDT1L3RBPlCWPD/s0qKOT2HEcDF3a5QYm63qGqyL9hgBEjXxjYGky0OXXRGRkXJIjq3/ZFJhpvz' +
  'IUZ1XLz//1ndOOOV1B0VwG5ZDjvpXTr78NeMDOHkgVZiXHQ/Y7kgpMe18js1aLmknUhXi7Xn7jeaYNG1o+POjuoA' +
  'B7JIgLJvST+FDwUnvp1CkcwibfFfs7Xwi52JIjS11DINYJJzhGzExr8cDjvVt7tYn6PiOSQai9+capz0qMuOtUVP' +
  'e4bckgkMlk4hEtyyO22U/nAxdt1fxaud49/qGjqHC9/QBhIzWU40h2xky1IGwdH8hkPF4ugo7eLzte1mMi3GESPc' +
  'elgskK3GFW0bDf4G1DrMz6Ck7F3CFrTnSMF0PppbqLuTz75yb6NQ2xwMLgp74qcgYgLHun+ay37F295OiFAZdZLp' +
  'S4UZ7avXUU1eTpGwwi3e5gGRK6xxzU9FDQH2xR0qMjQBSd0/GaLPZ+hx/ocWPLXIQS/n37kKCHsEXg7AVlARZEYW' +
  '2hjgBe1wF7T48YOMBDPINUcCAwEAAQ==';
const begins = Date.parse('2026-10-21T00:00:00Z');
const expires = Date.parse('2027-03-20T23:59:59Z');
const minute = 60000;
const types = ['previous', 'hour', 'day', 'month', 'year'];
const fromHex = (value) => Uint8Array.from(value.match(/../g), (byte) => parseInt(byte, 16));
const hex = (buffer) =>
  Array.from(new Uint8Array(buffer), (n) => n.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
const sha512 = async (bytes) => hex(await crypto.subtle.digest('SHA-512', bytes));

export function nistTime(firstTime) {
  // NIST publishes on the minute. Leave at least 90 seconds before the first Quicknet slot for delivery.
  const at = Math.floor((firstTime - 90000) / minute) * minute;
  if (!Number.isSafeInteger(at) || at - minute < begins || at > expires)
    throw Error('NIST 서명 인증서의 확인 기간을 벗어납니다. 추첨기 업데이트를 확인하세요.');
  return at;
}

export const nistSource = (time) => service + 'pulse/time/' + time;

function requireValue(ok) {
  if (!ok) throw Error('NIST 난수의 형식, 발행 시각 또는 인증서가 다릅니다.');
}

function fixedKeys(obj, keys) {
  requireValue(obj && Object.keys(obj).sort().join(',') === keys.split(' ').sort().join(','));
}

function unpack(value) {
  requireValue(typeof value === 'string' && /^[A-F0-9]{128}$/.test(value));
  return fromHex(value);
}

// Use the wire format of beacon.nist.gov/2.0. Non-integers have a four-byte length,
// indexes are eight-byte integers, and the output digest appends the raw signature.
function message(p) {
  const wire = [];
  const u32 = (n) => {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, n);
    wire.push(...bytes);
  };
  const u64 = (n) => {
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setBigUint64(0, BigInt(n));
    wire.push(...bytes);
  };
  const field = (bytes) => {
    u32(bytes.length);
    wire.push(...bytes);
  };
  const string = (text) => field(new TextEncoder().encode(text));
  string(base + p.pulseIndex);
  string('2.0');
  u32(0);
  u32(minute);
  field(fromHex(certificate));
  u64(2);
  u64(p.pulseIndex);
  string(p.timeStamp);
  field(unpack(p.localRandomValue));
  field(unpack(p.external.sourceId));
  u32(0);
  field(unpack(p.external.value));
  for (const value of p.history) field(unpack(value));
  field(unpack(p.precommitmentValue));
  u32(0);
  return new Uint8Array(wire);
}

function compact(raw) {
  const {
    pulseIndex,
    timeStamp,
    localRandomValue,
    external,
    listValues,
    precommitmentValue,
    signatureValue,
    outputValue,
  } = raw;
  requireValue(
    raw.uri === base + pulseIndex &&
      raw.version === '2.0' &&
      raw.cipherSuite === 0 &&
      raw.period === minute &&
      raw.chainIndex === 2 &&
      raw.statusCode === 0 &&
      raw.certificateId === certificate &&
      external?.statusCode === 0 &&
      Array.isArray(listValues) &&
      listValues.length === types.length &&
      listValues.every((v, i) => v.type === types[i]) &&
      listValues[0].uri === base + (pulseIndex - 1),
  );
  // Do not retain unsigned links, labels, or any other data supplied by a relay.
  return {
    pulseIndex,
    timeStamp,
    localRandomValue,
    external: { sourceId: external.sourceId, value: external.value },
    history: listValues.map((v) => v.value),
    precommitmentValue,
    signatureValue,
    outputValue,
  };
}

async function verifyOne(p, at) {
  fixedKeys(p, 'pulseIndex timeStamp localRandomValue external history precommitmentValue signatureValue outputValue');
  fixedKeys(p.external, 'sourceId value');
  requireValue(
    Number.isSafeInteger(p.pulseIndex) &&
      p.pulseIndex > 1 &&
      at >= begins &&
      at <= expires &&
      at % minute === 0 &&
      p.timeStamp === new Date(at).toISOString() &&
      Array.isArray(p.history) &&
      p.history.length === types.length &&
      typeof p.signatureValue === 'string' &&
      /^[A-F0-9]{1024}$/.test(p.signatureValue),
  );
  const bytes = message(p);
  const sig = fromHex(p.signatureValue);
  const scheme = 'RSASSA-PKCS1-v1_5';
  const key = await crypto.subtle.importKey(
    'spki',
    Uint8Array.from(atob(spki), (c) => c.charCodeAt(0)),
    { name: scheme, hash: 'SHA-512' },
    false,
    ['verify'],
  );
  if (!(await crypto.subtle.verify(scheme, key, sig, bytes))) throw Error('NIST 서명이 일치하지 않습니다.');
  if ((await sha512(new Uint8Array([...bytes, ...sig]))) !== p.outputValue)
    throw Error('NIST 공개값이 서명 원본과 다릅니다.');
}

// A valid signature alone does not check that this is the value committed to a minute earlier.
export async function verifyNist(pair, at) {
  requireValue(Array.isArray(pair) && pair.length === 2);
  const [before, now] = structuredClone(pair);
  await Promise.all([verifyOne(before, at - minute), verifyOne(now, at)]);
  if (
    before.pulseIndex + 1 !== now.pulseIndex ||
    before.outputValue !== now.history[0] ||
    before.precommitmentValue !== (await sha512(unpack(now.localRandomValue)))
  )
    throw Error('NIST의 직전 서명과 다음 난수에 대한 사전 약속이 이어지지 않습니다.');
  for (const p of [before, now]) {
    Object.freeze(p.history);
    Object.freeze(p.external);
    Object.freeze(p);
  }
  return Object.freeze([before, now]);
}

async function ask(at, signal) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort', stop, { once: true });
  const timeout = setTimeout(stop, 8500);
  try {
    const response = await fetch(nistSource(at), {
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
    });
    if (!response.ok) throw Error();
    const text = await response.text();
    if (text.length > 12000) throw Error();
    return compact(JSON.parse(text).pulse);
  } catch {
    signal?.throwIfAborted();
    throw Error('예약한 NIST 자료가 아직 없거나 연결에 실패했습니다. 같은 시각의 자료를 다시 받으세요.');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', stop);
  }
}

export async function fetchNist(at, signal) {
  const pair = await Promise.all([ask(at - minute, signal), ask(at, signal)]);
  signal?.throwIfAborted();
  return verifyNist(pair, at);
}
