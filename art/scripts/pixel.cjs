'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node art tools, CommonJS on purpose */
// Shared pixel-art tools for Mandate art scripts: PNG encoding, images, masks,
// oblique extrusion (front face true, depth up-right) and 2:1 isometric voxels.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ---------- PNG ----------
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(img) {
  const { w, h, px } = img;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(px.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A palette-indexed PNG (colour 0 is transparent), for files the game ships. */
function encodeIndexed(img) {
  const { w, h } = img;
  const colours = [[0, 0, 0]];
  const seen = new Map();
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = img.get(x, y);
      if (!c) continue;
      const key = c.join();
      if (!seen.has(key)) {
        seen.set(key, colours.length);
        colours.push(c.slice(0, 3));
      }
      raw[y * (w + 1) + 1 + x] = seen.get(key);
    }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 3;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('PLTE', Buffer.from(colours.flat())),
    chunk('tRNS', Buffer.from([0])),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- image ----------
const hex = (h) => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
  255,
];
class Img {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h * 4);
  }
  set(x, y, c) {
    if (!c || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.px[i] = c[0];
    this.px[i + 1] = c[1];
    this.px[i + 2] = c[2];
    this.px[i + 3] = c[3] ?? 255;
  }
  get(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
    const i = (y * this.w + x) * 4;
    return this.px[i + 3] ? [this.px[i], this.px[i + 1], this.px[i + 2], this.px[i + 3]] : null;
  }
  blit(src, ox, oy) {
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++) {
        const c = src.get(x, y);
        if (c) this.set(ox + x, oy + y, c);
      }
  }
  scaled(s) {
    const o = new Img(this.w * s, this.h * s);
    for (let y = 0; y < o.h; y++)
      for (let x = 0; x < o.w; x++) o.set(x, y, this.get((x / s) | 0, (y / s) | 0));
    return o;
  }
  trim() {
    let x0 = this.w,
      y0 = this.h,
      x1 = -1,
      y1 = -1;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        if (this.get(x, y)) {
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
    const o = new Img(x1 - x0 + 1, y1 - y0 + 1);
    for (let y = 0; y < o.h; y++)
      for (let x = 0; x < o.w; x++) o.set(x, y, this.get(x + x0, y + y0));
    return o;
  }
  // 1 px outer outline in a dark tone (never pure black)
  outlined(color) {
    const o = new Img(this.w + 2, this.h + 2);
    o.blit(this, 1, 1);
    const c = hex(color);
    for (let y = 0; y < o.h; y++)
      for (let x = 0; x < o.w; x++) {
        if (o.get(x, y)) continue;
        // 4-neighbours, in source coordinates (shifted by the 1 px border)
        const n = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ].some(([dx, dy]) => this.get(x - 1 + dx, y - 1 + dy));
        if (n) o.set(x, y, c);
      }
    return o;
  }
  save(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, encodePNG(this));
  }
}

// ---------- masks ----------
const maskFromRows = (rows) => ({
  w: rows[0].length,
  h: rows.length,
  on: (x, y) => y >= 0 && y < rows.length && x >= 0 && x < rows[0].length && rows[y][x] === '#',
});
const maskFromFn = (w, h, f) => {
  const a = [];
  for (let y = 0; y < h; y++) {
    let r = '';
    for (let x = 0; x < w; x++) r += f(x, y) ? '#' : '.';
    a.push(r);
  }
  return maskFromRows(a);
};
const scaleMask = (m, s) => maskFromFn(m.w * s, m.h * s, (x, y) => m.on((x / s) | 0, (y / s) | 0));

// Heavy block capitals, 10 px tall, 2 px stems and 2 px horizontals.
const BLOCK = {
  M: [
    '##......##',
    '###....###',
    '####..####',
    '##.####.##',
    '##..##..##',
    '##......##',
    '##......##',
    '##......##',
    '##......##',
    '##......##',
  ],
  A: [
    '..####..',
    '.######.',
    '###..###',
    '##....##',
    '##....##',
    '########',
    '########',
    '##....##',
    '##....##',
    '##....##',
  ],
  N: [
    '##....##',
    '###...##',
    '####..##',
    '#####.##',
    '##.#####',
    '##..####',
    '##...###',
    '##....##',
    '##....##',
    '##....##',
  ],
  D: [
    '######..',
    '#######.',
    '##...###',
    '##....##',
    '##....##',
    '##....##',
    '##....##',
    '##...###',
    '#######.',
    '######..',
  ],
  T: [
    '########',
    '########',
    '...##...',
    '...##...',
    '...##...',
    '...##...',
    '...##...',
    '...##...',
    '...##...',
    '...##...',
  ],
  E: [
    '#######',
    '#######',
    '##.....',
    '##.....',
    '######.',
    '######.',
    '##.....',
    '##.....',
    '#######',
    '#######',
  ],
};
// Slab serif: pad each glyph by 1 px and give every 2 px stem end a foot.
function slab(rows) {
  const w = rows[0].length + 2;
  const g = rows.map((r) => ('.' + r + '.').split(''));
  for (const y of [0, g.length - 1]) {
    const row = g[y].join('');
    const re = /#+/g;
    let m;
    const runs = [];
    while ((m = re.exec(row))) runs.push([m.index, m[0].length]);
    for (const [i, len] of runs)
      if (len === 2) {
        g[y][i - 1] = '#';
        g[y][i + 2] = '#';
      }
  }
  return g
    .map((r) => r.join(''))
    .slice(0)
    .map((r) => r.padEnd(w, '.'));
}
function textMask(word, font, gap) {
  const glyphs = [...word].map((ch) => font[ch]);
  const h = glyphs[0].length;
  const w = glyphs.reduce((s, g) => s + g[0].length, 0) + gap * (glyphs.length - 1);
  const rows = Array.from({ length: h }, () => '');
  glyphs.forEach((g, i) => {
    for (let y = 0; y < h; y++) rows[y] += g[y] + (i < glyphs.length - 1 ? '.'.repeat(gap) : '');
  });
  return maskFromRows(rows.map((r) => r.padEnd(w, '.')));
}

// ---------- oblique extrusion (front face undistorted, depth goes up-right) ----------
// Light from the top-left: top face lit, right face in shadow.
function drawExtruded(img, mask, ox, oy, depth, c, frontFn) {
  const C = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, hex(v)]));
  for (let k = depth; k >= 1; k--)
    for (let y = 0; y < mask.h; y++)
      for (let x = 0; x < mask.w; x++) {
        if (!mask.on(x, y)) continue;
        const col = !mask.on(x, y - 1) ? C.top : !mask.on(x + 1, y) ? C.side : C.side;
        img.set(ox + x + k, oy + y - k, col);
      }
  for (let y = 0; y < mask.h; y++)
    for (let x = 0; x < mask.w; x++) {
      if (!mask.on(x, y)) continue;
      let col =
        !mask.on(x, y - 1) || !mask.on(x - 1, y)
          ? C.hi
          : !mask.on(x, y + 1) || !mask.on(x + 1, y)
            ? C.shade
            : C.front;
      if (frontFn) {
        const f = frontFn(x, y, col === C.hi ? 'hi' : col === C.shade ? 'shade' : 'front');
        if (f) col = hex(f);
      }
      img.set(ox + x, oy + y, col);
    }
}

// ---------- isometric voxels (8 px cube, 2:1) ----------
const CUBE = [
  '..TTTT..',
  'TTTTTTTT',
  'LLTTTTRR',
  'LLLLRRRR',
  'LLLLRRRR',
  'LLLLRRRR',
  'LLLLRRRR',
  '..LLRR..',
];
function renderIso(vox, mats) {
  const has = (x, y, z) => vox.has(`${x},${y},${z}`);
  const vs = [];
  for (const [k, m] of vox) {
    const [x, y, z] = k.split(',').map(Number);
    if (!(has(x + 1, y, z) && has(x, y + 1, z) && has(x, y, z + 1))) vs.push({ x, y, z, m });
  }
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const v of vs) {
    const sx = (v.x - v.y) * 4,
      sy = (v.x + v.y) * 2 - v.z * 4;
    minX = Math.min(minX, sx);
    minY = Math.min(minY, sy);
    maxX = Math.max(maxX, sx + 8);
    maxY = Math.max(maxY, sy + 8);
  }
  const w = maxX - minX,
    h = maxY - minY;
  const img = new Img(w, h);
  const face = new Array(w * h).fill(null);
  const owner = new Int32Array(w * h).fill(-1);
  vs.sort((a, b) => a.x + a.y - (b.x + b.y) || a.z - b.z);
  vs.forEach((v, i) => {
    const ox = (v.x - v.y) * 4 - minX,
      oy = (v.x + v.y) * 2 - v.z * 4 - minY;
    for (let r = 0; r < 8; r++)
      for (let c = 0; c < 8; c++) {
        const ch = CUBE[r][c];
        if (ch === '.') continue;
        const p = (oy + r) * w + ox + c;
        face[p] = ch;
        owner[p] = i;
        img.set(ox + c, oy + r, hex(mats[v.m][ch]));
      }
  });
  // Rim light on exposed top edges; contact shadow where a top face meets a wall behind it.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (face[p] !== 'T') continue;
      const m = mats[vs[owner[p]].m];
      const b = p + w,
        a = p - w;
      if (y + 1 < h && (face[b] === 'L' || face[b] === 'R') && owner[b] === owner[p] && m.hi)
        img.set(x, y, hex(m.hi));
      else if (
        y > 0 &&
        (face[a] === 'L' || face[a] === 'R') &&
        owner[a] !== owner[p] &&
        vs[owner[a]].z > vs[owner[p]].z &&
        m.ao
      )
        img.set(x, y, hex(m.ao));
    }
  return img;
}
function voxels() {
  const V = new Map();
  const put = (x, y, z, m) => V.set(`${x},${y},${z}`, m);
  const del = (x, y, z) => V.delete(`${x},${y},${z}`);
  const box = (x0, x1, y0, y1, z0, z1, m) => {
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) put(x, y, z, m);
  };
  return { V, put, del, box };
}

// ---------- shared palette (candidate colours for content/art/palette.json) ----------
const P = {
  outline: '#140f1c',
  ivory: '#f2ead8',
  ivoryHi: '#fffaf0',
  stone: '#cbbfa6',
  stoneDk: '#9a8d78',
  stoneDeep: '#6b5f50',
  shadow: '#3a3249',
  gold: '#f2c063',
  goldHi: '#ffe7a8',
  goldMid: '#d4963f',
  goldDk: '#9c6526',
  teal: '#6fd3c2',
  tealMid: '#45a596',
  tealDk: '#2c7a70',
  ink: '#1b1626',
  wax1: '#e8644f',
  wax2: '#c23a32',
  wax3: '#992a26',
  wax4: '#6e1c1c',
  waxDk: '#4a1216',
  navyHi: '#9bbcf0',
  navy1: '#6a8ccc',
  navy2: '#4a679f',
  navy3: '#33497a',
  navyDk: '#223054',
  paper: '#fbf6ea',
  paperMid: '#e2d8c3',
  paperDk: '#bcae94',
  red: '#c0453b',
};
const iso = (T, L, R, hi, ao) => ({ T, L, R, hi, ao });

module.exports = {
  encodePNG,
  encodeIndexed,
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
};
