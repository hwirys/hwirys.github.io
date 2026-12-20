import { TEAM_NAMES } from './teams.mjs';
import { MAX_VISIBLE } from './drop.mjs';

const $ = (id) => document.getElementById(id);
const num = (n) => n.toLocaleString('ko-KR');

export function attachCamera(machine, current) {
  const board = machine.board;
  const list = $('pick-list');
  const follow = $('follow-leader');
  const caption = $('camera-name');
  const rows = new Map();
  let leading;
  let state, blocked, lastPool, lastTeam, lastSample, active, over;

  function hover(name) {
    if (board.highlight === name) return;
    board.highlight = name;
    if (machine.state !== 'playing') board.paint();
  }

  function display() {
    const pin = board.pinned?.name;
    const row = rows.get(pin);
    if (row !== active) {
      active?.setAttribute('aria-pressed', 'false');
      active = row;
      row?.setAttribute('aria-pressed', 'true');
      $('pin-share').textContent = row?.dataset.odds ?? '';
      $('pin-share').hidden = !row;
    }
    const hot = rows.get(board.selected);
    if (hot !== over) {
      over?.classList.remove('hover');
      hot?.classList.add('hover');
      over = hot;
    }
    const shut = state === 'done' || (board.closeup && !board.arrived);
    const disabled = shut || blocked;
    if (list.inert !== disabled) list.inert = disabled;
    if (follow.disabled !== disabled) follow.disabled = disabled;
    const leader = !pin && !board.arrived && (state === 'playing' || state === 'paused') ? board.leaderName : null;
    const next = rows.get(leader);
    if (leading !== next) {
      leading?.removeAttribute('aria-current');
      next?.setAttribute('aria-current', 'true');
      leading = next;
    }
    follow.hidden = shut && !leader;
    if (follow.getAttribute('aria-pressed') !== String(!pin)) follow.setAttribute('aria-pressed', String(!pin));
    const mode = pin ? '선두 따라가기' : leader ? '선두' : '선두 따라가는 중';
    if (follow.textContent !== mode) follow.textContent = mode;
    const text = pin ?? leader ?? '';
    if (caption.textContent !== text) caption.textContent = text;
    caption.classList.toggle('leader', !!leader);
  }
  function release() {
    if (!board.pinned || blocked) return;
    board.follow(null, undefined, state !== 'playing');
    display();
  }
  follow.onclick = () => {
    release();
    follow.blur();
  };
  board.onFrame = display;

  function render(team, entries, sample) {
    const shown = sample ? entries.filter(([name]) => sample.has(name)) : entries.slice(0, MAX_VISIBLE);
    const all = entries.reduce((s, a) => s + a[1], 0);
    $('pool-name').textContent = TEAM_NAMES[team - 1];
    $('pool-size').textContent = num(entries.length) + '명 / 공 ' + num(all) + '개';
    $('pool-size').title = all > MAX_VISIBLE ? '화면에 표시되는 공은 최대 ' + MAX_VISIBLE + '개입니다.' : '';
    list.classList.toggle('columns', shown.length > 10);
    list.classList.toggle('compact', shown.length > 21 && shown.length <= 30);
    list.style.setProperty('--rows', Math.ceil(shown.length / 2));
    const fragment = document.createDocumentFragment();
    rows.clear();
    for (const [name, count] of shown) {
      const row = document.createElement('button');
      const label = document.createElement('strong');
      const qty = document.createElement('span');
      const share = document.createElement('small');
      const ball = document.createElement('canvas');
      row.type = 'button';
      const rate = (100 * count) / all;
      const percent = rate < 0.01 ? '0.01% 미만' : rate.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '%';
      row.dataset.odds = num(count) + ' / ' + num(all) + '개 (' + percent + ')';
      if (name.length >= 10) row.classList.add('long-name');
      row.title = name + '  공 ' + num(count) + '개 (' + percent + ')';
      share.className = 'share';
      share.textContent = percent;
      row.setAttribute('aria-label', name + ', 공 ' + num(count) + '개, ' + percent + ', 따라가기');
      row.setAttribute('aria-pressed', 'false');
      ball.width = ball.height = 52;
      const ctx = ball.getContext('2d');
      board.orbs.draw(ctx, { x: 26, y: 26, r: 22, angle: 0 }, board.appearances.get(name));
      label.textContent = name;
      qty.textContent = num(count);
      row.append(ball, label, share, qty);
      row.onclick = () => {
        if (blocked) return;
        if (board.pinned?.name === name) release();
        else board.follow(name, undefined, true);
        if (row.matches(':focus:not(:focus-visible)')) row.blur();
        display();
      };
      row.onpointerenter = (e) => {
        if (e.pointerType === 'mouse') hover(name);
      };
      row.onpointerleave = () => hover(null);
      rows.set(name, row);
      fragment.append(row);
    }
    if (shown.length < entries.length) {
      const note = document.createElement('small');
      note.textContent = '화면에 표시한 ' + num(shown.length) + '명';
      fragment.append(note);
    }
    list.replaceChildren(fragment);
    list.scrollTop = 0;
    hover(null);
  }

  return {
    release,
    refresh(phase, disabled) {
      state = phase;
      blocked = disabled;
      if (phase !== 'calculating' && phase !== 'done') {
        const { team, entries } = current();
        const sample = entries.length > MAX_VISIBLE && board.run && !board.arrived ? board.labels : null;
        if (
          lastTeam !== team ||
          lastPool !== board.roster ||
          lastSample !== sample ||
          rows.size !== Math.min(entries.length, MAX_VISIBLE)
        ) {
          render(team, entries, sample ? new Set(sample) : null);
          lastTeam = team;
          lastPool = board.roster;
          lastSample = sample;
        }
      }
      display();
    },
  };
}
