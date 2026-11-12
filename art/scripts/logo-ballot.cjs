'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node art tools, CommonJS on purpose */
// Mandate final logo (concept C, Ballot; D-091): emblem, wordmark, lockup, the app icons at every
// Windows size, app-icon.png and a pixel-perfect icon.ico for the Tauri shell.
// Usage: node art/scripts/logo-ballot.cjs            -> art/src/logo/final/
//        node art/scripts/logo-ballot.cjs --install  -> also writes packages/client/src-tauri icons
const fs = require('fs');
const path = require('path');
const {
  encodePNG,
  hex,
  Img,
  maskFromFn,
  BLOCK,
  textMask,
  drawExtruded,
  renderIso,
  voxels,
  P,
  iso,
} = require('./pixel.cjs');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'art', 'src', 'logo', 'final');
const TAURI = path.join(ROOT, 'packages', 'client', 'src-tauri');
const at = (name) => path.join(OUT, name);

// ---------- emblem: isometric voxel ballot box ----------
function emblem() {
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
  return renderIso(V, mats).outlined(P.outline);
}

function wordmark() {
  const tm = textMask('MANDATE', BLOCK, 2);
  const word = new Img(tm.w + 4, tm.h + 4);
  drawExtruded(word, tm, 0, 3, 3, {
    front: P.paper,
    hi: '#ffffff',
    shade: P.paperMid,
    top: P.navy1,
    side: P.navyDk,
  });
  return word.trim().outlined(P.outline);
}

// ---------- small icons: the same box seen front-on, drawn natively per size ----------
const BODY = { front: P.navy2, hi: P.navy1, shade: P.navy3, top: P.navy1, side: P.navyDk };
const LID = { front: P.navy1, hi: P.navyHi, shade: P.navy2, top: P.navyHi, side: P.navy3 };
const SLIP = { front: P.paper, hi: '#ffffff', shade: P.paperMid, top: '#ffffff', side: P.paperDk };
const rect = (x0, y0, w, h) => ({ x0, y0, w, h, m: maskFromFn(w, h, () => true) });

function boxIcon(S) {
  const u = S / 16,
    r = (v) => Math.round(v * u);
  const d = S >= 32 ? 3 : 2; // extrusion depth in px
  const h = Math.ceil(d / 2); // the slot runs along the middle of the lid's top face
  const img = new Img(S, S);
  // Lid sits low so the slip is tall enough for a 3 px mark even at 16 px.
  const body = rect(r(2), r(9), r(12) - r(2), r(15) - r(9));
  const lid = rect(r(1), r(7), r(13) - r(1), r(9) - r(7));
  drawExtruded(img, body.m, body.x0, body.y0, d, BODY);
  drawExtruded(img, lid.m, lid.x0, lid.y0, d, LID);
  const slotY = lid.y0 - h;
  const slipW = r(10) - r(5),
    slipX = r(5) + h,
    slipTop = Math.max(1, r(0.5));
  const slip = rect(slipX, slipTop, slipW, slotY - slipTop);
  drawExtruded(img, slip.m, slip.x0, slip.y0, 1, SLIP);
  for (let x = slipX - 1; x <= slipX + slipW; x++) img.set(x, slotY, hex(P.ink));
  // the mark: an X as large as the slip allows, 1 px strokes
  const k = Math.min(slipW, slip.h) - 2,
    mx = slipX + Math.floor((slipW - k) / 2),
    my = slip.y0 + Math.floor((slip.h - k) / 2);
  for (let i = 0; i < k; i++) {
    img.set(mx + i, my + i, hex(P.red));
    img.set(mx + k - 1 - i, my + i, hex(P.red));
  }
  // gold lock plate with a keyhole, centred on the box front
  const pw = Math.max(2, r(2)),
    ph = Math.max(3, r(3));
  const px = body.x0 + Math.floor((body.w - pw) / 2),
    py = body.y0 + Math.floor((body.h - ph) / 2);
  for (let y = 0; y < ph; y++)
    for (let x = 0; x < pw; x++)
      img.set(px + x, py + y, hex(y === 0 || x === 0 ? P.goldHi : P.gold));
  img.set(px + Math.floor((pw - 1) / 2), py + Math.floor(ph / 2), hex(P.ink));
  if (pw > 2) img.set(px + Math.floor((pw - 1) / 2), py + Math.floor(ph / 2) + 1, hex(P.ink));
  return img;
}

function centred(src, S) {
  const o = new Img(S, S);
  o.blit(src, ((S - src.w) / 2) | 0, ((S - src.h) / 2) | 0);
  return o;
}

// ---------- ICO with PNG frames (Windows Vista and later) ----------
function encodeICO(frames) {
  const pngs = frames.map(encodePNG);
  const head = Buffer.alloc(6 + 16 * frames.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(frames.length, 4);
  let offset = head.length;
  frames.forEach((f, i) => {
    const e = 6 + 16 * i;
    head[e] = f.w >= 256 ? 0 : f.w;
    head[e + 1] = f.h >= 256 ? 0 : f.h;
    head[e + 2] = 0;
    head[e + 3] = 0;
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(pngs[i].length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  return Buffer.concat([head, ...pngs]);
}

const em = emblem();
const word = wordmark();
const lock = new Img(Math.max(em.w, word.w), em.h + 8 + word.h);
lock.blit(em, ((lock.w - em.w) / 2) | 0, 0);
lock.blit(word, ((lock.w - word.w) / 2) | 0, em.h + 8);

const i16 = boxIcon(16),
  i24 = boxIcon(24),
  i32 = boxIcon(32);
const sizes = {
  16: i16,
  24: i24,
  32: i32,
  48: i24.scaled(2),
  64: i32.scaled(2),
  128: i32.scaled(4),
  256: centred(em.scaled(2), 256),
};
const appIcon = centred(em.scaled(10), 1024);

em.save(at('emblem.png'));
em.scaled(3).save(at('emblem@3x.png'));
word.save(at('wordmark.png'));
word.scaled(4).save(at('wordmark@4x.png'));
lock.save(at('lockup.png'));
lock.scaled(3).save(at('lockup@3x.png'));
for (const [s, img] of Object.entries(sizes)) img.save(at(`icon-${s}.png`));
i16.scaled(6).save(at('icon-16@6x.png'));
i24.scaled(4).save(at('icon-24@4x.png'));
i32.scaled(4).save(at('icon-32@4x.png'));
appIcon.save(at('app-icon-1024.png'));
const ico = encodeICO([16, 24, 32, 48, 64, 128, 256].map((s) => sizes[s]));
fs.writeFileSync(at('icon.ico'), ico);
console.log(
  'emblem',
  em.w + 'x' + em.h,
  'wordmark',
  word.w + 'x' + word.h,
  'lockup',
  lock.w + 'x' + lock.h,
  'ico',
  ico.length,
  'bytes',
);

if (process.argv.includes('--install')) {
  appIcon.save(path.join(TAURI, 'app-icon.png'));
  sizes[32].save(path.join(TAURI, 'icons', '32x32.png'));
  sizes[128].save(path.join(TAURI, 'icons', '128x128.png'));
  sizes[256].save(path.join(TAURI, 'icons', '128x128@2x.png'));
  centred(em.scaled(5), 512).save(path.join(TAURI, 'icons', 'icon.png'));
  fs.writeFileSync(path.join(TAURI, 'icons', 'icon.ico'), ico);
  console.log('installed into', path.relative(ROOT, TAURI));
}
