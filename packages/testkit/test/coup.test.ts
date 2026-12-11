/**
 * M10 slice 3a: the full coup state machine (section 12). Latent to Grievance on CRI and an
 * ambitious commander (acceptance test 1), detection against counterintelligence in Recruiting
 * (test 1), recruitment, the execution over three sub-rounds at the key sites, the outcomes,
 * heralds on every step, and the orders-refused check (test 4, a property test).
 */
import { describe, expect, it } from 'vitest';
import {
  brand,
  cloneJson,
  computeDerived,
  coupRecord,
  deserializeSave,
  Emitter,
  GUARD_BRANCH,
  missionRefusal,
  recruitChance,
  refusalChance,
  scenarioUpkeep,
  serializeSave,
  startScenario,
  STATE_VERSION,
  validateState,
  type ActorId,
  type BranchId,
  type GameEvent,
  type RegionId,
  type ScenarioInstance,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';

const content = loadContent();

function world(seed: number): WorldState {
  return cloneJson(buildWorld({ seed }).state);
}

/** One Aftermath's worth of scenario work (derived first, as the Briefing does). */
function cycle(s: WorldState): GameEvent[] {
  const em = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
  const root = em.emit('PhaseAdvanced', { from: 'Resolution', to: 'Aftermath' });
  computeDerived(s, content, false);
  scenarioUpkeep(s, content, em, root);
  s.tick += 1;
  return em.all();
}

function coupOf(s: WorldState): ScenarioInstance | undefined {
  return s.butterfly.scenarios.find((x) => x.def === 'military_coup' && x.outcome === null);
}

/** Start a coup and put it straight into a state (as if it had got there). */
function coupIn(s: WorldState, state: string): ScenarioInstance {
  const sc = startScenario(s, content, null, null, 'military_coup');
  if (!sc) throw new Error('no coup');
  sc.state = state;
  sc.stateSince = s.tick - 1;
  sc.warnings = 1;
  sc.lastWarningTick = s.tick - 1;
  return sc;
}

const branches = (s: WorldState): BranchId[] =>
  (Object.keys(s.nation.military.branches) as BranchId[]).sort();

describe('section 12 acceptance test 1', () => {
  it('with discontent at 80 and no coup-proofing, CRI exceeds 60 and Grievance starts within 4 cycles (100 runs)', () => {
    let started = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const s = world(seed);
      const mil = s.nation.military;
      mil.officerCorps.discontent = 80;
      mil.institution.restingDiscontent = 80;
      // An ambitious commander (the spec's precondition).
      const top = [...mil.commanders].sort()[0] as ActorId;
      s.actors[top]!.traits.ambition = Math.max(s.actors[top]!.traits.ambition, 70);
      computeDerived(s, content, false);
      expect(s.derived.cri, `seed ${seed}`).toBeGreaterThan(60);
      for (let i = 0; i < 4 && !coupOf(s); i++) cycle(s);
      if (coupOf(s)) started += 1;
    }
    expect(started).toBe(100);
  });

  it('with a counterintelligence investment, at least half of the plots are found in Recruiting', () => {
    const rate = (ci: number): number => {
      let runs = 0;
      let found = 0;
      for (let seed = 1; seed <= 120; seed++) {
        const s = world(seed);
        s.nation.military.coupProofing.counterintel = ci;
        const sc = coupIn(s, 'Recruiting');
        runs += 1;
        let hit = false;
        for (let i = 0; i < 12 && sc.outcome === null && sc.state === 'Recruiting'; i++)
          for (const e of cycle(s))
            if (e.kind === 'CoupPlotDetected' && e.data.state === 'Recruiting') hit = true;
        if (hit) found += 1;
      }
      return found / runs;
    };
    const none = rate(0);
    const invested = rate(60);
    expect(invested).toBeGreaterThanOrEqual(0.5);
    expect(invested).toBeGreaterThan(none + 0.2);
  });
});

describe('the plot', () => {
  it('every step toward the coup sends its herald, and Execution comes only after a warning', () => {
    const s = world(3);
    const sc = startScenario(s, content, null, null, 'military_coup')!;
    expect(sc.warnings).toBe(1); // Grievance's herald
    // Put it in Recruiting with every unit turned, and let it run.
    sc.state = 'Recruiting';
    const rec = coupRecord(s, sc);
    rec.recruited = branches(s);
    rec.rebelShare = 1;
    sc.stateSince = s.tick - 3;
    let entered: string[] = [];
    for (let i = 0; i < 30 && sc.outcome === null; i++) {
      const evs = cycle(s);
      entered = entered.concat(
        evs.filter((e) => e.kind === 'ScenarioAdvanced').map((e) => String(e.data.to)),
      );
      // A herald goes out on the tick of every entry into a plot state.
      for (const e of evs.filter((x) => x.kind === 'ScenarioAdvanced')) {
        const to = String(e.data.to);
        const herald = content.scenarios.find((d) => d.id === 'military_coup')!.states[to]?.herald;
        if (herald)
          expect(
            evs.some((x) => x.kind === 'SystemicEvent' && x.data.template === herald),
            to,
          ).toBe(true);
      }
    }
    expect(entered).toContain('DecisionPoint');
  });

  it('recruitment follows discontent, loyalty, and commissars; the guard is hard to turn', () => {
    const s = world(4);
    const plotter = [...s.nation.military.commanders].sort()[0] as ActorId;
    const army = s.nation.military.branches[brand<BranchId>('branch:army')]!;
    const base = recruitChance(s, content, plotter, army);
    s.nation.military.officerCorps.discontent = 90;
    expect(recruitChance(s, content, plotter, army)).toBeGreaterThan(base);
    army.loyalty['player'] = 60;
    const loyal = recruitChance(s, content, plotter, army);
    s.nation.military.coupProofing.politicalCommissars = 20;
    expect(recruitChance(s, content, plotter, army)).toBeLessThan(loyal);
    s.nation.military.coupProofing.politicalCommissars = 0;
    const guard = { ...army, id: GUARD_BRANCH };
    expect(recruitChance(s, content, plotter, guard)).toBeLessThan(
      recruitChance(s, content, plotter, army),
    );
  });

  it('a found plot makes an arrest lawful, and the arrest suppresses it', () => {
    const engine = testEngine({ shocks: false, sandbox: true });
    for (let seed = 5; seed <= 30; seed++) {
      let s = world(seed);
      s.nation.military.coupProofing.counterintel = 100;
      const sc = coupIn(s, 'PlotForming');
      const plotter = sc.roles['plotter'] as ActorId;
      cycle(s);
      if (coupRecord(s, sc).detectedTick === null) continue;
      expect(s.flags.byKey[`coup_evidence:${plotter}`]).toBeDefined();
      expect(
        s.info.reports.some((r) => r.claim.topic === 'plot' && r.claim.subject === plotter),
      ).toBe(true);
      // Through the engine: arrest the plotter, then the Aftermath moves the scenario.
      for (let i = 0; i < 12 && s.phase !== 'Agenda'; i++)
        s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
      if (!coupOf(s)) continue;
      s = cloneJson(s);
      s.player.capital = s.player.capitalCap;
      const r = engine.dispatch(s, {
        t: 'ApplyVerb',
        verb: brand<VerbId>('arrest'),
        actor: { kind: 'player' },
        target: { kind: 'actor', id: plotter },
        params: {},
      });
      expect(r.errors).toEqual([]);
      let st = r.state;
      const events: GameEvent[] = [];
      for (let i = 0; i < 12 && st.phase !== 'Briefing'; i++) {
        const d = engine.dispatch(st, { t: 'AdvancePhase' });
        events.push(...d.events);
        st = d.state;
      }
      // Arrested lawfully: no "outside your powers" term on the check.
      const check = events.find(
        (e) => e.kind === 'CheckResolved' && String(e.data.kind) === 'arrest',
      );
      if (!check) continue;
      const tier = (check.data as { tier: string }).tier;
      if (tier !== 'success' && tier !== 'critical_success') continue;
      const ended = st.butterfly.scenarios.find((x) => x.id === sc.id);
      expect(ended?.outcome).toBe('suppressed');
      expect(validateState(st)).toEqual([]);
      return;
    }
    throw new Error('no seed found the plot and arrested the plotter');
  });

  it('a purged plotter ends the plot', () => {
    const s = world(6);
    const sc = coupIn(s, 'Recruiting');
    const plotter = sc.roles['plotter'] as ActorId;
    s.nation.military.commanders = s.nation.military.commanders.filter((c) => c !== plotter);
    cycle(s);
    expect(sc.outcome).toBe('suppressed');
  });
});

describe('the execution', () => {
  function execute(seed: number, prep: (s: WorldState, sc: ScenarioInstance) => void): string {
    const s = world(seed);
    const sc = coupIn(s, 'Execution');
    prep(s, sc);
    computeDerived(s, content, false);
    scenarioUpkeep(s, content, null, null);
    expect(validateState(s)).toEqual([]);
    const rec = coupRecord(s, sc);
    expect(rec.rounds).toHaveLength(content.military.coup.execution.rounds * 4);
    return sc.outcome ?? 'running';
  }

  it('turned units decide it: none turned fails, nearly all turned succeeds', () => {
    let failed = 0;
    let seized = 0;
    for (let seed = 1; seed <= 30; seed++) {
      if (execute(seed, (s, sc) => (coupRecord(s, sc).recruited = [])) === 'suppressed')
        failed += 1;
      if (execute(seed, (s, sc) => (coupRecord(s, sc).recruited = branches(s))) === 'seized_power')
        seized += 1;
    }
    expect(failed).toBe(30);
    expect(seized).toBeGreaterThanOrEqual(25);
  });

  it('a split army ends in every outcome across seeds; legitimacy and a strong guard favour you', () => {
    const outcomes = new Map<string, number>();
    let seizedLow = 0;
    let seizedHigh = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const split = (s: WorldState, sc: ScenarioInstance): void => {
        const ids = branches(s);
        coupRecord(s, sc).recruited = [ids[seed % ids.length]!, ids[(seed + 1) % ids.length]!];
      };
      const o = execute(seed, split);
      outcomes.set(o, (outcomes.get(o) ?? 0) + 1);
      // Legitimacy: the crowd backs whoever it favours.
      const low = execute(seed, (s, sc) => {
        split(s, sc);
        s.nation.society.institutionalTrust = 5;
        s.nation.society.approval = 5;
        s.nation.society.corruption = 95;
      });
      const high = execute(seed, (s, sc) => {
        split(s, sc);
        s.nation.society.institutionalTrust = 95;
        s.nation.society.approval = 95;
        s.nation.society.corruption = 5;
      });
      if (low === 'seized_power') seizedLow += 1;
      if (high === 'seized_power') seizedHigh += 1;
    }
    for (const o of ['suppressed', 'seized_power', 'civil_war', 'negotiated'])
      expect(outcomes.get(o) ?? 0, o).toBeGreaterThan(0);
    expect(seizedLow).toBeGreaterThan(seizedHigh);
  });

  it('a failed coup jails the plotter; a civil war exiles them and splits the units', () => {
    let jailed = false;
    let exiled = false;
    for (let seed = 1; seed <= 80 && !(jailed && exiled); seed++) {
      const s = world(seed);
      const sc = coupIn(s, 'Execution');
      const ids = branches(s);
      coupRecord(s, sc).recruited = [ids[seed % ids.length]!, ids[(seed + 1) % ids.length]!];
      const plotter = sc.roles['plotter'] as ActorId;
      computeDerived(s, content, false);
      scenarioUpkeep(s, content, null, null);
      if (sc.outcome === 'suppressed') {
        expect(s.actors[plotter]?.status).toBe('jailed');
        expect(s.nation.military.commanders).not.toContain(plotter);
        jailed = true;
      }
      if (sc.outcome === 'civil_war') {
        expect(s.actors[plotter]?.status).toBe('exiled');
        expect(s.flags.byKey['civil_war']).toBeDefined();
        exiled = true;
      }
    }
    expect(jailed && exiled).toBe(true);
  });
});

describe('section 12 acceptance test 4: the orders-refused check (property)', () => {
  it('refuses more often when legitimacy is low and when morale is low', () => {
    let state = 12345;
    const next = (): number => {
      state = (state * 1103515245 + 12345) >>> 0;
      return (state % 10000) / 100;
    };
    for (let i = 0; i < 2000; i++) {
      const x = { loyalty: next(), morale: next(), legitimacy: next(), repression: next() / 100 };
      const p = refusalChance(content, x);
      expect(p).toBeGreaterThan(0);
      expect(p).toBeLessThan(1);
      const lowerLegit = { ...x, legitimacy: Math.max(0, x.legitimacy - 1 - next() / 4) };
      const lowerMorale = { ...x, morale: Math.max(0, x.morale - 1 - next() / 4) };
      if (lowerLegit.legitimacy < x.legitimacy)
        expect(refusalChance(content, lowerLegit)).toBeGreaterThan(p);
      if (lowerMorale.morale < x.morale)
        expect(refusalChance(content, lowerMorale)).toBeGreaterThan(p);
      const both = { ...x, legitimacy: 0, morale: 0 };
      expect(refusalChance(content, both)).toBeGreaterThanOrEqual(p);
    }
  });

  it('a repression mission into a restless region is refused more under low legitimacy and morale', () => {
    const count = (bad: boolean): number => {
      let refused = 0;
      for (let seq = 1; seq <= 400; seq++) {
        const s = world(1 + (seq % 5));
        const g = brand<BranchId>('branch:gendarmerie');
        if (bad) {
          s.derived.legitimacy = 15;
          s.nation.military.branches[g]!.morale = 20;
        } else {
          s.derived.legitimacy = 85;
          s.nation.military.branches[g]!.morale = 85;
        }
        const r = missionRefusal(s, content, g, true, 80, seq);
        if (r?.refused) refused += 1;
      }
      return refused;
    };
    expect(count(true)).toBeGreaterThan(count(false) * 3);
    // Not a civilian crowd, or not a political mission: no check.
    const s = world(2);
    expect(missionRefusal(s, content, brand<BranchId>('branch:army'), true, 10, 1)).toBeNull();
    expect(missionRefusal(s, content, brand<BranchId>('branch:army'), false, 90, 1)).toBeNull();
  });

  it('through the engine, a refusal fails the mission and humiliates the army', () => {
    const engine = testEngine({ shocks: false, sandbox: true });
    for (let seed = 1; seed <= 40; seed++) {
      let s = world(seed);
      for (let i = 0; i < 12 && s.phase !== 'Agenda'; i++)
        s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
      s = cloneJson(s);
      const region = (Object.keys(s.nation.society.regions) as RegionId[]).sort()[0]!;
      s.nation.society.regions[region]!.unrest = 95;
      s.derived.legitimacy = 5;
      for (const b of Object.values(s.nation.military.branches)) {
        b.morale = 5;
        b.loyalty['player'] = 5;
      }
      s.player.capitals.military = s.player.capitalCaps.military;
      s.player.capital = s.player.capitalCap;
      const r = engine.dispatch(s, {
        t: 'ApplyVerb',
        verb: brand<VerbId>('mission'),
        actor: { kind: 'player' },
        target: { kind: 'region', id: region },
        params: { mission: 'internal_security' },
      });
      expect(r.errors).toEqual([]);
      let st = r.state;
      const events: GameEvent[] = [];
      for (let i = 0; i < 12 && st.phase !== 'Aftermath'; i++) {
        const d = engine.dispatch(st, { t: 'AdvancePhase' });
        events.push(...d.events);
        st = d.state;
      }
      if (!events.some((e) => e.kind === 'OrdersRefused')) continue;
      const done = events.find((e) => e.kind === 'MissionResolved');
      expect(['failure', 'critical_failure']).toContain(String(done?.data.tier));
      expect(st.flags.byKey['military_humiliation']).toBeDefined();
      expect(validateState(st)).toEqual([]);
      return;
    }
    throw new Error('no seed refused');
  });
});

describe('saves', () => {
  it('migrates a v11 save to v12', () => {
    const s = world(9);
    const mil = s.nation.military as unknown as Record<string, unknown>;
    delete mil['coup'];
    s.version = 11;
    const { save } = deserializeSave(serializeSave(s, content.contentHash), {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    expect(save.state.nation.military.coup).toBeNull();
    expect(validateState(save.state)).toEqual([]);
  });
});
