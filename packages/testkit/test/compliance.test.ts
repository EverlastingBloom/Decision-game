/**
 * Section 9 acceptance, tests 3 and 4 (breach and leak), plus the compliance engine, the
 * reaction ladder in motion, resignations, exits, boycotts, and the adaptation hook (M5 slice 4).
 */
import { describe, expect, it } from 'vitest';
import {
  breachClause,
  coalitionUpkeep,
  exitPartner,
  LADDER_STEPS,
  leakClause,
  openSession,
  playerNegotiate,
  validateState,
  type Clause,
  type ConditionAst,
  type IssueId,
  type PartyId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent } from '../src';

const content = loadContent();
const C = content.coalition;

/** Seed 3 starts with a three-party coalition (two partners). */
function coalitionWorld(seed = 3): { s: WorldState; partners: PartyId[] } {
  const { state: s } = buildWorld({ seed });
  const c = s.coalition!;
  const partners = c.members.filter((m) => m !== c.formateur).sort();
  // Ordinary leaders: neither proud nor timid, so the ladder rules under test are isolated.
  for (const p of partners) {
    const leader = s.actors[s.parties[p]!.leader]!;
    leader.traits.vanity = 40;
    leader.traits.ambition = 40;
    leader.traits.courage = 60;
  }
  return { s, partners };
}

function clause(s: WorldState, owner: PartyId, over: Partial<Clause> = {}): Clause {
  const c = s.coalition!;
  const cl: Clause = {
    id: `cl:test:${c.clauses.length}`,
    kind: 'policy',
    owner,
    text: 'clause.policy.economic',
    test: { op: 'false' } as ConditionAst,
    deadline: null,
    severity: 8,
    visible: true,
    parties: [...c.members],
    createdTick: s.tick,
    status: 'active',
    breaches: 0,
    ...over,
  };
  c.clauses.push(cl);
  return cl;
}

const rung = (s: WorldState, p: PartyId): number =>
  LADDER_STEPS.indexOf(s.coalition!.ladder[p]!.step);

describe('breaches (section 9, test 3)', () => {
  it('a severity 8 breach costs at least 20 trust and starts the ladder at a public warning or higher', () => {
    for (const seed of [2, 3, 4, 7, 8]) {
      const { s, partners } = coalitionWorld(seed);
      const p = partners[0]!;
      const before = s.coalition!.trust[p]!;
      clause(s, p, { severity: 8 });
      coalitionUpkeep(s, content, null, null);
      expect(before - (s.coalition?.trust[p] ?? 0)).toBeGreaterThanOrEqual(20);
      expect(rung(s, p)).toBeGreaterThanOrEqual(LADDER_STEPS.indexOf('publicWarning'));
      expect(s.coalitionSys.playerBreaches).toBe(1);
      expect(s.flags.byKey[`broke_promise:${p}`]).toBeDefined();
      expect(validateState(s)).toEqual([]);
    }
  });

  it('a clause delivered by its deadline is kept and earns trust; no test before the deadline', () => {
    const { s, partners } = coalitionWorld();
    const p = partners[0]!;
    const before = s.coalition!.trust[p]!;
    const target = s.coalitionSys.policy.economic;
    const test: ConditionAst = {
      op: 'and',
      args: [
        { op: 'cmp', path: 'coalition.policy.economic', cmp: '>=', value: target - 5 },
        { op: 'cmp', path: 'coalition.policy.economic', cmp: '<=', value: target + 5 },
      ],
    };
    const failing = clause(s, p, { deadline: s.tick + 3, test: { op: 'false' } });
    const cl = clause(s, p, { test, deadline: s.tick });
    coalitionUpkeep(s, content, null, null);
    expect(cl.status).toBe('kept');
    expect(failing.status).toBe('active'); // its deadline has not come
    expect(s.coalition!.trust[p]).toBe(Math.min(100, before + C.trust.kept));
  });
});

describe('secret clauses (section 9, test 4)', () => {
  it('a leak lowers trust among every excluded partner in the same cycle and plants ScandalLeak', () => {
    const { s, partners } = coalitionWorld();
    expect(partners.length).toBeGreaterThanOrEqual(2);
    const [inside, outside] = partners as [PartyId, PartyId];
    const before = { ...s.coalition!.trust };
    const secret = clause(s, inside, {
      kind: 'secret',
      visible: false,
      parties: [s.coalition!.formateur, inside].sort(),
      test: { op: 'true' },
    });
    const excluded = leakClause(s, content, null, null, secret.id);
    expect(excluded).toEqual([outside]);
    expect(s.coalition!.trust[outside]).toBe(before[outside]! - C.trust.leakExcluded);
    expect(s.coalition!.trust[inside]).toBe(before[inside]);
    expect(secret.visible).toBe(true);
    expect(s.flags.byKey['ScandalLeak']).toBeDefined();
    expect(s.coalitionSys.stats.leaks).toBe(1);
  });

  it('secret clauses leak on their own over time (seeded, about base + parties + press)', () => {
    let leaked = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { s, partners } = coalitionWorld(3);
      s.seed = seed;
      const p = partners[0]!;
      clause(s, p, {
        visible: false,
        kind: 'secret',
        parties: [s.coalition!.formateur, p].sort(),
        test: { op: 'true' },
      });
      for (let t = 0; t < 10 && s.coalition; t++) {
        s.tick += 1;
        coalitionUpkeep(s, content, null, null);
      }
      if (s.coalitionSys.stats.leaks > 0) leaked += 1;
    }
    expect(leaked).toBeGreaterThan(0);
  });
});

describe('the reaction ladder in motion', () => {
  it('grievance decays, calming verbs speed it, and the partner steps back down', () => {
    const { s, partners } = coalitionWorld();
    const p = partners[0]!;
    const l = s.coalition!.ladder[p]!;
    l.grievance = 25;
    l.step = 'publicWarning';
    s.verbs.history.push({
      seq: 999,
      tick: s.tick,
      verb: 'concede',
      actor: s.player.actorId,
      side: 'player',
      targetKey: `party:${p}`,
      tags: ['concede'],
      tier: 'success',
      fallback: false,
      event: 'ev:0' as never,
    });
    coalitionUpkeep(s, content, null, null);
    expect(l.grievance).toBe(25 - C.ladder.calmPerVerb - C.ladder.decayPerCycle);
    expect(l.step).toBe('privateComplaint');
  });

  it('an ultimatum that runs out turns into a boycott: the partner votes against government bills', async () => {
    const { s, partners } = coalitionWorld();
    const p = partners[0]!;
    const l = s.coalition!.ladder[p]!;
    l.grievance = 58;
    l.step = 'ultimatum';
    l.deadline = s.tick + 1;
    s.tick += 1;
    coalitionUpkeep(s, content, null, null);
    expect(l.step).toBe('boycott');
    const { boycottingPartners } = await import('@mandate/core');
    expect(boycottingPartners(s.coalition)).toContain(p);
  });

  it('a timid leader stalls at a public warning; a proud one climbs two rungs a cycle', () => {
    const { s, partners } = coalitionWorld();
    const [timid, proud] = partners as [PartyId, PartyId];
    s.actors[s.parties[timid]!.leader]!.traits.courage = 5;
    const pl = s.actors[s.parties[proud]!.leader]!;
    pl.traits.vanity = 90;
    pl.traits.ambition = 90;
    s.coalition!.ladder[timid]!.grievance = 80;
    s.coalition!.ladder[proud]!.grievance = 70;
    coalitionUpkeep(s, content, null, null);
    expect(rung(s, proud)).toBe(2); // two rungs in one cycle
    expect(rung(s, timid)).toBe(1); // one rung a cycle
    for (let i = 0; i < 4; i++) {
      s.tick += 1;
      coalitionUpkeep(s, content, null, null);
    }
    expect(s.coalition!.ladder[timid]!.step).toBe('publicWarning');
  });

  it('resignation empties the partner ministries; exit removes the partner cleanly', () => {
    const { s, partners } = coalitionWorld();
    const p = partners[0]!;
    clause(s, p, { severity: 10 });
    s.coalition!.ladder[p]!.grievance = 50;
    coalitionUpkeep(s, content, null, null); // 50 + 40 grievance -> exit (or resignation first)
    expect(validateState(s)).toEqual([]);
    const held = Object.values(s.institutions.offices).filter(
      (o) => o.holder && s.actors[o.holder]?.partyId === p && o.institution === 'executive',
    );
    expect(held).toEqual([]);
    exitPartner(s, content, null, null, p, 'test');
    expect(s.coalition?.members ?? []).not.toContain(p);
    expect(s.parties[p]!.inGovernment).toBe(false);
    expect(validateState(s)).toEqual([]);
  });

  it('when the last partner leaves, the coalition record goes and the formateur governs alone', () => {
    const { s, partners } = coalitionWorld();
    const formateur = s.coalition!.formateur;
    for (const p of partners) exitPartner(s, content, null, null, p, 'test');
    expect(s.coalition).toBeNull();
    expect(s.parties[formateur]!.inGovernment).toBe(true);
    expect(validateState(s)).toEqual([]);
    expect(s.coalitionSys.stats.exits).toBe(partners.length);
  });
});

describe('agreements become clauses; the adaptation hook', () => {
  function agree(s: WorldState, p: PartyId, secret = false): void {
    const party = s.parties[p]!;
    party.redLines = [];
    const r = openSession(s, content, null, { parties: [p], purpose: 'deal' });
    if (!r.ok) throw new Error(r.error.message);
    s.player.attentionMax = 50;
    s.player.attention = 50;
    playerNegotiate(s, content, null, r.session.id, {
      issue: 'issue:policy:economic' as IssueId,
      position: party.ideology.economic,
      to: p,
      secret,
    });
    for (let i = 0; i < 12 && r.session.status === 'open'; i++)
      playerNegotiate(s, content, null, r.session.id, {
        t: 'Sweetener',
        kind: 'favor',
        value: 5,
        to: p,
      });
  }

  it('an agreed offer to a partner becomes a policy clause owned by that partner', () => {
    const { s, partners } = coalitionWorld();
    const p = partners[0]!;
    agree(s, p);
    const cl = s.coalition!.clauses.find((x) => x.owner === p);
    expect(cl).toBeDefined();
    expect(cl!.kind).toBe('policy');
    expect(cl!.deadline).toBe(s.tick + C.clauses.deadlineCycles);
    expect(cl!.visible).toBe(true);
    expect(validateState(s)).toEqual([]);
  });

  it('a secret offer becomes an invisible clause that only the two sides share', () => {
    const { s, partners } = coalitionWorld();
    const p = partners[0]!;
    agree(s, p, true);
    const cl = s.coalition!.clauses.find((x) => x.owner === p);
    expect(cl?.visible).toBe(false);
    expect(cl?.parties).toEqual([s.coalition!.formateur, p].sort());
  });

  it('after two breaches, new partner deals carry an exit clause, and low trust triggers it', () => {
    const { s, partners } = coalitionWorld();
    const p = partners[0]!;
    const q = partners[1]!;
    breachClause(s, content, null, null, clause(s, q, { severity: 2 }).id);
    breachClause(s, content, null, null, clause(s, q, { severity: 2 }).id);
    expect(s.coalitionSys.playerBreaches).toBe(2);
    agree(s, p);
    expect(s.coalition!.exitTriggers.some((t) => t.party === p)).toBe(true);
    s.coalition!.trust[p] = C.adaptation.exitTrust - 1;
    s.coalition!.ladder[p]!.grievance = 0;
    coalitionUpkeep(s, content, null, null);
    expect(s.coalition?.members ?? []).not.toContain(p);
    expect(validateState(s)).toEqual([]);
  });
});
