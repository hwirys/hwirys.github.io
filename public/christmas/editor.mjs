import { attendanceReport } from './attendance.mjs';
import { rehearsal } from './scene.mjs';
import { ONE_EACH, RUN_TIME, SLOW_INTERVAL } from './cues.mjs';
import { LiveDraw, checkEvent, isSeparate, matchSetup, planSetup } from './live.mjs';
import { kstRound, checkLead, scheduledRound, parseCode, firstRelease } from './beacon.mjs';
import { koreanTime, localTime } from './public-ui.mjs';
import { parseRoster, rosterText, teamRoster, decodeRoster, splitTeamSheet } from './roster.mjs';

const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString('ko-KR');
const editors = [0, 1, 2].map((i) => $('names' + i));
const quotas = [0, 1, 2].map((i) => $('quota' + i));
const split = () => $('pool-type').value === 'separate';

function spanTime(seconds) {
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return parts
    .map((n, i) => (n ? n + ['시간', '분', '초'][i] : ''))
    .filter(Boolean)
    .join(' ');
}

export function rosterEditor({ review, confirm }) {
  let preview,
    reading = false,
    selected = null,
    comparison,
    request;

  function error(message) {
    $('setup-status').classList.add('error');
    $('setup-status').textContent = message;
    $('lock').disabled = true;
  }

  function update() {
    const separate = split();
    const plan = Boolean(comparison?.plan);
    const choice = $('random-source').value;
    const online = choice !== 'local';
    const mixed = choice === 'mixed';
    const timed = choice === 'timed' || mixed;
    const delays = $('beacon-delay');
    for (const option of delays.options) {
      if (option.value !== 'fixed')
        option.hidden = !(mixed ? [180, 300, 600] : [30, 60, 180]).includes(Number(option.value));
    }
    if (delays.selectedOptions[0]?.hidden && delays.value !== 'fixed') delays.value = mixed ? '180' : '60';
    $('first-label').textContent = mixed ? '첫 drand 회차' : '첫 공개';
    $('plan-label').textContent = mixed ? '첫 drand 시각 (한국 시간)' : '첫 공개 시각 (한국 시간)';
    if (!timed && $('beacon-delay').value === 'fixed') $('beacon-delay').value = '60';
    const fixed = plan || (timed && $('beacon-delay').value === 'fixed');
    $('source-options').classList.toggle('timed', timed && !plan);
    $('source-options').classList.toggle('plan', plan);
    $('source-option').hidden = plan && !!parseCode(comparison.code)?.interval;
    for (const o of $('random-source').options) o.hidden = plan && !['timed', 'mixed'].includes(o.value);
    $('fixed-choice').hidden = !timed;
    $('fixed-option').hidden = !fixed;
    $('interval-option').hidden = !timed;
    $('lead-option').hidden = !online || plan;
    $('local-option').hidden = online;
    $('source-hint').textContent = mixed
      ? (fixed ? '첫 drand 시각을 3분 이상 뒤로 지정하세요. ' : '') +
        '먼저 NIST 난수를 확인하고, 팀마다 다른 drand 회차를 씁니다. 명단은 기기에 남습니다. 확정 즉시 코드를 공유하세요.'
      : fixed
        ? '3초 단위로 입력하고 30초 전에 확정하세요. Sigstore에는 코드 해시, drand에는 회차만 보냅니다.'
        : timed
          ? 'Sigstore에는 코드의 해시만, drand에는 회차만 보냅니다. 첫 공개 전에 코드를 공유하세요. 멈춰도 공개 시간은 흐릅니다.'
          : online
            ? '난수 하나로 모든 순서가 결정됩니다. 공개 후에는 명단을 가진 사람이 전체 순서를 미리 계산할 수 있어요.'
            : '클릭할 때마다 새 난수를 만듭니다. 기기 난수는 출처와 공개 전 재시도 여부를 확인할 수 없어요.';
    $('separate-inputs').hidden = !separate;
    $('names').hidden = separate;
    $('team-hint').hidden = !separate;
    $('use-cafe').hidden = !separate || editors.some((el) => el.value.trim());
    $('shared-hint').hidden = separate;
    $('setup-status').textContent = '';
    $('setup-status').classList.remove('error');
    $('roster-info').textContent = '명단 확인 필요';
    $('lock').disabled = $('review').disabled = true;
    preview = null;
    try {
      if (separate) editors.forEach((_, i) => ($('size' + i).textContent = ''));
      const data = separate ? teamRoster(editors.map((el) => el.value)) : parseRoster($('names').value);
      if (separate)
        data.sizes.forEach(([n, count], i) => ($('size' + i).textContent = fmt(n) + '명, 공 ' + fmt(count) + '개'));
      preview = data;
      $('review').disabled = !data.total;
      $('roster-info').textContent = fmt(data.entries.length) + '명, 공 ' + fmt(data.total) + '개';
      if (!data.total) return;
      const input = {
        entries: data.entries,
        quotas: comparison ? quotas.map((q) => Number(q.value)) : ONE_EACH.slice(),
        challenge: online ? '' : $('challenge').value,
        online,
        mixed,
        delay: online && !fixed ? Number($('beacon-delay').value) : 0,
        interval: timed ? Number($('beacon-interval').value) : 0,
      };
      const { seats } = checkEvent(input);
      if (mixed && (!separate || seats !== 3))
        throw Error('K6는 팀별로 한 명씩 뽑습니다. 팀별 명단과 정원을 확인하세요.');
      if (fixed) {
        input.firstRound = kstRound($('planned-time').value);
        if (!plan && !reading) checkLead(input.firstRound, Date.now(), mixed);
      }
      const summary = fixed
        ? (mixed ? 'NIST ' + localTime(firstRelease({ round: input.firstRound, mixed })) + ', ' : '') +
          '마지막 공개 ' +
          koreanTime(scheduledRound(input.firstRound, input.interval, seats))
        : comparison
          ? '기존 검증 코드에 대조합니다.'
          : timed
            ? (mixed ? '첫 drand부터 마지막까지 ' : '첫 난수부터 마지막까지 ') +
              spanTime((seats - 1) * input.interval) +
              ', 한 번에 한 명'
            : '중복 당첨 없이 한 명씩 뽑아요.';
      $('setup-status').textContent = '총 ' + fmt(seats) + '명, ' + summary;
      const speed = Number($('fast').value);
      if (!comparison && timed && speed && input.interval < RUN_TIME / speed) {
        $('setup-status').textContent += '. 연출 중 다음 난수가 공개될 수 있어요.';
      }
      $('lock').disabled = reading;
      return input;
    } catch (e) {
      error(e.message);
    }
  }

  function evidence(text = '') {
    $('attendance-report').textContent = text;
    $('attendance-report').hidden = !text;
  }
  function select(input) {
    if (reading) return;
    selected = input;
    $('names-file').click();
  }
  async function load() {
    const file = $('names-file').files[0];
    if (!file || reading) return;
    const separate = split();
    const targets = selected ? [selected] : separate ? editors : [$('names')];
    const before = targets.map((el) => el.value);
    reading = $('lock').disabled = true;
    try {
      if (file.size > 8000000) throw Error('명단 파일은 8MB 이내로 넣어 주세요.');
      const auditFile = /\.json$/i.test(file.name);
      if (auditFile && targets.length !== 3) throw Error('출석 JSON은 팀별 명단에서 전체 파일 열기로 불러오세요.');
      if (!auditFile && !/\.(csv|tsv|txt)$/i.test(file.name))
        throw Error('CSV, TSV, TXT 또는 출석 JSON을 선택해 주세요.');
      const text = decodeRoster(await file.arrayBuffer());
      if (!$('settings').open || separate !== split() || targets.some((el, i) => el.value !== before[i])) {
        reading = false;
        if ($('settings').open) update();
        return;
      }
      const report = auditFile ? attendanceReport(JSON.parse(text)) : null;
      const values = report?.texts ?? (targets.length === 3 ? splitTeamSheet(text) : [text]);
      if (targets.length === 1 && !parseRoster(text).total) throw Error('비어 있는 명단이에요.');
      targets.forEach((el, i) => (el.value = values[i]));
      evidence(report?.description);
      reading = false;
      update();
    } catch (e) {
      error(e.message);
    } finally {
      reading = false;
      selected = null;
      $('names-file').value = '';
    }
  }

  $('settings').addEventListener('close', () => request?.abort());
  $('setup-form').oninput = (event) => {
    if (editors.includes(event.target) || ['pool-type', 'names'].includes(event.target.id)) evidence();
    request?.abort();
    update();
  };
  $('setup-form').onsubmit = async (event) => {
    event.preventDefault();
    if (reading) return;
    const input = update();
    if (!input) return;
    reading = $('lock').disabled = true;
    request = new AbortController();
    const { signal } = request;
    let failure;
    try {
      let result;
      if (comparison?.plan)
        result = await planSetup(input, input.firstRound, input.interval, comparison.code, comparison.stamp);
      else if (comparison) result = await matchSetup(input, comparison.code, comparison.stamp);
      else if (input.interval) {
        $('setup-status').textContent = '공개 회차를 예약하고 코드의 시각 증명을 받고 있어요.';
        result = await LiveDraw.reserveTimed(input, input.delay, input.interval, signal);
      } else if (input.online) {
        $('setup-status').textContent = 'drand의 최신 서명과 공개 시각을 확인하고 있어요.';
        result = await LiveDraw.reserve(input, input.delay, signal);
      } else result = await LiveDraw.device(input, 'live');
      if (signal.aborted || !$('settings').open || JSON.stringify(input) !== JSON.stringify(update())) return;
      $('settings').close();
      if (comparison) comparison.onMatch(result);
      else confirm(result);
    } catch (e) {
      if (!signal.aborted) failure = e.message;
    } finally {
      request = null;
      reading = false;
      if ($('settings').open) {
        const valid = update();
        if (failure && valid) {
          $('setup-status').classList.add('error');
          $('setup-status').textContent = failure;
        }
      }
    }
  };
  $('import-names').onclick = () => select(null);
  for (const button of document.querySelectorAll('[data-import]')) {
    button.onclick = () => select(editors[Number(button.dataset.import)]);
  }
  $('names-file').onchange = load;
  $('clear').onclick = () => {
    evidence();
    const targets = split() ? editors : [$('names')];
    for (const el of targets) el.value = '';
    update();
    targets[0].focus();
  };
  $('use-cafe').onclick = () => {
    if (reading || !split() || editors.some((el) => el.value.trim())) return;
    editors.forEach((el, i) => {
      el.value = rosterText(rehearsal.entries.filter((row) => row[2] === i + 1));
    });
    evidence('12월 20일 18시 42분 기준입니다. 마감 전 집계이므로 최신 명단과 대조해 주세요.');
    update();
  };
  $('review').onclick = () => review(preview);
  return (previous, match = null) => {
    // Never carry a demo into a real draw without an explicit roster selection.
    comparison = match;
    evidence(previous?.attendance);
    $('setup-title').textContent = match?.plan
      ? '공지 조건으로 코드 계산'
      : match
        ? '사전 코드와 명단 대조'
        : '연습 명단 설정';
    $('match-note').hidden = !match;
    $('match-note').textContent = match?.plan
      ? '공지된 시각과 공개 간격, 팀별 인원, 직접 집계한 명단을 입력하세요. 지난 일정도 계산할 수 있어요.'
      : match
        ? '예약 회차 #' +
          match.round +
          ' 집계한 CSV나 댓글 목록을 넣으세요. ' +
          (match.quotas ? '팀별 인원은 사전 코드에서 가져왔어요.' : '팀별 인원은 방송에서 정한 대로 입력하세요.')
        : '';
    $('source-options').hidden = Boolean(match && !match.plan);
    $('source-hint').hidden = Boolean(match);
    $('lock').textContent = match?.plan ? '사전 코드 계산하기' : match ? '내 명단으로 검증하기' : '연습 명단 확정';
    if (!match && previous && !isSeparate(previous)) previous = null;
    const separate = !previous || isSeparate(previous);
    $('pool-type').hidden = !match;
    $('teams-fixed').hidden = Boolean(match);
    $('quotas').hidden = !match;
    $('pool-type').value = separate ? 'separate' : 'shared';
    const parsed = match && parseCode(match.code);
    const mixed = parsed ? Boolean(parsed.mixed) : true;
    $('random-source').value = mixed ? 'mixed' : 'timed';
    $('beacon-delay').value = mixed ? '180' : '60';
    $('planned-time').value = '';
    const pace = Number($('fast').value);
    const cadence = pace === 0.5 ? SLOW_INTERVAL : pace >= 2 ? 30 : 60;
    $('beacon-interval').value = match
      ? parsed?.interval
        ? String(parsed.interval)
        : mixed
          ? '30'
          : '60'
      : String(cadence);
    $('challenge').value = previous?.challenge ?? '';
    $('names').value = separate ? '' : rosterText(previous.entries);
    editors.forEach((el, i) => {
      el.value = previous && separate ? rosterText(previous.entries.filter((row) => row[2] === i + 1)) : '';
      quotas[i].value = match?.quotas?.[i] ?? ONE_EACH[i];
      quotas[i].readOnly = !match || Boolean(match.quotas);
    });
    update();
    $('settings').showModal();
    $('settings').scrollTop = 0;
  };
}
