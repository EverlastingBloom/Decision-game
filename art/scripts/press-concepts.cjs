'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node art tools, CommonJS on purpose */
// Newspaper art, concepts (DESIGN.md section 18, slice 8f): front-page pictures (80 x 44) and paper
// emblems (24 x 24). Each picture is drawn once as light and material, then printed in three ways:
//   photo     - a grey press photograph
//   engraving - line and hatching with one red ink
//   plate     - the game's own lit colours
// The user chose the plate (D-152); press.cjs makes the files the game uses.
// Usage: node art/scripts/press-concepts.cjs   -> art/src/press/concepts/*.png
const path = require('path');
const { hex } = require('./pixel.cjs');
const { C, EMBLEMS, PICTURES, plateInk, print } = require('./press-scenes.cjs');

const OUT = path.join(__dirname, '..', 'src', 'press', 'concepts');

// ---------- three ways to print ----------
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
const SCENES = {
  politics: PICTURES.politics[0],
  economy: PICTURES.economy[0],
  security: PICTURES.security[1],
};
const sheet = (draw, style) => {
  const s = draw();
  return print(s, PRINT[style](s), style === 'engraving' ? 'ink1' : 'ink2');
};
for (const style of Object.keys(PRINT)) {
  for (const [name, draw] of Object.entries(SCENES))
    sheet(draw, style).save(path.join(OUT, `${style}-${name}.png`));
  for (const [name, draw] of Object.entries(EMBLEMS))
    sheet(draw, style).save(path.join(OUT, `${style}-mark-${name}.png`));
}
console.log('press concepts -> art/src/press/concepts');
