/**
 * The canonical writer (D-110) must produce byte-identical output to the former implementation,
 * a key-sorting JSON.stringify replacer, kept here as the reference. Every hash, save and golden
 * depends on these bytes.
 */
import { describe, expect, it } from 'vitest';
import { canonicalJson, CanonicalJsonError, createEngine, type WorldState } from '@mandate/core';
import { defaultSetup, loadContent, randomBot } from '../src';

/** The canonical serializer as it was before D-110 (fast path only; valid JSON input). */
function reference(value: unknown): string {
  return JSON.stringify(value, function (_key: string, v: unknown) {
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      const rec = v as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(rec).sort()) sorted[k] = rec[k];
      return sorted;
    }
    return v;
  });
}

describe('canonical writer', () => {
  const cases: [string, unknown][] = [
    ['nested objects and arrays', { b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } }],
    ['array-index keys come first, in numeric order', { b: 1, 10: 'x', 9: 'y', 0: 'z', a: 2 }],
    ['keys that only look numeric stay in string order', { '01': 1, '1': 2, '-1': 3, '1.5': 4 }],
    ['the largest index key and the first non-index', { '4294967294': 1, '4294967295': 2, a: 3 }],
    ['numbers', [-0, 0, 1e21, 1e-7, 0.1 + 0.2, -5, 123456789012345680000, 5e-324]],
    ['strings with escapes and unicode', ['a"b', 'c\\d', '\n\t', 'é', ' ', '\ud800', '😀']],
    ['keys with escapes', { 'a"b': 1, 'c\nd': 2, é: 3 }],
    ['empty containers and primitives', [{}, [], true, false, null, '', 0]],
  ];
  it.each(cases)('%s: byte-identical to the former writer', (_name, input) => {
    expect(canonicalJson(input)).toBe(reference(input));
  });

  it('still rejects non-JSON data with the exact path', () => {
    for (const bad of [
      { a: { b: NaN } },
      { a: [1, undefined] },
      { f: () => 1 },
      { d: new Date(0) },
    ]) {
      expect(() => canonicalJson(bad)).toThrow(CanonicalJsonError);
    }
    expect(() => canonicalJson({ a: { b: [0, Infinity] } })).toThrow(/a\.b\[1\]/);
  });

  it('is byte-identical to the former writer on game states from long runs', () => {
    const engine = createEngine(loadContent(), { validate: false });
    const states: WorldState[] = [];
    for (const seed of [4, 13, 21]) {
      let s = engine.init(defaultSetup(seed));
      const bot = randomBot(seed);
      let n = 0;
      while (s.tick < 31 && s.phase !== 'GameOver' && n < 3000) {
        const r = engine.dispatch(s, bot.choose(engine.view(s, 'player')));
        s = r.errors.length > 0 ? engine.dispatch(s, { t: 'AdvancePhase' }).state : r.state;
        if (++n % 30 === 0) states.push(s);
      }
      states.push(s);
    }
    expect(states.length).toBeGreaterThanOrEqual(15);
    for (const s of states) expect(canonicalJson(s)).toBe(reference(s));
  });
});
