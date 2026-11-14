/**
 * Section 9 formation algorithm in play (M5 slice 6): the formateur, caretaker talks, a
 * negotiated government with clauses, the deadline fallbacks, and red lines respected by
 * every automatic formation (founding, NPC-led, after an election).
 */
import { describe, expect, it } from 'vitest';
import {
  cloneJson,
  coalitionUpkeep,
  largestParty,
  formationUpkeep,
  holdElection,
  openSession,
  partnerVeto,
  playerNegotiate,
  playerParty,
  startFormation,
  validateState,
  type IssueId,
  type PartyId,
  type WorldState,
} from '@mandate/core';
import type { ContentBundle } from '@mandate/content/schema';
import { buildWorld, defaultSetup, loadContent, testEngine } from '../src';

const content = loadContent();

function caretakerWorld(seed: number): WorldState {
  const { state: s } = buildWorld({ seed });
  startFormation(s, content, playerParty(s)!);
  s.player.attentionMax = 60;
  s.player.attention = 60;
  return s;
}

describe('formation', () => {
  it('the founding government never pairs a party with one it refuses (60 seeds)', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const { state: s } = buildWorld({ seed });
      const members = (Object.keys(s.parties) as PartyId[]).filter(
        (p) => s.parties[p]!.inGovernment,
      );
      expect(partnerVeto(s.parties, members)).toBe(false);
    }
  });

  it('a caretaker governs alone while talks run; the opposition tables no motions', async () => {
    const s = caretakerWorld(3);
    const own = playerParty(s)!;
    expect(s.coalition).toBeNull();
    expect(s.parties[own]!.inGovernment).toBe(true);
    expect(s.coalitionSys.formation?.formateur).toBe(own);
    expect(validateState(s)).toEqual([]);
    const { maybeTableOpposition } = await import('@mandate/core');
    expect(maybeTableOpposition(s, content)).toEqual([]);
  });

  it('an agreed formation session forms the government and turns the deal into clauses', () => {
    let formed = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = caretakerWorld(seed);
      const own = playerParty(s)!;
      const others = (Object.keys(s.parties) as PartyId[])
        .filter((p) => p !== own && s.parties[p]!.seats > 0)
        .sort((a, b) => s.parties[b]!.seats - s.parties[a]!.seats);
      const partner = others.find((p) => !partnerVeto(s.parties, [own, p]));
      if (!partner) continue;
      s.parties[partner]!.redLines = [];
      const r = openSession(s, content, null, { parties: [partner], purpose: 'formation' });
      if (!r.ok) throw new Error(r.error.message);
      const ideal = s.parties[partner]!.ideology;
      playerNegotiate(s, content, null, r.session.id, {
        t: 'Package',
        to: partner,
        items: (['economic', 'social', 'national', 'authority'] as const).map((a) => ({
          issue: `issue:policy:${a}` as IssueId,
          position: ideal[a],
        })),
      });
      for (let i = 0; i < 12 && r.session.status === 'open'; i++)
        playerNegotiate(s, content, null, r.session.id, {
          t: 'Sweetener',
          kind: 'favor',
          value: 5,
          to: partner,
        });
      if (r.session.status !== 'agreed') continue;
      formed += 1;
      expect(s.coalitionSys.formation).toBeNull();
      expect(s.coalition?.members).toEqual([own, partner].sort());
      expect(s.coalition?.clauses.filter((c) => c.owner === partner).length).toBeGreaterThan(0);
      expect(validateState(s)).toEqual([]);
    }
    expect(formed).toBeGreaterThan(3);
  });

  it('formation talks need a formation the player leads', () => {
    const { state: s } = buildWorld({ seed: 3 });
    const other = (Object.keys(s.parties) as PartyId[]).find((p) => p !== playerParty(s))!;
    expect(openSession(s, content, null, { parties: [other], purpose: 'formation' }).ok).toBe(
      false,
    );
  });

  it('at the deadline the grand-coalition fallback forms a government that respects red lines', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const s = caretakerWorld(seed);
      const own = playerParty(s)!;
      s.tick = s.coalitionSys.formation!.deadline;
      formationUpkeep(s, content, null, null);
      expect(s.coalitionSys.formation).toBeNull();
      const members = (Object.keys(s.parties) as PartyId[]).filter(
        (p) => s.parties[p]!.inGovernment,
      );
      expect(members).toContain(own);
      expect(partnerVeto(s.parties, members)).toBe(false);
      expect(validateState(s)).toEqual([]);
      coalitionUpkeep(s, content, null, null);
      expect(validateState(s)).toEqual([]);
    }
  });

  it('the minority and election fallbacks do what they say', () => {
    for (const fallback of ['minority', 'election'] as const) {
      const c2 = cloneJson(content) as ContentBundle;
      c2.coalition.formation.fallback = fallback;
      const s = caretakerWorld(4);
      s.tick = s.coalitionSys.formation!.deadline;
      formationUpkeep(s, c2, null, null);
      expect(s.coalition).toBeNull();
      expect(s.politics.snapPending).toBe(fallback === 'election');
      expect(validateState(s)).toEqual([]);
    }
  });

  it('after an election: the player leads talks while their camp can govern, else is removed', () => {
    let caretaker = 0;
    let removed = 0;
    let secondPlace = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { state: s } = buildWorld({ seed });
      const camp = (Object.keys(s.parties) as PartyId[]).filter((p) => s.parties[p]!.inGovernment);
      const r = holdElection(s, content);
      expect(validateState(s)).toEqual([]);
      const own = playerParty(s)!;
      const campSeats = camp.reduce((n, p) => n + s.parties[p]!.seats, 0);
      const keeps =
        largestParty(s.parties) === own || campSeats >= s.institutions.legislature.majority;
      expect(r.removed === null).toBe(keeps);
      if (r.removed === null && largestParty(s.parties) !== own) secondPlace += 1;
      if (r.removed === null) {
        caretaker += 1;
        expect(s.coalitionSys.formation?.formateur).toBe(playerParty(s));
        expect(r.events.map((e) => e.kind)).toContain('FormationStarted');
      } else {
        removed += 1;
        const members = (Object.keys(s.parties) as PartyId[]).filter(
          (p) => s.parties[p]!.inGovernment,
        );
        expect(partnerVeto(s.parties, members)).toBe(false);
      }
    }
    expect(caretaker).toBeGreaterThan(0);
    expect(caretaker + removed).toBe(40);
    // D-102: a coalition that keeps its majority keeps office even when a rival tops the poll.
    expect(secondPlace).toBeGreaterThan(0);
  });

  it('under the largest-party rule the player is removed whenever theirs is not the largest', () => {
    const c2 = cloneJson(content);
    c2.coalition.formation.formateurRule = 'largest';
    for (let seed = 1; seed <= 40; seed++) {
      const { state: s } = buildWorld({ seed });
      const r = holdElection(s, c2);
      expect(r.removed === null).toBe(largestParty(s.parties) === playerParty(s));
    }
  });

  it('a whole term with the random bot runs through formation and stays valid', () => {
    const engine = testEngine({ shocks: false, sandbox: true });
    let s = engine.init(defaultSetup(11));
    let guard = 0;
    while (s.tick <= 20 && guard++ < 2000) {
      const r = engine.dispatch(s, { t: 'AdvancePhase' });
      s = r.state;
    }
    expect(s.tick).toBeGreaterThan(17);
    expect(validateState(s)).toEqual([]);
  });
});
