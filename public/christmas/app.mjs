import { appearances } from './drop.mjs';
import { attendanceReport } from './attendance.mjs';
import { TEAM_NAMES, groupWinners } from './draw.mjs';
import { connected, practiceSource } from './registry-client.mjs';
import { officialPanel } from './official.mjs';
import { PRACTICE } from './uniform.mjs';
import { LiveDraw, isSeparate, through, linked, personal } from './live.mjs';
import { PUBLIC, TIMED, MIXED, isTimed, usesDrand, watchCode, verificationLink } from './beacon.mjs';
import { publicPanel, clock } from './public-ui.mjs';
import { rosterEditor } from './editor.mjs';
import { verifier, copyText } from './audit-ui.mjs';
import { OrnamentMachine } from './machine.mjs';
import { attachCamera } from './picker.mjs';
import { Chimes } from './sound.mjs';
import { rehearsal } from './scene.mjs';
import { stationCat } from './village.mjs';

const $ = (id) => document.getElementById(id);
const format = (n) => n.toLocaleString('ko-KR');
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
const icon = (button, id) =>
  $(button)
    .querySelector('use')
    .setAttribute('href', '#' + id);
const label = (button, text) => ($(button).querySelector('span').textContent = text);

const teams = [...document.querySelectorAll('.team')];
const show = $('show');
const sound = new Chimes();
let setup,
  session,
  verifiedReplay,
  announced = 0,
  seats = 0,
  rosterRows,
  rosterPage,
  noticeTimer,
  toolsTimer;
let savedProof, initialProof, replayLabel, official, binding;
const startLabel = connected ? '실전 추첨' : '명단 연습';
const busy = () => ['playing', 'paused', 'calculating'].includes(show.dataset.phase);
const real = () => setup.mode === 'live' && !verifiedReplay;
const demo = () => setup.mode === 'demo' && !verifiedReplay;
const demoReplay = () => setup.mode === 'demo' && verifiedReplay;
const machine = new OrnamentMachine(sound, { phase: setPhase, reveal: addWinner });
const camera = attachCamera(machine, () => {
  const team = busy() ? machine.winner.team : verifiedReplay ? setup.winners[announced]?.team : session.lane + 1;
  const entries = setup.entries.filter(([n, , t]) => (!t || t === team) && !machine.retired.has(n));
  return { team, entries };
});
let signalState,
  armed = false;
const timed = () => real() && isTimed(setup) && announced < seats;
const publicReady = () => real() && usesDrand(setup) && !announced;
const awaitingPulse = () => !busy() && (publicReady() || timed()) && !session.pulse;
const connectPublic = publicPanel((state) => {
  signalState = state;
  if (state.failed) armed = false;
  if (busy() || !(publicReady() || timed())) return;
  setPhase(announced ? 'waiting' : 'ready');
  if (armed && state.seconds >= 1 && state.seconds <= 3) sound.bell([0, 784, 659, 523][state.seconds], 0, 0.33);
  launchArmed();
});

// An early press applies to one reveal only, and is cleared before any asynchronous draw work.
function launchArmed() {
  if (!armed || !timed() || !session.pulse || busy() || document.hidden || document.querySelector('dialog[open]'))
    return;
  armed = false;
  play();
}

function notice(text) {
  $('notice').textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($('notice').textContent = ''), 3700);
}

function open(id) {
  const dialog = $(id);
  dialog.showModal();
  dialog.scrollTop = 0;
}
function download(record, kind) {
  const namesOnly = kind === 'winners';
  const body = namesOnly ? '\uFEFF' + $('announcement').value : JSON.stringify(record, null, 2) + '\n';
  const url = URL.createObjectURL(
    new Blob([body], { type: namesOnly ? 'text/plain;charset=utf-8' : 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'kurone-' + kind + '-' + record.commitment.slice(0, 12) + (namesOnly ? '.txt' : '.json');
  a.click();
  if (!namesOnly && record.mode === 'live' && record.proof === setup.proof) savedProof = record.proof;
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function totals(entries) {
  return entries.reduce((n, row) => n + row[1], 0);
}

function prefix(count = announced) {
  return through(setup, count);
}

function winnerLabel(w, animate) {
  const item = el('li', w.name, 'won');
  item.title =
    w.rank + '번째, 댓글 ' + format(w.tickets) + '개, ' + format(w.remaining) + '개 중 ' + format(w.ball) + '번 공';
  item.dataset.rank = w.rank;
  item.dataset.ticket = format(w.remaining) + '개 중 ' + format(w.ball) + '번';
  if (animate) item.classList.add('popped');
  return item;
}

function showSeats(previous) {
  const groups = teams.map(() => document.createDocumentFragment());
  for (const w of previous) groups[w.team - 1].append(winnerLabel(w, false));
  for (const [i, t] of teams.entries()) {
    const list = t.querySelector('ol');
    const filled = groups[i].childElementCount;
    list.replaceChildren(groups[i]);
    t.classList.remove('complete');
    updateTeam(t, i, filled);
  }
  for (const t of teams) {
    const list = t.querySelector('ol');
    list.scrollTop = list.scrollHeight;
  }
  announced = previous.length;
  $('announcer').textContent = '';
}

function updateTeam(t, i, filled) {
  t.dataset.filled = String(filled);
  const single = setup.quotas[i] === 1;
  t.classList.toggle('single', single);
  t.querySelector('.tally').textContent = single
    ? filled
      ? '당첨'
      : '1명'
    : format(filled) + ' / ' + format(setup.quotas[i]);
  placeholders(t, i);
}

function placeholders(t, i) {
  const list = t.querySelector('ol'),
    count = Number(t.dataset.filled),
    left = setup.quotas[i] - count;
  if (left <= 0) {
    t.classList.add('complete');
    return;
  }
  if (setup.quotas[i] === 1) {
    // Show the size of each draw until a name replaces it, including during a partial replay.
    const pool = isSeparate(setup) ? setup.entries.filter((row) => row[2] === i + 1) : null;
    const description = pool ? format(pool.length) + '명　' + format(totals(pool)) + '개' : '1명 추첨';
    const stub = el('li', description, 'waiting');
    list.append(stub);
    return;
  }
  const n = Math.min(left, Math.max(0, 3 - count));
  for (let j = 0; j < n; j++) {
    const remaining = left - j;
    const node = el('li', j === n - 1 && remaining > 1 ? '+' + format(remaining) : '?', 'waiting');
    node.setAttribute('aria-hidden', 'true');
    list.append(node);
  }
}

function addWinner(w) {
  const t = teams[w.team - 1],
    list = t.querySelector('ol');
  while (list.lastElementChild?.classList.contains('waiting')) list.lastElementChild.remove();
  list.append(winnerLabel(w, machine.speed));
  updateTeam(t, w.team - 1, Number(t.dataset.filled) + 1);
  list.scrollTop = list.scrollHeight;
  announced = w.rank;
  $('announcer').textContent = TEAM_NAMES[w.team - 1] + ' ' + w.name + ' 당첨';
  if (replayLabel) {
    $('sample-tag').textContent = replayLabel;
    replayLabel = null;
  } else if (real() && isTimed(setup)) {
    if (binding) official.publish(binding, structuredClone(prefix()));
    connectPublic(setup, session);
  }
}

function showProof() {
  const locked = busy() && setup.winners[announced];
  const w = setup.winners[announced - 1];
  $('proof-strip').hidden = !linked(setup) || (!announced && !locked && demo());
  $('proof-strip').disabled = busy() || armed;
  $('proof-strip').classList.toggle('available', !!announced && !busy());
  $('proof-action').hidden = !announced || busy();
  $('proof-strip').setAttribute('aria-label', announced ? '발표된 결과 검증' : '추첨 전 지문 보기');
  $('proof-number').textContent = locked?.lock ?? w?.proof ?? setup.commitment;
  const title = locked ? locked.rank + '회 난수 지문' : w ? w.rank + '회 검증값 보기' : '추첨 전 확정 지문';
  const round = locked?.pulse?.round ?? w?.pulse?.round ?? setup.beacon?.round;
  $('proof-label').textContent = usesDrand(setup)
    ? '#' + round + ', ' + (w || locked ? title : '검증 코드 보기')
    : title;
}

function showClock(who) {
  const { seconds, ready, rank, round, failed } = signalState;
  const value = failed ? '수신 확인' : ready ? '서명 확인' : seconds ? clock(seconds) : '수신 중';
  $('clock-label').textContent = rank + ' / ' + seats + '회';
  $('clock-value').textContent = value;
  $('clock-open').disabled = armed;
  $('clock-team').textContent = who;
  $('clock-count').textContent = seconds ? clock(seconds) : '서명 확인 중';
  $('clock-next').textContent = '공개 난수 #' + round;
  $('on-air').textContent = who + '　' + rank + ' / ' + seats + '회　' + value;
  if (armed) {
    label('play', '대기 취소');
    $('play').title = '이번 발표 대기만 취소합니다. 공개 회차는 바뀌지 않아요.';
  } else if (failed) {
    label('play', '수신 확인');
    $('play').title = '같은 공개 회차로 복구';
  } else if (!ready) {
    label('play', '한 명 뽑기');
    $('play').title = '지금 누르면 서명이 확인되는 즉시 한 명을 발표해요.';
  }
}

function setPhase(phase) {
  show.dataset.phase = phase;
  const waiting = phase === 'waiting';
  const done = phase === 'done',
    running = busy();
  const pending = phase === 'calculating';
  const lane = verifiedReplay ? setup.winners[announced]?.team - 1 : session.lane;
  const active = running && !pending ? machine.winner.team - 1 : lane;
  const who = TEAM_NAMES[active] ?? '';
  const tally = format(announced) + ' / ' + format(seats);
  for (const [i, t] of teams.entries()) t.classList.toggle('next', !done && i === active);
  $('ledger-title').textContent = done ? '당첨 명단' : '추첨 순서';
  $('read-method').hidden = waiting || !!announced || real() || verifiedReplay || running;
  camera.refresh(phase, pending);
  $('progress').textContent = tally;
  const hasClock = timed() && !running && !!signalState;
  $('progress').hidden = done || (demo() && !running) || hasClock;
  $('clock-open').hidden = !hasClock;
  $('snow-clock').hidden = !armed;
  show.toggleAttribute('data-armed', armed);
  $('on-air').textContent = {
    ready: demo() ? '데모 추첨' : who + ' 대기 중',
    calculating: '추첨 준비 중',
    playing: who + ' 추첨 중　' + tally,
    paused: '잠시 멈춤　' + tally,
    waiting: '다음은 ' + who + '　' + tally,
    done: verifiedReplay ? '재생 완료　' + tally : '추첨 종료　' + format(seats) + '명 당첨',
  }[phase];
  $('demo').hidden = running || (!demo() && !(done && demoReplay()));
  label('demo', done ? '새 데모' : waiting ? '다음 팀 뽑기' : '데모 뽑기');
  $('set-up').hidden = running || waiting || publicReady() || (!done && setup.mode === 'demo');
  $('set-up').textContent = done
    ? demo()
      ? '다시 보기'
      : demoReplay() || binding
        ? startLabel
        : '새 연습'
    : '명단 설정';
  $('stop-draw').hidden = !((waiting || (phase === 'ready' && publicReady())) && real());
  $('next-team').hidden = !(running || (waiting && verifiedReplay));
  $('next-team').textContent = who;
  $('play').disabled = pending;
  const action = demo() ? startLabel : done ? '다시 보기' : verifiedReplay ? '기록 재생' : '한 명 뽑기';
  label(
    'play',
    {
      playing: '잠시 멈춤',
      paused: '계속하기',
      calculating: '준비 중',
      waiting: demo() ? startLabel : verifiedReplay ? '다음 기록 재생' : who + ' 한 명 뽑기',
    }[phase] ?? action,
  );
  $('play').title =
    demo() && !running ? (connected ? '방송용 공식 추첨 열기' : '연습 명단 설정 열기') : '스페이스바로 진행';
  if (hasClock) showClock(who);
  else if (phase === 'ready' && awaitingPulse()) {
    label('play', signalState?.button || '난수 확인');
    $('play').title = '예약 정보와 검증 코드 보기';
    $('on-air').textContent = 'drand #' + setup.beacon.round + ', ' + signalState?.button;
  }
  $('save').hidden = personal(setup) || !(done || (waiting && linked(setup)));
  label('save', done ? '검증 파일' : verifiedReplay ? '원본 저장' : '중간 저장');
  $('winners-only').hidden = !(waiting || done);
  $('winners-only').disabled = $('stop-draw').disabled = armed;
  $('board-info').hidden = waiting || done;
  $('board-info').disabled = running || armed;
  $('verify-open').disabled = running || armed || publicReady();
  $('fast').querySelector('[value="0"]').disabled = running;
  showProof();
}

function adopt(source, continuation = null, replay = false, active = null) {
  binding = active;
  if (source !== setup) savedProof = source.proof;
  setup = source;
  initialProof = usesDrand(setup) ? watchCode(setup) : setup.commitment;
  seats = replay ? setup.winners.length : setup.quotas.reduce((a, b) => a + b);
  session = continuation;
  verifiedReplay = replay;
  armed = false;
  announced = 0;
  const previous = verifiedReplay ? [] : setup.winners;
  $('sample-tag').textContent = personal(setup)
    ? '직접 계산'
    : verifiedReplay
      ? setup.mode === 'demo'
        ? '데모 재생'
        : '기록 재생'
      : demo()
        ? '데모'
        : setup.algorithm === MIXED
          ? binding
            ? '공식 K6'
            : 'K6 연습'
          : setup.algorithm === TIMED
            ? 'K5 연습'
            : setup.algorithm === PUBLIC
              ? '공개 연습'
              : '기기 연습';
  $('sample-tag').classList.toggle('live', real());
  $('people').textContent = format(setup.entries.length) + '명';
  $('total').textContent = '공 ' + format(totals(setup.entries)) + '개';
  showSeats(previous);
  machine.preview(setup, previous, seats);
  signalState = null;
  connectPublic(setup, session);
  setPhase(previous.length ? 'waiting' : 'ready');
}

async function newDemo() {
  const demoSession = connected
    ? await LiveDraw.practice(rehearsal, practiceSource())
    : await LiveDraw.device(rehearsal, 'demo');
  adopt(demoSession.record, demoSession);
}

async function play() {
  if (!setup || show.dataset.phase === 'calculating') return;
  if (awaitingPulse()) {
    if (!timed() || signalState.failed) showReceipt();
    else {
      sound.unlock();
      armed = !armed;
      if (armed) sound.bell(659.25, 0, 0.4);
      setPhase(announced ? 'waiting' : 'ready');
    }
    return;
  }
  sound.unlock();
  if (busy()) {
    machine.pause();
    return;
  }
  if (announced === seats) {
    if (demo()) {
      setPhase('calculating');
      await newDemo();
    } else adopt(setup, null, true);
  }
  await announce();
}

async function announce(existing) {
  setPhase('calculating');
  let w;
  try {
    w = existing ?? (verifiedReplay ? setup.winners[announced] : await session.next());
    if (setup.algorithm === PRACTICE && demo()) initialProof = setup.commitment;
    await machine.start(w);
  } catch (e) {
    // A renderer failure must not consume a second random value on a retry.
    if (w && announced < w.rank) {
      addWinner(w);
      machine.clear();
      machine.spotlight(w);
      machine.state = w.rank === seats ? 'done' : 'waiting';
    }
    setPhase(machine.state);
    notice(e.message);
    console.error(e);
  }
}

function showReceipt() {
  const online = usesDrand(setup);
  $('receipt-title').textContent = demo()
    ? '데모 추첨 정보'
    : verifiedReplay
      ? '기록 정보'
      : online
        ? setup.algorithm === MIXED
          ? '두 곳의 공개 난수 (K6)'
          : setup.algorithm === TIMED
            ? '한 명씩 공개 (K5)'
            : '공개 난수 추첨'
        : '기기 난수 추첨';
  $('receipt-info').textContent =
    format(setup.entries.length) +
    '명, 공 ' +
    format(totals(setup.entries)) +
    '개\n' +
    TEAM_NAMES.map((n, i) => n + ' ' + format(setup.quotas[i]) + '명').join(', ');
  $('receipt-challenge').textContent = setup.challenge ? '공개 문구　' + setup.challenge : '';
  $('commitment').textContent = online ? watchCode(setup) : setup.commitment;
  $('copy-commitment').textContent = online ? '검증 코드 복사' : '지문 복사';
  $('save-setup').hidden = !linked(setup) || personal(setup);
  open('receipt');
}

function showRoster(data, canViewCommitment) {
  const total = data.entries.reduce((n, p) => n + p[1], 0);
  $('roster-summary').textContent = format(data.entries.length) + '명, 공 ' + format(total) + '개, 중복 당첨 없음';
  const byCount = [...data.entries].sort((a, b) => b[1] - a[1]);
  const separate = isSeparate(data);
  $('team-header').hidden = !separate;
  rosterRows = {
    byCount,
    colors: appearances(data.entries),
    total,
    separate,
    sums: TEAM_NAMES.map((_, i) => totals(data.entries.filter((e) => e[2] === i + 1))),
  };
  $('open-receipt').hidden = !canViewCommitment;
  $('search-name').value = '';
  showPage(0);
  open('roster');
}

function showPage(page) {
  const query = $('search-name').value.trim().normalize('NFC').toLowerCase();
  const { byCount, total, separate, sums } = rosterRows;
  const selected = byCount.filter(([name]) => name.toLowerCase().includes(query));
  const pages = Math.max(1, Math.ceil(selected.length / 50));
  rosterPage = Math.min(pages - 1, Math.max(0, page));
  const rows = document.createDocumentFragment();
  for (const [name, n, team] of selected.slice(rosterPage * 50, rosterPage * 50 + 50)) {
    const row = el('tr');
    const pct = (n / (separate ? sums[team - 1] : total)) * 100;
    const author = el('td', name);
    author.className = 'swatch';
    author.style.setProperty('--hue', rosterRows.colors.get(name).hue);
    row.append(author);
    if (separate) row.append(el('td', TEAM_NAMES[team - 1]));
    row.append(el('td', format(n)), el('td', pct < 0.01 ? '<0.01%' : pct.toFixed(2) + '%'));
    rows.append(row);
  }
  $('authors').replaceChildren(rows);
  $('authors').closest('.table-scroll').scrollTop = 0;
  $('prev').disabled = !rosterPage;
  $('next').disabled = rosterPage + 1 >= pages;
  $('page-num').textContent = selected.length ? rosterPage + 1 + ' / ' + pages : '검색 결과 없음';
}

function revealTools() {
  show.classList.add('controls');
  clearTimeout(toolsTimer);
  toolsTimer = setTimeout(() => show.classList.remove('controls'), 2400);
}

function broadcast(enabled) {
  show.classList.toggle('broadcast', enabled);
  $('broadcast').setAttribute('aria-pressed', String(enabled));
  icon('broadcast', enabled ? 'shrink' : 'fullscreen');
  label('broadcast', enabled ? '방송 화면 닫기' : '방송 화면');
  if (enabled) {
    document.documentElement.requestFullscreen?.().catch(() => {});
    $('broadcast').blur();
    revealTools();
    scrollTo(0, 0);
  } else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
function setSpeed() {
  $('fast').value = String(machine.speed);
  $('fast').title = '한 명을 발표하는 데 걸리는 시간. 일시정지 시간과 공개 난수 대기는 제외합니다.';
}
function toggleSound() {
  sound.toggle();
  icon('audio', sound.enabled ? 'sound' : 'mute');
  label('audio', sound.enabled ? '소리 켜짐' : '소리 꺼짐');
  $('audio').setAttribute('aria-pressed', String(sound.enabled));
}

async function init() {
  $('play').disabled = $('demo').disabled = $('set-up').disabled = true;
  stationCat($('host-cat').getContext('2d'), 0, 0);
  setSpeed();
  if (!globalThis.crypto?.subtle) throw Error('HTTPS, localhost 또는 내려받은 오프라인 실행본에서 열어 주세요.');
  await newDemo();
  $('demo').disabled = $('set-up').disabled = false;
  const edit = rosterEditor({
    review: (data) => showRoster(data, false),
    confirm: (s) => {
      adopt(s.record, s);
      // A newly announced code must survive a reload even before the first winner.
      if (usesDrand(s.record)) savedProof = null;
      showReceipt();
    },
  });
  function replay(record, fromLink = false) {
    if (busy() || armed) return;
    sound.unlock();
    if (!fromLink && announced < seats) {
      // Keep the live session and any next signed pulse. Only rewind the visible result.
      const last = record.winners.at(-1);
      if (!last || last.proof !== setup.winners[announced - 1]?.proof) return;
      replayLabel = $('sample-tag').textContent;
      $('sample-tag').textContent = '방금 발표 재생';
      showSeats(record.winners.slice(0, -1));
      machine.retired.delete(last.name);
      return announce(last);
    }
    adopt(record, null, true);
    return play();
  }
  const { chain, files } = verifier(
    async (record) => {
      if (linked(record) && record.algorithm !== PRACTICE && record.kind !== 'result') {
        const current = await LiveDraw.restore(record);
        adopt(current.record, current);
      } else adopt(record, null, true);
    },
    edit,
    () => {
      if (!announced || busy() || !linked(setup)) return null;
      const shown = Array.from(show.querySelectorAll('.team .won'), (item) => ({
        rank: Number(item.dataset.rank),
        team: teams.indexOf(item.closest('.team')) + 1,
        name: item.textContent,
      })).sort((a, b) => a.rank - b.rank);
      return { record: prefix(), anchor: initialProof, shown, readOnly: real() && announced < seats };
    },
    replay,
    (...args) => official.open(...args),
    () => (binding ? official.publish(binding, structuredClone(prefix())) : undefined),
  );
  for (const btn of document.querySelectorAll('.close')) {
    btn.onclick = () => btn.closest('dialog').close();
  }
  let prepared = null;
  const launchSheet = document.getElementById('prepared-roster')?.textContent;
  if (launchSheet) {
    try {
      const report = attendanceReport(JSON.parse(launchSheet));
      prepared = { ...report.roster, attendance: report.description };
    } catch {
      notice('출석 파일을 확인하지 못했어요. 명단 설정에서 명단을 직접 불러오세요.');
    }
  }
  const configure = () => edit(setup.mode === 'live' ? setup : prepared);
  official = officialPanel({
    start: (draw, registered) => {
      adopt(draw.record, draw, false, registered);
      showReceipt();
    },
    practice: configure,
    files,
    showChain: chain,
    notice,
  });
  const enter = () => (connected ? official.open(true) : configure());
  if (connected && location.hash === '#host') enter();
  if (prepared) $('play').title = '집계한 출석 명단 검토';
  $('play').onclick = () => (demo() && !busy() ? enter() : play());
  $('demo').onclick = async () => {
    if (demoReplay() && machine.state === 'done') {
      setPhase('calculating');
      await newDemo();
    }
    await play();
  };
  $('set-up').onclick = () => {
    if (demo() && machine.state === 'done') replay(setup);
    else if (demoReplay() || binding) enter();
    else configure();
  };
  $('audio').onclick = toggleSound;
  $('fast').onchange = () => {
    const next = Number($('fast').value);
    if (!busy() || next > 0) machine.speed = next;
    setSpeed();
  };
  $('board-info').onclick = () => showRoster(setup, true);
  $('prev').onclick = () => showPage(rosterPage - 1);
  $('next').onclick = () => showPage(rosterPage + 1);
  $('search-name').oninput = () => showPage(0);
  $('open-receipt').onclick = () => {
    $('roster').close();
    showReceipt();
  };
  $('receipt-close').onclick = () => $('receipt').close();
  $('clock-open').onclick = showReceipt;
  document.addEventListener('visibilitychange', launchArmed);
  document.addEventListener('close', launchArmed, true);
  $('save-setup').onclick = () => download(prefix(0), 'setup');
  $('copy-commitment').onclick = () => copyText('commitment', 'copy-commitment');
  $('copy-notice').onclick = () => copyText('qr-share', 'copy-notice');
  $('proof-strip').onclick = () => {
    if (publicReady()) showReceipt();
    else if (announced) $('verify-open').click();
    else chain(prefix());
  };
  $('save').onclick = () => {
    if (verifiedReplay) download(setup, setup.kind === 'progress' ? 'progress' : 'result');
    else download(prefix(), announced === seats ? 'result' : 'progress');
  };
  $('winners-only').onclick = () => {
    const record = prefix();
    $('announcement').value = groupWinners(record)
      .map(
        (team) =>
          '[' + team.name + ', ' + format(team.members.length) + '명]\n' + team.members.map((w) => w.name).join('\n'),
      )
      .join('\n\n');
    $('copy-winners').textContent = '당첨자만 복사';
    const done = usesDrand(record) && record.kind === 'result' && !personal(record);
    $('result-share').hidden = !done;
    $('result-link').value = done ? verificationLink(record, location.href) : '';
    $('copy-result').textContent = '링크 복사';
    open('summary');
  };
  $('stop-draw').onclick = () => open('stop-dialog');
  $('save-return').onclick = async () => {
    download(prefix(), announced ? 'progress' : 'setup');
    $('stop-dialog').close();
    await newDemo();
  };
  $('text-winners').onclick = () => download(prefix(), 'winners');
  $('copy-winners').onclick = () => copyText('announcement', 'copy-winners');
  $('copy-result').onclick = () => copyText('result-link', 'copy-result');
  $('summary-info').onclick = () => {
    $('summary').close();
    showRoster(setup, true);
  };
  $('broadcast').onclick = () => broadcast(!show.classList.contains('broadcast'));
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) broadcast(false);
  });
  document.addEventListener('pointermove', revealTools);
  document.addEventListener('pointerdown', revealTools);
  // Warn on accidental reloads without persisting private comment lists on a shared broadcast PC.
  window.addEventListener('beforeunload', (event) => {
    if (binding || setup.mode !== 'live' || (savedProof === setup.proof && (!busy() || verifiedReplay))) return;
    event.preventDefault();
    event.returnValue = true;
  });
  document.addEventListener('keydown', (event) => {
    if (document.querySelector('dialog[open]') || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === 'Escape' && show.classList.contains('broadcast')) broadcast(false);
    if (event.code === 'Tab') revealTools();
    if (event.target.closest('select,input,textarea,[contenteditable]')) return;
    if (event.code === 'KeyB' && !event.repeat) {
      event.preventDefault();
      camera.release();
    }
    if (event.code === 'KeyM' && !event.repeat) toggleSound();
    if (event.code === 'KeyF' && !event.repeat) broadcast(!show.classList.contains('broadcast'));
    if (event.code === 'Space') {
      if (!show.classList.contains('broadcast') && event.target.closest('button:not(#demo,#play)')) return;
      event.preventDefault();
      if (!event.repeat) play();
    }
  });
}

init().catch((error) => {
  $('marquee').textContent = error.message;
  $('notice').textContent = error.message;
});
