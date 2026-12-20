import { ALGORITHM as V1, sha256, verify as verifyV1 } from './legacy.mjs';
import { TEAM_NAMES } from './teams.mjs';
import { MAX_PEOPLE, MAX_TICKETS, validName } from './roster.mjs';

export { TEAM_NAMES };
export const ALGORITHM = 'kurone-christmas-comments-v2';

export function checkSetup({ entries, seed, quotas }) {
  if (!Array.isArray(entries) || entries.length < 3 || entries.length > MAX_PEOPLE) {
    throw Error('세 팀에 뽑을 작성자를 3명부터 10,000명까지 넣어 주세요.');
  }
  let total = 0;
  let previous = '';
  for (const item of entries) {
    if (!Array.isArray(item) || item.length !== 2 || !validName(item[0]) || item[0] <= previous) {
      throw Error('작성자 이름, 중복 또는 명단 정렬 순서를 확인해 주세요.');
    }
    const [name, tickets] = item;
    if (!Number.isSafeInteger(tickets) || tickets < 1 || (total += tickets) > MAX_TICKETS) {
      throw Error('1명당 댓글은 1개 이상, 전체 댓글은 최대 1,000만 개예요.');
    }
    previous = name;
  }
  if (
    !Array.isArray(quotas) ||
    quotas.length !== 3 ||
    quotas.some((q) => !Number.isInteger(q) || q < 1 || q > MAX_PEOPLE)
  ) {
    throw Error('세 팀의 인원을 각각 1명 이상으로 정해 주세요.');
  }
  const seats = quotas[0] + quotas[1] + quotas[2];
  if (seats > entries.length) {
    throw Error('총 ' + seats + '명을 뽑으려면 작성자가 ' + (seats - entries.length) + '명 더 필요해요.');
  }
  if (typeof seed !== 'string' || !seed.trim() || seed.length > 256 || /[\ud800-\udfff\u0000-\u001f\u007f]/u.test(seed))
    throw Error('시드는 한 줄에 1~256자로 입력해 주세요.');
  return { total, seats };
}

export async function prepare(config) {
  checkSetup(config);
  const { seed } = config;
  const entries = config.entries.map(([name, tickets]) => [name, tickets]);
  const quotas = [...config.quotas];
  const commitment = await sha256(JSON.stringify([ALGORITHM, entries, seed, quotas]));
  return { algorithm: ALGORITHM, kind: 'setup', entries, seed, quotas, commitment };
}

// The tree stores sums of remaining tickets. Removing an author costs O(log n),
// even when one commenter has many more tickets than everyone else combined.
export class TicketPool {
  constructor(entries) {
    this.entries = entries;
    this.tree = new Uint32Array(entries.length + 1);
    this.total = 0;
    for (let i = 0; i < entries.length; i++) this.change(i + 1, entries[i][1]);
  }

  change(i, amount) {
    this.total += amount;
    for (; i < this.tree.length; i += i & -i) this.tree[i] += amount;
  }

  find(ball) {
    let index = 0;
    for (let bit = 2 ** Math.floor(Math.log2(this.entries.length)); bit; bit >>= 1) {
      const next = index + bit;
      if (next < this.tree.length && this.tree[next] < ball) {
        ball -= this.tree[next];
        index = next;
      }
    }
    const [name, tickets] = this.entries[index];
    return { index, name, tickets };
  }

  take(ball) {
    const { index, name, tickets } = this.find(ball);
    this.change(index + 1, -tickets);
    return { name, tickets };
  }
}

// Two 32-bit words would lose integer precision in JS. The leading 48 bits fit
// exactly, and rejection of the incomplete final interval avoids modulo bias.
const range = 2 ** 48;
async function word(commitment, rank, retry = 0) {
  const hex = await sha256(JSON.stringify([ALGORITHM, commitment, rank, retry]));
  return Number.parseInt(hex.slice(0, 12), 16);
}

export async function draw(config) {
  const setup = await prepare(config);
  const pool = new TicketPool(setup.entries);
  const seats = setup.quotas.reduce((a, b) => a + b);
  const open = [...setup.quotas];
  const winners = [];
  let lane = 0;
  for (let start = 0; start < seats; start += 128) {
    const batch = Array.from({ length: Math.min(128, seats - start) }, (_, i) => word(setup.commitment, start + i + 1));
    for (let sample of await Promise.all(batch)) {
      const rank = winners.length + 1;
      const remaining = pool.total;
      const limit = range - (range % remaining);
      let retry = 0;
      while (sample >= limit) sample = await word(setup.commitment, rank, ++retry);
      const ball = (sample % remaining) + 1;
      while (!open[lane]) lane = (lane + 1) % 3;
      winners.push({ rank, team: lane + 1, ...pool.take(ball), ball, remaining });
      open[lane]--;
      lane = (lane + 1) % 3;
    }
  }
  return { ...setup, kind: 'result', winners };
}

export function groupWinners(record) {
  if (record.algorithm === V1) return record.teams;
  return TEAM_NAMES.map((name, i) => ({
    number: i + 1,
    name,
    members: record.winners.filter((w) => w.team === i + 1),
  }));
}

function matchesShape(record, fields) {
  return record && Object.keys(record).length === fields.length && fields.every((k) => Object.hasOwn(record, k));
}

export async function verify(record, expected = '') {
  expected = expected.trim().toLowerCase();
  if (expected && !/^[0-9a-f]{64}$/.test(expected)) throw Error('확정 지문은 64자리 16진수예요.');
  if (record?.algorithm === V1) return verifyV1(record, expected);
  if (record?.algorithm !== ALGORITHM) throw Error('지원하지 않는 추첨 버전이에요.');
  const keys = ['algorithm', 'kind', 'entries', 'seed', 'quotas', 'commitment'];
  if (record.kind === 'result') keys.push('winners');
  else if (record.kind !== 'setup') throw Error('알 수 없는 기록 종류예요.');
  if (!matchesShape(record, keys)) throw Error('추첨 기록에 누락되거나 추가된 항목이 있어요.');
  const setup = await prepare(record);
  if (setup.commitment !== record.commitment) throw Error('댓글 수, 명단, 시드 또는 팀 정원이 확정 지문과 달라요.');
  if (expected && setup.commitment !== expected) throw Error('미리 공개한 확정 지문과 달라요.');
  const result = await draw(setup);
  if (record.kind === 'result') {
    const supplied = record.winners;
    if (
      !Array.isArray(supplied) ||
      supplied.length !== result.winners.length ||
      result.winners.some((member, i) => {
        const keys = Object.keys(member);
        return !matchesShape(supplied[i], keys) || keys.some((key) => member[key] !== supplied[i][key]);
      })
    )
      throw Error('당첨 순서, 공 번호 또는 팀 배정이 계산 결과와 달라요.');
  }
  return result;
}
