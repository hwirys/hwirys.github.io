import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const base = new URL(process.env.CHRISTMAS_URL || 'http://127.0.0.1:8789/christmas/');
assert.equal(base.pathname, '/christmas/');
const root = new URL('../', import.meta.url);
const paths = execFileSync('git', ['ls-files', '-z', '--', 'public/christmas'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);
assert(paths.includes('public/christmas/index.html'));

const get = (url) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
const redirect = await get(new URL('/christmas', base));
assert.equal(redirect.status, 307);
assert.equal(new URL(redirect.headers.get('location'), base).href, base.href);

async function check(file) {
  const html = file.endsWith('/index.html');
  const asset = file.slice('public/christmas/'.length).replace(/index\.html$/, '');
  const url = new URL(asset, base);
  const response = await get(url);
  assert.equal(response.status, 200, file);
  const mime = response.headers.get('content-type') || '';
  if (file.endsWith('.pdf')) assert.match(mime, /^application\/pdf/, file);
  if (file.endsWith('.mjs')) assert.match(mime, /javascript/, file);
  if (file.endsWith('.json')) assert.match(mime, /json/, file);
  if (html) {
    assert.match(mime, /^text\/html/);
    assert.match(response.headers.get('cache-control') || '', /\bno-transform\b/);
    assert.match(response.headers.get('content-security-policy') || '', /(?:^|;\s*)script-src 'self'(?:;|$)/);
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  }
  // A proxy can inject analytics into HTML even when every hosted module is identical.
  const local = await readFile(new URL(file, root));
  assert(local.equals(Buffer.from(await response.arrayBuffer())), 'Published bytes differ for ' + file);
}

for (let i = 0; i < paths.length; i += 5) {
  await Promise.all(paths.slice(i, i + 5).map(check));
}
console.log('PASS', base.href, 'redirect, headers and', paths.length, 'files');
