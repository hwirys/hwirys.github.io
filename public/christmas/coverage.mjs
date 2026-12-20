import { EVENT } from './attendance.mjs';
import { verifyTimestamp } from './timestamp.mjs';
export const captureCode = ({ at, root, rows }) => JSON.stringify([EVENT, 'capture-v1', at, root, rows]);

export async function checkCapture(capture) {
  if (
    !capture ||
    Object.keys(capture).sort().join(',') !== 'at,root,rows,stamp' ||
    !Number.isSafeInteger(capture.at) ||
    !/^[\w-]{43}$/.test(capture.root) ||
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
  return { seen, total, example, posts, late, other, images, root: capture.root };
}

export async function checkCoverage(data, close) {
  if (!Array.isArray(data.coverage) || data.coverage.length !== 2) throw Error('두 시점의 수집 기록이 필요합니다.');
  const [before, after] = await Promise.all(data.coverage.map(checkCapture));
  if (
    before.seen >= close ||
    after.seen <= before.seen ||
    after.seen > data.asOf + 1000 ||
    (data.asOf >= close && data.coverage[1].at < close) ||
    after.posts !== data.entries.length ||
    after.images !== data.classes.length ||
    after.images !== data.counts[1] ||
    after.posts < before.posts ||
    after.total < before.total ||
    (before.root === after.root && JSON.stringify(data.coverage[0].rows) !== JSON.stringify(data.coverage[1].rows))
  )
    throw Error('수집 시각, 댓글 수 또는 출석 집계의 연결이 끊어졌습니다.');
  return { before, after, equal: before.root === after.root };
}
