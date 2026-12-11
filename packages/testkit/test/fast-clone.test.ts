/**
 * fastClone (D-108) must behave exactly like the JSON round-trip it replaces in `dispatch`,
 * including the cleaning that round-trip does: release builds run without validation. Compared
 * strictly: Object.is on every leaf (so -0 and 0 differ), the same own keys in the same order.
 * `toEqual` and JSON-string equality would hide -0 and undefined.
 */
import { describe, expect, it } from 'vitest';
import { cloneJson, createEngine, fastClone, type WorldState } from '@mandate/core';
import { defaultSetup, loadContent, randomBot } from '../src';

/** Strict structural equality: Object.is on leaves, same own keys in the same order. */
function strictSame(a: unknown, b: unknown, path = '$'): string | null {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null)
    return Object.is(a, b) ? null : `${path}: ${String(a)} vs ${String(b)}`;
  if (Array.isArray(a) !== Array.isArray(b)) return `${path}: array vs object`;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return `${path}: prototype differs`;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.join('\u0000') !== kb.join('\u0000')) return `${path}: keys ${ka} vs ${kb}`;
  for (const k of ka) {
    const r = strictSame(
      (a as Record<string, unknown>)[k],
      (b as Record<string, unknown>)[k],
      `${path}.${k}`,
    );
    if (r) return r;
  }
  return null;
}

describe('fastClone', () => {
  const cases: [string, unknown][] = [
    ['-0 becomes 0', { a: -0, b: [-0, 1] }],
    ['NaN and Infinity become null', { a: NaN, b: Infinity, c: -Infinity, d: [NaN, Infinity] }],
    [
      'undefined keys are dropped; undefined in arrays becomes null',
      { a: undefined, b: [undefined, 2] },
    ],
    [
      'functions and symbols: dropped from objects, null in arrays',
      { f: () => 1, s: Symbol('x'), arr: [() => 1, Symbol('y')] },
    ],
    // eslint-disable-next-line no-sparse-arrays
    ['array holes become null', { a: [1, , 3] }],
    ['a __proto__ key stays an own property', JSON.parse('{"__proto__": {"x": 1}, "y": 2}')],
    ['key order is kept, integer-like keys first', { b: 1, 2: 'two', a: 3, 1: 'one' }],
    ['nested and empty containers', { a: { b: { c: [[], {}, [{ d: null }]] } }, e: '', f: false }],
    ['primitives', [0, 1.5, -2, 'x', true, null]],
  ];
  it.each(cases)('%s, exactly like the JSON round-trip', (_name, input) => {
    expect(strictSame(fastClone(input), cloneJson(input))).toBeNull();
  });

  it('copies: mutating the clone leaves the source alone', () => {
    const src = { a: { b: [1, { c: 2 }] } };
    const copy = fastClone(src);
    (copy.a.b[1] as { c: number }).c = 9;
    (copy.a.b as unknown[]).push(3);
    expect(src).toEqual({ a: { b: [1, { c: 2 }] } });
  });

  it('a top-level -0 and NaN follow JSON too', () => {
    expect(Object.is(fastClone(-0), 0)).toBe(true);
    expect(fastClone(NaN)).toBeNull();
  });
});

/** States sampled every 25 commands from a few long random-bot runs (40 cycles each). */
function longRunStates(): WorldState[] {
  const engine = createEngine(loadContent(), { validate: false });
  const out: WorldState[] = [];
  for (const seed of [3, 11, 29]) {
    let s = engine.init(defaultSetup(seed));
    const bot = randomBot(seed);
    const end = s.tick + 40;
    let n = 0;
    while (s.tick < end && s.phase !== 'GameOver' && n < 4000) {
      const r = engine.dispatch(s, bot.choose(engine.view(s, 'player')));
      s = r.errors.length > 0 ? engine.dispatch(s, { t: 'AdvancePhase' }).state : r.state;
      if (++n % 25 === 0) out.push(s);
    }
    out.push(s);
  }
  return out;
}

describe('fastClone on game states', () => {
  it('matches the JSON round-trip exactly on mid-game states from long runs', () => {
    const states = longRunStates();
    expect(states.length).toBeGreaterThanOrEqual(20);
    for (const s of states) expect(strictSame(fastClone(s), cloneJson(s))).toBeNull();
  });
});
