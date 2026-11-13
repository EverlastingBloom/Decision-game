/**
 * Portraits (section 18, D-096): seeded, layered 64 x 64 busts in the global palette, in the "lit"
 * style chosen in D-095 (three tones plus a highlight, edges in each material's own shadow colour,
 * a cool rim light on the right). This is the client port of art/scripts/busts.cjs.
 *
 * Fog rules: the face (skin, face shape, hair, beard, glasses) is seeded from the name alone, so a
 * face never changes. Outfit, expression and hat come from the archetype, which the view only
 * reveals at observation 3; below that everyone wears a plain suit and a neutral face, so the
 * portrait never leaks what the player has not learned. Pure module: no DOM, testable in Node.
 */
import palette from '@mandate/content/art/palette.json';

export const SIZE = 64;
type Id = string;
type Ramp = readonly Id[];

const HEX: Record<Id, string> = Object.fromEntries(palette.colors.map((c) => [c.id, c.hex]));
const RAMP_OF: Record<Id, Id[]> = {};
for (const c of palette.colors) (RAMP_OF[c.ramp] ??= []).push(c.id);
/** One step up a palette ramp (for the highlight tone). */
function lighter(id: Id): Id {
  const ramp = Object.values(RAMP_OF).find((r) => r.includes(id)) ?? [id];
  return ramp[ramp.indexOf(id) + 1] ?? id;
}

const SKIN = {
  deep: ['skin0', 'skin1', 'skin2'],
  brown: ['skin1', 'skin2', 'skin3'],
  tan: ['skin2', 'skin3', 'skin4'],
  pale: ['skin3', 'skin4', 'paper2'],
} satisfies Record<string, Ramp>;
type SkinKey = keyof typeof SKIN;
const HAIR = {
  black: ['ink0', 'ink1', 'ink2'],
  brown: ['ink1', 'skin0', 'skin1'],
  auburn: ['red0', 'red1', 'red2'],
  blonde: ['gold0', 'gold1', 'gold2'],
  grey: ['ink3', 'ink4', 'paper0'],
  white: ['paper0', 'paper1', 'paper2'],
} satisfies Record<string, Ramp>;
type HairKey = keyof typeof HAIR;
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
} satisfies Record<string, Ramp>;
type ClothKey = keyof typeof CLOTH;

type OutfitKind =
  | 'suit'
  | 'open'
  | 'mandarin'
  | 'uniform'
  | 'cassock'
  | 'shirtsleeves'
  | 'coat'
  | 'scarf'
  | 'pearls';
interface Outfit {
  kind: OutfitKind;
  cloth?: ClothKey;
  tie?: ClothKey;
  askew?: boolean;
  chain?: boolean;
  shirt?: boolean;
  fur?: boolean;
}
type Brows = 'flat' | 'angry' | 'worried' | 'arched' | 'raised' | 'heavy';
type Mouth = 'neutral' | 'smile' | 'grin' | 'frown' | 'tight' | 'smirk';
interface Look {
  outfit: Outfit;
  brows: Brows;
  mouth: Mouth;
  hat?: 'cap' | 'fedora';
  thick?: boolean;
  glasses?: boolean;
}
/** The 12 archetypes in packages/content/archetypes: what you see once you know who they are. */
const ARCH: Record<string, Look> = {
  technocrat: {
    outfit: { kind: 'suit', cloth: 'navy', tie: 'navy' },
    brows: 'flat',
    mouth: 'neutral',
    glasses: true,
  },
  fixer: {
    outfit: { kind: 'open', cloth: 'charcoal', chain: true },
    brows: 'arched',
    mouth: 'smirk',
  },
  zealot: {
    outfit: { kind: 'mandarin', cloth: 'grey' },
    brows: 'angry',
    thick: true,
    mouth: 'tight',
  },
  survivor: {
    outfit: { kind: 'suit', cloth: 'grey', tie: 'navy', askew: true },
    brows: 'worried',
    mouth: 'smile',
  },
  soldier: {
    outfit: { kind: 'uniform' },
    hat: 'cap',
    brows: 'flat',
    thick: true,
    mouth: 'neutral',
  },
  reformer: {
    outfit: { kind: 'open', cloth: 'navy', shirt: true },
    brows: 'raised',
    mouth: 'smile',
  },
  oligarch: {
    outfit: { kind: 'suit', cloth: 'charcoal', tie: 'gold', fur: true },
    brows: 'heavy',
    mouth: 'smirk',
  },
  prelate: { outfit: { kind: 'cassock', cloth: 'violet' }, brows: 'raised', mouth: 'neutral' },
  populist: { outfit: { kind: 'shirtsleeves', tie: 'red' }, brows: 'raised', mouth: 'grin' },
  spymaster: { outfit: { kind: 'coat' }, hat: 'fedora', brows: 'flat', mouth: 'neutral' },
  dove: { outfit: { kind: 'scarf', cloth: 'grey' }, brows: 'worried', mouth: 'smile' },
  dynast: { outfit: { kind: 'pearls', cloth: 'burgundy' }, brows: 'arched', mouth: 'tight' },
};
export const ARCHETYPES = Object.keys(ARCH);

export type TellKind = 'glance' | 'blink' | 'sweat' | 'twitch' | 'smile' | 'fidget';
export const TELL_KINDS: readonly TellKind[] = [
  'glance',
  'blink',
  'sweat',
  'twitch',
  'smile',
  'fidget',
];
export interface Frame {
  look?: number;
  lid?: number;
  twitch?: number;
  sweat?: number;
  mouth?: Mouth;
  bob?: number;
}
/** Six frames per tell; frame 2 or 3 is the peak, used as a still when motion is off. */
export const TELLS: Record<TellKind, readonly Frame[]> = {
  glance: [{}, { look: -1 }, { look: -2 }, { look: -2 }, { look: -1 }, {}],
  blink: [{}, { lid: 1 }, { lid: 2 }, { lid: 2 }, { lid: 1 }, {}],
  sweat: [{ sweat: 0 }, { sweat: 1 }, { sweat: 2 }, { sweat: 4 }, { sweat: 6 }, { sweat: 8 }],
  twitch: [{}, { twitch: 1 }, {}, { twitch: 1 }, {}, {}],
  smile: [{}, { mouth: 'tight' }, { mouth: 'tight' }, { mouth: 'tight' }, {}, {}],
  fidget: [{}, { bob: 1 }, {}, { bob: 1 }, {}, {}],
};
export const TELL_PEAK: Record<TellKind, number> = {
  glance: 2,
  blink: 2,
  sweat: 3,
  twitch: 1,
  smile: 2,
  fidget: 1,
};

/** A small string hash (display only, never game state). */
export function hashName(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rng(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pick<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length) % list.length] as T;
}

export interface PortraitSpec {
  skin: SkinKey;
  hairStyle: string;
  hairCol: HairKey;
  rx: number;
  ry: number;
  jaw: number;
  beard: boolean;
  moustache: boolean;
  stubble: boolean;
  glasses: boolean;
  look: Look;
}
const HAIR_STYLES = ['short', 'slick', 'wave', 'curly', 'bob', 'long', 'bun', 'crop', 'bald'];
const NEUTRAL_CLOTH: readonly ClothKey[] = ['navy', 'charcoal', 'grey'];
const NEUTRAL_TIE: readonly ClothKey[] = ['navy', 'red', 'gold'];

/** Face from the name; outfit and expression only from an archetype the player knows. */
export function portraitSpec(name: string, archetype: string | null): PortraitSpec {
  const r = rng(hashName(name));
  const skin = pick(r, Object.keys(SKIN) as SkinKey[]);
  const hairStyle = pick(r, HAIR_STYLES);
  const hairCol = pick(r, Object.keys(HAIR) as HairKey[]);
  const rx = 11 + Math.floor(r() * 3);
  const ry = 14 + Math.floor(r() * 2);
  const jaw = 0.15 + r() * 0.22;
  const longHair = ['long', 'bob', 'bun'].includes(hairStyle);
  const beard = !longHair && r() < 0.12;
  const moustache = !longHair && r() < 0.1;
  const stubble = !longHair && r() < 0.12;
  const glasses = r() < 0.15;
  const neutral: Look = {
    outfit: { kind: 'suit', cloth: pick(r, NEUTRAL_CLOTH), tie: pick(r, NEUTRAL_TIE) },
    brows: 'flat',
    mouth: 'neutral',
  };
  const known = archetype ? ARCH[archetype] : undefined;
  const look = known ?? neutral;
  return {
    skin,
    hairStyle,
    hairCol,
    rx,
    ry,
    jaw,
    beard,
    moustache,
    stubble,
    glasses: glasses || !!look.glasses,
    look,
  };
}

/** The tell this person shows (each person has their own, so players can learn it). */
export function tellOf(name: string): TellKind {
  return TELL_KINDS[(hashName(name) >>> 11) % TELL_KINDS.length] ?? 'glance';
}

// ---------- the layered canvas ----------
type Mat = string;
class Canvas {
  ramp: (Ramp | null)[] = new Array(SIZE * SIZE).fill(null);
  tone = new Int8Array(SIZE * SIZE);
  mat: (Mat | null)[] = new Array(SIZE * SIZE).fill(null);
  put(x: number, y: number, ramp: Ramp, tone: number, mat: Mat): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    const i = y * SIZE + x;
    this.ramp[i] = ramp;
    this.tone[i] = Math.max(0, Math.min(ramp.length, tone));
    this.mat[i] = mat;
  }
  matAt(x: number, y: number): Mat | null {
    return x < 0 || y < 0 || x >= SIZE || y >= SIZE ? null : (this.mat[y * SIZE + x] ?? null);
  }
  toneAt(x: number, y: number): number {
    return this.tone[y * SIZE + x] ?? 0;
  }
}
const ell = (x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean =>
  ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const LIGHT = (() => {
  const v = [-0.55, -0.5, 0.67];
  const n = Math.hypot(...v);
  return v.map((a) => a / n) as [number, number, number];
})();
/** Sphere-ish shading from an ellipse: 3 highlight, 2 light, 1 mid, 0 shadow. */
function shade(x: number, y: number, cx: number, cy: number, rx: number, ry: number): number {
  const nx = (x - cx) / rx;
  const ny = (y - cy) / ry;
  const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
  const d = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
  return d > 0.9 ? 3 : d > 0.6 ? 2 : d > 0.12 ? 1 : 0;
}

function build(spec: PortraitSpec, frame: Frame): Canvas {
  const cv = new Canvas();
  const dy = frame.bob ?? 0;
  const cx = 31;
  const cy = 25 + dy;
  const { rx, ry, jaw } = spec;
  const fx = cx - 2;
  const eyeY = cy + 1;
  const mouthY = cy + 10;
  const sk: Ramp = SKIN[spec.skin];
  const hr: Ramp = HAIR[spec.hairCol];
  const a = spec.look;
  const o = a.outfit;
  const headIn = (x: number, y: number): boolean => {
    const t = y > cy ? (y - cy) / ry : 0;
    const rxY = rx * (1 - jaw * t * t * 1.6);
    return ell(x + 2.2 * t, y, cx, cy, rxY, ry);
  };
  const E = (x: number, y: number, d: number): boolean =>
    ell(x, y, cx + 0.5, cy - 1, rx + d, ry + d);
  const faceFront = (x: number, y: number): boolean =>
    x >= cx - rx + 1 && x <= cx + rx * 0.45 && y > cy - ry * 0.42;

  // 1. hair behind the shoulders
  if (spec.hairStyle === 'long')
    for (let y = cy - 4; y < 56 + dy; y++)
      for (let x = cx - rx - 3; x <= cx + rx + 3; x++)
        if (ell(x, y, cx + 1, cy + 8, rx + 3, ry + 10) && !faceFront(x, y))
          cv.put(x, y, hr, x > cx + 4 ? 0 : 1, 'hair');

  // 2. outfit
  const bx = cx + 1;
  const top = 45 + dy;
  const hw = (y: number): number => Math.min(31, 9 + (y - top) * 2.7);
  const clothKey: ClothKey =
    o.kind === 'uniform'
      ? 'olive'
      : o.kind === 'shirtsleeves'
        ? 'paper'
        : o.kind === 'coat'
          ? 'coat'
          : (o.cloth ?? 'navy');
  const cloth: Ramp = CLOTH[clothKey];
  const bodyIn = (x: number, y: number): boolean =>
    y >= top && y < SIZE && Math.abs(x - bx) <= hw(y);
  for (let y = top; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++)
      if (bodyIn(x, y)) cv.put(x, y, cloth, Math.min(2, shade(x, y, bx - 4, 64, 34, 22)), 'cloth');
  const vIn = (x: number, y: number, depth: number, k: number): boolean =>
    y >= top && y < top + depth && Math.abs(x - bx) <= (top + depth - y) * k;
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
      for (let y = top; y < top + 4; y++)
        for (let x = bx - 2; x <= bx + 2; x++)
          if (Math.abs(x - bx) <= (top + 4 - y) * 0.6) cv.put(x, y, sk, 1, 'skin');
    if (o.tie) {
      const tie: Ramp = CLOTH[o.tie];
      const off = o.askew ? 1 : 0;
      const loose = o.kind === 'shirtsleeves' ? 3 : 0;
      for (let y = top + 1 + loose; y < SIZE; y++) {
        const knot = y < top + 3 + loose;
        const w = knot ? 1 : y > top + 14 ? 2 : 1;
        for (let x = bx - w + off; x <= bx + w - 1 + off + (knot ? 1 : 0); x++)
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
      for (let y = top + 2; y < SIZE; y += 5) cv.put(bx - 6, y, CLOTH.paper, 0, 'button');
  }
  if (o.fur)
    for (let y = top - 1; y < top + 6; y++)
      for (let x = 0; x < SIZE; x++)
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
    const medals: [ClothKey, number][] = [
      ['red', -13],
      ['navy', -10],
      ['gold', -7],
    ];
    for (const [c, dx] of medals)
      for (let x = 0; x < 3; x++)
        for (let y = 0; y < 2; y++) cv.put(bx + dx + x, top + 8 + y, CLOTH[c], 2 - y, 'medal');
    for (let y = top + 3; y < SIZE; y += 5) cv.put(bx, y, CLOTH.gold, 2, 'button');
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
      ] as const)
        cv.put(bx + x, top + 10 + y, CLOTH.gold, 2, 'gold');
    } else {
      for (let y = top + 2; y < SIZE; y += 4) cv.put(bx, y, cloth, 0, 'button');
      cv.put(bx - 9, top + 6, CLOTH.red, 2, 'pin');
      cv.put(bx - 8, top + 6, CLOTH.red, 1, 'pin');
      cv.put(bx - 9, top + 7, CLOTH.red, 1, 'pin');
      cv.put(bx - 8, top + 7, CLOTH.red, 0, 'pin');
    }
  }
  if (o.kind === 'coat')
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

  // 4. head, ear, and the far side's cheek shadow
  for (let y = cy - ry - 1; y <= cy + ry + 1; y++)
    for (let x = cx - rx - 2; x <= cx + rx + 2; x++)
      if (headIn(x, y)) cv.put(x, y, sk, shade(x, y, cx - 1, cy - 2, rx + 1, ry + 1), 'skin');
  for (let y = eyeY - 1; y <= eyeY + 4; y++)
    for (let x = cx + rx - 2; x <= cx + rx + 1; x++)
      if (ell(x, y, cx + rx - 0.5, eyeY + 1.5, 1.8, 3))
        cv.put(x, y, sk, x === cx + rx - 1 && y > eyeY && y < eyeY + 4 ? 0 : 1, 'skin');
  for (let y = eyeY + 3; y < cy + ry; y++)
    for (let x = cx + 3; x < cx + rx; x++)
      if (headIn(x, y) && cv.toneAt(x, y) > 0 && x > cx + rx - 4 - (y - eyeY) * 0.25)
        cv.put(x, y, sk, Math.max(0, cv.toneAt(x, y) - 1), 'skin');

  // 5. eyes, brows, nose, mouth
  const lid = frame.lid ?? 0;
  const look = frame.look ?? 0;
  const eyes = [
    { x0: fx - 7, w: 3, iris: fx - 6, lid },
    { x0: fx + 2, w: 4, iris: fx + 3, lid: Math.max(lid, frame.twitch ?? 0) },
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
    if (e.w === 4 && ix + 1 < e.x0 + e.w) cv.put(ix + 1, eyeY, CLOTH.navy, 1, 'iris');
    if (e.lid === 1) for (let x = e.x0; x < e.x0 + e.w; x++) cv.put(x, eyeY, sk, 1, 'lid');
  }
  const browCol = ['grey', 'white'].includes(spec.hairCol)
    ? HAIR.grey
    : spec.hairCol === 'blonde'
      ? HAIR.brown
      : hr;
  const shape: readonly [number, number, number] = (
    {
      flat: [0, 0, 0],
      angry: [-1, 0, 1],
      worried: [1, 0, -1],
      arched: [1, -1, -1],
      raised: [-1, -1, -1],
      heavy: [0, 0, 0],
    } as const
  )[a.brows];
  const browY = eyeY - 3;
  const th = a.thick || a.brows === 'heavy' ? 2 : 1;
  for (let i = 0; i < 4; i++) {
    const yo = i === 3 ? shape[2] : i === 0 ? shape[0] : shape[1];
    for (let t = 0; t < th; t++) {
      cv.put(
        fx - 8 + i,
        browY + (i === 3 ? shape[2] : i === 0 ? shape[0] : shape[1]) + t,
        browCol,
        1 - t,
        'brow',
      );
      cv.put(fx + 6 - i, browY + yo + t, browCol, 1 - t, 'brow');
    }
  }
  for (let y = eyeY + 1; y <= eyeY + 5; y++) cv.put(fx, y, sk, 0, 'nose');
  cv.put(fx - 1, eyeY + 4, sk, 2, 'nose');
  for (const x of [fx - 2, fx - 1, fx]) cv.put(x, eyeY + 6, sk, 0, 'nose');
  cv.put(fx + 1, eyeY + 5, sk, 0, 'nose');
  const mouthBox = (x: number, y: number): boolean =>
    y >= mouthY - 1 && y <= mouthY + 1 && x >= fx - 3 && x <= fx + 3;
  if (spec.beard)
    for (let y = mouthY - 3; y <= cy + ry + 1; y++)
      for (let x = cx - rx - 2; x <= cx + rx; x++)
        if (headIn(x, y) && !mouthBox(x, y)) cv.put(x, y, hr, x > cx + 2 ? 0 : 1, 'beard');
  if (spec.stubble)
    for (let y = mouthY - 2; y <= cy + ry + 1; y++)
      for (let x = cx - rx - 2; x <= cx + rx; x++)
        if (headIn(x, y) && (x + y) % 2 === 0 && !mouthBox(x, y)) cv.put(x, y, sk, 0, 'stubble');
  const lip = spec.skin === 'deep' ? CLOTH.ink : CLOTH.burgundy;
  const mouth = frame.mouth ?? a.mouth;
  const m: readonly [number, number] = (
    {
      neutral: [0, 0],
      smile: [-1, -1],
      grin: [-1, -1],
      frown: [1, 1],
      tight: [0, 0],
      smirk: [0, -1],
    } as const
  )[mouth];
  const x0 = mouth === 'tight' ? fx - 2 : fx - 3;
  const x1 = mouth === 'tight' ? fx + 2 : fx + 3;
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
  const s = spec.hairStyle;
  const hairPx = (x: number, y: number): boolean => {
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
  if (!a.hat || s === 'long') {
    for (let y = 0; y < cy + ry; y++)
      for (let x = 0; x < SIZE; x++)
        if (hairPx(x, y)) {
          let t = shade(x, y, cx - 2, cy - 4, rx + 3, ry + 3);
          if (s === 'slick' && (x + 2 * y) % 6 === 0 && t >= 1) t = 3;
          else if ((x * 5 + y * 3) % 7 === 0 && t >= 1) t -= 1; // strands
          cv.put(x, y, hr, Math.min(t, 3), 'hair');
        }
    // hairline in shadow, with a few irregular strands on the forehead
    for (let y = 0; y < SIZE - 1; y++)
      for (let x = 0; x < SIZE; x++)
        if (cv.matAt(x, y) === 'hair' && cv.matAt(x, y + 1) === 'skin') {
          cv.put(x, y, hr, 0, 'hair');
          if ((x * 7 + 3) % 11 < 2 && x < cx + 2 && y < eyeY - 4) cv.put(x, y + 1, hr, 0, 'hair');
        }
  }

  // 7. hats
  if (a.hat === 'cap') {
    const g = CLOTH.olive;
    const band = cy - ry * 0.45;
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
    ] as const)
      cv.put(x, Math.round(y), CLOTH.gold, y === band - 4 ? 2 : 1, 'gold');
  }
  if (a.hat === 'fedora') {
    const g = CLOTH.coat;
    const brim = Math.round(cy - ry * 0.4);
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
    // the brim's hard shadow, then the face's own shadow; only a glint of the eyes shows
    for (let y = brim + 1; y <= eyeY + 1; y++)
      for (let x = cx - rx - 2; x <= cx + rx + 2; x++)
        if (cv.matAt(x, y) && cv.matAt(x, y) !== 'hat')
          cv.put(x, y, y <= brim + 2 ? CLOTH.coat : sk, 0, 'shadow');
    cv.put(fx + 3 + look, eyeY, CLOTH.white, 0, 'glint');
    cv.put(fx - 6 + look, eyeY, CLOTH.white, 0, 'glint');
  }

  // 8. glasses
  if (spec.glasses) {
    const g = CLOTH.ink;
    for (const e of eyes) {
      for (let x = e.x0 - 1; x <= e.x0 + e.w; x++) {
        cv.put(x, eyeY - 2, g, 1, 'glasses');
        cv.put(x, eyeY + 1, g, 1, 'glasses');
      }
      for (const x of [e.x0 - 1, e.x0 + e.w]) {
        cv.put(x, eyeY - 1, g, 1, 'glasses');
        cv.put(x, eyeY, g, 1, 'glasses');
      }
    }
    for (let x = fx - 3; x <= fx + 1; x++) cv.put(x, eyeY - 1, g, 1, 'glasses');
    for (let x = fx + 7; x < cx + rx; x++) cv.put(x, eyeY - 1, g, 0, 'glasses');
  }

  // 9. tell overlay: a sweat drop sliding down the temple
  if (frame.sweat !== undefined) {
    const sx = fx + 8;
    const sy = eyeY - 7 + frame.sweat;
    const W = CLOTH.white;
    const N: Ramp = ['navy2', 'navy3', 'navy4'];
    const drop: [number, number, Ramp, number][] = [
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
    ];
    for (const [ddx, ddy, r, t] of drop) cv.put(sx + ddx, sy + ddy, r, t, 'sweat');
  }
  return cv;
}

/** Palette ids per pixel (null = transparent), in the "lit" style. */
export type Pixels = (Id | null)[];
const FLAT = new Set(['eye', 'iris', 'lash', 'teeth', 'glint', 'sweat', 'glasses']);
function light(cv: Canvas): Pixels {
  const base: Pixels = new Array(SIZE * SIZE).fill(null);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const ramp = cv.ramp[i];
    if (!ramp) continue;
    const t = cv.tone[i] ?? 0;
    if (t === 3)
      base[i] =
        ramp[2] === 'paper2' || ramp[2] === 'paper1'
          ? 'paper3'
          : lighter(ramp[2] ?? ramp[0] ?? 'ink0');
    else base[i] = ramp[Math.min(t, ramp.length - 1)] ?? null;
  }
  // coloured edges (each material's own shadow) and a cool rim light on the right-hand edge
  const out: Pixels = base.slice();
  const at = (x: number, y: number): Id | null =>
    x < 0 || y < 0 || x >= SIZE || y >= SIZE ? null : (base[y * SIZE + x] ?? null);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      if (!base[i]) continue;
      const mat = cv.mat[i] ?? '';
      const ramp = cv.ramp[i];
      if (!at(x + 1, y) && !['eye', 'iris', 'sweat'].includes(mat)) out[i] = 'navy4';
      else if ((!at(x - 1, y) || !at(x, y - 1)) && ramp && ramp.length > 1 && !FLAT.has(mat))
        out[i] = ramp[0] ?? null;
    }
  return out;
}

export function bustPixels(spec: PortraitSpec, frame: Frame = {}): Pixels {
  return light(build(spec, frame));
}

// ---------- fog of knowledge ----------
const RGB: Record<Id, [number, number, number]> = Object.fromEntries(
  palette.colors.map((c) => [
    c.id,
    [
      parseInt(c.hex.slice(1, 3), 16),
      parseInt(c.hex.slice(3, 5), 16),
      parseInt(c.hex.slice(5, 7), 16),
    ],
  ]),
);
function nearest(rgb: [number, number, number]): Id {
  let best: Id = 'ink3';
  let bd = Infinity;
  for (const [id, c] of Object.entries(RGB)) {
    const d = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2;
    if (d < bd) {
      bd = d;
      best = id;
    }
  }
  return best;
}
function blocks(px: Pixels, n: number, colour: (rgb: [number, number, number]) => Id): Pixels {
  const out: Pixels = new Array(SIZE * SIZE).fill(null);
  for (let by = 0; by < SIZE; by += n)
    for (let bx = 0; bx < SIZE; bx += n) {
      let k = 0;
      const sum: [number, number, number] = [0, 0, 0];
      for (let y = by; y < by + n; y++)
        for (let x = bx; x < bx + n; x++) {
          const id = px[y * SIZE + x];
          if (!id) continue;
          const c = RGB[id] ?? [0, 0, 0];
          k++;
          sum[0] += c[0];
          sum[1] += c[1];
          sum[2] += c[2];
        }
      if (k < (n * n) / 2.5) continue;
      const c = colour([sum[0] / k, sum[1] / k, sum[2] / k]);
      for (let y = by; y < by + n; y++) for (let x = bx; x < bx + n; x++) out[y * SIZE + x] = c;
    }
  return out;
}
// the four lighter greys only, so even the darkest face still reads on a dark panel
const GREYS = ['ink3', 'ink4', 'paper0', 'paper1'];
/** Observation 0: a blocky silhouette; 1: 4 px blocks; 2: greys only; 3 and up: the person. */
export function fogPixels(px: Pixels, level: number): Pixels {
  if (level <= 0) return blocks(px, 8, () => 'ink3');
  if (level === 1) return blocks(px, 4, nearest);
  if (level === 2)
    return px.map((id) => {
      if (!id) return null;
      const [r, g, b] = RGB[id] ?? [0, 0, 0];
      return GREYS[Math.min(3, Math.floor(((0.3 * r + 0.59 * g + 0.11 * b) / 255) * 4))] ?? 'ink3';
    });
  return px;
}

/** Everything a portrait shows, frame by frame: one frame, or six when a tell is playing. */
export function portraitFrames(
  name: string,
  archetype: string | null,
  level: number,
  tell: boolean,
): Pixels[] {
  // the archetype only shapes the portrait once the player knows it (observation 3)
  const spec = portraitSpec(name, level >= 3 ? archetype : null);
  const frames = tell && level >= 1 ? TELLS[tellOf(name)] : [{}];
  return frames.map((f) => fogPixels(bustPixels(spec, f), level));
}

export function hexOf(id: Id): string {
  return HEX[id] ?? '#000000';
}
