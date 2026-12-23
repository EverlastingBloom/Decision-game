/**
 * Portraits (section 18, D-096): seeded, layered 64 x 64 busts in the global palette, in the "lit"
 * style chosen in D-095 (three tones plus a highlight, edges in each material's own shadow colour,
 * a cool rim light on the right). art/scripts/busts.cjs draws its reference sheets with this file.
 * Every part has a name (`PARTS`), and `content:lint` counts them for section 19 (D-151).
 *
 * Fog rules: the face (skin, shape, hair, nose, eyes, beard, glasses, marks) is seeded from the name alone, so a
 * face never changes. Outfit, expression and hat come from the archetype, which the view only
 * reveals at observation 3; below that everyone wears everyday clothes and a neutral face, so the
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
  dark: ['ink1', 'skin0', 'skin1'],
} satisfies Record<string, Ramp>;
type SkinKey = keyof typeof SKIN;
const HAIR = {
  black: ['ink0', 'ink1', 'ink2'],
  brown: ['ink1', 'skin0', 'skin1'],
  auburn: ['red0', 'red1', 'red2'],
  blonde: ['gold0', 'gold1', 'gold2'],
  grey: ['ink3', 'ink4', 'paper0'],
  white: ['paper0', 'paper1', 'paper2'],
  salt: ['ink2', 'ink4', 'paper1'],
  copper: ['skin1', 'gold0', 'gold1'],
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
  brown: ['ink1', 'skin0', 'skin1'],
  midnight: ['ink0', 'navy0', 'navy1'],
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
  | 'pearls'
  | 'field'
  | 'vest'
  | 'rollneck'
  | 'blouse';
export type Cut = 'notch' | 'peak' | 'shawl' | 'double' | 'waistcoat';
export type TiePattern = 'plain' | 'striped' | 'dotted' | 'checked' | 'chevron' | 'halves' | 'bow';
/** Worn at the throat with a blouse. */
export type Neckwear = 'cravat' | 'kerchief' | 'beads' | 'pendant' | 'ribbonbow';
export type Accent = 'pocket' | 'pin' | 'brooch' | 'carnation' | 'ribbon';
interface Outfit {
  kind: OutfitKind;
  cloth?: ClothKey;
  tie?: ClothKey;
  askew?: boolean;
  chain?: boolean;
  shirt?: boolean;
  fur?: boolean;
  cut?: Cut;
  pattern?: TiePattern;
  accent?: Accent;
  neck?: Neckwear;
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
/** The 14 archetypes in packages/content/archetypes: what you see once you know who they are. */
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
  hawk: { outfit: { kind: 'field', cloth: 'coat' }, brows: 'angry', mouth: 'frown' },
  apparatchik: {
    outfit: { kind: 'vest', cloth: 'burgundy', tie: 'charcoal' },
    brows: 'flat',
    mouth: 'tight',
  },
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

/** Face shapes: half width, half height, and how much the jaw narrows. */
const FACES = {
  oval: [12, 15, 0.24],
  round: [13, 14, 0.15],
  long: [11, 15, 0.26],
  square: [13, 15, 0.1],
  heart: [12, 14, 0.36],
  broad: [13, 15, 0.19],
} as const;
type FaceKey = keyof typeof FACES;
const NOSES = ['straight', 'broad', 'hooked', 'button', 'long', 'narrow'] as const;
const EYES = ['plain', 'narrow', 'wide', 'hooded', 'bags', 'lashes', 'deep'] as const;
const FACIAL = [
  'full',
  'moustache',
  'stubble',
  'goatee',
  'chinstrap',
  'handlebar',
  'vandyke',
  'long',
  'sideburns',
] as const;
const GLASSES = ['square', 'round', 'halfrim', 'wire', 'tinted', 'monocle', 'cateye'] as const;
const MARKS = [
  'freckles',
  'mole',
  'scar',
  'forehead',
  'crowsfeet',
  'cheeklines',
  'blush',
  'dimple',
] as const;
const BUILDS = ['slim', 'even', 'broad'] as const;
const LIPS = ['thin', 'even', 'full', 'wide'] as const;
const WEIGHTS = ['light', 'even', 'bushy', 'joined'] as const;
const CHEEKS = ['gaunt', 'round'] as const;
const CHINS = ['cleft', 'double'] as const;
const EARS = ['studs', 'hoop'] as const;
/** Styles that go with a bare face. */
const HAIR_LONG = [
  'bob',
  'long',
  'bun',
  'fringe',
  'shoulder',
  'updo',
  'ponytail',
  'braids',
  'headscarf',
  'pixie',
  'chignon',
  'ringlets',
] as const;
const HAIR_SHORT = [
  'short',
  'slick',
  'wave',
  'curly',
  'crop',
  'bald',
  'sidepart',
  'middle',
  'pompadour',
  'receding',
  'combover',
  'buzz',
  'afro',
  'hightop',
  'widow',
  'quiff',
  'undercut',
  'locs',
  'turban',
  'bowl',
  'spiky',
  'cornrows',
] as const;
type HairStyle = (typeof HAIR_LONG)[number] | (typeof HAIR_SHORT)[number];
const HAIR_STYLES: readonly HairStyle[] = [...HAIR_LONG, ...HAIR_SHORT];
/** Cloth, not hair: they take a cloth colour. */
const WRAPS: readonly string[] = ['headscarf', 'turban'];

export interface PortraitSpec {
  skin: SkinKey;
  face: FaceKey;
  rx: number;
  ry: number;
  jaw: number;
  hairStyle: HairStyle;
  hairCol: HairKey;
  wrap: ClothKey;
  nose: (typeof NOSES)[number];
  eyes: (typeof EYES)[number];
  facial: (typeof FACIAL)[number] | null;
  glasses: (typeof GLASSES)[number] | null;
  mark: (typeof MARKS)[number] | null;
  ears: (typeof EARS)[number] | null;
  build: (typeof BUILDS)[number];
  lips: (typeof LIPS)[number];
  weight: (typeof WEIGHTS)[number];
  cheeks: (typeof CHEEKS)[number] | null;
  chin: (typeof CHINS)[number] | null;
  look: Look;
}
const NEUTRAL_CLOTH: readonly ClothKey[] = ['navy', 'charcoal', 'grey', 'brown', 'midnight'];
const NEUTRAL_TIE: readonly ClothKey[] = ['navy', 'red', 'gold', 'teal', 'violet'];
const NEUTRAL_KIND: readonly OutfitKind[] = [
  'suit',
  'suit',
  'suit',
  'suit',
  'rollneck',
  'blouse',
  'blouse',
];
const NECKWEAR: readonly Neckwear[] = ['cravat', 'kerchief', 'beads', 'pendant', 'ribbonbow'];
const WRAP_CLOTH: readonly ClothKey[] = ['navy', 'teal', 'burgundy', 'paper', 'violet'];
const CUTS: readonly Cut[] = ['notch', 'peak', 'shawl', 'double', 'waistcoat'];
const PATTERNS: readonly TiePattern[] = [
  'plain',
  'striped',
  'dotted',
  'checked',
  'chevron',
  'halves',
  'bow',
];
const ACCENTS: readonly Accent[] = ['pocket', 'pin', 'brooch', 'carnation', 'ribbon'];

/** Face from the name; outfit and expression only from an archetype the player knows. */
export function portraitSpec(name: string, archetype: string | null): PortraitSpec {
  const r = rng(hashName(name));
  const some = <T>(chance: number, list: readonly T[]): T | null => {
    const roll = r();
    const one = pick(r, list);
    return roll < chance ? one : null;
  };
  const skin = pick(r, Object.keys(SKIN) as SkinKey[]);
  const face = pick(r, Object.keys(FACES) as FaceKey[]);
  const [rx, ry, jaw] = FACES[face];
  const hairStyle = pick(r, HAIR_STYLES);
  const hairCol = pick(r, Object.keys(HAIR) as HairKey[]);
  const wrap = pick(r, WRAP_CLOTH);
  const nose = pick(r, NOSES);
  const eyes = pick(r, EYES);
  const long = (HAIR_LONG as readonly string[]).includes(hairStyle);
  const facial = some(long ? 0 : 0.36, FACIAL);
  const glasses = some(0.2, GLASSES);
  const mark = some(0.4, MARKS);
  const ears = some(long && hairStyle !== 'headscarf' ? 0.5 : 0, EARS);
  const build = pick(r, BUILDS);
  const lips = pick(r, LIPS);
  const weight = pick(r, WEIGHTS);
  const cheeks = some(0.3, CHEEKS);
  const chin = some(0.25, CHINS);
  const neutral: Look = {
    outfit: {
      kind: pick(r, NEUTRAL_KIND),
      cloth: pick(r, NEUTRAL_CLOTH),
      tie: pick(r, NEUTRAL_TIE),
      cut: pick(r, CUTS),
      pattern: pick(r, PATTERNS),
    },
    brows: 'flat',
    mouth: 'neutral',
  };
  const accent = some(0.35, ACCENTS);
  if (accent) neutral.outfit.accent = accent;
  const neck = some(0.7, NECKWEAR);
  if (neck && neutral.outfit.kind === 'blouse') neutral.outfit.neck = neck;
  const look = (archetype ? ARCH[archetype] : undefined) ?? neutral;
  return {
    skin,
    face,
    rx,
    ry,
    jaw,
    hairStyle,
    hairCol,
    wrap,
    nose,
    eyes,
    facial,
    glasses: glasses ?? (look.glasses ? 'square' : null),
    mark,
    ears,
    build,
    lips,
    weight,
    cheeks,
    chin,
    look,
  };
}

// ---------- the parts, by name ----------
/** Every part the generator can draw: `layer.part`. A test holds that each one turns up. */
export const PARTS: { shapes: readonly string[]; colours: readonly string[] } = (() => {
  const of = (layer: string, list: readonly string[]): string[] => list.map((x) => `${layer}.${x}`);
  const looks = Object.values(ARCH);
  const uniq = <T>(xs: (T | undefined)[]): T[] => [
    ...new Set(xs.filter((x): x is T => x !== undefined)),
  ];
  return {
    shapes: [
      ...of('face', Object.keys(FACES)),
      ...of('hair', HAIR_STYLES),
      ...of('nose', NOSES),
      ...of('eyes', EYES),
      ...of('facial', FACIAL),
      ...of('glasses', GLASSES),
      ...of('mark', MARKS),
      ...of('ears', EARS),
      ...of('build', BUILDS),
      ...of('lips', LIPS),
      ...of('browweight', WEIGHTS),
      ...of('cheeks', CHEEKS),
      ...of('chin', CHINS),
      ...of('brows', uniq(looks.map((l) => l.brows))),
      ...of('mouth', uniq(looks.map((l) => l.mouth))),
      ...of('outfit', uniq([...looks.map((l) => l.outfit.kind), ...NEUTRAL_KIND])),
      ...of('hat', uniq(looks.map((l) => l.hat))),
      ...of('cut', CUTS),
      ...of('tie', PATTERNS),
      ...of('accent', ACCENTS),
      ...of('neck', NECKWEAR),
      'extra.chain',
      'extra.fur',
      ...of('tell', TELL_KINDS),
    ],
    colours: [
      ...of('skin', Object.keys(SKIN)),
      ...of('haircolour', Object.keys(HAIR)),
      ...of('cloth', uniq([...looks.map((l) => l.outfit.cloth), ...NEUTRAL_CLOTH])),
      ...of('tiecolour', uniq([...looks.map((l) => l.outfit.tie), ...NEUTRAL_TIE])),
      ...of('wrap', WRAP_CLOTH),
    ],
  };
})();

/** The parts in one portrait (not the tell, which moves over it). */
export function partsOf(spec: PortraitSpec): string[] {
  const o = spec.look.outfit;
  const wrapped = WRAPS.includes(spec.hairStyle);
  const tied = o.tie && ['suit', 'shirtsleeves', 'vest'].includes(o.kind);
  return [
    `face.${spec.face}`,
    `hair.${spec.hairStyle}`,
    `nose.${spec.nose}`,
    `eyes.${spec.eyes}`,
    spec.facial && `facial.${spec.facial}`,
    spec.glasses && `glasses.${spec.glasses}`,
    spec.mark && `mark.${spec.mark}`,
    spec.ears && `ears.${spec.ears}`,
    `build.${spec.build}`,
    `lips.${spec.lips}`,
    `browweight.${spec.weight}`,
    spec.cheeks && `cheeks.${spec.cheeks}`,
    spec.chin && `chin.${spec.chin}`,
    o.neck && `neck.${o.neck}`,
    `brows.${spec.look.brows}`,
    `mouth.${spec.look.mouth}`,
    `outfit.${o.kind}`,
    spec.look.hat && `hat.${spec.look.hat}`,
    o.kind === 'suit' && `cut.${o.cut ?? 'notch'}`,
    tied && `tie.${o.pattern ?? 'plain'}`,
    o.accent && `accent.${o.accent}`,
    o.chain && 'extra.chain',
    o.fur && 'extra.fur',
    `skin.${spec.skin}`,
    !wrapped && `haircolour.${spec.hairCol}`,
    wrapped && `wrap.${spec.wrap}`,
    o.cloth && `cloth.${o.cloth}`,
    tied && `tiecolour.${o.tie}`,
  ].filter((x): x is string => !!x);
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
  const s = spec.hairStyle;
  const wrapped = WRAPS.includes(s);
  const hr: Ramp = HAIR[spec.hairCol];
  const top0: Ramp = wrapped ? CLOTH[spec.wrap] : hr;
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
  if (s === 'long' || s === 'headscarf')
    for (let y = cy - 4; y < 56 + dy; y++)
      for (let x = cx - rx - 3; x <= cx + rx + 3; x++)
        if (ell(x, y, cx + 1, cy + 8, rx + 3, ry + 10) && !faceFront(x, y))
          cv.put(x, y, top0, x > cx + 4 ? 0 : 1, 'hair');

  // 2. outfit
  const bx = cx + 1;
  const top = 45 + dy;
  const [hw0, slope] = ({ slim: [8, 2.1], even: [9, 2.7], broad: [11, 3.4] } as const)[spec.build];
  const widest = spec.build === 'slim' ? 28 : 31;
  const hw = (y: number): number => Math.min(widest, hw0 + (y - top) * slope);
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
  const cut = o.kind === 'suit' ? (o.cut ?? 'notch') : 'notch';
  if (o.kind === 'vest')
    // white shirt sleeves outside, a knitted vest in the middle
    for (let y = top; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++)
        if (bodyIn(x, y) && Math.abs(x - bx) > 8 + (y - top) * 0.35)
          cv.put(x, y, CLOTH.paper, Math.min(2, shade(x, y, bx - 4, 64, 34, 22)), 'sleeve');
  if (['suit', 'open', 'shirtsleeves', 'pearls', 'vest', 'blouse'].includes(o.kind)) {
    const bare = o.kind === 'pearls' || o.kind === 'blouse';
    const shirt = bare ? sk : CLOTH.white;
    const depth = bare ? 7 : cut === 'double' ? 9 : cut === 'shawl' ? 14 : 11;
    for (let y = top; y < top + depth; y++)
      for (let x = bx - 8; x <= bx + 8; x++)
        if (vIn(x, y, depth, 0.48)) cv.put(x, y, shirt, x > bx + 1 ? 1 : 2, 'shirt');
    if (o.kind !== 'shirtsleeves' && !bare)
      for (let y = top; y < top + depth + 1; y++)
        for (let x = bx - 9; x <= bx + 9; x++)
          if (!vIn(x, y, depth, 0.48) && vIn(x, y, depth + 2, 0.48) && bodyIn(x, y))
            cv.put(x, y, cloth, 2, 'lapel');
    if (o.kind === 'open' || o.kind === 'shirtsleeves')
      for (let y = top; y < top + 4; y++)
        for (let x = bx - 2; x <= bx + 2; x++)
          if (Math.abs(x - bx) <= (top + 4 - y) * 0.6) cv.put(x, y, sk, 1, 'skin');
    if (o.kind === 'blouse') {
      // a soft collar turned outwards, and small buttons
      for (let y = top - 1; y < top + 8; y++)
        for (const side of [-1, 1])
          for (let k = 0; k < 3; k++) {
            const x = bx + side * Math.round((top + 8 - y) * 0.52 + k);
            if (bodyIn(x, y)) cv.put(x, y, CLOTH.white, side < 0 ? 2 : 0, 'lapel');
          }
      for (let y = top + 10; y < SIZE; y += 4) cv.put(bx, y, CLOTH.white, 1, 'button');
    }
    if (o.neck === 'cravat' || o.neck === 'kerchief')
      for (let y = top - 3; y < top + (o.neck === 'cravat' ? 6 : 3); y++)
        for (let x = bx - 5; x <= bx + 4; x++)
          if (Math.abs(x - bx + 0.5) <= (y < top ? 5 : 5.5 - (y - top) * 0.7))
            cv.put(
              x,
              y,
              CLOTH[o.tie ?? 'red'],
              (x + 2 * y) % 5 === 0 ? 0 : x > bx + 1 ? 1 : 2,
              'collar',
            );
    if (o.neck === 'kerchief')
      for (let k = 0; k < 4; k++) {
        cv.put(bx - 4 - k, top + 3 + k, CLOTH[o.tie ?? 'red'], 2, 'scarf');
        cv.put(bx - 3 - k, top + 3 + k, CLOTH[o.tie ?? 'red'], 0, 'scarf');
      }
    if (o.neck === 'ribbonbow')
      for (let y = 0; y < 10; y++)
        for (let x = -5; x <= 5; x++)
          if (y < 4 ? Math.abs(y - 1.5) <= Math.abs(x) * 0.45 : Math.abs(Math.abs(x) - y / 3) < 1)
            cv.put(bx + x, top + 3 + y, CLOTH[o.tie ?? 'red'], x < 0 ? 2 : x === 0 ? 0 : 1, 'tie');
    if (o.neck === 'beads')
      for (let x = bx - 7; x <= bx + 7; x += 2)
        cv.put(
          x,
          top + 5 - Math.round(((x - bx) / 7) ** 2 * 5),
          CLOTH.teal,
          x > bx ? 1 : 2,
          'pearl',
        );
    if (o.neck === 'pendant') {
      for (let x = bx - 4; x <= bx + 4; x++)
        cv.put(x, top + 4 - Math.abs(x - bx), CLOTH.gold, 1, 'gold');
      for (const [dx, dy, t] of [
        [0, 5, 2],
        [-1, 6, 2],
        [0, 6, 1],
        [1, 6, 0],
        [0, 7, 0],
      ] as const)
        cv.put(bx + dx, top + dy, CLOTH.gold, t, 'gold');
    }
    if (cut === 'peak')
      for (const side of [-1, 1])
        for (const [dx, dy] of [
          [6, 3],
          [7, 3],
          [8, 2],
          [7, 4],
          [6, 4],
          [9, 1],
        ] as const)
          cv.put(bx + side * dx, top + dy, cloth, side < 0 ? 3 : 1, 'lapel');
    if (cut === 'shawl')
      for (let y = top; y < top + 15; y++)
        for (const side of [-1, 1])
          for (let k = 0; k < 3; k++) {
            const x = bx + side * Math.round((top + 15 - y) * 0.48 + 1 + k);
            if (bodyIn(x, y)) cv.put(x, y, CLOTH.ink, k === 0 ? 2 : 1, 'lapel');
          }
    if (cut === 'double')
      for (const x of [bx - 5, bx + 4])
        for (let y = top + 10; y < SIZE; y += 4) {
          cv.put(x, y, CLOTH.gold, 2, 'button');
          cv.put(x + 1, y, CLOTH.gold, 0, 'button');
        }
    if (cut === 'waistcoat')
      for (let y = top + 7; y < SIZE; y++)
        for (let x = bx - 5; x <= bx + 5; x++)
          if (Math.abs(x - bx) >= (top + 13 - y) * 0.6 && Math.abs(x - bx) <= 2 + (y - top) * 0.3)
            cv.put(x, y, CLOTH.fur, x > bx + 1 ? 0 : 1, 'waistcoat');
    const pattern = o.pattern ?? 'plain';
    if (o.tie && o.kind !== 'blouse' && pattern === 'bow') {
      const tie: Ramp = CLOTH[o.tie];
      for (let y = 0; y < 4; y++)
        for (let x = -5; x <= 5; x++)
          if (Math.abs(x) >= 1 && Math.abs(y - 1.5) <= Math.abs(x) * 0.5)
            cv.put(bx + x, top + 1 + y, tie, x < 0 ? 2 : 1, 'tie');
      for (let y = 1; y < 3; y++) cv.put(bx, top + 1 + y, tie, 0, 'tie');
    } else if (o.tie && o.kind !== 'blouse') {
      const tie: Ramp = CLOTH[o.tie];
      const off = o.askew ? 1 : 0;
      const loose = o.kind === 'shirtsleeves' ? 3 : 0;
      for (let y = top + 1 + loose; y < SIZE; y++) {
        const knot = y < top + 3 + loose;
        const w = knot ? 1 : y > top + 14 ? 2 : 1;
        for (let x = bx - w + off; x <= bx + w - 1 + off + (knot ? 1 : 0); x++) {
          const u = x - bx - off;
          const dark =
            !knot &&
            ((pattern === 'striped' && (u + y) % 4 === 0) ||
              (pattern === 'dotted' && y % 3 === 0 && (u + (y % 2)) % 2 === 0) ||
              (pattern === 'checked' && y % 4 < 2 !== u < 0) ||
              (pattern === 'chevron' && (y + Math.abs(u + 0.5) * 2) % 4 < 1) ||
              (pattern === 'halves' && u >= 0));
          const light = pattern === 'dotted' && dark;
          cv.put(x, y, light ? CLOTH.white : tie, dark && !light ? 0 : u <= -1 ? 2 : 1, 'tie');
        }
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
  if (o.kind === 'field') {
    // a field jacket: stand collar, zip, shoulder straps, two flap pockets
    for (let y = top - 2; y < top + 3; y++)
      for (let x = bx - 7; x <= bx + 6; x++)
        if (Math.abs(x - bx) > (y - top + 2) * 0.5)
          cv.put(x, y, cloth, y === top - 2 ? 3 : x > bx ? 0 : 2, 'collar');
    for (let y = top + 2; y < SIZE; y++) cv.put(bx, y, CLOTH.fur, y % 2, 'button');
    for (const side of [-1, 1]) {
      for (let k = 12; k < 22; k++)
        for (let y = 0; y < 2; y++) {
          const x = bx + side * k;
          const yy = Math.round(top + 2 + (k - 9) / 2.7) + y;
          if (bodyIn(x, yy)) cv.put(x, yy, cloth, y === 0 ? 3 : 0, 'strap');
        }
      for (let x = 6; x < 13; x++) {
        cv.put(bx + side * x, top + 10, cloth, 3, 'pocket');
        cv.put(bx + side * x, top + 11, cloth, 0, 'pocket');
      }
    }
    cv.put(bx - 9, top + 7, CLOTH.gold, 2, 'pin');
    cv.put(bx - 8, top + 7, CLOTH.gold, 1, 'pin');
  }
  if (o.kind === 'vest') {
    for (let y = top + 12; y < SIZE; y += 2)
      for (let x = bx - 12; x <= bx + 12; x += 3)
        if (cv.matAt(x, y) === 'cloth') cv.put(x, y, cloth, 0, 'cloth');
    // the pass on its ribbon
    for (let y = top + 2; y < top + 11; y++) {
      cv.put(bx - 5 + Math.floor((y - top) / 4), y, CLOTH.teal, 2, 'ribbon');
      cv.put(bx + 5 - Math.floor((y - top) / 4), y, CLOTH.teal, 1, 'ribbon');
    }
    for (let y = top + 11; y < top + 17; y++)
      for (let x = bx - 3; x <= bx + 3; x++)
        cv.put(x, y, CLOTH.paper, y === top + 11 ? 0 : x > bx + 1 ? 1 : 2, 'pass');
    for (let y = top + 13; y < top + 16; y++)
      for (let x = bx - 2; x <= bx - 1; x++) cv.put(x, y, CLOTH.navy, 1, 'pass');
  }
  if (o.kind === 'rollneck') {
    // a jacket open over a roll-neck
    const knit: Ramp = CLOTH[o.tie ?? 'paper'];
    for (let y = top - 1; y < SIZE; y++)
      for (let x = bx - 9; x <= bx + 9; x++)
        if (Math.abs(x - bx) <= Math.min(9, 7.5 - (y - top) * 0.18) && bodyIn(x, Math.max(y, top)))
          cv.put(x, y, knit, x > bx + 2 ? 0 : (x + 40) % 3 === 0 ? 1 : 2, 'knit');
    for (let y = top - 5; y < top + 2; y++)
      for (let x = bx - 6; x <= bx + 5; x++)
        cv.put(x, y, knit, y === top + 1 || x > bx + 3 ? 0 : y === top - 5 ? 2 : 1, 'collar');
  }
  // one small thing worn on the left breast
  if (o.accent) {
    const ax = bx - 14;
    const ay = top + 9;
    const dots: Record<Accent, readonly [number, number, ClothKey, number][]> = {
      pocket: [
        [0, 0, 'white', 2],
        [1, -1, 'white', 2],
        [2, 0, 'white', 1],
        [3, -1, 'white', 1],
        [4, 0, 'white', 0],
        [0, 1, 'ink', 2],
        [1, 1, 'ink', 2],
        [2, 1, 'ink', 2],
        [3, 1, 'ink', 2],
        [4, 1, 'ink', 2],
      ],
      pin: [
        [3, -2, 'gold', 2],
        [4, -2, 'gold', 1],
        [3, -1, 'gold', 1],
        [4, -1, 'gold', 0],
      ],
      brooch: [
        [2, -1, 'gold', 2],
        [1, 0, 'gold', 2],
        [2, 0, 'teal', 2],
        [3, 0, 'gold', 1],
        [2, 1, 'gold', 0],
      ],
      carnation: [
        [2, -2, 'red', 2],
        [1, -1, 'red', 2],
        [2, -1, 'red', 1],
        [3, -1, 'red', 1],
        [2, 0, 'red', 0],
        [2, 1, 'olive', 2],
        [2, 2, 'olive', 1],
      ],
      ribbon: [
        [1, -1, 'navy', 2],
        [2, -1, 'white', 1],
        [3, -1, 'red', 1],
        [1, 0, 'navy', 1],
        [2, 0, 'white', 0],
        [3, 0, 'red', 0],
      ],
    };
    for (const [dx, dy, c, t] of dots[o.accent]) cv.put(ax + dx, ay + dy, CLOTH[c], t, 'accent');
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
      if (
        cv.matAt(x, y) === null ||
        cv.matAt(x, y) === 'hair' ||
        (y < top - 2 && cv.matAt(x, y) !== 'collar')
      )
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
    const kind = spec.eyes;
    for (let x = e.x0; x < e.x0 + e.w; x++) {
      cv.put(x, eyeY - 1, CLOTH.ink, 1, 'lash');
      cv.put(x, eyeY, CLOTH.white, 0, 'eye');
      if (kind === 'wide') {
        cv.put(x, eyeY - 1, CLOTH.white, 0, 'eye');
        cv.put(x, eyeY - 2, CLOTH.ink, 1, 'lash');
      }
      if (kind === 'hooded') cv.put(x, eyeY - 2, sk, 0, 'lid');
      if (kind === 'narrow') cv.put(x, eyeY + 1, sk, 0, 'lid');
      if (kind === 'bags') cv.put(x, eyeY + 2, sk, 0, 'lid');
      if (kind === 'deep') {
        cv.put(x, eyeY - 2, sk, 0, 'lid');
        cv.put(x, eyeY + 1, sk, 0, 'lid');
      }
    }
    if (kind === 'lashes') {
      cv.put(e.x0 - 1, eyeY - 2, CLOTH.ink, 1, 'lash');
      cv.put(e.x0 + e.w, eyeY - 2, CLOTH.ink, 1, 'lash');
      cv.put(e.x0 + e.w, eyeY - 1, CLOTH.ink, 1, 'lash');
    }
    if (kind === 'deep') cv.put(e.x0 + (e.w === 4 ? -1 : e.w), eyeY, sk, 0, 'lid');
    const ix = Math.max(e.x0, Math.min(e.x0 + e.w - 1, e.iris + look));
    cv.put(ix, eyeY, CLOTH.ink, 0, 'iris');
    if (kind === 'wide') cv.put(ix, eyeY - 1, CLOTH.ink, 0, 'iris');
    if (e.w === 4 && ix + 1 < e.x0 + e.w) cv.put(ix + 1, eyeY, CLOTH.navy, 1, 'iris');
    if (e.lid === 1) for (let x = e.x0; x < e.x0 + e.w; x++) cv.put(x, eyeY, sk, 1, 'lid');
  }
  const browCol = ['grey', 'white', 'salt'].includes(spec.hairCol)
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
  const browY = eyeY - (spec.eyes === 'wide' ? 4 : 3);
  const heavy = a.thick || a.brows === 'heavy' || spec.weight === 'bushy';
  const th = heavy ? 2 : 1;
  const browTone = spec.weight === 'light' && !heavy ? 2 : 1;
  for (let i = 0; i < 4; i++) {
    const yo = i === 3 ? shape[2] : i === 0 ? shape[0] : shape[1];
    for (let t = 0; t < th; t++) {
      cv.put(
        fx - 8 + i,
        browY + (i === 3 ? shape[2] : i === 0 ? shape[0] : shape[1]) + t,
        browCol,
        browTone - t,
        'brow',
      );
      cv.put(fx + 6 - i, browY + yo + t, browCol, browTone - t, 'brow');
    }
  }
  if (spec.weight === 'joined')
    for (let x = fx - 4; x <= fx + 2; x += 2) cv.put(x, browY + 1, browCol, 1, 'brow');
  const nose = spec.nose;
  const noseY = eyeY + (nose === 'button' ? 4 : nose === 'long' ? 6 : 5);
  for (let y = eyeY + (nose === 'button' ? 3 : 1); y <= noseY; y++) {
    // the hooked nose breaks towards the viewer's left at the bridge
    const x = nose === 'hooked' && y >= eyeY + 2 && y <= eyeY + 4 ? fx - 1 : fx;
    cv.put(x, y, sk, 0, 'nose');
    if (nose === 'broad' && y > eyeY + 3) cv.put(fx + 1, y, sk, 0, 'nose');
  }
  cv.put(fx - (nose === 'hooked' ? 2 : 1), noseY - 1, sk, 2, 'nose');
  const nl = nose === 'broad' ? 3 : nose === 'narrow' ? 1 : 2;
  for (let x = fx - nl; x <= fx; x++) cv.put(x, noseY + 1, sk, 0, 'nose');
  if (nose !== 'narrow') cv.put(fx + 1, noseY, sk, 0, 'nose');
  if (nose === 'broad') cv.put(fx + 2, noseY + 1, sk, 0, 'nose');
  const mouthBox = (x: number, y: number): boolean =>
    y >= mouthY - 1 && y <= mouthY + 1 && x >= fx - 3 && x <= fx + 3;
  const fh = spec.facial;
  const chin = cy + ry + 1;
  const beardIn = (x: number, y: number): boolean => {
    const jawEdge = !headIn(x - 3, y) || !headIn(x + 3, y) || !headIn(x, y + 3);
    if (fh === 'full' || fh === 'long') return y >= mouthY - 3;
    if (fh === 'chinstrap') return y >= mouthY - 5 && jawEdge;
    if (fh === 'goatee' || fh === 'vandyke') return y >= mouthY + 2 && Math.abs(x - fx) <= 4;
    if (fh === 'sideburns')
      return (x > cx + rx - 5 || x < cx - rx + 2) && y >= eyeY + 1 && y <= mouthY;
    return false;
  };
  if (fh)
    for (let y = eyeY; y <= chin; y++)
      for (let x = cx - rx - 2; x <= cx + rx; x++)
        if (headIn(x, y) && !mouthBox(x, y)) {
          if (beardIn(x, y)) cv.put(x, y, hr, x > cx + 2 ? 0 : 1, 'beard');
          else if (fh === 'stubble' && y >= mouthY - 2 && (x + y) % 2 === 0)
            cv.put(x, y, sk, 0, 'stubble');
        }
  if (fh === 'long' || fh === 'vandyke')
    for (let y = chin - 1; y < chin + (fh === 'long' ? 9 : 4); y++)
      for (let x = cx - rx; x <= cx + rx; x++) {
        const w = fh === 'long' ? 8 - (y - chin) * 0.7 : 2.5 - (y - chin) * 0.5;
        if (Math.abs(x - fx) <= w)
          cv.put(x, y, hr, x > fx + 3 ? 0 : (x * 5 + y) % 4 === 0 ? 0 : 1, 'beard');
      }
  // marks on the skin
  const dab = (list: readonly (readonly [number, number])[], t: number): void => {
    for (const [x, y] of list) if (cv.matAt(x, y) === 'skin') cv.put(x, y, sk, t, 'skin');
  };
  if (spec.cheeks === 'gaunt')
    for (let k = 0; k < 5; k++)
      dab(
        [
          [fx + 8 - k, eyeY + 5 + k],
          [fx + 9 - k, eyeY + 5 + k],
          [fx - 8 + (k >> 1), eyeY + 5 + k],
        ],
        0,
      );
  if (spec.cheeks === 'round')
    for (let x = 0; x < 3; x++)
      dab(
        [
          [fx - 7 + x, eyeY + 4],
          [fx + 5 + x, eyeY + 4],
        ],
        3,
      );
  if (spec.chin === 'cleft')
    dab(
      [
        [fx, cy + ry - 2],
        [fx, cy + ry - 1],
      ],
      0,
    );
  if (spec.chin === 'double')
    for (let x = -4; x <= 6; x++)
      cv.put(
        cx + x,
        cy + ry + 2 - Math.round((Math.abs(x - 1) / 5) ** 2 * 2),
        sk,
        x > 3 ? 0 : 1,
        'skin',
      );
  switch (spec.mark) {
    case 'freckles':
      dab(
        [
          [fx - 7, eyeY + 3],
          [fx - 5, eyeY + 4],
          [fx - 3, eyeY + 3],
          [fx + 3, eyeY + 3],
          [fx + 5, eyeY + 4],
          [fx + 7, eyeY + 3],
        ],
        0,
      );
      break;
    case 'mole':
      cv.put(fx + 6, mouthY - 2, CLOTH.ink, 1, 'mole');
      break;
    case 'scar':
      for (let k = 0; k < 6; k++)
        cv.put(fx + 5 + (k >> 1), eyeY + 2 + k, spec.skin === 'pale' ? CLOTH.red : sk, 3, 'scar');
      break;
    case 'forehead':
      for (let x = fx - 5; x <= fx + 5; x++)
        dab(
          [
            [x, eyeY - 6],
            [x + 1, eyeY - 8],
          ],
          0,
        );
      break;
    case 'crowsfeet':
      dab(
        [
          [fx + 7, eyeY - 1],
          [fx + 8, eyeY - 2],
          [fx + 7, eyeY + 1],
          [fx + 8, eyeY + 2],
          [fx - 9, eyeY + 1],
        ],
        0,
      );
      break;
    case 'cheeklines':
      for (let k = 0; k < 4; k++)
        dab(
          [
            [fx - 3 - (k >> 1), eyeY + 6 + k],
            [fx + 3 + (k >> 1), eyeY + 6 + k],
          ],
          0,
        );
      break;
    case 'blush':
      for (const x of [fx - 7, fx - 6, fx + 5, fx + 6, fx + 7])
        if (cv.matAt(x, eyeY + 5) === 'skin' && (x + eyeY) % 2 === 0)
          cv.put(x, eyeY + 5, CLOTH.red, 2, 'blush');
      break;
    case 'dimple':
      dab(
        [
          [fx + 5, mouthY - 1],
          [fx + 5, mouthY],
          [fx - 5, mouthY],
        ],
        0,
      );
      break;
    default:
  }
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
  const wide = spec.lips === 'wide' ? 1 : 0;
  const x0 = (mouth === 'tight' ? fx - 2 : fx - 3) - wide;
  const x1 = (mouth === 'tight' ? fx + 2 : fx + 3) + wide;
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
  else if (spec.lips === 'full')
    for (let x = fx - 2; x <= fx + 1; x++) cv.put(x, mouthY + 1, lip, 2, 'mouth');
  else if (spec.lips !== 'thin')
    for (let x = fx - 1; x <= fx + 1; x++) cv.put(x, mouthY + 1, sk, 2, 'lip');
  if (fh && ['moustache', 'full', 'long', 'handlebar', 'vandyke'].includes(fh)) {
    for (let x = fx - 3; x <= fx + 3; x++) {
      cv.put(x, mouthY - 2, hr, 1, 'beard');
      if (x !== fx) cv.put(x, mouthY - 1, hr, x > fx ? 0 : 1, 'beard');
    }
    if (fh === 'handlebar')
      for (const side of [-1, 1])
        for (const [dx, dy] of [
          [4, -1],
          [5, -1],
          [5, -2],
          [6, -3],
        ] as const)
          cv.put(fx + side * dx, mouthY + dy, hr, side < 0 ? 1 : 0, 'beard');
  }

  // 6. hair on top
  const back = (x: number, y: number): boolean => x > cx + rx * 0.5 && y < eyeY + 1;
  const crown = (y: number, k: number): boolean => y < cy - ry * k;
  const hairPx = (x: number, y: number): boolean => {
    const side = back(x, y);
    const inFace = faceFront(x, y) && headIn(x, y);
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
    if (s === 'sidepart')
      return E(x, y, 1.8) && (y < cy - ry * 0.62 + (x - cx + rx) * 0.22 || side) && y < eyeY + 1;
    if (s === 'middle')
      return E(x, y, 1.9) && y < eyeY + 2 && (y < cy - ry * 0.74 + Math.abs(x - fx) * 0.5 || side);
    if (s === 'pompadour')
      return (
        (ell(x, y, cx - 2, cy - ry * 0.88, rx + 1.5, ry * 0.52) && crown(y, 0.45)) ||
        (E(x, y, 1) && side)
      );
    if (s === 'receding') return E(x, y, 1) && (crown(y, 0.74) || side);
    if (s === 'combover') return E(x, y, 0.9) && ((crown(y, 0.6) && (x + y * 2) % 4 !== 0) || side);
    if (s === 'buzz') return E(x, y, 0.2) && (crown(y, 0.5) || (side && y < cy));
    if (s === 'afro') return ell(x, y, cx + 0.5, cy - 5, rx + 6, ry + 3) && !inFace && y < cy + 4;
    if (s === 'hightop')
      return (
        (Math.abs(x - cx) <= rx - (y < cy - ry - 2 ? 1 : 0) &&
          y >= cy - ry - 3 &&
          crown(y, 0.45)) ||
        (E(x, y, 0.5) && side)
      );
    if (s === 'widow')
      return E(x, y, 1.4) && (y < cy - ry * 0.62 + Math.max(0, 4 - Math.abs(x - fx)) || side);
    if (s === 'quiff')
      return (
        (E(x, y, 1.4) && (crown(y, 0.5) || side)) ||
        (ell(x, y, cx - 6, cy - ry + 0.5, 7, 4.5) && crown(y, 0.45))
      );
    if (s === 'undercut')
      return (
        (ell(x, y, cx - 1, cy - ry * 0.75, rx + 0.5, ry * 0.46) && crown(y, 0.44)) ||
        (E(x, y, 0.2) && side && (x + y) % 2 === 0)
      );
    if (s === 'locs')
      return (
        E(x, y, 2.6) &&
        y < cy + ry * 0.9 &&
        !(inFace && y > cy - ry * 0.4) &&
        (y < cy - 6 || x % 3 !== 0)
      );
    if (s === 'pixie')
      return E(x, y, 1.4) && y < eyeY + 2 && (y < cy - ry * 0.34 + (x < fx ? 2 : -1) || side);
    if (s === 'fringe')
      return E(x, y, 2.3) && y < cy + ry * 0.45 && !(inFace && y > cy - ry * 0.26);
    if (s === 'shoulder')
      return (
        ell(x, y, cx + 0.5, cy + 2, rx + 3 + (y % 5 < 2 ? 1 : 0), ry + 5) &&
        E(x, Math.min(y, cy), 2.6) &&
        y < cy + ry + 3 &&
        !(faceFront(x, y) && (headIn(x, y) || y > cy) && y > cy - ry * 0.35) &&
        (y < cy || x > cx + rx * 0.45 || x < cx - rx + 1)
      );
    if (s === 'updo')
      return (E(x, y, 1) && (crown(y, 0.45) || side)) || ell(x, y, cx + 2, cy - ry - 1.5, 7, 4.5);
    if (s === 'ponytail')
      return (E(x, y, 1) && (crown(y, 0.45) || side)) || ell(x, y, cx + rx + 2.5, cy + 1, 3.2, 11);
    if (s === 'braids')
      return (
        (E(x, y, 1.2) && (crown(y, 0.42) || side)) ||
        (Math.abs(x - (cx + rx + 1)) <= (y % 4 === 0 ? 1 : 2) && y > eyeY - 4 && y < 55 + dy)
      );
    if (s === 'chignon')
      return (E(x, y, 1) && (crown(y, 0.42) || side)) || ell(x, y, cx + rx + 1, cy + 7, 4.5, 4);
    if (s === 'ringlets')
      return (
        E(x, y, 2.4) &&
        y < cy + ry * 0.95 &&
        !(inFace && y > cy - ry * 0.34) &&
        (y < cy - 3 || (x + (y % 4 < 2 ? 0 : 1)) % 4 !== 0)
      );
    if (s === 'bowl') return E(x, y, 1.9) && y < cy - ry * 0.3 + (x > cx + 3 ? 3 : 0);
    if (s === 'spiky')
      return (
        (Math.abs(x - cx) <= rx && y > cy - ry - 4 + ((x * 2 + 40) % 5) && crown(y, 0.5)) ||
        (E(x, y, 0.8) && side)
      );
    if (s === 'cornrows')
      return E(x, y, 0.6) && (crown(y, 0.5) || side) && (x + Math.floor(y / 3)) % 3 !== 0;
    if (s === 'headscarf')
      return E(x, y, 2.6) && y < cy + ry + 4 && !(inFace && y > cy - ry * 0.55);
    if (s === 'turban')
      return ell(x, y, cx + 0.5, cy - ry * 0.8, rx + 3.6, ry * 0.72) && crown(y, 0.4);
    return false;
  };
  // a cap goes over hair that hangs down; it takes the place of everything on top
  if (!a.hat || s === 'long') {
    for (let y = 0; y < cy + ry; y++)
      for (let x = 0; x < SIZE; x++)
        if (hairPx(x, y)) {
          let t = shade(x, y, cx - 2, cy - 4, rx + 3, ry + 3);
          if (wrapped)
            t = (x + y * 2) % 9 === 0 && t > 0 ? t - 1 : t; // folds
          else if (s === 'sidepart' && x === fx - 4 && y < cy - ry * 0.55) t = 0;
          else if (s === 'slick' && (x + 2 * y) % 6 === 0 && t >= 1) t = 3;
          else if ((x * 5 + y * 3) % 7 === 0 && t >= 1) t -= 1; // strands
          cv.put(x, y, top0, Math.min(t, 3), 'hair');
        }
    // hairline in shadow, with a few irregular strands on the forehead
    for (let y = 0; y < SIZE - 1; y++)
      for (let x = 0; x < SIZE; x++)
        if (cv.matAt(x, y) === 'hair' && cv.matAt(x, y + 1) === 'skin') {
          cv.put(x, y, top0, 0, 'hair');
          if (!wrapped && (x * 7 + 3) % 11 < 2 && x < cx + 2 && y < eyeY - 4)
            cv.put(x, y + 1, hr, 0, 'hair');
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
  const frames = spec.glasses;
  if (frames) {
    const g = frames === 'wire' || frames === 'monocle' ? CLOTH.gold : CLOTH.ink;
    for (const [n, e] of eyes.entries()) {
      if (frames === 'monocle' && n === 0) continue;
      const [l, r] = [e.x0 - 1, e.x0 + e.w];
      for (let x = l; x <= r; x++) {
        const corner = x === l || x === r;
        if (corner && (frames === 'round' || frames === 'wire' || frames === 'monocle')) continue;
        cv.put(x, eyeY - 2, g, 1, 'glasses');
        if (frames !== 'halfrim') cv.put(x, eyeY + 1, g, 1, 'glasses');
      }
      for (const x of [l, r])
        for (let y = eyeY - 1; y <= eyeY; y++)
          if (frames !== 'halfrim' || y < eyeY) cv.put(x, y, g, 1, 'glasses');
      if (frames === 'cateye') cv.put(n === 0 ? l - 1 : r + 1, eyeY - 3, g, 1, 'glasses');
      if (frames === 'tinted')
        for (let x = l + 1; x < r; x++)
          for (let y = eyeY - 1; y <= eyeY; y++)
            cv.put(x, y, CLOTH.navy, x === l + 1 && y < eyeY ? 2 : 0, 'glasses');
      if (frames === 'monocle')
        for (let y = eyeY + 2; y < mouthY + 6; y += 2) cv.put(r, y, g, 1, 'glasses');
    }
    if (frames !== 'monocle') {
      for (let x = fx - 3; x <= fx + 1; x++) cv.put(x, eyeY - 1, g, 1, 'glasses');
      for (let x = fx + 7; x < cx + rx; x++) cv.put(x, eyeY - 1, g, 0, 'glasses');
    }
  }
  if (spec.ears) {
    const [ex, ey] = [cx + rx, eyeY + 5];
    cv.put(ex, ey, CLOTH.gold, 2, 'earring');
    if (spec.ears === 'hoop')
      for (const [dx, dy, t] of [
        [-1, 1, 2],
        [1, 1, 1],
        [-1, 2, 1],
        [1, 2, 0],
        [0, 3, 1],
      ] as const)
        cv.put(ex + dx, ey + dy, CLOTH.gold, t, 'earring');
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
const FLAT = new Set(['eye', 'iris', 'lash', 'teeth', 'glint', 'sweat', 'glasses', 'earring']);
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
