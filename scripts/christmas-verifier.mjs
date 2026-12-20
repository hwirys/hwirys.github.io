// Bundled into a standalone file. Downloads are treated as bytes or JSON, never imported or evaluated.
import {
  archivePath,
  baseURL,
  checkHistory,
  checkPushes,
  compareOriginals,
  compareSite,
  compareCurrentTree,
  previousEdition,
  treeURL,
  fingerprintFile,
  sum,
  Modification,
} from '../public/christmas/publication.mjs';
import { describeComparison } from '../public/christmas/coverage.mjs';
import { verifyBook } from '../public/christmas/ledger.mjs';
import { checkEvidence } from '../public/christmas/registry.mjs';
import { replayOfficial } from '../public/christmas/official-replay.mjs';
import { reviewServer } from '../public/christmas/server-check.mjs';
import { TEAM_NAMES } from '../public/christmas/teams.mjs';

const pinned = '9f304ae10d543a6a872694de62507fffbd07459084109a8c2666f8bcd654db92';
const $ = (name) => document.getElementById(name);
const when = (at) => new Date(at + 32400000).toISOString().slice(0, 19).replace('T', ' ') + ' KST';
function row(title, content) {
  const dt = document.createElement('dt'),
    dd = document.createElement('dd');
  dt.textContent = title;
  dd.textContent = content;
  $('results').append(dt, dd);
}
async function bytes(url) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    cache: 'no-store',
  });
  if (r.status === 404 || r.status === 410) throw new Modification('파일 누락. ' + url.split('?')[0]);
  if (!r.ok) throw Error('응답 오류 ' + r.status);
  return r.arrayBuffer();
}
const read = (file) => JSON.parse(new TextDecoder().decode(file));
const json = async (url) => read(await bytes(url));
async function history() {
  const log = await json(baseURL + 'api/official');
  if (!Array.isArray(log.entries) || !Number.isSafeInteger(log.count)) throw Error('공식 기록의 건수 오류');
  while (log.entries.length < log.count) {
    const page = await json(baseURL + 'api/official?start=' + log.entries.length);
    if (!page.entries?.length || page.count !== log.count || page.head !== log.head)
      throw Error('읽는 동안 공식 기록이 바뀌었습니다. 다시 검사하세요.');
    log.entries.push(...page.entries);
  }
  return log;
}
async function verify() {
  if ($('run').disabled) return;
  $('run').disabled = true;
  $('status').textContent = '공개 기록을 대조하고 있습니다.';
  $('status').className = '';
  $('results').replaceChildren();
  try {
    const file = await bytes(baseURL + 'publication.json');
    const trail = await checkHistory(read(file));
    if (trail.length < 10) throw new Modification('독립 검증본이 발행되기 전의 판이 전달됐습니다.');
    if (trail[8]?.hash !== pinned) throw new Modification('이 검증본에 보관된 마감 명단 제9판과 연결되지 않습니다.');
    const { body } = trail.at(-1);
    const prior = await previousEdition(trail, file);
    const endpoint = treeURL + '&edition=' + body.edition;
    const tree = await json(endpoint).catch(() => null);
    const compared = tree
      ? (await compareCurrentTree(tree, body, file, prior, () => json(endpoint + '&retry=1'))).count
      : await compareOriginals(body, file, bytes, prior);
    row(
      '공개 이력',
      '제' +
        trail.length +
        '판까지 서명 확인. GitHub ' +
        compared +
        '개 파일 일치.' +
        (tree ? '' : ' 공개 목록 외 추가 파일은 확인하지 못했습니다.'),
    );
    const count = await compareSite(body, (path) => bytes(baseURL + path), 5, prior);
    row('웹사이트', count + '개 파일의 내용이 모두 일치합니다. 검사 화면과 승인 화면을 포함합니다.');
    const [pushFile, evidence, log] = await Promise.all([
      bytes(baseURL + archivePath),
      json(baseURL + 'api/evidence'),
      history(),
    ]);
    if ((await sum(pushFile)) !== body.files.find((r) => r[0].endsWith('/' + archivePath))?.[1])
      throw new Modification('GitHub 시각 목록');
    const pushes = checkPushes(read(pushFile), trail);
    const summary = await checkEvidence(evidence.snapshot);
    const book = await verifyBook(log, evidence.snapshot, summary);
    const { current, series } = await reviewServer(trail, pushes, evidence, summary, log, json);
    row('서버', series.length + '개 배포 기록과 서명 확인. 제' + current.edition + '판 서버 버전 일치.');
    row('반영 시각', 'GitHub ' + when(current.pushed) + ' / Cloudflare ' + when(current.deployed));
    row('서버 코드 SHA-256', current.bundle);
    if (summary.coverage) {
      const { before, after } = summary.coverage;
      row(
        '게시판',
        '수집 ' +
          before.total +
          '건과 ' +
          after.total +
          '건. 게시물마다 표시 수, 댓글 수, 수집 수 일치. ' +
          describeComparison(summary.coverage),
      );
    }
    row(
      '출석 집계',
      (summary.closed ? '마감' : '중간') +
        ' 집계. 사진 댓글 ' +
        summary.images +
        '건, 중복 ' +
        summary.excluded +
        '건, 공 ' +
        summary.unique +
        '개.',
    );
    row(
      '공식 기록',
      '예약 ' +
        Number(!!book.first) +
        '건, 거부 ' +
        book.blocked +
        '건, 발표 ' +
        book.reveals.length +
        '건. 서명과 판정 순서 일치.',
    );
    if (book.first) {
      const draw = await replayOfficial(evidence.snapshot.entries, book);
      for (const w of draw.winners) row(TEAM_NAMES[w.team - 1], w.ball + '번 ' + w.name);
      if (draw.winners.length < 3) row('다음 회차', '공개 예정 시각 전입니다.');
      else row('최종 검증값', draw.proof);
    }
    $('status').className = 'ok';
    $('status').textContent = '대조 완료. 저장한 서명과 현재 공개 자료가 일치합니다.';
  } catch (err) {
    $('status').className = 'alert';
    $('status').textContent = (err instanceof Modification ? '변조 의심 경고. ' : '검증 미완료. ') + err.message;
  } finally {
    $('run').disabled = false;
  }
}
$('run').onclick = verify;
verify();
