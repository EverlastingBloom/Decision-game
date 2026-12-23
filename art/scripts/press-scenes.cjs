'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node art tools, CommonJS on purpose */
// Newspaper art (DESIGN.md section 18, D-152): the front-page pictures (80 x 44, two for each subject
// a story can have) and the emblems of the four papers (24 x 24), drawn as light and material.
// press.cjs prints them for the game; press-concepts.cjs printed the three styles to choose from.
const { hex, Img } = require('./pixel.cjs');
const PAL = require('../../packages/content/art/palette.json');

const C = Object.fromEntries(PAL.colors.map((c) => [c.id, c.hex]));

const RAMPS = {
  sky: ['navy2', 'navy3', 'navy4', 'navy4'],
  stone: ['ink2', 'ink4', 'paper0', 'paper1', 'paper2'],
  dark: ['ink0', 'ink1', 'ink2', 'ink3'],
  sea: ['navy0', 'navy1', 'navy2', 'navy3'],
  steel: ['ink1', 'ink2', 'ink4', 'paper0'],
  red: ['red0', 'red1', 'red2', 'red3'],
  gold: ['gold0', 'gold1', 'gold2', 'gold3'],
  teal: ['ink1', 'teal0', 'teal1'],
  olive: ['ink1', 'green0', 'green1'],
  navy: ['navy0', 'navy1', 'navy2'],
  skin: ['skin1', 'skin2', 'skin3'],
  paper: ['paper0', 'paper1', 'paper2', 'paper3'],
  wood: ['skin0', 'skin1', 'skin2', 'gold1'],
  night: ['ink0', 'ink1', 'navy0', 'navy1'],
};

/** What is there (material), how much light falls on it (0 to 1), and its colour ramp. */
class Scene {
  constructor(w, h) {
    Object.assign(this, { w, h, ramp: [], light: [], mat: [] });
  }
  put(x, y, ramp, light, mat) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = y * this.w + x;
    this.ramp[i] = ramp;
    this.light[i] = Math.max(0, Math.min(1, light));
    this.mat[i] = mat;
  }
  /** Fills where `inside` holds; light is a number or a function of x and y. */
  fill(x0, y0, x1, y1, ramp, light, mat, inside = () => true) {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        if (inside(x, y))
          this.put(x, y, ramp, typeof light === 'function' ? light(x, y) : light, mat);
  }
  ell(cx, cy, rx, ry, ramp, light, mat) {
    const inside = (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
    this.fill(
      Math.floor(cx - rx),
      Math.floor(cy - ry),
      Math.ceil(cx + rx),
      Math.ceil(cy + ry),
      ramp,
      light,
      mat,
      inside,
    );
  }
  line(x0, y0, x1, y1, ramp, light, mat) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let k = 0; k <= n; k++)
      this.put(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, ramp, light, mat);
  }
}

// ---------- the pictures ----------
const W = 80;
const H = 44;
const sky = (s, to, low = 0.95, high = 0.62) =>
  s.fill(0, 0, W - 1, to, 'sky', (x, y) => high + ((low - high) * y) / to, 'sky');
const cloud = (s, cx, cy, k = 1) => {
  for (const [dx, dy, r] of [
    [-5, 1, 4],
    [0, 0, 5],
    [5, 1, 3.5],
  ])
    s.ell(cx + dx * k, cy + dy, r * k, 2.4 * k, 'paper', 0.97, 'cloud');
};
function crowd(s, top, n, seed) {
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < n; i++) {
      const x = (i + (row % 2) / 2) * (W / n) + ((i * 7 + row * 3 + seed) % 3);
      const y = top + row * 3.4 + ((i * 5 + row * 2 + seed) % 2);
      const mat = `p${row}${i}`;
      const ramp = ['dark', 'navy', 'steel', 'dark', 'red', 'olive'][(i * 5 + row * 3 + seed) % 6];
      s.ell(x, y + 5, 3, 3.6, ramp, (px) => (px < x ? 0.42 : 0.16), mat);
      s.ell(x, y, 1.5, 1.7, 'skin', (px) => (px < x ? 0.75 : 0.35), `${mat}h`);
      s.fill(x - 1.5, y - 2, x + 1.5, y - 1, 'dark', 0.2, `${mat}c`);
    }
}

function politics() {
  const s = new Scene(W, H);
  sky(s, 34);
  cloud(s, 13, 7);
  cloud(s, 67, 10, 0.8);
  // wings
  s.fill(10, 19, 69, 33, 'stone', (x) => (x < 40 ? 0.74 : 0.6), 'wing');
  s.fill(9, 17, 70, 18, 'stone', (x, y) => (y === 17 ? 0.95 : 0.5), 'eave');
  for (const x0 of [12, 16, 20, 24, 54, 58, 62, 66])
    for (const y0 of [21, 27]) {
      s.fill(x0, y0, x0 + 1, y0 + 3, 'dark', 0.12, 'window');
      s.fill(x0, y0 - 1, x0 + 1, y0 - 1, 'stone', 0.95, 'sill');
    }
  // dome, drum and flag
  s.fill(33, 8, 46, 12, 'stone', (x) => (x < 38 ? 0.9 : x < 43 ? 0.65 : 0.4), 'drum');
  for (let x = 34; x < 46; x += 3) s.fill(x, 9, x, 11, 'dark', 0.2, 'window');
  s.ell(39.5, 8, 6.5, 6, 'teal', (x) => 0.95 - (x - 33) * 0.042, 'dome');
  s.fill(33, 8, 46, 8, 'stone', 0.95, 'ring');
  s.fill(39, 0, 39, 2, 'dark', 0.1, 'pole');
  s.fill(40, 0, 45, 2, 'red', (x) => (x % 3 === 0 ? 0.4 : 0.7), 'spot');
  // portico
  for (let y = 12; y <= 16; y++)
    s.fill(40 - (y - 11) * 3, y, 39 + (y - 11) * 3, y, 'stone', y === 16 ? 0.95 : 0.7, 'pediment');
  s.ell(39.5, 14.6, 2, 1.2, 'gold', 0.8, 'crest');
  s.fill(26, 17, 53, 31, 'dark', 0.1, 'porch');
  for (let x = 26; x <= 52; x += 4) {
    s.fill(x, 18, x + 1, 31, 'stone', (px) => (px === x ? 1 : 0.62), 'column');
    s.fill(x - 1, 17, x + 2, 17, 'stone', 0.9, 'cap');
  }
  for (let k = 0; k < 4; k++)
    s.fill(24 - k * 2, 32 + k, 55 + k * 2, 32 + k, 'stone', k % 2 ? 0.55 : 0.98, 'steps');
  s.fill(0, 34, 15, H, 'stone', 0.45, 'ground');
  s.fill(64, 34, W, H, 'stone', 0.38, 'ground');
  s.fill(16, 36, 63, H, 'stone', 0.5, 'ground');
  crowd(s, 35, 14, 1);
  return s;
}

function economy() {
  const s = new Scene(W, H);
  sky(s, 31, 0.98, 0.66);
  cloud(s, 20, 6);
  // far shore
  for (const [x, w, h] of [
    [0, 7, 6],
    [7, 4, 10],
    [11, 9, 5],
    [20, 5, 8],
    [25, 8, 4],
  ])
    s.fill(x, 30 - h, x + w - 1, 30, 'sky', 0.35, 'shore');
  s.fill(
    0,
    30,
    W,
    H,
    'sea',
    (x, y) => ((x + y * 5) % 11 < 4 && y % 3 === 0 ? 0.8 : 0.42 - (y - 30) * 0.012),
    'sea',
  );
  // the ship
  const hull = (x, y) => x >= 5 + (y - 26) * 0.9 && x <= 57 - (y - 26) * 0.25;
  s.fill(4, 26, 58, 36, 'dark', (x, y) => (y === 26 ? 0.9 : x < 22 ? 0.5 : 0.28), 'hull', hull);
  s.fill(4, 34, 58, 36, 'red', 0.45, 'spot', hull);
  const boxes = ['red', 'teal', 'gold', 'navy', 'steel', 'olive'];
  for (let r = 0; r < 4; r++)
    for (let i = 0; i < 6 - (r > 2 ? 2 : 0); i++) {
      const [x0, y0] = [11 + i * 6, 23 - r * 3];
      const lit = [0.72, 0.5, 0.85, 0.35][(i * 3 + r * 5) % 4];
      s.fill(
        x0,
        y0,
        x0 + 4,
        y0 + 2,
        boxes[(i * 5 + r * 2) % 6],
        (x, y) => lit + (y === y0 ? 0.2 : 0) - (x === x0 + 4 ? 0.25 : 0),
        `box${r}${i}`,
      );
      s.fill(x0 + 5, y0, x0 + 5, y0 + 2, 'dark', 0.1, 'gap');
    }
  s.fill(48, 13, 55, 25, 'paper', (x) => (x < 51 ? 1 : 0.6), 'bridge');
  s.fill(47, 15, 56, 16, 'dark', 0.15, 'window');
  for (const y of [19, 22]) for (const x of [49, 52]) s.fill(x, y, x + 1, y, 'dark', 0.2, 'window');
  s.fill(51, 9, 53, 12, 'red', (x) => (x === 51 ? 0.8 : 0.4), 'spot');
  for (const [x, y, r] of [
    [55, 7, 2],
    [59, 5, 2.8],
    [65, 3.5, 3.4],
  ])
    s.ell(x, y, r, r * 0.7, 'steel', 0.62, 'smoke');
  // the crane on its quay
  s.fill(60, 35, W, H, 'stone', (x, y) => (y === 35 ? 0.95 : y % 4 === 0 ? 0.4 : 0.58), 'quay');
  for (const x of [64, 74])
    s.fill(x, 11, x + 1, 34, 'gold', (px) => (px === x ? 0.85 : 0.35), 'crane');
  s.line(65, 34, 74, 22, 'gold', 0.4, 'brace');
  s.line(65, 22, 74, 34, 'gold', 0.4, 'brace');
  s.fill(64, 21, 75, 21, 'gold', 0.8, 'crane');
  s.fill(24, 10, 79, 11, 'gold', (x, y) => (y === 10 ? 0.9 : 0.3), 'crane');
  s.line(70, 3, 26, 10, 'gold', 0.35, 'stay');
  s.line(70, 3, 79, 10, 'gold', 0.35, 'stay');
  s.fill(69, 3, 70, 10, 'gold', 0.7, 'crane');
  s.fill(41, 12, 41, 14, 'dark', 0.1, 'cable');
  return s;
}

function security() {
  const s = new Scene(W, H);
  sky(s, 34, 0.86, 0.5);
  for (const [x, w, h, l] of [
    [0, 12, 24, 0.42],
    [12, 9, 17, 0.52],
    [21, 13, 21, 0.38],
    [34, 8, 13, 0.55],
    [42, 14, 19, 0.44],
    [56, 10, 26, 0.36],
    [66, 14, 16, 0.5],
  ]) {
    s.fill(x, 34 - h, x + w - 1, 34, 'steel', (px) => (px === x ? l + 0.2 : l), `block${x}`);
    for (let y = 37 - h; y < 28; y += 4)
      for (let k = x + 2; k < x + w - 2; k += 3)
        s.fill(
          k,
          y,
          k,
          y + 1,
          (k * 7 + y) % 5 === 0 ? 'gold' : 'dark',
          (k * 7 + y) % 5 === 0 ? 0.95 : 0.12,
          'window',
        );
  }
  s.fill(
    0,
    34,
    W,
    H,
    'stone',
    (x, y) => ((x * 3 + y * 7) % 23 === 0 ? 0.3 : 0.52 - (y - 34) * 0.012),
    'road',
  );
  s.fill(0, 34, W, 34, 'stone', 0.85, 'kerb');
  // armoured car
  s.ell(30, 39, 25, 2, 'dark', 0.12, 'shadow');
  const body = (x, y) => x >= 8 + Math.max(0, 25 - y) * 1.1 && x <= 53 - Math.max(0, 24 - y) * 1.6;
  s.fill(
    6,
    17,
    54,
    33,
    'olive',
    (x, y) => (y < 19 ? 1 : y < 25 ? 0.68 : 0.42) - (x > 40 ? 0.14 : 0),
    'body',
    body,
  );
  s.fill(8, 25, 53, 25, 'olive', 0.95, 'edge');
  s.fill(
    22,
    11,
    37,
    16,
    'olive',
    (x, y) => (y === 11 ? 1 : x < 29 ? 0.72 : 0.42),
    'turret',
    (x, y) => Math.abs(x - 29.5) <= 5.5 + (y - 11) * 0.5,
  );
  s.fill(37, 13, 53, 14, 'dark', (x, y) => (y === 13 ? 0.7 : 0.15), 'barrel');
  s.fill(52, 12, 54, 15, 'dark', 0.3, 'muzzle');
  s.fill(41, 20, 45, 22, 'dark', 0.08, 'slit');
  s.fill(15, 21, 19, 23, 'dark', 0.3, 'hatch');
  s.fill(29, 5, 29, 10, 'dark', 0.15, 'aerial');
  for (const x of [14, 25, 37, 48]) {
    s.ell(x, 34, 4.2, 4.2, 'dark', (px, py) => (px + py < x + 32 ? 0.4 : 0.12), 'tyre');
    s.ell(x, 34, 1.7, 1.7, 'steel', 0.75, 'hub');
  }
  // the soldier and the barrier
  s.fill(65, 21, 70, 29, 'olive', (x) => (x < 67 ? 0.75 : 0.35), 'coat');
  s.fill(65, 30, 67, 38, 'olive', 0.5, 'leg');
  s.fill(69, 30, 70, 38, 'olive', 0.25, 'leg2');
  s.fill(64, 38, 67, 39, 'dark', 0.2, 'boot');
  s.fill(69, 38, 71, 39, 'dark', 0.1, 'boot2');
  s.ell(67.5, 18, 2, 2.4, 'skin', (x) => (x < 68 ? 0.8 : 0.35), 'face');
  s.ell(67.5, 16, 3.2, 2.2, 'olive', (x) => (x < 68 ? 0.9 : 0.4), 'helmet');
  s.line(62, 29, 72, 20, 'dark', 0.08, 'rifle');
  s.line(63, 29, 72, 21, 'dark', 0.08, 'rifle');
  for (let x = 54; x < W; x++)
    for (let y = 31; y < 34; y++)
      s.put(
        x,
        y,
        Math.floor((x + y) / 4) % 2 ? 'red' : 'paper',
        Math.floor((x + y) / 4) % 2 ? 0.6 : 1,
        Math.floor((x + y) / 4) % 2 ? 'spot' : 'bar',
      );
  s.fill(76, 28, 78, 40, 'steel', (x) => (x === 76 ? 0.9 : 0.4), 'post');
  return s;
}

// ---------- people and things the pictures share ----------
/** A standing figure, `h` tall, its feet at y; lit from the left. */
function person(s, x, y, h, coat = 'dark', hair = 'dark', skin = 'skin', cap = false) {
  const u = h / 20;
  const top = y - h;
  const side = (lit, dim) => (px) => (px < x ? lit : dim);
  s.fill(x - 2.4 * u, y - 9 * u, x - 0.6 * u, y, 'dark', 0.45, 'leg');
  s.fill(x + 0.6 * u, y - 9 * u, x + 2.2 * u, y, 'dark', 0.2, 'leg');
  s.fill(
    x - 3.6 * u,
    top + 5 * u,
    x + 3.4 * u,
    y - 8 * u,
    coat,
    side(0.78, 0.4),
    'coat',
    (px, py) => Math.abs(px - x) <= 2.4 * u + (py - top - 5 * u) * 0.5,
  );
  s.fill(x - 0.5, top + 4 * u, x + 0.5, top + 7 * u, 'paper', 0.8, 'shirt');
  s.ell(x, top + 2.4 * u, 1.8 * u, 2.3 * u, skin, side(0.85, 0.4), 'face');
  s.fill(x - 1.9 * u, top - 0.4 * u, x + 2 * u, top + 1.1 * u, hair, side(0.6, 0.2), 'hair');
  if (cap) s.fill(x - 3 * u, top + 1.2 * u, x + 1.8 * u, top + 1.2 * u, 'dark', 0.1, 'peak');
}
/** An invented flag on a pole, split corner to corner. No crosses: at this size they are real ones. */
function flag(s, x, top, foot, upper, lower) {
  s.fill(x, top, x, foot, 'steel', 0.8, 'pole');
  for (let y = 0; y < 5; y++)
    for (let k = 0; k < 7; k++)
      s.put(
        x + 1 + k,
        top + 1 + y,
        k * 0.7 > y ? upper : lower,
        k === 3 || k === 6 ? 0.5 : 0.78,
        'flag',
      );
}
const windows = (s, x0, y0, x1, y1, dx, dy, w, h, ramp, light) => {
  for (let y = y0; y <= y1; y += dy)
    for (let x = x0; x <= x1; x += dx) s.fill(x, y, x + w - 1, y + h - 1, ramp, light, 'window');
};

/** The chamber: a speech, seen over the members' heads. */
function chamber() {
  const s = new Scene(W, H);
  s.fill(
    0,
    0,
    W,
    H,
    'wood',
    (x, y) => (x % 10 === 0 ? 0.15 : x % 10 === 1 ? 0.62 : 0.42) - (y > 28 ? 0.15 : 0),
    'panel',
  );
  s.fill(0, 0, W, 1, 'gold', (x, y) => (y ? 0.35 : 0.75), 'cornice');
  s.fill(27, 2, 52, 24, 'navy', (x) => (x % 4 === 0 ? 0.3 : 0.62), 'curtain');
  for (const [x, r] of [
    [20, 'red'],
    [58, 'teal'],
  ]) {
    s.fill(x, 4, x, 27, 'gold', 0.8, 'pole');
    s.fill(
      x + 1,
      5,
      x + 5,
      22,
      r,
      (px, y) => ((px + (y >> 3)) % 3 === 0 ? 0.35 : 0.7),
      'drape',
      (px, y) => px - x < 6 - (y - 5) * 0.12,
    );
  }
  person(s, 39.5, 36, 23, 'dark', 'steel');
  s.line(43, 21, 48, 16, 'dark', 0.45, 'arm');
  s.line(43, 22, 48, 17, 'dark', 0.3, 'arm');
  s.ell(48.5, 15.5, 1, 1, 'skin', 0.8, 'hand');
  s.fill(30, 25, 49, 25, 'gold', 0.8, 'desk');
  s.fill(31, 26, 48, 38, 'wood', (x) => (x < 40 ? 0.85 : 0.6), 'desk');
  s.fill(35, 28, 44, 34, 'wood', 0.35, 'desk');
  s.ell(39.5, 31, 3, 2.6, 'gold', (x) => (x < 40 ? 0.95 : 0.6), 'crest');
  for (const x of [35, 44]) s.line(x, 25, x + (x < 40 ? 2 : -2), 21, 'dark', 0.1, 'mic');
  for (let row = 0; row < 2; row++)
    for (let i = 0; i < 9 - row; i++) {
      const x = 4 + i * 9 + row * 4.5;
      const y = 36 + row * 5;
      const hair = ['dark', 'wood', 'steel', 'dark', 'gold'][(i * 3 + row) % 5];
      s.ell(
        x,
        y + 6,
        4.4,
        4,
        ['navy', 'dark', 'steel'][(i + row) % 3],
        (px) => (px < x ? 0.5 : 0.2),
        'back',
      );
      s.ell(x, y, 2.3, 2.6, hair, (px) => (px < x ? 0.62 : 0.25), 'head');
    }
  return s;
}

/** A works with its chimneys, and a lorry at the gate. */
function factory() {
  const s = new Scene(W, H);
  sky(s, 34);
  for (const [cx, cy, r] of [
    [20, 4, 3],
    [26, 3, 4],
    [33, 2, 5],
    [35, 6, 3],
    [42, 4, 4],
    [50, 3, 5],
  ])
    s.ell(cx, cy, r, r * 0.6, 'steel', (x, y) => (y < cy ? 0.95 : 0.6), 'smoke');
  for (const x of [14, 29]) {
    s.fill(
      x,
      6,
      x + 4,
      24,
      'red',
      (px, y) => (px === x ? 0.9 : px > x + 2 ? 0.3 : 0.6) - (y % 6 === 0 ? 0.15 : 0),
      'stack',
    );
    s.fill(x, 8, x + 4, 9, 'paper', (px) => (px > x + 2 ? 0.4 : 0.9), 'stack');
  }
  // the saw-tooth roof
  for (let k = 0; k < 5; k++) {
    const x0 = 5 + k * 11;
    for (let y = 15; y <= 22; y++) {
      s.fill(x0, y, x0 + 10, y, 'teal', 0.5, 'roof', (x) => x - x0 >= (22 - y) * 1.4);
      s.fill(x0 + 10, y, x0 + 10, y, 'dark', 0.2, 'roof');
    }
    s.line(x0, 22, x0 + 10, 15, 'steel', 0.95, 'ridge');
  }
  s.fill(
    5,
    23,
    59,
    35,
    'wood',
    (x, y) => ((x + (y % 4 < 2 ? 0 : 3)) % 6 === 0 || y % 2 === 0 ? 0.55 : 0.72),
    'wall',
  );
  windows(s, 8, 26, 52, 26, 6, 9, 4, 3, 'gold', 0.95);
  s.fill(40, 25, 50, 35, 'dark', (x, y) => (y % 2 ? 0.4 : 0.7), 'gate');
  s.fill(
    0,
    36,
    W,
    H,
    'stone',
    (x, y) => (y === 36 ? 0.85 : (x * 5 + y * 3) % 19 === 0 ? 0.3 : 0.48),
    'road',
  );
  s.fill(0, 41, W, 41, 'paper', 0.95, 'lane', (x) => x % 9 < 5);
  // the lorry
  s.fill(48, 23, 66, 34, 'navy', (x, y) => (y === 23 ? 1 : x < 50 ? 0.9 : 0.6), 'box');
  s.fill(51, 27, 63, 29, 'paper', 0.95, 'box');
  s.fill(
    67,
    26,
    74,
    34,
    'red',
    (x, y) => (y === 26 ? 1 : 0.65),
    'cab',
    (x, y) => x <= 71 + (y - 26) * 0.6,
  );
  s.fill(70, 28, 73, 30, 'navy', 1, 'glass');
  s.fill(47, 35, 75, 35, 'dark', 0.1, 'frame');
  for (const x of [52, 57, 71]) {
    s.ell(x, 36, 2.7, 2.7, 'dark', 0.3, 'tyre');
    s.ell(x, 36, 1, 1, 'steel', 0.8, 'hub');
  }
  person(s, 40, 40, 13, 'gold', 'gold');
  return s;
}

/** A police cordon at night. */
function cordon() {
  const s = new Scene(W, H);
  s.fill(0, 0, W, H, 'night', (x, y) => 0.2 + y * 0.016, 'sky');
  for (const [x, w, top, l] of [
    [0, 18, 4, 0.55],
    [18, 14, 11, 0.42],
    [32, 21, 2, 0.62],
    [53, 12, 14, 0.42],
    [65, 15, 6, 0.55],
  ]) {
    s.fill(
      x,
      top,
      x + w - 1,
      33,
      'steel',
      (px, y) => (px === x || y === top ? l + 0.2 : l) - 0.1,
      'block',
    );
    for (let y = top + 3; y < 26; y += 5)
      for (let k = x + 2; k < x + w - 3; k += 4) {
        const on = (k * 3 + y * 7) % 11 < 3;
        s.fill(k, y, k + 1, y + 2, on ? 'gold' : 'night', on ? 0.95 : 0.2, 'window');
      }
  }
  s.fill(
    38,
    22,
    46,
    33,
    'gold',
    (x, y) => (y === 22 || x === 38 || x === 46 ? 0.35 : 0.95),
    'door',
  );
  s.fill(
    0,
    34,
    W,
    H,
    'night',
    (x, y) => (y === 34 ? 0.95 : (x + y * 3) % 13 === 0 ? 0.95 : 0.55),
    'road',
  );
  // the car
  s.fill(6, 29, 36, 35, 'paper', (x, y) => (y < 31 ? 0.95 : 0.55), 'car');
  s.fill(
    12,
    24,
    28,
    29,
    'paper',
    0.8,
    'car',
    (x, y) => x >= 12 + (29 - y) * 0.7 && x <= 29 - (29 - y) * 0.6,
  );
  s.fill(
    14,
    25,
    26,
    28,
    'navy',
    (x) => (x === 20 ? 0 : 0.95),
    'glass',
    (x, y) => x >= 13 + (29 - y) * 0.7 && x <= 27 - (29 - y) * 0.6,
  );
  s.fill(6, 31, 36, 32, 'navy', 0.6, 'stripe');
  s.fill(17, 22, 19, 23, 'red', 0.95, 'lamp');
  s.fill(21, 22, 23, 23, 'sky', 0.6, 'lamp');
  for (const [x, r] of [
    [15, 'red'],
    [25, 'sky'],
  ])
    for (let k = 1; k < 7; k++)
      for (const d of [-1, 0, 1])
        s.put(x + (x < 20 ? -k : k) * 1.4, 22 + d * k * 0.45, r, 0.6, 'glow');
  s.fill(35, 30, 36, 31, 'gold', 1, 'lamp');
  for (const x of [12, 30]) {
    s.ell(x, 36, 3, 3, 'dark', 0.1, 'tyre');
    s.ell(x, 36, 1.1, 1.1, 'steel', 0.8, 'hub');
  }
  person(s, 52, 40, 20, 'navy', 'navy', 'skin', true);
  person(s, 68, 39, 18, 'navy', 'navy', 'skin', true);
  for (let x = 38; x < W; x++) {
    const y = Math.round(33 + Math.sin(((x - 38) / 42) * Math.PI) * 2);
    for (let k = 0; k < 2; k++) s.put(x, y + k, (x + k) % 6 < 3 ? 'red' : 'paper', 0.85, 'tape');
  }
  return s;
}

/** A march: banners without words, because the picture serves many causes. */
function march() {
  const s = new Scene(W, H);
  sky(s, 30);
  cloud(s, 40, 5);
  for (const [x, w, top, r] of [
    [0, 13, 5, 'red'],
    [13, 11, 10, 'stone'],
    [58, 10, 8, 'gold'],
    [68, 12, 3, 'stone'],
  ]) {
    s.fill(x, top, x + w - 1, 32, r, (px) => (px === x ? 0.95 : x > 40 ? 0.45 : 0.68), 'house');
    windows(s, x + 2, top + 3, x + w - 4, 26, 4, 6, 2, 3, 'dark', 0.3);
  }
  s.fill(24, 24, 57, 32, 'stone', 0.75, 'street');
  s.ell(33, 23, 5, 5, 'olive', (x, y) => (x + y < 56 ? 0.95 : 0.5), 'tree');
  s.ell(50, 24, 4, 4, 'olive', (x, y) => (x + y < 74 ? 0.95 : 0.5), 'tree');
  s.fill(0, 31, W, H, 'stone', 0.45, 'road');
  for (const [x, y, w, h, r] of [
    [5, 15, 9, 6, 'paper'],
    [21, 12, 8, 6, 'gold'],
    [44, 14, 10, 6, 'paper'],
    [62, 12, 8, 7, 'teal'],
    [72, 17, 7, 5, 'paper'],
  ]) {
    s.fill(x + w / 2, y + h, x + w / 2, 34, 'wood', 0.7, 'stick');
    s.fill(
      x,
      y,
      x + w - 1,
      y + h - 1,
      r,
      (px, py) => (py === y ? 1 : px === x + w - 1 ? 0.4 : 0.85),
      'placard',
    );
    s.fill(x + 2, y + 2, x + w - 3, y + 2, 'dark', 0.4, 'scrawl');
    s.fill(x + 2, y + 4, x + w - 4, y + 4, 'dark', 0.4, 'scrawl');
  }
  crowd(s, 27, 12, 4);
  s.fill(
    10,
    35,
    69,
    41,
    'red',
    (x, y) => (y === 35 ? 1 : (x + (y >> 1)) % 13 < 2 ? 0.4 : 0.68),
    'banner',
  );
  for (let x = 17; x < 62; x += 6)
    for (let k = 0; k < 5; k++)
      s.fill(
        x + 2 - Math.abs(k - 2),
        36 + k,
        x + 3 - Math.abs(k - 2),
        36 + k,
        'paper',
        0.95,
        'device',
      );
  for (const x of [8, 71]) s.ell(x, 37, 2.4, 3, 'skin', 0.7, 'hand');
  return s;
}

/** Market day. */
function market() {
  const s = new Scene(W, H);
  sky(s, 26);
  cloud(s, 60, 5, 0.8);
  for (const [x, w, top, r, l] of [
    [0, 15, 8, 'gold', 0.6],
    [15, 13, 4, 'stone', 0.7],
    [28, 16, 9, 'red', 0.62],
    [44, 12, 6, 'stone', 0.6],
    [56, 24, 11, 'teal', 0.6],
  ]) {
    s.fill(x, top, x + w - 1, 34, r, (px) => (px === x ? l + 0.25 : l), 'house');
    for (let y = 0; y < 3; y++)
      s.fill(x + y, top - 1 - y, x + w - 1 - y, top - 1 - y, 'wood', y === 2 ? 0.8 : 0.5, 'roof');
    windows(s, x + 2, top + 3, x + w - 4, 18, 5, 6, 2, 3, 'dark', 0.35);
  }
  s.fill(0, 34, W, H, 'stone', (x, y) => ((x + (y % 2) * 3) % 6 === 0 ? 0.42 : 0.62), 'cobbles');
  for (const [x, r] of [
    [2, 'red'],
    [29, 'teal'],
    [55, 'gold'],
  ]) {
    for (const px of [x + 1, x + 21]) s.fill(px, 24, px, 38, 'wood', 0.7, 'post');
    s.fill(x + 2, 25, x + 20, 31, 'dark', 0.15, 'shade');
    for (let y = 18; y <= 24; y++)
      for (let px = x - (y > 20 ? 1 : 0); px <= x + 22 + (y > 20 ? 1 : 0); px++) {
        const stripe = Math.floor((px - x + 1) / 3) % 2;
        if (y < 24 || (px - x + 1) % 3 !== 2)
          s.put(px, y, stripe ? 'paper' : r, y === 18 ? 1 : y > 22 ? 0.5 : 0.8, 'awning');
      }
    s.fill(
      x + 1,
      32,
      x + 21,
      38,
      'wood',
      (_, y) => (y === 32 ? 0.95 : y % 3 === 0 ? 0.3 : 0.6),
      'stall',
    );
    for (let k = 0; k < 9; k++)
      s.ell(
        x + 3 + k * 2.1,
        30.5 - (k % 2),
        1.2,
        1.2,
        ['red', 'olive', 'gold'][Math.floor(k / 3)],
        0.9,
        'fruit',
      );
  }
  person(s, 12, 32, 9, 'paper', 'wood');
  person(s, 40, 32, 9, 'paper', 'dark');
  person(s, 26, 43, 17, 'navy', 'dark');
  person(s, 51, 43, 17, 'red', 'gold');
  person(s, 57, 43, 11, 'olive', 'gold');
  person(s, 76, 42, 16, 'steel', 'steel');
  return s;
}

/** Microphones. */
function microphones() {
  const s = new Scene(W, H);
  s.fill(0, 0, W, H, 'navy', (x) => (x % 8 < 2 ? 0.2 : x % 8 < 5 ? 0.5 : 0.7), 'curtain');
  s.ell(40, 40, 17, 18, 'dark', (x) => (x < 40 ? 0.8 : 0.35), 'coat');
  for (let y = 22; y < 40; y++)
    s.fill(
      40 - (40 - y) * 0.3,
      y,
      40 + (40 - y) * 0.3,
      y,
      'paper',
      (x) => (x < 41 ? 1 : 0.6),
      'shirt',
    );
  s.fill(39, 25, 41, 40, 'red', (x) => (x < 41 ? 0.75 : 0.4), 'tie');
  s.fill(37, 19, 43, 24, 'skin', 0.4, 'neck');
  s.ell(40, 13, 6, 8, 'skin', (x, y) => 0.95 - (x - 34) * 0.055 - (y > 17 ? 0.15 : 0), 'face');
  s.ell(40, 7, 6.8, 4, 'steel', (x) => (x < 41 ? 0.9 : 0.4), 'hair');
  s.fill(45, 7, 46, 13, 'steel', 0.35, 'hair');
  for (const x of [36, 42]) {
    s.fill(x, 13, x + 1, 13, 'dark', 0.1, 'eye');
    s.fill(x - 1, 11, x + 2, 11, 'steel', 0.4, 'brow');
  }
  s.fill(39, 13, 39, 16, 'skin', 0.35, 'nose');
  s.fill(37, 18, 42, 18, 'red', 0.3, 'mouth');
  // the microphones, each with its station's colour
  for (const [x, y, dx, r] of [
    [22, 30, -7, 'red'],
    [30, 33, -4, 'gold'],
    [37, 35, -1, 'teal'],
    [45, 34, 3, 'paper'],
    [52, 32, 6, 'olive'],
    [59, 29, 9, 'red'],
  ]) {
    s.line(x, y + 3, x + dx, H + 4, 'dark', 0.1, 'handle');
    s.line(x + 1, y + 3, x + dx + 1, H + 4, 'dark', 0.5, 'handle');
    s.fill(
      x - 2,
      y + 2,
      x + 3,
      y + 6,
      r,
      (px, py) => (py === y + 2 ? 1 : px < x + 1 ? 0.8 : 0.45),
      'cube',
    );
    s.ell(x + 0.5, y - 1, 2.5, 3, 'dark', (px, py) => ((px + py) % 2 ? 0.4 : 0.75), 'foam');
  }
  // photographers and a flash
  for (const [x, d] of [
    [7, 1],
    [72, -1],
  ]) {
    s.ell(x, 40, 9, 11, 'dark', 0.3, 'back');
    s.ell(x, 25, 4, 5, 'wood', (px) => (px < x ? 0.6 : 0.25), 'head');
    s.fill(x + d * 3 - 3, 22, x + d * 3 + 3, 27, 'dark', 0.1, 'camera');
    s.ell(x + d * 7, 24.5, 1.8, 2, 'steel', 0.75, 'lens');
  }
  for (let a = 0; a < 8; a++)
    for (let k = 0; k < (a % 2 ? 4 : 8); k++)
      s.put(
        11 + Math.cos((a * Math.PI) / 4) * k,
        16 + Math.sin((a * Math.PI) / 4) * k,
        'paper',
        1,
        'flash',
      );
  s.ell(11, 16, 2.6, 2.6, 'paper', 1, 'flash');
  return s;
}

/** The presses running. */
function presses() {
  const s = new Scene(W, H);
  s.fill(0, 0, W, 35, 'steel', (x, y) => (x % 16 === 0 ? 0.2 : 0.38) - (y < 4 ? 0.2 : 0), 'hall');
  for (const x of [8, 24, 40, 56, 72]) {
    s.fill(x - 3, 2, x + 3, 3, 'gold', 1, 'lamp');
    s.fill(x, 0, x, 1, 'dark', 0.1, 'cord');
  }
  s.fill(0, 36, W, H, 'wood', (x, y) => (y === 36 ? 0.8 : x % 7 === 0 ? 0.25 : 0.45), 'floor');
  s.fill(3, 9, 54, 36, 'teal', (x, y) => (y < 11 || x < 5 ? 0.95 : 0.55), 'frame');
  s.fill(6, 12, 51, 34, 'dark', 0.2, 'inside');
  const drum = (cx, cy, r) => {
    s.ell(cx, cy, r, r, 'steel', (x, y) => 0.9 - (x - cx + (y - cy) + r) * (0.38 / r), 'drum');
    s.ell(cx, cy, r * 0.25, r * 0.25, 'dark', 0.1, 'axle');
  };
  drum(14, 20, 7);
  drum(28, 21, 7);
  drum(42, 20, 6);
  drum(21, 30, 3.5);
  drum(35, 30, 3.5);
  // the paper runs over one drum and under the next
  const way = [
    [0, 12],
    [14, 12],
    [20, 16],
    [22, 26],
    [28, 29],
    [34, 26],
    [36, 15],
    [42, 13],
    [48, 18],
    [50, 31],
    [64, 33],
  ];
  for (let k = 1; k < way.length; k++)
    for (let d = 0; d < 2; d++)
      s.line(
        way[k - 1][0],
        way[k - 1][1] + d,
        way[k][0],
        way[k][1] + d,
        'paper',
        d ? 0.6 : 1,
        'web',
      );
  s.fill(47, 13, 49, 15, 'red', 0.95, 'button');
  s.fill(47, 18, 49, 20, 'olive', 0.95, 'button');
  // bundles coming off the end
  for (const [x, y] of [
    [58, 35],
    [58, 30],
    [70, 35],
  ]) {
    s.fill(
      x,
      y,
      x + 10,
      y + 5,
      'paper',
      (px, py) => (py === y ? 1 : px > x + 8 ? 0.2 : py % 2 ? 0.75 : 0.4),
      'bundle',
    );
    s.fill(x + 5, y, x + 5, y + 5, 'red', 0.6, 'string');
  }
  person(s, 73, 35, 20, 'navy', 'wood');
  return s;
}

/** An arrival: the aeroplane, the carpet and a handshake. */
function arrival() {
  const s = new Scene(W, H);
  sky(s, 32);
  cloud(s, 14, 5, 0.8);
  cloud(s, 58, 6);
  s.fill(0, 28, W, 31, 'olive', (_, y) => (y === 28 ? 0.9 : 0.55), 'grass');
  s.fill(
    0,
    32,
    W,
    H,
    'stone',
    (x, y) => (y === 32 ? 0.9 : (x + y * 5) % 27 === 0 ? 0.35 : 0.58),
    'apron',
  );
  s.fill(4, 37, 50, 37, 'dark', 0.35, 'shadow');
  // the aeroplane, nose to the right
  s.fill(
    2,
    4,
    13,
    18,
    'navy',
    (x) => (x < 8 ? 0.9 : 0.55),
    'fin',
    (x, y) => x >= 2 + (y - 4) * 0.15 && x <= 6 + (y - 4) * 0.62,
  );
  s.fill(
    3,
    16,
    57,
    27,
    'paper',
    (x, y) => (y < 19 ? 1 : y < 24 ? 0.72 : 0.2),
    'body',
    (x, y) => ((x - 30) / 28) ** 4 + ((y - 21.5) / 6) ** 2 <= 1,
  );
  s.fill(3, 23, 57, 23, 'navy', 0.7, 'stripe');
  windows(s, 12, 20, 40, 20, 3, 5, 1, 2, 'navy', 0.2);
  s.fill(53, 19, 56, 20, 'navy', 0.3, 'cockpit');
  s.fill(
    18,
    25,
    38,
    27,
    'steel',
    (_, y) => (y === 25 ? 0.95 : 0.4),
    'wing',
    (x, y) => x > 16 + (y - 25) * 4,
  );
  s.ell(31, 29, 5, 2.3, 'steel', (x, y) => (y < 29 ? 0.95 : 0.4), 'engine');
  s.fill(35, 28, 36, 30, 'dark', 0.1, 'engine');
  for (const x of [22, 49]) {
    s.fill(x, 28, x, 34, 'steel', 0.5, 'strut');
    s.ell(x, 35, 1.8, 1.8, 'dark', 0.15, 'wheel');
  }
  // the steps
  s.fill(44, 18, 47, 25, 'dark', 0.2, 'doorway');
  for (let k = 0; k < 11; k++)
    s.fill(46 + k, 25 + k, 49 + k, 25 + k, 'steel', k % 2 ? 0.5 : 1, 'step');
  s.line(47, 20, 58, 31, 'gold', 0.7, 'rail');
  s.fill(54, 38, W, 41, 'red', (_, y) => (y === 38 ? 0.95 : 0.6), 'carpet');
  person(s, 63, 39, 18, 'dark', 'steel');
  person(s, 73, 39, 18, 'teal', 'wood');
  s.fill(65, 30, 71, 30, 'skin', 0.75, 'hands');
  flag(s, 60, 8, 32, 'red', 'gold');
  flag(s, 70, 8, 32, 'teal', 'paper');
  return s;
}

/** The summit: a row of flags before the conference hall. */
function summit() {
  const s = new Scene(W, H);
  sky(s, 32);
  cloud(s, 10, 5, 0.7);
  s.fill(
    4,
    12,
    75,
    32,
    'navy',
    (x, y) => ((x - 4) % 6 === 0 ? 0.95 : y % 5 === 2 ? 0.2 : (x + y) % 13 < 4 ? 0.95 : 0.6),
    'glass',
    (x, y) => y >= 12 + ((x - 40) / 36) ** 2 * 6,
  );
  for (let x = 2; x <= 77; x++)
    s.fill(
      x,
      9 + ((x - 40) / 36) ** 2 * 6,
      x,
      12 + ((x - 40) / 36) ** 2 * 6,
      'stone',
      (_, y) => (y < 10.5 + ((x - 40) / 36) ** 2 * 6 ? 1 : 0.55),
      'roof',
    );
  s.fill(33, 24, 46, 32, 'dark', (x) => (x === 39 || x === 40 ? 0.7 : 0.2), 'door');
  s.fill(31, 22, 48, 23, 'stone', (_, y) => (y === 22 ? 1 : 0.5), 'porch');
  s.fill(
    0,
    32,
    W,
    H,
    'stone',
    (x, y) => (y === 32 ? 1 : (x + y * 2) % 12 === 0 ? 0.4 : 0.66),
    'plaza',
  );
  s.fill(36, 33, 43, H, 'red', (x) => (x === 36 ? 0.95 : 0.62), 'carpet');
  const flags = [
    ['red', 'gold'],
    ['teal', 'paper'],
    ['gold', 'navy'],
    ['navy', 'paper'],
    ['olive', 'gold'],
    ['paper', 'red'],
  ];
  flags.forEach(([a, b], i) => flag(s, 3 + i * 9 + (i > 2 ? 21 : 0), 15, 35, a, b));
  // the cars
  for (const x of [6, 52]) {
    s.fill(x, 37, x + 22, 40, 'dark', (_, y) => (y === 37 ? 0.95 : 0.3), 'car');
    s.fill(
      x + 5,
      34,
      x + 16,
      36,
      'dark',
      0.5,
      'car',
      (px, y) => px >= x + 5 + (36 - y) && px <= x + 16 - (36 - y),
    );
    s.fill(x + 7, 35, x + 14, 36, 'sky', 0.5, 'glass', (px) => px !== x + 10);
    for (const w of [x + 5, x + 17]) {
      s.ell(w, 41, 2.2, 2.2, 'dark', 0.05, 'tyre');
      s.ell(w, 41, 0.8, 0.8, 'steel', 0.9, 'hub');
    }
    s.fill(x + 21, 38, x + 22, 38, 'gold', 1, 'lamp');
  }
  return s;
}

// ---------- pictures for one event or demand ----------
/** Rooftops in brown water, and a boat. */
function flood() {
  const s = new Scene(W, H);
  s.fill(
    0,
    0,
    W,
    24,
    'steel',
    (x, y) => 0.75 - y * 0.008 - ((x + y * 7) % 31 < 9 && y < 9 ? 0.25 : 0),
    'sky',
  );
  for (const [x, w, top, r] of [
    [3, 15, 14, 'red'],
    [23, 13, 17, 'stone'],
    [56, 17, 12, 'gold'],
  ]) {
    s.fill(x, top + 6, x + w - 1, 36, r, (px) => (px < x + 3 ? 0.85 : 0.6), 'house');
    for (let y = 0; y < 7; y++)
      s.fill(
        x - 2 + y,
        top + 6 - y,
        x + w + 1 - y,
        top + 6 - y,
        'wood',
        (px) => (px < x + w / 2 ? 0.85 : 0.5),
        'roof',
      );
    s.fill(x + 3, top + 9, x + 5, top + 12, 'dark', 0.3, 'window');
    s.fill(x + w - 6, top + 9, x + w - 4, top + 12, 'gold', 0.9, 'window');
  }
  s.ell(47, 20, 5, 6, 'olive', (x) => (x < 47 ? 0.9 : 0.5), 'tree');
  s.fill(
    0,
    27,
    W,
    H,
    'wood',
    (x, y) => ((x + y * 7) % 17 < 6 && y % 3 === 0 ? 0.8 : 0.42 - (y - 27) * 0.006),
    'water',
  );
  for (const x of [10, 29, 64])
    s.fill(x - 5, 28, x + 5, 28, 'gold', 0.6, 'ripple', (px) => px % 3 !== 0);
  s.line(74, 12, 74, 27, 'wood', 0.3, 'mast');
  s.fill(71, 14, 77, 14, 'wood', 0.3, 'mast');
  person(s, 32, 37, 14, 'gold', 'gold');
  person(s, 41, 37, 14, 'red', 'wood');
  s.line(28, 26, 24, 40, 'wood', 0.9, 'oar');
  s.fill(
    24,
    35,
    49,
    39,
    'red',
    (_, y) => (y === 35 ? 1 : 0.55),
    'boat',
    (x, y) => x >= 24 + (y - 35) && x <= 49 - (y - 35),
  );
  s.fill(22, 40, 51, 40, 'paper', 0.4, 'wake', (x) => x % 5 < 3);
  for (let n = 0; n < 60; n++)
    s.line(
      (n * 37) % W,
      (n * 23) % 40,
      ((n * 37) % W) - 1,
      ((n * 23) % 40) + 2,
      'sky',
      0.7,
      'rain',
    );
  return s;
}
/** A town without light, under its pylons. */
function blackout() {
  const s = new Scene(W, H);
  s.fill(0, 0, W, H, 'night', (_, y) => 0.45 + y * 0.012, 'sky');
  for (let n = 0; n < 34; n++)
    s.put((n * 29 + 7) % W, (n * 13) % 22, 'paper', n % 3 ? 0.2 : 0.95, 'star');
  s.ell(66, 8, 4.5, 4.5, 'paper', 0.9, 'moon');
  for (const [x, w, top] of [
    [0, 9, 25],
    [9, 12, 19],
    [21, 8, 28],
    [29, 14, 16],
    [43, 9, 24],
    [52, 13, 20],
    [65, 15, 26],
  ]) {
    s.fill(x, top, x + w - 1, H, 'dark', (px, y) => (px === x || y === top ? 0.7 : 0.35), 'block');
    windows(s, x + 2, top + 3, x + w - 3, 40, 3, 4, 1, 2, 'dark', 0.55);
  }
  s.fill(34, 24, 35, 26, 'gold', 0.95, 'candle');
  s.fill(57, 32, 57, 33, 'gold', 0.8, 'candle');
  for (const [x, top, h] of [
    [14, 3, 40],
    [48, 8, 35],
  ]) {
    for (const d of [-1, 1]) s.line(x, top, x + d * h * 0.16, top + h, 'steel', 0.75, 'pylon');
    for (let k = 1; k < 6; k++) {
      const y = top + (k * h) / 6;
      const r = (k * h * 0.16) / 6;
      s.line(x - r, y, x + r, y + h / 6, 'steel', 0.6, 'pylon');
      s.line(x + r, y, x - r, y + h / 6, 'steel', 0.6, 'pylon');
    }
    for (const k of [4, 8]) s.fill(x - 7, top + k, x + 7, top + k, 'steel', 0.9, 'arm');
  }
  for (let x = 21; x <= 41; x++) {
    const t = (x - 21) / 20;
    for (const d of [0, 4])
      s.put(x, 7 + d + t * 5 + Math.sin(t * Math.PI) * 5, 'steel', 0.6, 'wire');
  }
  for (let x = 55; x < W; x++)
    for (const d of [0, 4]) s.put(x, 12 + d + Math.sin((x - 55) / 16) * 5, 'steel', 0.6, 'wire');
  return s;
}
/** A telephone on a desk, late. */
function telephone() {
  const s = new Scene(W, H);
  s.fill(0, 0, W, 29, 'night', (x) => (x % 9 === 0 ? 0.3 : 0.6), 'wall');
  s.fill(48, 2, 73, 24, 'stone', 0.5, 'frame');
  s.fill(50, 4, 71, 22, 'navy', 0.3, 'window');
  for (let k = 0; k < 6; k++)
    s.fill(50 + k * 4, 13 + ((k * 5) % 6), 52 + k * 4, 22, 'dark', 0.3, 'city');
  for (const [x, y] of [
    [51, 17],
    [59, 19],
    [63, 16],
    [68, 20],
  ])
    s.put(x, y, 'gold', 0.9, 'light');
  s.fill(60, 4, 60, 22, 'stone', 0.5, 'frame');
  s.fill(
    0,
    30,
    W,
    H,
    'wood',
    (x, y) =>
      y === 30
        ? 0.98
        : Math.hypot(x - 17, (y - 34) * 2) < 24
          ? 0.78
          : (x + y * 9) % 29 < 7
            ? 0.35
            : 0.5,
    'desk',
  );
  s.fill(16, 12, 17, 33, 'gold', (x) => (x === 16 ? 0.9 : 0.5), 'stem');
  s.fill(10, 34, 23, 35, 'gold', 0.7, 'base');
  s.fill(
    5,
    5,
    28,
    12,
    'olive',
    (x, y) => (y === 12 ? 1 : x < 14 ? 0.9 : 0.6),
    'shade',
    (x, y) => Math.abs(x - 16.5) <= 5 + (y - 5) * 0.95,
  );
  s.fill(
    33,
    27,
    53,
    38,
    'dark',
    (x, y) => (y < 29 ? 0.95 : x < 37 ? 0.75 : 0.4),
    'phone',
    (x, y) => Math.abs(x - 43) <= 6 + (y - 27) * 0.45,
  );
  s.ell(43, 33, 4, 3.4, 'gold', (x, y) => (x + y < 75 ? 0.95 : 0.6), 'dial');
  s.ell(43, 33, 1.4, 1.2, 'paper', 0.9, 'dial');
  s.fill(31, 21, 55, 24, 'dark', (_, y) => (y === 21 ? 0.98 : 0.45), 'handset');
  for (const x of [31, 51])
    s.fill(x, 23, x + 4, 27, 'dark', (px) => (px === x ? 0.8 : 0.3), 'handset');
  for (let k = 0; k < 9; k++) s.put(54 + k * 1.4, 36 + (k % 2), 'dark', 0.6, 'cord');
  s.fill(60, 34, 74, 40, 'paper', (x, y) => (y === 34 ? 1 : 0.7), 'note');
  for (const y of [36, 38]) s.fill(62, y, 70, y, 'dark', 0.4, 'scrawl');
  return s;
}
/** The Synod's great church: towers and a rose window, and no emblem of any real faith. */
function cathedral() {
  const s = new Scene(W, H);
  sky(s, 36, 0.95, 0.45);
  cloud(s, 9, 8, 0.8);
  cloud(s, 71, 13, 0.8);
  for (const x of [22, 47]) {
    s.fill(
      x,
      13,
      x + 10,
      36,
      'stone',
      (px) => (px < x + 3 ? 0.95 : px > x + 7 ? 0.4 : 0.68),
      'tower',
    );
    for (let y = 0; y < 12; y++)
      s.fill(
        x + 5 - y * 0.45,
        1 + y,
        x + 5 + y * 0.45,
        1 + y,
        'teal',
        (px) => (px < x + 5 ? 0.98 : 0.5),
        'spire',
      );
    s.fill(x - 1, 13, x + 11, 13, 'stone', 1, 'ledge');
    s.fill(x + 4, 17, x + 6, 23, 'dark', 0.15, 'louvre', (px, y) => y > 17 || px === x + 5);
    s.fill(x + 4, 28, x + 6, 33, 'dark', 0.15, 'louvre', (px, y) => y > 28 || px === x + 5);
  }
  s.fill(33, 18, 46, 36, 'stone', (x) => (x < 38 ? 0.8 : 0.62), 'nave');
  for (let y = 0; y < 6; y++)
    s.fill(39.5 - y * 1.2, 12 + y, 39.5 + y * 1.2, 12 + y, 'stone', 0.9, 'gable');
  s.ell(39.5, 22, 4, 4, 'dark', 0.2, 'rose');
  for (let a = 0; a < 8; a++)
    s.ell(
      39.5 + Math.cos((a * Math.PI) / 4) * 2.4,
      22 + Math.sin((a * Math.PI) / 4) * 2.4,
      0.8,
      0.8,
      ['red', 'gold', 'teal'][a % 3],
      0.95,
      'rose',
    );
  s.put(39.5, 22, 'gold', 1, 'rose');
  s.fill(
    36,
    28,
    43,
    36,
    'wood',
    (x) => (x === 39 || x === 40 ? 0.2 : 0.7),
    'door',
    (x, y) => y > 29 || (x > 37 && x < 42),
  );
  for (const [x0, x1] of [
    [12, 21],
    [58, 67],
  ]) {
    s.fill(x0, 25, x1, 36, 'stone', x0 < 40 ? 0.75 : 0.45, 'aisle');
    s.fill(x0 + 4, 28, x0 + 5, 33, 'gold', 0.8, 'window');
  }
  for (let k = 0; k < 3; k++)
    s.fill(30 - k * 3, 37 + k, 49 + k * 3, 37 + k, 'stone', k % 2 ? 0.5 : 0.98, 'steps');
  s.fill(0, 37, 23, H, 'stone', 0.5, 'square');
  s.fill(56, 37, W, H, 'stone', 0.5, 'square');
  s.fill(24, 40, 55, H, 'stone', 0.55, 'square');
  for (const [x, y, c] of [
    [8, 43, 'dark'],
    [16, 42, 'navy'],
    [30, 43, 'steel'],
    [51, 43, 'dark'],
    [63, 42, 'red'],
    [71, 43, 'navy'],
  ])
    person(s, x, y, 9, c, 'dark');
  return s;
}
/** Lorries across a country road. */
function roadblock() {
  const s = new Scene(W, H);
  sky(s, 22);
  cloud(s, 18, 5);
  cloud(s, 62, 8, 0.7);
  for (let x = 0; x < W; x++) {
    s.fill(x, 17 - Math.round(Math.sin(x / 13) * 4), x, 30, 'navy', 0.8, 'hill');
    s.fill(
      x,
      23 - Math.round(Math.sin(x / 9 + 2) * 2),
      x,
      H,
      'olive',
      (_, y) => ((x * 3 + y * 5) % 17 === 0 ? 0.95 : 0.62),
      'field',
    );
  }
  s.fill(
    0,
    26,
    W,
    H,
    'steel',
    (x, y) => ((x * 5 + y * 3) % 23 === 0 ? 0.3 : 0.5),
    'road',
    (x, y) => Math.abs(x - 40) <= 9 + (y - 24) * 2.1,
  );
  s.fill(39, 38, 41, H, 'paper', 0.95, 'line');
  const lorry = (x, y, r, cab) => {
    s.fill(
      x + 9,
      y - 15,
      x + 32,
      y - 3,
      r,
      (px, py) => (py === y - 15 ? 1 : (px - x) % 4 === 0 ? 0.5 : 0.72),
      'box',
    );
    s.fill(
      x,
      y - 12,
      x + 8,
      y - 3,
      cab,
      (px, py) => (py === y - 12 ? 1 : 0.72),
      'cab',
      (px, py) => px >= x + Math.max(0, 3 - (py - y + 12)),
    );
    s.fill(x + 1, y - 10, x + 4, y - 7, 'navy', 0.95, 'glass');
    s.fill(x, y - 4, x + 1, y - 4, 'gold', 1, 'lamp');
    s.fill(x, y - 2, x + 32, y - 2, 'dark', 0.1, 'frame');
    for (const w of [x + 5, x + 23, x + 28]) {
      s.ell(w, y - 1, 2.5, 2.5, 'dark', 0.3, 'tyre');
      s.ell(w, y - 1, 0.9, 0.9, 'steel', 0.85, 'hub');
    }
  };
  lorry(43, 33, 'gold', 'teal');
  lorry(6, 36, 'red', 'navy');
  s.ell(66, 40, 2.6, 1.4, 'dark', 0.2, 'fire');
  for (let k = 0; k < 6; k++)
    s.put(65 + (k % 3), 39 - (k >> 1), k % 2 ? 'gold' : 'red', 0.95, 'fire');
  person(s, 60, 42, 13, 'olive', 'wood');
  person(s, 73, 43, 13, 'navy', 'dark');
  person(s, 47, 43, 13, 'wood', 'steel');
  return s;
}

// ---------- the emblems ----------
const E = 24;
/** The Courier: a letter with wings. */
function courier() {
  const s = new Scene(E, E);
  for (const side of [-1, 1])
    for (let k = 0; k < 4; k++)
      for (let n = 0; n < 7 - k; n++)
        for (let d = 0; d < 2; d++)
          s.put(
            11.5 + side * (6.5 + n * 0.8),
            9 + k * 2.6 - n * 0.9 + d,
            'paper',
            d ? 0.45 : 0.95,
            `wing${k}`,
          );
  s.fill(5, 8, 18, 18, 'paper', (x) => (x < 12 ? 1 : 0.8), 'letter');
  for (let k = 0; k <= 6; k++) {
    s.put(5 + k, 8 + k, 'dark', 0.15, 'fold');
    s.put(18 - k, 8 + k, 'dark', 0.15, 'fold');
  }
  s.ell(11.5, 14, 2, 2, 'red', (x) => (x < 12 ? 0.8 : 0.45), 'spot');
  return s;
}
/** The Herald: a trumpet with its banner. */
function herald() {
  const s = new Scene(E, E);
  s.fill(2, 6, 17, 7, 'gold', (x, y) => (y === 6 ? 0.95 : 0.35), 'tube');
  for (let x = 17; x < 23; x++) {
    const r = 1 + (x - 17) * 0.75;
    s.fill(
      x,
      Math.round(6.5 - r),
      x,
      Math.round(6.5 + r),
      'gold',
      (_, y) => (y < 6 ? 0.95 : y < 8 ? 0.65 : 0.3),
      'bell',
    );
  }
  s.fill(1, 5, 2, 8, 'gold', 0.6, 'mouthpiece');
  s.fill(
    5,
    8,
    15,
    20,
    'red',
    (x) => (x % 4 === 1 ? 0.45 : 0.72),
    'spot',
    (x, y) => y < 18 || Math.abs(x - 10) >= (y - 17) * 1.6,
  );
  s.fill(5, 8, 15, 8, 'gold', 0.8, 'fringe');
  for (let k = -2; k <= 2; k++)
    s.fill(10 - (2 - Math.abs(k)), 13 + k, 10 + (2 - Math.abs(k)), 13 + k, 'gold', 0.95, 'lozenge');
  return s;
}
/** The State Gazette: the seal of an office. */
function gazette() {
  const s = new Scene(E, E);
  const c = 11.5;
  for (let y = 0; y < E; y++)
    for (let x = 0; x < E; x++) {
      const d = Math.hypot(x - c, y - c);
      const a = Math.atan2(y - c, x - c);
      const lit = 0.62 - (x - c + (y - c)) * 0.025;
      if (d <= 11.6 + (Math.cos(a * 16) > 0 ? 0 : -1.1)) s.put(x, y, 'navy', lit, 'rim');
      if (d <= 8.8) s.put(x, y, 'paper', 0.92, 'field');
    }
  s.fill(6, 16, 17, 17, 'navy', 0.3, 'base');
  s.fill(7, 10, 16, 10, 'navy', 0.3, 'beam');
  for (const x of [7, 10, 13, 16])
    s.fill(
      x === 16 ? 15 : x,
      11,
      x === 16 ? 16 : x + 1,
      15,
      'navy',
      (px) => (px % 2 ? 0.85 : 0.4),
      'pillar',
    );
  for (let k = 0; k < 4; k++) s.fill(11 - k - 1, 6 + k, 12 + k + 1, 6 + k, 'navy', 0.55, 'gable');
  return s;
}
/** The Workers' Voice: a loudhailer in a cog. */
function workers() {
  const s = new Scene(E, E);
  const c = 11.5;
  for (let y = 0; y < E; y++)
    for (let x = 0; x < E; x++) {
      const d = Math.hypot(x - c, y - c);
      const tooth = Math.cos(Math.atan2(y - c, x - c) * 8) > 0.15;
      if (d <= (tooth ? 11.8 : 9.6) && d > 7.2)
        s.put(x, y, 'steel', 0.72 - (x - c + (y - c)) * 0.03, 'cog');
    }
  for (let x = 6; x < 17; x++) {
    const r = x < 9 ? 1.2 : 1 + (x - 8) * 0.5;
    s.fill(
      x,
      Math.round(11 - r),
      x,
      Math.round(11 + r),
      'red',
      (_, y) => (y < 11 ? 0.85 : 0.45),
      'spot',
    );
  }
  s.fill(17, 6, 17, 16, 'paper', 0.95, 'lip');
  s.fill(9, 13, 10, 17, 'dark', 0.2, 'grip');
  return s;
}

/** The game's own lit colours: a step of the ramp for how much light falls there. */
const plateInk = (s, i) => {
  const ramp = RAMPS[s.ramp[i]];
  return ramp[Math.min(ramp.length - 1, Math.floor(s.light[i] * ramp.length))];
};
/** Prints a picture with `ink`, a function of x, y and index that gives a palette colour. */
function print(s, ink, outline = 'ink2') {
  const o = new Img(s.w, s.h);
  for (let y = 0; y < s.h; y++)
    for (let x = 0; x < s.w; x++) {
      const i = y * s.w + x;
      if (s.mat[i] !== undefined) o.set(x, y, hex(C[ink(x, y, i)]));
    }
  // an emblem lies on bare paper, so it gets an outline
  return s.w === E ? o.outlined(C[outline]) : o;
}

module.exports = {
  C,
  E,
  RAMPS,
  Scene,
  plateInk,
  print,
  /** Two for each event domain (EVENT_DOMAINS in the content schema). */
  PICTURES: {
    economy: [economy, factory],
    politics: [politics, chamber],
    security: [cordon, security],
    society: [market, march],
    media: [microphones, presses],
    foreign: [arrival, summit],
  },
  /** For one event (its id) or one demand, where a picture of the subject would mislead. */
  EVENTS: {
    natural_disaster: flood,
    cyberattack_on_grid: blackout,
    bait_discreet_donor: telephone,
    'ultimatum.church': cathedral,
    'ultimatum.regions': roadblock,
  },
  EMBLEMS: { courier, herald, gazette, workers_voice: workers },
};
