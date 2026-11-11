import { describe, expect, it } from 'vitest';
import { createFlagStore, decayFlags, getFlag, plantFlag, purgeFlags } from '../src/flags';
import { canonicalJson, CanonicalJsonError, findNonJson } from '../src/save/canonical';
import { brand, type ActorId } from '../src/state/ids';

describe('canonical JSON', () => {
  it('sorts keys recursively and is identical across runs', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });

  it('rejects undefined, NaN, Infinity, functions and class instances with a path', () => {
    expect(() => canonicalJson({ a: { b: undefined } })).toThrow(CanonicalJsonError);
    expect(() => canonicalJson({ a: [1, Number.NaN] })).toThrow(/a\[1\]/);
    expect(() => canonicalJson({ a: Infinity })).toThrow(CanonicalJsonError);
    expect(() => canonicalJson({ f: () => 1 })).toThrow(CanonicalJsonError);
    expect(() => canonicalJson({ m: new Map() })).toThrow(CanonicalJsonError);
    expect(findNonJson({ ok: [1, 'x', true, null, { n: 2 }] })).toBeNull();
    expect(findNonJson({ a: { b: undefined } })?.path).toBe('a.b');
  });

  it('normalizes -0 to 0', () => {
    expect(canonicalJson({ x: -0 })).toBe('{"x":0}');
  });
});

describe('flag store lifecycle', () => {
  const okoro = brand<ActorId>('act:gen_okoro');
  const base = { subjects: [okoro], visible: false, ttl: null, halfLife: null, source: null };

  it('re-planting strengthens with diminishing returns instead of duplicating', () => {
    const store = createFlagStore();
    plantFlag(store, { ...base, key: 'pardoned:aide:gen_okoro', strength: 0.5 }, 1, 0.5);
    const r = plantFlag(store, { ...base, key: 'pardoned:aide:gen_okoro', strength: 1 }, 2, 0.5);
    expect(r.created).toBe(false);
    expect(Object.keys(store.byId)).toHaveLength(1);
    expect(r.flag.strength).toBeCloseTo(0.75, 10);
    const r3 = plantFlag(store, { ...base, key: 'pardoned:aide:gen_okoro', strength: 1 }, 3, 0.5);
    expect(r3.flag.strength).toBeLessThan(1);
    expect(r3.flag.strength - 0.75).toBeLessThan(0.75 - 0.5);
  });

  it('decays by half-life and purges expired or negligible flags', () => {
    const store = createFlagStore();
    plantFlag(store, { ...base, key: 'a', strength: 0.8, halfLife: 2 }, 1, 0.5);
    plantFlag(store, { ...base, key: 'b', strength: 0.8, ttl: 3 }, 1, 0.5);
    decayFlags(store);
    decayFlags(store);
    expect(getFlag(store, 'a')?.strength).toBeCloseTo(0.4, 10);
    expect(purgeFlags(store, 3, 0.02).map((f) => f.key)).toEqual([]);
    expect(purgeFlags(store, 4, 0.02).map((f) => f.key)).toEqual(['b']);
    expect(getFlag(store, 'b')).toBeNull();
    for (let i = 0; i < 20; i++) decayFlags(store);
    expect(purgeFlags(store, 5, 0.02).map((f) => f.key)).toEqual(['a']);
  });
});
