/**
 * M3 gate: elections produce plausible seat distributions across 200 seeds per constitution.
 */
import { describe, expect, it } from 'vitest';
import {
  cloneJson,
  createEngine,
  enumerateFormations,
  holdElection,
  largestParty,
  validateState,
  type PartyId,
  type WorldState,
} from '@mandate/core';
import { defaultSetup, loadContent } from '../src';
import { gateIt } from './tier';

const content = loadContent();
const SEEDS = 200;

function elect(seed: number, constitutionId: string): { before: WorldState; after: WorldState } {
  const engine = createEngine(content, { validate: false });
  const before = engine.init(defaultSetup(seed, { constitutionId }));
  const after = cloneJson(before);
  after.tick = 16;
  holdElection(after, content);
  return { before, after };
}

function shares(s: WorldState): { id: PartyId; votes: number; seats: number }[] {
  const size = s.institutions.legislature.chambers[0]!.size;
  return (Object.keys(s.parties) as PartyId[]).sort().map((id) => ({
    id,
    votes: s.parties[id]!.voteShare,
    seats: (s.parties[id]!.seats / size) * 100,
  }));
}

describe('election plausibility (M3 gate)', () => {
  gateIt.each(['parliamentary_republic', 'rhine_style'])(
    '%s: proportional, thresholds respected, valid states (200 seeds)',
    (cons) => {
      const threshold = cons === 'rhine_style' ? 5 : 3;
      let multiParty = 0;
      for (let seed = 1; seed <= SEEDS; seed++) {
        const { after } = elect(seed, cons);
        expect(validateState(after)).toEqual([]);
        const sh = shares(after);
        const size = after.institutions.legislature.chambers[0]!.size;
        expect(Object.values(after.parties).reduce((n, p) => n + p.seats, 0)).toBe(size);
        const qualified = sh.filter((p) => p.votes >= threshold + 0.2);
        const qualifiedVotes = qualified.reduce((n, p) => n + p.votes, 0);
        for (const p of sh) {
          if (p.votes < threshold - 0.2) expect(p.seats).toBe(0);
        }
        for (const p of qualified)
          expect(Math.abs(p.seats - (p.votes / qualifiedVotes) * 100)).toBeLessThan(3);
        const top = Math.max(...sh.map((p) => p.votes));
        expect(top).toBeGreaterThan(18);
        expect(top).toBeLessThan(55);
        if (sh.filter((p) => p.seats > 0).length >= 3) multiParty++;
        const gov = Object.values(after.parties)
          .filter((p) => p.inGovernment)
          .reduce((n, p) => n + p.seats, 0);
        // M5: a majority government, or the player's party governing as caretaker while it
        // negotiates, or a minority government because red lines leave no majority.
        const formable =
          enumerateFormations({
            parties: after.parties,
            ego: {},
            majority: after.institutions.legislature.majority,
            def: loadContent().coalition.formation,
            formateur: largestParty(after.parties),
          }).length > 0;
        if (after.coalitionSys.formation === null && formable)
          expect(gov).toBeGreaterThanOrEqual(after.institutions.legislature.majority);
      }
      expect(multiParty / SEEDS).toBeGreaterThan(0.95);
    },
  );

  gateIt(
    'westminster_style: first-past-the-post rewards the winner and squeezes small parties (200 seeds)',
    () => {
      let winnerBonus = 0;
      let majorities = 0;
      for (let seed = 1; seed <= SEEDS; seed++) {
        const { after } = elect(seed, 'westminster_style');
        expect(validateState(after)).toEqual([]);
        const sh = shares(after).sort((a, b) => b.votes - a.votes);
        const [first, , ...rest] = sh;
        if (first && first.seats > first.votes) winnerBonus++;
        const smallVotes = rest.reduce((n, p) => n + p.votes, 0);
        const smallSeats = rest.reduce((n, p) => n + p.seats, 0);
        expect(smallSeats).toBeLessThanOrEqual(smallVotes);
        const top = Object.values(after.parties).reduce((m, p) => Math.max(m, p.seats), 0);
        if (top >= after.institutions.legislature.majority) majorities++;
      }
      expect(winnerBonus / SEEDS).toBeGreaterThan(0.95);
      expect(majorities / SEEDS).toBeGreaterThan(0.5); // single-party majorities are common, not universal
    },
  );

  it('elections are deterministic for a seed and vary across seeds', () => {
    const a = elect(9, 'parliamentary_republic').after;
    const b = elect(9, 'parliamentary_republic').after;
    expect(JSON.stringify(shares(a))).toBe(JSON.stringify(shares(b)));
    const c = elect(10, 'parliamentary_republic').after;
    expect(JSON.stringify(shares(a))).not.toBe(JSON.stringify(shares(c)));
  });

  it('votes move between elections but stay anchored to the founding result under neutral play', () => {
    let drift = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const { before, after } = elect(seed, 'parliamentary_republic');
      for (const id of Object.keys(before.parties) as PartyId[])
        drift = Math.max(
          drift,
          Math.abs(after.parties[id]!.voteShare - before.parties[id]!.voteShare),
        );
    }
    expect(drift).toBeGreaterThan(1);
    expect(drift).toBeLessThan(15);
  });
});
