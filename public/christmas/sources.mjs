import { fetchNist, verifyNist } from './nist.mjs';
import { MIXED, firstRelease, roundTime, verifyPulse, fetchPulse } from './beacon.mjs';
import { mixedTicket } from './uniform.mjs';

// The last normal slot is at most 240 seconds after the first. A rejected 160-bit word
// consumes the same team's slot in the next five-minute block, never a host-selected round.
const stride = 100;
const scheduled = (plan, retry) => firstRelease({ round: plan.round + stride * retry, mixed: true });
export const scheduleOf = (record) => ({ ...record.beacon, mixed: record.algorithm === MIXED });

function checkFields(raw, saved, main) {
  const keys = ['round', 'signature', 'nist'];
  if (main && raw.extra !== undefined) {
    if (!Array.isArray(raw.extra) || !raw.extra.length) throw Error('추가 공개 난수 형식을 확인하세요.');
    keys.push('extra');
  }
  if (saved) keys.push('chain', 'randomness');
  else for (const k of ['chain', 'randomness']) if (Object.hasOwn(raw, k)) keys.push(k);
  if (keys.sort().join(',') !== Object.keys(raw).sort().join(','))
    throw Error('K6에는 두 출처의 서명 자료가 모두 필요합니다.');
}

async function authenticate(raw, target, plan, retry, saved) {
  if (!raw?.nist) throw Error('K6 공개 난수에 NIST 원본 두 건이 필요합니다.');
  checkFields(raw, saved, retry === 0);
  const [pulse, nist] = await Promise.all([
    verifyPulse(raw, target + stride * retry),
    verifyNist(raw.nist, scheduled(plan, retry)),
  ]);
  return Object.freeze({ ...pulse, nist });
}

function assemble(base, extra) {
  return extra.length ? Object.freeze({ ...base, extra: Object.freeze(extra.slice()) }) : base;
}

export async function verifySources(raw, target, plan, saved = false, rank, size) {
  if (!plan.mixed) return verifyPulse(raw, target);
  const base = await authenticate(raw, target, plan, 0, saved);
  const extra = [];
  for (const next of raw.extra ?? []) {
    // Viewers without a roster only check signatures. A checked draw must also justify each retry.
    if (size && mixedTicket(assemble(base, extra), rank, size) !== null)
      throw Error('이미 당첨 번호가 나왔습니다. 다른 회차로 바꿀 수 없습니다.');
    extra.push(await authenticate(next, target, plan, extra.length + 1, saved));
  }
  return assemble(base, extra);
}

export async function fetchSources(target, plan, signal, known) {
  if (!plan.mixed) return fetchPulse(target, signal);
  const at = scheduled(plan, 0);
  const [pulse, nist] = await Promise.all([
    fetchPulse(target, signal),
    known ? verifyNist(known, at) : fetchNist(at, signal),
  ]);
  signal?.throwIfAborted();
  return Object.freeze({ ...pulse, nist });
}

// Only called by the online host / observer. Replaying a receipt is always offline.
export async function completeSources(pulse, plan, rank, size, signal) {
  if (!plan.mixed) return pulse;
  const extra = [...(pulse.extra ?? [])];
  while (mixedTicket(assemble(pulse, extra), rank, size) === null) {
    const shift = (extra.length + 1) * stride;
    const target = pulse.round + shift;
    if (Date.now() < roundTime(target))
      throw Error('균등한 범위 밖의 값입니다. 예정된 추가 회차 #' + target + ' 공개 후 다시 확인하세요.');
    extra.push(await fetchSources(target, { ...plan, round: plan.round + shift }, signal));
  }
  return assemble(pulse, extra);
}

export function portablePulse(pulse) {
  const { round, signature, nist, extra } = pulse;
  if (!nist) return { round, signature };
  return extra ? { round, signature, nist, extra: extra.map(portablePulse) } : { round, signature, nist };
}
