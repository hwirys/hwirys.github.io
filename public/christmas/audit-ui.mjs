import { renderCalculation } from './calculation.mjs';
import { connected } from './registry-client.mjs';
import { compareOfficial } from './official-review.mjs';
import { quickCheck } from './quick-check.mjs';
import { audit, replayable, through, rangesAt, ballDigest, linked, LiveDraw, personal } from './live.mjs';
import {
  isTimed,
  MIXED,
  firstRelease,
  usesDrand,
  parseCode,
  roundSource,
  watchCode,
  roundTime,
  roundFor,
  readVerificationLink,
} from './beacon.mjs';
import { fetchSources, completeSources, scheduleOf } from './sources.mjs';
import { DEVICE, PRACTICE, mixedWord } from './uniform.mjs';
import { nistSource } from './nist.mjs';
import { verifyTicket, publicTicket } from './timestamp.mjs';
import { koreanTime, localTime } from './public-ui.mjs';
import { viewerPanel } from './viewer.mjs';
import { TEAM_NAMES, groupWinners } from './draw.mjs';

const $ = (id) => document.getElementById(id);
function text(tag, body) {
  const node = document.createElement(tag);
  node.textContent = body;
  return node;
}
function status(id, message, error = false) {
  $(id).classList.toggle('error', error);
  $(id).textContent = message;
}

export async function copyText(id, button) {
  const target = $(id);
  try {
    await navigator.clipboard.writeText(target.value ?? target.textContent);
    $(button).textContent = '복사 완료';
  } catch {
    if (target.select) target.select();
    else {
      const range = document.createRange();
      range.selectNodeContents(target);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    $(button).textContent = '선택한 값 복사';
  }
}

function showTeams(report, record) {
  const list = text('div', '');
  for (const team of groupWinners(record)) {
    list.append(
      text('h3', team.name + ', ' + team.members.length + '명'),
      text('p', team.members.map((w) => w.name).join(', ') || '—'),
    );
  }
  report.append(list);
}

export function verifier(load, edit, current, replay, official, sync) {
  const observer = viewerPanel();
  let calculation,
    origin = '';
  function anchorLabel(start) {
    if (origin === 'example') return ' 예시 지문 일치.';
    if (origin === 'plan') return ' 공지 조건으로 계산한 코드입니다. 방송 코드 미대조.';
    if (origin === 'receipt') return ' 예약 증명과 일치.';
    return start ? ' 사전 지문 일치.' : ' 사전 지문 미대조.';
  }
  let verified = null,
    inputLabel = '',
    chain = null,
    index = 0,
    request = 0;

  const tickets = () => rangesAt(chain, index);
  const interval = (row) => (row.start === row.end ? row.start + '번' : row.start + '~' + row.end + '번');
  function showIntervals() {
    const winner = chain.winners[index - 1];
    const query = $('find-ball').value.trim().normalize('NFC').toLowerCase();
    const list = $('ticket-list');
    list.replaceChildren();
    let matches = 0;
    for (const row of tickets()) {
      if (!row.name.toLowerCase().includes(query)) continue;
      if (++matches > 50) {
        list.append(text('p', '검색어를 더 입력하면 범위를 좁힐 수 있어요.'));
        break;
      }
      const line = text('p', '');
      line.classList.toggle('picked', row.name === winner.name);
      line.append(text('span', row.name), text('span', interval(row)));
      list.append(line);
    }
    if (!matches) list.append(text('p', '이 회차에 남은 공 중 일치하는 닉네임이 없어요.'));
    list.scrollTop = 0;
  }
  async function showMath() {
    const winner = chain.winners[index - 1];
    if (!winner) return;
    const range = tickets().find((row) => row.start <= winner.ball && winner.ball <= row.end);
    $('ball-interval').textContent =
      '당첨 번호 ' + winner.ball + '번은 ' + range.name + ' 님의 ' + interval(range) + ' 공에 속해요.';
    showIntervals();
    renderCalculation($('external-calculation'), chain, index);
    $('ball-math').textContent = '';
    if ([MIXED, DEVICE, PRACTICE].includes(chain.algorithm)) {
      const mixed = chain.algorithm === MIXED;
      const sample = mixed ? mixedWord(winner.pulse.extra?.at(-1) ?? winner.pulse, winner.rank) : null;
      const word = mixed ? sample.word : BigInt('0x' + winner.nonce);
      const n = BigInt(winner.remaining);
      const size = 1n << (mixed ? 160n : 256n);
      const prefix = mixed
        ? 'NIST ' +
          ((winner.rank - 1) * 20 + 1) +
          '~' +
          winner.rank * 20 +
          '번째 바이트와 drand 앞 20바이트를 XOR했습니다. '
        : chain.algorithm === PRACTICE
          ? '데모 서버에서 발급한 256비트 정수입니다. '
          : '브라우저가 만든 256비트 정수입니다. ';
      $('ball-math').textContent =
        prefix +
        '계산한 수는 ' +
        word +
        '입니다. 공 ' +
        n +
        '개로 나눈 나머지 ' +
        (word % n) +
        '에 1을 더하면 ' +
        winner.ball +
        '번입니다. ' +
        '각 공에는 정확히 ' +
        size / n +
        '개의 수가 대응합니다. 남는 수는 ' +
        (size % n) +
        '개입니다.';
      return;
    }
    const digest = await ballDigest(winner, chain.algorithm);
    if (chain.winners[index - 1] !== winner) return;
    const number = parseInt(digest.slice(0, 12), 16);
    $('ball-math').textContent =
      '공 추첨 해시 앞 12자리 ' +
      digest.slice(0, 12) +
      '를 숫자로 바꾸면 ' +
      number +
      '입니다. 남은 공 ' +
      winner.remaining +
      '개로 나눈 나머지 ' +
      (winner.ball - 1) +
      '에 1을 더해요.';
  }
  $('find-ball').oninput = showIntervals;
  $('ball-work').ontoggle = async () => {
    if (!$('ball-work').open) return;
    await showMath();
    if ($('ball-work').open) $('ball-work').scrollIntoView({ block: 'nearest' });
  };
  function page(rank) {
    index = rank;
    const w = chain.winners[rank - 1];
    status('chain-status', '');
    $('round').max = chain.winners.length;
    $('round').value = rank;
    $('chain-number').textContent = rank ? ' / ' + chain.winners.length + '회' : '시작 전';
    $('ball-work').hidden = !w;
    if (!w) $('ball-work').open = false;
    else if ($('ball-work').open) showMath();
    $('older').disabled = rank === 0;
    $('newer').disabled = rank === chain.winners.length;
    $('copy-proof').textContent = rank ? '검증값 복사' : '지문 복사';
    const info = $('chain-info');
    info.replaceChildren();
    const row = (label, value, id) => {
      const code = text('code', value);
      if (id) code.id = id;
      info.append(text('h3', label), code);
    };
    if (w) {
      info.append(text('strong', TEAM_NAMES[w.team - 1] + ', ' + w.name));
      info.append(text('p', '남은 공 ' + w.remaining + '개 중 ' + w.ball + '번, 댓글 ' + w.tickets + '개'));
      row(rank === 1 ? '추첨 전 확정 지문' : '이전 회차 검증값', w.previous);
      row('추첨 중 공개한 난수 지문', w.lock);
      if (chain.algorithm === MIXED) {
        const { local, drand, word } = mixedWord(w.pulse.extra?.at(-1) ?? w.pulse, rank);
        row('NIST에서 이 팀에 배정한 20바이트', local);
        row('drand 앞 20바이트', drand.toUpperCase());
        row('두 값을 XOR한 결과', word.toString(16).padStart(40, '0').toUpperCase());
        row('두 출처의 지문, 범위 밖 제외 ' + w.retry + '회', w.nonce);
      } else
        row(
          (usesDrand(chain) ? '회차별 난수' : chain.algorithm === PRACTICE ? '연습 난수' : '기기 난수') +
            ', 재계산 ' +
            w.retry +
            '회',
          w.nonce,
        );
      row('이번 회차 검증값', w.proof, 'proof-value');
    } else {
      info.append(text('strong', personal(chain) ? '직접 계산' : chain.mode === 'demo' ? '데모 추첨' : '실전 추첨'));
      info.append(text('p', chain.entries.length + '명, 세 팀 정원 ' + chain.quotas.join(' / ')));
      if (chain.challenge) info.append(text('p', '공개 문구　' + chain.challenge));
      if (usesDrand(chain)) row('사전 검증 코드', watchCode(chain));
      else row('추첨 ID', chain.id);
      row('추첨 전 확정 지문', chain.commitment, 'proof-value');
    }
    if (usesDrand(chain)) {
      const b = w?.pulse ?? chain.beacon;
      const details = text('details', '');
      details.append(text('summary', 'drand #' + b.round + (b.signature ? ', 서명 확인' : ', 첫 공개 회차')));
      details.append(text('p', koreanTime(b.round)));
      if (isTimed(chain)) {
        const stamp = chain.stamp ? '시각 증명 일치' : '시각 증명 미대조';
        details.append(
          text('p', stamp + ', 첫 회차 #' + chain.beacon.round + ', ' + chain.beacon.interval + '초 간격'),
        );
      }
      if (chain.algorithm === MIXED) {
        const at = firstRelease(scheduleOf(chain));
        details.append(text('p', 'NIST ' + localTime(at) + (w ? ' 서명 두 건과 사전 약속 일치' : '')));
        for (const ts of [at - 60000, at]) {
          const a = text('a', ts === at ? 'NIST 추첨 기록' : 'NIST 직전 기록');
          a.href = nistSource(ts);
          a.target = '_blank';
          a.rel = 'noreferrer';
          details.append(a, document.createTextNode(' '));
        }
      }
      if (b.signature) {
        details.append(
          text('h3', '공개 난수'),
          text('code', b.randomness),
          text('h3', 'Quicknet 서명'),
          text('code', b.signature),
        );
      }
      const link = text('a', '공식 회차 원본 보기');
      link.href = roundSource(b.round);
      link.target = '_blank';
      link.rel = 'noreferrer';
      details.append(link);
      info.append(details);
    }
  }
  function showChain(record) {
    chain = record;
    $('find-ball').value = '';
    $('ball-work').open = false;
    page(chain.winners.length);
    $('chain').showModal();
    $('chain').scrollTop = 0;
  }
  $('round').onchange = () => {
    const rank = $('round').valueAsNumber;
    page(Number.isInteger(rank) && rank >= 0 && rank <= chain.winners.length ? rank : index);
  };
  $('round').onkeydown = (e) => {
    if (e.key === 'Enter') $('round').blur();
  };
  $('older').onclick = () => page(index - 1);
  $('newer').onclick = () => page(index + 1);
  $('copy-proof').onclick = () => copyText('proof-value', 'copy-proof');
  $('recheck').onclick = async () => {
    const selected = chain,
      rank = index;
    $('recheck').disabled = true;
    status('chain-status', '처음부터 다시 계산하고 있어요.');
    try {
      const prefix = through(selected, rank);
      const checked = personal(prefix)
        ? (await LiveDraw.reviewPersonal(prefix, watchCode(selected))).record
        : await audit(prefix);
      if (chain === selected && rank === index)
        status(
          'chain-status',
          checked.winners.length
            ? '확정 지문부터 ' + checked.winners.length + '회까지 일치합니다.'
            : '확정 지문과 입력이 일치합니다.',
        );
    } catch (e) {
      if (chain === selected && rank === index) status('chain-status', e.message, true);
    } finally {
      $('recheck').disabled = false;
    }
  };
  function clear() {
    cancel();
    $('derive').hidden = true;
    request++;
    verified = null;
    status('verify-status', '');
    $('report').replaceChildren();
    $('report').hidden = false;
    $('load-record').hidden = $('viewer-chain').hidden = true;
  }
  function exampleMode(enabled) {
    $('audit').classList.toggle('example', enabled);
    $('audit-title').textContent = enabled ? '예시 추첨 검증' : '결과 검증';
    $('verify-inputs').hidden = $('try-verification').hidden = enabled;
    $('reset-validation').hidden = !enabled;
  }
  $('expected').oninput = () => {
    clear();
    origin = '';
    const link = readVerificationLink($('expected').value);
    if (link) {
      const old = $('expected-end').value.trim();
      if (old && old.toLowerCase() !== link.proof) {
        observer.read();
        status('verify-status', '입력한 마지막 값과 링크의 값이 달라요. 두 값을 확인해 주세요.', true);
        return;
      }
      $('expected').value = link.code;
      $('expected-end').value = link.proof;
    }
    observer.read();
  };
  $('expected-end').oninput = () => {
    if (!isTimed(verified)) return clear();
    // A viewer often gets the last proof after doing the calculation. Retain their checked
    // roster and signatures, but never leave a stale success message or replay on a mismatch.
    cancel();
    request++;
    const end = $('expected-end').value.trim().toLowerCase();
    const start = $('expected').value.trim();
    const n = verified.winners.length;
    const waiting = !$('derive').hidden;
    const bad = end && !/^[a-f0-9]{64}$/.test(end);
    const mismatch = !waiting && end && end !== verified.proof;
    const failed = Boolean(bad || mismatch);
    $('load-record').hidden = failed || (waiting && Boolean(end || n || personal(verified)));
    $('viewer-chain').hidden = $('report').hidden = failed;
    $('derive').disabled = failed;
    if (bad) return status('verify-status', '검증값은 64자리 16진수예요.', true);
    if (mismatch) return status('verify-status', '검증 실패. 공개된 마지막 검증값과 달라요.', true);
    const timing = verified.stamp ? '시각 증명 일치.' : '시각 증명 미대조.';
    const signatures = n
      ? (verified.algorithm === MIXED ? ' NIST 사전 약속 일치.' : '') + ' drand 서명 ' + n + '개 일치.'
      : ' 명단 확인 완료.';
    const result = !end ? ' 마지막 값 미대조.' : waiting ? ' 최종값은 마지막 회차에서 대조합니다.' : ' 마지막 값 일치.';
    status('verify-status', timing + signatures + result + anchorLabel(start));
  };
  const openFiles = () => {
    clear();
    observer.read();
    if (!$('audit').open) $('audit').showModal();
    $('audit').scrollTop = 0;
  };
  const quick = quickCheck(current, openFiles, showChain, copyText, replay, sync);
  $('verify-open').onclick = () => (!current() && connected ? official() : quick());
  $('official-view').hidden = !connected;
  $('official-view').onclick = () => {
    $('audit').close();
    official();
  };
  $('try-verification').onclick = async () => {
    exampleMode(true);
    observer.stop();
    origin = 'example';
    await inspect(
      async () => {
        const url = $('timed-sample').href;
        if (url.startsWith('data:')) {
          const bytes = Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0));
          return JSON.parse(new TextDecoder().decode(bytes));
        }
        const response = await fetch(url, { mode: 'same-origin', credentials: 'omit', redirect: 'error' });
        if (!response.ok) throw Error('예제 기록을 가져오지 못했어요.');
        return response.json();
      },
      false,
      true,
    );
  };
  const leaveExample = () => {
    if (origin !== 'example') return;
    origin = '';
    exampleMode(false);
    clear();
    observer.read();
  };
  $('reset-validation').onclick = () => {
    leaveExample();
    $('audit').scrollTop = 0;
  };
  $('audit').addEventListener('close', () => {
    leaveExample();
    $('record-json').value = '';
    $('paste-file').open = false;
  });
  $('inspect-json').onclick = async () => {
    const value = $('record-json').value;
    await inspect(() => {
      if (new Blob([value]).size > 20000000) throw Error('검증 기록은 20MB 이내로 넣어 주세요.');
      return JSON.parse(value);
    });
    if (!$('verify-status').classList.contains('error') && $('record-json').value === value) {
      $('record-json').value = '';
      $('paste-file').open = false;
    }
    $('verify-status').scrollIntoView({ block: 'nearest' });
  };
  $('verify-file').onclick = () => $('record-file').click();
  $('record-file').onchange = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    await inspect(async () => {
      if (file.size > 20000000) throw Error('검증 파일은 20MB 이내로 넣어 주세요.');
      return JSON.parse(await file.text());
    });
  };
  $('watch-roster').onclick = () => {
    const code = $('expected').value.trim();
    const parsed = parseCode(code);
    if (!parsed) return;
    edit(null, {
      code,
      round: parsed.round,
      quotas: parsed.quotas,
      stamp: observer.stamp(),
      onMatch: (setup) => inspect(() => setup, true),
    });
  };
  $('from-plan').onclick = () => {
    const code = $('expected').value.trim();
    edit(null, {
      plan: true,
      code,
      stamp: observer.stamp(),
      onMatch(setup) {
        if (!parseCode(code)) {
          if (!code) origin = 'plan';
          $('expected').value = watchCode(setup);
          observer.read();
        }
        inspect(() => setup, true);
      },
    });
  };
  async function inspect(read, fromRoster = false, example = false) {
    clear();
    const pending = request;
    $('try-verification').disabled =
      $('inspect-json').disabled =
      $('from-plan').disabled =
      $('watch-roster').disabled =
      $('verify-file').disabled =
        true;
    status('verify-status', '모든 회차를 다시 계산하고 있어요.');
    try {
      // Pin the published example separately from the file under test and preserve the viewer's own inputs.
      const start = example
        ? 'K6.34988607.30.1-1-1.050a95dc6ceafbe52cce06c4f0619579880d0e7d07219a4a996aef9cb937f118'
        : $('expected').value.trim();
      const end = example
        ? 'e90686920a53ee4a6577df4c0f6d5326e1c76693cdf81b2a0e32d819f31e0629'
        : $('expected-end').value.trim();
      const source = await read();
      if (isTimed(source) && source.kind === 'receipt') {
        const proof = await verifyTicket(source, start);
        if (pending !== request || !$('audit').open) return;
        if (!start) origin = 'receipt';
        $('expected').value = proof.code;
        if (parseCode(start)) observer.mark(proof);
        else observer.read(proof);
        const check = origin ? '방송에 나온 첫 코드와 대조하세요.' : '사전 지문 일치.';
        status('verify-status', '첫 공개 전 시각 증명 일치. ' + check + ' 아직 당첨 결과는 검증하지 않았어요.');
        $('report').append(text('code', proof.code), text('p', '내 명단 대조를 누르거나 결과 파일을 열어 주세요.'));
        $('watch-panel').scrollIntoView({ block: 'nearest' });
        return;
      }
      const setupOnly = source && usesDrand(source) && source.kind === 'setup';
      // A viewer supplying a final proof with the original setup always expects a full replay.
      const compareLater = setupOnly && end;
      if (compareLater && !/^[a-f0-9]{64}$/i.test(end)) throw Error('검증값은 64자리 16진수예요.');
      // Only a roster matched in this tab can be checked without a timestamp. Files never use this path.
      const result =
        fromRoster && personal(source)
          ? (await LiveDraw.reviewPersonal(source, start)).record
          : await audit(source, start, compareLater ? '' : end);
      const timed = isTimed(result);
      const proof = timed && result.stamp ? await verifyTicket(publicTicket(result), start) : null;
      if (pending !== request || !$('audit').open) return;
      const registered = connected && !example && result.algorithm === MIXED ? await compareOfficial(result) : '';
      if (pending !== request || !$('audit').open) return;
      if (proof && !example) observer.mark(proof);
      const live = linked(result);
      const remote = usesDrand(result);
      const report = $('report');
      const mode = live ? (result.mode === 'demo' ? '데모' : remote ? '공개 난수' : '기기 연습') : '이전 버전';
      const n = result.winners.length;
      const label = example ? '예시' : live && result.kind === 'progress' ? mode + ' 중간 기록' : mode;
      const message =
        fromRoster && origin === 'plan'
          ? '입력한 명단과 일정으로 ' + (result.algorithm === MIXED ? 'K6' : 'K5') + ' 코드를 계산했어요.'
          : fromRoster
            ? '내 명단과 댓글 수, 팀별 정원이 일치합니다.'
            : n
              ? label + ', ' + n + '회 당첨 순서와 팀이 일치합니다.'
              : mode + ', 확정 파일을 확인했습니다.';
      const compare =
        anchorLabel(start) +
        (live ? (compareLater ? ' 최종값 계산 전.' : end ? ' 마지막 값 일치.' : ' 마지막 값 미대조.') : '');
      const signature = timed
        ? (proof ? ' 첫 공개 전 시각 증명 일치.' : ' 시각 증명 미대조.') +
          (n
            ? (result.algorithm === MIXED ? ' NIST 사전 약속 일치.' : '') + ' drand 서명 ' + n + '개 일치.'
            : ' 첫 난수 #' + result.beacon.round + '.')
        : remote
          ? ' drand #' + result.beacon.round + (result.beacon.signature ? ' 서명 일치.' : ' 예약.')
          : '';
      status('verify-status', message + signature + compare);
      if (proof) report.append(text('p', 'Sigstore 발급　' + localTime(proof.issued)));
      if (example)
        report.append(
          text('p', 'K6 예시 9명, 댓글 32개, 팀당 1명, 30초 간격'),
          text('h3', '사전 코드'),
          text('code', start),
          text('h3', '최종 검증값'),
        );
      if (registered) report.append(text('p', registered));
      else if (remote && !example && !connected)
        report.append(text('p', '오프라인 검산에는 온라인 공식 예약 이력이 포함되지 않습니다.'));
      report.append(text('code', result.proof ?? result.commitment));
      if (source.winners && n) showTeams(report, result);
      else if (!live) {
        const cover = text('details', '');
        cover.append(text('summary', '계산된 당첨자 미리 보기'));
        cover.ontoggle = () => {
          if (cover.open) showTeams(cover, result);
          else cover.querySelector('div')?.remove();
        };
        report.append(cover);
      }
      if (replayable(result)) {
        verified = result;
        $('viewer-chain').hidden = !live;
        $('derive').hidden = !setupOnly;
        inputLabel = fromRoster ? '내 명단으로' : '확정 파일로';
        $('derive').textContent = inputLabel + (timed ? ' 공개분 계산' : ' 최종값 계산');
        if (setupOnly)
          report.append(
            text(
              'p',
              timed
                ? '이미 공개된 회차만 순서대로 검증합니다. 당첨자는 별도로 확인할 수 있어요.'
                : '예약한 회차로 최종값까지 계산합니다. 당첨자는 한 명씩 확인할 수 있어요.',
            ),
          );
        $('load-record').textContent =
          live && result.kind !== 'result'
            ? result.kind === 'progress'
              ? '다음 회차부터 이어서 뽑기'
              : '이 명단으로 추첨 준비'
            : '기록을 한 명씩 다시 보기';
        $('load-record').hidden = Boolean(compareLater) || personal(result);
        if (fromRoster) $('derive').scrollIntoView({ block: 'nearest' });
      }
    } catch (e) {
      if (pending === request)
        status(
          'verify-status',
          '검증 실패. ' + (e instanceof SyntaxError ? 'JSON 파일을 확인해 주세요.' : e.message),
          true,
        );
    } finally {
      $('try-verification').disabled =
        $('inspect-json').disabled =
        $('from-plan').disabled =
        $('watch-roster').disabled =
        $('verify-file').disabled =
          false;
    }
  }
  function cancel() {
    calculation?.abort();
    calculation = null;
    $('cancel-derive').hidden = true;
    $('derive').disabled = $('load-record').disabled = $('viewer-chain').disabled = false;
  }
  $('audit').addEventListener('close', cancel);
  $('cancel-derive').onclick = () => {
    cancel();
    status('verify-status', '계산을 멈췄어요. 원래 기록은 그대로입니다.');
  };
  $('derive').onclick = async () => {
    if (!verified || calculation) return;
    const selected = verified;
    const task = new AbortController();
    calculation = task;
    $('derive').disabled = $('load-record').disabled = $('viewer-chain').disabled = true;
    $('cancel-derive').hidden = false;
    status('verify-status', '서명을 확인하고 있어요.');
    try {
      const start = $('expected').value.trim();
      const draw = personal(selected)
        ? await LiveDraw.reviewPersonal(selected, start)
        : await LiveDraw.restore(selected, start);
      const timed = isTimed(selected);
      const total = selected.quotas.reduce((a, b) => a + b);
      const end = $('expected-end').value.trim().toLowerCase();
      // Work on a separate copy. A viewer can stop at the public frontier without changing the show.
      let nextTime;
      while (draw.record.kind !== 'result') {
        task.signal.throwIfAborted();
        const rank = draw.record.winners.length + 1;
        if (!draw.pulse) {
          const number = roundFor(selected, rank);
          let pulse = observer.cached(number);
          if (!pulse) {
            if (Date.now() < roundTime(number)) {
              nextTime = koreanTime(number);
              break;
            }
            if (timed) status('verify-status', '회차별 서명 검증 중　' + rank + ' / ' + total);
            pulse = await fetchSources(number, scheduleOf(selected), task.signal, draw.record.winners[0]?.pulse.nist);
          }
          await draw.acceptPulse(await completeSources(pulse, scheduleOf(selected), rank, draw.remaining, task.signal));
        }
        await draw.next();
      }
      task.signal.throwIfAborted();
      const full = draw.record.kind === 'result';
      if (full && end && end !== draw.record.proof) throw Error('직접 계산한 최종값과 방송에서 공개한 값이 달라요.');
      const count = draw.record.winners.length;
      if (!count) throw Error(nextTime + ' 이후에 다시 계산해 주세요.');
      verified = draw.record;
      const timeCheck = !timed ? '' : verified.stamp ? ' 시각 증명 일치.' : ' 시각 증명 미대조.';
      const anchor = anchorLabel(start);
      const message =
        (verified.algorithm === MIXED ? 'NIST 서명과 사전 약속 일치. ' : '') +
        (timed ? 'drand 서명 ' + count + '개 일치.' : 'drand #' + selected.beacon.round + ' 서명 일치.') +
        timeCheck +
        ' ' +
        inputLabel +
        ' ' +
        count +
        '회까지 직접 계산했습니다.' +
        (full ? (end ? ' 최종값 일치.' : ' 최종값 미대조.') : ' 최종값 계산 전. 다음 공개 ' + nextTime) +
        anchor;
      status('verify-status', message);
      $('report').replaceChildren(text('code', verified.proof));
      $('derive').hidden = full;
      $('derive').textContent = '다음 공개분 이어서 계산';
      $('load-record').textContent = '계산한 순서 한 명씩 보기';
      $('load-record').hidden = !full;
    } catch (e) {
      if (!task.signal.aborted) status('verify-status', '계산 중단. ' + e.message, true);
    } finally {
      if (calculation === task) cancel();
    }
  };
  $('viewer-chain').onclick = () => showChain(verified);
  $('load-record').onclick = async () => {
    if (!verified) return;
    const selected = verified;
    $('load-record').disabled = true;
    try {
      await load(selected);
      $('audit').close();
    } catch (e) {
      status('verify-status', e.message, true);
    } finally {
      $('load-record').disabled = false;
    }
  };
  const visitLink = () => {
    if ($('verify-open').disabled || document.querySelector('dialog[open]')) return;
    if (current()?.readOnly) return;
    if (location.hash.startsWith('#demo=')) return quick(location.hash);
    const link = readVerificationLink(location.href);
    const initial = link?.code || (location.hash.startsWith('#watch=') ? location.hash.slice(7) : '');
    if (connected && (location.hash === '#official' || parseCode(initial)?.mixed))
      return official(false, initial, link?.proof ?? '');
    if (parseCode(initial) || location.hash === '#verify' || location.hash === '#example') {
      $('expected').value = initial;
      $('expected-end').value = link?.proof ?? '';
      openFiles();
      if (location.hash === '#example') $('try-verification').click();
    }
  };
  window.addEventListener('hashchange', visitLink);
  queueMicrotask(visitLink);
  return {
    chain: showChain,
    files(code = '', end = '') {
      $('expected').value = code;
      $('expected-end').value = end;
      openFiles();
    },
  };
}
