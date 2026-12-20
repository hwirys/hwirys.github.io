import { TEAM_NAMES } from './teams.mjs';
import { fetchSources, verifySources, portablePulse } from './sources.mjs';
import { parseCode, scheduledRound, roundSource, firstRelease, fetchPulse, roundTime } from './beacon.mjs';
import { canonicalCode } from './timestamp.mjs';
import { clock, remaining, koreanTime, localTime, downloadPublic } from './public-ui.mjs';

const $ = (id) => document.getElementById(id);

// The observer has no access to the presenter's session. Cache only signatures checked in this tab.
export function viewerPanel() {
  let current,
    request,
    timer,
    receipt,
    code,
    total,
    rounds = [];
  const at = (index) => (current.interval ? scheduledRound(current.round, current.interval, index + 1) : current.round);
  function stop() {
    request?.abort();
    request = null;
    clearTimeout(timer);
    $('watch-check').disabled = false;
  }

  function message(value, error = false) {
    $('watch-status').textContent = value;
    $('watch-status').classList.toggle('error', error);
  }
  function display() {
    const done = rounds.length === total;
    const next = at(Math.min(rounds.length, total - 1));
    $('watch-origin').href = roundSource(next);
    $('watch-check').disabled = done;
    $('watch-check').textContent = done
      ? '확인 완료'
      : request
        ? '확인 중지'
        : remaining(next)
          ? '지금부터 공개 확인'
          : current.mixed
            ? '두 출처에서 직접 확인'
            : 'drand에서 직접 확인';
    $('watch-randomness').hidden = !rounds.length;
    $('watch-offline').hidden = done;
    $('watch-export').hidden = !current.interval || !rounds.length;
    $('watch-randomness').textContent = rounds.at(-1)?.randomness ?? '';
    if (rounds.length)
      message(
        current.interval
          ? (current.mixed ? 'NIST 사전 약속 일치, drand ' : '') +
              '서명 ' +
              rounds.length +
              ' / ' +
              total +
              '개 일치, #' +
              rounds.at(-1).round
          : '공개 난수 서명 일치',
      );
  }

  function read(proof) {
    stop();
    const parsed = parseCode($('expected').value);
    const key = parsed ? canonicalCode(parsed) : '';
    if (code !== key) {
      rounds = [];
      receipt = null;
    }
    current = parsed;
    code = key;
    $('watch-panel').hidden = !current;
    if (!current) return;
    if (proof?.code === code) receipt = proof;
    const { round, interval, quotas } = current;
    total = quotas?.reduce((a, b) => a + b) ?? 1;
    $('watch-title').textContent = (current.mixed ? 'K6  NIST + ' : '') + 'drand Quicknet #' + round;
    $('watch-nist').hidden = $('watch-mixed').hidden = !current.mixed;
    $('watch-single').hidden = !!current.mixed;
    if (current.mixed) $('watch-nist').textContent = 'NIST  ' + localTime(firstRelease(current));
    $('watch-time').textContent = (current.mixed ? '첫 drand　' : interval ? '첫 공개　' : '') + koreanTime(round);
    $('watch-schedule').hidden = $('watch-stamp').hidden = !interval;
    if (interval) {
      const last = koreanTime(at(total - 1));
      const sameDay = koreanTime(round).slice(0, 10) === last.slice(0, 10);
      $('watch-schedule').textContent =
        quotas.join(', ') + '명　' + interval + '초 간격　마지막 ' + (sameDay ? last.slice(11, 19) : last);
      $('watch-stamp').textContent = receipt
        ? 'Sigstore 시각 증명 일치, ' + localTime(receipt.issued)
        : '시각 미대조, 예약 증명이나 추첨 파일을 열어 확인하세요.';
    }
    $('watch-note').textContent =
      Date.now() < firstRelease(current)
        ? '공개 전 첫 코드를 따로 보관하세요. 명단 없이 서명을 확인할 수 있어요.'
        : '첫 공개 예정 시각이 지났습니다. 방송에서 미리 보관한 코드와 대조하세요.';
    $('watch-offline').open = false;
    message('');
    display();
  }

  async function waitForRound(active, target) {
    // Let cancellation resolve any pending wait even when the tab is in the background.
    await new Promise((resolve) => {
      const done = () => {
        active.signal.removeEventListener('abort', done);
        clearTimeout(timer);
        resolve();
      };
      active.signal.addEventListener('abort', done, { once: true });
      const tick = () => {
        const seconds = remaining(target);
        if (!seconds) {
          timer = setTimeout(done, 450);
          return;
        }
        message((current.interval ? rounds.length + ' / ' + total + ' 확인, ' : '') + '공개까지 ' + clock(seconds));
        timer = setTimeout(tick, 500);
      };
      tick();
    });
  }

  async function importFile(file, active) {
    if (file.size > (current.interval ? 8000000 : 8192)) throw Error('공개 난수 원본 파일 크기를 확인하세요.');
    const item = JSON.parse(await file.text());
    active.signal.throwIfAborted();
    const batch = Array.isArray(item);
    if (batch && (!current.interval || item.length < 1 || item.length > total))
      throw Error('이 예약에 해당하는 서명 묶음이 아닙니다.');
    const next = batch ? [] : rounds.slice();
    for (const raw of batch ? item : [item]) {
      active.signal.throwIfAborted();
      message('서명 확인 중　' + (next.length + 1) + ' / ' + total);
      const verified = await verifySources(raw, at(next.length), current);
      if (next[0]?.nist && next[0].nist[1].outputValue !== verified.nist[1].outputValue)
        throw Error('회차별 NIST 자료가 다릅니다.');
      next.push(verified);
    }
    active.signal.throwIfAborted();
    if (next.length < rounds.length) throw Error('이미 확인한 서명이 더 많습니다.');
    rounds = next;
  }

  async function monitor(file) {
    if (!current) return;
    stop();
    const active = (request = new AbortController());
    display();
    message(current.mixed ? 'NIST와 drand 서명 확인 중' : 'Quicknet 서명 확인 중');
    try {
      if (file) {
        await importFile(file, active);
      } else {
        if (!rounds.length && remaining(current.round)) {
          const latest = await fetchPulse('latest', active.signal);
          active.signal.throwIfAborted();
          if (Math.max(Date.now(), roundTime(latest.round)) < firstRelease(current))
            $('watch-note').textContent = '이 기기에서 첫 공개 전에 코드를 확인했어요. 채팅 기록도 함께 보관하세요.';
        }
        // Fetch exactly one signed pulse per slot. Never skip ahead if a relay fails.
        while (rounds.length < total) {
          const target = at(rounds.length);
          if (remaining(target)) await waitForRound(active, target);
          active.signal.throwIfAborted();
          const pulse = await fetchSources(target, current, active.signal, rounds[0]?.nist);
          active.signal.throwIfAborted();
          rounds.push(pulse);
          display();
        }
      }
      if (active.signal.aborted) return;
      stop();
      display();
    } catch (e) {
      if (active.signal.aborted) return;
      stop();
      display();
      message(e instanceof SyntaxError ? '공개 난수 원본 JSON을 넣어 주세요.' : e.message, true);
    }
  }
  $('watch-check').onclick = () => {
    if (request) {
      stop();
      display();
      message('수신을 멈췄어요. 확인한 서명 ' + rounds.length + '개를 유지합니다.');
    } else monitor();
  };
  $('watch-file').onchange = (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) monitor(file);
  };
  $('watch-export').onclick = () => {
    if (current?.interval && rounds.length) downloadPublic('pulses-' + current.round, rounds.map(portablePulse));
  };
  $('watch-save').onclick = () => {
    if (!current) return;
    const lines = [
      '쿠로네 언니의 크리스마스 뽑기',
      '사전 검증 코드',
      code,
      '',
      'drand Quicknet #' + current.round,
      koreanTime(current.round),
      roundSource(current.round),
      '',
    ];
    if (current.mixed) lines.push('NIST ' + localTime(firstRelease(current)), '');
    if (current.interval)
      lines.push(
        TEAM_NAMES.join(', ') + ' 정원　' + current.quotas.join(' / '),
        total + '회, ' + current.interval + '초 간격, 마지막 ' + koreanTime(at(total - 1)),
        'Sigstore 발급 시각은 예약 증명 또는 결과 파일에서 확인하세요.',
        '',
      );
    lines.push(
      '결과 검증에서 코드와 최종값을 입력하고 내 명단 대조를 누르거나 추첨 파일을 여세요.',
      '이 메모는 보관용입니다. 코드를 공개한 시각은 방송이나 채팅 기록에서 확인하세요.',
    );
    downloadPublic('code-' + current.round + '-' + current.commitment.slice(0, 12), lines.join('\r\n'));
  };
  $('audit').addEventListener('close', stop);
  return {
    read,
    stop,
    mark(proof) {
      if (proof.code !== code) return;
      receipt = proof;
      $('watch-stamp').textContent = 'Sigstore 시각 증명 일치, ' + localTime(receipt.issued);
    },
    cached: (round) => {
      if (!current) return;
      const index = (round - current.round) / (current.interval ? current.interval / 3 : 1);
      if (rounds[index]?.round === round) return rounds[index];
    },
    stamp: () => receipt?.stamp,
  };
}
