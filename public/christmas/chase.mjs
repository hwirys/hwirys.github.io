import { HATCH, W, FINISH, gate } from './course.mjs';
import { STEP } from './physics.mjs';
import { VIEW, SCALE, MAIN } from './race-map.mjs';

const clip = (v, max = 1) => Math.min(max, Math.max(0, v));
export function gatePhase(field) {
  if (!field.armedAt) return -1;
  return clip((field.tick - field.armedAt) / (field.openAt - field.armedAt));
}

export function locate(balls, labels, lock) {
  if (!lock) return null;
  let first;
  for (const b of balls) {
    if (labels[b.token] !== lock.name) continue;
    first ??= b;
    if (b.token === lock.token) return b;
  }
  return first ?? null;
}

// Draw the ring and marble at the same point between two physics samples.
export function renderPose(b, t) {
  if (b.prevX === undefined || t === 1) return b;
  return {
    x: b.prevX + (b.x - b.prevX) * t,
    y: b.prevY + (b.y - b.prevY) * t,
    angle: b.prevAngle + (b.angle - b.prevAngle) * t,
    r: b.r,
  };
}

// Camera coordinates are independent from the runner assigned to the signed ticket.
// A pin follows one particular shell, even when its author has several of the same colour.
export class Chase {
  constructor() {
    this.leader = null;
    this.lock = null;
    this.x = 0;
    this.y = 0;
    this.zoom = 1;
    this.passes = 0;
    this.change = -100;
    this.contender = null;
    this.place = 0;
  }
  frame(field, snap = false) {
    const { balls, tick } = field;
    let leader = field.out[0] ?? balls[0];
    if (!leader) return;
    let place = 1;
    const target = this.lock;
    if (!field.out.length) {
      for (const b of balls) {
        if (b.y > leader.y) leader = b;
        if (target && b.y > target.y) place++;
      }
    }
    this.place = target ? place : 1;
    this.leader = leader;
    const armed = gatePhase(field);
    if (!this.contender || leader.y < 490) this.contender = leader;
    if (
      leader !== this.contender &&
      leader.y > this.contender.y + 15 &&
      (tick - this.change) * STEP > 0.39 &&
      (armed < 0 || armed === 1) &&
      leader.y < FINISH - 115
    ) {
      this.passes++;
      this.change = tick;
      this.contender = leader;
    }
    const focus = target ?? leader;
    const last = clip((focus.y - gate.y + 360) / 340);
    const finish = clip((focus.y - FINISH + 364) / 326);
    const near = clip((field.lead - HATCH.y - 132) / 300);
    const scale = target ? 1.61 : 1 + 0.038 * near + last * 0.22 + finish * 1.04;
    this.zoom += (scale - this.zoom) * (snap ? 1 : 0.045);
    const w = W / this.zoom,
      h = VIEW / this.zoom;
    // The normal shot stays almost full-width. Keep the camera from following every
    // small rebound upwards, especially while several marbles trade places on a ramp.
    const cx = target ? focus.x : W / 2 + (focus.x - W / 2) * 0.1;
    const cy = target ? focus.y : Math.max(field.lead - 22, focus.y);
    const left = clip(cx - w / 2, W - w);
    const bottom = FINISH + 104 - h;
    const top = clip(cy - h * (target ? 0.48 : 0.55 + finish * 0.13), bottom);
    const damping = snap ? 1 : target ? 0.124 : 0.069;
    this.x += (left - this.x) * damping;
    this.y += (top - this.y) * damping;
    this.x = clip(Math.min(focus.x - 0.065 * w, Math.max(this.x, focus.x - 0.935 * w)), W - w);
    this.y = clip(Math.min(focus.y - 0.145 * h, Math.max(this.y, focus.y - 0.792 * h)), bottom);
  }
  mark(c, field, labels, blend) {
    const focus = this.lock ?? this.leader;
    if (!focus || (!this.lock && field.lead < 465)) return;
    if (!this.lock && gatePhase(field) >= 0 && gatePhase(field) < 1) return;
    const scale = SCALE * this.zoom;
    const pose = renderPose(focus, blend);
    const x = (pose.x - this.x) * scale;
    const y = (pose.y - this.y) * scale;
    const r = Math.max(11, focus.r * scale + 4.4);
    const color = this.lock ? '#85fff0' : '#ffdf73';
    c.save();
    c.beginPath();
    c.arc(x, y, r, 0, 2 * Math.PI);
    c.lineWidth = 5.4;
    c.strokeStyle = '#090e24ed';
    c.stroke();
    c.lineWidth = 2.55;
    c.strokeStyle = color;
    c.stroke();
    if (this.lock) {
      const label = Array.from(labels[focus.token]);
      const name = label.length > 10 ? label.slice(0, 9).join('') + '…' : label.join('');
      c.font = '760 20px Pretendard, sans-serif';
      const w = Math.min(242, c.measureText(name).width + 24);
      const dx = clip(x - w / 2 - 6, MAIN - w - 12) + 6;
      const dy = y < r + 53 ? y + r + 9 : y - r - 43;
      c.fillStyle = '#0b172dee';
      c.fillRect(dx, dy, w, 34);
      c.fillStyle = color;
      c.fillRect(dx, dy + 32, w, 2);
      c.fillStyle = '#fffaf1';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(name, dx + w / 2, dy + 17, w - 12);
    }
    c.restore();
    // Only the shell that actually received a yellow ring may light up its owner's row.
    return this.lock ? null : labels[focus.token];
  }
}
