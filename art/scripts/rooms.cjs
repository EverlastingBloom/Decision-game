'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node art tools, CommonJS on purpose */
// Room backdrops (DESIGN.md section 18, slice 8f): 600 x 270, so at double size one covers the
// widest room window. Drawn as light and material like the press pictures, then lit by lamps.
// Usage: node art/scripts/rooms.cjs   -> art/src/rooms/concepts/*.png
const path = require('path');
const { hex, Img } = require('./pixel.cjs');
const { C, RAMPS, Scene } = require('./press-scenes.cjs');

const OUT = path.join(__dirname, '..', 'src', 'rooms', 'concepts');
const W = 600;
const H = 270;
const hash = (x, y) => {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
/** Smooth noise, for coastlines. */
const noise = (x, y) => {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const e = (t) => t * t * (3 - 2 * t);
  const [u, v] = [e(x - i), e(y - j)];
  const mix = (a, b, t) => a + (b - a) * t;
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
};

/** Lamps: each brightens what is near it; everything else falls to the ambient level. */
function relight(s, ambient, lamps, keep) {
  for (let y = 0; y < s.h; y++)
    for (let x = 0; x < s.w; x++) {
      const i = y * s.w + x;
      if (keep.has(s.mat[i])) continue;
      let k = ambient;
      for (const [lx, ly, rx, ry, power] of lamps)
        k += power * Math.max(0, 1 - Math.hypot((x - lx) / rx, (y - ly) / ry));
      s.light[i] = Math.max(0, Math.min(1, s.light[i] * k));
    }
}
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];
/** Steps of the ramp, dithered only on the large surfaces named in `soft`. */
function print(s, soft) {
  const o = new Img(s.w, s.h);
  for (let y = 0; y < s.h; y++)
    for (let x = 0; x < s.w; x++) {
      const i = y * s.w + x;
      const ramp = RAMPS[s.ramp[i]];
      const d = soft.has(s.mat[i]) ? (BAYER[y & 3][x & 3] + 0.5) / 16 - 0.5 : 0;
      const k = Math.floor(s.light[i] * ramp.length + d * 0.8);
      o.set(x, y, hex(C[ramp[Math.max(0, Math.min(ramp.length - 1, k))]]));
    }
  return o;
}

function cabinet() {
  const s = new Scene(W, H);
  s.fill(
    0,
    0,
    W,
    150,
    'wood',
    (x, y) => {
      const p = x % 40;
      return p === 0 ? 0.2 : p === 1 ? 0.75 : p === 6 || p === 34 || y === 124 ? 0.35 : 0.55;
    },
    'wall',
  );
  s.fill(0, 0, W, 12, 'dark', 0.5, 'ceiling');
  s.fill(0, 13, W, 17, 'wood', (_, y) => (y === 13 ? 0.95 : y === 17 ? 0.25 : 0.7), 'cornice');
  s.fill(0, 120, W, 122, 'wood', (_, y) => (y === 120 ? 0.95 : 0.4), 'rail');
  // tall windows on a wet night
  for (const x0 of [44, 154, 402, 512]) {
    s.fill(
      x0 - 4,
      24,
      x0 + 47,
      122,
      'stone',
      (x, y) => (x < x0 - 2 || y < 26 ? 0.75 : 0.45),
      'frame',
    );
    s.fill(x0, 28, x0 + 43, 118, 'night', (x, y) => 0.35 + (y - 28) * 0.006, 'glass');
    for (let k = 0; k < 6; k++) {
      const bx = x0 + k * 8 - (x0 % 5);
      const top = 78 + Math.floor(hash(x0 + k, 3) * 26);
      s.fill(Math.max(x0, bx), top, Math.min(x0 + 43, bx + 6), 118, 'dark', 0.3, 'city');
      for (let y = top + 3; y < 116; y += 4)
        for (let x = bx + 1; x < bx + 6; x += 3)
          if (x > x0 && x < x0 + 43 && hash(x, y) > 0.6)
            s.fill(x, y, x, y + 1, 'gold', 0.8, 'light');
    }
    for (let n = 0; n < 46; n++) {
      const x = x0 + Math.floor(hash(n, x0) * 42);
      const y = 30 + Math.floor(hash(x0, n) * 82);
      s.line(x, y, x - 1, y + 4, 'sky', 0.35, 'rain');
    }
    for (const x of [x0 + 14, x0 + 29]) s.fill(x, 28, x, 118, 'stone', 0.55, 'frame');
    for (const y of [56, 88]) s.fill(x0, y, x0 + 43, y, 'stone', 0.55, 'frame');
    for (const side of [-1, 1])
      s.fill(
        x0 - 14,
        22,
        x0 + 57,
        134,
        'red',
        (x) => [0.75, 0.6, 0.35, 0.55][((x % 4) + 4) % 4],
        'curtain',
        (x, y) => {
          const edge = side < 0 ? x - (x0 - 13) : x0 + 56 - x;
          return edge >= 0 && edge < 13 - Math.max(0, 5 - Math.abs(y - 92) * 0.35);
        },
      );
    s.fill(x0 - 15, 20, x0 + 58, 23, 'gold', (_, y) => (y === 20 ? 0.9 : 0.45), 'rod');
  }
  // the painting over the sideboard
  s.fill(
    232,
    26,
    367,
    100,
    'gold',
    (x, y) => (x < 234 || y < 28 ? 0.95 : x > 365 || y > 98 ? 0.3 : 0.6),
    'gilt',
  );
  s.fill(237, 31, 362, 95, 'sky', (_, y) => 0.3 + (y - 31) * 0.011, 'canvas');
  for (let x = 237; x <= 362; x++) {
    const far = 66 - Math.round(noise(x / 17, 2) * 18);
    const near = 80 - Math.round(noise(x / 26, 7) * 12);
    s.fill(x, far, x, 95, 'navy', 0.6, 'hill');
    s.fill(x, near, x, 95, 'olive', 0.55, 'hill2');
  }
  s.fill(237, 88, 362, 95, 'sea', (x, y) => ((x + y * 3) % 9 < 3 ? 0.9 : 0.5), 'river');
  s.fill(
    222,
    118,
    377,
    150,
    'wood',
    (x, y) => (y === 118 ? 0.98 : x % 39 === 0 ? 0.2 : 0.62),
    'sideboard',
  );
  for (let x = 236; x < 377; x += 39) s.fill(x + 3, 133, x + 5, 134, 'gold', 0.9, 'handle');
  s.fill(293, 104, 306, 117, 'gold', (x) => (x < 296 ? 0.95 : 0.55), 'clock');
  s.ell(299.5, 109, 4, 4, 'paper', 0.8, 'dial');
  s.line(299, 109, 299, 106, 'dark', 0.1, 'hand');
  s.line(299, 109, 302, 110, 'dark', 0.1, 'hand');
  for (const x of [248, 340]) {
    s.fill(x, 108, x + 8, 117, 'navy', (px) => (px === x ? 0.95 : 0.5), 'vase');
    for (const [dx, dy, r] of [
      [0, 104, 'olive'],
      [8, 104, 'olive'],
      [4, 102, 'olive'],
      [1, 99, 'paper'],
      [7, 98, 'paper'],
      [4, 95, 'red'],
      [-2, 101, 'red'],
      [10, 101, 'paper'],
    ])
      s.ell(x + dx, dy, 2, 2, r, 0.95, 'flower');
  }
  for (const x of [134, 214, 384, 464]) {
    s.fill(x, 62, x + 2, 74, 'gold', 0.7, 'sconce');
    s.fill(x - 3, 52, x + 5, 61, 'gold', 0.97, 'shade');
  }
  // the carpet
  s.fill(
    0,
    150,
    W,
    H,
    'navy',
    (x, y) => (y < 152 ? 0.2 : (x + y * 2) % 24 < 2 || (x - y * 2 + 960) % 24 < 2 ? 0.7 : 0.45),
    'carpet',
  );
  // chairs on the far side, the table, chairs on the near side
  const chair = (cx, top, w, h, near) => {
    s.fill(
      cx - w,
      top,
      cx + w,
      top + h,
      near ? 'olive' : 'red',
      (x, y) => (y === top ? 1 : x < cx - w * 0.4 ? 0.8 : x > cx + w * 0.6 ? 0.3 : 0.55),
      'chair',
      (x, y) => Math.abs(x - cx) <= w - Math.max(0, 3 - (y - top)),
    );
    for (let y = top + 6; y < top + h - 3; y += 8)
      for (const dx of [-0.45, 0, 0.45]) s.put(cx + dx * w, y, 'gold', 0.8, 'stud');
  };
  for (let k = 0; k < 8; k++) chair(132 + k * 48, 134, 13, 44, false);
  const wide = (y) => 176 + (y - 168) * 0.95;
  s.fill(
    60,
    168,
    540,
    214,
    'wood',
    (x, y) => 0.98 - (y - 168) * 0.004 - (hash(x >> 4, y) > 0.8 ? 0.14 : 0),
    'table',
    (x, y) => Math.abs(x - 300) <= wide(y),
  );
  s.fill(
    60,
    215,
    540,
    224,
    'wood',
    (_, y) => (y === 215 ? 0.98 : 0.35),
    'edge',
    (x) => Math.abs(x - 300) <= wide(215),
  );
  for (let k = 0; k < 8; k++) {
    const x = 126 + k * 48;
    s.fill(x, 174, x + 13, 180, 'paper', (_, y) => (y % 2 ? 0.95 : 0.7), 'papers');
    if (k % 3 === 1)
      s.fill(x + 16, 175, x + 25, 181, 'red', (_, y) => (y === 175 ? 0.95 : 0.65), 'folder');
    s.fill(x - 6, 174, x - 4, 178, 'sky', 0.9, 'tumbler');
  }
  for (const x of [180, 300, 420]) {
    s.fill(x - 5, 200, x + 5, 201, 'gold', 0.8, 'base');
    s.fill(x, 188, x + 1, 199, 'gold', 0.8, 'stem');
    s.fill(
      x - 11,
      180,
      x + 12,
      187,
      'olive',
      (px, y) => (y === 187 ? 1 : px < x - 3 ? 0.95 : 0.6),
      'lampshade',
      (px, y) => Math.abs(px - x - 0.5) <= 6 + (y - 180) * 0.8,
    );
  }
  for (let k = 0; k < 7; k++) chair(108 + k * 64, 212, 18, 58, true);
  relight(
    s,
    0.34,
    [
      [180, 192, 120, 60, 0.75],
      [300, 192, 130, 66, 0.8],
      [420, 192, 120, 60, 0.75],
      [135, 60, 60, 60, 0.6],
      [215, 60, 60, 60, 0.6],
      [385, 60, 60, 60, 0.6],
      [465, 60, 60, 60, 0.6],
    ],
    new Set(['shade', 'light', 'rain', 'glass', 'city', 'lampshade']),
  );
  return print(s, new Set(['wall', 'carpet', 'table', 'canvas', 'glass', 'chair', 'sideboard']));
}

function warroom() {
  const s = new Scene(W, H);
  s.fill(
    0,
    0,
    W,
    156,
    'steel',
    (x, y) => (x % 60 === 0 ? 0.15 : x % 60 === 1 ? 0.55 : y % 52 === 0 ? 0.2 : 0.38),
    'wall',
  );
  s.fill(0, 0, W, 10, 'dark', 0.4, 'ceiling');
  for (let x = 40; x < W; x += 104) s.fill(x, 8, x + 40, 10, 'teal', 0.95, 'tube');
  const frame = (x0, y0, x1, y1) =>
    s.fill(
      x0 - 4,
      y0 - 4,
      x1 + 4,
      y1 + 4,
      'steel',
      (x, y) => (y < y0 || x < x0 ? 0.8 : 0.3),
      'bezel',
    );
  // the great map
  frame(110, 22, 490, 132);
  for (let y = 22; y <= 132; y++)
    for (let x = 110; x <= 490; x++) {
      const v =
        noise(x / 46, y / 34) * 0.65 + noise(x / 15, y / 13) * 0.28 + noise(x / 5, y / 5) * 0.07;
      const land = v > 0.52;
      const coast = land && v < 0.55;
      const grid = (x - 110) % 38 === 0 || (y - 22) % 22 === 0;
      if (land) s.put(x, y, 'teal', coast ? 0.98 : (x + y) % 2 && v < 0.6 ? 0.7 : 0.5, 'map');
      else s.put(x, y, 'sea', grid ? 0.6 : 0.2, 'map');
    }
  const borders = [
    [186, 40, 204, 70],
    [204, 70, 196, 104],
    [316, 34, 330, 66],
    [330, 66, 372, 84],
    [420, 52, 436, 96],
  ];
  for (const [x0, y0, x1, y1] of borders)
    for (let k = 0; k <= 30; k++)
      if (k % 3) s.put(x0 + ((x1 - x0) * k) / 30, y0 + ((y1 - y0) * k) / 30, 'paper', 0.6, 'map');
  // towns, and nothing that could be read as news: no units, no arrows, no alarm colours
  for (let k = 0; k < 90; k++) {
    const x = 112 + Math.floor(hash(k, 41) * 376);
    const y = 24 + Math.floor(hash(k, 43) * 106);
    if (s.ramp[y * W + x] === 'teal') s.fill(x, y, x + (k % 3 ? 0 : 1), y, 'gold', 0.95, 'map');
  }
  // four small screens
  for (const [x0, y0, kind] of [
    [22, 26, 0],
    [22, 84, 1],
    [508, 26, 1],
    [508, 84, 2],
  ]) {
    const [x1, y1] = [x0 + 70, y0 + 44];
    frame(x0, y0, x1, y1);
    s.fill(x0, y0, x1, y1, 'night', 0.4, 'screen');
    for (let x = x0 + 3; x < x1 - 2; x++) {
      if (kind === 0) s.put(x, y0 + 32 - noise(x / 9, x0) * 24, 'teal', 0.98, 'screen');
      if (kind === 1 && (x - x0) % 8 < 5)
        s.fill(
          x,
          y1 - 4 - Math.floor(hash((x - x0) >> 3, y0) * 30),
          x,
          y1 - 4,
          'teal',
          0.7,
          'screen',
        );
      if (kind === 2 && x % 2 === 0)
        for (let l = 0; l < 6; l++)
          if (hash(x, l) > 0.35) s.put(x, y0 + 6 + l * 6, 'gold', 0.8, 'screen');
    }
  }
  s.fill(110, 140, 490, 142, 'steel', (_, y) => (y === 140 ? 0.95 : 0.3), 'rail');
  s.fill(
    0,
    157,
    W,
    H,
    'dark',
    (x, y) => ((x + (y - 157) * ((x - 300) / 150)) % 42 < 1 || y % 26 === 0 ? 0.35 : 0.62),
    'floor',
  );
  // two desks of screens, with the watch seen from behind
  const desk = (y, n, x0, step, u) => {
    for (let k = 0; k < n; k++) {
      const x = x0 + k * step;
      s.fill(
        x - 18 * u,
        y,
        x + 18 * u,
        y + 15 * u,
        'steel',
        (px, py) => (py <= y + 1 ? 0.9 : 0.3),
        'monitor',
      );
      s.fill(
        x - 16 * u,
        y + 2,
        x + 16 * u,
        y + 13 * u,
        k % 3 === 1 ? 'olive' : 'teal',
        (px, py) => (py % 3 === 0 && hash(px >> 1, py + k) > 0.4 ? 0.98 : 0.45),
        'screen',
      );
    }
    s.fill(
      x0 - 30 * u,
      y + 16 * u,
      x0 + (n - 1) * step + 30 * u,
      y + 25 * u,
      'steel',
      (_, py) => (py <= y + 16 * u + 1 ? 0.95 : 0.35),
      'desk',
    );
    for (let k = 0; k < n; k++) {
      const x = x0 + k * step + 5;
      if (hash(k, y) < 0.3) continue;
      s.fill(
        x - 10 * u,
        y + 15 * u,
        x + 10 * u,
        y + 38 * u,
        'navy',
        (px) => (px < x - 2 ? 0.85 : 0.45),
        'back',
        (px, py) => Math.abs(px - x) <= Math.min(10, 4 + (py - y - 15 * u) * 1.6) * u,
      );
      s.fill(
        x - 12 * u,
        y + 30 * u,
        x + 12 * u,
        y + 44 * u,
        'steel',
        (_, py) => (py <= y + 30 * u + 1 ? 0.9 : 0.35),
        'seat',
      );
      s.ell(
        x,
        y + 9 * u,
        4.4 * u,
        5 * u,
        ['wood', 'dark', 'steel', 'gold'][Math.floor(hash(k, 9) * 4)],
        (px) => (px < x ? 0.8 : 0.4),
        'head',
      );
      s.fill(x - 5 * u, y + 8 * u, x - 4 * u, y + 11 * u, 'dark', 0.1, 'headset');
    }
  };
  desk(150, 9, 60, 60, 0.9);
  // the map table
  s.fill(
    90,
    200,
    510,
    250,
    'steel',
    (x, y) => (y === 200 ? 0.95 : 0.6),
    'table',
    (x, y) => Math.abs(x - 300) <= 130 + (y - 200) * 1.3,
  );
  s.fill(
    90,
    205,
    510,
    245,
    'teal',
    (x, y) => {
      const v = noise(x / 30, y / 9);
      return v > 0.52 ? (v < 0.57 ? 0.98 : 0.6) : (x + y * 2) % 26 === 0 ? 0.5 : 0.2;
    },
    'glow',
    (x, y) => Math.abs(x - 300) <= 124 + (y - 200) * 1.3,
  );
  for (const [x, y, r] of [
    [210, 216, 'paper'],
    [228, 222, 'paper'],
    [270, 212, 'paper'],
    [300, 230, 'paper'],
    [336, 218, 'paper'],
    [384, 226, 'paper'],
    [402, 214, 'paper'],
  ]) {
    s.fill(x, y - 5, x + 7, y, r, (px) => (px < x + 4 ? 0.7 : 0.2), 'token');
    s.fill(x + 1, y + 1, x + 9, y + 1, 'dark', 0.1, 'token');
  }
  s.fill(
    60,
    251,
    540,
    262,
    'steel',
    (_, y) => (y === 251 ? 0.8 : 0.25),
    'apron',
    (x) => Math.abs(x - 300) <= 196,
  );
  relight(
    s,
    0.4,
    [
      [300, 90, 330, 130, 0.55],
      [300, 224, 240, 60, 0.7],
      [56, 70, 90, 80, 0.5],
      [544, 70, 90, 80, 0.5],
    ],
    new Set(['map', 'screen', 'glow', 'tube', 'token']),
  );
  return print(s, new Set(['wall', 'floor']));
}

const ROOMS = { cabinet, warroom };
for (const [name, draw] of Object.entries(ROOMS)) draw().save(path.join(OUT, `${name}.png`));
console.log('room concepts -> art/src/rooms/concepts');
