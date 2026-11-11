/**
 * Section 9 fragmentation (M5 slice 5): cohesion, faction splits, poaching, mergers, and
 * expulsions keep the chamber whole and the state valid, and survive an election.
 */
import { describe, expect, it } from 'vitest';
import {
  brand,
  cohesionPressure,
  fragmentationUpkeep,
  holdElection,
  mergeParties,
  playerParty,
  plantFlag,
  poach,
  splitParty,
  validateState,
  type ActorId,
  type PartyId,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, defaultSetup, loadContent, testEngine } from '../src';

const content = loadContent();
const F = content.coalition.fragmentation;

function chamberSize(s: WorldState): number {
  return Object.values(s.parties).reduce((n, p) => n + p.seats, 0);
}

/** The largest other party with a named member besides its leader (a possible rebel). */
function splittable(s: WorldState): PartyId {
  const own = playerParty(s);
  return (Object.keys(s.parties) as PartyId[])
    .filter((p) => p !== own)
    .filter((p) =>
      Object.values(s.actors).some(
        (a) => a.alive && a.partyId === p && a.id !== s.parties[p]!.leader,
      ),
    )
    .sort((a, b) => s.parties[b]!.seats - s.parties[a]!.seats)[0]!;
}

function biggestOther(s: WorldState): PartyId {
  const own = playerParty(s);
  return (Object.keys(s.parties) as PartyId[])
    .filter((p) => p !== own)
    .sort((a, b) => s.parties[b]!.seats - s.parties[a]!.seats)[0]!;
}

/** A seated, living actor of party p who is not its leader. */
function seatedMember(s: WorldState, p: PartyId): ActorId | null {
  const leg = Object.values(s.legislators)
    .filter((l) => l.partyId === p && l.actorId && l.actorId !== s.parties[p]!.leader)
    .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  return leg?.actorId ?? null;
}

describe('cohesion', () => {
  it('a governing party far from government policy loses cohesion, with labelled terms', () => {
    const { state: s } = buildWorld({ seed: 3 });
    const p = s.coalition!.members.find((m) => m !== s.coalition!.formateur)!;
    const party = s.parties[p]!;
    s.coalitionSys.policy = {
      economic: -party.ideology.economic,
      social: -party.ideology.social,
      national: -party.ideology.national,
      authority: -party.ideology.authority,
    };
    const { delta, terms } = cohesionPressure(s, content, p);
    expect(delta).toBeLessThan(0);
    expect(terms.map((t) => t.source)).toContain('policyStrain');
  });
});

describe('splits', () => {
  it('a faction breaks away with a share of the seats; the chamber stays whole and valid', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { state: s } = buildWorld({ seed });
      const p = splittable(s);
      const size = chamberSize(s);
      const seatsBefore = s.parties[p]!.seats;
      const made = splitParty(s, content, null, null, p, 0.3)!;
      expect(made).not.toBeNull();
      const np = s.parties[made]!;
      expect(np.origin).toEqual({ kind: 'split', from: [p], tick: s.tick });
      expect(np.seats + s.parties[p]!.seats).toBe(seatsBefore);
      expect(np.seats).toBeGreaterThanOrEqual(2);
      expect(chamberSize(s)).toBe(size);
      expect(np.redLines.some((l) => l.kind === 'partner' && l.target === p)).toBe(true);
      expect(s.actors[np.leader]!.partyId).toBe(made);
      expect(validateState(s)).toEqual([]);
    }
  });

  it('brittle parties split over time, at most one a cycle, and never past the party cap', () => {
    const { state: s } = buildWorld({ seed: 4 });
    let splits = 0;
    for (let t = 0; t < 30; t++) {
      for (const p of Object.values(s.parties)) p.cohesion = 10;
      const before = s.coalitionSys.stats.splits;
      s.tick += 1;
      fragmentationUpkeep(s, content, null, null);
      expect(s.coalitionSys.stats.splits - before).toBeLessThanOrEqual(1);
      splits = s.coalitionSys.stats.splits;
    }
    expect(splits).toBeGreaterThan(0);
    expect(Object.keys(s.parties).length).toBeLessThanOrEqual(F.split.maxParties);
    expect(validateState(s)).toEqual([]);
  });

  it('an election after a split runs with the new party and stays valid', () => {
    const { state: s } = buildWorld({ seed: 2 });
    const made = splitParty(s, content, null, null, splittable(s), 0.35)!;
    holdElection(s, content);
    expect(s.parties[made]).toBeDefined();
    expect(validateState(s)).toEqual([]);
  });
});

describe('poaching and expulsion', () => {
  it('poaching moves a seated member to your party and costs the victim trust and credibility', () => {
    const { state: s } = buildWorld({ seed: 3 });
    const own = playerParty(s)!;
    const victim = s.coalition!.members.find((m) => m !== own) ?? biggestOther(s);
    const actor = seatedMember(s, victim);
    expect(actor).not.toBeNull();
    const cred = s.coalitionSys.credibility[victim]!;
    const ownSeats = s.parties[own]!.seats;
    expect(poach(s, content, null, null, actor!)).toBe(true);
    expect(s.actors[actor!]!.partyId).toBe(own);
    expect(s.parties[own]!.seats).toBe(ownSeats + 1);
    expect(s.coalitionSys.credibility[victim]).toBe(Math.max(0, cred - F.poach.victimCredibility));
    expect(validateState(s)).toEqual([]);
    // Party leaders do not cross.
    expect(poach(s, content, null, null, s.parties[victim]!.leader)).toBe(false);
  });

  it('a successful poaching verb brings the member across; a failed one does not', () => {
    let crossed = 0;
    let stayed = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const engine = testEngine({ shocks: false });
      let s = engine.init(defaultSetup(seed));
      const victim = biggestOther(s);
      const actor = seatedMember(s, victim);
      if (!actor) continue;
      s.player.attention = s.player.attentionMax;
      const r = engine.dispatch(s, {
        t: 'ApplyVerb',
        verb: brand<VerbId>('persuade'),
        actor: { kind: 'player' },
        target: { kind: 'actor', id: actor },
        params: { poach: true },
      });
      if (r.errors.length > 0) continue;
      s = r.state;
      s = engine.dispatch(s, { t: 'AdvancePhase' }).state; // Agenda
      s = engine.dispatch(s, { t: 'AdvancePhase' }).state; // Negotiation
      s = engine.dispatch(s, { t: 'AdvancePhase' }).state; // Resolution
      const rec = s.verbs.history.find(
        (h) => h.targetKey === `actor:${actor}` && h.side === 'player',
      );
      if (!rec) continue;
      const success = rec.tier === 'success' || rec.tier === 'critical_success';
      if (success) {
        expect(s.actors[actor]!.partyId).toBe(playerParty(s));
        crossed += 1;
      } else {
        expect(s.actors[actor]!.partyId).toBe(victim);
        stayed += 1;
      }
    }
    expect(crossed + stayed).toBeGreaterThan(5);
  });

  it('Expel sends a member to the nearest party with a grudge', () => {
    const engine = testEngine({ shocks: false });
    let s = engine.init(defaultSetup(6));
    const own = playerParty(s)!;
    const member = seatedMember(s, own);
    expect(member).not.toBeNull();
    const wrong = engine.dispatch(s, { t: 'Expel', actor: member! });
    expect(wrong.errors[0]?.code).toBe('WrongPhase');
    s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
    const r = engine.dispatch(s, { t: 'Expel', actor: member! });
    expect(r.errors).toEqual([]);
    s = r.state;
    expect(s.actors[member!]!.partyId).not.toBe(own);
    expect(
      s.actors[member!]!.memory.some((m) => m.kind === 'betrayal' && m.other === s.player.actorId),
    ).toBe(true);
    expect(r.events.map((e) => e.kind)).toContain('MemberCrossed');
    const foreign = seatedMember(s, biggestOther(s));
    if (foreign)
      expect(engine.dispatch(s, { t: 'Expel', actor: foreign }).errors[0]?.code).toBe(
        'InvalidPayload',
      );
  });
});

describe('mergers', () => {
  it('two opposition parties merge: every reference to the absorbed party is gone and the state is valid', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { state: s } = buildWorld({ seed });
      const opp = (Object.keys(s.parties) as PartyId[])
        .filter((p) => !s.parties[p]!.inGovernment)
        .sort();
      if (opp.length < 2) continue;
      const [from, into] = opp as [PartyId, PartyId];
      const size = chamberSize(s);
      const seats = s.parties[from]!.seats + s.parties[into]!.seats;
      plantFlag(
        s.flags,
        {
          key: 'test:about_party',
          subjects: [from],
          strength: 0.5,
          visible: false,
          ttl: null,
          halfLife: null,
          source: null,
        },
        s.tick,
        0.5,
      );
      expect(mergeParties(s, null, null, from, into)).toBe(true);
      expect(s.parties[from]).toBeUndefined();
      expect(s.parties[into]!.seats).toBe(seats);
      expect(chamberSize(s)).toBe(size);
      expect(s.flags.byId[s.flags.byKey['test:about_party']!]!.subjects).toEqual([into]);
      expect(s.coalitionSys.credibility[from]).toBeUndefined();
      for (const p of Object.values(s.parties))
        expect(p.redLines.some((l) => l.target === from)).toBe(false);
      expect(Object.values(s.actors).some((a) => a.partyId === from)).toBe(false);
      expect(validateState(s)).toEqual([]);
      return;
    }
    throw new Error('no seed with two opposition parties');
  });

  it('governing parties and your own party never merge', () => {
    const { state: s } = buildWorld({ seed: 3 });
    const [a, b] = s.coalition!.members as [PartyId, PartyId];
    expect(mergeParties(s, null, null, a, b)).toBe(false);
  });
});
