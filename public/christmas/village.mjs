import { randomFrom } from './drop.mjs';

// The village is drawn on a low-resolution grid, then enlarged with nearest-neighbour sampling.
// These helpers use integer scanlines, including diagonals, so outlines don't blur at the corners.
export function block(c, x, y, w, h, color) {
  c.fillStyle = color;
  c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}
export function stitch(c, x, y, x2, y2, ink, width = 1) {
  const steps = Math.max(Math.abs(x2 - x), Math.abs(y2 - y), 1);
  for (let i = 0; i <= steps; i++) block(c, x + ((x2 - x) * i) / steps, y + ((y2 - y) * i) / steps, width, width, ink);
}

export function disk(c, x, y, r, color) {
  for (let j = -r; j <= r; j++) {
    const w = Math.round(Math.sqrt(r * r - j * j));
    block(c, x - w, y + j, w * 2 + 1, 1, color);
  }
}
export function sparkle(c, x, y, col, size = 1) {
  block(c, x - size, y, size * 2 + 1, 1, col);
  block(c, x, y - size, 1, size * 2 + 1, col);
  block(c, x, y, 1, 1, '#fff7d3');
}

export function paintSky(c, w, h, seed) {
  const rand = randomFrom(seed);
  const shades = [
    '#0d122d',
    '#101936',
    '#14203f',
    '#192749',
    '#213059',
    '#293a65',
    '#364775',
    '#52557e',
    '#765f86',
    '#a46e87',
    '#d88787',
    '#ffc79c',
  ];
  for (let i = 0; i < shades.length; i++) {
    const top = Math.floor((h * i) / shades.length);
    block(c, 0, top, w, h - top, shades[i]);
    for (let j = 0; j < w * 0.75; j++) {
      const x = rand() * w;
      block(c, x, top - 1 - rand() * 2, 1, 1, shades[i]);
    }
  }
  for (let n = 0; n < (w * h) / 150; n++) {
    const x = rand() * w,
      y = rand() * h;
    if (n % 21 === 0) sparkle(c, x, y, '#ffc883', (n % 2) + 1);
    else block(c, x, y, 1, 1, ['#8fa3cb', '#647bb2', '#b5dffb', '#ffe9bb'][n % 4]);
  }
  for (let i = 0; i < 26; i++) {
    const x = rand() * w,
      y = h * (0.36 + rand() * 0.55);
    const k = Math.floor(rand() * 5);
    for (let j = 0; j <= k; j++) block(c, x - j * 4, y + j, 18 + rand() * 31, 1, '#d7a6bc22');
  }
}

export function mountain(c, x, y, r, h, dark, light, snow) {
  for (let i = 0; i < h; i++) {
    const w = Math.floor((i * r) / h);
    const edge = Math.round(w * 0.45 * Math.sin(x * 0.6));
    const stripe = Math.round(Math.sin(0.7 * i) * 1.9);
    block(c, x - w, y + i, 2 * w + 1, 1, dark);
    block(c, x - w, y + i, w + edge + 1, 1, light);
    if (i < h * 0.25) block(c, x - w, y + i, w * 2 + 1, 1, snow);
    else if (i < h * 0.43) {
      for (let j = -2; j <= 2; j++) {
        const a = Math.max(0, Math.floor((h * 0.4 - i) * 0.38 + stripe + j));
        block(c, x + w * j * 0.41 - a / 2, y + i, a, 1, snow);
      }
    }
    if (i > h * 0.3 && i < h * 0.75) block(c, x + edge * 0.4 + stripe, y + i, w * 0.12, 1, dark);
  }
}

const spruce = ['#0c1b33', '#13364b', '#1d5965', '#6a99b1', '#b4dbed', '#e9f9ff'];
export function pine(c, x, base, height, seed, colors = spruce, baubles = false) {
  const rand = randomFrom(seed);
  const [edge, shade, branch, blue, snow, white] = colors;
  block(c, x - 1, base - height * 0.36, 3, height * 0.36, edge);
  block(c, x, base - height * 0.28, 1, height * 0.26, '#65424b');
  const tiers = height < 37 ? 3 : 5;
  for (let j = tiers - 1; j >= 0; j--) {
    const y = base - height + 1 + (j * height * 0.66) / tiers;
    const h = Math.floor(height * (0.93 / tiers + 0.052) + j * height * 0.022);
    const w = Math.floor(h * (0.5 + j * 0.033));
    for (let i = 0; i < h; i++) {
      const half = Math.floor((i * w) / h);
      const sway = i > h * 0.5 ? Math.floor(rand() * 1.6) : 0;
      const tip = i > h * 0.85;
      block(c, x - half - sway, y + i, half * 2 + 1 + sway * 2, 1, edge);
      if (i > 2 && !tip) {
        block(c, x - half + 1, y + i, half * 2 - 1, 1, shade);
        block(c, x - half + 1, y + i, Math.max(1, half * 0.83), 1, branch);
      }
      if (i < h * 0.61) {
        block(c, x - half, y + i, half * 2 + 1, 1, blue);
        block(c, x - half, y + i, 1 + half * 1.4, 1, snow);
        if (i < h * 0.4) block(c, x - half, y + i, half + 1, 1, white);
      } else if (i < h * 0.77) {
        block(c, x - half - 1, y + i, 2, 1, snow);
        block(c, x + half - 1, y + i, 2, 1, blue);
        block(c, x + Math.floor(rand() * 3) - 2, y + i, 2, 1, blue);
      }
    }
    if (baubles) {
      for (let i = -1; i <= 1; i++) {
        const px = x + i * w * 0.64 + (rand() - 0.5) * 2,
          py = y + h * (i ? 0.8 : 0.88);
        block(c, px - 1, py - 1, 3, 3, '#ffbe4d55');
        block(c, px, py, 1, 1, ['#ffcc61', '#ff7062', '#fff6a0', '#8af2ce'][(i + j * 2 + 1) % 4]);
      }
    }
  }
  if (baubles) sparkle(c, x, base - height, '#ffcc62', 2);
}

function windowLight(c, x, y, w, h, lit) {
  block(c, x - 1, y - 1, w + 2, h + 2, '#17243d');
  block(c, x, y, w, h, lit ? '#ff9b47' : '#46638b');
  block(c, x, y + 1, w, h - 2, lit ? '#ffdf7f' : '#6484a6');
  block(c, x + Math.floor(w / 2), y, 1, h, '#624054');
  if (h > 4) block(c, x, y + 2, w, 1, '#794453');
  block(c, x - 1, y + h, w + 3, 1, '#bfdbea');
}

export function lodge(c, x, bottom, size, seed, roof = '#a03143') {
  const rand = randomFrom(seed);
  const w = Math.round(size * 0.58),
    h = Math.round(size * 0.55),
    side = Math.round(size * 0.56);
  const y = bottom - h,
    peak = y - Math.round(size * 0.49);
  block(c, x - w, y, w * 2 + side, h, '#1a1c35');
  for (let i = 0; i < h - 1; i++) {
    block(c, x - w + 1, y + i, w * 2 - 1, 1, i % 4 ? '#8c4a49' : '#673746');
    block(c, x + w + 1, y + i, side - 2, 1, i % 4 ? '#562d40' : '#372039');
  }
  for (const sign of [-1, 1]) {
    block(c, x + sign * (w - 3), y, 2, h, '#39263a');
    windowLight(c, x + w * sign * 0.55 - 2, y + h * 0.36, 5, 7, rand() > 0.1);
  }
  windowLight(c, x + w + side * 0.44 - 2, y + h * 0.38, 5, 6, rand() > 0.3);
  block(c, x - 3, bottom - 11, 7, 11, '#382b39');
  block(c, x - 2, bottom - 10, 5, 10, '#245363');
  block(c, x - 1, bottom - 9, 3, 4, '#ffb553');
  block(c, x + 1, bottom - 4, 1, 1, '#ffdd7e');
  block(c, x - w - 2, bottom - 1, w * 2 + side + 5, 2, '#6896b5');
  block(c, x - w - 3, bottom - 2, w + 1, 2, '#bddae9');
  block(c, x + 2, bottom - 2, w + side + 2, 1, '#e4f3fa');
  const roofH = y - peak;
  for (let i = 0; i <= roofH; i++) {
    const a = Math.floor((w * i) / roofH);
    block(c, x - a, peak + i, a * 2 + 1, 1, i % 3 ? '#854549' : '#683944');
    block(c, x + a, peak + i, side + 2, 1, roof);
    if (i % 4 === 0) block(c, x + a + 1, peak + i, side, 1, '#74283c');
    if (i < roofH * 0.27) block(c, x + a, peak + i, side + 1, 1, i < 3 ? '#edf7ff' : '#b2d1ed');
  }
  block(c, x + side - 4, peak - 6, 5, 10, '#56273c');
  block(c, x + side - 3, peak - 6, 2, 10, '#be5743');
  block(c, x + side - 5, peak - 7, 7, 2, '#abc7e4');
  block(c, x + side - 5, peak - 7, 6, 1, '#effbff');
  for (const sign of [-1, 1]) {
    const xx = x + sign * (w + 2);
    stitch(c, x, peak, xx, y, '#3c2335', 3);
    stitch(c, x, peak - 1, xx, y - 1, '#b45645', 2);
    stitch(c, x, peak - 3, xx, y - 3, '#a4cced', 3);
    stitch(c, x, peak - 3, xx, y - 3, '#f3faff', 2);
    for (let i = 0; i < 6; i++) {
      const px = x + (sign * i * w) / 5,
        py = peak + (i * roofH) / 5;
      if (rand() > 0.5) block(c, px, py - 2, 1, 4, '#c3dcf2');
    }
  }
  windowLight(c, x - 2, y - 6, 5, 5, true);
  block(c, x + w, y - 2, side + 4, 3, '#6596bb');
  block(c, x + w, y - 2, side + 4, 1, '#ebf9ff');
}

// Tiny black station cat with a crooked hat, striped scarf and a curled tail.
const pattern = [
  '..................kkkkkkkk..........',
  '................kkrrrrrrrksk........',
  '..............kkrrppppprrrrkk.......',
  '.............krrppprrrrrdrrrrk......',
  '............krrpprrrrrrddkrrrk......',
  '...........krrprrrrrrrrddkkkkwwk....',
  '........kkkwwwwwwwwwwwwwwk.kwwwsk...',
  '........kwwwssssssssswwwwk..kssk....',
  '.......kkkwwwwwwwwwwwwwskk...kk.....',
  '.......kfkkeeeeeeeeeekfkk...........',
  '.......kfpfeeeeeeeeeefpfk...........',
  '.......kefeeeffeeeffeefek...........',
  '.......keeeeeeeeeeeeeeeek...........',
  '......keeeekkeeeeeekkeeeek..........',
  '......keeeaykeeeeeekyaeeek..........',
  '......kfeeawykeeeekywaeefk..........',
  '....sskkfeaykeeeeeekyaefkkss........',
  '......kefeeeeeeppeeeeeeefk..........',
  '....sskkffeeeewkweeeeeffkkss........',
  '.......kkefeeeeeeeeeeefkk......kkk..',
  '........kkkfffeeeeeffkkk......kffek.',
  '.......krrrrrrrrdddrrrrk.....kfeekk.',
  '.......kddrryyyyrrryyrrk....kfeek...',
  '........kkkkkkkkkkkrrrrkk...kfeek...',
  '........kefeeeeeefkyyykek....kfeek..',
  '........kefffeeeefkrrrkfek..kkfeek..',
  '.......kefefeeeefekrrrkfekkkfeeek...',
  '.......keekefeeekksssskkfeeeeeek....',
  '.......kksskkffkkwwkwwkkkffkkkk.....',
  '........kkkkkkkkkkkkkkkkkkk.........',
];
const palette = {
  k: '#0b1020',
  e: '#171928',
  f: '#373449',
  p: '#ff9294',
  y: '#ffc954',
  a: '#ed8936',
  w: '#fff6df',
  s: '#c0d1e2',
  r: '#e83637',
  d: '#921e37',
};
export function stationCat(c, x, y) {
  for (const [j, line] of pattern.entries()) {
    for (const [i, p] of [...line].entries()) {
      if (p !== '.') block(c, x + i, y + j, 1, 1, palette[p]);
    }
  }
}
