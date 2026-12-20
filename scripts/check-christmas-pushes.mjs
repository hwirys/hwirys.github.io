// Relate each edition to GitHub's server-side event. The author's Git timestamp is not used.
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  archivePath,
  checkHistory,
  checkPushes,
  compareTree,
  fingerprintFile,
  gitActivity,
  gitAPI,
  prefix,
  pushRecord,
  repository,
} from '../public/christmas/publication.mjs';

const file = prefix + archivePath;
const records = JSON.parse(await readFile(fingerprintFile));
const trail = await checkHistory(records);
const building = process.argv.includes('--prepare');
const published = building ? trail : trail.slice(0, -1);
const old = published.filter((entry) => entry.body.repository === repository);
const saved = [];
async function get(url) {
  if (process.argv.includes('--gh')) {
    assert.ok(url.startsWith(gitAPI + '/'));
    const endpoint = url.slice('https://api.github.com/'.length);
    return JSON.parse(execFileSync('gh', ['api', endpoint], { maxBuffer: 8000000 }));
  }
  const response = await fetch(url, {
    redirect: 'error',
    headers: { Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(18000),
  });
  assert.ok(response.ok, 'GitHub HTTP ' + response.status);
  return response.json();
}
const events = await get(gitActivity + '&edition=' + (published.length + 1));
assert.ok(!events.some((e) => ['force_push', 'branch_deletion'].includes(e.activity_type)));
const previous = await readFile(file, 'utf8')
  .then(JSON.parse)
  .catch((e) => {
    if (e.code === 'ENOENT' && building) return [];
    throw e;
  });
let parent = '0'.repeat(40);
for (const entry of old) {
  const i = entry.body.edition;
  const event = events.find((e) => e.before === parent && ['push', 'branch_creation'].includes(e.activity_type));
  const stamp = event ? pushRecord(event, entry) : previous.find((e) => e.edition === i);
  assert.ok(stamp && stamp.previous === parent && /^[0-9a-f]{40}$/.test(stamp.commit), 'Missing edition ' + i);
  const tree = await get(gitAPI + '/git/trees/' + stamp.commit + '?recursive=1');
  await compareTree(tree, entry.body, Buffer.from(JSON.stringify(records.slice(0, i)) + '\n'));
  saved.push(stamp);
  console.log('Verified edition', i, stamp.commit, new Date(stamp.at).toISOString());
  parent = stamp.commit;
}
checkPushes(saved, building ? [...trail, { issued: Date.now() }] : trail, events);
assert.deepEqual(saved.slice(0, previous.length), previous);
if (building) {
  const head = await get(gitAPI + '/commits/christmas-audit?edition=' + (trail.length + 1));
  assert.equal(head.sha, parent);
  await writeFile(file, JSON.stringify(saved, null, 2) + '\n');
} else assert.deepEqual(saved, previous);
