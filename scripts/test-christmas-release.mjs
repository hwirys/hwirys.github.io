import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  checkHistory,
  compareTree,
  compareSite,
  Modification,
  fingerprintFile,
  blobId,
  sum,
} from '../public/christmas/publication.mjs';
import { longDivision, breakdown } from '../public/christmas/calculation.mjs';

const bytes = await readFile(fingerprintFile);
const bundle = JSON.parse(bytes);
const { body } = bundle.at(-1);
test('signed history detects changes to digests, sequence numbers, signatures and timestamps', async () => {
  const trail = await checkHistory(bundle);
  assert.equal(trail.length, body.edition);
  for (const alter of [
    (r) => r.body.edition++,
    (r) => (r.body.files[0][1] = '1'.repeat(64)),
    (r) => (r.body.site = 'https://example.invalid'),
    (r) => (r.stamp += 'A'),
    (r) => (r.signature += 'x'),
    (r) => (r.body.previous = '9'.repeat(64)),
  ]) {
    const copy = structuredClone(bundle);
    alter(copy.at(-1));
    await assert.rejects(checkHistory(copy), Modification);
  }
  await assert.rejects(checkHistory(bundle.concat(bundle)), Modification);
});
test('compare delivered site bytes and GitHub tree, including the signed manifest', async () => {
  const tree = { sha: 'a'.repeat(40), truncated: false, tree: [] };
  for (const [path, digest, oid, remote] of body.files) {
    if (!remote) continue;
    const value = await readFile(path);
    assert.equal(await sum(value), digest, path);
    assert.equal(await blobId(value), oid, path);
    tree.tree.push({ path, type: 'blob', sha: oid, mode: '100644' });
  }
  tree.tree.push({ path: fingerprintFile, type: 'blob', sha: await blobId(bytes), mode: '100644' });
  await compareTree(tree, body, bytes);
  for (const mutate of [
    (rows) => rows.pop(),
    (rows) => (rows[0].sha = 'b'.repeat(40)),
    (rows) => (rows[0].mode = '120000'),
    (rows) => rows.push({ path: 'new.js', type: 'blob', sha: 'b'.repeat(40), mode: '100644' }),
  ]) {
    const copy = structuredClone(tree);
    mutate(copy.tree);
    await assert.rejects(compareTree(copy, body, bytes), Modification);
  }
  await assert.rejects(compareTree({ ...tree, truncated: true }, body, bytes), (e) => !(e instanceof Modification));
  const html = new TextEncoder().encode('<main>checked</main>');
  const minimal = { files: [['public/christmas/index.html', await sum(html)]] };
  assert.equal(
    await compareSite(minimal, async (path) => {
      assert.equal(path, '');
      return html;
    }),
    1,
  );
  await assert.rejects(
    compareSite(minimal, async () => html.slice(1)),
    Modification,
  );
  await assert.rejects(
    compareSite(minimal, async () => {
      throw Error('offline');
    }),
    (e) => !(e instanceof Modification),
  );
});
test('eight digit calculator and independent Python give the same numbers, including leading zero groups', async () => {
  const values = [0n, 100000003n, 123400005n, (1n << 160n) - 1n, (1n << 256n) - 1n];
  for (const x of values)
    for (const n of [1, 17, 37, 101, 9999, 123456, 9999999, 10000000]) {
      const steps = longDivision(x, n);
      assert.equal(steps.map((s) => s.part).join(''), x.toString());
      assert.ok(steps.every((s) => s.current < 1e8 && s.next < n && s.current === s.quotient * n + s.next));
      assert.equal(steps.at(-1).next, Number(x % BigInt(n)));
    }
  const record = JSON.parse(await readFile('public/christmas/mixed-example.json'));
  for (const [i, w] of record.winners.entries()) {
    const result = breakdown(record, i + 1);
    const numbers = execFileSync('python3', ['-I', '-c', result.python], { encoding: 'utf8' })
      .trim()
      .split('\n')
      .map(BigInt);
    assert.deepEqual(numbers, [result.x, result.limit, result.x / result.n, BigInt(w.ball - 1), BigInt(w.ball)]);
    assert.equal(result.number, w.ball);
    const url = new URL(result.external);
    assert.equal(url.origin, 'https://www.wolframalpha.com');
    assert.equal(url.searchParams.get('i'), '(' + result.x + ' mod ' + result.n + ') + 1');
    assert.ok(!result.external.includes(w.name));
  }
});
