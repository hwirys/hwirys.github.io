import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  checkHistory,
  branch,
  checkPushes,
  prefix,
  archivePath,
  compareTree,
  compareCurrentTree,
  compareOriginals,
  previousEdition,
  rawBase,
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
test('each published commit is linked to the previous fingerprint and GitHub event time', async () => {
  const trail = await checkHistory(bundle);
  const log = JSON.parse(await readFile(prefix + archivePath));
  const head = { sha: 'f'.repeat(40), parents: [{ sha: log.at(-1).commit }] };
  const events = log.map((row, i) => ({
    id: row.id,
    ref: 'refs/heads/' + branch,
    before: row.previous,
    after: row.commit,
    timestamp: new Date(row.at).toISOString(),
    activity_type: i ? 'push' : 'branch_creation',
  }));
  assert.deepEqual(checkPushes(log, trail, events, head), log);
  assert.deepEqual(checkPushes(log, trail, [], head), log);
  for (const edit of [
    (entry) => (entry.hash = '0'.repeat(64)),
    (entry) => (entry.at = trail[entry.edition].issued + 1),
    (entry) => (entry.commit = '0'.repeat(40)),
    (entry) => entry.edition++,
    (entry) => (entry.previous = 'c'.repeat(40)),
  ]) {
    const changed = structuredClone(log);
    edit(changed.at(-1));
    assert.throws(() => checkPushes(changed, trail, events, head), Modification);
  }
  assert.throws(() => checkPushes(log.slice(1), trail, events, head), Modification);
  assert.throws(() => checkPushes(log, trail, events, { ...head, parents: [] }), Modification);
  events[0].timestamp = new Date(log[0].at + 1000).toISOString();
  assert.throws(() => checkPushes(log, trail, events, head), Modification);
});
test('GitHub original files are checked by SHA-256 during API rate limits', async () => {
  const reads = [];
  const direct = async (url) => {
    assert.ok(url.startsWith(rawBase));
    assert.equal(new URL(url).searchParams.get('edition'), String(body.edition));
    const name = url.slice(rawBase.length).split('?')[0];
    reads.push(name);
    return readFile(name);
  };
  const expected = [fingerprintFile, ...body.files.filter((row) => row[3]).map((row) => row[0])];
  assert.equal(await compareOriginals(body, bytes, direct), expected.length);
  assert.deepEqual(reads.sort(), expected.sort());
  const one = { ...body, files: body.files.filter((r) => r[0] === prefix + 'uniform.mjs') };
  for (const key of [fingerprintFile, prefix + 'uniform.mjs']) {
    await assert.rejects(
      compareOriginals(one, bytes, async (url) => (url.includes(key) ? bytes.slice(1) : direct(url))),
      Modification,
    );
  }
  await assert.rejects(
    compareOriginals(one, bytes, async () => {
      throw Error('offline');
    }),
    (e) => !(e instanceof Modification),
  );
});
test('only an authenticated stale version is retried and its bytes never count as current', async () => {
  const trail = await checkHistory(bundle);
  const now = trail.at(-1).issued + 3000;
  const prior = await previousEdition(trail, bytes, now);
  assert.equal(await previousEdition(trail, bytes, now + 600000), null);
  const current = { ...body, files: [] };
  assert.equal(await sum(prior.manifest), prior.digests.get(fingerprintFile));
  const read = [];
  const count = await compareOriginals(
    current,
    bytes,
    async (url) => {
      read.push(url);
      return read.length === 1 ? prior.manifest : bytes;
    },
    prior,
  );
  assert.equal(count, 1);
  assert.notEqual(read[0], read[1]);
  await assert.rejects(
    compareOriginals(current, bytes, async () => prior.manifest, prior),
    (e) => !(e instanceof Modification) && e.message.includes('직전 판'),
  );
  await assert.rejects(
    compareOriginals(current, bytes, async () => prior.manifest),
    Modification,
  );
  await assert.rejects(
    compareOriginals(current, bytes, async () => prior.manifest.slice(1), prior),
    Modification,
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
test('an exact signed predecessor is retried once, a partial swap still raises the warning', async () => {
  const buildListing = async (body, file) => ({
    sha: 'e'.repeat(40),
    truncated: false,
    tree: [
      ...body.files.filter((row) => row[3]).map(([path, , sha]) => ({ path, sha, type: 'blob', mode: '100644' })),
      { path: fingerprintFile, sha: await blobId(file), type: 'blob', mode: '100644' },
    ],
  });
  const chain = await checkHistory(bundle);
  const old = await previousEdition(chain, bytes, chain.at(-1).issued + 1000);
  const first = await buildListing(old.body, old.manifest);
  const current = await buildListing(body, bytes);
  let attempts = 0;
  await compareCurrentTree(first, body, bytes, old, async () => {
    attempts++;
    return current;
  });
  assert.equal(attempts, 1);
  await assert.rejects(
    compareCurrentTree(first, body, bytes, old, async () => first),
    (error) => !(error instanceof Modification) && /직전 판/.test(error.message),
  );
  const swapped = structuredClone(first);
  swapped.tree[0].sha = '1'.repeat(40);
  await assert.rejects(
    compareCurrentTree(swapped, body, bytes, old, async () => {
      attempts++;
      return current;
    }),
    Modification,
  );
  assert.equal(attempts, 1);
  await assert.rejects(
    compareCurrentTree(first, body, bytes, old, async () => swapped),
    Modification,
  );
});
