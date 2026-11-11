/**
 * Section 9 acceptance (M5): the Banzhaf golden fixture (test 1) and coalition formation on
 * seeded 6-party parliaments (test 2). Later slices add negotiation, compliance, and leaks.
 */
import { describe, expect, it } from 'vitest';
import {
  banzhafIndex,
  brand,
  crossesRedLine,
  detachedStream,
  enumerateFormations,
  leaderEgo,
  majorityOf,
  parsePolicyRedLine,
  powerRatio,
  presentFormations,
  type Party,
  type PartyId,
  type RedLine,
  validateState,
} from '@mandate/core';
import { buildWorld, loadContent } from '../src';

const content = loadContent();
const def = content.coalition.formation;

describe('Banzhaf power index (section 9, test 1)', () => {
  it('matches the golden fixture A=40 B=30 C=20 D=10, quota 51', () => {
    const [A, B, C, D] = ['A', 'B', 'C', 'D'].map((x) => brand<PartyId>(x)) as [
      PartyId,
      PartyId,
      PartyId,
      PartyId,
    ];
    const idx = banzhafIndex({ [A]: 40, [B]: 30, [C]: 20, [D]: 10 }, 51);
    expect(idx.swings).toEqual({ [A]: 5, [B]: 3, [C]: 3, [D]: 1 });
    expect(idx.totalSwings).toBe(12);
    expect(Number(idx.banzhaf[A]?.toFixed(3))).toBe(0.417);
    expect(Number(idx.banzhaf[B]?.toFixed(3))).toBe(0.25);
    expect(Number(idx.banzhaf[C]?.toFixed(3))).toBe(0.25);
    expect(Number(idx.banzhaf[D]?.toFixed(3))).toBe(0.083);
  });

  it('gives a dummy party zero power and spots a kingmaker', () => {
    const [A, B, K, Z] = ['A', 'B', 'K', 'Z'].map((x) => brand<PartyId>(x)) as [
      PartyId,
      PartyId,
      PartyId,
      PartyId,
    ];
    // A and B need K; Z (no seats) is never pivotal.
    const seats = { [A]: 48, [B]: 47, [K]: 5, [Z]: 0 };
    const idx = banzhafIndex(seats, 51);
    expect(idx.banzhaf[Z]).toBe(0);
    expect(idx.banzhaf[K]).toBeCloseTo(1 / 3, 10);
    expect(powerRatio(idx, seats)[K]).toBeGreaterThan(6);
  });
});

/** A seeded 6-party parliament with random seats, ideologies, and red lines of both kinds. */
function randomParliament(seed: number): { parties: Record<PartyId, Party>; majority: number } {
  const r = detachedStream(seed, 'coalition-test');
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => brand<PartyId>(`party:${x}`));
  const parties: Record<PartyId, Party> = {};
  let total = 0;
  for (const id of ids) {
    const seats = 5 + Math.floor(r.next() * 60);
    total += seats;
    const axis = (): number => Math.round(r.next() * 200 - 100);
    parties[id] = {
      id,
      name: id,
      leader: brand(''),
      ideology: { economic: axis(), social: axis(), national: axis(), authority: axis() },
      seats,
      voteShare: 0,
      funding: {},
      cohesion: 60,
      redLines: [],
      demands: [],
      inGovernment: false,
      short: id,
      color: 0,
      appeal: 1,
      salience: { economic: 1, social: 1, national: 1, authority: 1 },
      origin: { kind: 'founding', from: [], tick: 1 },
    };
  }
  for (const id of ids) {
    const lines: RedLine[] = [];
    for (const other of ids) {
      if (other !== id && r.next() < 0.2)
        lines.push({
          id: `partner_${other}`,
          labelKey: 'redline.partner',
          kind: 'partner',
          target: other,
          hidden: r.next() < 0.5,
        });
    }
    if (r.next() < 0.5)
      lines.push({
        id: 'policy',
        labelKey: 'redline.policy',
        kind: 'policy',
        target: `economic${r.next() < 0.5 ? '<' : '>'}${Math.round(r.next() * 100 - 50)}`,
        hidden: false,
      });
    const p = parties[id];
    if (p) p.redLines = lines;
  }
  return { parties, majority: majorityOf(total) };
}

describe('coalition formation (section 9, test 2)', () => {
  it('returns only majority sets and never pairs a party with one it refuses (300 seeds)', () => {
    let nonEmpty = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const { parties, majority } = randomParliament(seed);
      const ego: Record<PartyId, number> = {};
      const sets = enumerateFormations({ parties, ego, majority, def });
      if (sets.length > 0) nonEmpty += 1;
      for (const set of sets) {
        expect(set.seats).toBeGreaterThanOrEqual(majority);
        for (const a of set.members)
          for (const line of parties[a]?.redLines ?? []) {
            if (line.kind !== 'partner') continue;
            expect(set.members).not.toContain(line.target);
          }
      }
      // Completeness: every majority set without a partner veto is listed.
      const ids = (Object.keys(parties) as PartyId[]).sort();
      let expected = 0;
      for (let mask = 1; mask < 1 << ids.length; mask++) {
        const m = ids.filter((_, i) => (mask & (1 << i)) !== 0);
        const seats = m.reduce((n, p) => n + (parties[p]?.seats ?? 0), 0);
        const veto = m.some((a) =>
          (parties[a]?.redLines ?? []).some(
            (l) => l.kind === 'partner' && m.includes(l.target as PartyId),
          ),
        );
        if (seats >= majority && !veto) expected += 1;
      }
      expect(sets.length).toBe(expected);
    }
    expect(nonEmpty).toBeGreaterThan(250);
  });

  it('scores policy red-line conflicts, minimal winning, and connectedness as documented', () => {
    const { parties, majority } = randomParliament(7);
    const sets = enumerateFormations({ parties, ego: {}, majority, def });
    for (const s of sets) {
      const w = def.score;
      const expected =
        -s.spread * w.spread -
        s.conflicts.length * w.redLineConflict -
        s.egoConflicts * w.egoConflict +
        (s.minimalWinning ? w.minimalWinning : 0) +
        (s.connected ? w.connected : 0);
      expect(s.score).toBeCloseTo(expected, 10);
      for (const c of s.conflicts) {
        const line = parties[c.holder]?.redLines.find((l) => l.id === c.redLine);
        const partner = parties[c.partner];
        expect(line && partner && crossesRedLine(line, partner)).toBe(true);
      }
    }
    for (let i = 1; i < sets.length; i++)
      expect((sets[i - 1]?.score ?? 0) >= (sets[i]?.score ?? 0)).toBe(true);
  });

  it('parses policy red lines and rejects malformed ones', () => {
    expect(parsePolicyRedLine('economic<-30')).toEqual({ axis: 'economic', cmp: '<', value: -30 });
    expect(parsePolicyRedLine('authority>45')).toEqual({ axis: 'authority', cmp: '>', value: 45 });
    expect(parsePolicyRedLine('mood<3')).toBeNull();
  });

  it('a generated Valdoria world has red lines and presents feasible starting sets', () => {
    let hidden = 0;
    let partner = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { state: s } = buildWorld({ seed });
      const all = Object.values(s.parties).flatMap((p) => p.redLines);
      hidden += all.filter((l) => l.hidden).length;
      partner += all.filter((l) => l.kind === 'partner').length;
      const formateur = (Object.keys(s.parties) as PartyId[]).sort(
        (a, b) => (s.parties[b]?.seats ?? 0) - (s.parties[a]?.seats ?? 0),
      )[0];
      const shown = presentFormations({
        parties: s.parties,
        ego: leaderEgo(s),
        majority: s.institutions.legislature.majority,
        def,
        formateur: formateur ?? null,
      });
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.length).toBeLessThanOrEqual(def.present.max);
      for (const set of shown) expect(set.members).toContain(formateur);
    }
    expect(partner).toBeGreaterThan(0);
    expect(hidden).toBeGreaterThan(0);
  });

  it('is deterministic for the same input', () => {
    const { parties, majority } = randomParliament(42);
    const a = enumerateFormations({ parties, ego: {}, majority, def });
    const b = enumerateFormations({ parties, ego: {}, majority, def });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('coalition state invariants (state v5)', () => {
  it('a fresh world is valid and every party has credibility', () => {
    const { state: s } = buildWorld({ seed: 3 });
    expect(validateState(s)).toEqual([]);
    expect(Object.keys(s.coalitionSys.credibility).sort()).toEqual(Object.keys(s.parties).sort());
  });

  it('flags a formateur outside the coalition, stray trust, and a bad ladder step', () => {
    const { state: s } = buildWorld({ seed: 3 });
    const c = s.coalition;
    expect(c).not.toBeNull(); // seed 3 starts with a three-party coalition
    if (!c) return;
    const partner = c.members.find((m) => m !== c.formateur) as PartyId;
    c.formateur = brand<PartyId>('party:nobody');
    c.ladder[partner] = { step: 'sulking' as never, grievance: 150, since: 1, deadline: 3 };
    const v = validateState(s).filter((x) => x.invariant === 'coalition');
    const paths = v.map((x) => x.path);
    expect(paths).toContain('coalition.formateur');
    expect(paths).toContain(`coalition.ladder.${partner}.step`);
    expect(paths).toContain(`coalition.ladder.${partner}.grievance`);
    expect(paths).toContain(`coalition.ladder.${partner}.deadline`);
  });
});
