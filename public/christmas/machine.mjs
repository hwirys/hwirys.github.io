import { Board } from './board.mjs';
import { gatePhase } from './chase.mjs';
import { cueFor, travel } from './cues.mjs';
import { stages, FINISH, HATCH } from './course.mjs';
import { TEAM_NAMES } from './draw.mjs';

const $ = (id) => document.getElementById(id);
const format = (n) => n.toLocaleString('ko-KR');

export class OrnamentMachine {
  constructor(sound, callbacks) {
    this.sound = sound;
    this.callbacks = callbacks;
    this.board = new Board($('machine'), sound);
    this.speed = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Number($('fast').value);
    this.state = 'ready';
    this.last = 0;
    this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.villageTime = 0;
    document.addEventListener('visibilitychange', () => {
      this.last = 0;
    });
    this.tick = this.tick.bind(this);
    requestAnimationFrame(this.tick);
  }

  setState(state) {
    this.state = state;
    this.board.paused = state === 'paused';
    this.callbacks.phase(state);
  }

  stageMarker(n) {
    this.section = n;
    $('section-no').textContent = String(n + 1);
    $('marquee').textContent = stages[n].name;
  }

  clear() {
    $('emphasis').hidden = true;
    $('prize-name').textContent = '';
    $('prize-ball').textContent = '';
    $('race-status').textContent = '';
    $('score-track').style.setProperty('--course', '0%');
    this.stageMarker(0);
  }

  preview(setup, previous, seats) {
    this.clear();
    this.setup = setup;
    this.total = seats;
    this.clock = 0;
    this.retired = new Set(previous.map((w) => w.name));
    this.board.reset(setup, !previous.length);
    this.state = previous.length ? 'waiting' : 'ready';
    if (previous.length) {
      this.spotlight(previous.at(-1));
      this.stageMarker(stages.length - 1);
      $('score-track').style.setProperty('--course', '100%');
    }
  }

  async start(winner) {
    this.clear();
    this.winner = winner;
    this.clock = 0;
    this.seconds = 0;
    this.last = 0;
    this.turn = cueFor(winner.rank, this.total, this.speed);
    this.light = -1;
    if (!this.speed) {
      this.board.reset(this.setup, false);
      this.land(false);
      return;
    }
    const entries = this.setup.entries.filter(
      ([name, , team]) => (!team || team === winner.team) && !this.retired.has(name),
    );
    const seed = parseInt((winner.proof ?? this.setup.commitment).slice(0, 8), 16) ^ winner.rank;
    await this.board.launch(entries, winner, seed);
    this.last = 0;
    this.setState('playing');
    this.sound.pull();
    if (this.board.shower) $('race-status').textContent = format(entries.length) + '명 입장 중';
  }

  spotlight(w) {
    $('team-prize').textContent = TEAM_NAMES[w.team - 1] + ' 당첨';
    $('prize-name').textContent = w.name;
    $('prize-ball').textContent = format(w.remaining) + '개 중 ' + format(w.ball) + '번 공';
    const length = Array.from(w.name).length;
    $('emphasis').dataset.size = length > 20 ? 'long' : length > 8 ? 'medium' : 'short';
    const chip = $('prize-chip').getContext('2d');
    chip.clearRect(0, 0, 112, 112);
    const angle = this.board.arrived?.angle ?? 0;
    this.board.orbs.draw(chip, { x: 56, y: 56, r: 46, angle }, this.board.appearances.get(w.name));
    $('emphasis').hidden = false;
  }

  land(animate) {
    const w = this.winner;
    if (animate) this.board.reveal();
    this.retired.add(w.name);
    this.stageMarker(stages.length - 1);
    $('race-status').textContent = '';
    $('score-track').style.setProperty('--course', '100%');
    this.spotlight(w);
    this.callbacks.reveal(w);
    this.setState(this.turn.final ? 'done' : 'waiting');
    if (animate) {
      if (this.turn.final) this.sound.finale();
      else this.sound.stop(w.team);
    }
  }

  pause() {
    if (this.state === 'playing') this.setState('paused');
    else if (this.state === 'paused') this.setState('playing');
    this.last = 0;
  }

  tick(now) {
    requestAnimationFrame(this.tick);
    if (document.hidden) return;
    if (this.last && now - this.last < (this.state === 'playing' ? 12 : 28)) return;
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.1) : 0;
    this.last = now;
    if (this.state === 'ready' && this.speed && !this.reduceMotion.matches) {
      this.villageTime += dt;
      this.board.idle(this.villageTime);
    }
    if ((this.state === 'waiting' || this.state === 'done') && this.speed) this.board.settle(dt);
    if (this.state !== 'playing') return;
    const delta = dt * this.speed;
    if (this.board.shower) {
      this.board.intake(delta);
      if (!this.board.shower) $('race-status').textContent = '';
      return;
    }
    this.clock += delta;
    const { lead, stop } = this.turn;
    const door = Math.max(0, Math.min(1, (this.clock - lead + 0.34) / 0.34));
    const progress = travel(this.clock, this.turn, this.board.recording);
    this.board.spin(progress, door);
    const field = this.board.run.field;
    if (this.section !== this.board.stage) {
      this.stageMarker(this.board.stage);
      this.sound.checkpoint(this.section);
    }
    const height = Math.max(0, (field.lead - HATCH.y) / (FINISH - HATCH.y));
    $('score-track').style.setProperty('--course', Math.min(100, height * 100) + '%');
    const held = gatePhase(field);
    if (held >= 0) {
      const lamp = Math.floor(held * 3);
      if (lamp > this.light) {
        this.light = lamp;
        this.sound.signal(lamp);
        $('race-status').textContent = lamp === 3 ? '' : '출발 ' + (3 - lamp);
      }
    }
    // The photo and the announced name belong to the same frame. No second selection.
    if (this.clock >= stop) this.land(true);
  }
}
