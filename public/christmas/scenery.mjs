import { W, FINISH, stages } from './course.mjs';
import { block, disk, lodge, mountain, paintSky, pine, sparkle, stationCat, stitch } from './village.mjs';
import { randomFrom } from './drop.mjs';

const scale = 3;
const width = W / scale;
const dark = '#101a33';
const frost = '#caeaf4';

function edgeTrees(c, h, seed, lights) {
  const rand = randomFrom(seed);
  for (let i = 0; i < 10; i++) {
    const x = i % 2 ? width - rand() * 39 : rand() * 39;
    const y = h * (0.39 + rand() * 0.69);
    pine(c, x, y, 22 + Math.round(rand() * 48), seed + i, undefined, lights && i % 3 === 0);
  }
}
function hills(c, h, seed) {
  const rand = randomFrom(seed);
  for (let i = -2; i < 8; i++) {
    const y = h * (0.22 + rand() * 0.31);
    mountain(c, 56 * i + rand() * 42, y, 40 + rand() * 81, h - y + 7, '#253456', '#354973', '#647e9f');
  }
  for (let x = 0; x < width; x++) {
    const y = h * 0.62 + Math.sin(0.039 * x) * 11 + Math.sin(x / 25 + 1) * 4;
    block(c, x, y, 1, h - y + 1, '#192b4d');
    block(c, x, y, 1, 4, '#4d678b');
    if (x % 6 === 0)
      pine(c, x, y + 8, 8 + Math.round(rand() * 12), x, [
        '#142844',
        '#1a3252',
        '#233958',
        '#526889',
        '#5e7499',
        '#819abb',
      ]);
  }
}

function chimney(c, x, y) {
  for (let i = 0; i < 5; i++) {
    block(c, x + i * 2, y - i * 4, 3 + i, 3, '#d9e6fb28');
    block(c, x + i * 2 + 1, y - i * 4 - 2, 1 + i, 2, '#e5eff522');
  }
}

function decemberSky(c) {
  // The horizon is kept low enough for a silhouette on each side of the starting gate.
  const random = randomFrom(1208);
  const inks = [
    '#101d36',
    '#132240',
    '#19294a',
    '#203260',
    '#2c3f70',
    '#3c5486',
    '#59699c',
    '#7679aa',
    '#9b85ac',
    '#bf8da5',
    '#e59e9f',
    '#f5b898',
  ];
  for (const [i, shade] of inks.entries()) {
    const y = Math.floor(83 * Math.pow(i / inks.length, 0.86));
    block(c, 0, y, width, 88 - y, shade);
    for (let k = 0; k < 220; k++) block(c, random() * width, y - random() * 2, 1, 1, shade);
  }
  for (let i = 0; i < 85; i++) {
    const x = random() * width,
      y = random() * 56;
    if (i % 13 === 0) sparkle(c, x, y, '#f4cb8f', 1);
    else block(c, x, y, 1, 1, ['#687bb3', '#ffe2a4', '#b3d3ef', '#6e81a1'][i % 4]);
  }
  for (let i = 0; i < 25; i++) {
    const x = random() * width,
      y = 26 + random() * 48;
    block(c, x, y, 5 + random() * 30, 1, '#fcbbc52e');
    block(c, x + 8, y - 2, 3 + random() * 18, 1, '#f5bed033');
  }
  for (let j = -10; j <= 10; j++) {
    for (let i = -10; i <= 10; i++) {
      if (i * i + j * j <= 102 && (i - 4) ** 2 + (j + 4) ** 2 > 74) block(c, 254 + i, 25 + j, 1, 1, '#ffedb7');
    }
  }
  sparkle(c, 43, 15, '#ffe0ad', 2);
  sparkle(c, 270, 19, '#fee9ba');
  for (let i = -1; i < 9; i++) {
    const x = i * 45 + random() * 24,
      y = 43 + random() * 29;
    mountain(c, x, y, 38 + random() * 33, 126 - y, '#42527a', '#536898', '#b4cce2');
  }
  for (let x = 0; x < width; x++) {
    const y = 87 + 7 * Math.sin(x * 0.068) + 4 * Math.sin(x * 0.19);
    block(c, x, y, 1, 42, '#2d4164');
    if (x % 3 === 0)
      pine(c, x, y + 2, 5 + random() * 11, x, ['#283957', '#344869', '#3d5276', '#5976a0', '#819eb9', '#b0c5dc']);
  }
}

function viaduct(c, h) {
  const random = randomFrom(276);
  block(c, 0, 98, width, h - 98, '#30486c');
  // The valley opens below the train. Tiny lit windows recede into the hillside.
  for (let k = 0; k < 3; k++) {
    const y = 112 + k * 11;
    for (let x = -11; x < width + 8; ) {
      const sz = 8 + Math.floor(random() * 9);
      const base = y + Math.floor(random() * 6);
      block(c, x, base - sz, sz + 5, sz, '#38405d');
      block(c, x + sz, base - sz, 5, sz, '#233654');
      for (let i = 0; i < sz / 2; i++) {
        block(c, x - i - 1 + sz / 2, base - sz + i - sz * 0.5, 5 + 2 * i, 1, '#6281a9');
      }
      block(c, x - 2, base - sz, sz + 9, 1, '#9cb4c8');
      for (let a = 1; a < sz - 1; a += 4)
        for (let b = 3; b < sz - 1; b += 5) {
          block(c, x + a, base - b - 2, 2, 3, random() < 0.5 ? '#ffcc7a' : '#192d4f');
        }
      x += sz + 5 + random() * 3;
    }
  }
  for (let x = -3; x < width; x += 4) pine(c, x, 149 + random() * 16, 10 + random() * 19, x);
  block(c, 0, 148, width, h - 148, '#162f4c');
  for (let x = 0; x < width; x++) {
    const y = 180 + 6 * Math.sin(x / 27) + 4 * Math.sin(x / 13);
    block(c, x, y, 1, h - y, '#223c60');
    block(c, x, y, 1, 2, '#8eabcd');
    if (x % 7 === 0) pine(c, x, y + 7, 9 + random() * 18, x);
  }
  for (let x = 0; x < width; x++) {
    const u = ((x + 3) % 36) - 18;
    const edge = Math.abs(u) > 14 ? 61 : Math.round(32 - Math.sqrt(14 ** 2 - u * u));
    block(c, x, 131, 1, edge, '#142c48');
    block(c, x, 131, 1, edge - 4, '#486184');
    block(c, x, 131, 1, edge - 6, '#2d4565');
    if (edge > 37) block(c, x, 150, 1, edge - 23, '#243755');
  }
  block(c, 0, 131, width, 5, '#0a192e');
  block(c, 0, 132, width, 1, '#8ca8be');
  block(c, 0, 135, width, 1, '#182544');
  for (let i = 0; i < width; i += 4) block(c, i, 130, 1, 3, '#29334c');
  block(c, 0, 130, width, 1, '#bfcee0');
  block(c, 0, 100, width, h - 100, '#101d354a');
}

function clockHouse(c, x, y) {
  const brick = '#9a4752',
    deep = '#462c47';
  block(c, x - 10, y - 37, 24, 37, dark);
  block(c, x - 9, y - 36, 17, 36, brick);
  block(c, x + 9, y - 36, 4, 36, deep);
  for (let i = 0; i < 7; i++) {
    block(c, x - 9, y - 35 + i * 5, 17, 1, '#863844');
    block(c, x - 7 + (i % 2) * 5, y - 34 + i * 5, 1, 4, '#863844');
  }
  for (const dx of [-8, 6]) block(c, x + dx, y - 35, 2, 34, deep);
  for (const dx of [-5, 1]) {
    block(c, x + dx, y - 17, 4, 14, deep);
    block(c, x + dx + 1, y - 16, 2, 10, '#ffaf59');
    block(c, x + dx + 1, y - 15, 1, 8, '#ffe394');
  }
  block(c, x - 11, y - 21, 25, 2, deep);
  disk(c, x - 1, y - 29, 6, '#3c293e');
  disk(c, x - 1, y - 29, 5, '#db874d');
  disk(c, x - 1, y - 29, 4, '#ffdc8a');
  stitch(c, x - 1, y - 32, x - 1, y - 29, deep);
  stitch(c, x - 1, y - 29, x + 1, y - 28, deep);
  for (let j = 0; j < 29; j++) {
    const span = Math.floor((j / 29) ** 1.5 * 14);
    block(c, x - span, y - 66 + j, span * 2 + 2, 1, dark);
    block(c, x - span + 1, y - 66 + j, span + 1, 1, '#6480a2');
    block(c, x - span, y - 66 + j, Math.min(3, span + 1), 1, '#d5ebf0');
  }
  block(c, x - 14, y - 39, 30, 4, '#1d2b46');
  block(c, x - 14, y - 39, 30, 2, frost);
  block(c, x, y - 72, 1, 8, '#19233d');
  sparkle(c, x, y - 72, '#ffe394', 2);
}

function villageStart(c, h) {
  decemberSky(c);
  viaduct(c, h);
  for (const [x, y, size] of [
    [-3, 92, 65],
    [17, 94, 46],
    [78, 87, 42],
    [247, 100, 41],
    [306, 107, 62],
    [316, 107, 89],
  ]) {
    pine(c, x, y, size, x);
  }
  clockHouse(c, 286, 106);
  lodge(c, 257, 98, 29, 45, '#613249');
  lodge(c, 28, 96, 41, 91, '#ad3f42');
  chimney(c, 52, 49);
  pine(c, 65, 99, 67, 13, undefined, true);
  for (let x = 0; x < width; x++) {
    const a = Math.min(x, width - x),
      base = x < 160 ? 95 : 100;
    const y = base + Math.floor(49 * Math.pow(a / 105, 2) + 1.6 * Math.sin(x / 8));
    block(c, x, y, 1, Math.max(0, h - y), '#203757');
    block(c, x, y, 1, 9, '#3b5578');
    block(c, x, y, 1, 5, '#6f91ae');
    block(c, x, y, 1, 2, '#c8dfe9');
  }
  for (const [x, y, s] of [
    [5, 125, 51],
    [22, 136, 30],
    [236, 151, 28],
    [268, 139, 43],
    [306, 116, 64],
    [309, 147, 43],
  ])
    pine(c, x, y, s, x);
  for (const x of [6, 313]) pine(c, x, 200, 61, x);
  block(c, 0, 89, width, 198, '#0d183430');
  for (let i = 0; i < 3; i++) {
    const s = i === 0 ? 39 : i === 1 ? 19 : 13;
    for (let x = 0; x < 66; x++) {
      const y = 135 + i * 36 + Math.round(x * 0.61 + 2 * Math.cos(x / 8));
      for (const p of [x, width - x - 1]) {
        block(c, p, y, 1, Math.max(0, h - y), '#172e4e');
        block(c, p, y, 1, 4, '#223d63');
        block(c, p, y, 1, 1, '#345173');
      }
    }
    pine(c, 28, 149 + i * 36, s, 130 + i);
    pine(c, 300, 142 + i * 36, s + 3, 138 + i);
  }
}

// All three carriages share the railway clock, which never enters a draw or collision calculation.
function nightMail(c, x) {
  for (let carriage = 1; carriage <= 3; carriage++) {
    const p = x - 22 * carriage;
    block(c, p - 1, 127, 24, 2, dark);
    block(c, p, 120, 21, 8, '#481f3b');
    block(c, p, 121, 21, 6, '#ae3344');
    block(c, p + 1, 122, 19, 4, '#75253b');
    for (let i = 0; i < 4; i++) {
      block(c, p + 2 + i * 5, 122, 3, 3, '#ffb857');
      block(c, p + 2 + i * 5, 123, 3, 1, '#ffeaaf');
    }
    block(c, p - 1, 119, 22, 2, '#263053');
    block(c, p, 118, 20, 1, frost);
    for (const v of [3, 16]) block(c, p + v, 128, 3, 2, dark);
  }
  block(c, x, 119, 11, 10, '#762e47');
  block(c, x + 1, 120, 9, 8, '#ad3b49');
  block(c, x + 2, 121, 4, 4, '#ffcb77');
  block(c, x - 1, 118, 12, 2, dark);
  block(c, x, 117, 10, 1, '#e2ebec');
  block(c, x + 10, 123, 14, 6, dark);
  block(c, x + 10, 122, 12, 2, '#43526b');
  block(c, x + 19, 118, 3, 6, dark);
  block(c, x + 18, 117, 5, 2, '#273551');
  block(c, x + 23, 124, 2, 2, '#ffd47b');
  for (const offset of [4, 12, 18]) {
    disk(c, x + offset, 128, 2, dark);
    block(c, x + offset, 128, 1, 1, '#e2a668');
  }
  for (let k = 0; k < 4; k++) {
    const drift = (x * 0.29 + 5 * k) % 20;
    disk(
      c,
      x + 20 - Math.floor(drift * 1.15),
      115 - Math.floor(0.65 * drift),
      1 + Math.floor(drift * 0.17),
      '#f7ebe766',
    );
  }
}

export function lastTrain(c, seconds) {
  c.save();
  c.scale(scale, scale);
  c.beginPath();
  c.moveTo(58, 100);
  c.lineTo(89, 130);
  c.lineTo(239, 130);
  c.lineTo(271, 100);
  c.closePath();
  c.clip();
  nightMail(c, Math.round((seconds * 9 + 156) % 330) + 18);
  c.restore();
}

function slopeForest(c, h) {
  paintSky(c, width, h * 0.58, 253);
  hills(c, h, 723);
  for (let x = 0; x < width; x++) {
    const y = h * 0.33 + 14 * Math.sin(x / 39) + 31 * Math.cos(x / 74);
    block(c, x, y, 1, h - y, '#26495d');
    block(c, x, y, 1, 7, '#659bb2');
    if (x % 11 === 0) pine(c, x, y + 15, 17 + Math.round(8 * Math.cos(x)), x);
  }
  for (let x = 0; x < width; x++) {
    const y = h * 0.62 + 17 * Math.sin(x / 94 + 2);
    block(c, x, y, 1, h - y, '#1b3b49');
    block(c, x, y, 1, 5, '#648caf');
    if (x % 17 === 0) pine(c, x, y + 12, 32 + Math.round(9 * Math.sin(x)), x);
  }
  for (let i = 0; i < 5; i++) pine(c, 36 + i * 56, h - 9, 31 + (i % 3) * 18, i * 13);
  edgeTrees(c, h, 55, true);
  stitch(c, 0, 26, width, 112, dark);
  for (const x of [46, 152, 268]) {
    const y = 26 + Math.round((x * 86) / width);
    block(c, x, y, 1, 5, dark);
    block(c, x - 6, y + 4, 13, 11, dark);
    block(c, x - 5, y + 5, 11, 9, '#cd4438');
    for (const dx of [-4, 1]) block(c, x + dx, y + 6, 4, 4, '#ffc670');
    block(c, x - 5, y + 4, 11, 1, frost);
  }
  block(c, 0, 0, width, h, '#061e2a99');
}

function gear(c, x, y, r, color, inner) {
  for (let i = 0; i < 20; i++) {
    const a = (Math.PI * i) / 10;
    const dx = Math.cos(a) * r,
      dy = Math.sin(a) * r;
    block(c, x + dx - 3, y + dy - 3, 7, 7, color);
    if (i % 4 === 0) stitch(c, x, y, x + dx, y + dy, color, 4);
  }
  for (let i = 0; i < r * 7; i++) {
    const a = (i * 2 * Math.PI) / (r * 7);
    const dx = Math.cos(a),
      dy = Math.sin(a);
    block(c, x + dx * (r - 2) - 2, y + dy * (r - 2) - 2, 5, 5, color);
    block(c, x + dx * (r - 5), y + dy * (r - 5), 1, 1, inner);
  }
  disk(c, x, y, 7, color);
  disk(c, x, y, 4, inner);
}

function clockTower(c, h) {
  const rand = randomFrom(404);
  block(c, 0, 0, width, h, '#331f36');
  for (let i = 0; i < h; i += 6) {
    block(c, 0, i, width, 1, '#1b1830');
    for (let j = i % 12 ? 0 : -12; j < width; j += 21) {
      block(c, j, i, 1, 6, '#201732');
      if (rand() > 0.7) block(c, j + 1, i + 1, 20, 5, '#492437');
    }
  }
  for (const x of [15, 283]) {
    for (let j = 1; j < 3; j++) {
      const y = Math.round((j * h) / 3) - 62;
      disk(c, x + 11, y, 13, dark);
      block(c, x - 2, y, 27, 70, dark);
      disk(c, x + 11, y, 10, '#d47950');
      block(c, x + 1, y, 21, 67, '#d47950');
      for (let dx = 2; dx < 23; dx += 7) block(c, x + dx, y - 8, 2, 75, dark);
      for (let dy = 0; dy < 67; dy += 13) block(c, x + 1, y + dy, 21, 2, dark);
      block(c, x - 6, y + 66, 35, 3, '#723849');
    }
  }
  for (let i = 0; i < 6; i++) {
    const x = 4 + i * 62;
    block(c, x, 0, 7, h, '#201832');
    block(c, x, 0, 2, h, '#7c4246');
    block(c, x + 4, 0, 1, h, '#4c293d');
  }
  gear(c, 76, 94, 52, '#8a5141', '#c87d42');
  gear(c, 249, 196, 61, '#834838', '#b06847');
  gear(c, 122, 304, 45, '#905141', '#d97e44');
  gear(c, 48, 323, 25, '#66394e', '#c87d42');
  gear(c, 278, 96, 25, '#66394e', '#b06847');
  const x = width / 2,
    y = 136;
  for (const [r, col] of [
    [69, '#25192e'],
    [66, '#ac6540'],
    [63, '#5e343f'],
    [60, '#e89652'],
    [55, '#c87447'],
  ])
    disk(c, x, y, r, col);
  for (let i = 0; i < 60; i++) {
    const a = (i * Math.PI) / 30;
    const len = i % 5 === 0 ? 9 : 2;
    stitch(
      c,
      x + Math.cos(a) * 52,
      y + Math.sin(a) * 52,
      x + Math.cos(a) * (52 - len),
      y + Math.sin(a) * (52 - len),
      '#492235',
      i % 5 ? 1 : 2,
    );
  }
  stitch(c, x, y, x - 25, y - 17, dark, 4);
  stitch(c, x, y, x + 16, y - 41, dark, 3);
  disk(c, x, y, 5, '#9f5240');
  block(c, 0, 0, width, h, '#1c132cbb');
}

function cavern(c, h) {
  const rand = randomFrom(904);
  block(c, 0, 0, width, h, '#161633');
  for (let y = 0; y < h; y += 16) {
    for (let i = 0; i < 8; i++) {
      const x = Math.floor(rand() * width);
      for (let j = 0; j < 6; j++) block(c, x + j * 2, y + j, 12 + rand() * 15, 1, '#3a377457');
    }
  }
  for (let i = 0; i < 53; i++) {
    const x = Math.round(rand() * width),
      y = Math.round(rand() * (h + 14));
    const len = Math.floor(7 + rand() * 39);
    const tilt = (rand() - 0.5) * 0.83;
    const colors = i % 4 ? ['#39366a', '#514479', '#937bbf'] : ['#24598a', '#408dc3', '#91dde6'];
    for (let j = 0; j < len; j++) {
      const dx = x + j * tilt;
      const r = Math.round((len - j) * 0.16);
      block(c, dx - r, y - j, 2 * r + 1, 1, colors[0]);
      block(c, dx - r, y - j, r + 1, 1, colors[1]);
      block(c, dx - r, y - j, 1, 1, colors[2]);
    }
    if (i % 7 === 2) sparkle(c, x + tilt * len, y - len, '#acddf4', 2);
  }
  for (let x = 0; x < width; x += 3) {
    const size = 16 + rand() * 19;
    for (let j = 0; j < size; j++) block(c, x - j * 0.06, j, 3 * (1 - j / size), 1, '#3d547e');
  }
  block(c, 0, 0, width, h, '#15183778');
}

function station(c, h) {
  paintSky(c, width, h * 0.56, 719);
  hills(c, h, 145);
  for (let i = 0; i <= 7; i++) lodge(c, i * 52, 134 + Math.round(Math.sin(i) * 6), 37, i + 5);
  edgeTrees(c, h, 181, true);
  block(c, 0, 134, width, h - 134, '#412337');
  block(c, 0, 0, width, h, '#1d132c8c');
  // Timber trusses and windows frame the finish line.
  for (let j = 0; j < 3; j++) {
    const y = 139 + j * 80;
    for (let i = 0; i < 5; i++) {
      const x = i * 65;
      block(c, x, y, 64, 79, '#281b30');
      disk(c, x + 32, y + 32, 26, '#5a2c38');
      block(c, x + 6, y + 32, 53, 47, '#5a2c38');
      for (let dx = 0; dx < 5; dx++) {
        const h0 = Math.abs(dx - 2) * 4;
        for (let k = 0; k < 4; k++)
          block(c, x + 12 + dx * 9, y + 17 + h0 + k * 12, 6, 8, (k + dx + i) % 6 ? '#8c483b' : '#b46e42');
      }
      block(c, x - 5, y, 9, 80, '#21182b');
      block(c, x - 4, y, 2, 80, '#7b373e');
    }
    block(c, 0, y, width, 7, dark);
    block(c, 0, y + 1, width, 2, '#884432');
  }
  block(c, 0, 120, width, h - 120, '#20183099');
  for (const x of [18, 283]) pine(c, x, h - 35, 91, x, undefined, true);
  for (let x = -5; x < width; x += 20) block(c, x, h - 59, 20, 59, '#282238');
  for (let k = 0; k < 6; k++) block(c, 0, h - 56 + k * 10, width, 1, '#422433');
}

export function panorama() {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.ceil((FINISH + 270) / scale);
  const c = canvas.getContext('2d', { alpha: false });
  const painters = [villageStart, slopeForest, clockTower, cavern, station];
  for (const [i, stage] of stages.entries()) {
    const y = Math.round(stage.y / scale);
    const h = Math.round((stages[i + 1]?.y ?? FINISH + 270) / scale) - y;
    c.save();
    c.translate(0, y);
    c.beginPath();
    c.rect(0, 0, width, h);
    c.clip();
    painters[i](c, h);
    c.restore();
  }
  // Give the entrances a little shadow so the skyline doesn't cut into the next scene.
  for (const stage of stages.slice(1)) {
    const y = Math.round(stage.y / scale);
    for (let row = -19; row <= 19; row++) {
      c.globalAlpha = (1 - Math.abs(row) / 20) ** 2;
      block(c, 0, y + row, width, 1, '#101726');
    }
  }
  return canvas;
}

// The station master's flag is painted separately from the physics gate.
export function flagman() {
  const canvas = document.createElement('canvas');
  canvas.width = 56;
  canvas.height = 40;
  const c = canvas.getContext('2d');
  stationCat(c, 21, 9);
  stitch(c, 24, 34, 14, 3, dark, 2);
  stitch(c, 23, 34, 13, 3, '#ffbb5f');
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 4; j++) block(c, 1 + i * 3 + j, j * 3 + 4, 3, 3, (i + j) % 2 ? '#121328' : '#ffedd7');
  return canvas;
}
