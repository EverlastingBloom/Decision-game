'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node art tools, CommonJS on purpose */
// Mandate global palette (DESIGN.md section 18): 32 colours in ramps, scene subsets of 8 to 12,
// a check that the logo uses only palette colours, and a colourblind confusion report.
// Usage: node art/scripts/palette.cjs   -> packages/content/art/palette.json + art/src/palette/*.png
const fs = require('fs');
const path = require('path');
const { hex, Img } = require('./pixel.cjs');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'art', 'src', 'palette');
const JSON_OUT = path.join(ROOT, 'packages', 'content', 'art', 'palette.json');

// Ramps run dark to light. Index 0 of `ink` is the outline colour (never pure black).
const RAMPS = {
  ink: ['#140f1c', '#1b1626', '#3a3249', '#574b6e', '#81788f'],
  violet: ['#7d5ba6'],
  paper: ['#bcae94', '#e2d8c3', '#fbf6ea', '#ffffff'],
  navy: ['#223054', '#33497a', '#4a679f', '#6a8ccc', '#9bbcf0'],
  teal: ['#2c7a70', '#6fd3c2'],
  gold: ['#9c6526', '#d4963f', '#f2c063', '#ffe7a8'],
  red: ['#4a1216', '#8e2f29', '#c0453b', '#e8644f'],
  skin: ['#3b2219', '#6e4230', '#a3694a', '#d49b74', '#f2c9a5'],
  green: ['#3f6b4a', '#86b06f'],
};
const ID = {};
const colors = [];
for (const [ramp, list] of Object.entries(RAMPS))
  list.forEach((h, i) => {
    const id = list.length === 1 ? ramp : `${ramp}${i}`;
    ID[id] = h;
    colors.push({ id, hex: h, ramp });
  });
if (colors.length !== 32) throw new Error(`palette must have 32 colours, has ${colors.length}`);

// Scene moods (8 to 12 colours each). Portraits and props that travel between scenes use the full palette.
const SCENES = {
  desk: {
    mood: 'warm ambers, lamp-lit wood',
    ids: ['ink0', 'ink1', 'skin0', 'skin1', 'skin2', 'gold1', 'gold2', 'gold3', 'paper0', 'paper2'],
  },
  briefing: {
    mood: 'cool terminal teal on paper',
    ids: ['ink0', 'ink1', 'ink2', 'ink4', 'teal0', 'teal1', 'navy1', 'paper0', 'paper1', 'paper2'],
  },
  parliament: {
    mood: 'muted blues, stone',
    ids: ['ink0', 'ink1', 'navy0', 'navy1', 'navy2', 'navy3', 'navy4', 'ink4', 'paper0', 'paper1'],
  },
  negotiation: {
    mood: 'green baize, brass',
    ids: [
      'ink0',
      'ink1',
      'green0',
      'green1',
      'skin1',
      'skin2',
      'gold1',
      'gold2',
      'paper1',
      'paper2',
    ],
  },
  war: {
    mood: 'map teal and green, alarm red',
    ids: ['ink0', 'ink1', 'navy0', 'teal0', 'teal1', 'green0', 'green1', 'red3', 'paper1'],
  },
  press: {
    mood: 'newsprint greys, flash white, ink red',
    ids: ['ink0', 'ink1', 'ink2', 'ink4', 'paper0', 'paper1', 'paper2', 'paper3', 'red2', 'navy2'],
  },
  backchannel: {
    mood: 'night violet, one sodium lamp',
    ids: ['ink0', 'ink1', 'ink2', 'ink3', 'violet', 'ink4', 'teal0', 'gold2', 'gold3'],
  },
  crisis: {
    mood: 'desaturated reds',
    ids: ['ink0', 'ink1', 'ink2', 'ink3', 'red0', 'red1', 'red2', 'red3', 'paper0', 'paper2'],
  },
};
for (const [k, s] of Object.entries(SCENES)) {
  if (s.ids.length < 8 || s.ids.length > 12)
    throw new Error(`scene ${k} has ${s.ids.length} colours`);
  for (const id of s.ids) if (!ID[id]) throw new Error(`scene ${k}: unknown colour ${id}`);
}

// ---------- colour science: linear RGB, OKLab, Machado (2009) full-severity CVD ----------
const lin = (c) => {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const unlin = (c) =>
  Math.round(
    255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)),
  );
const CVD = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
function simulate(h, kind) {
  const [r, g, b] = hex(h).slice(0, 3).map(lin);
  const m = CVD[kind];
  const o = m.map((row) => unlin(row[0] * r + row[1] * g + row[2] * b));
  return '#' + o.map((v) => v.toString(16).padStart(2, '0')).join('');
}
function oklab(h) {
  const [r, g, b] = hex(h).slice(0, 3).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
const dist = (a, b) => {
  const p = oklab(a),
    q = oklab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};
const lum = (h) => {
  const [r, g, b] = hex(h).slice(0, 3).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

// Colours from different ramps that collapse together under a simulation. Same-ramp neighbours are
// shading steps, so they are expected to be close and are not reported.
const CONFUSE = 0.045;
const rampOf = Object.fromEntries(colors.map((c) => [c.id, c.ramp]));
const report = {};
for (const [k, s] of Object.entries(SCENES)) {
  const pairs = [];
  for (let i = 0; i < s.ids.length; i++)
    for (let j = i + 1; j < s.ids.length; j++) {
      const a = s.ids[i],
        b = s.ids[j];
      if (rampOf[a] === rampOf[b]) continue;
      for (const kind of ['normal', 'protan', 'deutan', 'tritan']) {
        const ha = kind === 'normal' ? ID[a] : simulate(ID[a], kind);
        const hb = kind === 'normal' ? ID[b] : simulate(ID[b], kind);
        const d = dist(ha, hb);
        if (d < CONFUSE) pairs.push({ a, b, kind, d: +d.toFixed(3) });
      }
    }
  report[k] = pairs;
}

// ---------- the logo must already be in the palette ----------
const inPalette = new Set(colors.map((c) => c.hex));
const stray = new Map();
const logoDir = path.join(ROOT, 'art', 'src', 'logo', 'final');
for (const f of ['emblem.png', 'wordmark.png', 'icon-16.png', 'icon-24.png', 'icon-32.png']) {
  const img = readPNG(path.join(logoDir, f));
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      const c = img.get(x, y);
      if (!c) continue;
      const h =
        '#' +
        c
          .slice(0, 3)
          .map((v) => v.toString(16).padStart(2, '0'))
          .join('');
      if (!inPalette.has(h)) stray.set(h, (stray.get(h) || 0) + 1);
    }
}
function readPNG(file) {
  // Minimal reader for the RGBA, filter-0 PNGs that pixel.cjs writes.
  const zlib = require('zlib');
  const buf = fs.readFileSync(file);
  let p = 8,
    w = 0,
    h = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p),
      type = buf.toString('ascii', p + 4, p + 8);
    if (type === 'IHDR') {
      w = buf.readUInt32BE(p + 8);
      h = buf.readUInt32BE(p + 12);
    }
    if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const img = new Img(w, h);
  for (let y = 0; y < h; y++) {
    if (raw[y * (w * 4 + 1)] !== 0) throw new Error(`${file}: unexpected PNG filter`);
    for (let x = 0; x < w; x++) {
      const i = y * (w * 4 + 1) + 1 + x * 4;
      if (raw[i + 3]) img.set(x, y, [raw[i], raw[i + 1], raw[i + 2], raw[i + 3]]);
    }
  }
  return img;
}

// ---------- outputs ----------
const json = {
  version: 1,
  note: 'Global 32-colour palette (DESIGN.md section 18). Generated by art/scripts/palette.cjs; edit there.',
  outline: 'ink0',
  colors,
  scenes: Object.fromEntries(
    Object.entries(SCENES).map(([k, s]) => [k, { mood: s.mood, colors: s.ids }]),
  ),
};
fs.mkdirSync(path.dirname(JSON_OUT), { recursive: true });
fs.writeFileSync(JSON_OUT, JSON.stringify(json, null, 2) + '\n');

// Swatch strips: the full palette and each scene, as seen with normal vision and the three CVD types.
const SW = 12;
function strip(hexes) {
  const kinds = ['normal', 'protan', 'deutan', 'tritan'];
  const img = new Img(hexes.length * SW, kinds.length * SW + (kinds.length - 1) * 2);
  kinds.forEach((kind, r) =>
    hexes.forEach((h, i) => {
      const c = hex(kind === 'normal' ? h : simulate(h, kind));
      for (let y = 0; y < SW; y++)
        for (let x = 0; x < SW; x++) img.set(i * SW + x, r * (SW + 2) + y, c);
    }),
  );
  return img;
}
strip(colors.map((c) => c.hex))
  .scaled(2)
  .save(path.join(OUT, 'palette-cvd@2x.png'));
for (const [k, s] of Object.entries(SCENES))
  strip(s.ids.map((id) => ID[id]))
    .scaled(2)
    .save(path.join(OUT, `scene-${k}-cvd@2x.png`));
// The emblem under each simulation, side by side.
const em = readPNG(path.join(logoDir, 'emblem.png'));
const sims = new Img(em.w * 4 + 18, em.h);
['normal', 'protan', 'deutan', 'tritan'].forEach((kind, i) => {
  for (let y = 0; y < em.h; y++)
    for (let x = 0; x < em.w; x++) {
      const c = em.get(x, y);
      if (!c) continue;
      const h =
        '#' +
        c
          .slice(0, 3)
          .map((v) => v.toString(16).padStart(2, '0'))
          .join('');
      sims.set(i * (em.w + 6) + x, y, hex(kind === 'normal' ? h : simulate(h, kind)));
    }
});
sims.scaled(2).save(path.join(OUT, 'emblem-cvd@2x.png'));

console.log('palette:', colors.length, 'colours ->', path.relative(ROOT, JSON_OUT));
console.log(
  'logo pixels outside the palette:',
  stray.size ? [...stray].map(([h, n]) => `${h} x${n}`).join(', ') : 'none',
);
console.log('outline vs paper contrast:', contrast(ID.ink0, ID.paper2).toFixed(1) + ':1');
for (const [k, pairs] of Object.entries(report))
  console.log(
    `${k.padEnd(12)} ${SCENES[k].ids.length} colours, cross-ramp confusions: ${pairs.length ? pairs.map((p) => `${p.a}/${p.b} (${p.kind} ${p.d})`).join(', ') : 'none'}`,
  );
