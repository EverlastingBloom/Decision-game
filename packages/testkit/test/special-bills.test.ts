/**
 * Section 10 special bills (M5 slice 7c): the annual budget, emergency decrees, sunsets, repeal.
 */
import { describe, expect, it } from 'vitest';
import {
  computeDrivers,
  budgetUpkeep,
  cloneJson,
  decree,
  draftFromClauses,
  draftRepeal,
  enactBudget,
  enactLaw,
  enactRepeal,
  introduceBudget,
  setBudgetLines,
  sunsetUpkeep,
  validateState,
  type Bill,
  type OfficeId,
  type WorldState,
} from '@mandate/core';
import type { ContentBundle } from '@mandate/content/schema';
import { buildWorld, defaultSetup, loadContent, testEngine } from '../src';

const content = loadContent();
const B = content.law.budget;

function lawOnBooks(
  s: WorldState,
  def: string,
  params: Record<string, number> = {},
  sunsetCycles?: number,
): Bill {
  const b = draftFromClauses(s, content, {
    clauses: [{ def, params }],
    ...(sunsetCycles !== undefined ? { sunsetCycles } : {}),
  });
  if (typeof b === 'string') throw new Error(b);
  s.laws.pipeline = s.laws.pipeline.filter((x) => x.id !== b.id);
  b.status = 'Enacted';
  s.laws.enacted.push(b);
  enactLaw(s, content, b);
  return b;
}

describe('the annual budget', () => {
  it('a budget is introduced every year through the engine, at current levels', () => {
    const engine = testEngine({ shocks: false });
    let s = engine.init(defaultSetup(3));
    for (let i = 0; i < 5 * B.everyCycles * 2 && !s.laws.pipeline.some((b) => b.budget); i++)
      s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
    const budget = s.laws.pipeline.find((b) => b.budget) ?? s.laws.enacted.find((b) => b.budget);
    expect(budget).toBeDefined();
    expect(budget!.tags).toContain('budget');
    expect(validateState(s)).toEqual([]);
  });

  it('a dishonest finance minister forecasts more revenue than there is, and it is remembered', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const fin = s.institutions.offices[`office:${B.financeOffice}` as OfficeId];
    const minister = s.actors[fin!.holder!]!;
    minister.traits.honesty = 5;
    const b = introduceBudget(s, content);
    expect(b.budget!.forecastRevenue).toBeGreaterThan(b.budget!.trueRevenue);
    const flag = s.flags.byKey['optimistic_forecast'];
    expect(flag && s.flags.byId[flag]!.visible).toBe(false);
    minister.traits.honesty = 90;
    const honest = introduceBudget(s, content);
    expect(honest.budget!.forecastRevenue).toBeCloseTo(honest.budget!.trueRevenue, 6);
  });

  it('the player can rewrite the lines before debate; enactment sets the levers', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const b = introduceBudget(s, content);
    const econ = b.position!.economic;
    expect(
      setBudgetLines(s, content, b.id, { spendingPct: s.nation.econ.policy.spendingPct + 3 }),
    ).toBeNull();
    expect(b.position!.economic).toBeLessThan(econ);
    enactBudget(s, b);
    expect(s.nation.econ.policy.spendingPct).toBe(b.budget!.spendingPct);
    expect(b.budget!.settled).toBe(true);
    b.status = 'Debate';
    expect(setBudgetLines(s, content, b.id, { taxAdjust: 1 })).toMatch(/debate/);
  });

  it('a killed budget falls back (rollover by default, shutdown when configured)', () => {
    for (const fallback of ['rollover', 'shutdown'] as const) {
      const c2 = cloneJson(content) as ContentBundle;
      c2.law.budget.fallback = fallback;
      const { state: s } = buildWorld({ seed: 2 });
      const b = introduceBudget(s, c2);
      b.status = 'Killed';
      const spending = s.nation.econ.policy.spendingPct;
      const approval = s.nation.society.approval;
      budgetUpkeep(s, c2);
      expect(b.budget!.settled).toBe(true);
      expect(s.flags.byKey['budget_failed']).toBeDefined();
      expect(s.nation.society.approval).toBeLessThan(approval);
      if (fallback === 'shutdown') expect(s.nation.econ.policy.spendingPct).toBeLessThan(spending);
      else {
        expect(s.nation.econ.policy.spendingPct).toBe(spending);
        // D-137: last year's levels stay, so the army is paid. Divided government used to put it
        // in arrears every year, and half of the Oracle's presidential runs ended in a coup.
        expect(computeDrivers(s, c2).payArrears).toBe(0);
      }
    }
  });

  it('a budget left too long lapses and falls back', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const b = introduceBudget(s, content);
    s.tick += B.everyCycles;
    budgetUpkeep(s, content);
    expect(b.status).toBe('Killed');
    expect(b.budget!.settled).toBe(true);
  });
});

describe('emergency decrees', () => {
  it('need emergency powers; otherwise become law at once, for a while, at a price', () => {
    const { state: s } = buildWorld({ seed: 3 });
    s.constitution.emergencyPowers.enabled = false;
    expect(decree(s, content, { clauses: [{ def: 'police_powers' }] })).toMatch(/emergency/);
    s.constitution.emergencyPowers.enabled = true;
    s.constitution.emergencyPowers.duration = 3;
    s.constitution.emergencyPowers.checks = ['legislature'];
    const slide = s.player.slide;
    const trust = s.nation.society.institutionalTrust;
    const r = decree(s, content, { clauses: [{ def: 'defense_spending' }] });
    if (typeof r === 'string') throw new Error(r);
    expect(s.laws.enacted.some((b) => b.id === r.bill.id)).toBe(true);
    expect(r.bill.tags).toContain('decree');
    expect(r.bill.sunsetTick).toBe(s.tick + 3);
    expect(s.player.slide).toBeGreaterThan(slide);
    expect(s.nation.society.institutionalTrust).toBeLessThan(trust);
    expect(s.flags.byKey['emergency_powers']).toBeDefined();
    expect(validateState(s)).toEqual([]);
  });

  it('a court check reviews a risky decree', () => {
    let struck = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { state: s } = buildWorld({ seed });
      s.constitution.emergencyPowers.enabled = true;
      s.constitution.emergencyPowers.checks = ['court'];
      s.institutions.courts.judicialReview = 'strong';
      s.institutions.courts.independence = 95;
      const r = decree(s, content, {
        clauses: [{ def: 'protest_restrictions', params: { scope: 3 } }],
      });
      if (typeof r === 'string') throw new Error(r);
      expect(r.bill.ruling).not.toBeNull();
      if (r.bill.status === 'Killed') struck += 1;
    }
    expect(struck).toBeGreaterThan(0);
  });
});

describe('sunsets and repeal', () => {
  it('a law past its sunset expires and its levers come back', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const before = s.nation.econ.policy.transfersPct;
    const law = lawOnBooks(s, 'pension_increase', { raisePct: 10 }, 2);
    expect(s.nation.econ.policy.transfersPct).toBeGreaterThan(before);
    s.tick += 2;
    sunsetUpkeep(s, content);
    expect(law.status).toBe('Sunset');
    expect(s.nation.econ.policy.transfersPct).toBeCloseTo(before, 9);
  });

  it('a repeal strikes a law and takes back its levers; repealing a popular law is noticed', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const before = s.nation.econ.policy.transfersPct;
    const law = lawOnBooks(s, 'child_benefit', { amount: 5 });
    law.publicSupport = 0.6;
    const rep = draftRepeal(s, content, law.id);
    if (typeof rep === 'string') throw new Error(rep);
    expect(rep.repeals).toBe(law.id);
    expect(rep.position!.economic).toBe(-law.position!.economic);
    expect(draftRepeal(s, content, law.id)).toMatch(/already/);
    enactRepeal(s, content, rep);
    expect(law.status).toBe('Repealed');
    expect(s.nation.econ.policy.transfersPct).toBeCloseTo(before, 9);
    expect(s.flags.byKey['repealed_popular_law']).toBeDefined();
    expect(draftRepeal(s, content, law.id)).toMatch(/no longer in force/);
  });
});
