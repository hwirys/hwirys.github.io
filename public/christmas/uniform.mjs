import { MAX_TICKETS } from './roster.mjs';

export const PRACTICE = 'kurone-christmas-practice-v8';
export const DEVICE = 'kurone-christmas-device-v7';

// Equal whole blocks of N outcomes are admissible. Never round the source word to a JS Number.
export function ticketAt(word, size, bits) {
  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > MAX_TICKETS ||
    !Number.isInteger(bits) ||
    bits < 1 ||
    bits > 256
  )
    throw Error('공의 수와 난수 길이를 확인하세요.');
  const space = 1n << BigInt(bits);
  const n = BigInt(size);
  if (typeof word !== 'bigint' || word < 0n || word >= space || n > space)
    throw Error('난수가 지정된 범위를 벗어났습니다.');
  const limit = space - (space % n);
  return word < limit ? Number(word % n) + 1 : null;
}

export function deviceWord(size) {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const nonce = Array.from(bytes, (v) => v.toString(16).padStart(2, '0')).join('');
    if (ticketAt(BigInt('0x' + nonce), size, 256) !== null) return nonce;
  }
}

// Rank 1, 2 and 3 consume non-overlapping 20-byte strings. Never reuse NIST bits across teams.
export function mixedWord(pulse, rank) {
  if (![1, 2, 3].includes(rank)) throw Error('K6는 팀별로 한 명씩 뽑습니다.');
  const local = pulse.nist[1].localRandomValue.slice(40 * (rank - 1), 40 * rank);
  const drand = pulse.randomness.slice(0, 40);
  const word = BigInt('0x' + local) ^ BigInt('0x' + drand);
  return { local, drand, word };
}

export function mixedTicket(pulse, rank, size) {
  let current = pulse;
  const extra = pulse.extra ?? [];
  for (let i = 0; i <= extra.length; i++) {
    const ball = ticketAt(mixedWord(current, rank).word, size, 160);
    if (ball !== null) {
      if (i !== extra.length) throw Error('이미 번호가 정해진 뒤에 다른 난수를 붙일 수 없습니다.');
      return ball;
    }
    current = extra[i];
  }
  return null;
}
