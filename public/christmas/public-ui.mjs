import { TEAM_NAMES } from './teams.mjs';
import { completeSources, fetchSources, scheduleOf } from './sources.mjs';
import { nistSource } from './nist.mjs';
import { isTimed, MIXED, firstRelease, usesDrand, roundTime, roundSource, watchCode, roundFor } from './beacon.mjs';
import { publicTicket, verifyStamp } from './timestamp.mjs';
import { qrModules } from './vendor/public-tools.mjs';

const $ = (id) => document.getElementById(id);
const pad = (value) => String(value).padStart(2, '0');
export const remaining = (round) => Math.max(0, Math.ceil((roundTime(round) - Date.now()) / 1000));
export function clock(seconds) {
  if (seconds >= 86400) return Math.floor(seconds / 86400) + '일 ' + Math.floor((seconds % 86400) / 3600) + '시간';
  const hours = seconds >= 3600 ? pad(Math.floor(seconds / 3600)) + ':' : '';
  return hours + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60);
}

export function koreanTime(round) {
  return localTime(roundTime(round));
}
export function localTime(time) {
  const timestamp = new Date(time + 9 * 3600000).toISOString();
  return timestamp.slice(0, 10) + ' ' + timestamp.slice(11, 19) + ' KST';
}

function drawQR(canvas, modules) {
  const unit = 10;
  canvas.width = canvas.height = modules.length * unit;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#09281f';
  modules.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) ctx.fillRect(x * unit, y * unit, unit, unit);
    }),
  );
}

function share(record) {
  const code = watchCode(record);
  const hosted = location.protocol === 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  // An offline file path could expose a username and is useless on a viewer's phone.
  const payload = hosted ? location.origin + location.pathname + '#watch=' + code : code;
  const modules = qrModules(payload);
  drawQR($('watch-qr'), modules);
  drawQR($('big-qr'), modules);
  $('qr-help').textContent = hosted
    ? '스캔해서 이 방송의 예약 회차와 지문을 보관하세요.'
    : '스캔한 코드를 복사해서 추첨기의 결과 검증에 붙여 넣으세요.';
  $('qr-code').textContent = code;
  const when = koreanTime(record.beacon.round);
  const cadence = isTimed(record) ? ', ' + record.beacon.interval + '초 간격' : '';
  const quotas = TEAM_NAMES.map((name, i) => name + ' ' + record.quotas[i] + '명');
  const label =
    record.algorithm === MIXED ? 'NIST ' + localTime(firstRelease(scheduleOf(record))) + '\n첫 drand ' : '첫 공개 ';
  $('qr-details').textContent =
    '쿠로네 언니의 크리스마스 뽑기, ' + quotas.join(' / ') + '\n' + label + when + cadence + '\n';
  $('copy-notice').textContent = '방송 공지 복사';
}

export function downloadPublic(name, data) {
  const text = typeof data === 'string';
  const value = text ? '\uFEFF' + data : JSON.stringify(data, null, 2) + '\n';
  const type = text ? 'text/plain;charset=utf-8' : 'application/json';
  const url = URL.createObjectURL(new Blob([value], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'kurone-' + name + (text ? '.txt' : '.json');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function publicPanel(updateBoard) {
  let record, session, timer, request, rank, round, timed, mixed;

  function currentPulse() {
    if (timed) return record.winners[rank - 1]?.pulse ?? session?.pulse;
    return record.beacon?.signature ? record.beacon : null;
  }

  function render(message, button = '', failed = false) {
    const pulse = currentPulse();
    $('pulse-status').textContent = message;
    $('qr-count').textContent = message;
    $('pulse-status').classList.toggle('error', failed);
    $('pulse-signed').hidden = !pulse;
    $('pulse-manual').hidden = !!pulse;
    $('retry-pulse').hidden = !failed;
    $('nist-signed').hidden = !pulse?.nist;
    $('nist-local').textContent = pulse?.nist?.[1].localRandomValue ?? '';
    $('pulse-value').textContent = pulse?.randomness ?? '';
    $('pulse-sig').textContent = pulse?.signature ?? '';
    $('receipt-hint').textContent = mixed
      ? 'NIST 공개 전에 시청자에게 코드와 예약 증명을 공유하세요. 확정 파일에는 전체 명단이 있습니다.'
      : timed
        ? '첫 공개 전에 코드와 예약 증명을 공유하세요. 확정 파일에는 전체 명단이 있습니다.'
        : pulse
          ? '난수 공개 전에 공유한 최초 코드와 대조하세요. 명단이 있으면 발표 전에 결과를 계산할 수 있어요.'
          : '난수가 나오기 전에 코드를 채팅에 공유하세요. 명단은 공개되지 않습니다.';
    updateBoard({ button, failed, round, rank, seconds: remaining(round), ready: !!pulse });
  }

  function success() {
    clearTimeout(timer);
    request?.abort();
    request = null;
    $('raw-pulse').value = '';
    $('manual-status').textContent = '';
    render(mixed ? 'NIST와 drand 서명 확인 완료' : 'Quicknet 서명 확인 완료');
  }

  async function retrieve() {
    if (request || !session || currentPulse()) return;
    const active = new AbortController();
    request = active;
    const target = session;
    try {
      render('예약한 공개 난수를 확인하고 있어요.', '서명 확인 중');
      const plan = scheduleOf(record);
      const pulse = await fetchSources(round, plan, active.signal, record.winners[0]?.pulse.nist);
      if (active.signal.aborted) return;
      const checked = await completeSources(pulse, plan, rank, target.remaining, active.signal);
      if (active.signal.aborted) return;
      await target.acceptPulse(checked);
      if (request === active && !active.signal.aborted) success();
    } catch (e) {
      if (request === active && !active.signal.aborted) render(e.message, '수신 확인', true);
    } finally {
      if (request === active) request = null;
    }
  }

  function countdown() {
    const seconds = remaining(round);
    if (seconds === 0) {
      render('공개 난수 수신 중', '서명 확인 중');
      timer = setTimeout(retrieve, 420);
      return;
    }
    render('공개까지 ' + clock(seconds), '난수 대기 ' + clock(seconds));
    timer = setTimeout(countdown, Math.max(50, ((roundTime(round) - Date.now()) % 1000) + 15));
  }

  $('show-qr').onclick = () => {
    $('copy-notice').textContent = '방송 공지 복사';
    $('qr-view').showModal();
  };
  $('retry-pulse').onclick = retrieve;
  $('ticket-save').onclick = () => downloadPublic('receipt-' + record.commitment.slice(0, 12), publicTicket(record));
  $('accept-pulse').onclick = async () => {
    const selected = session;
    const expected = round;
    try {
      const raw = JSON.parse($('raw-pulse').value);
      await selected.acceptPulse(mixed && Array.isArray(raw) ? raw.find((p) => p.round === expected) : raw);
      if (session === selected && expected === round) success();
    } catch (e) {
      if (session !== selected || expected !== round) return;
      $('manual-status').textContent = e instanceof SyntaxError ? '원본 JSON을 그대로 넣어 주세요.' : e.message;
      $('manual-status').classList.add('error');
    }
  };

  return (source, ongoing) => {
    clearTimeout(timer);
    request?.abort();
    request = null;
    const changed = record !== source;
    record = source;
    session = ongoing;
    const active = usesDrand(record);
    timed = isTimed(record);
    mixed = record.algorithm === MIXED;
    $('public-slip').hidden = !active;
    $('receipt').classList.toggle('public', active);
    $('receipt').classList.toggle('timed', timed);
    $('stamp-title').textContent = active ? '사전 검증 코드' : '확정 지문';
    $('receipt-hint').textContent = '추첨 전에 이 지문을 공유하고, 마지막에 공개한 검증값과 함께 보관하세요.';
    if (!active) return;
    const count = record.quotas.reduce((a, b) => a + b);
    rank = timed ? Math.min(count, record.winners.length + 1) : 1;
    round = roundFor(record, rank);
    if (changed) {
      share(record);
      $('beacon-title').textContent = mixed ? 'NIST + drand Quicknet' : 'drand Quicknet';
      $('nist-time').hidden = $('nist-links').hidden = !mixed;
      $('manual-label').textContent = mixed ? '다른 기기에서 저장한 K6 서명 묶음 JSON' : '다른 기기에서 받은 원본 JSON';
      if (mixed) {
        const at = firstRelease(scheduleOf(record));
        $('nist-time').textContent = 'NIST ' + localTime(at);
        $('nist-prior').href = nistSource(at - 60000);
        $('nist-target').href = nistSource(at);
      }
      $('ticket-box').hidden = !timed || !record.stamp;
      $('pulse-schedule').hidden = !timed;
      if (timed) {
        const { interval } = record.beacon;
        const last = koreanTime(roundFor(record, count));
        const day = koreanTime(record.beacon.round).slice(0, 10) === last.slice(0, 10);
        $('pulse-schedule').textContent = interval + '초 간격, 마지막 ' + (day ? last.slice(11, 19) : last);
        $('ticket-time').textContent = '';
        if (record.stamp) {
          verifyStamp(watchCode(record), record.stamp)
            .then((time) => {
              if (source === record) $('ticket-time').textContent = localTime(time);
            })
            .catch(() => {
              if (source === record) $('ticket-time').textContent = '시각 증명 확인 실패';
            });
        }
      }
    }
    $('pulse-round').textContent = (timed ? rank + ' / ' + count + '회, ' : '예약 회차 ') + '#' + round;
    $('pulse-time').textContent = (mixed ? 'drand ' : '') + koreanTime(round);
    $('pulse-link').href = roundSource(round);
    $('pulse-details').open = false;
    $('raw-pulse').value = '';
    $('manual-status').textContent = '';
    if (currentPulse()) success();
    else if (remaining(round)) countdown();
    else retrieve();
  };
}
