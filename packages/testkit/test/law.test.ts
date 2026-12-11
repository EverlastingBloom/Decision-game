/**
 * Section 10 acceptance (M5 slice 7a): killed bills, the fuel subsidy cut's documented effects,
 * judicial review odds, implementation fidelity and the minister's report, plus drafting and a
 * full draft-to-law run through the engine.
 */
import { describe, expect, it } from 'vitest';
import {
  applyDueEffects,
  clauseFidelity,
  cloneJson,
  draftFromClauses,
  enactLaw,
  evalExpr,
  lawUpkeep,
  parseExpr,
  plantFlag,
  processResolution,
  proposeBill,
  reviewBill,
  strikeProbability,
  validateState,
  deserializeSave,
  serializeSave,
  STATE_VERSION,
  type Bill,
  type OfficeId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, defaultSetup, loadContent, testEngine } from '../src';

const content = loadContent();

function draft(s: WorldState, def: string, params: Record<string, number> = {}): Bill {
  const b = draftFromClauses(s, content, { clauses: [{ def, params }] });
  if (typeof b === 'string') throw new Error(b);
  return b;
}

/** Move a drafted bill straight onto the statute book (as the procedure does at enactment). */
function enactNow(s: WorldState, b: Bill): void {
  s.laws.pipeline = s.laws.pipeline.filter((x) => x.id !== b.id);
  b.status = 'Enacted';
  s.laws.enacted.push(b);
  enactLaw(s, content, b);
}

describe('expressions', () => {
  it('evaluates clause deltas', () => {
    expect(evalExpr(parseExpr('-0.04 * cutPct'), { cutPct: 40 })).toBeCloseTo(-1.6, 12);
    expect(evalExpr(parseExpr('2 * (a + 3) / 4 - -1'), { a: 1 })).toBe(3);
    expect(() => parseExpr('2 ** 3')).toThrow();
  });
});

describe('killed bills (section 10, test 1)', () => {
  it('a killed bill stays killed this cycle and can be re-introduced in a later one', () => {
    const { state: s } = buildWorld({ seed: 3 });
    const b = draft(s, 'minimum_wage');
    b.status = 'Killed';
    b.stageEnteredTick = s.tick;
    processResolution(s, content);
    expect(s.laws.pipeline.find((x) => x.id === b.id)?.status).toBe('Killed');
    expect(proposeBill(s, b.id, 'introduce')).toMatch(/same cycle/);
    s.tick += 1;
    expect(proposeBill(s, b.id, 'introduce')).toBeNull();
    expect(b.status).toBe('Introduced');
  });

  it('killed bills fall off the books after the retention window', () => {
    const { state: s } = buildWorld({ seed: 3 });
    const b = draft(s, 'minimum_wage');
    // A flag that names the bill must not dangle once the bill is gone (M1 gate seed 408).
    plantFlag(
      s.flags,
      {
        key: 'test:about_bill',
        subjects: [b.id],
        strength: 0.5,
        visible: false,
        ttl: null,
        halfLife: null,
        source: null,
      },
      s.tick,
      0.5,
    );
    b.status = 'Killed';
    b.stageEnteredTick = s.tick;
    s.tick += content.law.killedRetention;
    lawUpkeep(s, content);
    expect(s.laws.pipeline.some((x) => x.id === b.id)).toBe(false);
    expect(validateState(s)).toEqual([]);
  });
});

describe('fuel_subsidy_cut (section 10, test 2)', () => {
  it('cutPct 40: the deficit moves at +0, hidden rural unrest at +1, a hidden flag is planted', () => {
    let checked = 0;
    for (let seed = 1; seed <= 10 && checked < 3; seed++) {
      const { state: s } = buildWorld({ seed });
      const rural = Object.values(s.nation.society.regions).filter((r) => r.rural);
      if (rural.length === 0) continue;
      for (const r of rural) r.unrest = 30;
      s.nation.econ.deficit = 5;
      const b = draft(s, 'fuel_subsidy_cut', { cutPct: 40 });
      enactNow(s, b);
      const f = b.fidelity[0]!;
      expect(f).toBeGreaterThan(0);
      expect(s.nation.econ.deficit).toBeCloseTo(5 - 0.04 * 40 * f, 9);
      expect(s.flags.byKey['subsidy_cut:rural_anger']).toBeUndefined();
      s.tick += 1;
      const events = lawUpkeep(s, content);
      const f1 = b.fidelity[0]!;
      for (const r of rural) expect(r.unrest).toBeCloseTo(30 + 0.1 * 40 * f1, 9);
      const unrest = events.find(
        (e) => e.kind === 'LawEffect' && e.data.metric === 'society.regions.rural.unrest',
      );
      expect(unrest?.kind === 'LawEffect' && unrest.data.hidden).toBe(true);
      const flagId = s.flags.byKey['subsidy_cut:rural_anger'];
      expect(flagId).toBeDefined();
      expect(s.flags.byId[flagId!]!.visible).toBe(false);
      expect(validateState(s)).toEqual([]);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('judicial review (section 10, test 3)', () => {
  it('independence 90 and risk 70 strike at the computed rate over 2,000 seeded rulings', () => {
    const { state: s } = buildWorld({ seed: 5 });
    s.institutions.courts.independence = 90;
    s.institutions.courts.packed = false;
    const template = draft(s, 'surveillance_powers');
    template.constitutionalRisk = 70;
    template.position = { ...content.law.review.courtIdeology };
    const p = strikeProbability(s, content, template);
    expect(p).toBeCloseTo(0.01 * 70 * (0.3 + 0.7 * 0.9), 12);
    let against = 0;
    const N = 2000;
    for (let i = 0; i < N; i++) {
      const b = cloneJson(template) as Bill;
      b.id = `bill:review:${i}` as Bill['id'];
      if (reviewBill(s, content, b).ruling !== 'upheld') against += 1;
    }
    expect(Math.abs(against / N - p)).toBeLessThan(0.035);
  });
});

describe('implementation fidelity (section 10, test 4)', () => {
  it('f = 0.5 halves the effective effect', () => {
    const changes: number[] = [];
    for (const f of [1, 0.5]) {
      const { state: s } = buildWorld({ seed: 2 });
      const b = draft(s, 'pension_increase', { raisePct: 10 });
      s.laws.pipeline = [];
      b.status = 'Implementation';
      b.enactedTick = s.tick;
      b.fidelity = [f];
      s.laws.enacted.push(b);
      const before = s.nation.econ.policy.transfersPct;
      applyDueEffects(s, content, b);
      changes.push(s.nation.econ.policy.transfersPct - before);
    }
    expect(changes[0]).toBeCloseTo(0.08 * 10, 9);
    expect(changes[1]! / changes[0]!).toBeCloseTo(0.5, 9);
  });

  it('a minister with honesty below 40 reports a higher number than the truth', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const b = draft(s, 'public_health_expansion');
    const office = Object.keys(s.institutions.offices).find(
      (o) =>
        s.institutions.offices[o as OfficeId]?.holder &&
        o !== s.institutions.executive.headOfGovernment,
    ) as OfficeId;
    b.ministry = office;
    const minister = s.actors[s.institutions.offices[office]!.holder!]!;
    minister.traits.honesty = 10;
    const liar = clauseFidelity(s, content, b, b.clauses[0]!);
    expect(liar.reported).toBeGreaterThan(liar.f);
    minister.traits.honesty = 80;
    const honest = clauseFidelity(s, content, b, b.clauses[0]!);
    expect(honest.reported).toBeCloseTo(honest.f, 2);
  });
});

describe('drafting and the full pipeline', () => {
  it('validates clauses and parameters', () => {
    const { state: s } = buildWorld({ seed: 2 });
    expect(draftFromClauses(s, content, { clauses: [] })).toMatch(/at least one/);
    expect(draftFromClauses(s, content, { clauses: [{ def: 'nope' }] })).toMatch(/unknown clause/);
    expect(
      draftFromClauses(s, content, {
        clauses: [{ def: 'fuel_subsidy_cut', params: { cutPct: 500 } }],
      }),
    ).toMatch(/5\.\.100/);
    const b = draft(s, 'wealth_tax');
    expect(b.constitutionalRisk).toBeGreaterThanOrEqual(30 + content.law.review.perRiskyTag);
    expect(b.position?.economic).toBeLessThan(0);
  });

  it('DraftBill and Propose carry a bill to the statute book (or the court) through the engine', () => {
    let enacted = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const engine = testEngine({ shocks: false });
      let s = engine.init(defaultSetup(seed));
      const d = engine.dispatch(s, {
        t: 'DraftBill',
        clauses: [{ def: 'child_benefit', params: { amount: 2 } }],
      });
      expect(d.errors).toEqual([]);
      s = d.state;
      const id = s.laws.pipeline.at(-1)!.id;
      s = engine.dispatch(s, { t: 'Propose', billId: id, action: 'introduce' }).state;
      for (let i = 0; i < 40 && !s.laws.enacted.some((b) => b.id === id); i++)
        s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
      const law = s.laws.enacted.find((b) => b.id === id);
      if (!law) continue;
      enacted += 1;
      expect(law.enactedTick).not.toBeNull();
      expect(law.fidelity.length).toBe(1);
      expect(['Implementation', 'LongTail']).toContain(law.status);
      // It left the pipeline: no stale copy next to the live law (D-112).
      expect(s.laws.pipeline.some((b) => b.id === id)).toBe(false);
      expect(validateState(s)).toEqual([]);
    }
    expect(enacted).toBeGreaterThan(3);
  });
});

describe('the pipeline and the statute book (D-112)', () => {
  it('migrates a v10 save holding stale enacted copies to v11, keeping the live law', () => {
    const content = loadContent();
    const engine = testEngine({ shocks: false });
    let s = engine.init(defaultSetup(4));
    let id: string | null = null;
    for (let seed = 4; seed < 30 && id === null; seed++) {
      s = engine.init(defaultSetup(seed));
      const d = engine.dispatch(s, {
        t: 'DraftBill',
        clauses: [{ def: 'child_benefit', params: { amount: 2 } }],
      });
      s = d.state;
      const bill = s.laws.pipeline.at(-1)!.id;
      s = engine.dispatch(s, { t: 'Propose', billId: bill, action: 'introduce' }).state;
      for (let i = 0; i < 40 && !s.laws.enacted.some((b) => b.id === bill); i++)
        s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
      if (s.laws.enacted.some((b) => b.id === bill)) id = bill;
    }
    expect(id).not.toBeNull();
    // A v10 save as the old engine left it: a frozen copy of the law still in the pipeline.
    const old = cloneJson(s);
    const live = old.laws.enacted.find((b) => b.id === id)!;
    old.laws.pipeline.push({ ...cloneJson(live), status: 'Implementation' });
    old.version = 10;
    expect(validateState(old).some((v) => v.path === `laws.pipeline.${id}`)).toBe(true);
    const { save } = deserializeSave(serializeSave(old, content.contentHash), {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    expect(save.state.laws.pipeline.some((b) => b.id === id)).toBe(false);
    expect(save.state.laws.enacted.find((b) => b.id === id)).toEqual(live);
    expect(validateState(save.state)).toEqual([]);
  });
});
