import { describe, expect, it } from 'vitest';
import palette from '@mandate/content/art/palette.json';
import {
  ARCHETYPES,
  bustPixels,
  fogPixels,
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
        expect([after.skin, after.hairStyle, after.hairCol, after.rx, after.ry, after.jaw]).toEqual(
          [before.skin, before.hairStyle, before.hairCol, before.rx, before.ry, before.jaw],
        );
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
});
