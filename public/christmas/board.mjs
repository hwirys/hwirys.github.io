import { W, H, stages, FINISH } from './course.mjs';
import { STEP, GRAVITY } from './physics.mjs';
import { Drop, Entrance, entranceOrder, prepareDrop, tokenNames, appearances, MAX_VISIBLE } from './drop.mjs';
import { Ornaments } from './ornament.mjs';
import { Chase, locate, gatePhase, renderPose } from './chase.mjs';
import { replayClock } from './cues.mjs';
import { Playfield } from './playfield.mjs';
import { RaceMap, SCALE, MAIN, VIEW } from './race-map.mjs';

export class Board {
  constructor(canvas, sound) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.map = new RaceMap();
    this.camera = new Chase();
    this.hint = document.getElementById('ball-hint');
    canvas.addEventListener('pointermove', (e) => this.inspect(e));
    canvas.addEventListener('pointerdown', (e) => {
      if (e.isPrimary !== false && e.button === 0) this.inspect(e, true);
    });
    canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'touch') this.hideHint();
    });
    canvas.addEventListener('pointercancel', () => this.hideHint());
    this.sound = sound;
    this.back = new Playfield();
    this.orbs = new Ornaments();
    this.resize = new ResizeObserver(() => this.paint());
    this.resize.observe(canvas);
    // Both the overview and finish lettering are rendered into cached canvases.
    Promise.allSettled([document.fonts.load('700 15px Galmuri'), document.fonts.ready]).then(() => {
      this.map = new RaceMap();
      this.back.tiles.clear();
      this.paint();
    });
  }

  hideHint(redraw = true) {
    if (!this.hint || this.hint.hidden) return;
    this.hint.hidden = true;
    this.hint.textContent = '';
    this.selected = null;
    clearTimeout(this.hintTimer);
    if (redraw) this.paint();
  }

  follow(name, token, snap = true) {
    if (this.closeup && !this.arrived) return;
    this.pinned = name ? { name, token } : null;
    const camera = this.camera;
    camera.lock = !this.arrived && this.run ? locate(this.run.field.balls, this.labels, this.pinned) : null;
    if (this.run?.field.tick && !this.arrived) camera.frame(this.run.field, snap);
    this.hideHint(false);
    this.paint();
  }

  inspect(e, pin = false) {
    if (!this.run || this.shower || this.arrived || this.closeup) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const y = ((e.clientY - rect.top) / rect.height) * H;
    const touch = e.pointerType === 'touch';
    const b = this.map.hit(this.run.field.balls, this.camera.y, x, y, touch, this.camera);
    if (!b) {
      if (pin && this.pinned) this.follow(null);
      return this.hideHint();
    }
    const name = this.labels[b.token];
    if (pin) {
      const same = this.camera.lock === b;
      this.follow(same ? null : name, b.token, this.paused);
      if (same) return;
    }
    this.selected = name;
    const hint = this.hint;
    hint.textContent = name + '  공 ' + this.counts.get(name).toLocaleString('ko-KR') + '개';
    hint.style.setProperty('--hue', this.appearances.get(name).hue);
    hint.hidden = false;
    const half = hint.offsetWidth / 2 + 5;
    const left = Math.min(rect.width - half, Math.max(half, (x / W) * rect.width));
    const top = (y / H) * rect.height;
    const gap = touch ? 30 : 16;
    hint.style.left = left + 'px';
    hint.style.top = (top < hint.offsetHeight + gap + 5 ? top + gap : top - hint.offsetHeight - gap) + 'px';
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => this.hideHint(), touch ? 2400 : 1450);
    this.paint();
  }

  clear() {
    this.hideHint(false);
    this.blend = 1;
    this.escaped = [];
    this.highlight = null;
    this.leaderName = null;
    this.camera = new Chase();
    this.recording = null;
    this.run = this.plan = this.shower = null;
    this.elapsed = this.entered = this.stage = this.door = 0;
    this.closeup = false;
    this.arrived = null;
    const data = this.canvas.dataset;
    data.gate = data.arrival = data.pool = '';
    data.tracked = '0';
    for (const key of ['tick', 'emitted', 'entered', 'visible', 'bounces', 'distance']) data[key] = '0';
    data.stage = '1';
    data.shutter = 'idle';
    data.passes = '0';
    data.follow = '';
    data.camera = 'leader';
  }

  reset(setup, preview) {
    this.clear();
    this.pinned = null;
    if (this.roster !== setup.entries) {
      this.orbs.small.clear();
      this.orbs.normal.clear();
      this.roster = setup.entries;
      this.appearances = appearances(setup.entries);
      this.counts = new Map(setup.entries.map(([name, count]) => [name, count]));
    }
    if (preview) {
      const entries = setup.entries.filter(([, , team]) => !team || team === 1);
      const seed = parseInt(setup.commitment.slice(0, 8), 16);
      this.labels = tokenNames(entries, seed);
      this.run = new Drop(seed, this.labels.length);
    }
    this.paint();
  }

  async launch(entries, winner, seed) {
    const plan = await prepareDrop(seed, winner.remaining, winner.team);
    this.clear();
    this.canvas.dataset.pool = String(entries[0][2] ?? 0);
    this.plan = plan;
    this.recording = replayClock(this.plan);
    this.labels = tokenNames(entries, seed, winner.name, this.plan.slot);
    this.run = new Drop(seed, winner.remaining, winner.team);
    this.camera.lock = locate(this.run.field.balls, this.labels, this.pinned);
    if (!this.camera.lock) this.pinned = null;
    if (entries.length > MAX_VISIBLE) {
      this.shower = new Entrance(entranceOrder(entries, seed));
    } else this.entered = entries.length;
    this.paint();
  }

  hear(field) {
    if (field.hit) {
      this.sound.impact(field.hit);
      field.hit = null;
    }
  }

  intake(delta) {
    this.elapsed += delta * 0.24;
    while (this.shower && this.elapsed >= STEP) {
      this.shower.step();
      this.elapsed -= STEP;
      this.entered = this.shower.emitted;
      if (this.shower.finished) this.shower = null;
    }
    if (!this.shower) this.elapsed = 0;
    this.paint();
  }

  // Interpolate completed, fixed-step samples for the slow finish. Do not use
  // visual coordinates for collisions, ticket lookup or the order of arrival.
  advance(time) {
    const { field } = this.run,
      target = Math.floor(time);
    while (field.tick < target) {
      if (field.tick === target - 1) {
        for (const b of field.balls) {
          b.prevX = b.x;
          b.prevY = b.y;
          b.prevAngle = b.angle;
        }
      }
      this.run.step();
      if (!this.arrived) {
        if (!this.closeup && field.lead >= FINISH - 330) {
          this.closeup = true;
          this.hideHint(false);
          this.pinned = this.camera.lock = null;
        }
        this.camera.frame(field);
        if (field.lead >= stages[this.stage + 1]?.y) this.stage++;
        if (field.out.length) this.arrived = field.out[0];
      }
      for (const b of field.out) this.escaped.push(b);
    }
    this.blend = time >= this.plan.end && time < this.plan.end + 1 ? 1 : time - target;
    this.escaped = this.escaped.filter((b) => (field.tick - b.crossing) * STEP < 0.52);
  }

  spin(progress, door) {
    this.door = door;
    this.advance(this.plan.end * Math.min(1, progress));
    this.hear(this.run.field);
    this.paint();
  }

  reveal() {
    if (!this.arrived) return;
    this.hideHint(false);
    this.pinned = this.camera.lock = null;
    const data = this.canvas.dataset;
    data.gate = String(this.arrived.gate + 1);
    data.arrival = this.labels[this.arrived.token];
    this.elapsed = 0;
    this.paint();
  }

  settle(delta) {
    if (!this.arrived || (!this.run.field.balls.length && !this.escaped.length) || this.elapsed > 8) return;
    this.elapsed += delta;
    if (this.elapsed < 0.3) return;
    // Hold the photo for a beat, then follow the rest of the pack through the open chute.
    const t = this.elapsed - 0.3;
    const extra = t - (0.61 * (1 - Math.exp(-t * 1.8))) / 1.8;
    this.advance(this.plan.end + extra / STEP);
    this.camera.leader = null;
    this.paint();
  }

  ball(c, b, dt) {
    const name = this.labels[b.token];
    const tint = this.appearances.get(name);
    const pose =
      dt === undefined
        ? renderPose(b, this.blend)
        : { x: b.x + b.vx * dt, y: b.y + b.vy * dt + GRAVITY * dt * dt * 0.5, angle: b.angle + b.spin * dt, r: b.r };
    if (name === this.highlight || (!this.camera.lock && name === this.selected)) {
      c.beginPath();
      c.arc(pose.x, pose.y, b.r + 2.4, 0, 2 * Math.PI);
      c.strokeStyle = '#ecffff';
      c.lineWidth = 2.2;
      c.stroke();
    }
    this.orbs.draw(c, pose, tint);
  }

  collector(c) {
    const { points, emitted, offset, radius } = this.shower;
    for (let i = emitted; i < points.length; i++) {
      const p = points[i];
      const { hue } = this.appearances.get(p.name);
      c.fillStyle = 'hsl(' + Math.round(hue) + ' 78% 65%)';
      c.fillRect(p.x - radius, p.y + offset - radius, 2 * radius, 2 * radius);
    }
  }

  idle(seconds) {
    const tick = Math.floor(seconds * 9);
    if (this.landscapeTick === tick || !this.run) return;
    this.landscapeTick = tick;
    this.back.landscapeTime = tick / 9;
    this.paint();
  }

  paint() {
    const c = this.ctx;
    const width = Math.min(1920, Math.max(1, Math.round(this.canvas.clientWidth * Math.max(1.5, devicePixelRatio))));
    if (width !== this.canvas.width) {
      this.canvas.width = width;
      this.canvas.height = Math.round((width * H) / W);
    }
    c.setTransform(width / W, 0, 0, this.canvas.height / H, 0, 0);
    const field = this.run?.field;
    const camera = this.camera;
    const view = camera.y;
    const scale = SCALE * camera.zoom;
    if (!field) {
      // A resumed or motion-free draw still ends on the station platform.
      const zoom = 2.25;
      c.save();
      c.scale(zoom, zoom);
      c.translate((W / zoom - W) / 2, 0);
      this.back.draw(c, FINISH + 100 - H / zoom, null, 1, H / zoom);
      c.restore();
      return;
    }
    c.save();
    c.beginPath();
    c.rect(0, 0, MAIN, H);
    c.clip();
    c.scale(scale, scale);
    c.translate(-camera.x, 0);
    this.back.draw(c, view, field, this.door || 0, VIEW / camera.zoom);
    const data = this.canvas.dataset;
    if (this.shower) {
      this.collector(c);
      data.visible = String(this.shower.names.length - this.entered);
      data.tick = String(this.shower.tick);
    } else {
      c.save();
      c.translate(0, -view);
      let visible = 0;
      for (const b of field.balls) {
        if (
          b.y + b.r < view ||
          b.y - b.r > view + VIEW / camera.zoom ||
          b.x + b.r < camera.x ||
          b.x - b.r > camera.x + W / camera.zoom
        )
          continue;
        visible++;
        this.ball(c, b);
      }
      for (const b of this.escaped) {
        const t = Math.max(0, (field.tick - 1 + this.blend - b.crossing) * STEP);
        this.ball(c, b, t);
      }
      c.restore();
      data.visible = String(visible);
      data.tick = String(field.tick);
    }
    c.restore();
    this.map.draw(c, field, view, this.appearances, this.labels, this.highlight ?? this.selected, camera);
    data.tracked = String(field.balls.length);
    const phase = gatePhase(field);
    data.shutter = phase < 0 ? 'idle' : phase < 1 ? 'armed' : 'open';
    data.passes = String(camera.passes);
    data.follow = camera.lock ? String(camera.lock.id) : '';
    data.camera = this.closeup ? 'finish' : camera.lock ? 'pinned' : 'leader';
    this.leaderName = !this.arrived || this.elapsed < 0.3 ? this.camera.mark(c, field, this.labels, this.blend) : null;
    this.onFrame?.();
    data.distance = String(Math.round(view));
    data.stage = String(this.stage + 1);
    data.bounces = String(field.bounces);
    data.emitted = String(this.shower ? this.shower.emitted : this.run.emitted);
    data.entered = String(this.entered);
  }
}
