import { EVENT } from './attendance.mjs';
import { verifyTimestamp } from './timestamp.mjs';
export const captureCode = ({ at, root, rows, comparison }) =>
  JSON.stringify(
    comparison ? [EVENT, 'capture-v2', at, root, rows, comparison] : [EVENT, 'capture-v1', at, root, rows],
  );
const validCount = (n) => Number.isSafeInteger(n) && n >= 0;
const validRoot = (text) => typeof text === 'string' && /^[\w-]{43}$/.test(text);

export async function checkCapture(capture) {
  if (
    !capture ||
    Object.keys(capture).sort().join(',') !==
      (capture.comparison ? 'at,comparison,root,rows,stamp' : 'at,root,rows,stamp') ||
    !Number.isSafeInteger(capture.at) ||
    !validRoot(capture.root) ||
    !Array.isArray(capture.rows)
  )
    throw Error('수집 기록의 형식이 다릅니다.');
  const seen = await verifyTimestamp(captureCode(capture), capture.stamp);
  if (capture.at > seen + 1000) throw Error('수집 시각이 시각 증명보다 늦습니다.');
  let total = 0,
    example = 0,
    posts = 0,
    other = 0,
    late = 0,
    images = 0;
  for (const row of capture.rows) {
    if (!Array.isArray(row) || row.length !== 7 || row.some((n) => !Number.isSafeInteger(n) || n < 0))
      throw Error('게시물별 수집 수치가 올바르지 않습니다.');
    const [sample, listed, article, count, invalid, after, photo] = row;
    if (listed !== article || article !== count || sample > 1 || count !== invalid + after + photo)
      throw Error('게시판 표시 수, 글의 댓글 수, 수집 건수가 다릅니다.');
    total += count;
    if (sample) example += count;
    else {
      posts++;
      other += invalid;
      late += after;
      images += photo;
    }
  }
  if (capture.rows.length !== posts + 1 || !posts) throw Error('예시 글 또는 참여 글 수를 확인해 주세요.');
  const result = { seen, total, example, posts, late, other, images, root: capture.root };
  if (capture.comparison) {
    const { retained, matched, retries } = capture.comparison;
    if (
      Object.keys(capture.comparison).sort().join(',') !== 'matched,retained,retries' ||
      !validRoot(retained) ||
      !validCount(matched) ||
      matched > total ||
      !Array.isArray(retries)
    )
      throw Error('이전 수집본의 대조 내역을 확인할 수 없습니다.');
    const seenPosts = new Set();
    let recovered = 0;
    for (const trial of retries) {
      if (!Array.isArray(trial) || trial.length !== 2 || !trial.every(validCount))
        throw Error('재수집 기록의 형식이 다릅니다.');
      const [index, partial] = trial;
      const count = capture.rows[index]?.[3];
      if (count === undefined || partial >= count || seenPosts.has(index))
        throw Error('처음 읽은 수와 재수집한 수가 맞지 않습니다.');
      seenPosts.add(index);
      recovered += count - partial;
    }
    result.comparison = { retained, matched, added: total - matched, recovered };
  }
  return result;
}

export async function compareCaptures(first, last) {
  const [before, after] = await Promise.all([first, last].map(checkCapture));
  const equal = before.root === after.root;
  const c = after.comparison;
  if (
    after.seen <= before.seen ||
    last.at < first.at ||
    after.posts < before.posts ||
    after.total < before.total ||
    (equal && JSON.stringify(first.rows) !== JSON.stringify(last.rows)) ||
    (c && (c.retained !== before.root || c.matched !== before.total || equal !== (c.added === 0)))
  )
    throw Error('먼저 수집한 댓글 수나 재계산한 내용 지문이 다릅니다.');
  return { before, after, equal };
}
export function describeComparison({ before, after, equal }) {
  if (!after.comparison) return equal ? '두 시점의 전체 지문 일치.' : '두 시점의 전체 지문이 다릅니다.';
  const { added, recovered } = after.comparison;
  return (
    '기존 ' +
    before.total +
    '건의 지문 일치. 새 댓글 ' +
    added +
    '건.' +
    (recovered ? ' 처음에 빠진 ' + recovered + '건은 다시 읽어 반영했습니다.' : '')
  );
}

export async function checkCoverage(data, close) {
  if (!Array.isArray(data.coverage) || data.coverage.length !== 2) throw Error('두 시점의 수집 기록이 필요합니다.');
  const result = await compareCaptures(...data.coverage);
  const { before, after } = result;
  if (
    before.seen >= close ||
    (data.asOf >= close && !after.comparison) ||
    after.seen > data.asOf + 1000 ||
    (data.asOf >= close && data.coverage[1].at < close) ||
    after.posts !== data.entries.length ||
    after.images !== data.classes.length ||
    after.images !== data.counts[1]
  )
    throw Error('수집 시각, 댓글 수 또는 출석 집계의 연결이 끊어졌습니다.');
  return result;
}
