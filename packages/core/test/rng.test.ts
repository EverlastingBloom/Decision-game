import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createRngState, detachedStream, rngStream, sequenceSample } from '../src/rng';

describe('rng (sfc32, named streams, forks)', () => {
  it('produces the same sequence for the same seed and stream', () => {
    expect(sequenceSample(42, 'checks', 32)).toEqual(sequenceSample(42, 'checks', 32));
  });

  it('produces different sequences for different seeds or stream names', () => {
    expect(sequenceSample(42, 'checks', 8)).not.toEqual(sequenceSample(43, 'checks', 8));
    expect(sequenceSample(42, 'checks', 8)).not.toEqual(sequenceSample(42, 'economy', 8));
  });

  it('keeps streams independent: drawing from one never shifts another', () => {
    const a = createRngState(7);
    const b = createRngState(7);
    const econA = rngStream(a, 'economy');
    for (let i = 0; i < 100; i++) econA.next(); // extra draws only in state a
    const checksA = [rngStream(a, 'checks').next(), rngStream(a, 'checks').next()];
    const checksB = [rngStream(b, 'checks').next(), rngStream(b, 'checks').next()];
    expect(checksA).toEqual(checksB);
  });

  it('persists stream state in plain JSON and resumes exactly after a round trip', () => {
    const s = createRngState(99);
    const st = rngStream(s, 'events');
    st.next();
    st.next();
    const restored = JSON.parse(JSON.stringify(s)) as typeof s;
    expect(rngStream(restored, 'events').next()).toBe(rngStream(s, 'events').next());
    expect(s.draws['events']).toBe(3);
  });

  it('derives forks from stable inputs without advancing the parent (anti-save-scum)', () => {
    const s1 = createRngState(5);
    const s2 = createRngState(5);
    const p1 = rngStream(s1, 'checks');
    p1.next(); // parent position differs between the two states
    const p2 = rngStream(s2, 'checks');
    const key = 'tick:3|actor:a|verb:pressure|target:b|seq:7';
    expect(p1.fork(key).next()).toBe(p2.fork(key).next());
    expect(p1.fork(key).next()).not.toBe(p1.fork('different').next());
    const before = s2.draws['checks'] ?? 0;
    p2.fork(key).next();
    expect(s2.draws['checks'] ?? 0).toBe(before);
  });

  it('consumes test-forced values first (forceRoll hook)', () => {
    const s = createRngState(1);
    s.forced['checks'] = [0.5, 0.01];
    const st = rngStream(s, 'checks');
    expect(st.next()).toBe(0.5);
    expect(st.next()).toBe(0.01);
    expect(s.forced['checks']).toEqual([]);
  });

  it('keeps next() in [0, 1) and int() in range (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffffffff }),
        fc.integer({ min: 1, max: 1000 }),
        (seed, n) => {
          const st = detachedStream(seed, 'prop');
          for (let i = 0; i < 20; i++) {
            const x = st.next();
            if (!(x >= 0 && x < 1)) return false;
            const k = st.int(n);
            if (!(Number.isInteger(k) && k >= 0 && k < n)) return false;
          }
          return true;
        },
      ),
      { numRuns: 300 },
    );
  });

  it('has a roughly uniform distribution', () => {
    const st = detachedStream(2024, 'uniform');
    const buckets = new Array<number>(10).fill(0);
    const n = 100000;
    for (let i = 0; i < n; i++) buckets[Math.floor(st.next() * 10)]! += 1;
    for (const b of buckets) expect(Math.abs(b - n / 10)).toBeLessThan(n / 100);
  });

  it('shuffle returns a permutation and pick throws on empty input', () => {
    const st = detachedStream(3, 'shuffle');
    const arr = [1, 2, 3, 4, 5, 6, 7];
    expect([...st.shuffle(arr)].sort()).toEqual(arr);
    expect(() => st.pick([])).toThrow();
  });
});
