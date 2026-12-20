import { W, FINISH, gate, courseFor, rail, moveArms, moveSlide } from './course.mjs';

export const STEP = 1 / 150;
export const GRAVITY = 1120;

export function ballBody(x, y, r, vx = 0, vy = 0, spin = 0) {
  // Thin plastic shells with the same wall thickness have mass proportional to surface area.
  return { x, y, r, vx, vy, spin, angle: 0, inverseMass: 1 / (r * r) };
}

export function fall(a, dt) {
  a.x += a.vx * dt;
  a.y += a.vy * dt + GRAVITY * dt * dt * 0.5;
  a.vy += GRAVITY * dt;
  a.angle += a.spin * dt;
}

// The normal points towards a. A fixed wall, pin or rail has zero inverse mass.
// I = 2mr²/3 for a hollow sphere. Sliding friction is capped by the normal impulse.
function resolve(a, b, nx, ny, depth, restitution, friction, wallX = 0, wallY = 0) {
  const ma = a.inverseMass,
    mb = b ? b.inverseMass : 0;
  const inv = 1 / (ma + mb);
  const push = depth * inv;
  a.x += nx * push * ma;
  a.y += ny * push * ma;
  if (b) {
    b.x -= nx * push * mb;
    b.y -= ny * push * mb;
  }
  const vx = a.vx - (b ? b.vx : wallX),
    vy = a.vy - (b ? b.vy : wallY);
  const approach = -(vx * nx + vy * ny);
  if (approach <= 0) return 0;
  // Suppress minute rebounds from resting contacts under gravity.
  const normal = approach * inv * (approach > 31 ? 1 + restitution : 1);
  const slide = vy * nx - vx * ny - a.spin * a.r - (b ? b.spin * b.r : 0);
  const limit = friction * normal;
  const tangent = Math.max(-limit, Math.min(limit, (-slide * inv) / 2.5));
  const ix = normal * nx - tangent * ny,
    iy = normal * ny + tangent * nx;
  a.vx += ix * ma;
  a.vy += iy * ma;
  a.spin -= (1.5 * tangent * ma) / a.r;
  if (b) {
    b.vx -= ix * mb;
    b.vy -= iy * mb;
    b.spin -= (1.5 * tangent * mb) / b.r;
  }
  return approach;
}

export function collide(a, b) {
  const dx = a.x - b.x,
    dy = a.y - b.y,
    gap = a.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= gap * gap) return 0;
  if (!d2) return resolve(a, b, 1, 0, gap, 0.78, 0.14);
  const d = Math.sqrt(d2);
  return resolve(a, b, dx / d, dy / d, gap - d, 0.78, 0.14);
}

function obstacle(a, x, y, r, restitution, friction, vx = 0, vy = 0) {
  const dx = a.x - x,
    dy = a.y - y,
    gap = a.r + r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= gap * gap) return 0;
  if (!d2) return resolve(a, null, 0, -1, gap, restitution, friction);
  const d = Math.sqrt(d2);
  return resolve(a, null, dx / d, dy / d, gap - d, restitution, friction, vx, vy);
}

export function hitRail(a, segment) {
  const { x, y, dx, dy, invLength2, r } = segment;
  const t = Math.max(0, Math.min(1, ((a.x - x) * dx + (a.y - y) * dy) * invLength2));
  const speed = segment.speed || 0;
  return obstacle(a, x + t * dx, y + t * dy, r, 0.46, 0.28, -speed * t * dy, speed * t * dx);
}

export function hitPin(a, pin) {
  return obstacle(a, pin.x, pin.y, pin.r, 0.73, 0.16);
}

export function hitWall(a) {
  if (a.x < a.r) return resolve(a, null, 1, 0, a.r - a.x, 0.74, 0.16);
  if (a.x > W - a.r) return resolve(a, null, -1, 0, a.x + a.r - W, 0.74, 0.16);
  return 0;
}

// Pre-index the fixed course, allowing for shells up to 16 world units in radius.
// The same insertion order on every pass keeps contact resolution deterministic.
const CELL = 64;
const COLS = Math.ceil(W / CELL);
const ROWS = Math.ceil((FINISH + 80) / CELL);
// Static cells are shared by all runs of one course. Keep moving parts in every cell in their travel envelope.
const indices = new WeakMap();
function indexCourse(course) {
  if (indices.has(course)) return indices.get(course);
  const bins = Array.from({ length: COLS * ROWS }, () => ({ pegs: [], ramps: [], mills: [], slides: [] }));
  function index(item, kind, padding) {
    const x2 = item.x2 ?? item.x,
      y2 = item.y2 ?? item.y;
    const left = Math.max(0, Math.floor((Math.min(item.x, x2) - padding) / CELL));
    const top = Math.max(0, Math.floor((Math.min(item.y, y2) - padding) / CELL));
    const right = Math.min(COLS - 1, Math.floor((Math.max(item.x, x2) + padding) / CELL));
    const bottom = Math.min(ROWS - 1, Math.floor((Math.max(item.y, y2) + padding) / CELL));
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) bins[y * COLS + x][kind].push(item);
  }
  for (const p of course.pegs) index(p, 'pegs', p.r + 16);
  for (const s of course.ramps) index(s, 'ramps', s.r + 16);
  index(gate, 'ramps', gate.r + 16);
  for (const m of course.mills) index(m, 'mills', m.r + 23);
  for (const s of course.slides) index(s, 'slides', s.r + Math.max(s.span, s.depth) + 16);
  indices.set(course, bins);
  return bins;
}

export class BallField {
  constructor(team = 1) {
    this.team = team;
    this.course = courseFor(team);
    this.bins = indexCourse(this.course);
    const { mills, pegs, slides } = this.course;
    this.slides = slides.map((s) => moveSlide(s, 0, {}));
    this.slideLight = new Float64Array(slides.length).fill(-1);
    this.lead = 0;
    this.bounces = 0;
    this.arms = mills.map((m) =>
      Array.from({ length: m.blades }, () => {
        const arm = rail(m.x, m.y, m.x + m.r, m.y, 6);
        arm.speed = m.speed;
        return arm;
      }),
    );
    this.balls = [];
    this.out = [];
    this.tick = 0;
    this.hit = null;
    this.pinLight = new Float64Array(pegs.length);
    this.pinLight.fill(-1);
    this.lastExit = -1;
    this.armedAt = 0;
    this.openAt = 0;
    this.armLight = new Float64Array(mills.length).fill(-1);
    this.links = new Int32Array(0);
    this.cells = new Int32Array(0);
  }

  impact(speed, kind, x) {
    if (speed < 96) return;
    this.bounces++;
    if (!this.hit || speed > this.hit.speed) this.hit = { speed, kind, x };
  }

  boundaries(a) {
    const v = hitWall(a);
    if (v) this.impact(v, 'wall', a.x);
    if (a.y < a.r) resolve(a, null, 0, 1, a.r - a.y, 0.4, 0.1);
    const bin = this.bins[Math.floor(a.y / CELL) * COLS + Math.floor(a.x / CELL)];
    for (const pin of bin.pegs) {
      const speed = hitPin(a, pin);
      if (speed > 80) {
        this.pinLight[pin.index] = this.tick * STEP;
        this.impact(speed, pin.bell ? 'bell' : 'pin', pin.x);
      }
    }
    for (const segment of bin.ramps) {
      if (segment === gate && this.openAt && this.tick >= this.openAt) continue;
      const speed = hitRail(a, segment);
      // This release is driven solely by the first contact. Every ball sees the same gate.
      if (segment === gate && speed && !this.armedAt) {
        this.armedAt = this.tick;
        this.openAt = this.tick + Math.round((this.balls.length === 1 ? 0.5 : 2.15) / STEP);
      }
      if (speed > 96) this.impact(speed, 'rail', a.x);
    }
    for (const item of bin.slides) {
      const b = this.slides[item.index];
      const speed = obstacle(a, b.x, b.y, b.r, 0.66, 0.18, b.vx, b.vy);
      if (speed > 80) {
        this.slideLight[item.index] = this.tick * STEP;
        this.impact(speed, 'bell', a.x);
      }
    }
    for (const m of bin.mills) {
      for (const arm of this.arms[m.index]) {
        const speed = hitRail(a, arm);
        if (speed > 80) {
          this.armLight[m.index] = this.tick * STEP;
          this.impact(speed, 'mill', m.x);
        }
      }
    }
  }

  // Store only nearby candidates for large entrance waves. The insertion
  // order stays stable so the same input also produces the same contacts.
  contacts(size) {
    const cols = Math.ceil(W / size) + 4;
    const rows = Math.ceil(FINISH / size) + 6;
    if (this.cells.length < cols * rows) {
      this.cells = new Int32Array(cols * rows).fill(-1);
    }
    if (!this.used || this.used.length < this.balls.length) this.used = new Int32Array(this.balls.length * 2);
    if (this.links.length < this.balls.length) this.links = new Int32Array(this.balls.length * 2);
    const { cells, links, balls } = this;
    // Only a few rows of a tall map are occupied at once.
    const used = this.used;
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      const cell = (Math.floor(a.y / size) + 2) * cols + Math.floor(a.x / size) + 2;
      for (let start = cell - cols - 1; start <= cell + cols - 1; start += cols) {
        for (let col = start; col <= start + 2; col++) {
          for (let j = cells[col]; j >= 0; j = links[j]) {
            const speed = collide(a, balls[j]);
            if (speed > 165) this.impact(speed, 'ball', a.x);
          }
        }
      }
      links[i] = cells[cell];
      cells[cell] = i;
      used[i] = cell;
    }
    for (let i = 0; i < balls.length; i++) cells[used[i]] = -1;
  }

  step() {
    this.tick++;
    this.out.length = 0;
    const { balls } = this;
    if (!balls.length) return;
    let size = 0,
      fastest = 0;
    for (const a of balls) {
      size = Math.max(size, a.r * 2);
      fastest = Math.max(fastest, (Math.abs(a.vx) + Math.abs(a.vy) + GRAVITY * STEP) / a.r);
    }
    // A tiny fast ball must not cross another ball or a bumper in a single step.
    const steps = Math.max(1, Math.ceil(fastest * STEP));
    for (let sub = 0; sub < steps; sub++) {
      const time = (this.tick - 1 + (sub + 1) / steps) * STEP;
      for (const m of this.course.mills) moveArms(m, time, this.arms[m.index]);
      for (const s of this.course.slides) moveSlide(s, time, this.slides[s.index]);
      for (const a of balls) {
        if (a.y > FINISH - 80) a.beforeLine = a.y;
        fall(a, STEP / steps);
      }
      for (let pass = 0; pass < 4; pass++) {
        this.contacts(size);
        for (const a of balls) this.boundaries(a);
      }
      for (let i = balls.length - 1; i >= 0; i--) {
        const a = balls[i];
        if (a.y > this.lead) this.lead = a.y;
        if (a.y - a.r < FINISH) continue;
        // Two shells can clear the line in one solver step. Keep the order of crossing,
        // interpolating the trailing edge instead of using the reverse array traversal.
        const portion = (FINISH + a.r - a.beforeLine) / (a.y - a.beforeLine);
        a.crossing = this.tick - 1 + (sub + portion) / steps;
        a.gate = this.team - 1;
        this.lastExit = this.tick * STEP;
        this.out.push(a);
        balls.splice(i, 1);
      }
    }
    if (this.out.length > 1) this.out.sort((a, b) => a.crossing - b.crossing || a.id - b.id);
  }
}
