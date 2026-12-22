/** M11 slice 6a: the balance statistics and the stuck-metric check. */
import type { WorldState } from '@mandate/core';
import { buildWorld, loadContent } from '@mandate/testkit';
import { describe, expect, it } from 'vitest';
import { STUCK_CYCLES, StuckTracker, anomaliesOf, clampedMetrics } from '../src/anomaly';
import { checkSetupIds, makeEngine, runGame } from '../src/run';
import { verdictOf, wilson } from '../src/stats';

describe('wilson', () => {
  it('matches known 95% intervals', () => {
    const near = (k: number, n: number, lo: number, hi: number): void => {
      const [a, b] = wilson(k, n);
      expect(a).toBeCloseTo(lo, 4);
      expect(b).toBeCloseTo(hi, 4);
    };
    near(0, 400, 0, 0.0095);
    near(200, 400, 0.4512, 0.5488);
    near(400, 400, 0.9905, 1);
    near(0, 20, 0, 0.1611);
  });

  it('knows nothing from no runs', () => {
    expect(wilson(0, 0)).toEqual([0, 1]);
  });
});

describe('verdictOf', () => {
  const band = [0.3, 0.45] as const;
  it('separates outside from not yet known', () => {
    expect(verdictOf(160, 400, band)).toBe('in');
    expect(verdictOf(60, 400, band)).toBe('low');
    expect(verdictOf(300, 400, band)).toBe('high');
    // 50% of 40 runs is outside, but the interval (35 to 65%) still touches the band.
    expect(verdictOf(20, 40, band)).toBe('unsure');
    expect(verdictOf(200, 400, band)).toBe('high');
  });
  it('counts the edges as inside', () => {
    expect(verdictOf(30, 100, band)).toBe('in');
    expect(verdictOf(45, 100, band)).toBe('in');
  });
});

describe('the stuck-metric check', () => {
  const metrics = clampedMetrics(loadContent());
  const at = (approval: number): WorldState => {
    const s = structuredClone(buildWorld({ seed: 1 }).state);
    s.nation.society.approval = approval;
    return s;
  };
  const stuckAfter = (cycles: number): string[] => {
    const t = new StuckTracker(metrics);
    for (let i = 0; i < cycles; i++) t.observe(at(0));
    return t.stuck();
  };

  it('catches a metric past the limit, and not one exactly on it', () => {
    expect(stuckAfter(STUCK_CYCLES)).not.toContain('society.approval min');
    expect(stuckAfter(STUCK_CYCLES + 1)).toContain('society.approval min');
  });

  it('wants the cycles in a row', () => {
    const t = new StuckTracker(metrics);
    for (let i = 0; i < 8; i++) t.observe(at(0));
    t.observe(at(20));
    for (let i = 0; i < 8; i++) t.observe(at(0));
    expect(t.stuck()).not.toContain('society.approval min');
  });

  it('reads every metric as a number', () => {
    const s = buildWorld({ seed: 1 }).state;
    for (const m of metrics) expect(typeof m.read(s), m.id).toBe('number');
    expect(metrics.map((m) => m.id)).toContain('econ.debtToGdp');
  });

  it('needs more than 5% of runs, and carries the reason of an expected one', () => {
    const some = (n: number): string[][] =>
      Array.from({ length: 100 }, (_, i) => (i < n ? ['society.approval min'] : []));
    expect(anomaliesOf(some(5))).toEqual([]);
    expect(anomaliesOf(some(6))).toHaveLength(1);
    expect(anomaliesOf(some(6), { 'society.approval min': 'why' })[0]?.expected).toBe('why');
  });
});

describe('the run helpers', () => {
  it('refuse an unknown setup id with the valid ones', () => {
    const content = loadContent();
    expect(() => checkSetupIds(content, { nation: 'atlantis' })).toThrow(/valdoria/);
    expect(() => checkSetupIds(content, { pack: 'nope' })).toThrow(/fragile_republic/);
    expect(() => checkSetupIds(content, { constitution: 'nope' })).toThrow(/rhine_style/);
    expect(() => checkSetupIds(content, { nation: 'valdoria', pack: null })).not.toThrow();
  });

  it('call onCycle once per cycle played', () => {
    let n = 0;
    const engine = makeEngine({ validateEachDispatch: false, roundTripEachDispatch: false });
    const r = runGame(engine, {
      seed: 3,
      cycles: 4,
      bot: 'passive',
      validateEachDispatch: false,
      roundTripEachDispatch: false,
      onCycle: () => (n += 1),
    });
    expect(n).toBe(r.cycles.length);
    expect(n).toBe(4);
  });
});
