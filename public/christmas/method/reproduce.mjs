import { compareCaptures } from '../coverage.mjs';
import { checkEvidence } from '../registry.mjs';
import { checkHistory, checkPushes } from '../publication.mjs';
import { verifyMeasurements } from '../deployment.mjs';
import { TEAM_NAMES } from '../teams.mjs';
import { renderCalculation } from '../calculation.mjs';
import { saveArchive } from '../archive-ui.mjs';
import { LiveDraw, matchSetup, rangesAt, audit } from '../live.mjs';
import { splitTeamSheet, teamRoster } from '../roster.mjs';
import { verifyTicket } from '../timestamp.mjs';
import { mixedWord, ticketAt } from '../uniform.mjs';
import { fetchSources, scheduleOf } from '../sources.mjs';
const $ = (id) => document.getElementById(id);
const check = (yes, what) => {
  if (!yes) throw Error(what + ' 불일치');
};
const bytes = async (path) => {
  const res = await fetch(new URL(path, import.meta.url), {
    credentials: 'omit',
    cache: 'no-cache',
    redirect: 'error',
    signal: AbortSignal.timeout(18000),
  });
  check(res.ok, path);
  return res.arrayBuffer();
};
const decode = (data) => new TextDecoder().decode(data);
const digest = async (data) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2, '0')).join(
    '',
  );

async function currentState(baseline) {
  if (location.origin !== 'https://unnie.best') return;
  const status = $('running-edition');
  status.hidden = false;
  status.textContent = '현재 배포 기록과 공식 예약을 대조하고 있습니다.';
  try {
    const { readOfficial } = await import('../registry-client.mjs');
    const { summary, book, observed } = await readOfficial(AbortSignal.timeout(36000));
    check(summary.id === baseline.evidence, '제9판 마감 명단');
    const version = observed.edition;
    status.textContent =
      '현재 제' +
      version +
      '판의 서버 버전과 마감 명단이 배포 기록과 일치합니다. ' +
      (observed.bundle === baseline.bundle
        ? '서버 코드의 지문도 논문의 제9판과 같습니다. '
        : '서버 코드의 지문은 논문의 제9판과 다릅니다. ') +
      '공식 예약 ' +
      Number(!!book.first) +
      '건, 발표 ' +
      book.reveals.length +
      '건.';
    status.dataset.result = 'ok';
  } catch (error) {
    status.classList.add('failed');
    status.dataset.result = 'error';
    status.textContent = '현재 서버 대조 미완료. ' + error.message;
  }
}

async function online(record) {
  $('remote').textContent = '외부 원본과 보관본을 대조하고 있습니다.';
  try {
    const plan = scheduleOf(record);
    for (const w of record.winners) {
      const pulse = await fetchSources(
        w.pulse.round,
        plan,
        AbortSignal.timeout(14000),
        w.rank === 1 ? null : record.winners[0].pulse.nist,
      );
      if (
        pulse.signature !== w.pulse.signature ||
        pulse.nist.some((p, i) => p.outputValue !== w.pulse.nist[i].outputValue)
      ) {
        $('remote').textContent = '외부 원본과 보관본이 다릅니다.';
        $('remote').className = 'failed';
        return;
      }
    }
    $('remote').textContent = '현재 NIST와 drand가 제공한 원본도 보관본과 일치합니다.';
  } catch (e) {
    $('remote').textContent = '외부 원본과의 추가 대조는 완료하지 못했습니다. ' + e.message;
  }
}

async function calculate() {
  const { checks, command, hashes } = JSON.parse(decode(await bytes('lean-check.json')));
  const files = {};
  await Promise.all(
    Object.entries(hashes).map(async ([name, hash]) => {
      check(/^(?:\.\.\/)?[a-zA-Z-]+\.[a-z]+$/.test(name), '파일 경로');
      const value = await bytes(name);
      check((await digest(value)) === hash, name);
      if (!name.endsWith('.pdf')) files[name] = decode(value);
    }),
  );
  const pair = ['capture-example.json', 'closing-example.json'].map((name) => JSON.parse(files[name]));
  const { before, after } = await compareCaptures(...pair);
  const { snapshot } = await import('../snapshot.mjs');
  const roster = await checkEvidence(snapshot);
  check(roster.closed && JSON.stringify(snapshot.coverage) === JSON.stringify(pair), '마감 명단과 수집 기록');
  const delta = after.comparison;
  check(
    after.total === 243 &&
      after.example === 3 &&
      after.images === 240 &&
      after.other + after.late === 0 &&
      delta.matched === 242 &&
      delta.added === 1 &&
      delta.recovered === 8,
    '마감 대조 내역',
  );
  check(
    roster.images === after.images &&
      roster.excluded === 1 &&
      roster.unique === 239 &&
      roster.members.join(',') === '9,6,4' &&
      roster.total.join(',') === '100,37,102',
    '팀별 배정',
  );
  const remainders = roster.total.map((n) => Number((1n << 160n) % BigInt(n)));
  check(remainders.join(',') === '76,9,52', '표 1 최소 거절 수');
  const releases = await checkHistory(JSON.parse(decode(await bytes('../publication.json'))));
  const pushes = checkPushes(JSON.parse(decode(await bytes('../pushes.json'))), releases);
  const compared = await verifyMeasurements(JSON.parse(files['deployment-example.json']), releases.slice(0, 9), pushes);
  const closing = compared.at(-1);
  check(before.total === 242 && before.example === 3 && before.images === 239, '마감 전 수집 내역');
  check(
    closing.bytes === 715179 &&
      closing.evidence === roster.id &&
      closing.count === 0 &&
      closing.deployed - closing.pushed === 13113 &&
      files['report.tex'].includes(closing.bundle) &&
      files['report.tex'].includes(closing.commit),
    '제9판 명단과 서버 코드',
  );
  void currentState(closing);
  $('comparison').textContent =
    '제6절 검산 결과. 재수집으로 빠졌던 ' +
    delta.recovered +
    '건을 확인했습니다. 마감 전 ' +
    before.total +
    '건의 지문이 일치하고 새 댓글은 ' +
    delta.added +
    '건입니다. 마감 후 ' +
    after.total +
    '건에서 예시 ' +
    after.example +
    '건과 중복 ' +
    roster.excluded +
    '건을 빼면 공 ' +
    roster.unique +
    '개입니다. 표 1의 최소 거절 수는 ' +
    remainders.join(', ') +
    '입니다. ' +
    '제6판부터 제9판까지 배포 기록 4건을 확인했습니다. 제9판의 커밋과 서버 코드 지문이 논문과 일치합니다.';
  const source = files['Uniform.lean'];
  const names = [...source.matchAll(/^#print axioms (\w+)$/gm)].map((m) => m[1]);
  check(
    names.length === 40 &&
      checks.length === names.length &&
      ['noSeedFunction', 'replayUnique', 'calculatorBallot', 'sameBallot', 'additions'].every((name) =>
        names.includes(name),
      ) &&
      checks.every((line, i) => line.startsWith("'Christmas." + names[i] + "' ") && !line.includes('sorryAx')),
    'Lean 검사 기록',
  );
  $('source').textContent = source;
  $('checks').textContent = command + '\n' + checks.join('\n');
  $('proof-state').textContent =
    'Lean 4.19.0으로 발행 전에 검사한 정리 ' +
    names.length +
    '개. 이 페이지에서 증명 원문, 논문과 실험 파일의 지문이 검사 기록과 일치함을 확인했습니다.';
  const json = (name) => JSON.parse(files['../' + name + '-example.json']);
  const ticket = json('dual'),
    pulses = json('sources'),
    saved = json('mixed');
  await verifyTicket(ticket);
  const entries = teamRoster(splitTeamSheet(files['../team-example.csv'])).entries;
  const record = await matchSetup({ entries, quotas: [1, 1, 1] }, ticket.code, ticket.stamp);
  const draw = new LiveDraw(record);
  const lines = [];
  check(pulses.length === 3, '회차 수');
  for (const p of pulses) {
    await draw.acceptPulse(p);
    const w = await draw.next();
    const { local, drand, word } = mixedWord(w.pulse, w.rank);
    const interval = rangesAt(record, w.rank).find((r) => r.start <= w.ball && w.ball <= r.end);
    const lean =
      'ballot 0x' + local.toLowerCase() + ' 0x' + drand.toLowerCase() + ' ' + w.remaining + ' = some ' + w.ball;
    check(
      source.includes(lean) && interval?.name === w.name && Number(word % BigInt(w.remaining)) + 1 === w.ball,
      '공 번호',
    );
    lines.push(w.name + ' ' + w.ball + '번, 배정 ' + interval.start + '~' + interval.end + '번');
  }
  await audit(saved, ticket.code, record.proof);
  check(
    saved.proof === record.proof &&
      [...document.querySelectorAll('.record code')].some((el) => el.textContent === record.proof),
    '논문 최종값',
  );
  for (let mask = 0; mask < 256; mask++) {
    const count = Array(18).fill(0);
    for (let x = 0; x < 256; x++) count[ticketAt(BigInt(x ^ mask), 17, 8) ?? 0]++;
    check(count[0] === 1 && count.slice(1).every((v) => v === 15), '8비트 전수 검사');
  }
  const changed = structuredClone(saved);
  changed.winners[0].ball++;
  let caught = false;
  try {
    await audit(changed, ticket.code, record.proof);
  } catch {
    caught = true;
  }
  check(caught, '변조 탐지');
  $('detail').textContent =
    lines.join(', ') +
    '. 8비트 입력 65,536쌍에서 각 공의 횟수가 같았습니다. 당첨 번호를 바꾼 사본은 검증에서 탈락했습니다.';
  $('calc').textContent =
    '시각 증명, NIST 2건과 drand 3건의 서명이 유효합니다. 실험 명단에서 다시 뽑은 3번, 5번, 1번과 최종 지문이 일치합니다.';
  $('calculate').dataset.result = 'ok';
  for (const w of record.winners) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = TEAM_NAMES[w.team - 1];
    button.onclick = () => {
      for (const b of $('pick-rank').children) b.setAttribute('aria-pressed', String(b === button));
      renderCalculation($('manual'), record, w.rank);
      $('math-summary').textContent =
        w.remaining + '개로 나눈 나머지는 ' + (w.ball - 1) + '입니다. 1을 더한 ' + w.ball + '번 공이 당첨됐습니다.';
    };
    $('pick-rank').append(button);
    if (w.rank === 1) button.click();
  }
  $('archive-example').hidden = false;
  $('archive-example').onclick = () => saveArchive($('archive-example'), record, { book: { first: null } });
  await online(record);
}
calculate().catch((e) => {
  $('calc').textContent = '자동 검산 미완료. ' + e.message;
  $('calculate').dataset.result = 'error';
});
