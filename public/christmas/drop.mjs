import { BallField, ballBody, STEP, GRAVITY } from './physics.mjs';
import { HATCH, stages, FINISH } from './course.mjs';

export const MAX_VISIBLE = 320;

export function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(values, random) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

export function entranceOrder(entries, seed) {
  return shuffle(
    entries.map(([name]) => name),
    randomFrom(seed),
  );
}

// A single magazine, not a recurring particle emitter. Each visible shell has a unique ticket
// for the entire trip. The staggered starting grid leaves space for shell-to-shell contacts.
export class Drop {
  constructor(seed, count, team = 1) {
    const random = randomFrom(seed);
    const field = (this.field = new BallField(team));
    const n = Math.min(MAX_VISIBLE, count);
    const cols = Math.ceil(Math.sqrt(n * 2.6));
    const rows = Math.ceil(n / cols);
    const pitch = Math.min((HATCH.width - 18) / cols, (HATCH.height - 7) / rows);
    const r = Math.min(n <= 36 ? 12.4 : 10.6, (pitch - 1.9) / 2);
    const spacing = r * 2 + 1.9;
    this.emitted = n;
    this.team = team;
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols);
      const countInRow = Math.min(cols, n - row * cols);
      const offset = (i % cols) - (countInRow - 1) / 2 + (row % 2 ? -0.19 : 0.19);
      const x = HATCH.x + offset * spacing + (random() - 0.5) * 1.1;
      const y = HATCH.y - r - 1 - row * spacing * 0.94 - random();
      const a = ballBody(x, y, r, (random() - 0.5) * 53, random() * 9, (random() - 0.5) * 2);
      a.angle = random() * Math.PI * 2;
      a.id = i + 1;
      a.token = i;
      field.balls.push(a);
    }
  }

  step() {
    this.field.step();
  }
}

// In a very large field each author passes the same intake once. From the collector down,
// use only a bounded sample of real tickets, so a million comments never allocates a million bodies.
export class Entrance {
  constructor(names) {
    this.names = names;
    this.emitted = 0;
    this.tick = 0;
    const columns = Math.ceil(Math.sqrt(names.length * 2.48));
    const rows = Math.ceil(names.length / columns);
    const pitch = Math.min((HATCH.width - 8) / columns, (HATCH.height - 8) / rows);
    this.radius = pitch * 0.455;
    this.points = names.map((name, i) => ({
      x: HATCH.x + ((i % columns) - (columns - 1) / 2) * pitch,
      y: HATCH.y - (Math.floor(i / columns) + 0.5) * pitch,
      name,
    }));
    this.offset = 0;
  }

  get finished() {
    return this.emitted === this.names.length;
  }

  step() {
    this.tick++;
    this.offset = GRAVITY * 0.5 * (this.tick * STEP) ** 2;
    while (!this.finished && this.points[this.emitted].y + this.offset >= HATCH.y) this.emitted++;
  }
}

// Each token uses one real ticket. Include everyone once where there is room, then
// fill the remaining positions proportionally without expanding millions of tickets.
export function tokenNames(entries, seed, winner, slot) {
  const random = randomFrom(seed);
  const allotted = shuffle(entries.slice(), random);
  if (winner) {
    const i = allotted.findIndex(([name]) => name === winner);
    [allotted[0], allotted[i]] = [allotted[i], allotted[0]];
  }
  const tokens = allotted.slice(0, MAX_VISIBLE).map(([name]) => name);
  if (tokens.length < MAX_VISIBLE) {
    const weights = allotted.map(([, count]) => count - 1);
    let total = weights.reduce((a, b) => a + b, 0);
    while (total > 0 && tokens.length < MAX_VISIBLE) {
      let ticket = Math.floor(random() * total);
      let i = 0;
      while (ticket >= weights[i]) ticket -= weights[i++];
      tokens.push(allotted[i][0]);
      weights[i]--;
      total--;
    }
  }
  // Mix the duplicate tickets as well, so a weighted author does not fill the last rows.
  shuffle(tokens, random);
  if (winner) {
    const first = tokens.indexOf(winner);
    [tokens[first], tokens[slot]] = [tokens[slot], tokens[first]];
  }
  return tokens;
}

// The signed ticket already exists. Assign its paint to the first shell through the bell,
// then replay the same contacts. There is no steering force and no second release.
function* contacts(seed, count, team) {
  const run = new Drop(seed, count, team);
  const field = run.field;
  const splits = [0];
  let close = 0;
  while (field.tick < 70 / STEP) {
    run.step();
    if (field.tick % 12 === 0) yield;
    if (field.lead >= stages[splits.length]?.y) splits.push(field.tick);
    if (!close && field.lead >= FINISH - 91) close = field.tick;
    if (field.out.length) {
      const a = field.out[0];
      splits.push(field.armedAt, field.openAt, close, field.tick);
      return { seed, id: a.id, slot: a.token, end: field.tick, bounces: field.bounces, splits };
    }
  }
  throw Error('공이 출구에 닿지 않아 확정된 결과를 바로 표시해요.');
}

export function planDrop(seed, count, team) {
  const path = contacts(seed, count, team);
  let step = path.next();
  while (!step.done) step = path.next();
  return step.value;
}

// Long courses can take several frames to plan on a phone. Yield between fixed
// physics steps so that the start button and browser controls stay responsive.
export async function prepareDrop(seed, count, team) {
  const path = contacts(seed, count, team);
  let start = performance.now();
  while (true) {
    const step = path.next();
    if (step.done) return step.value;
    if (performance.now() - start < 13) continue;
    if (globalThis.scheduler?.yield) await globalThis.scheduler.yield();
    else await new Promise((resolve) => setTimeout(resolve, 0));
    start = performance.now();
  }
}

// Within a team, give adjacent authors visibly different hues as well as separate motifs.
// Sort before assigning to keep the same palette on every replay.
const enamelHues = [326, 23, 248, 132, 193, 4, 158, 210, 273, 43, 350, 176];
export function appearances(entries) {
  const book = new Map(),
    used = new Set();
  const lanes = new Map();
  const sorted = entries.slice().sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [name, , team] of sorted) lanes.set(team, (lanes.get(team) ?? 0) + 1);
  const palette = new Map();
  for (const [name, , team] of sorted) {
    let value = 0x811c9dc5;
    for (const ch of name) value = Math.imul(value ^ ch.codePointAt(0), 16777619);
    const random = randomFrom(value);
    let key = Math.floor(random() * 17280);
    while (used.has(key)) key = (key + 1741) % 17280;
    used.add(key);
    let hue = enamelHues[key % 12] + (Math.floor((key % 360) / 12) - 15) / 3;
    if (lanes.get(team) <= 12) {
      const index = palette.get(team) ?? 0;
      palette.set(team, index + 1);
      hue = ((index * 360) / lanes.get(team) + [4, 4, 182, 42][team ?? 0]) % 360;
    }
    const pattern = Math.floor(key / 360) % 8,
      shade = Math.floor(key / 2880);
    const letters = Array.from(name);
    const label = letters.length > 5 ? letters.slice(0, 4).join('') + '…' : name;
    book.set(name, { key, hue, pattern, shade, label });
  }
  return book;
}
