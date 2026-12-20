// Work on private captures. Only aggregate counts and a digest of the complete, sorted input are published.
import assert from 'node:assert/strict';
import { readFile, writeFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { CLOSE, EVENT_ID } from '../public/christmas/registry.mjs';
import { captureCode, checkCapture } from '../public/christmas/coverage.mjs';
import { timestamp } from '../public/christmas/timestamp.mjs';

const [dir, destination, other, ...partials] = process.argv.slice(2);
function fingerprint(rows, records) {
  const sorted = [...records].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return createHash('sha256')
    .update(JSON.stringify([EVENT_ID, rows, sorted]))
    .digest('base64url');
}
async function load(folder) {
  const read = async (path) => JSON.parse(await readFile(join(folder, path), 'utf8'));
  const board = new Map();
  const records = new Map();
  const rows = [];
  const positions = new Map();
  for (const page of ['current.json', 'current2.json']) {
    const { rows: links } = await read(page);
    for (const [i, link] of links.entries()) {
      if (!link.label.includes('[이벤트 참여]')) continue;
      const path = new URL(link.href).pathname;
      const id = Number(path.split('/').at(-1));
      assert.ok(path.includes('/31686587/articles/') && Number.isSafeInteger(id) && !board.has(id), '게시물 번호 중복');
      assert.equal(new URL(links[i + 1].href).pathname, path);
      const count = Number(links[i + 1].label.match(/\[(\d+)\]/)?.[1]);
      assert.ok(Number.isSafeInteger(count));
      board.set(id, count);
    }
  }
  const photoRows = await read('local/digests.json');
  const photos = new Map(photoRows.map((p) => [p.id + '/' + p.comment, p]));
  assert.equal(photos.size, photoRows.length);
  const inventory = await read('local/inventory.json');
  assert.equal(inventory.length, board.size);
  for (const [id, listed] of [...board].sort((a, b) => a[0] - b[0])) {
    const post = await read('local/a' + id + '.json');
    assert.equal(post.id, id);
    assert.equal(listed, inventory.find((p) => p.id === id)?.expected);
    assert.equal(listed, post.total, '게시판과 본문의 댓글 수가 다릅니다.');
    assert.equal(listed, post.comments?.length, '표시된 댓글 수와 수집한 댓글 수가 다릅니다.');
    assert.equal(post.status, 'loaded', '마지막 댓글까지 수집하지 못했습니다.');
    const sample = id === 740;
    if (sample) assert.match(post.heading, /예시/);
    let invalid = 0,
      late = 0,
      eligible = 0;
    for (const r of post.comments) {
      const key = id + '/' + r.id,
        p = photos.get(key);
      assert.ok(!records.has(key), '댓글 번호 중복');
      if (!r.self || r.deleted || !r.picture) invalid++;
      else if (r.at >= CLOSE) late++;
      else {
        if (!sample) assert.ok(p?.sha256 && p.pixels, '사진 대조 결과 누락');
        eligible++;
      }
      records.set(
        key,
        JSON.stringify([
          id,
          post.tag,
          post.author,
          post.numbering || 'id',
          r.id,
          r.at,
          r.self,
          r.deleted,
          r.text,
          p?.sha256,
          p?.pixels,
        ]),
      );
    }
    positions.set(id, rows.length);
    rows.push([Number(sample), listed, post.total, post.comments.length, invalid, late, eligible]);
  }
  const at = Math.floor((await stat(join(folder, 'current.json'))).mtimeMs);
  return { record: { at, root: fingerprint(rows, records), rows }, records, positions };
}
const { record, records, positions } = await load(dir);
assert.ok(other || !partials.length, '부분 수집의 대조 기준이 없습니다.');
if (other) {
  const earlier = await load(other);
  let removed = 0,
    changed = 0;
  for (const [key, line] of earlier.records) {
    if (!records.has(key)) removed++;
    else if (records.get(key) !== line) changed++;
  }
  console.log(
    'Compared rows',
    earlier.records.size,
    'removed',
    removed,
    'changed',
    changed,
    'new',
    records.size - earlier.records.size,
  );
  assert.equal(removed + changed, 0, '수집한 댓글의 삭제 또는 변경 내역이 있어 확인이 필요합니다.');
  // Rebuild the earlier selection from the later capture, without disclosing individual comment or photo hashes.
  const kept = [...records].filter(([key]) => earlier.records.has(key));
  const retained = fingerprint(earlier.record.rows, kept);
  assert.equal(retained, earlier.record.root, '기존 댓글의 재계산 지문이 다릅니다.');
  const retries = [];
  for (const file of partials) {
    const first = JSON.parse(await readFile(file, 'utf8'));
    const i = positions.get(first.id);
    assert.equal(first.status, 'partial');
    assert.equal(first.expected, record.rows[i][1]);
    assert.equal(first.total, record.rows[i][2]);
    assert.ok(first.comments.length < first.total);
    const complete = JSON.parse(await readFile(join(dir, 'local', 'a' + first.id + '.json'), 'utf8'));
    assert.deepEqual(
      first.comments.map((c) => c.id),
      complete.comments.slice(0, first.comments.length).map((c) => c.id),
    );
    retries.push([i, first.comments.length]);
  }
  record.comparison = { retained, matched: kept.length, retries };
}
record.stamp = await timestamp(captureCode(record));
const summary = await checkCapture(record);
console.log('Verified capture', new Date(record.at).toISOString(), summary);
await writeFile(destination, JSON.stringify(record, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
