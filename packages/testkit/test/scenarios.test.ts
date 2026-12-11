/**
 * Section 15 scenarios (M6 slice 2): starting, requests, player outs, endings, the telegraph
 * rule over 1,000 runs (test 3), and the general's warning counterfactual (test 2).
 */
import { describe, expect, it } from 'vitest';
import {
  Emitter,
  evaluate,
  parseCondition,
  plantFlag,
  scenarioUpkeep,
  sproutUpkeep,
  startScenario,
  validateState,
  coupRecord,
  type ActorId,
  type BranchId,
  type GameEvent,
  type ScenarioInstance,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent } from '../src';
import { gateIt } from './tier';

const content = loadContent();
const IRREVERSIBLE: Record<string, string> = { military_coup: 'Execution', bank_run: 'Panic' };

function cycle(s: WorldState, sprouts = false): GameEvent[] {
  const em = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
  if (sprouts) sproutUpkeep(s, content, em, null);
  scenarioUpkeep(s, content, em, null);
  s.tick += 1;
  return em.all();
}

function inst(s: WorldState, def: string): ScenarioInstance | undefined {
  return s.butterfly.scenarios.find((x) => x.def === def);
}

describe('starting scenarios', () => {
  it('a coup casts its plotter and recruit from the commanders and starts in Grievance', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const sc = startScenario(s, content, null, null, 'military_coup');
    expect(sc).not.toBeNull();
    expect(s.nation.military.commanders).toContain(sc!.roles['plotter']);
    expect(sc!.roles['recruit']).not.toBe(sc!.roles['plotter']);
    expect(sc!.state).toBe('Grievance');
    expect(startScenario(s, content, null, null, 'military_coup')).toBeNull(); // one at a time
    expect(validateState(s)).toEqual([]);
  });

  it('a request flag (from a law or a sprout) starts its scenario and is consumed', () => {
    const { state: s } = buildWorld({ seed: 2 });
    plantFlag(
      s.flags,
      {
        key: 'scenario_request:populist_outsider_rise',
        subjects: [],
        strength: 1,
        visible: false,
        ttl: null,
        halfLife: null,
        source: null,
      },
      s.tick,
      0.5,
    );
    const events = cycle(s);
    expect(inst(s, 'populist_outsider_rise')).toBeDefined();
    expect(s.flags.byKey['scenario_request:populist_outsider_rise']).toBeUndefined();
    expect(events.some((e) => e.kind === 'ScenarioStarted')).toBe(true);
    expect(
      evaluate(parseCondition('scenario.populist_outsider_rise.active'), {
        state: s,
        events: [],
        plan: null,
      }),
    ).toBe(true);
  });
});

describe('outs and endings', () => {
  it('arresting the plotter during the plot suppresses it', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const sc = startScenario(s, content, null, null, 'military_coup')!;
    sc.state = 'PlotForming';
    s.verbs.history.push({
      seq: 9999,
      tick: s.tick,
      verb: 'arrest',
      actor: s.player.actorId,
      side: 'player',
      targetKey: `actor:${sc.roles['plotter']}`,
      tags: ['arrest'],
      tier: 'success',
      fallback: false,
      event: 'ev:0' as never,
    });
    cycle(s);
    expect(sc.outcome).toBe('suppressed');
  });

  it('a coup that seizes power ends the run; one that fails does not', () => {
    let seized = 0;
    let suppressed = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { state: s } = buildWorld({ seed });
      const sc = startScenario(s, content, null, null, 'military_coup')!;
      sc.state = 'Execution';
      sc.stateSince = s.tick - 1;
      sc.warnings = 1;
      sc.lastWarningTick = s.tick - 1;
      // M10: the execution is fought by the units the plotter turned (here: the army and one
      // more branch by seed), against the rest.
      const rec = coupRecord(s, sc);
      const ids = (Object.keys(s.nation.military.branches) as BranchId[]).sort();
      rec.recruited = [ids[0]!, ids[1 + (seed % (ids.length - 1))]!];
      const r = scenarioUpkeep(s, content, null, null);
      expect(validateState(s)).toEqual([]);
      if (sc.outcome === 'seized_power') {
        seized += 1;
        expect(r.removed).toBe('coup');
      } else {
        suppressed += 1;
        expect(r.removed).toBeNull();
      }
    }
    expect(seized).toBeGreaterThan(0);
    expect(suppressed).toBeGreaterThan(0);
  });

  it('a defecting partner leaves the government', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { state: s } = buildWorld({ seed });
      if (!s.coalition) continue;
      const sc = startScenario(s, content, null, null, 'coalition_betrayal');
      if (!sc) continue;
      const partner = sc.roles['partner'] as never;
      s.coalition.trust[partner] = 10;
      sc.state = 'Courted';
      sc.stateSince = s.tick - 2;
      for (let i = 0; i < 20 && sc.outcome === null; i++) cycle(s);
      if (sc.outcome !== 'defects') continue;
      expect(s.coalition?.members ?? []).not.toContain(partner);
      expect(validateState(s)).toEqual([]);
      return;
    }
    throw new Error('no seed produced a defection');
  });
});

describe('telegraph rule (section 15, test 3)', () => {
  it('over 1,000 seeded runs, no coup or bank run turns irreversible without an earlier warning', () => {
    let reached = 0;
    const { state: base } = buildWorld({ seed: 1 });
    const snapshot = JSON.stringify(base);
    for (let run = 0; run < 1000; run++) {
      const s = JSON.parse(snapshot) as WorldState;
      s.seed = run + 1;
      s.rng = { ...s.rng, master: (run * 2654435761) >>> 0 } as WorldState['rng'];
      const def = run % 2 === 0 ? 'military_coup' : 'bank_run';
      s.derived.cri = 75;
      s.nation.econ.bankFragility = 80;
      const sc = startScenario(s, content, null, null, def)!;
      const warnings: number[] = [];
      let enteredAt: number | null = null;
      for (let i = 0; i < 30 && sc.outcome === null && enteredAt === null; i++) {
        for (const e of cycle(s)) {
          if (e.kind === 'SystemicEvent' && e.data.warning) warnings.push(e.tick);
          if (e.kind === 'ScenarioAdvanced' && e.data.to === IRREVERSIBLE[def]) enteredAt = e.tick;
        }
      }
      if (enteredAt === null) continue;
      reached += 1;
      expect(
        warnings.some((t) => t < enteredAt!),
        `${def} run ${run}`,
      ).toBe(true);
    }
    expect(reached).toBeGreaterThan(100);
  });
});

describe('the general warns (section 15, test 2)', () => {
  function coupRuns(pardoned: boolean): { runs: number; warnedFirst: number } {
    let runs = 0;
    let warnedFirst = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const { state: s } = buildWorld({ seed });
      s.derived.cri = 75;
      const sc = startScenario(s, content, null, null, 'military_coup');
      if (!sc) continue;
      const general = sc.roles['recruit'] as ActorId;
      s.actors[general]!.traits.loyalty = 60;
      if (pardoned)
        plantFlag(
          s.flags,
          {
            key: `pardoned:aide:${general}`,
            subjects: [general],
            strength: 1,
            visible: true,
            ttl: null,
            halfLife: null,
            source: null,
          },
          s.tick,
          0.5,
        );
      let warnedAt: number | null = null;
      let executionAt: number | null = null;
      for (let i = 0; i < 40 && sc.outcome === null && executionAt === null; i++) {
        for (const e of cycle(s, true)) {
          if (
            e.kind === 'SproutFired' &&
            e.data.sprout === 'general_warns_of_coup' &&
            warnedAt === null
          )
            warnedAt = e.tick;
          if (e.kind === 'ScenarioAdvanced' && e.data.to === 'Execution') executionAt = e.tick;
        }
      }
      if (executionAt === null) continue;
      runs += 1;
      if (warnedAt !== null && warnedAt < executionAt) warnedFirst += 1;
    }
    return { runs, warnedFirst };
  }

  gateIt(
    'with the aide pardoned, the warning comes first in at least 90% of coups; without, under 10%',
    () => {
      const withFlag = coupRuns(true);
      const without = coupRuns(false);
      expect(withFlag.runs).toBeGreaterThan(20);
      expect(without.runs).toBeGreaterThan(20);
      expect(withFlag.warnedFirst / withFlag.runs).toBeGreaterThanOrEqual(0.9);
      expect(without.warnedFirst / without.runs).toBeLessThan(0.1);
    },
  );
});
