import { describeComparison } from './coverage.mjs';
import { requireCheckedVersion } from './integrity.mjs';
import { saveArchive } from './archive-ui.mjs';
import { officialSetup, reconstruct } from './official-review.mjs';
import { LiveDraw, through } from './live.mjs';
import { TEAM_NAMES } from './teams.mjs';
import { kstRound, roundFor, checkLead, firstRelease } from './beacon.mjs';
import { scheduleOf } from './sources.mjs';
import { localTime, koreanTime, downloadPublic } from './public-ui.mjs';
import { publicTicket } from './timestamp.mjs';
import { presenter, readOfficial, officialRequest } from './registry-client.mjs';
import { stationCat } from './village.mjs';
import { snapshot } from './snapshot.mjs';

const $ = (name) => document.getElementById('book-' + name);
const item = (tag, message) => {
  const n = document.createElement(tag);
  n.textContent = message;
  return n;
};
const decision = {
  reserved: '첫 예약 확정',
  blocked: '다른 예약 또는 발표 거부',
  same: '같은 예약 재전송',
  late: '시간 초과',
  'wrong-sheet': '출석 집계 불일치',
  revealed: '발표 등록',
  replayed: '같은 발표 재전송',
  conflict: '다른 발표 거부',
  'out-of-order': '발표 순서 또는 시간 오류',
};

function explain(message, failed = false) {
  $('progress').textContent = message;
  $('progress').classList.toggle('error', failed);
}
function describe({ book, summary: s, log, pinned, observed }) {
  $('counts').textContent =
    localTime(s.asOf) +
    (s.closed ? ' 마감 집계. ' : ' 중간 집계. ') +
    '사진 댓글 ' +
    s.images +
    '개 중 중복 ' +
    s.excluded +
    '개를 제외하고 공 ' +
    s.unique +
    '개를 배정했습니다. ' +
    '날짜와 방송을 사진 등으로 보완한 출석 ' +
    s.extra +
    '건을 포함합니다.';
  const audit = $('outside');
  audit.replaceChildren();
  if (s.coverage) {
    const { before, after } = s.coverage;
    const late = after.other + after.late;
    audit.append(
      item(
        'p',
        '게시판 ' +
          after.total +
          '건, 글별 수집 ' +
          after.total +
          '건 일치. 예시 글 ' +
          after.example +
          '건' +
          (late ? ', 출석 조건 밖 ' + late + '건' : '') +
          ' 제외.',
      ),
    );
    audit.append(
      item(
        'p',
        '시각 증명 ' + localTime(before.seen) + ' / ' + localTime(after.seen) + '. ' + describeComparison(s.coverage),
      ),
    );
  }
  if (observed) {
    audit.append(
      item(
        'p',
        '제' +
          observed.edition +
          '판의 GitHub 반영과 Cloudflare 배포 기록 일치. 서버 코드 ' +
          observed.bytes.toLocaleString('ko-KR') +
          '바이트를 대조했습니다.',
      ),
    );
    $('server-status').textContent = '댓글과 서버 배포 기록 대조 결과';
    audit.append(
      item('p', 'GitHub 반영　' + localTime(observed.pushed)),
      item('p', 'Cloudflare 배포　' + localTime(observed.deployed)),
      item('p', '서버 관측 시각 증명　' + localTime(observed.issued)),
      item('h3', '서버 코드 SHA-256'),
      item('code', observed.bundle),
    );
  }
  $('crosscheck').hidden = !audit.childElementCount;
  $('totals').replaceChildren(
    ...TEAM_NAMES.map((name, i) => {
      const line = item('div', '');
      line.append(item('strong', name), item('span', s.members[i] + '명'), item('span', '공 ' + s.total[i] + '개'));
      return line;
    }),
  );
  $('summary').textContent =
    '확정 ' + Number(!!book.first) + '건, 같은 예약 재전송 ' + book.same + '건, 거부 ' + book.blocked + '건';
  $('status').textContent =
    (book.first
      ? '승인된 방송 기기의 요청과 시각 증명을 확인했습니다. 다른 기기도 같은 예약을 사용합니다.'
      : s.closed
        ? '아직 공식 예약이 없습니다. 예약하면 서명과 발표 내역이 이곳에 남습니다.'
        : '12월 21일 0시 출석 마감 후 집계가 확정되면 예약을 받습니다.') +
    (pinned ? '' : ' 이 브라우저에는 최근 확인한 기록의 지문을 보관할 수 없습니다.');
  $('lines').replaceChildren();
  for (const e of log.entries) {
    $('lines').append(
      item('p', e.sequence + '번　' + localTime(e.at) + '　' + decision[e.status]),
      item('code', e.hash),
    );
  }
  if (!log.entries.length) $('lines').append(item('p', '등록된 요청이 없습니다.'));
  $('lines').append(item('h3', '출석 집계 지문'), item('code', s.id));
  if (book.first) $('lines').append(item('h3', '예약 코드'), item('code', book.first.code));
  $('export').onclick = () => downloadPublic('official-log', { snapshot, log });
  $('body').hidden = false;
}
function drawResults(record, book, end) {
  const n = record.winners.length;
  const count = book.reveals.length;
  const full = n === 3;
  if (end && full && end !== record.proof) throw Error('공유된 검증값과 세 팀의 최종 계산값이 다릅니다.');
  const waiting = new Set([...$('rounds').querySelectorAll('details[open]')].map((d) => d.dataset.rank));
  $('rounds').replaceChildren(item('p', 'NIST ' + localTime(firstRelease(scheduleOf(record)))));
  for (let i = 0; i < 3; i++) {
    const w = record.winners[i],
      title = TEAM_NAMES[i] + '　';
    const result = w && w.name + '　' + w.remaining + '개 중 ' + w.ball + '번';
    if (!w) $('rounds').append(item('p', title + koreanTime(roundFor(record, i + 1)) + ' 예정'));
    else if (i < count) $('rounds').append(item('p', title + result + '　발표 일치'));
    else {
      const row = item('details', '');
      row.dataset.rank = String(i + 1);
      row.open = waiting.has(row.dataset.rank);
      row.append(item('summary', title + '계산 완료, 발표 전 결과 보기'), item('p', result));
      $('rounds').append(row);
    }
  }
  if (full) $('rounds').append(item('h3', '최종 검증값'), item('code', record.proof));
  $('downloads').hidden = false;
  $('archive').hidden = !n;
  $('save').onclick = () => downloadPublic('official-' + record.kind, record);
  explain(
    '명단과 첫 예약 일치. ' +
      n +
      '팀 계산 완료, 방송 발표 ' +
      count +
      '건 일치.' +
      (end ? (full ? ' 공유된 검증값도 일치합니다.' : ' 최종값은 세 팀 계산 후 자동 대조합니다.') : ''),
  );
}

export function officialPanel({ start, practice, files, showChain, notice }) {
  const dialog = document.getElementById('official');
  let request, timer, countdown, host, expected, proof, state, record, access, options;
  function stop() {
    clearTimeout(timer);
    clearInterval(countdown);
    request?.abort();
  }
  function begin() {
    stop();
    request = new AbortController();
    return request.signal;
  }
  function fail(e) {
    $('body').hidden = $('start').hidden = true;
    $('retry').hidden = false;
    $('retry').textContent = e.reload ? '새 집계로 다시 열기' : '공식 기록 다시 받기';
    $('retry').onclick = e.reload ? () => location.reload() : refresh;
    explain(e.message, true);
  }
  const auth = $('auth');
  stationCat(auth.querySelector('canvas').getContext('2d'), 0, 0);
  function pairError(message = '') {
    $('pair-error').hidden = !message;
    $('pair-error').textContent = message;
  }
  function authorization(previous) {
    const { book, summary } = state;
    const waiting = access.action === 'waiting';
    const done = book.reveals.length === 3;
    const closed = access.action === 'closed' || done;
    auth.hidden = false;
    auth.dataset.delivery = access.approved ? 'approve' : waiting ? 'waiting' : 'ready';
    $('connect').hidden = !!access.approved || waiting || closed;
    $('number').hidden = $('withdraw').hidden = !waiting;
    $('refresh').hidden = !waiting && !(access.approved && !summary.closed);
    $('refresh').textContent = waiting ? '지금 확인' : '마감 집계 다시 받기';
    const title = done
      ? '세 팀 발표 완료'
      : access.approved
        ? '승인 완료!'
        : closed
          ? '방송 기기 연결 완료'
          : waiting
            ? '승인 대기 중...'
            : '방송 기기 연결';
    if ($('pair-title').textContent !== title) $('pair-title').textContent = title;
    $('operator').textContent = done
      ? '아래에서 공식 기록을 확인할 수 있어요.'
      : access.approved
        ? book.first
          ? '이 브라우저에서 기존 예약을 이어갈 수 있어요.'
          : summary.closed
            ? '이제 추첨 시각을 정해 주세요. 아직 예약 전이에요.'
            : '출석 마감 후 이 브라우저에서 예약할 수 있어요.'
        : closed
          ? '이미 다른 브라우저가 승인됐어요. 이곳에서도 결과를 볼 수 있어요.'
          : waiting
            ? '메일을 받은 분께 이 번호를 알려 주세요. 승인되면 화면이 바뀌어요.'
            : previous === 'waiting'
              ? '번호가 만료됐어요. 새 번호를 받아 주세요.'
              : '방송에 쓸 브라우저에서만 요청해 주세요. 시청할 때는 필요 없어요.';
    $('config').hidden = $('warn').hidden = !access.approved || !summary.closed || !!book.first;
    $('start').hidden = !access.approved || !summary.closed || done;
    $('start').textContent = book.first ? '기존 예약으로 이어가기' : '공식 추첨 예약';
    if (waiting) {
      $('digits').textContent = access.code.slice(0, 4) + ' ' + access.code.slice(4);
      const tick = () => {
        const s = Math.max(0, Math.ceil((access.expiresAt - performance.now()) / 1000));
        $('remain').textContent = s
          ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' 남음'
          : '만료 확인 중';
      };
      tick();
      countdown = setInterval(tick, 500);
      timer = setTimeout(
        () => pair('status'),
        Math.min(3500, Math.max(500, access.expiresAt - performance.now() + 80)),
      );
    } else $('digits').textContent = '';
  }
  async function pair(kind) {
    if (!host || !dialog.open || !access) return;
    const signal = begin();
    pairError();
    const previous = access.action;
    if (kind === 'request') {
      auth.dataset.delivery = 'sending';
      $('pair-title').textContent = '승인 요청 중...';
    }
    for (const id of ['connect', 'refresh', 'withdraw']) $(id).disabled = true;
    try {
      const [next] = await Promise.all([
        presenter(signal, kind, kind === 'cancel' ? access.nonce : undefined),
        kind === 'request' ? new Promise((resolve) => setTimeout(resolve, 650)) : null,
      ]);
      signal.throwIfAborted();
      access = next;
      if (next.approved && previous === 'waiting') return refresh();
      authorization(kind === 'cancel' ? 'cancel' : previous);
    } catch (error) {
      if (signal.aborted) return;
      authorization();
      pairError(error.message);
      if (previous === 'waiting') {
        clearTimeout(timer);
        timer = setTimeout(() => pair('status'), 5500);
      }
    } finally {
      if (!signal.aborted) for (const id of ['connect', 'refresh', 'withdraw']) $(id).disabled = false;
    }
  }
  async function refresh() {
    const signal = begin();
    $('retry').hidden = true;
    try {
      const next = await readOfficial(signal);
      signal.throwIfAborted();
      state = next;
      const { book } = state;
      describe(state);
      if (expected && book.first?.code !== expected)
        throw Error(
          '이 링크의 코드는 공식 예약과 일치하지 않습니다. 다른 기록 검증에서 연습 결과를 확인할 수 있습니다.',
        );
      if (book.first) {
        if (!record) explain('첫 예약의 시각 증명과 두 곳의 공개 난수를 확인하고 있습니다.');
        const result = await reconstruct(book, signal, record);
        signal.throwIfAborted();
        drawResults(result, book, proof);
        record = result;
      } else explain('집계 서명과 팀별 공 배정이 일치합니다.');
      if (host) {
        access = await presenter(signal);
        signal.throwIfAborted();
        for (const id of ['connect', 'refresh', 'withdraw']) $(id).disabled = false;
        pairError();
        authorization();
      }
      if (book.reveals.length < 3 && !host) timer = setTimeout(refresh, book.first ? 9000 : 20000);
    } catch (e) {
      if (signal.aborted) return;
      fail(e);
      if (!host && !expected) timer = setTimeout(refresh, 15000);
    }
  }
  function open(operator = false, code = '', end = '') {
    host = operator;
    expected = code;
    proof = end;
    state = access = record = null;
    $('host').hidden = $('try').hidden = !host;
    $('title').textContent = host ? '방송용 공식 추첨' : '공식 추첨 기록';
    for (const id of ['body', 'auth', 'start', 'downloads', 'config', 'warn', 'connect']) $(id).hidden = true;
    $('operator').textContent = '';
    $('rounds').replaceChildren();
    $('log').open = $('crosscheck').open = false;
    pairError();
    $('other').textContent = code ? '이 코드를 다른 기록으로 검증' : '다른 기록 검증';
    explain('출석 집계와 전체 예약 이력을 확인하고 있습니다.');
    dialog.showModal();
    dialog.scrollTop = 0;
    refresh();
  }
  dialog.addEventListener('close', stop);
  $('refresh').onclick = () => (access?.approved ? location.reload() : pair('status'));
  $('connect').onclick = () => pair('request');
  $('withdraw').onclick = () => pair('cancel');
  $('try').onclick = () => {
    dialog.close();
    practice();
  };
  $('other').onclick = () => {
    dialog.close();
    files(expected, proof);
  };
  $('calc').onclick = () => showChain(record);
  $('archive').onclick = () => saveArchive($('archive'), record, state);
  $('delay').onchange = () => {
    $('fixed').hidden = $('delay').value !== 'fixed';
  };
  $('cancel').onclick = () => $('final').close();
  async function enter(signal, source, verified) {
    const done = verified.book.reveals.length;
    if (done === 3) throw Error('세 팀의 발표가 끝난 예약입니다.');
    const current = await LiveDraw.restore(through(source, done));
    if (source.winners[done]) await current.acceptPulse(source.winners[done].pulse, true);
    signal.throwIfAborted();
    dialog.close();
    start(current, { ticket: verified.book.first, id: verified.summary.id });
  }
  $('start').onclick = async () => {
    if (!host || !access?.approved || !state?.summary.closed) return;
    const signal = begin();
    $('start').disabled = true;
    try {
      if (state.book.first) {
        const next = await readOfficial(signal);
        const source = await reconstruct(next.book, signal, record);
        await enter(signal, source, next);
        return;
      }
      const fixed = $('delay').value === 'fixed';
      const first = fixed ? kstRound($('time').value) : undefined;
      if (fixed) checkLead(first, Date.now(), true);
      const delay = fixed ? 180 : Number($('delay').value),
        interval = Number($('interval').value);
      options = { delay, interval, first };
      $('conditions').textContent =
        '공 ' +
        state.summary.unique +
        '개, 첫 drand 공개 ' +
        (fixed ? koreanTime(first) : '약 ' + delay / 60 + '분 뒤') +
        ', ' +
        interval +
        '초 간격입니다.';
      $('final').showModal();
    } catch (e) {
      if (signal.aborted) return;
      if (state?.book.first) fail(e);
      else explain(e.message, true);
    } finally {
      $('start').disabled = false;
    }
  };
  $('submit').onclick = async () => {
    if (!host || !access?.approved || !state?.summary.closed || state.book.first || !$('final').open) return;
    const { delay, interval, first } = options;
    const signal = begin();
    $('final').close();
    $('body').hidden = true;
    explain('시각 증명을 발급받고 첫 예약을 등록하고 있습니다.');
    dialog.scrollTop = 0;
    try {
      explain('GitHub의 공개 소스와 현재 배포 파일을 다시 대조하고 있습니다.');
      await requireCheckedVersion();
      signal.throwIfAborted();
      explain('시각 증명을 발급받고 첫 예약을 등록하고 있습니다.');
      const input = { ...officialSetup(), firstRound: first };
      const draw = await LiveDraw.reserveTimed(input, delay, interval, signal);
      const ticket = publicTicket(draw.record);
      const row = await officialRequest(ticket, state.summary.id, null, signal);
      const next = await readOfficial(signal);
      if (row.status !== 'reserved' || next.book.first?.code !== ticket.code || next.book.first.stamp !== ticket.stamp)
        throw Error(
          '새 예약을 등록하지 않았습니다. ' + decision[row.status] + '. 기존 기록을 다시 불러올 수 있습니다.',
        );
      await enter(signal, draw.record, next);
    } catch (e) {
      if (!signal.aborted) fail(e);
    }
  };

  // Publish in screen order. If a reply was lost, reload before sending any missing prefix.
  let serial = Promise.resolve();
  function publish(binding, shown) {
    serial = serial
      .then(async () => {
        const { ticket, id } = binding;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const { book } = await readOfficial();
            if (book.first?.code !== ticket.code) throw Error('공식 예약이 변경되었습니다.');
            for (const w of shown.winners) {
              if (book.reveals[w.rank - 1] === w.proof) continue;
              if (book.reveals[w.rank - 1]) throw Error('등록된 발표 결과와 다릅니다.');
              const entry = await officialRequest(ticket, id, w);
              if (!['revealed', 'replayed'].includes(entry.status)) throw Error(decision[entry.status]);
            }
            const seen = await readOfficial();
            if (seen.book.reveals[shown.winners.length - 1] !== shown.proof)
              throw Error('발표 응답과 공개 기록이 다릅니다.');
            return;
          } catch (e) {
            if (attempt === 2) throw e;
            await new Promise((resolve) => setTimeout(resolve, 1200 * (1 + attempt)));
          }
        }
      })
      .catch((e) => notice('발표 등록 미완료. ' + e.message + ' 결과 검증에서 다시 연결합니다.'));
    return serial;
  }
  return { open, publish };
}
