import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';

const result = await build({
  target: 'es2022',
  format: 'iife',
  platform: 'browser',
  write: false,
  bundle: true,
  charset: 'utf8',
  minify: true,
  entryPoints: ['scripts/christmas-verifier.mjs'],
  metafile: true,
  tsconfigRaw: { compilerOptions: { alwaysStrict: true } },
});
for (const name of Object.keys(result.metafile.inputs))
  if (/(snapshot|scene|registry-client|official-review)\.mjs$/.test(name)) throw Error('명단이 포함될 수 있는 의존성');
const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replaceAll('\r\n', '\n');
const hash = createHash('sha256').update(script).digest('base64');
const html =
  `<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-` +
  hash +
  `';
connect-src https://unnie.best https://raw.githubusercontent.com https://api.github.com https://beacon.nist.gov
https://api.drand.sh https://api2.drand.sh https://drand.cloudflare.com;
style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>독립 검증본 | 쿠로네 언니의 크리스마스 추첨</title>
<style>
body{max-width:43rem;padding:1.2rem;margin:4vh auto;color:#172537;font:16px/1.6 system-ui;overflow-wrap:anywhere}
h1{font-size:1.55rem}dt{font-weight:750}dd{margin:0 0 .8rem}button{font:inherit;padding:.5rem 1rem}
#status{font-weight:bold}.ok{color:#006542}.alert{color:#9d1620}small{color:#4e5862}
</style>
<h1>쿠로네 언니의 크리스마스 추첨</h1>
<p>독립 검증본은 사이트에서 받은 파일을 실행하지 않습니다. 이 파일에 보관한 검사 코드와 공개키로 대조합니다.</p>
<p role="status" id="status">검사를 준비하고 있습니다.</p><dl id="results"></dl>
<button id="run" type="button">다시 대조</button>
<p><small>네트워크가 필요합니다. 대조 범위는 보관한 수집본과 배포 시점의 관측 기록, 서명된 방송 요청입니다.</small></p>
<script>` +
  script +
  `</script></html>\n`;
const zip = execFileSync(
  'python3',
  [
    '-c',
    `
import sys,io,zipfile
buf=io.BytesIO()
with zipfile.ZipFile(buf,'w') as f:
 f.writestr(zipfile.ZipInfo('Kurone-Verify.html'),sys.stdin.buffer.read(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
sys.stdout.buffer.write(buf.getvalue())`,
  ],
  { input: html, maxBuffer: 8000000 },
);
await writeFile('public/christmas/independent.zip', zip);
console.log('독립 검증본', zip.length, '바이트');
