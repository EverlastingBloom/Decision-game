/**
 * Section 10 committee amendments and debate speeches (M5 slice 7b).
 */
import { describe, expect, it } from 'vitest';
import {
  closeAmendments,
  draftFromClauses,
  enactLaw,
  generateAmendments,
  giveSpeech,
  resolveAmendment,
  validateState,
  type ActorId,
  type Amendment,
  type Bill,
  type PartyId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, defaultSetup, loadContent, testEngine } from '../src';

const content = loadContent();
const A = content.law.amendments;

function draft(s: WorldState, def: string, params: Record<string, number> = {}): Bill {
  const b = draftFromClauses(s, content, { clauses: [{ def, params }] });
  if (typeof b === 'string') throw new Error(b);
  return b;
}

function partnerLeader(s: WorldState): { p: PartyId; leader: ActorId } {
  const c = s.coalition!;
  const p = c.members.find((m) => m !== c.formateur)!;
  return { p, leader: s.parties[p]!.leader };
}

function amendment(by: ActorId, kind: Amendment['kind'], over: Partial<Amendment> = {}): Amendment {
  return {
    id: `x:${kind}`,
    by,
    kind,
    clause: null,
    status: 'proposed',
    clauseIndex: 0,
    sunsetCycles: null,
    ...over,
  };
}

describe('amendment generation', () => {
  it('produces at most the cap, from real actors, the same way every time', () => {
    let seen = 0;
    for (let seed = 1; seed <= 15; seed++) {
      for (const def of ['minimum_wage', 'wealth_tax', 'police_powers', 'carbon_tax']) {
        const { state: s } = buildWorld({ seed });
        const b = draft(s, def);
        const first = generateAmendments(s, content, b).map((a) => `${a.by}/${a.kind}`);
        expect(first.length).toBeLessThanOrEqual(A.max);
        for (const am of b.amendments) expect(s.actors[am.by]).toBeDefined();
        const { state: s2 } = buildWorld({ seed });
        const b2 = draft(s2, def);
        expect(generateAmendments(s2, content, b2).map((a) => `${a.by}/${a.kind}`)).toEqual(first);
        seen += first.length;
      }
    }
    expect(seen).toBeGreaterThan(10);
  });
});

describe('resolving amendments', () => {
  it('accepting a softening moves the bill toward the centre and buys the amender party', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const { p, leader } = partnerLeader(s);
    const b = draft(s, 'carbon_tax', { rate: 60 });
    const before = Math.abs(b.position!.economic);
    b.amendments = [amendment(leader, 'softening')];
    expect(resolveAmendment(s, content, b, 'x:softening', true, null)).toBeNull();
    expect(b.clauses[0]!.params['rate']).toBeLessThan(60);
    expect(Math.abs(b.position!.economic)).toBeLessThan(before);
    expect(s.verbs.leverage[`party:${p}`]).toBeGreaterThan(0);
    expect(resolveAmendment(s, content, b, 'x:softening', true, null)).toMatch(/already/);
  });

  it('rejecting a partner amendment costs grievance; a refused poison pill is remembered', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const { p, leader } = partnerLeader(s);
    const b = draft(s, 'minimum_wage');
    b.amendments = [
      amendment(leader, 'softening'),
      amendment(leader, 'poisonPill', { id: 'x:pill' }),
    ];
    const g = s.coalition!.ladder[p]!.grievance;
    resolveAmendment(s, content, b, 'x:softening', false, null);
    expect(s.coalition!.ladder[p]!.grievance).toBe(g + A.rejectGrievance);
    resolveAmendment(s, content, b, 'x:pill', false, null);
    expect(
      s.actors[leader]!.memory.some((m) => m.kind === 'snub' && m.other === s.player.actorId),
    ).toBe(true);
  });

  it('a poison pill adds court risk; a carve-out costs fidelity; pork costs money at enactment', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const { leader } = partnerLeader(s);
    const b = draft(s, 'minimum_wage');
    const risk = b.constitutionalRisk;
    b.amendments = [
      amendment(leader, 'poisonPill', { id: 'a' }),
      amendment(leader, 'carveOut', { id: 'b' }),
      amendment(leader, 'pork', { id: 'c' }),
    ];
    for (const id of ['a', 'b', 'c'])
      expect(resolveAmendment(s, content, b, id, true, null)).toBeNull();
    expect(b.constitutionalRisk).toBe(Math.min(100, risk + A.pillRisk));
    expect(b.clauses[0]!.exemptions).toEqual([`exempt:${leader}`]);
    // The same bill without the extras, for comparison.
    const { state: t } = buildWorld({ seed: 2 });
    const plain = draft(t, 'minimum_wage');
    const spendBefore = s.nation.econ.policy.spendingPct;
    const plainBefore = t.nation.econ.policy.spendingPct;
    s.laws.pipeline = [];
    t.laws.pipeline = [];
    enactLaw(s, content, b);
    enactLaw(t, content, plain);
    // The carve-out costs its fidelity; the extra corruption it and the pork brought costs a little more.
    expect(b.fidelity[0]!).toBeLessThanOrEqual(plain.fidelity[0]! - A.carveFidelity + 1e-9);
    expect(b.fidelity[0]!).toBeGreaterThan(plain.fidelity[0]! - A.carveFidelity - 0.03);
    const extra =
      s.nation.econ.policy.spendingPct -
      spendBefore -
      (t.nation.econ.policy.spendingPct - plainBefore);
    expect(extra).toBeCloseTo(A.porkSpending, 6);
  });

  it('amendments still open when the bill leaves committee lapse as rejected', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const { leader } = partnerLeader(s);
    const b = draft(s, 'minimum_wage');
    b.amendments = [amendment(leader, 'sunset', { id: 'z', sunsetCycles: 8 })];
    closeAmendments(s, content, b);
    expect(b.amendments[0]!.status).toBe('rejected');
    expect(b.sunsetTick).toBeNull();
  });
});

describe('speeches', () => {
  it('speeches move public support both ways over many seeds, within -1..1', () => {
    let up = 0;
    let down = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { state: s } = buildWorld({ seed });
      // A poor speaker before a hostile public, so some speeches fall flat.
      s.nation.society.approval = 10;
      s.actors[s.player.actorId]!.skills.oratory = 5;
      const b = draft(s, 'child_benefit');
      const r = giveSpeech(s, content, b, 'emotional', s.player.actorId, 'government');
      if (r.support > 0) up += 1;
      if (r.support < 0) down += 1;
      expect(Math.abs(b.publicSupport)).toBeLessThanOrEqual(1);
    }
    expect(up).toBeGreaterThan(0);
    expect(down).toBeGreaterThan(0);
  });

  it('Speech needs a bill in debate; the opposition answers before the vote', () => {
    const engine = testEngine({ shocks: false });
    let s = engine.init(defaultSetup(4));
    s = engine.dispatch(s, { t: 'DraftBill', clauses: [{ def: 'child_benefit' }] }).state;
    const id = s.laws.pipeline.at(-1)!.id;
    s = engine.dispatch(s, { t: 'Propose', billId: id, action: 'introduce' }).state;
    s = engine.dispatch(s, { t: 'AdvancePhase' }).state; // Agenda
    s = engine.dispatch(s, { t: 'AdvancePhase' }).state; // Negotiation
    expect(engine.dispatch(s, { t: 'Speech', billId: id, tone: 'technical' }).errors[0]?.code).toBe(
      'InvalidPayload',
    );
    let sawOpposition = false;
    for (let i = 0; i < 30 && !sawOpposition; i++) {
      const bill = s.laws.pipeline.find((b) => b.id === id);
      if (s.phase === 'Negotiation' && bill?.status === 'Debate' && s.player.attention >= 1) {
        const r = engine.dispatch(s, { t: 'Speech', billId: id, tone: 'conciliatory' });
        expect(r.errors).toEqual([]);
        expect(r.events.map((e) => e.kind)).toContain('SpeechGiven');
        s = r.state;
      }
      const r = engine.dispatch(s, { t: 'AdvancePhase' });
      sawOpposition = r.events.some(
        (e) => e.kind === 'SpeechGiven' && e.data.tone === 'opposition',
      );
      s = r.state;
    }
    expect(sawOpposition).toBe(true);
    expect(validateState(s)).toEqual([]);
  });
});
