import { FINISH, H, HATCH, W, gate, stages, millAngle, courseFor } from './course.mjs';
import { STEP } from './physics.mjs';
import { circle, layer } from './ornament.mjs';
import { panorama, flagman, lastTrain } from './scenery.mjs';

const ink = '#100f24',
  gold = '#efa653',
  ivory = '#fff5cc';
const tau = Math.PI * 2;
const tileHeight = 660;
const styles = {
  timber: ['#66333b', '#b8593b', '#e48949', '#ffe393'],
  roof: ['#752a3c', '#b33938', '#f35a41', '#ffdab2'],
  brass: ['#55303c', '#ad5429', '#d4833c', '#ffe18d'],
  snow: ['#25466b', '#447b98', '#8bcad7', '#edfffb'],
  ice: ['#244977', '#327ba6', '#6ed6df', '#e4fcff'],
  crystal: ['#413675', '#695ba5', '#9995e9', '#dbe2ff'],
  box: ['#4d3544', '#8b4939', '#ca8152', '#ffdc86'],
};

function path(c, x, y, x2, y2) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x2, y2);
}
function pen(c, color, width) {
  c.lineWidth = width;
  c.strokeStyle = color;
  c.stroke();
}
function beam(c, x, y, x2, y2, tone, size) {
  path(c, x, y, x2, y2);
  pen(c, tone, size);
}
function bolt(c, x, y, r) {
  circle(c, x, y, r, ink);
  circle(c, x, y, r * 0.78, '#eb9c50');
  circle(c, x, y - r * 0.19, r * 0.54, '#fff1ac');
  circle(c, x, y, r * 0.24, '#7d3731');
}

function bridge(c, { points, kind }) {
  const [edge, base, mid, lit] = styles[kind];
  const ice = ['snow', 'ice', 'crystal'].includes(kind);
  const red = kind === 'roof';
  const rail = new Path2D();
  for (const [x, y] of points) rail.lineTo(x, y);
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  // The top edge sits on the collision surface. The wood and its cast shadow hang below.
  function strip(offset, size, color) {
    c.save();
    c.translate(0, offset);
    c.strokeStyle = color;
    c.lineWidth = size;
    c.stroke(rail);
    c.restore();
  }
  strip(6, 16, '#09132d70');
  strip(2, 18, '#0f1b35');
  strip(3, 13, edge);
  strip(0, 13, base);
  strip(0, 8, red ? '#d6493d' : mid);
  c.lineCap = 'butt';
  if (red) {
    c.setLineDash([11, 26]);
    strip(0, 9, '#ffdaa2');
  } else if (ice) {
    c.setLineDash([9, 44, 3, 59]);
    strip(0, 7, '#e0f5f6a0');
  }
  c.setLineDash([]);
  c.lineCap = 'round';
  strip(-4, ice ? 5 : 3.5, ice ? '#efffff' : lit);
  c.restore();
  for (const [x, y] of [points[0], points.at(-1)]) {
    circle(c, x, y + 1, 6.4, '#14203b');
    circle(c, x, y, 4.1, ice ? '#92c3d4' : '#ffbd77');
    c.fillStyle = '#343251';
    c.fillRect(x - 2, y - 1, 4, 2);
  }
}

function bumper(c, x, y, r, bell) {
  c.save();
  c.translate(x, y);
  circle(c, 0, 3, r + 1.5, '#0e1a338e');
  circle(c, 0, 0, r + 1, ink);
  circle(c, 0, 0, r, bell ? '#b65a2e' : '#536484');
  circle(c, 0, -1, r - 1, bell ? '#ffd478' : '#c0d5ea');
  circle(c, 0, 0, r - 3, bell ? '#f5a647' : '#8da6c2');
  c.fillStyle = bell ? '#fff0af' : '#e5f5fc';
  c.fillRect(-r * 0.53, -r * 0.6, r * 0.58, r * 0.34);
  c.restore();
}

function dial(c, x, y, r) {
  c.save();
  c.translate(x, y);
  circle(c, 0, 0, r, '#070c20a0');
  c.beginPath();
  c.arc(0, 0, r, 0, tau);
  pen(c, '#be936d9c', 2);
  for (let i = 0; i < 24; i++) {
    beam(c, 0, r - 3, 0, r - (i % 3 ? 6 : 12), '#e8b87986', i % 3 ? 1.6 : 3);
    c.rotate(tau / 24);
  }
  c.restore();
}

function fan(c, m, time, lit) {
  c.save();
  c.translate(m.x, m.y);
  c.rotate(millAngle(m, time));
  c.lineCap = 'round';
  const brass = m.blades === 4;
  for (let i = 0; i < m.blades; i++) {
    path(c, 0, 0, m.r, 0);
    pen(c, ink, 15);
    pen(c, lit ? ivory : brass ? '#ffc36b' : '#c9eeec', 12);
    pen(c, brass ? '#965136' : '#2e7085', 7);
    c.setLineDash([5, 9]);
    pen(c, brass ? '#ef9344' : '#79c2c9', 6);
    c.setLineDash([]);
    bolt(c, m.r, 0, 6);
    c.rotate(tau / m.blades);
  }
  circle(c, 0, 0, 16, ink);
  circle(c, 0, 0, 14, lit ? ivory : gold);
  circle(c, 0, 0, 11, '#b03332');
  bolt(c, 0, 0, 6);
  c.restore();
}

function sliderGuide(c, item) {
  const { x, y, span, depth } = item;
  c.beginPath();
  for (let i = -20; i <= 20; i++) {
    const a = i / 20;
    c.lineTo(x + span * a, y - depth * a * a);
  }
  pen(c, ink, 6);
  pen(c, '#875d48', 2.4);
  for (const d of [-1, 1]) bolt(c, x + span * d, y - depth, 6);
}

function movingBell(c, b, lit) {
  const { r, x, y } = b;
  c.save();
  c.translate(x, y);
  circle(c, 0, 4, r + 1, '#1113289e');
  circle(c, 0, 0, r + 1, ink);
  circle(c, 0, 0, r - 1, lit ? '#fffddc' : '#ffcf71');
  circle(c, 0, -1, r - 4, '#a93231');
  c.rotate(-b.vx * 0.00097);
  c.scale(r / 25, r / 25);
  c.fillStyle = lit ? '#fffce4' : '#ffcb52';
  c.beginPath();
  c.moveTo(-12, 6);
  c.quadraticCurveTo(-8, 3, -8, -4);
  c.arc(0, -4, 8, Math.PI, tau);
  c.quadraticCurveTo(8, 3, 12, 6);
  c.closePath();
  c.fill();
  c.fillRect(-12, 6, 24, 2);
  circle(c, 0, 11, 3, '#ffbc52');
  circle(c, 0, -13, 2.7, '#ffcb52');
  beam(c, -5, -4, -4, -7, ivory, 3);
  c.restore();
}

function bay(c) {
  c.save();
  c.fillStyle = '#142243';
  c.fillRect(284, 14, 392, 162);
  c.fillStyle = '#1f3655';
  c.fillRect(294, 21, 372, 146);
  c.fillStyle = '#142a46';
  c.fillRect(294, 21, 372, 7);
  // Snow has settled in uneven ridges on the box above the gate.
  c.fillStyle = '#20304c';
  c.fillRect(274, 6, 412, 19);
  c.fillStyle = '#8b4954';
  c.fillRect(278, 9, 404, 12);
  c.fillStyle = '#de5550';
  c.fillRect(278, 10, 404, 7);
  c.fillStyle = '#80aec3';
  c.fillRect(276, 6, 408, 8);
  c.fillStyle = '#f0f5ef';
  c.fillRect(276, 5, 408, 6);
  for (const [x, w] of [
    [280, 49],
    [351, 24],
    [471, 63],
    [550, 30],
    [609, 54],
  ]) {
    c.fillRect(x, 2, w, 5);
    c.fillRect(x + 3, 9, 4, 6);
    c.fillRect(x + 8, 9, w - 9, 4);
  }
  c.restore();
}

function arch(c, y, i) {
  const { accent } = stages[i];
  // Section borders are recessed into the wood. The space in front remains playable.
  for (const d of [1, -1]) {
    c.save();
    c.translate(d > 0 ? 0 : W, y);
    c.scale(d, 1);
    c.fillStyle = ink;
    c.fillRect(0, -12, 126, 24);
    c.fillStyle = accent;
    c.fillRect(0, -9, 119, 3);
    c.fillRect(0, 6, 119, 3);
    for (let px = 9; px < 105; px += 15) c.fillRect(px, -2, 5, 4);
    c.restore();
  }
}

function finish(c, cat) {
  c.save();
  c.translate(W / 2, FINISH);
  c.fillStyle = '#0d1020';
  c.fillRect(-50, -6, 100, 56);
  for (let j = 0; j < 2; j++)
    for (let k = -8; k < 8; k++) {
      c.fillStyle = (j + k) % 2 ? '#192139' : '#fff6df';
      c.fillRect(k * 6, j * 6, 6, 6);
    }
  for (const side of [-1, 1]) {
    c.save();
    c.scale(side, 1);
    c.fillStyle = '#7d3336';
    c.fillRect(53, -9, 135, 24);
    c.fillStyle = '#ad403c';
    c.fillRect(53, -9, 135, 14);
    c.fillStyle = '#ffce89';
    c.fillRect(53, -11, 136, 3);
    c.fillStyle = ink;
    c.fillRect(52, 12, 136, 4);

    c.restore();
  }
  c.imageSmoothingEnabled = false;
  c.drawImage(cat, 66, -89, 112, 80);
  c.font = '700 21px Galmuri, sans-serif';
  c.textAlign = 'center';
  c.fillStyle = ivory;
  c.fillText('도착', -113, -24);
  c.restore();
}

function staticLayer(course, index, cat) {
  const top = tileHeight * index,
    bottom = top + tileHeight;
  const c = layer(W, tileHeight, 1.5);
  c.translate(0, -top);
  if (!index) bay(c);
  for (let i = 1; i < stages.length; i++) {
    const y = stages[i].y;
    if (y >= top - 22 && y < bottom + 22) arch(c, y, i);
  }
  if (bottom >= FINISH - 130) finish(c, cat);
  for (const m of course.mills) if (m.y - m.r - 10 < bottom && m.y + m.r + 10 > top) dial(c, m.x, m.y, m.r + 6);
  for (const s of course.slides) if (s.y - s.depth - 20 < bottom && s.y + 20 > top) sliderGuide(c, s);
  for (const r of course.tracks) if (r.y - 12 < bottom && r.y2 + 23 > top) bridge(c, r);
  for (const p of course.pegs) {
    if (p.y + 26 >= top && p.y - 20 < bottom) bumper(c, p.x, p.y, p.r, p.bell);
  }
  return c.canvas;
}

function shutter(c, field) {
  const t = field.tick,
    y = gate.y;
  const held = field.armedAt > 0;
  const phase = held ? (t - field.armedAt) / (field.openAt - field.armedAt) : -1;
  const lift = held ? Math.max(0, Math.min(1, (t - field.openAt) * STEP * 10)) : 0;
  c.save();
  c.translate(W / 2, y);
  c.lineCap = 'round';
  for (const d of [-1, 1]) {
    c.save();
    c.scale(d, 1);
    path(c, 148, 0, 239, 0);
    pen(c, ink, 35);
    pen(c, gold, 29);
    pen(c, '#281930', 25);
    for (let i = 0; i < 3; i++) {
      const x = 160 + i * 33,
        on = phase >= (2 - i) / 3;
      const color = lift ? '#68ffb6' : '#ff5131';
      if (on) circle(c, x, 0, 15, color + '44');
      circle(c, x, 0, 10, on ? color : '#4c3041');
      if (on) circle(c, x - 2, -3, 4, ivory);
    }
    c.restore();
  }
  if (lift < 1) {
    c.scale(1, 1 - lift);
    path(c, -128, 0, 128, 0);
    pen(c, ink, 17);
    pen(c, ivory, 12);
    c.lineCap = 'butt';
    for (let x = -126; x < 125; x += 24) beam(c, x, -4, x + 8, 4, '#d73938', 10);
    for (const x of [-128, 128]) bolt(c, x, 0, 7);
  }
  c.restore();
}

export class Playfield {
  tiles = new Map();

  tile(index) {
    if (!this.tiles.has(index)) {
      if (this.tiles.size >= 3) this.tiles.delete(this.tiles.keys().next().value);
      this.tiles.set(index, staticLayer(this.course, index, this.cat));
    }
    return this.tiles.get(index);
  }

  draw(c, y, field, door, height = H) {
    const course = field?.course ?? courseFor(1);
    if (course !== this.course) {
      this.course = course;
      this.tiles.clear();
    }
    this.bg ??= panorama();
    this.cat ??= flagman();
    c.save();
    c.translate(0, -y);
    c.imageSmoothingEnabled = false;
    c.drawImage(this.bg, 0, 0, W, this.bg.height * 3);
    if (y < 390 && field) lastTrain(c, (this.landscapeTime ?? 0) + field.tick * STEP);
    c.imageSmoothingEnabled = true;
    for (let i = Math.floor(y / tileHeight); i * tileHeight < y + height; i++) {
      c.drawImage(this.tile(i), 0, i * tileHeight, W, tileHeight + 0.5);
    }
    if (!field) {
      c.restore();
      return;
    }
    const now = field.tick * STEP;
    if (y < HATCH.y + 22 && door < 1) {
      c.lineCap = 'round';
      for (const side of [-1, 1]) {
        const x = HATCH.x + side * (HATCH.width / 2 + 4);
        const end = HATCH.x + side * door * (HATCH.width / 2 + 4);
        path(c, x, HATCH.y + 6, end, HATCH.y + 6);
        pen(c, ink, 17);
        pen(c, gold, 13);
        pen(c, '#c04034', 8);
        bolt(c, end, HATCH.y + 6, 7);
      }
    }
    const bottom = y + height;
    if (y < gate.y + 65 && bottom > gate.y - 48) shutter(c, field);
    for (const m of course.mills) {
      if (m.y + m.r + 13 < y || m.y - m.r - 13 > bottom) continue;
      fan(c, m, now, now - field.armLight[m.index] < 0.093);
    }
    for (const s of course.slides) {
      const b = field.slides[s.index];
      if (b.y + b.r + 5 >= y && b.y - b.r - 5 <= bottom) movingBell(c, b, now - field.slideLight[s.index] < 0.115);
    }
    for (const p of course.pegs) {
      const age = now - field.pinLight[p.index];
      if (age < 0 || age > 0.15 || p.y < y - 40 || p.y > bottom + 40) continue;
      c.globalAlpha = (1 - age / 0.15) * 0.82;
      circle(c, p.x, p.y, p.r + 1, '#fff7ba');
      if (p.bell) {
        c.beginPath();
        c.arc(p.x, p.y, p.r + 2 + age * 96, 0, tau);
        pen(c, '#ffe595', 2);
      }
    }
    c.restore();
  }
}
