import { saveArchive } from './archive-ui.mjs';
import { eligibleForArchive } from './archive.mjs';
import { compareOfficial } from './official-review.mjs';
import { demoRosters } from './scene.mjs';
import { TEAM_NAMES } from './draw.mjs';
import { connected, readPractice } from './registry-client.mjs';
import { DEVICE, PRACTICE } from './uniform.mjs';
import { TIMED, MIXED, usesDrand } from './beacon.mjs';
import { LIVE, LiveDraw, audit, personal, rangesAt } from './live.mjs';

export function demoLink(record) {
  if (record.mode !== 'demo' || ![LIVE, DEVICE, PRACTICE].includes(record.algorithm) || !record.winners.length)
    return '';
  for (const [version, roster] of demoRosters) {
    if (
      record.challenge !== roster.challenge ||
      JSON.stringify(record.quotas) !== JSON.stringify(roster.quotas) ||
      JSON.stringify(record.entries) !== JSON.stringify(roster.entries)
    )
      continue;
    const parts = [record.id, ...record.winners.map((w) => w.nonce), record.proof];
    if (record.algorithm === DEVICE) parts.unshift('d7');
    if (record.algorithm === PRACTICE) parts.unshift('d8');
    if (version) parts.unshift(version);
    return 'https://unnie.best/christmas/#demo=' + parts.join('-');
  }
  return '';
}

export async function readDemo(hash) {
  const match = /^#demo=(?:(\d{12})-)?(d[78]-)?([a-f0-9]{64}(?:-[a-f0-9]{64}){2,4})$/.exec(hash);
  const roster = match && demoRosters.get(match[1] ?? '');
  if (!roster) throw Error('데모 주소가 잘렸거나 명단 버전을 확인할 수 없습니다.');
  const [id, ...nonces] = match[3].split('-');
  const proof = nonces.pop();
  return LiveDraw.demoReplay(roster, id, nonces, proof, match[2] === 'd8-' ? PRACTICE : match[2] ? DEVICE : LIVE);
}

// Recompute the announced prefix, then compare it to the names actually shown on the ticket.
// Never accept an unverified longer record as evidence of announcements still to come.
export async function checkBoard({ record, anchor, shown }) {
  const result = personal(record)
    ? (await LiveDraw.reviewPersonal(record, anchor)).record
    : await audit(record, anchor);
  if (!result.winners.length || result.winners.length !== shown.length) throw Error('발표된 인원과 기록이 다릅니다.');
  return result.winners.map((w) => {
    const person = shown[w.rank - 1];
    if (person?.name !== w.name || person?.team !== w.team || person?.rank !== w.rank)
      throw Error(w.rank + '번째 기록이 화면의 당첨자와 다릅니다.');
    const band = rangesAt(result, w.rank).find((item) => item.name === w.name);
    if (!band || band.start > w.ball || w.ball > band.end || band.end - band.start + 1 !== w.tickets)
      throw Error('당첨 공이 작성자의 번호 범위에 없습니다.');
    return { ...w, start: band.start, end: band.end };
  });
}

const $ = (id) => document.getElementById(id);
const make = (tag, value) => {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
};
function render(record, draws, external, practice) {
  const n = draws.length;
  $('quick-title').textContent = external
    ? '데모 결과를 확인했습니다'
    : n === 1
      ? '당첨 결과가 일치합니다'
      : n + '회 모두 일치합니다';
  $('quick-message').textContent = practice
    ? '이 연습 번호에서 데모를 ' +
      practice.started +
      '번 시작했고 ' +
      practice.finished +
      '번 끝냈습니다. 공유한 기록은 ' +
      practice.number +
      '번째로, 서버가 발급한 난수와 일치합니다.'
    : record.algorithm === PRACTICE
      ? '데모 계산 일치. 오프라인에서는 서버의 시도 횟수를 확인할 수 없습니다.'
      : record.mode === 'demo'
        ? '기기 난수로 데모 결과를 다시 계산했습니다. 공개 전 재추첨 여부는 알 수 없습니다.'
        : personal(record)
          ? '입력한 명단과 공개 난수로 확인했습니다. 예약 시각은 검증하지 않았습니다.'
          : record.algorithm === MIXED
            ? '예약 시각과 NIST의 사전 약속, drand ' + n + '회 서명을 확인했습니다.'
            : record.algorithm === TIMED
              ? '예약 시각과 공개 난수 서명 ' + n + '개를 확인했습니다.'
              : usesDrand(record)
                ? '공개 난수 서명과 당첨 순서를 확인했습니다.'
                : '기기 난수로 발표 순서대로 다시 계산했습니다.';
  for (const w of draws) {
    const row = make('div', '');
    row.className = 'quick-row team' + (w.team - 1);
    const line = make('div', '');
    line.append(make('span', TEAM_NAMES[w.team - 1]), make('strong', w.name));
    const range = w.start === w.end ? w.start + '번' : w.start + '~' + w.end + '번';
    const band = make('p', w.remaining.toLocaleString('ko-KR') + '개 중 ');
    band.append(make('b', w.ball + '번'), document.createTextNode(' 당첨'));
    const pct = ((100 * w.tickets) / w.remaining).toLocaleString('ko-KR', { maximumFractionDigits: 4 });
    const owner = make(
      'span',
      '배정 번호 ' +
        range +
        ' / 당첨 확률 ' +
        w.tickets +
        '/' +
        w.remaining +
        ' (' +
        (pct === '0' ? '<0.0001' : pct) +
        '%)',
    );
    row.append(line, band, owner);
    $('quick-rows').append(row);
  }
  $('quick-id').textContent = '확정 지문 앞 12자리  ' + record.commitment.slice(0, 12);
  const link = demoLink(record);
  $('demo-url').value = link;
  $('copy-demo').hidden = !link;
  $('demo-url').hidden = true;
  $('copy-demo').textContent = '데모 검증 링크 복사';
  $('quick-detail').hidden = false;
  $('quick-archive').hidden = !eligibleForArchive(record);
  $('quick-archive').onclick = () => saveArchive($('quick-archive'), record);
}
export function quickCheck(current, openFiles, showChain, copy, replay, sync) {
  let task = 0;
  const quick = $('quick-check');
  const files = $('audit-files');
  function leave() {
    task++;
    quick.hidden = true;
    files.hidden = false;
    $('demo-url').value = '';
    $('quick-replay').onclick = $('quick-detail').onclick = null;
    $('quick-rows').replaceChildren();
  }
  $('audit').addEventListener('close', leave);
  $('check-another').onclick = () => {
    leave();
    openFiles();
  };
  $('copy-demo').onclick = async () => {
    const input = $('demo-url');
    input.hidden = false;
    await copy('demo-url', 'copy-demo');
    input.hidden = $('copy-demo').textContent === '복사 완료';
  };
  return async (hash = '') => {
    const source = current();
    if (!source && !hash) return openFiles();
    const id = ++task;
    files.hidden = true;
    quick.hidden = false;
    $('audit-title').textContent = '결과 검증';
    $('quick-rows').replaceChildren();
    $('quick-title').textContent = '처음부터 다시 계산하는 중';
    $('quick-message').textContent = '';
    $('quick-id').textContent = '';
    $('quick-official').hidden = true;
    $('quick-replay').hidden = true;
    quick.dataset.result = 'working';
    $('quick-archive').hidden = $('quick-detail').hidden = $('copy-demo').hidden = $('demo-url').hidden = true;
    $('check-another').hidden = !!source?.readOnly;
    $('audit').showModal();
    $('audit').scrollTop = 0;
    try {
      let data = source;
      if (hash) {
        const record = await readDemo(hash);
        data = { record, shown: record.winners, anchor: record.commitment };
      }
      const checked = await checkBoard(data);
      const practice = connected && data.record.algorithm === PRACTICE ? await readPractice(data.record) : null;
      if (id !== task || !$('audit').open) return;
      if (connected && data.record.algorithm === MIXED) {
        if (!hash) await sync?.();
        const registered = await compareOfficial(data.record);
        if (id !== task || !$('audit').open) return;
        $('quick-official').textContent = registered;
        $('quick-official').hidden = false;
      }
      render(data.record, checked, !!hash, practice);
      quick.dataset.result = 'ok';
      $('quick-detail').onclick = () => showChain(data.record);
      // Do not replace an open live reservation or extend a guest's partial link with fresh randomness.
      if (!hash || !source?.readOnly) {
        $('quick-replay').textContent =
          hash || data.record.kind === 'result' ? '같은 결과 재생' : '방금 발표 다시 보기';
        $('quick-replay').hidden = false;
        $('quick-replay').onclick = () => {
          if (id !== task || !$('audit').open) return;
          $('audit').close();
          replay(data.record, !!hash);
        };
      }
    } catch (error) {
      if (id !== task || !$('audit').open) return;
      quick.dataset.result = 'error';
      $('quick-title').textContent = '검증 실패';
      $('quick-message').textContent = error.message;
    }
  };
}
