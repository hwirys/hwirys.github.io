export const ALGORITHM = 'kurone-christmas-three-teams-v1';
export const MAX_NAMES = 10000;
export const TEAM_NAMES = ['루돌프 팀', '눈꽃 팀', '트리 팀'];
const encoder = new TextEncoder();

export async function sha256(value) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function parseNames(text) {
  const lines = text
    .split(/\r\n|\n|\r/)
    .map((name) => name.normalize('NFC').trim())
    .filter(Boolean);
  const names = [...new Set(lines)];
  return { names, duplicates: lines.length - names.length };
}

export function validateConfig(config) {
  if (!config || config.algorithm !== ALGORITHM) throw Error('지원하지 않는 추첨 버전입니다.');
  const { names, seed, teamCount, teamSize } = config;
  if (!Array.isArray(names) || names.length < 3 || names.length > MAX_NAMES) {
    throw Error('세 팀을 만들려면 참가자를 3명부터 10,000명까지 입력해 주세요.');
  }
  if (
    names.some(
      (name) =>
        typeof name !== 'string' ||
        !name ||
        name.length > 80 ||
        name !== name.normalize('NFC').trim() ||
        /[\u0000-\u001f\u007f]/u.test(name) ||
        /[\ud800-\udfff]/u.test(name),
    )
  )
    throw Error('이름은 줄바꿈 없는 80자 이내의 문자여야 합니다.');
  if (new Set(names).size !== names.length) throw Error('중복된 이름이 있습니다.');
  if (typeof seed !== 'string' || !seed.trim() || seed.length > 256 || /[\ud800-\udfff]/u.test(seed)) {
    throw Error('시드는 1~256자로 입력해 주세요.');
  }
  if (teamCount !== 3) throw Error('이 추첨은 정확히 세 팀을 만듭니다.');
  if (teamSize !== null && (!Number.isInteger(teamSize) || teamSize < 1 || teamSize * 3 > names.length)) {
    throw Error('팀당 인원의 3배 이상 참가자가 필요해요. 전원을 나누려면 팀당 인원을 비워 주세요.');
  }
  return { algorithm: ALGORITHM, names: [...names], seed, teamCount, teamSize };
}

// Arrays give the public format one unambiguous field order across languages.
export function canonicalInput(config) {
  return JSON.stringify([config.algorithm, config.names, config.seed, config.teamCount, config.teamSize]);
}

export async function prepare(config) {
  const input = validateConfig(config);
  return { ...input, commitment: await sha256(canonicalInput(input)) };
}

export async function draw(config) {
  const prepared = await prepare(config);
  const scores = [];
  // Bounded batches keep large draws responsive without creating 10,000 simultaneous digest jobs.
  for (let start = 0; start < prepared.names.length; start += 128) {
    scores.push(
      ...(await Promise.all(
        prepared.names.slice(start, start + 128).map(async (name, offset) => {
          const ticket = start + offset + 1;
          const score = await sha256(JSON.stringify([ALGORITHM, prepared.commitment, ticket, name]));
          return { ticket, name, score };
        }),
      )),
    );
  }
  scores.sort((a, b) => (a.score < b.score ? -1 : a.score > b.score ? 1 : a.ticket - b.ticket));
  const selectedCount = prepared.teamSize === null ? prepared.names.length : prepared.teamSize * 3;
  const winners = scores.slice(0, selectedCount).map((item, i) => ({ rank: i + 1, ...item }));
  const teams = TEAM_NAMES.map((name, i) => ({
    number: i + 1,
    name,
    members: winners.filter((_, rank) => rank % 3 === i),
  }));
  return { ...prepared, winners, teams };
}

export async function verify(record, expectedCommitment = '') {
  const actual = await draw(record);
  if (actual.commitment !== record.commitment) throw Error('명단, 시드, 인원이 확정 지문과 일치하지 않습니다.');
  if (expectedCommitment && actual.commitment !== expectedCommitment.trim().toLowerCase()) {
    throw Error('추첨 전에 공유한 지문과 일치하지 않습니다.');
  }
  if (Object.hasOwn(record, 'winners')) {
    if (
      !Array.isArray(record.winners) ||
      record.winners.length !== actual.winners.length ||
      actual.winners.some((winner, i) =>
        ['rank', 'ticket', 'name', 'score'].some((key) => winner[key] !== record.winners[i]?.[key]),
      )
    )
      throw Error('기록의 당첨 결과가 재계산 결과와 다릅니다.');
  }
  if (Object.hasOwn(record, 'winners') !== Object.hasOwn(record, 'teams')) {
    throw Error('결과 파일에는 선발 순서와 세 팀 배정이 모두 있어야 합니다.');
  }
  if (Object.hasOwn(record, 'teams')) {
    if (
      !Array.isArray(record.teams) ||
      record.teams.length !== 3 ||
      actual.teams.some((team, i) => {
        const given = record.teams[i];
        return (
          given?.number !== team.number ||
          given?.name !== team.name ||
          !Array.isArray(given?.members) ||
          given.members.length !== team.members.length ||
          team.members.some((member, j) =>
            ['rank', 'ticket', 'name', 'score'].some((key) => member[key] !== given.members[j]?.[key]),
          )
        );
      })
    )
      throw Error('기록의 팀 배정이 재계산 결과와 다릅니다.');
  }
  return actual;
}
