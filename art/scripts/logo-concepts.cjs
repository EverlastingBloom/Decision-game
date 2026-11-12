'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node art tools, CommonJS on purpose */
// Mandate logo concepts: renders three concept lockups (3D pixel emblem + extruded wordmark)
// and their small app icons as PNGs. No dependencies; Node 18+.
// Usage: node art/scripts/logo-concepts.cjs [outDir]
const path = require('path');
const {
  hex,
  Img,
  maskFromRows,
  maskFromFn,
  scaleMask,
  BLOCK,
  slab,
  textMask,
  drawExtruded,
  renderIso,
  voxels,
  P,
  iso,
} = require('./pixel.cjs');

const OUT = process.argv[2] || path.join(__dirname, '..', 'src', 'logo', 'concepts');
const at = (name) => path.join(OUT, name);

// ---------- Concept A: Oculus (the capitol that watches) ----------
function conceptA() {
  const { V, put, box } = voxels();
  box(0, 14, 0, 14, 0, 0, 'marble');
  box(1, 13, 1, 13, 1, 1, 'marble');
  box(2, 12, 2, 12, 2, 2, 'marble');
  box(4, 10, 4, 10, 3, 8, 'cella');
  box(6, 8, 10, 10, 3, 6, 'door');
  box(10, 10, 6, 8, 3, 6, 'door');
  for (const c of [2, 4, 6, 8, 10, 12]) {
    box(c, c, 12, 12, 3, 8, 'column');
    box(12, 12, c, c, 3, 8, 'column');
    box(c, c, 2, 2, 3, 8, 'column');
    box(2, 2, c, c, 3, 8, 'column');
  }
  box(2, 12, 2, 12, 9, 9, 'marble');
  box(3, 11, 3, 11, 10, 10, 'goldtrim');
  for (let x = 3; x <= 11; x++)
    for (let y = 3; y <= 11; y++) {
      const d = Math.hypot(x - 7, y - 7);
      if (d <= 3.7) {
        put(x, y, 11, 'marble');
        put(x, y, 12, d > 2.7 && (x + y) % 2 === 0 ? 'window' : 'marble');
      }
    }
  const R = 4.7,
    cz = 12.4;
  const view = [1, 1, 0.55];
  const vn = Math.hypot(...view);
  for (let x = 2; x <= 12; x++)
    for (let y = 2; y <= 12; y++)
      for (let z = 13; z <= 18; z++) {
        const dx = x - 7,
          dy = y - 7,
          dz = z - cz;
        const d = Math.hypot(dx, dy, dz);
        if (d > R) continue;
        const dot = (dx * view[0] + dy * view[1] + dz * view[2]) / (d * vn);
        put(
          x,
          y,
          z,
          d > R - 1.3 && dot > 0.975 ? 'pupil' : d > R - 1.3 && dot > 0.9 ? 'iris' : 'dome',
        );
      }
  box(7, 7, 7, 7, 18, 19, 'column');
  put(7, 7, 20, 'goldtrim');
  const mats = {
    marble: iso(P.ivory, P.stone, P.stoneDk, P.ivoryHi, P.stone),
    column: iso(P.ivoryHi, P.ivory, P.stone, P.ivoryHi, null),
    cella: iso(P.stoneDk, P.stoneDeep, P.shadow, null, null),
    door: iso(P.shadow, P.ink, P.ink, null, null),
    window: iso(P.ink, P.ink, P.ink, null, null),
    goldtrim: iso(P.gold, P.goldMid, P.goldDk, P.goldHi, P.goldMid),
    dome: iso(P.gold, P.goldMid, P.goldDk, P.goldHi, P.goldMid),
    iris: iso(P.teal, P.tealMid, P.tealDk, null, null),
    pupil: iso(P.ink, P.ink, P.ink, null, null),
  };
  const emblem = renderIso(V, mats).outlined(P.outline);

  const font = Object.fromEntries(Object.entries(BLOCK).map(([k, v]) => [k, slab(v)]));
  const tm = textMask('MANDATE', font, 1);
  const word = new Img(tm.w + 4, tm.h + 4);
  drawExtruded(word, tm, 0, 3, 3, {
    front: P.ivory,
    hi: P.ivoryHi,
    shade: P.stone,
    top: P.gold,
    side: P.goldDk,
  });
  return { emblem, word: word.trim().outlined(P.outline) };
}

// ---------- Concept B: Seal (the decree) ----------
function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function polyMask(w, h, pts) {
  return maskFromFn(w, h, (x, y) => {
    const px = x + 0.5,
      py = y + 0.5;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i],
        [xj, yj] = pts[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  });
}
function conceptB() {
  const W = 76,
    H = 90,
    cx = 37,
    cy = 36;
  const img = new Img(W, H);
  const ribbon = { front: P.navy2, hi: P.navy1, shade: P.navy3, top: P.navy1, side: P.navyDk };
  const left = [
    [28, 50],
    [37, 56],
    [26, 86],
    [21, 80],
    [15, 85],
  ];
  drawExtruded(img, polyMask(W, H, left), 0, 0, 2, ribbon);
  drawExtruded(
    img,
    polyMask(
      W,
      H,
      left.map(([x, y]) => [2 * cx - x + 2, y]),
    ),
    0,
    0,
    2,
    ribbon,
  );
  const r = rng(7);
  const wob = Array.from({ length: 9 }, () => r() * 6.28);
  const radius = (a) =>
    29 +
    1.2 * Math.sin(7 * a + wob[0]) +
    0.8 * Math.sin(3 * a + wob[1]) +
    0.6 * Math.sin(11 * a + wob[2]);
  const disc = maskFromFn(W, H, (x, y) => {
    const dx = x + 0.5 - cx,
      dy = y + 0.5 - cy;
    return Math.hypot(dx, dy) <= radius(Math.atan2(dy, dx));
  });
  drawExtruded(
    img,
    disc,
    0,
    0,
    4,
    { front: P.wax2, hi: P.wax1, shade: P.wax3, top: P.wax1, side: P.wax4 },
    (x, y, kind) => {
      if (kind === 'hi') return null;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const l = Math.hypot(x - (cx - 11), y - (cy - 12));
      const dith = (x + y) % 2 === 0;
      if (d >= 20 && d < 22.2)
        return Math.atan2(y - cy, x - cx) > -0.6 && Math.atan2(y - cy, x - cx) < 2.4 && d >= 21.4
          ? P.wax1
          : P.wax4;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        if (Math.hypot(x + 0.5 - (cx + Math.cos(a) * 25), y + 0.5 - (cy + Math.sin(a) * 25)) < 1.1)
          return P.wax4;
      }
      if (l < 9 || (l < 11 && dith)) return P.wax1;
      if (l < 27 || (l < 30 && dith)) return P.wax2;
      if (kind === 'shade') return P.wax4;
      return P.wax3;
    },
  );
  const m = scaleMask(maskFromRows(BLOCK.M), 2);
  drawExtruded(img, m, cx - 10 - 2, cy - 10 + 2, 2, {
    front: P.gold,
    hi: P.goldHi,
    shade: P.goldMid,
    top: P.goldHi,
    side: P.goldDk,
  });
  const emblem = img.trim().outlined(P.outline);

  const tm = textMask('MANDATE', BLOCK, 2);
  const pad = 3;
  const framed = maskFromFn(tm.w + pad * 2 + 4, tm.h + pad * 2 + 4, (x, y) => {
    const fw = tm.w + pad * 2 + 4,
      fh = tm.h + pad * 2 + 4;
    if (x < 2 || y < 2 || x >= fw - 2 || y >= fh - 2) return true;
    return tm.on(x - pad - 2, y - pad - 2);
  });
  const word = new Img(framed.w + 4, framed.h + 4);
  const wr = rng(21);
  drawExtruded(
    word,
    framed,
    0,
    2,
    2,
    { front: P.wax2, hi: P.wax1, shade: P.wax3, top: P.wax1, side: P.wax4 },
    (x, y, kind) => (kind === 'front' && wr() < 0.12 ? P.wax3 : null),
  );
  return { emblem, word: word.trim().outlined(P.outline) };
}

// ---------- Concept C: Ballot (the hidden vote) ----------
function conceptC() {
  const { V, put, box } = voxels();
  box(0, 11, 0, 8, 0, 7, 'body');
  box(-1, 12, -1, 9, 8, 8, 'lid');
  for (let x = 3; x <= 8; x++) put(x, 4, 8, 'slot');
  box(4, 7, 4, 4, 9, 14, 'paper');
  put(4, 4, 14, 'fold');
  put(5, 4, 14, 'fold');
  put(4, 4, 13, 'fold');
  for (const [x, z] of [
    [5, 12],
    [7, 12],
    [6, 11],
    [5, 10],
    [7, 10],
  ])
    put(x, 4, z, 'mark');
  box(5, 6, 8, 8, 3, 5, 'plate');
  put(5, 8, 4, 'keyhole');
  box(0, 0, 0, 8, 0, 0, 'base');
  box(0, 11, 8, 8, 0, 0, 'base');
  box(11, 11, 0, 8, 0, 0, 'base');
  const mats = {
    body: iso(P.navy2, P.navy3, P.navyDk, P.navy1, P.navy3),
    lid: iso(P.navy1, P.navy2, P.navy3, P.navyHi, P.navy2),
    base: iso(P.navy3, P.navyDk, P.navyDk, null, null),
    slot: iso(P.ink, P.ink, P.ink, null, null),
    paper: iso(P.paper, P.paperMid, P.paperDk, '#ffffff', null),
    fold: iso(P.paperMid, P.paperDk, P.paperDk, null, null),
    mark: iso(P.red, P.red, '#8e2f29', null, null),
    plate: iso(P.gold, P.goldMid, P.goldDk, P.goldHi, null),
    keyhole: iso(P.ink, P.ink, P.ink, null, null),
  };
  const emblem = renderIso(V, mats).outlined(P.outline);
  const tm = textMask('MANDATE', BLOCK, 2);
  const word = new Img(tm.w + 4, tm.h + 4);
  drawExtruded(word, tm, 0, 3, 3, {
    front: P.paper,
    hi: '#ffffff',
    shade: P.paperMid,
    top: P.navy1,
    side: P.navyDk,
  });
  return { emblem, word: word.trim().outlined(P.outline) };
}

// ---------- small icons (16 px flat, 32 px with depth) ----------
const ICON16 = {
  A: maskFromRows([
    '.......##.......',
    '.......##.......',
    '.....######.....',
    '....###..###....',
    '...###.##.###...',
    '...##########...',
    '..############..',
    '................',
    '..##.##..##.##..',
    '..##.##..##.##..',
    '..##.##..##.##..',
    '..##.##..##.##..',
    '................',
    '.##############.',
    '################',
    '................',
  ]),
  B: maskFromFn(16, 16, (x, y) => Math.hypot(x + 0.5 - 8, y + 0.5 - 8) <= 7.6),
  C: maskFromRows([
    '......####......',
    '......#..#......',
    '......#.##......',
    '......####......',
    '.#####....#####.',
    '.##############.',
    '................',
    '..############..',
    '..############..',
    '..#####..#####..',
    '..#####..#####..',
    '..############..',
    '..############..',
    '..############..',
    '................',
    '................',
  ]),
};
const ICON_COLORS = {
  A: { flat: P.gold, front: P.gold, hi: P.goldHi, shade: P.goldMid, top: P.goldHi, side: P.goldDk },
  B: { flat: P.wax2, front: P.wax2, hi: P.wax1, shade: P.wax3, top: P.wax1, side: P.wax4 },
  C: { flat: P.navy1, front: P.navy1, hi: P.navyHi, shade: P.navy2, top: P.navyHi, side: P.navyDk },
};
// A second-colour mark drawn on top of the icon face (the seal's gold M).
const SEAL_M = maskFromFn(16, 16, (x, y) =>
  maskFromRows([
    '##....##',
    '###..###',
    '##.##.##',
    '##....##',
    '##....##',
    '##....##',
    '##....##',
  ]).on(x - 4, y - 4),
);
const ICON_INNER = {
  B: {
    mask: SEAL_M,
    c: {
      flat: P.gold,
      front: P.gold,
      hi: P.goldHi,
      shade: P.goldMid,
      top: P.goldHi,
      side: P.goldDk,
    },
  },
};
function icons(key) {
  const m = ICON16[key],
    c = ICON_COLORS[key],
    inner = ICON_INNER[key];
  const i16 = new Img(16, 16);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      if (m.on(x, y)) i16.set(x, y, hex(c.flat));
      if (inner && inner.mask.on(x, y)) i16.set(x, y, hex(inner.c.flat));
    }
  const m2 = scaleMask(m, 2);
  const big = new Img(36, 36);
  drawExtruded(big, m2, 0, 2, 2, c);
  if (inner) drawExtruded(big, scaleMask(inner.mask, 2), -1, 3, 1, inner.c);
  const t = big.trim();
  const i32 = new Img(Math.max(32, t.w), Math.max(32, t.h));
  i32.blit(t, ((i32.w - t.w) / 2) | 0, ((i32.h - t.h) / 2) | 0);
  return { i16, i32 };
}

function lockup(emblem, word, gap) {
  const w = Math.max(emblem.w, word.w),
    h = emblem.h + gap + word.h;
  const o = new Img(w, h);
  o.blit(emblem, ((w - emblem.w) / 2) | 0, 0);
  o.blit(word, ((w - word.w) / 2) | 0, emblem.h + gap);
  return o;
}

const concepts = { A: conceptA(), B: conceptB(), C: conceptC() };
for (const [k, c] of Object.entries(concepts)) {
  const id = k.toLowerCase();
  c.emblem.save(at(`${id}-emblem.png`));
  c.word.save(at(`${id}-wordmark.png`));
  const l = lockup(c.emblem, c.word, 8);
  l.save(at(`${id}-lockup.png`));
  l.scaled(3).save(at(`${id}-lockup@3x.png`));
  c.word.scaled(3).save(at(`${id}-wordmark@3x.png`));
  const { i16, i32 } = icons(k);
  i16.save(at(`${id}-icon16.png`));
  i32.save(at(`${id}-icon32.png`));
  i16.scaled(6).save(at(`${id}-icon16@6x.png`));
  i32.scaled(4).save(at(`${id}-icon32@4x.png`));
  console.log(
    k,
    'emblem',
    c.emblem.w + 'x' + c.emblem.h,
    'word',
    c.word.w + 'x' + c.word.h,
    'lockup',
    l.w + 'x' + l.h,
    'icon32',
    i32.w + 'x' + i32.h,
  );
}
