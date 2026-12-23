import { describe, expect, it } from 'vitest';
import palette from '@mandate/content/art/palette.json';
import bundle from '@mandate/content/bundle.json';
import {
  ARCHETYPES,
  bustPixels,
  fogPixels,
  PARTS,
  partsOf,
  portraitFrames,
  portraitSpec,
  SIZE,
  TELL_KINDS,
  TELLS,
  tellOf,
} from '../src/portrait';

const ids = new Set(palette.colors.map((c) => c.id));
const NAMES = ['Ada Marsh', 'Tomas Reyes', 'Ilse Brandt', 'Kofi Mensah', 'Wen Zhao', 'Noor Haddad'];
const same = (a: unknown[], b: unknown[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

describe('portraits (D-096)', () => {
  it('is deterministic: the same person always gets the same face', () => {
    for (const n of NAMES)
      expect(
        same(portraitFrames(n, null, 3, false)[0]!, portraitFrames(n, null, 3, false)[0]!),
      ).toBe(true);
  });

  it('uses only palette colours, for every archetype, level and tell', () => {
    const stray = new Set<string>();
    for (const n of NAMES)
      for (const a of [null, ...ARCHETYPES])
        for (const level of [0, 1, 2, 3, 4])
          for (const frame of portraitFrames(n, a, level, true)) {
            expect(frame).toHaveLength(SIZE * SIZE);
            for (const id of frame) if (id && !ids.has(id)) stray.add(id);
          }
    expect([...stray]).toEqual([]);
  });

  it('never shows the archetype below observation 3', () => {
    for (const n of NAMES)
      for (const a of ARCHETYPES)
        for (const level of [0, 1, 2]) {
          const known = portraitFrames(n, a, level, false)[0]!;
          const unknown = portraitFrames(n, null, level, false)[0]!;
          expect(same(known, unknown)).toBe(true);
        }
  });

  it('shows the archetype from observation 3', () => {
    for (const a of ARCHETYPES) {
      const looks = NAMES.filter(
        (n) => !same(portraitFrames(n, a, 3, false)[0]!, portraitFrames(n, null, 3, false)[0]!),
      );
      expect(looks.length, a).toBeGreaterThan(0);
    }
  });

  it('keeps the face when the archetype is revealed', () => {
    for (const n of NAMES)
      for (const a of ARCHETYPES) {
        const before = portraitSpec(n, null);
        const after = portraitSpec(n, a);
        // everything but what is worn and how they look at you, except the technocrat's glasses
        const face = (p: typeof before): unknown => ({ ...p, look: null, glasses: null });
        expect(face(after)).toEqual(face(before));
        if (before.glasses) expect(after.glasses).toBe(before.glasses);
      }
  });

  it('plays six frames per tell, and each tell visibly changes the face', () => {
    for (const kind of TELL_KINDS) {
      expect(TELLS[kind]).toHaveLength(6);
      const spec = portraitSpec('Ada Marsh', 'reformer');
      const frames = TELLS[kind].map((f) => bustPixels(spec, f));
      expect(
        frames.some((f) => !same(f, frames[0]!)),
        kind,
      ).toBe(true);
    }
    // a tell plays only when there is a face to read
    expect(portraitFrames('Ada Marsh', null, 0, true)).toHaveLength(1);
    expect(portraitFrames('Ada Marsh', null, 1, true)).toHaveLength(6);
    expect(TELL_KINDS).toContain(tellOf('Ada Marsh'));
  });

  it('fogs by observation: a one-colour silhouette, blocks, greys, then the person', () => {
    const px = bustPixels(portraitSpec('Kofi Mensah', 'soldier'));
    const colours = (p: (string | null)[]): Set<string> =>
      new Set(p.filter((x): x is string => !!x));
    expect([...colours(fogPixels(px, 0))]).toEqual(['ink3']);
    for (const id of colours(fogPixels(px, 2)))
      expect(['ink3', 'ink4', 'paper0', 'paper1']).toContain(id);
    expect(colours(fogPixels(px, 1)).size).toBeLessThan(colours(px).size);
    expect(same(fogPixels(px, 3), px)).toBe(true);
  });

  it('has a look of its own for every archetype in the content', () => {
    expect([...ARCHETYPES].sort()).toEqual(bundle.archetypes.map((a) => a.id).sort());
  });

  it('draws every part it counts, and at least the 150 shapes of section 19', () => {
    expect(PARTS.shapes.length).toBeGreaterThanOrEqual(150);
    const all = [...PARTS.shapes, ...PARTS.colours];
    expect(new Set(all).size).toBe(all.length);
    const seen = new Set<string>(TELL_KINDS.map((k) => `tell.${k}`));
    for (let n = 0; n < 1500; n++)
      for (const a of [null, ...ARCHETYPES])
        for (const part of partsOf(portraitSpec(`person ${n}`, a))) seen.add(part);
    expect([...seen].sort()).toEqual([...all].sort());
  });

  it('draws each shape differently from its neighbours in the same layer', () => {
    const base = portraitSpec('person 5', null);
    const plain = {
      ...base,
      hairStyle: 'short' as const,
      facial: null,
      glasses: null,
      mark: null,
      ears: null,
      cheeks: null,
      chin: null,
      skin: 'tan' as const,
      look: {
        outfit: { kind: 'suit', cloth: 'navy', tie: 'red' },
        brows: 'flat',
        mouth: 'neutral',
      },
    } as typeof base;
    const field: Record<string, string> = { hair: 'hairStyle', browweight: 'weight' };
    const worn: Record<string, string> = {
      outfit: 'kind',
      cut: 'cut',
      tie: 'pattern',
      accent: 'accent',
    };
    const drawn = new Map<string, string>();
    for (const part of PARTS.shapes) {
      const [layer = '', id = ''] = part.split('.');
      let spec: typeof base;
      if (worn[layer]) {
        const outfit = { ...plain.look.outfit, [worn[layer]]: id };
        spec = { ...plain, look: { ...plain.look, outfit } };
      } else if (layer in plain && layer !== 'face') spec = { ...plain, [layer]: id };
      else if (field[layer]) spec = { ...plain, [field[layer]]: id };
      else continue;
      const key = `${layer}:${bustPixels(spec).join()}`;
      expect(drawn.get(key), `${part} looks like another`).toBeUndefined();
      drawn.set(key, part);
    }
    expect(drawn.size).toBeGreaterThan(100);
  });
});
