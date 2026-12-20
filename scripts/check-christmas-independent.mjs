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
  let mode = 'real',
    seen = 0;
  await p.setRequestInterception(true);
  p.on('request', async (r) => {
    if (mode === 'swapped' && r.url() === 'https://unnie.best/christmas/integrity.mjs') {
      seen++;
      return r.respond({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'text/javascript',
        body: 'throw Error("replaced");',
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
  assert.match(await wait(), /대조 완료/);
  mode = 'swapped';
  await p.click('#run');
  assert.match(await wait(), /변조 의심 경고.*integrity.mjs/);
  assert.equal(seen, 1);
  console.log('PASS independent file runs outside site and detects a replaced verifier');
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}
