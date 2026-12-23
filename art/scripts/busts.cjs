'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- plain Node art tools, CommonJS on purpose */
// Reference sheets of the character busts (DESIGN.md section 18). The busts are drawn by the game's
// own generator, packages/client/src/portrait.ts, so a sheet shows exactly what players see.
// Usage: node art/scripts/busts.cjs   -> art/src/busts/*.png
const path = require('path');
const { createRequire } = require('module');
const { hex, Img } = require('./pixel.cjs');

const ROOT = path.join(__dirname, '..', '..');
const CLIENT = path.join(ROOT, 'packages', 'client');
const OUT = path.join(__dirname, '..', 'src', 'busts');
const at = (n) => path.join(OUT, n);

/** Vite's own esbuild turns the TypeScript module into one this script can load. */
function load() {
  const need = createRequire(path.join(CLIENT, 'package.json'));
  const esbuild = createRequire(need.resolve('vite'))('esbuild');
  const { outputFiles } = esbuild.buildSync({
    entryPoints: [path.join(CLIENT, 'src', 'portrait.ts')],
    bundle: true,
    format: 'cjs',
    write: false,
  });
  const mod = { exports: {} };
  new Function('module', 'exports', outputFiles[0].text)(mod, mod.exports);
  return mod.exports;
}
const G = load();
const S = G.SIZE;

function image(px) {
  const o = new Img(S, S);
  px.forEach((id, i) => {
    if (id) o.set(i % S, (i / S) | 0, hex(G.hexOf(id)));
  });
  return o;
}
function sheet(imgs, cols, gap) {
  const rows = Math.ceil(imgs.length / cols);
  const o = new Img(cols * S + (cols - 1) * gap, rows * S + (rows - 1) * gap);
  imgs.forEach((im, i) => o.blit(im, (i % cols) * (S + gap), Math.floor(i / cols) * (S + gap)));
  return o;
}
const bust = (spec, frame) => image(G.bustPixels(spec, frame));
/** The first seeded name whose portrait has the part. */
function withPart(part) {
  for (let n = 0; n < 20000; n++)
    for (const a of /^(accent|cut|neck)/.test(part) ? [null] : [null, ...G.ARCHETYPES]) {
      const spec = G.portraitSpec(`person ${n}`, a);
      if (G.partsOf(spec).includes(part)) return spec;
    }
  throw new Error(`no portrait has ${part}`);
}

// the archetypes, each on a different person
const cast = G.ARCHETYPES.map((a, i) => bust(G.portraitSpec(`cast ${i}`, a)));
cast.forEach((im, i) => im.save(at(`cast/${G.ARCHETYPES[i]}.png`)));
sheet(cast, 7, 8).scaled(2).save(at('cast@2x.png'));
// variety: strangers, as the player first meets them
sheet(
  Array.from({ length: 32 }, (_, i) => bust(G.portraitSpec(`stranger ${i}`, null))),
  8,
  8,
)
  .scaled(2)
  .save(at('variety@2x.png'));
// every shape of every layer, once
sheet(
  G.PARTS.shapes.filter((p) => !p.startsWith('tell.')).map((p) => bust(withPart(p))),
  12,
  4,
)
  .scaled(2)
  .save(at('parts@2x.png'));
// tells on the survivor; 6-frame strips
const who = G.portraitSpec('cast 3', 'survivor');
for (const [name, frames] of Object.entries(G.TELLS))
  sheet(
    frames.map((f) => bust(who, f)),
    6,
    0,
  )
    .scaled(2)
    .save(at(`tells/${name}@2x.png`));
// fog: observation levels 0 to 3 on the fixer
const fixer = G.bustPixels(G.portraitSpec('cast 1', 'fixer'));
sheet(
  [0, 1, 2, 3].map((l) => image(G.fogPixels(fixer, l))),
  4,
  8,
)
  .scaled(2)
  .save(at('fog@2x.png'));
image(fixer).scaled(4).save(at('hero-fixer@4x.png'));
console.log(
  `busts: ${G.ARCHETYPES.length} archetypes, ${G.PARTS.shapes.length} shapes, ${G.PARTS.colours.length} colours ->`,
  path.relative(ROOT, OUT),
);
