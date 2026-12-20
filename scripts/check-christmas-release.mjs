// Run directly from the audit branch with Node 22+. The local manifest must agree with the live site.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  archivePath,
  baseURL,
  checkPushes,
  prefix,
  checkHistory,
  compareSite,
  compareTree,
  fingerprintFile,
  sum,
  treeURL,
} from '../public/christmas/publication.mjs';

const root = new URL('../', import.meta.url);
const fromDisk = (path) => readFile(fileURLToPath(new URL(path, root)));
const fetchFile = async (url) => {
  if (process.argv.includes('--gh') && url.startsWith(treeURL + '&')) {
    const endpoint = url.slice('https://api.github.com/'.length);
    return execFileSync('gh', ['api', endpoint], { maxBuffer: 8000000 });
  }
  const r = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(24000) });
  if (!r.ok) throw Error('HTTP ' + r.status + ' ' + url);
  return Buffer.from(await r.arrayBuffer());
};
const bytes = await fromDisk(fingerprintFile);
const chain = await checkHistory(JSON.parse(bytes));
const { body, hash, issued } = chain.at(-1);
for (const [path, digest, , included] of body.files) {
  if (included) assert.equal(await sum(await fromDisk(path)), digest, path);
}
if (body.files.some(([path]) => path === prefix + archivePath))
  checkPushes(JSON.parse(await fromDisk(prefix + archivePath)), chain);
console.log('Signed release', body.edition, hash, new Date(issued).toISOString());
if (!process.argv.includes('--local')) {
  const live = await fetchFile(baseURL + 'publication.json');
  assert.ok(live.equals(bytes), '배포 이력이 GitHub 원본과 다릅니다.');
  const [count, tree] = await Promise.all([
    compareSite(body, (path) => fetchFile(baseURL + path)),
    compareTree(JSON.parse(await fetchFile(treeURL + '&edition=' + body.edition)), body, bytes),
  ]);
  console.log('Verified site files', count, 'GitHub files', tree.count, 'tree', tree.tree);
}
