import { TEAM_NAMES, teamIndex } from './teams.mjs';

export const MAX_PEOPLE = 10000;
export const MAX_TICKETS = 10000000;
const authorHeader = /^(닉네임|작성자|댓글작성자|이름|참가자|별명|name|nickname|author)$/i;
const countHeader =
  /^(댓글|댓글수|댓글개수|댓글갯수|댓글횟수|작성댓글수|응모권|응모권수|응모횟수|응모수|개수|수량|횟수|count|comments|tickets)$/i;

export function validName(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= 80 &&
    name === name.trim().normalize('NFC') &&
    !/[\u0000-\u001f\u007f\ud800-\udfff\u2028-\u202e\u2066-\u2069]/u.test(name)
  );
}

export function decodeRoster(buffer) {
  const [a, b] = new Uint8Array(buffer);
  const unicode = a === 255 && b === 254 ? 'utf-16le' : a === 254 && b === 255 ? 'utf-16be' : 'utf-8';
  for (const encoding of [unicode, 'euc-kr']) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(buffer);
    } catch {
      // Some spreadsheet programs save Korean CSV as CP949.
    }
  }
  throw Error('파일을 읽을 수 없어요. UTF-8 텍스트나 CSV로 저장해 주세요.');
}

function fields(line, error, max = 2) {
  const separator = line.includes('\t') ? '\t' : ',';
  const parts = [];
  let text = line;
  for (;;) {
    if (text.startsWith('"')) {
      const quote = /^"((?:[^"]|"")*)"/.exec(text);
      if (!quote) throw error('따옴표가 닫히지 않았어요.');
      parts.push(quote[1].replaceAll('""', '"').trim());
      text = text.slice(quote[0].length).replace(/^ +/, '');
      if (text && !text.startsWith(separator)) throw error('따옴표 뒤를 확인해 주세요.');
    } else {
      const end = text.indexOf(separator);
      parts.push((end === -1 ? text : text.slice(0, end)).trim());
      text = end === -1 ? '' : text.slice(end);
    }
    if (!text) return parts;
    if (parts.length === max) throw error('열 개수를 확인해 주세요. 쉼표가 든 이름은 따옴표로 감싸 주세요.');
    text = text.slice(1).replace(/^ +/, '');
  }
}

export function parseRoster(text) {
  const authors = new Map();
  let total = 0;
  let rows = 0;
  let header = false;
  let countRequired = false;
  for (const [i, raw] of text
    .replace(/^\uFEFF/, '')
    .split(/\r\n?|\n/)
    .entries()) {
    if (!raw.trim()) continue;
    const error = (message) => Error(i + 1 + '번째 줄, ' + message);
    const [name, count] = fields(raw.replace(/^ +| +$/g, ''), error);
    const normalized = name.normalize('NFC');
    if (
      !header &&
      !rows &&
      authorHeader.test(name.replace(/\s/g, '')) &&
      (count === undefined || countHeader.test(count.replace(/\s/g, '')))
    ) {
      header = true;
      countRequired = count !== undefined;
      continue;
    }
    if (!validName(normalized)) throw error('작성자 이름을 1~80자로 입력해 주세요.');
    if ((countRequired || count !== undefined) && !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(count ?? '')) {
      throw error('댓글 수는 1 이상인 정수여야 해요.');
    }
    const tickets = count === undefined ? 1 : Number(count.replaceAll(',', ''));
    if (tickets < 1) throw error('댓글 수는 1 이상이어야 해요.');
    total += tickets;
    if (total > MAX_TICKETS) throw error('전체 댓글 수는 최대 1,000만 개예요.');
    authors.set(normalized, (authors.get(normalized) ?? 0) + tickets);
    if (authors.size > MAX_PEOPLE) throw error('작성자는 최대 10,000명까지 넣을 수 있어요.');
    rows++;
  }
  // A board export and the same comments pasted in another order must give the same receipt.
  const entries = [...authors.keys()].sort().map((name) => [name, authors.get(name)]);
  return { entries, total, rows };
}

export function rosterText(entries) {
  return entries.map(([name, count]) => '"' + name.replaceAll('"', '""') + '"\t' + count).join('\n');
}

export function teamRoster(texts) {
  const members = new Map();
  const sizes = [];
  let total = 0;
  for (const [i, text] of texts.entries()) {
    let roster;
    try {
      roster = parseRoster(text);
    } catch (error) {
      throw Error(TEAM_NAMES[i] + ', ' + error.message);
    }
    sizes.push([roster.entries.length, roster.total]);
    total += roster.total;
    for (const [name, count] of roster.entries) {
      const previous = members.get(name);
      if (previous)
        throw Error(
          '“' +
            name +
            '” 님이 ' +
            TEAM_NAMES[previous[2] - 1] +
            '과 ' +
            TEAM_NAMES[i] +
            '에 겹쳐요. 한 팀에만 넣어 주세요.',
        );
      members.set(name, [name, count, i + 1]);
    }
  }
  if (members.size > MAX_PEOPLE || total > MAX_TICKETS)
    throw Error('세 팀 합계가 작성자 1만 명, 댓글 1천만 개를 넘을 수 없어요.');
  const entries = [...members.keys()].sort().map((name) => members.get(name));
  return { entries, total, sizes };
}

// A single sheet can also carry the team in its first column. Reuse the
// individual parser for name escaping, count validation and duplicate merging.
export function splitTeamSheet(text) {
  const rows = [[], [], []];
  let first = true,
    counted = false;
  for (const [i, line] of text
    .replace(/^\uFEFF/, '')
    .split(/\r\n?|\n/)
    .entries()) {
    if (!line.trim()) continue;
    const error = (msg) => Error(i + 1 + '번째 줄, ' + msg);
    const [group, name, count] = fields(line.replace(/^ +| +$/g, ''), error, 3);
    if (first && /^(팀|팀명|team)$/i.test(group) && authorHeader.test(name?.replace(/\s/g, ''))) {
      first = false;
      counted = count !== undefined;
      if (counted && !countHeader.test(count.replace(/\s/g, ''))) throw error('세 번째 열은 댓글 수예요.');
      continue;
    }
    first = false;
    const lane = teamIndex(group);
    if (lane < 0) throw error('첫 열에 팀을 적어 주세요. 쿠로네 언니, 쿠챠밍, 세키오 또는 1, 2, 3이에요.');
    if (!name || (counted && count === undefined)) throw error('팀, 작성자, 댓글 수를 확인해 주세요.');
    rows[lane].push(rosterText([[name, count ?? 1]]));
  }
  const texts = rows.map((r) => r.join('\n'));
  if (!teamRoster(texts).total) throw Error('비어 있는 명단이에요.');
  return texts;
}
