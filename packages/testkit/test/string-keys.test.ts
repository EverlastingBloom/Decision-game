/**
 * M11 slice 3 (D-126): every id the client puts on screen has a string key, so no label falls
 * back to text built from the id (section 18: no user-visible text in code). The pseudo-locale
 * scan found these gaps on screen; this finds them without a browser. Also: the view names
 * regions by their own names, which the client could not rebuild from ids.
 */
import { describe, expect, it } from 'vitest';
import { buildView } from '@mandate/core';
import { buildWorld, loadContent } from '../src';

const content = loadContent();
const S = content.strings['en'] ?? {};
const missing = (prefix: string, ids: Iterable<string>): string[] =>
  [...new Set(ids)].filter((id) => S[`${prefix}${id}`] === undefined).sort();

/** Every `kind:` of a flag key that content plants (`isolated:{target}` gives `isolated`). */
function plantedFlagKinds(): string[] {
  const kinds = new Set<string>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') {
      const o = x as Record<string, unknown>;
      const key = o['effect'] === 'plantFlag' ? o['key'] : o['flag'];
      if (typeof key === 'string' && /^[a-z_]+:/.test(key)) kinds.add(key.split(':')[0] ?? key);
      Object.values(o).forEach(walk);
    }
  };
  walk(content);
  // D-132: scenario packs plant flags at the start of a run.
  for (const p of content.packs)
    for (const f of p.start.flags) kinds.add(f.key.split(':')[0] ?? f.key);
  return [...kinds];
}

describe('string keys for the ids the client shows (D-126)', () => {
  const w = buildWorld({ seed: 4 });
  const v = buildView(w.state, content);

  it('military branches (ids carry `branch:`, keys do not)', () => {
    const ids = v.military.branches.map((b) => b.id.replace(/^branch:/, ''));
    expect(ids.length).toBeGreaterThan(0);
    expect(missing('branch.', ids)).toEqual([]);
  });

  it('verb categories, actor roles, and law areas', () => {
    expect(
      missing(
        'category.',
        content.verbs.map((x) => x.category),
      ),
    ).toEqual([]);
    expect(
      missing(
        'role.',
        v.actors.map((a) => String(a.role)),
      ),
    ).toEqual([]);
    expect(
      missing(
        'area.',
        v.laws.catalog.map((c) => c.area),
      ),
    ).toEqual([]);
  });

  it('every nation template (the new-game screen describes each, D-131)', () => {
    const S = content.strings['en'] ?? {};
    expect(content.nations.map((n) => `nation.${n.id}.blurb`).filter((k) => !(k in S))).toEqual([]);
  });

  it('every clause parameter (the draft screen labels its sliders with them)', () => {
    const names = content.clauses.flatMap((c) => c.params.map((p) => p.name));
    expect(missing('param.', names)).toEqual([]);
  });

  it('every flag kind content plants', () => {
    const kinds = plantedFlagKinds();
    expect(kinds).toContain('isolated');
    expect(missing('flag.', kinds)).toEqual([]);
  });

  it('the view lists the regions by name, sorted by id', () => {
    const regions = Object.values(w.state.nation.society.regions);
    expect(v.nation.regions.length).toBe(regions.length);
    for (const r of regions)
      expect(v.nation.regions.find((x) => x.id === String(r.id))?.name).toBe(r.name);
    const ids = v.nation.regions.map((r) => r.id);
    expect(ids).toEqual([...ids].sort());
  });
});
