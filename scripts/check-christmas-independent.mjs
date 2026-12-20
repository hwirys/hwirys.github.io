import puppeteer from 'puppeteer';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
const dir = await mkdtemp(join(tmpdir(), 'christmas-verify-'));
const path = join(dir, 'Kurone-Verify.html');
const html = execFileSync('unzip', ['-p', 'public/christmas/independent.zip', 'Kurone-Verify.html'], {
  maxBuffer: 2000000,
});
await writeFile(path, html);
const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const p = await browser.newPage();
  p.on('pageerror', (e) => console.log(e.message.slice(0, 120)));
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 118));
  });
  await p.setViewport({ width: 420, height: 850 });
  // Only this disposable browser sees the altered responses. The deployed pages and journal are read-only.
  const base = 'https://unnie.best/christmas/';
  const seen = new Set();
  const live = await fetch(base + 'api/evidence', { redirect: 'error', credentials: 'omit' });
  assert.ok(live.ok);
  const alternate = await live.json();
  const published = await fetch(base + 'publication.json', { redirect: 'error', credentials: 'omit' });
  assert.ok(published.ok);
  const earlier = (await published.json()).slice(0, 9);
  assert.equal(earlier.length, 9);
  alternate.version.id = crypto.randomUUID();
  let mode = 'real';
  await p.setRequestInterception(true);
  p.on('request', async (r) => {
    if (mode === 'rollback' && r.url() === base + 'publication.json') {
      return r.respond({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify(earlier),
      });
    }
    const page = r.url() === base + 'method/';
    const checker = r.url() === base + 'integrity.mjs';
    const changedVersion = mode === 'version' && r.url() === base + 'api/evidence';
    if ((mode === 'swapped' && (page || checker)) || changedVersion) {
      seen.add(r.url());
      return r.respond({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: changedVersion ? 'application/json' : page ? 'text/html' : 'text/javascript',
        body: changedVersion ? JSON.stringify(alternate) : page ? '<p>대조 완료</p>' : 'throw Error("replaced");',
      });
    }
    return r.continue();
  });
  await p.goto(pathToFileURL(path).href);
  const wait = async () => {
    await p.waitForSelector('#status:is(.ok,.alert)', { timeout: 100000 });
    const data = await p.evaluate(() => [
      document.querySelector('#status').textContent,
      ...[...document.querySelectorAll('dd')].map((d) => d.textContent),
    ]);
    console.log('checked', data.length, 'rows', data[0]);
    return data.join(' ');
  };
  const actual = await wait();
  assert.match(actual, /대조 완료/);
  assert.match(actual, /기존 242건의 지문 일치.*새 댓글 1건.*8건/);
  assert.match(actual, /마감 집계.*240건.*중복 1건.*공 239개/);
  mode = 'swapped';
  await p.click('#run');
  const warning = await wait();
  assert.match(warning, /변조 의심 경고.*integrity\.mjs/);
  assert.match(warning, /method\/index\.html/);
  assert.ok(seen.has(base + 'method/') && seen.has(base + 'integrity.mjs'));
  mode = 'version';
  await p.click('#run');
  assert.match(await wait(), /변조 의심 경고.*실행 서버의 버전/);
  assert.ok(seen.has(base + 'api/evidence'));
  mode = 'rollback';
  await p.click('#run');
  assert.match(await wait(), /변조 의심 경고.*발행되기 전/);
  console.log('PASS independent file detected a replaced page and verifier, a different server version and rollback');
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
