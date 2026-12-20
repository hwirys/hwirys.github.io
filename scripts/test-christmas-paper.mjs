import { checkCapture, compareCaptures, describeComparison } from '../public/christmas/coverage.mjs';
import { checkHistory, checkPushes } from '../public/christmas/publication.mjs';
import { verifyMeasurements, compareExecution } from '../public/christmas/deployment.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { watchCode, firstRelease } from '../public/christmas/beacon.mjs';
import { audit, through, LiveDraw, matchSetup, rangesAt } from '../public/christmas/live.mjs';
import { splitTeamSheet, teamRoster } from '../public/christmas/roster.mjs';
import { ticketAt, mixedTicket, mixedWord } from '../public/christmas/uniform.mjs';
import { verifyTicket } from '../public/christmas/timestamp.mjs';
import { scheduleOf } from '../public/christmas/sources.mjs';

const read = (path) => readFile(new URL('../public/christmas/' + path, import.meta.url));
const file = async (name) => (await read(name)).toString('utf8');
const example = async (name) => JSON.parse(await file(name + '-example.json'));
const [tex, lean, html, info, record, pulses, receipt] = await Promise.all([
  ...['report.tex', 'Uniform.lean', 'index.html', 'lean-check.json'].map((f) => file('method/' + f)),
  ...['mixed', 'sources', 'dual'].map(example),
]);
const check = JSON.parse(info);
test('published files match their Lean inspection and LaTeX source', async () => {
  for (const [name, hash] of Object.entries(check.hashes)) {
    assert.equal(
      createHash('sha256')
        .update(await read('method/' + name))
        .digest('hex'),
      hash,
    );
  }
  assert.match(check.version, /version 4\.19\.0/);
  const headings = Array.from(lean.matchAll(/^#print axioms (\w+)$/gm), (m) => m[1]);
  assert.equal(headings.length, 40);
  for (const term of ['noOmissions', 'rowsComplete', 'differentObservation', 'additions']) {
    assert.ok(headings.includes(term));
    assert.ok(tex.includes(term) && html.includes(term));
  }
  assert.ok(tex.includes('정리 ' + headings.length + '개의 공리'));
  for (const name of ['noSeedFunction', 'replayUnique', 'calculatorBallot', 'sameBallot', 'optimalAmongFunctions']) {
    assert.ok(headings.includes(name), name);
  }
  assert.ok(html.includes('repos/repos#list-repository-activities'));
  assert.ok(html.includes('id="appendix"'));
  assert.ok(!html.includes('undefined'));
  assert.equal(check.checks.length, headings.length);
  assert.doesNotMatch(lean, /\b(?:sorry|admit|native_decide|axiom|unsafe)\b/);
  for (const [i, title] of headings.entries()) {
    assert.ok(check.checks[i].startsWith("'Christmas." + title + "' "));
    assert.doesNotMatch(check.checks[i], /sorryAx/);
  }
  if (process.env.LEAN) {
    const log = execFileSync(process.env.LEAN, ['-DwarningAsError=true', 'public/christmas/method/Uniform.lean'], {
      encoding: 'utf8',
    });
    assert.deepEqual(log.trim().split('\n'), check.checks);
  }
  assert.equal(html.split('<figure id=').length - 1, 10);
  assert.equal(html.split('</figure>').length - 1, 10);
  assert.equal(html.split('<math ').length - 1, html.split('</math>').length - 1);
  assert.equal(tex.split('\\begin{equation}').length - 1, 10);
  assert.match((await read('method/report.pdf')).subarray(0, 5).toString(), /^%PDF-/);
  for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
    if (href.startsWith('#')) assert.ok(html.includes('id="' + href.slice(1) + '"'));
    if (href.startsWith('.') && !href.includes('#') && !href.endsWith('/')) await read('method/' + href);
  }
});
test('real K6 signatures reproduce every public interval, even after a stop', async () => {
  const ticket = await verifyTicket(receipt);
  const entries = teamRoster(splitTeamSheet(await file('team-example.csv'))).entries;
  const start = await matchSetup({ entries, quotas: [1, 1, 1] }, ticket.code, ticket.stamp);
  assert.ok(firstRelease(scheduleOf(start)) > ticket.issued);
  const draw = new LiveDraw(start);
  for (const [i, pulse] of pulses.entries()) {
    await draw.acceptPulse(pulse);
    const w = await draw.next();
    const { local, drand, word } = mixedWord(w.pulse, w.rank);
    const term =
      'ballot 0x' + local.toLowerCase() + ' 0x' + drand.toLowerCase() + ' ' + w.remaining + ' = some ' + w.ball;
    assert.ok(lean.includes(term));
    assert.equal(w.ball, [3, 5, 1][i]);
    assert.equal(w.ball, Number(word % BigInt(w.remaining)) + 1);
    assert.ok(tex.includes(w.name) && tex.includes(w.pulse.round.toString()));
    const row = rangesAt(draw.record, w.rank).find((row) => row.start <= w.ball && w.ball <= row.end);
    assert.equal(row.name, w.name);
    assert.deepEqual(draw.record, through(record, w.rank));
  }
  assert.ok(tex.includes(record.proof) && tex.includes(record.commitment));
  const restored = await LiveDraw.restore(through(record, 2));
  await restored.acceptPulse(pulses[2]);
  await restored.next();
  assert.deepEqual(restored.record, record);
  await audit(record, watchCode(record), record.proof);
  if (process.env.CHRISTMAS_PYTHON) {
    const result = JSON.parse(
      execFileSync(
        process.env.CHRISTMAS_PYTHON,
        [
          '-B',
          'verify.py',
          'dual-example.json',
          '--roster',
          'team-example.csv',
          '--beacon',
          'sources-example.json',
          '--commitment',
          ticket.code,
          '--proof',
          record.proof,
        ],
        { cwd: 'public/christmas', encoding: 'utf8' },
      ),
    );
    assert.ok(result.nist_verified && result.verified);
    assert.equal(result.proof, record.proof);
    assert.deepEqual(
      result.winners.map((w) => w.ball),
      [3, 5, 1],
    );
  }
});
test('8-bit exhaustive conditional counts, rejection and exact 160-bit boundaries', () => {
  for (let mask = 0; mask < 256; mask++) {
    const frequencies = Array(18).fill(0);
    for (let x = 0; x < 256; x++) frequencies[ticketAt(BigInt(x ^ mask), 17, 8) ?? 0]++;
    assert.deepEqual(frequencies, [1, ...Array(17).fill(15)]);
  }
  for (const n of [1, 2, 7, 8, 17, 37, 100, 101, 102, 10000000]) {
    const bound = 1n << 160n,
      cut = bound - (bound % BigInt(n));
    assert.equal(ticketAt(cut - 1n, n, 160), n);
    if (cut < bound) assert.equal(ticketAt(cut, n, 160), null);
    assert.ok((bound - cut) * 10n ** 41n < bound);
  }
  for (const args of [
    [0n, 0, 160],
    [-1n, 2, 160],
    [256n, 17, 8],
    [1, 2, 160],
    [1n, 17, 4],
  ])
    assert.throws(() => ticketAt(...args));
  const part = (h) => ({ nist: [null, { localRandomValue: '0'.repeat(128) }], randomness: h.repeat(64) });
  const good = part('0'),
    tail = part('f');
  assert.equal(mixedTicket(tail, 1, 17), null);
  assert.equal(mixedTicket({ ...tail, extra: [tail, good] }, 1, 17), 1);
  assert.throws(() => mixedTicket({ ...good, extra: [tail] }, 1, 17));
});
test('changing sources, time, order, roster, or a claim fails closed', async () => {
  const changes = [
    (f) => f.entries[0][1]++,
    (f) => (f.beacon.interval = 60),
    (f) => (f.stamp = f.stamp.slice(0, -4) + 'AAAA'),
    (f) => (f.winners[0].pulse.signature = f.winners[1].pulse.signature),
    (f) => f.winners[0].pulse.nist.reverse(),
    (f) => (f.winners[0].pulse.nist[1].localRandomValue = '0'.repeat(128)),
    (f) => (f.winners[0].pulse.nist[0].outputValue = '0'.repeat(128)),
    (f) => (f.winners[0].pulse.extra = [f.winners[1].pulse]),
    (f) => f.winners[1].pulse.round++,
    (f) => (f.winners[1].ball = 1),
    (f) => (f.winners[2].name = '바꾼 이름'),
    (f) => (f.proof = '0'.repeat(64)),
  ];
  for (const change of changes) {
    const f = structuredClone(record);
    change(f);
    await assert.rejects(audit(f, watchCode(record), record.proof));
  }
});
test('paper section 6 detects a deleted row, padded count, substituted comment root and false timestamp', async () => {
  const before = await example('method/capture');
  const report = await checkCapture(before);
  assert.deepEqual([report.posts, report.total, report.example, report.images], [19, 242, 3, 239]);
  for (const change of [
    (a) => a.rows.pop(),
    (a) => a.rows[0][3]--,
    (a) => a.rows[1][1]++,
    (a) => (a.root = 'x'.repeat(43)),
    (a) => a.at++,
    (a) => (a.stamp += 'A'),
  ]) {
    const altered = structuredClone(before);
    change(altered);
    await assert.rejects(checkCapture(altered));
  }
});
test('the collector stops before publication on a partial page or a same-size content change', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kurone-collector-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const href = 'https://example.invalid/31686587/articles/740';
  const comments = Array.from({ length: 18 }, (_, i) => ({ id: i + 1, text: 'test ' + i }));
  async function save(folder, rows) {
    const put = (name, value) => writeFile(join(root, folder, name + '.json'), JSON.stringify(value));
    await mkdir(join(root, folder, 'local'), { recursive: true });
    await put('current', {
      rows: [
        { label: '[이벤트 참여]', href },
        { label: '[18]', href },
      ],
    });
    await put('current2', { rows: [] });
    await put('local/inventory', [{ id: 740, expected: 18 }]);
    await put('local/digests', []);
    await put('local/a740', {
      id: 740,
      total: 18,
      heading: '예시',
      status: rows.length === 18 ? 'loaded' : 'partial',
      comments: rows,
    });
  }
  const output = join(root, 'result.json');
  const run = () =>
    spawnSync(
      process.execPath,
      [
        '--import',
        'data:text/javascript,' + encodeURIComponent('globalThis.fetch = () => { throw Error("offline"); };'),
        'scripts/christmas-capture.mjs',
        join(root, 'after'),
        output,
        join(root, 'before'),
      ],
      { encoding: 'utf8' },
    );
  await save('before', comments);
  await save('after', comments.slice(0, 10));
  const partial = run();
  assert.notEqual(partial.status, 0);
  assert.match(partial.stderr, /표시된 댓글 수와 수집한 댓글 수/);
  await save('after', [...comments.slice(0, 17), { ...comments[17], text: 'changed' }]);
  const changed = run();
  assert.notEqual(changed.status, 0);
  assert.match(changed.stdout, /removed 0 changed 1 new 0/);
  assert.match(changed.stderr, /댓글의 삭제 또는 변경/);
  await assert.rejects(access(output), { code: 'ENOENT' });
});

test('closing records distinguish an incomplete page from one additional comment and bind the paper totals', async () => {
  const before = await example('method/capture');
  const after = await example('method/closing');
  const audit = await compareCaptures(before, after);
  assert.equal(audit.equal, false);
  assert.equal(audit.after.total, 243);
  assert.equal(audit.after.images, 240);
  assert.deepEqual(audit.after.comparison, { retained: before.root, matched: 242, recovered: 8, added: 1 });
  assert.match(describeComparison(audit), /242건.*1건.*8건/);
  const [[i, first]] = after.comparison.retries;
  assert.deepEqual([first, ...after.rows[i].slice(1, 4)], [10, 18, 18, 18]);
  assert.ok(after.at >= Date.parse('2026-12-21T00:00:00+09:00'));
  assert.equal(after.rows.filter((r, i) => r[3] !== before.rows[i][3]).length, 1);
  for (const n of [100, 37, 102]) {
    const rest = Number((1n << 160n) % BigInt(n));
    assert.ok(tex.includes(' & ' + n + ' & $1/' + n + '$ & ' + rest));
    assert.ok(lean.includes('2^160 % ' + n + ' = ' + rest));
  }
  for (const change of [
    (c) => c.comparison.matched++,
    (c) => c.comparison.retries[0][1]++,
    (c) => c.comparison.retries.pop(),
    (c) => (c.comparison.retained = c.root),
    (c) => delete c.comparison,
    (c) => (c.rows[i][3] = first),
  ]) {
    const altered = structuredClone(after);
    change(altered);
    await assert.rejects(compareCaptures(before, altered));
  }
  await assert.rejects(compareCaptures(after, before));
});

test('replay the external deployment observations and detect a different running version, release or journal', async () => {
  const records = await example('method/deployment');
  const editions = await checkHistory(JSON.parse(await file('publication.json')));
  const trail = editions.slice(0, 9);
  const pushes = checkPushes(JSON.parse(await file('pushes.json')), editions);
  const series = await verifyMeasurements(records, trail, pushes);
  const last = series.at(-1);
  assert.ok(tex.includes(last.bundle) && tex.includes(last.commit));
  assert.ok(html.includes(last.bundle) && html.includes(last.commit));
  assert.equal(last.deployed - last.pushed, 13113);
  assert.equal(last.count, 0);
  assert.equal(trail.at(-1).body.files.filter(([name]) => name.startsWith('public/christmas/')).length, 100);
  if (editions.length > 9) {
    const prior = pushes.find((row) => row.edition === 9);
    assert.equal(prior.commit, last.commit);
    assert.equal(prior.at, last.pushed);
  }
  assert.deepEqual(
    series.map((m) => m.bytes),
    [692942, 703706, 712637, 715179],
  );
  const version = { id: last.id, timestamp: new Date(last.created).toISOString() };
  const summary = { id: last.evidence };
  const log = { count: 0, entries: [] };
  assert.equal(compareExecution(series, version, summary, log).edition, 9);
  assert.throws(() => compareExecution(series, { ...version, id: series[0].id }, summary, log));
  assert.throws(() => compareExecution(series, version, { id: 'a'.repeat(64) }, log));
  const recorded = [{ ...last, count: 1, head: 'a'.repeat(64) }];
  assert.throws(() => compareExecution(recorded, version, summary, log));
  assert.throws(() => compareExecution(recorded, version, summary, { count: 1, entries: [{ hash: 'b'.repeat(64) }] }));
  const first = { hash: 'a'.repeat(64), at: last.deployed + 1000, intent: { version: version.id } };
  assert.equal(compareExecution(recorded, version, summary, { count: 1, entries: [first] }).id, last.id);
  first.intent.version = series[0].id;
  assert.throws(() => compareExecution(recorded, version, summary, { count: 1, entries: [first] }));
  for (const change of [
    (r) => r.reverse(),
    (r) => r.pop(),
    (r) => r[0].body.bytes++,
    (r) => (r.at(-1).body.bundle = r[0].body.bundle),
    (r) => (r.at(-1).body.evidence = r[0].body.evidence),
    (r) => (r.at(-1).body.commit = r[0].body.commit),
    (r) => r[1].body.pushed++,
    (r) => (r[1].body.id = r[0].body.id),
    (r) => (r[1].body.bundle = 'c'.repeat(64)),
    (r) => (r[1].stamp = r[0].stamp),
  ]) {
    const altered = structuredClone(records);
    change(altered);
    await assert.rejects(verifyMeasurements(altered, trail));
  }
});
