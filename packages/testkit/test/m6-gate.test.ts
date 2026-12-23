/**
 * M6 gate, section 15 test 1 (the golden chain): a scripted run cuts the fuel subsidy at
 * cycle 2 with approval below 45; over 200 seeds the charismatic outsider scenario
 * (`populist_outsider_rise`) starts in 25% to 60% of runs, and never before cycle 5.
 * Tests 2 to 4 live in scenarios.test.ts and postmortem.test.ts; the 2,000-run soak runs
 * through the CLI (docs/STATUS.md).
 */
import { describe, expect } from 'vitest';
import { draftFromClauses, enactLaw, type WorldState } from '@mandate/core';
import { defaultSetup, testEngine } from '../src';
import { gateIt } from './tier';

function goldenChain(seed: number): number | null {
  const engine = testEngine({ shocks: false, sandbox: true });
  let s: WorldState = engine.init(defaultSetup(seed));
  let started: number | null = null;
  const watch = (events: { kind: string; tick: number; data: unknown }[]): void => {
    for (const e of events)
      if (
        started === null &&
        e.kind === 'ScenarioStarted' &&
        (e.data as { def: string }).def === 'populist_outsider_rise'
      )
        started = e.tick;
  };
  for (let guard = 0; guard < 200 && s.tick <= 12 && started === null; guard++) {
    if (
      s.tick === 2 &&
      s.phase === 'Briefing' &&
      !s.laws.enacted.some((b) => b.clauses.some((c) => c.def === 'fuel_subsidy_cut'))
    ) {
      // The scripted cut: approval below 45, the subsidy cut enacted this cycle.
      s.nation.society.approval = 40;
      const b = draftFromClauses(s, engine.content, {
        clauses: [{ def: 'fuel_subsidy_cut', params: { cutPct: 40 } }],
      });
      if (typeof b === 'string') throw new Error(b);
      s.laws.pipeline = s.laws.pipeline.filter((x) => x.id !== b.id);
      b.status = 'Enacted';
      s.laws.enacted.push(b);
      enactLaw(s, engine.content, b);
    }
    const r = engine.dispatch(s, { t: 'AdvancePhase' });
    watch(r.events);
    s = r.state;
  }
  return started;
}

describe('M6 gate', () => {
  // A statistical band over 200 runs: gate tier only (D-108).
  gateIt(
    'golden chain: the fuel subsidy cut starts the outsider in 25% to 60% of 200 runs, never before cycle 5',
    () => {
      let starts = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const t = goldenChain(seed);
        if (t === null) continue;
        expect(t, `seed ${seed}`).toBeGreaterThanOrEqual(5);
        starts += 1;
      }
      const rate = starts / 200;
      expect(rate).toBeGreaterThanOrEqual(0.25);
      expect(rate).toBeLessThanOrEqual(0.6);
    },
    600_000,
  );
});
