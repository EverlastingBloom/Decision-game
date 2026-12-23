'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node art tools, CommonJS on purpose */
// Newspaper art, concepts (DESIGN.md section 18, slice 8f): front-page pictures (80 x 44) and paper
// emblems (24 x 24). Each picture is drawn once as light and material, then printed in three ways:
//   photo     - a grey press photograph
//   engraving - line and hatching with one red ink
//   plate     - the game's own lit colours
// Usage: node art/scripts/press-concepts.cjs   -> art/src/press/concepts/*.png
const path = require('path');
const { hex, Img } = require('./pixel.cjs');
const PAL = require('../../packages/content/art/palette.json');

const C = Object.fromEntries(PAL.colors.map((c) => [c.id, c.hex]));
const OUT = path.join(__dirname, '..', 'src', 'press', 'concepts');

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

// ---------- three ways to print ----------
const plateInk = (s, i) => {
  const ramp = RAMPS[s.ramp[i]];
  return ramp[Math.min(ramp.length - 1, Math.floor(s.light[i] * ramp.length))];
};
/** How bright each pixel of the coloured picture is, 0 to 1. */
const brightness = (s) =>
  s.ramp.map((r, i) => {
    const [a, b, c] = hex(C[plateInk(s, i)]);
    return (0.3 * a + 0.59 * b + 0.11 * c) / 255;
  });
/** Too thin to have an inside: an engraver draws them as one line. */
const THIN = new Set(['crane', 'brace', 'stay', 'cable', 'aerial', 'rifle', 'pole']);
const PRINT = {
  photo(s) {
    const lum = brightness(s);
    const steps = ['ink0', 'ink2', 'ink3', 'ink4', 'paper0', 'paper1', 'paper2'];
    return (x, y, i) => {
      // more contrast than life, as newspapers print; a checker where two greys meet
      const v = Math.max(0, Math.min(0.999, (lum[i] - 0.03) * 1.25)) * (steps.length - 1);
      const f = v - Math.floor(v);
      const up = f > 0.75 || (f > 0.4 && (x + y) % 2 === 0);
      return steps[Math.floor(v) + (up ? 1 : 0)];
    };
  },
  engraving(s) {
    const lum = brightness(s);
    return (x, y, i) => {
      const m = s.mat[i];
      const l = lum[i];
      const ink = m === 'spot' ? 'red2' : 'ink1';
      if (m === 'sky')
        return y % 5 === 1 && (x * 3 + y * 7) % 23 > (y < 14 ? 5 : 13) ? 'ink4' : 'paper2';
      if (m === 'cloud') return 'paper2';
      if (THIN.has(m)) return ink;
      // a line where one thing ends, but only against something clearly lighter or darker
      const n = [i - 1, i - s.w].some((o) => s.mat[o] !== m && Math.abs((lum[o] ?? l) - l) > 0.1);
      if (n && l > 0.12) return ink;
      if (l > 0.42) return 'paper2';
      if (l > 0.22) return (x + y) % 4 === 0 ? ink : 'paper2';
      if (l > 0.09) return (x + y) % 2 === 0 ? ink : 'paper2';
      return ink;
    };
  },
  plate: (s) => (x, y, i) => plateInk(s, i),
};
function print(s, style) {
  const ink = PRINT[style](s);
  const o = new Img(s.w, s.h);
  for (let y = 0; y < s.h; y++)
    for (let x = 0; x < s.w; x++) {
      const i = y * s.w + x;
      if (s.mat[i] !== undefined) o.set(x, y, hex(C[ink(x, y, i)]));
    }
  // an emblem lies on bare paper, so it gets an outline
  return s.w === E ? o.outlined(C[style === 'engraving' ? 'ink1' : 'ink2']) : o;
}

const SCENES = { politics, economy, security };
const EMBLEMS = { courier, herald, gazette, workers_voice: workers };
for (const style of Object.keys(PRINT)) {
  for (const [name, draw] of Object.entries(SCENES))
    print(draw(), style).save(path.join(OUT, `${style}-${name}.png`));
  for (const [name, draw] of Object.entries(EMBLEMS))
    print(draw(), style).save(path.join(OUT, `${style}-mark-${name}.png`));
}
console.log('press concepts -> art/src/press/concepts');
