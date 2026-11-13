'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node art tools, CommonJS on purpose */
// Mandate character busts (DESIGN.md section 18): a seeded, layered 64x64 bust generator in the
// global palette. Parts: hair behind, outfit, neck, head, ear, eyes, brows, nose, mouth, facial hair,
// hair, hats and glasses, tell overlay. One render style:
// Style (D-095): "lit". Three tones plus highlight, coloured edges, cool rim light from the back-right.
// Usage: node art/scripts/busts.cjs   -> art/src/busts/*.png
const path = require('path');
const { hex, Img } = require('./pixel.cjs');
const PAL = require('../../packages/content/art/palette.json');

const C = Object.fromEntries(PAL.colors.map((c) => [c.id, c.hex]));
const OUT = path.join(__dirname, '..', 'src', 'busts');
const at = (n) => path.join(OUT, n);
const S = 64;

function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];

// Ramps, dark to light, as palette ids. Tone 0 shadow, 1 mid, 2 light (3 = highlight for `lit`).
const SKIN = {
  deep: ['skin0', 'skin1', 'skin2'],
  brown: ['skin1', 'skin2', 'skin3'],
  tan: ['skin2', 'skin3', 'skin4'],
  pale: ['skin3', 'skin4', 'paper2'],
};
const HAIR = {
  black: ['ink0', 'ink1', 'ink2'],
  brown: ['ink1', 'skin0', 'skin1'],
  auburn: ['red0', 'red1', 'red2'],
  blonde: ['gold0', 'gold1', 'gold2'],
  // grey and white hair sit on the warm paper end, so they read as hair, not as a steel helmet
  grey: ['ink3', 'ink4', 'paper0'],
  white: ['paper0', 'paper1', 'paper2'],
};
const CLOTH = {
  navy: ['navy0', 'navy1', 'navy2'],
  charcoal: ['ink0', 'ink1', 'ink2'],
  grey: ['ink2', 'ink3', 'ink4'],
  olive: ['ink1', 'green0', 'green1'],
  burgundy: ['red0', 'red1', 'red2'],
  paper: ['paper0', 'paper1', 'paper2'],
  teal: ['ink1', 'teal0', 'teal1'],
  coat: ['ink1', 'ink2', 'ink3'],
  violet: ['ink2', 'ink3', 'violet'],
  gold: ['gold0', 'gold1', 'gold2'],
  red: ['red1', 'red2', 'red3'],
  ink: ['ink0', 'ink0', 'ink1'],
  white: ['paper2', 'paper3', 'paper3'],
  fur: ['ink3', 'ink4', 'paper0'],
};

// The twelve archetypes in packages/content/archetypes. Outfit and expression are fixed per
// archetype (that is what makes them recognisable); skin, face shape, hair and extras are seeded.
const ARCH = {
  technocrat: {
    outfit: { kind: 'suit', cloth: 'navy', tie: 'navy' },
    brows: 'flat',
    mouth: 'neutral',
    glasses: 'ink1',
    hair: ['short', 'slick', 'bob'],
    hairCol: ['black', 'brown', 'grey'],
  },
  fixer: {
    outfit: { kind: 'open', cloth: 'charcoal', chain: true },
    brows: 'arched',
    mouth: 'smirk',
    hair: ['slick'],
    hairCol: ['black', 'brown'],
    stubble: 0.6,
  },
  zealot: {
    outfit: { kind: 'mandarin', cloth: 'grey', pin: 'red' },
    brows: 'angry',
    thick: true,
    mouth: 'tight',
    hair: ['crop', 'bald', 'bun'],
    hairCol: ['black', 'brown', 'grey'],
  },
  survivor: {
    outfit: { kind: 'suit', cloth: 'grey', tie: 'navy', askew: true },
    brows: 'worried',
    mouth: 'smile',
    hair: ['short', 'wave'],
    hairCol: ['brown', 'blonde', 'grey'],
  },
  soldier: {
    outfit: { kind: 'uniform' },
    hat: 'cap',
    brows: 'flat',
    thick: true,
    mouth: 'neutral',
    hair: ['crop'],
    hairCol: ['black', 'brown', 'grey'],
    moustache: 0.4,
  },
  reformer: {
    outfit: { kind: 'open', cloth: 'navy', shirt: true },
    brows: 'raised',
    mouth: 'smile',
    hair: ['short', 'bob', 'long', 'curly'],
    hairCol: ['black', 'brown', 'auburn', 'blonde'],
  },
  oligarch: {
    outfit: { kind: 'suit', cloth: 'charcoal', tie: 'gold', fur: true },
    brows: 'heavy',
    mouth: 'smirk',
    hair: ['bald', 'slick'],
    hairCol: ['grey', 'white', 'black'],
    beard: 0.35,
  },
  prelate: {
    outfit: { kind: 'cassock', cloth: 'violet' },
    brows: 'raised',
    mouth: 'neutral',
    hair: ['bald', 'short'],
    hairCol: ['grey', 'white'],
    beard: 0.45,
  },
  populist: {
    outfit: { kind: 'shirtsleeves', tie: 'red' },
    brows: 'raised',
    mouth: 'grin',
    hair: ['short', 'curly', 'wave'],
    hairCol: ['black', 'brown', 'blonde', 'auburn'],
  },
  spymaster: {
    outfit: { kind: 'coat' },
    hat: 'fedora',
    brows: 'flat',
    mouth: 'neutral',
    hair: ['short'],
    hairCol: ['black', 'grey'],
  },
  dove: {
    outfit: { kind: 'scarf', cloth: 'grey' },
    brows: 'worried',
    mouth: 'smile',
    hair: ['long', 'bob', 'bun', 'short'],
    hairCol: ['brown', 'grey', 'white', 'auburn'],
  },
  dynast: {
    outfit: { kind: 'pearls', cloth: 'burgundy' },
    brows: 'arched',
    mouth: 'tight',
    hair: ['wave', 'bun', 'bob'],
    hairCol: ['blonde', 'auburn', 'white'],
  },
};

// ---------- the layered canvas: each pixel holds a ramp and a tone, so styles can re-shade ----------
class Canvas {
  constructor() {
    this.ramp = new Array(S * S).fill(null);
    this.tone = new Int8Array(S * S);
    this.mat = new Array(S * S).fill(null);
  }
  put(x, y, ramp, tone, mat) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= S || y >= S) return;
    const i = y * S + x;
    this.ramp[i] = ramp;
    this.tone[i] = Math.max(0, Math.min(ramp.length, tone));
    this.mat[i] = mat;
  }
  matAt(x, y) {
    return x < 0 || y < 0 || x >= S || y >= S ? null : this.mat[y * S + x];
  }
  toneAt(x, y) {
    return this.tone[y * S + x];
  }
}
const ell = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const L = (() => {
  const v = [-0.55, -0.5, 0.67];
  const n = Math.hypot(...v);
  return v.map((a) => a / n);
})();
// Sphere-ish shading from an ellipse: 3 = highlight, 2 light, 1 mid, 0 shadow.
function shade(x, y, cx, cy, rx, ry) {
  const nx = (x - cx) / rx,
    ny = (y - cy) / ry,
    nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
  const d = nx * L[0] + ny * L[1] + nz * L[2];
  return d > 0.9 ? 3 : d > 0.6 ? 2 : d > 0.12 ? 1 : 0;
}

// ---------- the bust ----------
function makeSpec(archetype, seed) {
  const a = ARCH[archetype],
    r = rng(seed * 7919 + archetype.length * 104729);
  const skin = pick(r, Object.keys(SKIN));
  const hairStyle = pick(r, a.hair);
  return {
    archetype,
    a,
    skin,
    hairStyle,
    hairCol: pick(r, a.hairCol),
    rx: 11 + Math.floor(r() * 3),
    ry: 14 + Math.floor(r() * 2),
    jaw: 0.15 + r() * 0.22,
    beard: !['long', 'bob', 'bun'].includes(hairStyle) && r() < (a.beard || 0),
    moustache: !['long', 'bob', 'bun'].includes(hairStyle) && r() < (a.moustache || 0),
    stubble: !['long', 'bob', 'bun'].includes(hairStyle) && r() < (a.stubble || 0),
    glasses: a.glasses || (r() < 0.15 ? 'ink1' : null),
  };
}

function bust(spec, frame = {}) {
  const cv = new Canvas();
  const dy = frame.bob || 0;
  const cx = 31,
    cy = 25 + dy,
    { rx, ry, jaw } = spec;
  const fx = cx - 2,
    eyeY = cy + 1,
    mouthY = cy + 10;
  const sk = SKIN[spec.skin],
    hr = HAIR[spec.hairCol];
  const a = spec.a,
    o = a.outfit;
  // head mask with a tapered, slightly turned jaw (3/4 view, face turned to the viewer's left)
  const headIn = (x, y) => {
    const t = y > cy ? (y - cy) / ry : 0;
    const rxY = rx * (1 - jaw * t * t * 1.6);
    return ell(x + 2.2 * t, y, cx, cy, rxY, ry);
  };
  const E = (x, y, d) => ell(x, y, cx + 0.5, cy - 1, rx + d, ry + d);
  const faceFront = (x, y) => x >= cx - rx + 1 && x <= cx + rx * 0.45 && y > cy - ry * 0.42;

  // 1. hair that falls behind the shoulders
  if (spec.hairStyle === 'long')
    for (let y = cy - 4; y < 56 + dy; y++)
      for (let x = cx - rx - 3; x <= cx + rx + 3; x++)
        if (ell(x, y, cx + 1, cy + 8, rx + 3, ry + 10) && !faceFront(x, y))
          cv.put(x, y, hr, x > cx + 4 ? 0 : 1, 'hair');

  // 2. outfit
  const bx = cx + 1,
    top = 45 + dy;
  const hw = (y) => Math.min(31, 9 + (y - top) * 2.7);
  const cloth =
    CLOTH[
      o.kind === 'uniform'
        ? 'olive'
        : o.kind === 'cassock'
          ? o.cloth
          : o.kind === 'shirtsleeves'
            ? 'paper'
            : o.kind === 'coat'
              ? 'coat'
              : o.cloth
    ];
  const bodyIn = (x, y) => y >= top && y < S && Math.abs(x - bx) <= hw(y);
  for (let y = top; y < S; y++)
    for (let x = 0; x < S; x++)
      if (bodyIn(x, y)) cv.put(x, y, cloth, Math.min(2, shade(x, y, bx - 4, 64, 34, 22)), 'cloth');
  const vIn = (x, y, depth, k) =>
    y >= top && y < top + depth && Math.abs(x - bx) <= (top + depth - y) * k;
  // collars and fronts
  if (o.kind === 'suit' || o.kind === 'open' || o.kind === 'shirtsleeves' || o.kind === 'pearls') {
    const shirt = o.kind === 'pearls' ? sk : CLOTH.white;
    const depth = o.kind === 'pearls' ? 7 : 11;
    for (let y = top; y < top + depth; y++)
      for (let x = bx - 8; x <= bx + 8; x++)
        if (vIn(x, y, depth, 0.48)) cv.put(x, y, shirt, x > bx + 1 ? 1 : 2, 'shirt');
    if (o.kind !== 'shirtsleeves' && o.kind !== 'pearls')
      for (let y = top; y < top + depth + 1; y++)
        for (let x = bx - 9; x <= bx + 9; x++)
          if (!vIn(x, y, depth, 0.48) && vIn(x, y, depth + 2, 0.48) && bodyIn(x, y))
            cv.put(x, y, cloth, 2, 'lapel');
    if (o.kind === 'open' || o.kind === 'shirtsleeves')
      // open neck: a little skin at the throat
      for (let y = top; y < top + 4; y++)
        for (let x = bx - 2; x <= bx + 2; x++)
          if (Math.abs(x - bx) <= (top + 4 - y) * 0.6) cv.put(x, y, sk, 1, 'skin');
    if (o.tie) {
      const tie = CLOTH[o.tie],
        off = o.askew ? 1 : 0,
        loose = o.kind === 'shirtsleeves' ? 3 : 0;
      for (let y = top + 1 + loose; y < S; y++) {
        const w = y < top + 3 + loose ? 1 : y > top + 14 ? 2 : 1;
        for (let x = bx - w + off; x <= bx + w - 1 + off + (y < top + 3 + loose ? 1 : 0); x++)
          cv.put(x, y, tie, x <= bx + off - 1 ? 2 : 1, 'tie');
      }
    }
    if (o.chain)
      for (let x = bx - 5; x <= bx + 5; x++)
        cv.put(x, top + 6 + Math.round(((x - bx) / 5) ** 2 * -2 + 2), CLOTH.gold, 2, 'gold');
    if (o.kind === 'pearls')
      for (let x = bx - 6; x <= bx + 6; x += 2)
        cv.put(x, top + 1 + Math.round(((x - bx) / 6) ** 2 * -3 + 3), CLOTH.white, 1, 'pearl');
    if (o.kind === 'shirtsleeves')
      for (let y = top + 2; y < S; y += 5) cv.put(bx - 6, y, CLOTH.paper, 0, 'button');
  }
  if (o.fur)
    for (let y = top - 1; y < top + 6; y++)
      for (let x = 0; x < S; x++)
        if (
          bodyIn(x, y + 1) &&
          Math.abs(x - bx) > 6 &&
          Math.abs(x - bx) < 6 + (top + 6 - y) * 2.4 &&
          (x * 7 + y * 3) % 5 !== 0
        )
          cv.put(x, y, CLOTH.fur, (x + y) % 3 === 0 ? 2 : x > bx ? 0 : 1, 'fur');
  if (o.kind === 'uniform') {
    for (let y = top - 2; y < top + 2; y++)
      for (let x = bx - 6; x <= bx + 5; x++) cv.put(x, y, cloth, y === top - 2 ? 2 : 1, 'collar');
    for (const s of [-1, 1])
      for (let y = top + 1; y < top + 4; y++)
        for (let x = bx + s * 18; Math.abs(x - bx) <= 27; x += s)
          if (bodyIn(x, y)) cv.put(x, y, CLOTH.gold, y === top + 1 ? 2 : 1, 'gold');
    [
      ['red', -13],
      ['navy', -10],
      ['gold', -7],
    ].forEach(([c, dx]) => {
      for (let x = 0; x < 3; x++)
        for (let y = 0; y < 2; y++) cv.put(bx + dx + x, top + 8 + y, CLOTH[c], 2 - y, 'medal');
    });
    for (let y = top + 3; y < S; y += 5) cv.put(bx, y, CLOTH.gold, 2, 'button');
  }
  if (o.kind === 'cassock' || o.kind === 'mandarin') {
    for (let y = top - 2; y < top + 2; y++)
      for (let x = bx - 6; x <= bx + 5; x++) cv.put(x, y, cloth, y === top - 2 ? 2 : 1, 'collar');
    if (o.kind === 'cassock') {
      for (let y = top - 1; y < top + 1; y++)
        for (let x = bx - 1; x <= bx; x++) cv.put(x, y, CLOTH.white, 1, 'tab');
      for (const [x, y] of [
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ])
        cv.put(bx + x, top + 10 + y, CLOTH.gold, 2, 'gold');
    } else {
      for (let y = top + 2; y < S; y += 4) cv.put(bx, y, cloth, 0, 'button');
      cv.put(bx - 9, top + 6, CLOTH.red, 2, 'pin');
      cv.put(bx - 8, top + 6, CLOTH.red, 1, 'pin');
      cv.put(bx - 9, top + 7, CLOTH.red, 1, 'pin');
      cv.put(bx - 8, top + 7, CLOTH.red, 0, 'pin');
    }
  }
  if (o.kind === 'coat')
    // turned-up collar
    for (const s of [-1, 1])
      for (let y = top - 6; y < top + 8; y++)
        for (let x = bx + s * 5; Math.abs(x - bx) <= 5 + Math.max(0, (y - top + 6) * 0.7); x += s)
          if (y >= top - 6 + Math.abs(x - bx - s * 5) * 0.3)
            cv.put(x, y, cloth, s < 0 ? 2 : 0, 'collar');
  if (o.kind === 'scarf') {
    for (let y = top - 3; y < top + 3; y++)
      for (let x = bx - 8; x <= bx + 7; x++)
        if (ell(x, y, bx, top, 8.5, 3.6))
          cv.put(x, y, CLOTH.teal, y < top - 1 ? 2 : (x + y) % 4 === 0 ? 0 : 1, 'scarf');
    for (let y = top + 2; y < top + 14; y++)
      for (let x = bx - 5; x <= bx - 2; x++)
        cv.put(x + Math.floor((y - top) / 6), y, CLOTH.teal, x === bx - 5 ? 2 : 1, 'scarf');
  }

  // 3. neck
  for (let y = cy + ry - 6; y < top + 1; y++)
    for (let x = cx - 4; x <= cx + 4; x++)
      if (cv.matAt(x, y) === null || cv.matAt(x, y) === 'hair' || y < top - 2)
        cv.put(x, y, sk, y < cy + ry - 2 || x > cx + 1 ? 0 : 1, 'skin');

  // 4. head and ear
  for (let y = cy - ry - 1; y <= cy + ry + 1; y++)
    for (let x = cx - rx - 2; x <= cx + rx + 2; x++)
      if (headIn(x, y)) cv.put(x, y, sk, shade(x, y, cx - 1, cy - 2, rx + 1, ry + 1), 'skin');
  for (let y = eyeY - 1; y <= eyeY + 4; y++)
    for (let x = cx + rx - 2; x <= cx + rx + 1; x++)
      if (ell(x, y, cx + rx - 0.5, eyeY + 1.5, 1.8, 3))
        cv.put(x, y, sk, x === cx + rx - 1 && y > eyeY && y < eyeY + 4 ? 0 : 1, 'skin');
  // cheekbone and jaw shadow on the far side of the turned face
  for (let y = eyeY + 3; y < cy + ry; y++)
    for (let x = cx + 3; x < cx + rx; x++)
      if (headIn(x, y) && cv.toneAt(x, y) > 0 && x > cx + rx - 4 - (y - eyeY) * 0.25)
        cv.put(x, y, sk, Math.max(0, cv.toneAt(x, y) - 1), 'skin');

  // 5. eyes, brows, nose, mouth
  const lid = frame.lid || 0,
    nearLid = Math.max(lid, frame.twitch || 0),
    look = frame.look || 0;
  const eyes = [
    { x0: fx - 7, w: 3, iris: fx - 6, lid },
    { x0: fx + 2, w: 4, iris: fx + 3, lid: nearLid },
  ];
  for (const e of eyes) {
    if (e.lid >= 2) {
      for (let x = e.x0; x < e.x0 + e.w; x++) cv.put(x, eyeY, sk, 0, 'lid');
      continue;
    }
    for (let x = e.x0; x < e.x0 + e.w; x++) {
      cv.put(x, eyeY - 1, CLOTH.ink, 1, 'lash');
      cv.put(x, eyeY, CLOTH.white, 0, 'eye');
    }
    const ix = Math.max(e.x0, Math.min(e.x0 + e.w - 1, e.iris + look));
    cv.put(ix, eyeY, CLOTH.ink, 0, 'iris');
    if (e.w === 4) cv.put(ix + (look < 0 ? -1 : 1) * 0, eyeY, CLOTH.ink, 0, 'iris');
    if (e.w === 4 && ix + 1 < e.x0 + e.w) cv.put(ix + 1, eyeY, CLOTH.navy, 1, 'iris');
    if (e.lid === 1) for (let x = e.x0; x < e.x0 + e.w; x++) cv.put(x, eyeY, sk, 1, 'lid');
  }
  const browCol = ['grey', 'white'].includes(spec.hairCol)
    ? HAIR.grey
    : spec.hairCol === 'blonde'
      ? HAIR.brown
      : hr;
  const browShape = {
    flat: [0, 0, 0, 0],
    angry: [-1, 0, 1, 1],
    worried: [1, 0, -1, -1],
    arched: [1, -1, -1, 0],
    raised: [-1, -1, -1, -1],
    heavy: [0, 0, 0, 0],
  }[a.brows];
  const browY = eyeY - 3;
  // far brow left of the face line, near brow right of it; the inner ends sit next to the nose
  for (let i = 0; i < 4; i++) {
    const far = fx - 8 + i,
      near = fx + 6 - i,
      k = Math.min(3, i);
    const yo =
      (i === 3 ? browShape[2] : browShape[i === 0 ? 0 : 1]) + (browShape[3] && i === 3 ? 0 : 0);
    const th = a.thick || a.brows === 'heavy' ? 2 : 1;
    for (let t = 0; t < th; t++) {
      cv.put(
        far + (i === 3 ? 0 : 0),
        browY + yo + t - (a.brows === 'raised' ? 0 : 0),
        browCol,
        1 - t,
        'brow',
      );
      cv.put(
        near,
        browY + (i === 3 ? browShape[2] : i === 0 ? browShape[0] : browShape[1]) + t,
        browCol,
        1 - t,
        'brow',
      );
    }
    void k;
  }
  for (let y = eyeY + 1; y <= eyeY + 5; y++) cv.put(fx, y, sk, 0, 'nose');
  cv.put(fx - 1, eyeY + 4, sk, 2, 'nose');
  cv.put(fx - 2, eyeY + 6, sk, 0, 'nose');
  cv.put(fx - 1, eyeY + 6, sk, 0, 'nose');
  cv.put(fx, eyeY + 6, sk, 0, 'nose');
  cv.put(fx + 1, eyeY + 5, sk, 0, 'nose');
  // facial hair under the mouth so the mouth line stays readable
  if (spec.beard)
    for (let y = mouthY - 3; y <= cy + ry + 1; y++)
      for (let x = cx - rx - 2; x <= cx + rx; x++)
        if (headIn(x, y) && !(y >= mouthY - 1 && y <= mouthY + 1 && x >= fx - 3 && x <= fx + 3))
          cv.put(x, y, hr, x > cx + 2 ? 0 : 1, 'beard');
  if (spec.stubble)
    for (let y = mouthY - 2; y <= cy + ry + 1; y++)
      for (let x = cx - rx - 2; x <= cx + rx; x++)
        if (
          headIn(x, y) &&
          (x + y) % 2 === 0 &&
          !(y >= mouthY - 1 && y <= mouthY + 1 && x >= fx - 3 && x <= fx + 3)
        )
          cv.put(x, y, sk, 0, 'stubble');
  const lip = spec.skin === 'deep' ? CLOTH.ink : CLOTH.burgundy;
  const mouth = frame.mouth || a.mouth;
  const m = {
    neutral: [0, 0],
    smile: [-1, -1],
    grin: [-1, -1],
    frown: [1, 1],
    tight: [0, 0],
    smirk: [0, -1],
  }[mouth];
  const x0 = mouth === 'tight' ? fx - 2 : fx - 3,
    x1 = mouth === 'tight' ? fx + 2 : fx + 3;
  for (let x = x0; x <= x1; x++)
    cv.put(
      x,
      mouthY + (x === x0 ? m[0] : x === x1 ? m[1] : 0),
      lip,
      mouth === 'tight' ? 0 : 1,
      'mouth',
    );
  if (mouth === 'grin')
    for (let x = x0 + 1; x < x1; x++) {
      cv.put(x, mouthY + 1, CLOTH.white, 0, 'teeth');
      cv.put(x, mouthY + 2, lip, 1, 'mouth');
    }
  else for (let x = fx - 1; x <= fx + 1; x++) cv.put(x, mouthY + 1, sk, 2, 'lip');
  if (spec.moustache || (spec.beard && spec.hairStyle !== 'bald'))
    for (let x = fx - 3; x <= fx + 3; x++) {
      cv.put(x, mouthY - 2, hr, 1, 'beard');
      if (x !== fx) cv.put(x, mouthY - 1, hr, x > fx ? 0 : 1, 'beard');
    }

  // 6. hair on top
  const hairPx = (x, y) => {
    const s = spec.hairStyle;
    const side = x > cx + rx * 0.5 && y < eyeY + 1;
    if (s === 'bald')
      return (
        x > cx + rx * 0.45 &&
        y > cy - ry * 0.35 &&
        y < eyeY + 1 &&
        E(x, y, 0.8) &&
        !headIn(x - 1, y)
      );
    if (s === 'crop') return E(x, y, 0.7) && (y < cy - ry * 0.55 || (side && y < cy - 2));
    if (s === 'short') return E(x, y, 1.6) && (y < cy - ry * 0.42 + (x < fx ? 1 : 0) || side);
    if (s === 'slick') return E(x, y, 1.3) && (y < cy - ry * 0.48 || side);
    if (s === 'wave')
      return (
        (ell(x, y, cx - 1, cy - ry * 0.55, rx + 2.5, ry * 0.6) &&
          y < cy - ry * 0.3 + (x < fx - 3 ? 3 : 0)) ||
        (E(x, y, 1.5) && side)
      );
    if (s === 'curly')
      return (
        ell(x, y, cx + 0.5, cy - 3, rx + 4.2, ry + 2.5) &&
        !(faceFront(x, y) && headIn(x, y)) &&
        ((x * 3 + y * 5) % 7 !== 0 || E(x, y, 2))
      );
    if (s === 'bob' || s === 'long')
      return (
        E(x, y, 2.4) &&
        y < cy + ry * 0.6 &&
        !(faceFront(x, y) && headIn(x, y) && y > cy - ry * 0.32)
      );
    if (s === 'bun')
      return (E(x, y, 1) && (y < cy - ry * 0.45 || side)) || ell(x, y, cx + 6, cy - ry - 1, 4, 3.5);
    return false;
  };
  if (!a.hat || spec.hairStyle === 'long')
    for (let y = 0; y < cy + ry; y++)
      for (let x = 0; x < S; x++)
        if (hairPx(x, y)) {
          let t = shade(x, y, cx - 2, cy - 4, rx + 3, ry + 3);
          if (spec.hairStyle === 'slick' && (x + 2 * y) % 6 === 0 && t >= 1) t = 3;
          else if ((x * 5 + y * 3) % 7 === 0 && t >= 1) t -= 1; // strands
          cv.put(x, y, hr, Math.min(t, 3), 'hair');
        }
  // hairline: hair that meets skin below it sits in shadow, so the hair reads as hair, not a helmet
  for (let y = 0; y < S - 1; y++)
    for (let x = 0; x < S; x++)
      if (cv.matAt(x, y) === 'hair' && cv.matAt(x, y + 1) === 'skin') {
        cv.put(x, y, hr, 0, 'hair');
        // a broken fringe: a few irregular strands drop one pixel onto the forehead
        if ((x * 7 + 3) % 11 < 2 && x < cx + 2 && y < eyeY - 4) cv.put(x, y + 1, hr, 0, 'hair');
      }
  // 7. hats
  if (a.hat === 'cap') {
    const g = CLOTH.olive,
      band = cy - ry * 0.45;
    for (let y = cy - ry - 4; y <= band; y++)
      for (let x = cx - rx - 3; x <= cx + rx + 3; x++)
        if (ell(x, y, cx + 0.5, band, rx + 2.6, ry * 0.75))
          cv.put(x, y, g, y > band - 2 ? 0 : shade(x, y, cx - 2, band - 4, rx + 3, 7), 'hat');
    for (let x = cx - rx - 1; x <= cx + rx + 2; x++)
      cv.put(x, Math.round(band), CLOTH.ink, 1, 'hat');
    for (let x = cx - rx - 4; x <= cx + 3; x++)
      cv.put(x, Math.round(band) + 1, CLOTH.ink, x < cx - rx ? 2 : 1, 'hat');
    for (const [x, y] of [
      [fx, band - 3],
      [fx + 1, band - 3],
      [fx, band - 4],
      [fx + 1, band - 4],
    ])
      cv.put(x, Math.round(y), CLOTH.gold, y === band - 4 ? 2 : 1, 'gold');
  }
  if (a.hat === 'fedora') {
    const g = CLOTH.coat,
      brim = Math.round(cy - ry * 0.4);
    for (let y = cy - ry - 5; y < brim; y++)
      for (let x = cx - rx - 1; x <= cx + rx + 2; x++)
        if (
          ell(x, y, cx + 0.5, brim, rx + 1.2, ry * 0.85) &&
          !(y < cy - ry - 2 && Math.abs(x - cx) < 2)
        )
          cv.put(x, y, g, shade(x, y, cx - 2, brim - 5, rx + 2, 8), 'hat');
    for (let x = cx - rx; x <= cx + rx + 1; x++)
      for (let y = brim - 3; y < brim - 1; y++) cv.put(x, y, CLOTH.ink, 1, 'hat');
    for (let x = cx - rx - 5; x <= cx + rx + 4; x++) {
      cv.put(x, brim - 1, g, x < cx ? 2 : 1, 'hat');
      cv.put(x, brim, g, 0, 'hat');
    }
    // the brim's shadow hides the eyes; only a glint shows
    for (let y = brim + 1; y <= eyeY + 1; y++)
      for (let x = cx - rx - 2; x <= cx + rx + 2; x++)
        // a hard cast shadow right under the brim, then the face's own shadow tone
        if (cv.matAt(x, y) && cv.matAt(x, y) !== 'hat')
          cv.put(x, y, y <= brim + 2 ? CLOTH.coat : sk, 0, 'shadow');
    cv.put(fx + 3 + look, eyeY, CLOTH.white, 0, 'glint');
    cv.put(fx - 6 + look, eyeY, CLOTH.white, 0, 'glint');
  }
  // 8. glasses
  if (spec.glasses) {
    const g = CLOTH[spec.glasses === 'gold' ? 'gold' : 'ink'];
    for (const e of eyes) {
      for (let x = e.x0 - 1; x <= e.x0 + e.w; x++) {
        cv.put(x, eyeY - 2, g, 1, 'glasses');
        cv.put(x, eyeY + 1, g, 1, 'glasses');
      }
      cv.put(e.x0 - 1, eyeY - 1, g, 1, 'glasses');
      cv.put(e.x0 - 1, eyeY, g, 1, 'glasses');
      cv.put(e.x0 + e.w, eyeY - 1, g, 1, 'glasses');
      cv.put(e.x0 + e.w, eyeY, g, 1, 'glasses');
    }
    cv.put(fx - 3, eyeY - 1, g, 1, 'glasses');
    cv.put(fx - 2, eyeY - 1, g, 1, 'glasses');
    cv.put(fx - 1, eyeY - 1, g, 1, 'glasses');
    cv.put(fx, eyeY - 1, g, 1, 'glasses');
    cv.put(fx + 1, eyeY - 1, g, 1, 'glasses');
    for (let x = fx + 7; x < cx + rx; x++) cv.put(x, eyeY - 1, g, 0, 'glasses');
  }
  // 9. tell overlay: a sweat drop sliding down the temple
  if (frame.sweat !== undefined) {
    const sx = fx + 8,
      sy = eyeY - 7 + frame.sweat;
    const W = CLOTH.white,
      N = ['navy2', 'navy3', 'navy4'];
    for (const [dx, dy2, r, t] of [
      [0, 0, W, 1],
      [-1, 1, W, 1],
      [0, 1, N, 2],
      [-1, 2, N, 2],
      [0, 2, N, 1],
      [1, 2, N, 0],
      [-1, 3, N, 1],
      [0, 3, N, 0],
      [1, 3, N, 0],
      [0, 4, N, 0],
    ])
      cv.put(sx + dx, sy + dy2, r, t, 'sweat');
  }
  return cv;
}

// ---------- styles ----------
// The chosen style is "lit" (D-095): three tones plus a highlight, edges in each material's own
// shadow colour, and a cool rim light on the right-hand edge. The "inked" concept renders are kept in
// art/src/busts/concepts/.
function render(cv) {
  const img = new Img(S, S);
  const flat = new Set(['eye', 'iris', 'lash', 'teeth', 'glint', 'sweat', 'glasses']);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x,
        ramp = cv.ramp[i];
      if (!ramp) continue;
      const t = cv.tone[i];
      if (t === 3) {
        img.set(
          x,
          y,
          hex(ramp[2] === 'paper2' || ramp[2] === 'paper1' ? C.paper3 : C[lighter(ramp[2])]),
        );
        continue;
      }
      img.set(x, y, hex(C[ramp[Math.min(t, ramp.length - 1)]]));
    }
  // coloured edges (each material's own shadow) and a cool rim light on the right-hand edge
  const out = new Img(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const c = img.get(x, y);
      if (!c) continue;
      const i = y * S + x,
        ramp = cv.ramp[i];
      const openR = !img.get(x + 1, y),
        openL = !img.get(x - 1, y),
        openU = !img.get(x, y - 1);
      if (openR && !['eye', 'iris', 'sweat'].includes(cv.mat[i])) out.set(x, y, hex(C.navy4));
      else if ((openL || openU) && ramp && ramp.length > 1 && !flat.has(cv.mat[i]))
        out.set(x, y, hex(C[ramp[0]]));
      else out.set(x, y, c);
    }
  return out;
}
// one step up a palette ramp, for the `lit` highlight
function lighter(id) {
  const c = PAL.colors.find((k) => k.id === id);
  const ramp = PAL.colors.filter((k) => k.ramp === c.ramp);
  const i = ramp.indexOf(c);
  return (ramp[i + 1] || c).id;
}

// ---------- fog of knowledge (observation level) ----------
const PALHEX = PAL.colors.map((c) => hex(c.hex));
const nearest = (rgb) =>
  PALHEX.reduce((b, p) =>
    (p[0] - rgb[0]) ** 2 + (p[1] - rgb[1]) ** 2 + (p[2] - rgb[2]) ** 2 <
    (b[0] - rgb[0]) ** 2 + (b[1] - rgb[1]) ** 2 + (b[2] - rgb[2]) ** 2
      ? p
      : b,
  );
function blocks(img, n, colorFn) {
  const o = new Img(img.w, img.h);
  for (let by = 0; by < img.h; by += n)
    for (let bx = 0; bx < img.w; bx += n) {
      let k = 0,
        r = 0,
        g = 0,
        b = 0;
      for (let y = by; y < by + n; y++)
        for (let x = bx; x < bx + n; x++) {
          const c = img.get(x, y);
          if (c) {
            k++;
            r += c[0];
            g += c[1];
            b += c[2];
          }
        }
      if (k < (n * n) / 2.5) continue;
      const c = colorFn([r / k, g / k, b / k]);
      for (let y = by; y < by + n; y++) for (let x = bx; x < bx + n; x++) o.set(x, y, c);
    }
  return o;
}
function fog(img, level) {
  if (level === 0) return blocks(img, 8, () => hex(C.ink3));
  if (level === 1) return blocks(img, 4, nearest);
  if (level === 2) {
    // known shape, unknown detail: greys only
    const o = new Img(img.w, img.h),
      greys = ['ink1', 'ink2', 'ink3', 'ink4', 'paper0', 'paper1'];
    for (let y = 0; y < img.h; y++)
      for (let x = 0; x < img.w; x++) {
        const c = img.get(x, y);
        if (!c) continue;
        const l = (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255;
        o.set(x, y, hex(C[greys[Math.min(5, Math.floor(l * 6))]]));
      }
    return o;
  }
  return img;
}

// ---------- sheets ----------
function sheet(imgs, cols, gap) {
  const rows = Math.ceil(imgs.length / cols);
  const o = new Img(cols * S + (cols - 1) * gap, rows * S + (rows - 1) * gap);
  imgs.forEach((im, i) =>
    o.blit(
      im,
      (i % cols) * (S + gap) + ((S - im.w) >> 1),
      Math.floor(i / cols) * (S + gap) + (S - im.h),
    ),
  );
  return o;
}
const fit = (im) => {
  const o = new Img(S, S);
  o.blit(im, (S - im.w) >> 1, S - im.h);
  return o;
};
const TELLS = {
  glance: [{}, { look: -1 }, { look: -2 }, { look: -2 }, { look: -1 }, {}],
  blink: [{}, { lid: 1 }, { lid: 2 }, { lid: 2 }, { lid: 1 }, {}],
  sweat: [{ sweat: 0 }, { sweat: 1 }, { sweat: 2 }, { sweat: 4 }, { sweat: 6 }, { sweat: 8 }],
  twitch: [{}, { twitch: 1 }, {}, { twitch: 1 }, {}, {}],
  smile: [{}, { mouth: 'tight' }, { mouth: 'tight' }, { mouth: 'tight' }, {}, {}],
  fidget: [{}, { bob: 1 }, {}, { bob: 1 }, {}, {}],
};

const order = Object.keys(ARCH);
const seedFor = {
  technocrat: 3,
  fixer: 1,
  zealot: 2,
  survivor: 4,
  soldier: 5,
  reformer: 7,
  oligarch: 2,
  prelate: 3,
  populist: 4,
  spymaster: 1,
  dove: 6,
  dynast: 5,
};
const cast = order.map((k) => fit(render(bust(makeSpec(k, seedFor[k])))));
cast.forEach((im, i) => im.save(at(`cast/${order[i]}.png`)));
sheet(cast, 6, 8).scaled(2).save(at('cast@2x.png'));
// variety: one archetype, eight seeds
sheet(
  [1, 2, 3, 4, 5, 6, 7, 8].map((s) => fit(render(bust(makeSpec('reformer', s))))),
  8,
  8,
)
  .scaled(2)
  .save(at('variety@2x.png'));
// tells on the survivor (the one most likely to sweat); 6-frame horizontal strips for CSS steps()
const who = makeSpec('survivor', seedFor.survivor);
for (const [name, frames] of Object.entries(TELLS))
  sheet(
    frames.map((f) => fit(render(bust(who, f)))),
    6,
    0,
  )
    .scaled(2)
    .save(at(`tells/${name}@2x.png`));
// fog: observation levels 0 to 3 on the fixer
const crisp = fit(render(bust(makeSpec('fixer', seedFor.fixer))));
sheet(
  [0, 1, 2, 3].map((l) => fog(crisp, l)),
  4,
  8,
)
  .scaled(2)
  .save(at('fog@2x.png'));
crisp.scaled(4).save(at('hero-fixer@4x.png'));
console.log('busts: 12 archetypes ->', path.relative(path.join(__dirname, '..', '..'), OUT));
