import { teamRoster, rosterText, validName } from './roster.mjs';
import { TEAM_NAMES } from './teams.mjs';

export const EVENT = 'kurone-attendance-31686587-26-2026';
const close = Date.parse('2026-12-21T00:00:00+09:00');

function dateOnly(day) {
  if (typeof day !== 'string' || !/^2026-\d\d-\d\d$/.test(day)) return false;
  const time = Date.parse(day + 'T00:00:00.000Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day && day <= '2026-12-20';
}

export function mainTeam(subject) {
  const tags = [
    ...String(subject)
      .normalize('NFKC')
      .matchAll(/\[([^\]]+)\]/g),
  ].map((m) => m[1].replace(/\s/g, ''));
  const choices = TEAM_NAMES.filter((name) => tags.includes(name.replaceAll(' ', '')));
  if (choices.length !== 1) throw Error('제목에 [쿠로네 언니], [쿠챠밍], [세키오] 중 하나가 필요해요.');
  return TEAM_NAMES.indexOf(choices[0]);
}

// This checks the supplied evidence index. An index alone cannot establish that a screenshot
// was genuine or that no eligible post was left out. Keep manual counts separate from image checks.
export function attendanceReport(bundle) {
  if (bundle?.event !== EVENT || !Array.isArray(bundle.posts) || bundle.posts.length > 10000)
    throw Error('이 카페의 출석 집계 파일이 아니에요.');
  const posts = new Set(),
    comments = new Set(),
    manual = new Set();
  const seen = new Set(),
    photos = new Map(),
    lanes = [[], [], []];
  const totals = { reviewed: 0, manual: 0, repeat: 0, late: 0, ignored: 0, example: 0, estimated: 0 };
  const rows = [];
  const authors = new Map();
  for (const item of bundle.posts) {
    if (!Number.isSafeInteger(item?.id) || item.id < 1 || posts.has(item.id))
      throw Error('게시글 번호가 없거나 중복됐어요.');
    posts.add(item.id);
    if (/<\s*예시\s*>/.test(item.subject)) {
      totals.example++;
      continue;
    }
    const name = typeof item.author === 'string' ? item.author.trim().normalize('NFC') : '';
    const team = mainTeam(item.subject);
    if (!validName(name) || (authors.has(name) && authors.get(name) !== team))
      throw Error('작성자가 없거나 두 팀에 겹칩니다. 글 번호 ' + item.id);
    if (manual.has(name) || ('manualCount' in item && authors.has(name)))
      throw Error('진행자 확인 수량과 이미지 집계를 같은 작성자에게 더할 수 없어요.');
    authors.set(name, team);
    if ('manualCount' in item) {
      const count = item.manualCount;
      if (!Number.isSafeInteger(count) || count < 1 || count > 10000000 || 'comments' in item)
        throw Error('진행자 확인 수량을 확인해 주세요.');
      manual.add(name);
      totals.manual += count;
      lanes[team].push([name, count]);
      continue;
    }
    if (!Array.isArray(item.comments)) throw Error('댓글이나 진행자 확인 수량이 필요해요.');
    for (const comment of item.comments) {
      if (!Number.isSafeInteger(comment?.id) || comment.id < 1 || comments.has(item.id + '/' + comment.id))
        throw Error('댓글 번호가 없거나 같은 댓글이 두 번 들어왔어요.');
      comments.add(item.id + '/' + comment.id);
      if (comment.own !== true || !comment.image) {
        totals.ignored++;
        continue;
      }
      if (!Number.isSafeInteger(comment.postedAt) || comment.postedAt <= 0)
        throw Error('댓글 등록 시각을 확인해 주세요.');
      if (comment.postedAt >= close) {
        totals.late++;
        continue;
      }
      const channel = TEAM_NAMES.indexOf(comment.channel);
      if (
        !dateOnly(comment.day) ||
        channel < 0 ||
        typeof comment.image !== 'string' ||
        !/^[a-f0-9]{64}$/.test(comment.image)
      ) {
        throw Error(item.id + '번 글의 방송 시작일, 방송 이름, 이미지 지문을 확인해 주세요.');
      }
      const day = comment.day;
      const posted = new Date(comment.postedAt + 9 * 3600000).toISOString().slice(0, 10);
      if (day > posted) throw Error('출석일이 댓글보다 늦어요. 글 번호 ' + item.id);
      rows.push({ name, team, channel, day, comment, article: item.id });
    }
  }
  rows.sort((a, b) => a.comment.postedAt - b.comment.postedAt || a.article - b.article || a.comment.id - b.comment.id);
  for (const { name, team, day, channel, comment } of rows) {
    const key = JSON.stringify([name, day, channel]);
    const previous = photos.get(comment.image);
    if (previous && previous !== key)
      throw Error('같은 이미지가 다른 출석 기록에도 있어요. 원본 대조 후 하나만 남겨 주세요.');
    photos.set(comment.image, key);
    if (seen.has(key)) {
      totals.repeat++;
      continue;
    }
    seen.add(key);
    lanes[team].push([name, 1]);
    totals.reviewed++;
    if (comment.review) totals.estimated++;
  }
  const texts = lanes.map(rosterText);
  const roster = teamRoster(texts);
  if (roster.sizes.some(([people]) => !people)) throw Error('세 팀의 출석 자료를 모두 확인해 주세요.');
  const notes = [
    '이미지 대조 ' + totals.reviewed + '개',
    '진행자 확인 ' + totals.manual + '개',
    '중복 제외 ' + totals.repeat + '개',
  ];
  if (totals.estimated) notes.push('날짜나 방송명 보완 ' + totals.estimated + '개');
  if (totals.late + totals.ignored) notes.push('기한 또는 조건으로 제외 ' + (totals.late + totals.ignored) + '개');
  if (totals.example) notes.push('예시 제외 ' + totals.example + '글');
  const description = notes.join(', ');
  return { texts, roster, totals, description };
}
