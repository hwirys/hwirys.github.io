// Coordinates are shared by the collision solver, the scenic layers and the route map.
export const W = 960;
export const H = 558;
export const FINISH = 5300;
export const HATCH = { x: W / 2, y: 175, width: 388, height: 160 };
export const stages = [
  { y: 0, name: '눈꽃 마을', base: '#1c3050', bright: '#40648a', accent: '#b9effd' },
  { y: 860, name: '썰매 고개', base: '#163440', bright: '#34736f', accent: '#80ebc4' },
  { y: 1960, name: '시계탑', base: '#322439', bright: '#8c5147', accent: '#ffc978' },
  { y: 3100, name: '얼음 동굴', base: '#1f2349', bright: '#4a5792', accent: '#bcb7ff' },
  { y: 4230, name: '종착역', base: '#301e39', bright: '#8c3e51', accent: '#ffac95' },
];
export const gate = rail(352, 4720, 608, 4720, 6);

export function rail(x, y, x2, y2, r = 6) {
  const dx = x2 - x,
    dy = y2 - y;
  return { x, y, x2, y2, dx, dy, r, invLength2: 1 / (dx * dx + dy * dy) };
}

function bezier(t, a, b, c, d) {
  const u = 1 - t;
  return a * u * u * u + 3 * b * t * u * u + 3 * c * t * t * u + d * t * t * t;
}

// Join short capsules on one continuous centreline. The drawing uses these exact points,
// including the round joints. The direction of every run is downhill.
function build(team) {
  const pegs = [],
    ramps = [],
    tracks = [],
    mills = [],
    slides = [];
  const flip = team === 2,
    extra = team === 3;
  const X = (x) => (flip ? W - x : x);
  function line(kind, x, y, x2, y2, c1x, c1y, c2x, c2y) {
    const points = [[X(x), y]];
    const n = c1x === undefined ? 1 : Math.ceil(Math.hypot(x2 - x, y2 - y) / 29);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const pt = n === 1 ? [X(x2), y2] : [X(bezier(t, x, c1x, c2x, x2)), bezier(t, y, c1y, c2y, y2)];
      const last = points.at(-1);
      ramps.push({ ...rail(...last, ...pt, kind === 'box' ? 5 : 6), kind });
      points.push(pt);
    }
    tracks.push({ points, kind, y, y2 });
  }
  function pair(kind, ...coords) {
    line(kind, ...coords);
    line(kind, ...coords.map((value, i) => (i % 2 ? value : W - value)));
  }
  function pins(y, xs, r = 9, bell = false) {
    for (const x of xs) pegs.push({ x: X(x), y, r, bell, index: pegs.length });
  }
  function wheel(x, y, r, speed, phase, blades = 3) {
    mills.push({ x: X(x), y, r, speed: flip ? -speed : speed, phase, blades, index: mills.length });
  }
  function slider(x, y, span, r, speed, phase = 0, depth = 0) {
    slides.push({ x: X(x), y, span, r, speed, phase: phase + (flip ? Math.PI : 0), depth, index: slides.length });
  }

  // Snow-covered roofs split one falling batch into four paths. The central
  // travelling bell can send an early leader around either chimney.
  pair('box', 283, 18, 283, HATCH.y);
  pair('roof', 480, 245, 340, 309, 437, 250, 409, 300);
  pair('snow', 0, 249, 156, 362, 50, 329, 80, 346);
  pins(247, [226, 734], 12, true);
  pins(360, [272, 405, 555, 688]);
  pair('roof', 256, 427, 123, 497);
  pair('roof', 256, 427, 346, 470);
  slider(480, 455, 69, 23, 2.45, team * 1.2);
  pins(435, [62, 898], 12, true);
  pins(540, [172, 287, 405, 555, 673, 788], 10);
  pair('snow', 0, 524, 229, 669, 83, 646, 147, 632);
  pair('roof', 480, 600, 360, 675);
  pins(604, [302, 658], 16, true);
  pins(700, [294, 437, 523, 666], 10);
  pins(708, [177, 783], 8);
  pair('timber', 0, 675, extra ? 284 : 385, 845, 125, 754, 189, 803);
  if (extra) wheel(480, 798, 50, -2.44, 0.5);
  else pins(793, [480], 14, true);

  // The routes have different lengths. A tight inside line can overtake a fast
  // shell that gets deflected into the wide outside run.
  if (extra) {
    pair('ice', 480, 925, 192, 1125, 258, 992, 320, 1096);
    pair('timber', 0, 942, 121, 1055);
    pins(997, [152, 808], 14, true);
    pins(1157, [326, 634]);
    pair('ice', 0, 1182, 383, 1396, 60, 1313, 280, 1300);
    wheel(480, 1260, 68, 1.89, 0.1, 4);
    pins(1244, [214, 746], 11);
  } else {
    line('ice', 0, 910, 555, 1190, 132, 1141, 386, 1002);
    line('timber', 960, 864, 610, 1037, 898, 1011, 745, 980);
    pins(962, [315, 531], 12, true);
    pins(1110, [667, 824]);
    line('ice', 960, 1128, 403, 1400, 851, 1313, 616, 1216);
    line('timber', 0, 1156, 217, 1286, 44, 1240, 135, 1237);
    pins(1173, [318, 698], 13, true);
    pins(1309, [92, 321]);
  }
  pair('ice', 480, 1492, 230, 1660, 357, 1528, 335, 1626);
  pair('timber', 0, 1376, 174, 1526, 20, 1465, 95, 1488);
  pins(1452, [255, 705], 13, true);
  pins(1617, [148, 422, 538, 812]);
  slider(480, 1727, 194, 23, 1.94, 0.7);
  pair('ice', 0, 1574, 393, 1950, 165, 1712, 65, 1853);
  pins(1768, [209, 751], 14, true);
  pins(1859, [365, 480, 595], 9);

  // Clockwork. Tangential speed at each paddle tip transfers to the shells.
  wheel(480, 2082, 86, flip ? 2.17 : -2.17, team, 4);
  pair('brass', 0, 1972, 166, 2116);
  pins(2058, [275, 685], 16, true);
  pins(2177, [76, 884]);
  wheel(261, 2257, team === 1 ? 91 : 76, 2.04, 1.43, extra ? 4 : 3);
  wheel(699, 2257, team === 2 ? 91 : 76, -2.04, 0.4, flip ? 4 : 3);
  pair('brass', 480, 2255, 410, 2363);
  pins(2397, [175, 298, 662, 785], 9);
  pair('brass', 0, 2247, 135, 2488, 17, 2376, 47, 2447);
  slider(480, 2466, 107, 29, 2.6, team, 42);
  pins(2514, [269, 691], 12, true);
  pair('brass', 0, 2468, 316, 2686, 85, 2577, 186, 2576);
  wheel(480, 2668, 78, extra ? -2.05 : 2.05, 0.7, 4);
  pins(2616, [347, 613], 10);
  pins(2720, [176, 784]);
  wheel(251, 2828, 57, -2.4, team);
  wheel(709, 2828, 57, 2.4, 0);
  pins(2836, [396, 564], 17, true);
  pair('brass', 0, 2750, 385, 3080, 57, 2974, 240, 2922);
  pins(2956, [330, 478, 630]);

  // The ice cavern branches into narrow chutes, then rejoins below the two moving gates.
  if (flip) {
    pair('crystal', 480, 3174, 145, 3418, 378, 3233, 450, 3306);
    pins(3231, [258, 702], 13, true);
    pins(3365, [93, 867]);
    pair('crystal', 0, 3430, 331, 3612, 56, 3541, 150, 3533);
    wheel(480, 3500, 68, -2.3, 0.6);
  } else {
    line('crystal', 960, 3124, 345, 3389, 850, 3261, 577, 3213);
    line('crystal', 0, 3120, 250, 3288, 81, 3251, 169, 3200);
    pins(3200, [307, 487], 12, true);
    pins(3387, [130, 572, 716, 844], 11);
    line('crystal', 0, 3362, 516, 3620, 97, 3531, 294, 3458);
    line('crystal', 960, 3426, 707, 3580, 894, 3539, 810, 3513);
    pins(3455, [386, 594], 14, true);
  }
  pair('crystal', 480, 3710, 363, 3836, 426, 3751, 410, 3810);
  pair('crystal', 0, 3618, 171, 3735);
  slider(209, 3854, 70, 24, extra ? 3 : 2.16, 0.64);
  slider(751, 3854, 70, 24, 2.16, team);
  pins(3756, [269, 691], 12, true);
  pins(3931, [86, 223, 357, 480, 603, 737, 874], 9);
  pair('ice', 0, 3969, 388, 4206, 137, 4051, 228, 4142);
  pins(4020, [232, 408, 552, 728], 15, true);
  pins(4119, [352, 608]);

  // The last junction gathers the pack. After the common latch, a central
  // snowplough divides them once more before both lanes meet at the tape.
  wheel(480, 4340, 73, team === 2 ? -2.18 : 2.18, team);
  pins(4352, [267, 693], 12, true);
  pins(4485, [359, 480, 601], 11);
  pair('timber', 0, 4209, 352, gate.y, 143, 4408, 62, 4551);
  pins(4546, [254, 706], 16, true);
  pins(4614, [398, 562], 9);
  pair('roof', 480, 4832, 373, 4905, 414, 4850, 445, 4874);
  pair('timber', 42, 4687, 277, 5016, 122, 4891, 160, 4878);
  pins(4840, [252, 708], 13, true);
  pins(4970, [337, 623], 9);
  pair('snow', 0, 4830, 433, 5238, 110, 5040, 335, 5112);
  pins(5093, [421, 539], 9, true);
  pair('box', 433, 5238, 433, FINISH + 8);
  return { team, pegs, ramps, tracks, mills, slides };
}

const maps = [1, 2, 3].map(build);
export const { pegs, ramps, mills } = maps[0];
export const courseFor = (team) => maps[team - 1] ?? maps[0];

export function millAngle(mill, time) {
  return mill.phase + mill.speed * time;
}

export function moveArms(mill, time, arms) {
  for (let i = 0; i < arms.length; i++) {
    const a = millAngle(mill, time) + (i * Math.PI * 2) / arms.length;
    const arm = arms[i];
    arm.dx = Math.cos(a) * mill.r;
    arm.dy = Math.sin(a) * mill.r;
    arm.x2 = mill.x + arm.dx;
    arm.y2 = mill.y + arm.dy;
  }
}

export function moveSlide(item, time, body) {
  const a = item.speed * time + item.phase;
  const s = Math.sin(a),
    c = Math.cos(a);
  body.x = item.x + item.span * s;
  body.y = item.y - item.depth * s * s;
  body.vx = item.span * c * item.speed;
  body.vy = -2 * item.depth * s * c * item.speed;
  body.r = item.r;
  return body;
}
