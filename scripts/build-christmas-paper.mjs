// The PDF and the web edition use the same equations, tables and prose.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const katex = createRequire(import.meta.url)('katex');
const root = fileURLToPath(new URL('../public/christmas/method/', import.meta.url));
const read = (f) => readFileSync(join(root, f), 'utf8');
const run = (cmd, args) =>
  execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const lean = process.env.LEAN || 'lean';
const version = run(lean, ['--version']);
assert.match(version, /version 4\.19\.0/);
const source = read('Uniform.lean');
assert.doesNotMatch(source, /\b(?:sorry|admit|axiom|native_decide|unsafe)\b/);
const checks = run(lean, ['-DwarningAsError=true', 'Uniform.lean']).split('\n');
const names = [...source.matchAll(/^#print axioms (\w+)$/gm)].map((m) => m[1]);
assert.equal(checks.length, names.length);
for (const [i, line] of checks.entries()) {
  assert.ok(line.startsWith("'Christmas." + names[i] + "' "));
  assert.match(
    line,
    / (?:does not depend on any axioms|depends on axioms: \[(?:propext|Classical\.choice|Quot\.sound)(?:, (?:propext|Classical\.choice|Quot\.sound))*\])$/,
  );
}
const tex = read('report.tex');
if (!process.argv.includes('--web-only')) {
  const stage = mkdtempSync(join(tmpdir(), 'kurone-paper-'));
  try {
    run(process.env.TECTONIC || 'tectonic', ['--outdir', stage, 'report.tex']);
    copyFileSync(join(stage, 'report.pdf'), join(root, 'report.pdf'));
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
const assets = [
  'Uniform.lean',
  'report.tex',
  'report.pdf',
  'deployment-example.json',
  'capture-example.json',
  'closing-example.json',
  '../team-example.csv',
  '../dual-example.json',
  '../sources-example.json',
  '../mixed-example.json',
];
const hashes = Object.fromEntries(
  assets.map((f) => [
    f,
    createHash('sha256')
      .update(readFileSync(join(root, f)))
      .digest('hex'),
  ]),
);
writeFileSync(
  join(root, 'lean-check.json'),
  JSON.stringify({ version, command: 'lean -DwarningAsError=true Uniform.lean', checks, hashes }, null, 2) + '\n',
);

const esc = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const math = (s, displayMode = false) => katex.renderToString(s, { output: 'mathml', displayMode, throwOnError: true });
const line = (s) =>
  s
    .split('$')
    .map((v, i) =>
      i % 2
        ? math(v)
        : esc(v)
            .replace(/\\id\{([^}]+)\}/g, '<code>$1</code>')
            .replaceAll('--', '–'),
    )
    .join('');
const ids = ['introduction', 'odds', 'random', 'retry', 'experiment', 'discussion', 'conclusion', 'appendix'];
const proofIds = [
  'ownerInterval',
  'xorExactlyOne',
  'xorExactlyOne',
  'optimalAmongFunctions',
  'implementation',
  'weightedRoster',
  'acceptedOrPending',
  'rejectBound',
  'replayIff',
  'calculatorExact',
];
let count = 0,
  table = 0;
const blocks = tex
  .slice(tex.indexOf('\\minor{초록}'))
  .replaceAll('\\#', '#')
  .replace(/\\newpage|\\end\{document\}/g, '')
  .replace(/\\begin\{equation\}([\s\S]*?)\\end\{equation\}/g, (_, expr) => {
    const eq = expr.trim().replace(/\s+/g, ' ');
    const name = proofIds[count++];
    return (
      '\n<figure id="eq' +
      count +
      '"><div class="equation">' +
      math(eq, true) +
      '</div><figcaption><details>' +
      '<summary>식 (' +
      count +
      ') LaTeX와 관련 Lean 정리</summary><pre>' +
      esc(eq) +
      '</pre><pre>' +
      esc(source.match(new RegExp('theorem ' + name + ' [\\s\\S]*?(?=\\n\\n|\\nend )'))[0]).replaceAll('\n', '&#10;') +
      '</pre></details></figcaption></figure>\n'
    );
  })
  .replace(/\\begin\{center\}([\s\S]*?)\\end\{center\}/g, (_, rows) => {
    const title = ['표 1. 팀별 마감 집계와 160비트 입력의 최소 거절 수', '표 2. 공개 실험에서 다시 계산한 당첨 번호'][
      table++
    ];
    return (
      '\n<div class="table"><table><caption>' +
      title +
      '</caption>' +
      rows
        .split('\n')
        .filter((row) => row.includes('&'))
        .map((r, i) => {
          const cells = r.split('\\\\')[0].split('&');
          return (
            '<tr>' +
            cells
              .map((c, j) => {
                const tag = i && j ? 'td' : 'th';
                return '<' + tag + '>' + line(c.trim()) + '</' + tag + '>';
              })
              .join('') +
            '</tr>'
          );
        })
        .join('') +
      '</table></div>\n'
    );
  })
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean)
  .map((row) => {
    if (row.startsWith('<')) return row;
    if (row.startsWith('\\parthead')) return '<h2 id="' + ids.shift() + '">' + line(row.slice(10, -1)) + '</h2>';
    if (row.startsWith('\\minor')) return '<h3>' + line(row.slice(7, -1)) + '</h3>';
    if (row.startsWith('\\keyval'))
      return row.replace(/\\keyval\{(.+?)\}\{(.+?)\}/, '<p class="record"><span>$1</span><code>$2</code></p>');
    if (row.startsWith('\\refitem'))
      return row.replace(/\\refitem\{(.+?)\}\{(.+?)\}/, '<p class="note"><a href="$1">$2</a></p>');
    return '<p>' + line(row) + '</p>';
  })
  .join('\n');
assert.equal(count, proofIds.length);
assert.equal(ids.length, 0);
assert.ok(tex.includes('정리 ' + names.length + '개의 공리'));
const html =
  `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>공개 난수에 기반한 가중 추첨의 균등성과 재현성 | 쿠로네 언니의 크리스마스 추첨</title>
<link rel="icon" type="image/svg+xml" href="../art/santa-cat.svg">
<link rel="stylesheet" href="./paper.css"><link rel="stylesheet" href="../calculation.css">
<script type="module" src="../guard.mjs"></script>
<script type="module" src="./reproduce.mjs"></script>
</head>
<body>
<div id="integrity-alert" role="alert" hidden></div>
<nav><a href="../">추첨판</a><a href="#evidence">검증 기록</a><a href="#calculator">계산기</a><a href="./report.pdf">PDF</a></nav>
<main><article>
<h1>공개 난수에 기반한 가중 추첨의 균등성과 재현성</h1>
<p class="subtitle">유한 입력에서의 최적 거절 규칙과 Lean 4 형식 검증</p>
<p class="english" lang="en">Uniformity and Reproducibility in Weighted Draws with Public Randomness</p>
<p class="byline">unnie.best　쿠로네 언니의 크리스마스 추첨　2026년 12월 21일</p>
` +
  blocks +
  `
</article>
<aside>
<h2 id="evidence">부록 B. 증명과 재현 자료</h2>
<ul class="tools"><li><a href="./report.pdf">논문 PDF</a></li><li><a href="./report.tex" download>LaTeX 원문</a></li>
<li><a href="../independent.zip" download>독립 검증본</a></li>
<li><a href="./Uniform.lean" download>Lean 증명</a></li><li><a href="./lean-check.json">검사 기록</a></li></ul>
<details class="integrity-status">
          <summary data-publication>공개 파일 검증 준비 중</summary>
          <div data-history></div>
          <button type="button" data-inspect-again>다시 대조</button>
        </details>
<section class="abstract" id="calculate">
<h3>자동 검산 결과</h3>
<p id="calc" role="status">저장된 명단과 공개 서명을 확인하고 있습니다.</p>
<button type="button" id="archive-example" hidden>이 실험의 오프라인 검산본 저장</button>
<p id="comparison" class="note"></p>
<p id="running-edition" class="note" role="status" hidden></p>
<p id="proof-state" class="note"></p><p id="remote" class="note"></p>
<details><summary>검산 내역과 Lean 코드 전문</summary>
<p class="note" id="detail"></p><pre id="checks"></pre><pre id="source"></pre></details>
</section>
<h2 id="calculator">부록 C. 공 번호의 수치 검산</h2>
<p>처음 입력부터 나머지를 구하는 과정까지 한 팀씩 표시합니다. 각 식은 당첨자를 다시 계산한 결과에서 만들었습니다.</p>
<div id="pick-rank"></div><p id="math-summary"></p><div class="calculation" id="manual"></div>
<h3>공개 실험 파일</h3>
<ul class="tools"><li><a href="../team-example.csv">명단</a></li><li><a href="../dual-example.json">시각 증명</a></li>
<li><a href="../sources-example.json">NIST와 drand 서명</a></li><li><a href="../mixed-example.json">결과</a></li>
<li><a href="../verify.py" download>Python 검증기</a></li>
<li><a href="./capture-example.json" download>마감 전 댓글 수집 기록</a></li>
<li><a href="./closing-example.json" download>마감 후 댓글 수집과 재수집 기록</a></li>
<li><a href="./deployment-example.json" download>제6판부터 제9판까지의 배포 기록</a></li>
<li><a href="https://github.com/hwirys/hwirys.github.io/commit/e6e164deae1875bbd46bbad3383e4ad31c596f99">제9판 소스 변경 내역</a></li>
<li><a href="https://github.com/hwirys/hwirys.github.io/tree/christmas-receipts/deployments">배포 후 관측 기록</a></li></ul>
</aside></main>
<footer><a href="../#official">공식 기록 자동 검증</a><a href="../#example">예시의 공 번호 보기</a></footer>
</body></html>
`;
writeFileSync(join(root, 'index.html'), html);
console.log(names.length, 'Lean checks,', count, 'equations from report.tex');
