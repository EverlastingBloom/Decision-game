/**
 * Economy v1 acceptance tests (section 11) plus statistics fog and the v1 -> v2 migration.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  cloneJson,
  createEngine,
  deserializeSave,
  economyCycle,
  economySubstep,
  foggedTelemetry,
  readMetric,
  STATE_VERSION,
  statisticsBias,
  validateState,
  type EconEvent,
  type EconPolicy,
  type WorldState,
} from '@mandate/core';
import { buildWorld, defaultSetup, loadContent } from '../src';

const content = loadContent();

function world(seed = 42): WorldState {
  return buildWorld({ seed }).state;
}

interface Snap {
  g: number;
  pi: number;
  u: number;
  def: number;
  d: number;
  y: number;
  i: number;
}

/** Run n cycles with shocks off; returns per-cycle snapshots of a few metrics. */
function runCycles(
  s: WorldState,
  n: number,
  shocks = false,
): { events: EconEvent[]; series: Snap[] } {
  const events: EconEvent[] = [];
  const series: Snap[] = [];
  for (let i = 0; i < n; i++) {
    s.tick += 1;
    events.push(...economyCycle(s, content, { shocks }));
    const e = s.nation.econ;
    series.push({
      g: e.gdpGrowth,
      pi: e.inflation,
      u: e.unemployment,
      def: e.deficit,
      d: e.debtToGdp,
      y: e.bondYield,
      i: e.centralBankRate,
    });
  }
  return { events, series };
}

function withPolicy(s: WorldState, p: Partial<EconPolicy>): WorldState {
  const c = cloneJson(s);
  Object.assign(c.nation.econ.policy, p);
  return c;
}

describe('economy v1 (section 11)', () => {
  it('neutral-policy steady state: 100 cycles keep every metric inside its documented range', () => {
    for (const template of content.nations) {
      for (const seed of [1, 2, 3, 42, 99]) {
        const engine = createEngine(content, { validate: false });
        const s = engine.init({ ...defaultSetup(seed), templateId: template.id });
        runCycles(s, 100);
        for (const [path, [lo, hi]] of Object.entries(content.economy.ranges)) {
          const v = readMetric(s, path);
          expect(v, `${template.id} seed ${seed} ${path}`).toBeGreaterThanOrEqual(lo);
          expect(v, `${template.id} seed ${seed} ${path}`).toBeLessThanOrEqual(hi);
        }
        // and stays plausibly calm without any player action
        const at = `${template.id} seed ${seed}`;
        expect(s.nation.econ.inflation, at).toBeGreaterThan(0);
        expect(s.nation.econ.inflation, at).toBeLessThan(6);
        expect(s.nation.econ.debtToGdp, at).toBeLessThan(110);
        expect(validateState(s)).toEqual([]);
      }
    }
  });

  it('keeps the debt identity after every sub-step', () => {
    const s = world(5);
    const events: EconEvent[] = [];
    for (let k = 0; k < 120; k++) {
      economySubstep(s, content, k % 3 === 2, events);
      expect(
        Math.abs(s.nation.econ.debtToGdp - (s.nation.econ.debt / s.nation.econ.gdp) * 100),
      ).toBeLessThan(1e-9);
    }
  });

  it('a surplus never takes debt below zero (D-131 regression: Sarvenia, seed 3)', () => {
    const s = world(5);
    s.nation.econ.debt = 0.5;
    s.nation.econ.debtToGdp = (0.5 / s.nation.econ.gdp) * 100;
    s.nation.econ.policy.taxAdjust += 15; // a large surplus
    const events: EconEvent[] = [];
    for (let k = 0; k < 12; k++) economySubstep(s, content, k % 3 === 2, events);
    expect(s.nation.econ.deficit).toBeLessThan(0);
    expect(s.nation.econ.debt).toBe(0);
    expect(s.nation.econ.debtToGdp).toBe(0);
  });

  it('sign test: raising the policy rate lowers inflation and growth, with a lag', () => {
    const base = world(11);
    base.institutions.centralBank.independence = 0; // the government's rate is the policy rate
    const hawk = withPolicy(base, { playerRate: base.nation.econ.policy.playerRate + 4 });
    const a = runCycles(cloneJson(base), 8).series;
    const b = runCycles(hawk, 8).series;
    expect(b[7]!.i).toBeGreaterThan(a[7]!.i + 2);
    // lag: barely any inflation effect after one cycle, a clear one after eight
    expect(Math.abs(b[0]!.pi - a[0]!.pi)).toBeLessThan(0.3);
    expect(b[7]!.pi).toBeLessThan(a[7]!.pi - 0.3);
    expect(b[7]!.g).toBeLessThan(a[7]!.g);
  });

  it('sign test: cutting taxes raises the deficit and growth', () => {
    const base = world(12);
    const a = runCycles(cloneJson(base), 4).series;
    const b = runCycles(withPolicy(base, { taxAdjust: -4 }), 4).series;
    expect(b[3]!.def).toBeGreaterThan(a[3]!.def + 1);
    expect(b[3]!.g).toBeGreaterThan(a[3]!.g);
  });

  it('sign test: devaluing raises inflation', () => {
    const base = world(13);
    const a = runCycles(cloneJson(base), 2).series;
    const b = runCycles(withPolicy(base, { devaluePending: 15 }), 2).series;
    expect(b[0]!.pi).toBeGreaterThan(a[0]!.pi + 0.5);
  });

  it('bond spiral: a profligate run with decaying CRED warns before any rollover failure', () => {
    let warned = 0;
    let failures = 0;
    for (const seed of [21, 22, 23, 24, 25]) {
      const s = withPolicy(world(seed), {
        spendingPct: world(seed).nation.econ.policy.spendingPct + 18,
        taxAdjust: -6,
      });
      s.derived.credInputs = { promiseKeeping: 5, statHonesty: 5 };
      const { events } = runCycles(s, 80);
      const firstWarning = events.findIndex((e) => e.kind === 'DebtSpiralWarning');
      const firstFailure = events.findIndex((e) => e.kind === 'RolloverShortfall');
      if (firstWarning >= 0) warned++;
      if (firstFailure >= 0) {
        failures++;
        expect(firstWarning).toBeGreaterThanOrEqual(0);
        expect(firstWarning).toBeLessThan(firstFailure);
      }
      expect(s.derived.cred).toBeLessThan(20);
    }
    expect(warned).toBe(5);
    expect(failures).toBeGreaterThan(0);
  });

  it('caps per-cycle moves unless a crisis shock is active', () => {
    const s = world(31);
    const before = s.nation.econ.inflation;
    s.nation.econ.policy.devaluePending = 50; // a huge one-off shock to prices
    runCycles(s, 1);
    expect(s.nation.econ.inflation - before).toBeLessThanOrEqual(
      content.economy.cycleCaps['econ.inflation']! + 1e-9,
    );
  });

  it('draws shocks deterministically and only when their preconditions hold', () => {
    const a = world(40);
    const b = world(40);
    const ea = runCycles(a, 60, true).events.filter((e) => e.kind === 'ShockStarted');
    const eb = runCycles(b, 60, true).events.filter((e) => e.kind === 'ShockStarted');
    expect(ea).toEqual(eb);
    expect(ea.length).toBeGreaterThan(0);
    expect(ea.some((e) => e.kind === 'ShockStarted' && e.data.shockId === 'banking_crisis')).toBe(
      false,
    ); // fragility stays low at neutral
    const c = world(41);
    c.nation.econ.bankFragility = 95;
    c.nation.econ.anchors.bankFragility0 = 95;
    const ec = runCycles(c, 40, true).events;
    expect(ec.some((e) => e.kind === 'ShockStarted' && e.data.shockId === 'banking_crisis')).toBe(
      true,
    );
  });
});

describe('official statistics fog (section 11)', () => {
  it('lags official statistics by the agency quality and leaves market prices current', () => {
    const s = world(50);
    s.institutions.bureaucracy.statsQuality = 10; // poor agency: 2 cycles of lag
    runCycles(s, 6);
    const t = foggedTelemetry(s, content);
    expect(t['econ.inflation']?.lag).toBe(2);
    expect(t['econ.bondYield']?.lag).toBe(0);
    expect(t['society.approval']?.lag).toBe(0);
    expect(t['econ.inflation']?.series.length).toBeGreaterThan(3);
    expect(t['econ.centralBankRate']?.shown).toBeCloseTo(s.nation.econ.centralBankRate, 1);
  });

  it('a dishonest finance minister flatters growth and hides unemployment; an honest one does not', () => {
    const s = world(51);
    const office =
      s.institutions.offices['office:minister_finance' as keyof typeof s.institutions.offices];
    const minister = office?.holder ? s.actors[office.holder] : undefined;
    expect(minister).toBeDefined();
    minister!.traits.honesty = 10;
    expect(statisticsBias(s, content, 'econ.gdpGrowth')).toBeGreaterThan(0);
    expect(statisticsBias(s, content, 'econ.unemployment')).toBeLessThan(0);
    minister!.traits.honesty = 90;
    expect(statisticsBias(s, content, 'econ.gdpGrowth')).toBe(0);
  });

  it('is deterministic: the same state shows the same numbers', () => {
    const s = world(52);
    runCycles(s, 3);
    expect(JSON.stringify(foggedTelemetry(s, content))).toBe(
      JSON.stringify(foggedTelemetry(s, content)),
    );
  });
});

describe('save migration v1 -> v2', () => {
  it('loads the stored v1 fixture through the migration chain and passes validateState', () => {
    const text = readFileSync(new URL('../fixtures/save-v1.json', import.meta.url), 'utf8');
    const { save } = deserializeSave(text, {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    expect(save.state.version).toBe(STATE_VERSION);
    expect(validateState(save.state)).toEqual([]);
    expect(save.state.nation.econ.anchors.spendingPct0).toBeGreaterThan(0);
    // and the migrated world keeps running
    const engine = createEngine(content);
    let st = save.state;
    for (let i = 0; i < 12; i++) st = engine.dispatch(st, { t: 'AdvancePhase' }).state;
    expect(st.tick).toBeGreaterThan(save.state.tick);
  });

  it('migrates a stored v2 fixture to v3: constitution, legislators, and politics appear', () => {
    const text = readFileSync(new URL('../fixtures/save-v2.json', import.meta.url), 'utf8');
    const { save } = deserializeSave(text, {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    const s = save.state;
    expect(validateState(s)).toEqual([]);
    expect(s.constitutionId).toBe('parliamentary_republic');
    expect(Object.keys(s.legislators)).toHaveLength(s.institutions.legislature.chambers[0]!.size);
    expect(s.politics.blocs.length).toBeGreaterThanOrEqual(12);
    const engine = createEngine(content);
    let st = s;
    for (let i = 0; i < 12; i++) st = engine.dispatch(st, { t: 'AdvancePhase' }).state;
    expect(st.tick).toBeGreaterThan(s.tick);
  });

  it('migrates a stored v3 fixture to v4: verbs, plans, actor system, secrets, and it keeps running', () => {
    const text = readFileSync(new URL('../fixtures/save-v3.json', import.meta.url), 'utf8');
    const { save } = deserializeSave(text, {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    const s = save.state;
    expect(validateState(s)).toEqual([]);
    expect(s.verbs.queue).toEqual([]);
    expect(s.plans.active).toEqual([]);
    expect(s.actorSys.plots).toEqual([]);
    for (const a of Object.values(s.actors)) {
      expect(a.mode).toEqual({ kind: 'normal' });
      for (const r of Object.values(a.relations)) expect(r.offsets).toBeDefined();
    }
    const engine = createEngine(content);
    let st = s;
    for (let i = 0; i < 12; i++) st = engine.dispatch(st, { t: 'AdvancePhase' }).state;
    expect(st.tick).toBeGreaterThan(s.tick);
  });

  it('migrates a stored v4 fixture to v5: salience, origin, ladder, coalition system', () => {
    const text = readFileSync(new URL('../fixtures/save-v4.json', import.meta.url), 'utf8');
    const { save } = deserializeSave(text, {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    const s = save.state;
    expect(validateState(s)).toEqual([]);
    for (const p of Object.values(s.parties)) {
      expect(p.origin.kind).toBe('founding');
      for (const w of Object.values(p.salience)) {
        expect(w).toBeGreaterThanOrEqual(content.coalition.salience.min);
        expect(w).toBeLessThanOrEqual(content.coalition.salience.max);
      }
    }
    expect(s.coalitionSys.sessions).toEqual([]);
    expect(Object.keys(s.coalitionSys.credibility).sort()).toEqual(Object.keys(s.parties).sort());
    if (s.coalition) {
      expect(s.coalition.members).toContain(s.coalition.formateur);
      expect(Object.keys(s.coalition.ladder).sort()).toEqual(Object.keys(s.coalition.trust).sort());
    }
    const engine = createEngine(content);
    let st = s;
    for (let i = 0; i < 12; i++) st = engine.dispatch(st, { t: 'AdvancePhase' }).state;
    expect(st.tick).toBeGreaterThan(s.tick);
    expect(validateState(st)).toEqual([]);
  });

  it('a v3 fixture migrates through v4 into v5 and gains red lines', () => {
    const text = readFileSync(new URL('../fixtures/save-v3.json', import.meta.url), 'utf8');
    const { save } = deserializeSave(text, {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(validateState(save.state)).toEqual([]);
    const lines = Object.values(save.state.parties).flatMap((p) => p.redLines);
    expect(lines.length).toBeGreaterThan(0);
  });

  it('refuses to migrate without the content bundle', () => {
    const text = readFileSync(new URL('../fixtures/save-v1.json', import.meta.url), 'utf8');
    expect(() => deserializeSave(text)).toThrow(/content bundle/);
  });
});
