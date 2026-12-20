import { sha256 } from './legacy.mjs';
import {
  PUBLIC,
  TIMED,
  MIXED,
  isTimed,
  firstRelease,
  QUICKNET,
  parseCode,
  reserveRound,
  validRound,
  watchCode,
  scheduledRound,
  roundFor,
  usesDrand,
} from './beacon.mjs';
import { verifySources, scheduleOf } from './sources.mjs';
import { DEVICE, PRACTICE, deviceWord, mixedTicket, ticketAt } from './uniform.mjs';
import { canonicalCode, issueStamp, verifyStamp } from './timestamp.mjs';
import { ALGORITHM as PREVIOUS, TEAM_NAMES, TicketPool, checkSetup, verify as verifyOld } from './draw.mjs';

export const LIVE = 'kurone-christmas-live-v3';
const hex = /^[a-f0-9]{64}$/;
const range = 2 ** 48;
const hash = (...parts) => sha256(JSON.stringify(parts));
export const linked = (record) =>
  record.algorithm === LIVE || record.algorithm === DEVICE || record.algorithm === PRACTICE || usesDrand(record);
export const personal = (record) => isTimed(record) && record.mode === 'check';

function randomValue() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isSeparate(record) {
  return record.entries[0]?.length === 3;
}

// Replaying a completed file may only disclose the rounds the viewer has reached.
export function through(record, count) {
  if (!Number.isInteger(count) || count < 0 || count > record.winners.length) throw Error('회차를 확인해 주세요.');
  if (count === record.winners.length) return record;
  const winners = record.winners.slice(0, count);
  if (!linked(record)) return { ...record, winners };
  return { ...record, kind: count ? 'progress' : 'setup', winners, proof: winners.at(-1)?.proof ?? record.commitment };
}

// Reconstruct the numbered intervals in the order that a viewer sees on the roster.
// This linear scan is independent of the tree used to look up a winning ball.
export function rangesAt(record, rank) {
  const w = record.winners[rank - 1];
  if (!w) throw Error('회차를 확인해 주세요.');
  const out = new Set(record.winners.slice(0, rank - 1).map((a) => a.name));
  const rows = [];
  let end = 0;
  for (const [name, n, team] of record.entries) {
    if ((team && team !== w.team) || out.has(name)) continue;
    const start = end + 1;
    end += n;
    rows.push({ name, start, end });
  }
  return rows;
}

export function ballDigest({ previous, rank, team, remaining, nonce, retry }, algorithm = LIVE) {
  return hash(algorithm, 'ball', previous, rank, team, remaining, nonce, retry);
}

export function checkEvent(input) {
  const { entries, quotas, challenge } = input;
  if (!Array.isArray(entries) || entries.some((row) => !Array.isArray(row))) throw Error('명단을 확인해 주세요.');
  const separate = isSeparate(input);
  const counts = [0, 0, 0];
  for (const item of entries) {
    if (item.length !== (separate ? 3 : 2)) throw Error('명단의 팀 구분을 확인해 주세요.');
    if (separate) {
      if (![1, 2, 3].includes(item[2])) throw Error('작성자마다 팀을 하나씩 정해 주세요.');
      counts[item[2] - 1]++;
    }
  }
  const checked = checkSetup({ entries: entries.map((row) => row.slice(0, 2)), seed: LIVE, quotas });
  if (separate)
    for (const [i, count] of counts.entries()) {
      if (count < quotas[i]) throw Error(TEAM_NAMES[i] + '에 작성자가 ' + (quotas[i] - count) + '명 더 필요해요.');
    }
  if (
    typeof challenge !== 'string' ||
    challenge.length > 160 ||
    /[\ud800-\udfff\u0000-\u001f\u007f]/u.test(challenge)
  ) {
    throw Error('공개 검증 문구는 160자 이내 한 줄로 적어 주세요.');
  }
  return checked;
}

function sameFields(given, fields) {
  return (
    given &&
    typeof given === 'object' &&
    !Array.isArray(given) &&
    Object.keys(given).length === fields.length &&
    fields.every((name) => Object.hasOwn(given, name))
  );
}

function compareHex(value, expected, message) {
  const text = expected.trim().toLowerCase();
  if (text && !hex.test(text)) throw Error('검증값은 64자리 16진수예요.');
  if (text && value !== text) throw Error(message);
}

async function header(input, mode, id, algorithm = LIVE) {
  if (algorithm === PRACTICE && mode !== 'demo') throw Error('서버에 기록된 데모를 실전으로 바꿀 수 없습니다.');
  if (![LIVE, DEVICE, PRACTICE].includes(algorithm)) throw Error('이 기기 추첨 방식을 지원하지 않아요.');
  if (!['demo', 'live'].includes(mode) || typeof id !== 'string' || !hex.test(id))
    throw Error('진행 구분과 추첨 ID를 확인해 주세요.');
  checkEvent(input);
  const entries = input.entries.map((row) => row.slice());
  const quotas = input.quotas.slice(),
    challenge = input.challenge;
  const commitment = await hash(algorithm, 'start', mode, id, entries, quotas, challenge);
  return {
    algorithm,
    kind: 'setup',
    mode,
    id,
    entries,
    quotas,
    challenge,
    commitment,
    winners: [],
    proof: commitment,
  };
}

async function publicHeader(input, round) {
  if (!validRound(round)) throw Error('공개 난수 회차를 확인해 주세요.');
  checkEvent({ ...input, challenge: '' });
  const entries = input.entries.map((row) => row.slice()),
    quotas = input.quotas.slice();
  // There is no presenter-selected ID, seed, message or click time in this draw.
  const commitment = await hash(PUBLIC, 'start', QUICKNET, round, entries, quotas);
  const beacon = Object.freeze({ chain: QUICKNET, round, signature: null, randomness: null });
  return {
    algorithm: PUBLIC,
    kind: 'setup',
    mode: 'live',
    entries,
    quotas,
    beacon,
    commitment,
    winners: [],
    proof: commitment,
  };
}

async function timedHeader(input, round, interval, stamp, algorithm = TIMED) {
  const { seats } = checkEvent({ ...input, challenge: '' });
  scheduledRound(round, interval, seats);
  if (algorithm === MIXED) {
    if (!isSeparate(input) || seats !== 3) throw Error('K6는 팀별 명단에서 한 명씩, 총 세 명을 뽑습니다.');
    firstRelease({ round, mixed: true });
  }
  const entries = input.entries.map((row) => row.slice());
  const quotas = input.quotas.slice();
  // The signed timestamp certifies the code. Its serial and signature never add host-selectable randomness.
  const commitment = await hash(algorithm, 'start', QUICKNET, round, interval, entries, quotas);
  const record = {
    algorithm,
    kind: 'setup',
    mode: stamp === null ? 'check' : 'live',
    entries,
    quotas,
    beacon: Object.freeze({ chain: QUICKNET, round, interval }),
    stamp,
    commitment,
    winners: [],
    proof: commitment,
  };
  if (stamp !== null) await verifyStamp(watchCode(record), stamp);
  return record;
}

// A public timetable and an independently collected roster are sufficient, even if the host
// withholds the draw files. A computed plan is not a timestamped reservation.
export async function planSetup(input, first, interval, expected = '', stamp = null) {
  const parsed = parseCode(expected);
  const mixed = parsed?.interval ? parsed.mixed : input.mixed;
  const setup = await timedHeader(input, first, interval, null, mixed ? MIXED : TIMED);
  const code = watchCode(setup);
  if (expected.trim() && (parsed ? canonicalCode(parsed) !== code : expected.trim().toLowerCase() !== setup.commitment))
    throw Error('사전 코드와 달라요. 시각, 간격, 팀별 명단, 댓글 수와 뽑을 인원을 확인해 주세요.');
  if (stamp !== null) {
    await verifyStamp(code, stamp);
    setup.stamp = stamp;
    setup.mode = 'live';
  }
  return setup;
}

export async function matchSetup(input, code, stamp = null) {
  const expected = parseCode(code);
  if (!expected) throw Error('방송에서 미리 받은 K6, K5 또는 K4 코드를 넣어 주세요.');
  if (expected.interval) return planSetup(input, expected.round, expected.interval, code, stamp);
  const setup = await publicHeader(input, expected.round);
  if (watchCode(setup) !== canonicalCode(expected))
    throw Error('사전 코드와 달라요. 팀별 명단, 댓글 수와 뽑을 인원을 확인해 주세요.');
  return setup;
}

// Only the next scheduled pulse can be staged. No unannounced pulses enter a saved record.
export class LiveDraw {
  #ready = null;
  #practice = null;

  static async practice(input, source) {
    const session = new LiveDraw(await header(input, 'demo', randomValue(), PRACTICE));
    session.#practice = source;
    return session;
  }

  static async create(input, mode) {
    return new LiveDraw(await header(input, mode, randomValue()));
  }

  static async device(input, mode) {
    return new LiveDraw(await header(input, mode, randomValue(), DEVICE));
  }

  // A shared rehearsal replays the already published demo draws only. It cannot import a live mode.
  static async demoReplay(roster, id, nonces, proof, algorithm = LIVE) {
    if (!Array.isArray(nonces) || !nonces.length || nonces.length > 3 || !hex.test(proof))
      throw Error('데모 검증 주소가 올바르지 않습니다.');
    const session = new LiveDraw(await header(roster, 'demo', id, algorithm));
    for (const nonce of nonces) await session.#append(nonce);
    if (session.record.proof !== proof) throw Error('데모 결과와 검증값이 일치하지 않습니다.');
    return session.record;
  }

  static async reserve(input, seconds = 60, signal) {
    checkEvent({ ...input, challenge: '' });
    const round = await reserveRound(seconds, signal);
    return new LiveDraw(await publicHeader(input, round));
  }

  static async reserveTimed(input, seconds = 60, interval = 12, signal) {
    const { seats } = checkEvent({ ...input, challenge: '' });
    scheduledRound(1, interval, seats);
    const first = await reserveRound(seconds, signal, input.firstRound, input.mixed);
    const base = await timedHeader(input, first, interval, null, input.mixed ? MIXED : TIMED);
    base.stamp = await issueStamp(watchCode(base), signal);
    base.mode = 'live';
    return new LiveDraw(base);
  }

  get remaining() {
    return this.pools[this.lane].total;
  }

  get pulse() {
    return isTimed(this.record) ? this.#ready : this.record.beacon?.signature ? this.record.beacon : null;
  }

  async acceptPulse(response, saved = false) {
    const { beacon } = this.record;
    if (!beacon) throw Error('공개 난수 추첨에서만 사용할 수 있어요.');
    const rank = this.record.winners.length + 1;
    const verified = await verifySources(
      response,
      roundFor(this.record, rank),
      scheduleOf(this.record),
      saved,
      rank,
      this.remaining,
    );
    if (this.record.algorithm === MIXED) {
      const initial = this.record.winners[0]?.pulse.nist;
      if (initial && initial[1].outputValue !== verified.nist[1].outputValue)
        throw Error('첫 회차에서 확인한 NIST 자료와 달라요.');
      if (mixedTicket(verified, rank, this.remaining) === null)
        throw Error('허용 구간을 벗어났습니다. 예정된 다음 회차의 서명이 필요합니다.');
    }
    if (isTimed(this.record)) {
      if (this.pending || this.record.kind === 'result' || rank !== this.record.winners.length + 1)
        throw Error('이미 지나간 회차의 서명이에요.');
      this.#ready = verified;
      return;
    }
    if (this.record.beacon.signature && this.record.beacon.signature !== verified.signature)
      throw Error('확인한 서명을 변경할 수 없습니다.');
    this.record.beacon = verified;
  }

  constructor(record) {
    this.record = record;
    this.pools = isSeparate(record)
      ? TEAM_NAMES.map((_, i) => new TicketPool(record.entries.filter((row) => row[2] === i + 1)))
      : Array(3).fill(new TicketPool(record.entries));
    this.open = record.quotas.slice();
    this.lane = 0;
    this.pending = false;
  }

  async next() {
    if (this.pending || this.record.kind === 'result') throw Error('현재 추첨을 먼저 확인해 주세요.');
    this.pending = true;
    try {
      if (this.record.algorithm === PRACTICE) {
        if (!this.#practice) throw Error('저장한 데모 기록은 재생만 할 수 있습니다.');
        const rank = this.record.winners.length + 1;
        const { id, word } = await this.#practice(rank);
        if (rank === 1) Object.assign(this.record, await header(this.record, 'demo', id, PRACTICE));
        if (id !== this.record.id) throw Error('처음 받은 연습 번호가 바뀌었습니다.');
        return await this.#append(word);
      }
      if (this.record.algorithm === DEVICE) return await this.#append(deviceWord(this.remaining));
      return await this.#append(this.record.algorithm === LIVE ? randomValue() : null);
    } finally {
      this.pending = false;
    }
  }

  async #append(localNonce) {
    const record = this.record,
      previous = record.proof,
      rank = record.winners.length + 1;
    const { algorithm, beacon } = record;
    const pulse = this.pulse;
    if (usesDrand(record) && !pulse?.randomness) throw Error('예약한 공개 난수의 서명을 먼저 확인해 주세요.');
    let nonce = localNonce;
    if (algorithm === MIXED) {
      // Bind the receipt to both signed streams; this hash does not choose the ball.
      const inputs = [pulse, ...(pulse.extra ?? [])].map((p) => [
        p.round,
        p.randomness,
        p.nist[0].outputValue,
        p.nist[1].outputValue,
      ]);
      nonce = await hash(MIXED, 'sources', record.commitment, rank, inputs);
    }
    if (algorithm === TIMED) nonce = await hash(TIMED, 'nonce', record.commitment, rank, pulse.round, pulse.randomness);
    if (algorithm === PUBLIC) nonce = await hash(PUBLIC, 'nonce', record.commitment, beacon.randomness, rank);
    if (typeof nonce !== 'string' || !hex.test(nonce)) throw Error(rank + '번째 난수가 올바르지 않아요.');
    const team = this.lane + 1,
      pool = this.pools[this.lane],
      remaining = pool.total;
    const lock = await hash(algorithm, 'lock', previous, rank, team, nonce);
    let ball,
      retry = 0;
    if (algorithm === MIXED) {
      retry = pulse.extra?.length ?? 0;
      ball = mixedTicket(pulse, rank, remaining);
    } else if (algorithm === DEVICE || algorithm === PRACTICE) {
      ball = ticketAt(BigInt('0x' + nonce), remaining, 256);
    } else {
      const limit = range - (range % remaining);
      let sample;
      retry = -1;
      do {
        const digest = await ballDigest({ previous, rank, team, remaining, nonce, retry: ++retry }, algorithm);
        sample = Number.parseInt(digest.slice(0, 12), 16);
      } while (sample >= limit);
      ball = (sample % remaining) + 1;
    }
    if (ball === null) throw Error('균등한 번호를 만들 수 없는 구간의 값입니다.');
    const { name, tickets } = pool.find(ball);
    const proof = await hash(
      algorithm,
      'proof',
      previous,
      rank,
      team,
      lock,
      nonce,
      remaining,
      retry,
      ball,
      name,
      tickets,
    );
    const winner = { rank, team, name, tickets, ball, remaining, previous, nonce, lock, retry, proof };
    if (isTimed(record)) winner.pulse = pulse;
    // Commit mutations together once hashing succeeds so interruption cannot
    // remove a ticket without also recording its receipt.
    pool.take(ball);
    record.proof = proof;
    record.winners.push(winner);
    this.#ready = null;
    this.open[this.lane]--;
    record.kind = this.open.some((n) => n > 0) ? 'progress' : 'result';
    if (record.kind !== 'result')
      do {
        this.lane = (this.lane + 1) % 3;
      } while (!this.open[this.lane]);
    return winner;
  }

  static async restore(file, expected = '', end = '') {
    if (isTimed(file) && !file.stamp) throw Error('예약 추첨 파일에는 시각 증명이 필요합니다.');
    return LiveDraw.#restore(file, expected, end);
  }

  static async reviewPersonal(view, expected) {
    if (!personal(view) || view.stamp !== null || !parseCode(expected)?.interval)
      throw Error('내 명단과 사전 코드로 직접 계산한 경우에만 사용할 수 있어요.');
    return LiveDraw.#restore(view, expected, '');
  }

  static async #restore(file, expected, end) {
    const remote = usesDrand(file);
    const timed = isTimed(file);
    const base = timed
      ? await timedHeader(file, file.beacon?.round, file.beacon?.interval, file.stamp, file.algorithm)
      : remote
        ? await publicHeader(file, file.beacon?.round)
        : await header(file, file.mode, file.id, file.algorithm);
    if (
      !sameFields(file, Object.keys(base)) ||
      file.algorithm !== base.algorithm ||
      file.mode !== base.mode ||
      !Array.isArray(file.winners)
    )
      throw Error('기록 형식이 달라요.');
    if (file.commitment !== base.commitment) throw Error('명단, 팀, 정원 또는 추첨 조건이 사전 지문과 달라요.');
    const code = parseCode(expected);
    if (code && (!remote || canonicalCode(code) !== watchCode(base)))
      throw Error('방송에서 예약한 난수 회차나 코드와 달라요.');
    compareHex(base.commitment, code?.commitment ?? expected, '미리 공개한 확정 지문과 달라요.');
    const session = new LiveDraw(base);
    if (remote) {
      const beacon = file.beacon;
      if (!sameFields(beacon, Object.keys(base.beacon)) || beacon.chain !== QUICKNET)
        throw Error('drand Quicknet 정보가 잘못됐어요.');
      if (!timed && (beacon.signature !== null || beacon.randomness !== null)) await session.acceptPulse(beacon);
    }
    for (const provided of file.winners) {
      if (base.kind === 'result') throw Error('정원을 넘어선 당첨 기록이 있어요.');
      if (timed) {
        const pulse = provided?.pulse;
        if (
          (file.algorithm === TIMED && !sameFields(pulse, ['chain', 'round', 'signature', 'randomness'])) ||
          pulse?.chain !== QUICKNET
        )
          throw Error('해당 회차의 공개 난수 정보가 잘못됐어요.');
        await session.acceptPulse(pulse, true);
      }
      const actual = await session.#append(provided?.nonce);
      const keys = Object.keys(actual);
      // All fields of pulse have already been checked by acceptPulse, including its derived randomness.
      if (!sameFields(provided, keys) || keys.some((k) => k !== 'pulse' && actual[k] !== provided[k])) {
        throw Error(actual.rank + '번째 당첨자, 공 번호 또는 검증값이 일치하지 않아요.');
      }
    }
    if (file.kind !== base.kind || file.proof !== base.proof)
      throw Error('마지막 검증값이나 진행 상태가 일치하지 않아요.');
    compareHex(base.proof, end, '공개된 마지막 검증값과 달라요.');
    return session;
  }
}

export async function audit(file, expected = '', end = '') {
  if (file && linked(file)) return (await LiveDraw.restore(file, expected, end)).record;
  if (end.trim()) throw Error('이전 버전은 확정 지문만 대조할 수 있어요.');
  const result = await verifyOld(file, expected);
  return result;
}

export function replayable(record) {
  return record.algorithm === PREVIOUS || linked(record);
}
