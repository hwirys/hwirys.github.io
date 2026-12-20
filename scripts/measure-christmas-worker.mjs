// Run on a clean staging directory, using the installed Wrangler executable. No write API calls.
// node scripts/measure-christmas-worker.mjs <stage> <wrangler> <receipt-input.json>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkHistory, sum, fingerprintFile } from '../public/christmas/publication.mjs';

const [stage, cli, out] = process.argv.slice(2);
const cwd = resolve(stage);
const wrangler = resolve(cli);
const read = (path) => readFile(join(cwd, path));
const json = async (name) => JSON.parse(await read(name));
const cfg = await json('wrangler.json');
assert.equal(cfg.name, 'super-bar-89bc');
assert.equal(cfg.main, 'scripts/christmas-worker/worker.mjs');
const release = (await checkHistory(await json(fingerprintFile))).at(-1);
const aliases = {
  'scripts/christmas-worker/wrangler.json': 'wrangler.json',
  'scripts/christmas-worker/_headers': 'public/_headers',
};
for (const [name, hash] of release.body.files) {
  if (!name.startsWith('public/christmas/') && !name.startsWith('scripts/christmas-worker/')) continue;
  assert.equal(await sum(await read(aliases[name] ?? name)), hash, name);
}
const scratch = await mkdtemp(join(tmpdir(), 'cf-observation-'));
try {
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
    TMPDIR: scratch,
    CI: 'true',
    LANG: 'C.UTF-8',
    NO_COLOR: '1',
    WRANGLER_HIDE_BANNER: 'true',
    WRANGLER_LOG: 'error',
    WRANGLER_LOG_PATH: join(scratch, 'private.log'),
    WRANGLER_SEND_METRICS: 'false',
  };
  const run = (args, dir = scratch) => {
    try {
      return execFileSync(wrangler, args, {
        cwd: dir,
        env: args[0] === '--version' ? { ...env, WRANGLER_LOG: undefined, WRANGLER_HIDE_BANNER: undefined } : env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 60000,
      });
    } catch {
      throw Error('Wrangler 로그인 상태와 설치 버전을 확인하세요.');
    }
  };
  const version = run(['--version']).match(/\d+\.\d+\.\d+/)?.[0];
  assert.ok(version);
  run(['deploy', '--config', 'wrangler.json', '--dry-run', '--outdir', join(scratch, 'out')], cwd);
  const local = await readFile(join(scratch, 'out', 'worker.js'));
  const credentials = run(['auth', 'token', '--json']);
  let token;
  try {
    token = JSON.parse(credentials).token;
  } catch {}
  if (!token) throw Error('Wrangler 인증 정보가 없습니다.');
  const api = async (path) => {
    const r = await fetch('https://api.cloudflare.com/client/v4/' + path, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
      headers: { authorization: 'Bearer ' + token },
    });
    if (!r.ok) throw Error('Cloudflare 읽기 실패 HTTP ' + r.status);
    return r;
  };
  const get = async (path) => {
    const { success, result } = await (await api(path)).json();
    if (!success) throw Error('Cloudflare 조회 실패');
    return result;
  };
  const zones = await get('zones?name=unnie.best&status=active');
  assert.equal(zones.length, 1);
  assert.equal(zones[0].name, 'unnie.best');
  const base = 'accounts/' + zones[0].account.id + '/workers/scripts/' + cfg.name;
  const deployments = async () => (await get(base + '/deployments')).deployments;
  const observations = await deployments();
  const current = observations[0];
  assert.equal(current.versions.length, 1);
  assert.equal(current.versions[0].percentage, 100);
  const id = current.versions[0].version_id;
  const info = await get(base + '/versions/' + id);
  assert.equal(info.id, id);
  const parts = Array.from((await (await api(base + '/content/v2')).formData()).values());
  assert.equal(parts.length, 1);
  assert.equal(parts[0].name, 'worker.js');
  const actual = Buffer.from(await parts[0].arrayBuffer());
  assert.ok(actual.equals(local), 'Cloudflare의 파일과 재빌드 결과가 다릅니다.');
  assert.equal((await deployments())[0].id, current.id, '검사 중 배포 변경');
  const history = observations.map((item) => {
    assert.equal(item.versions.length, 1);
    assert.equal(item.versions[0].percentage, 100);
    return { id: item.versions[0].version_id, deployed: item.created_on };
  });
  const measurement = {
    edition: release.body.edition,
    id,
    no: info.number,
    created: info.metadata.created_on,
    deployed: current.created_on,
    bytes: local.length,
    bundle: await sum(local),
    wrangler: version,
    history,
  };
  await writeFile(out, JSON.stringify(measurement) + '\n', { flag: 'wx', mode: 0o600 });
  console.log('배포 파일과 재빌드 일치', measurement.edition, measurement.bytes, measurement.bundle);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
