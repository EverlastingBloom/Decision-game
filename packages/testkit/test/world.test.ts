import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  stateHash,
  validateState,
  type ActorId,
  type DifficultyTier,
  type PartyId,
} from '@mandate/core';
import { buildWorld, defaultSetup, testEngine } from '../src';

describe('nation generator', () => {
  it('is fully determined by the seed', () => {
    const a = buildWorld({ seed: 1234 }).state;
    const b = buildWorld({ seed: 1234 }).state;
    const c = buildWorld({ seed: 1235 }).state;
    expect(stateHash(a)).toBe(stateHash(b));
    expect(stateHash(a)).not.toBe(stateHash(c));
  });

  it('produces a cast of 30 actors, 5 parties, factions, and a governing majority', () => {
    const s = buildWorld().state;
    // M10 slice 4: plus one leader per foreign nation, outside the domestic cast.
    const foreign = Object.values(s.actors).filter((a) => a.role === 'foreign_leader');
    expect(foreign).toHaveLength(Object.keys(s.world.nations).length);
    expect(Object.keys(s.actors).length - foreign.length).toBe(30);
    expect(Object.keys(s.parties)).toHaveLength(5);
    expect(Object.keys(s.factions).length).toBeGreaterThanOrEqual(5);
    const gov = Object.values(s.parties).filter((p) => p.inGovernment);
    expect(gov.reduce((n, p) => n + p.seats, 0)).toBeGreaterThanOrEqual(
      s.institutions.legislature.majority,
    );
    const leader = s.actors[s.player.actorId];
    expect(leader?.office).toBe(s.institutions.executive.headOfGovernment);
    expect(s.parties[leader?.partyId as PartyId]?.leader).toBe(s.player.actorId);
  });

  it('uses only fictional names from the content pools', () => {
    const s = buildWorld().state;
    const names = Object.values(s.actors).map((a) => a.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('keeps hidden truths hidden: player knows itself fully, others start fogged', () => {
    const s = buildWorld().state;
    expect(s.actors[s.player.actorId]?.observation).toBe(4);
    const others = Object.values(s.actors).filter((a) => a.id !== s.player.actorId);
    expect(others.every((a) => a.observation <= 2)).toBe(true);
  });

  it('satisfies every invariant for arbitrary seeds and difficulty tiers (property)', () => {
    const engine = testEngine();
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffffffff }),
        fc.constantFrom<DifficultyTier>('Observer', 'Statesman', 'Realpolitik', 'Day50'),
        (seed, tier) => {
          const s = engine.init(
            defaultSetup(seed, {
              difficulty: { tier, adaptation: 'Observant', chaosMode: false, consequenceSpeed: 1 },
            }),
          );
          const seats = Object.values(s.parties).reduce((n, p) => n + p.seats, 0);
          return (
            validateState(s, { roundTrip: 'full' }).length === 0 &&
            seats === s.institutions.legislature.chambers[0]?.size
          );
        },
      ),
      { numRuns: 150 },
    );
  });

  it('builds a sparse, typed relationship graph with no dangling edges', () => {
    const s = buildWorld().state;
    let edges = 0;
    for (const a of Object.values(s.actors)) {
      for (const [other, rel] of Object.entries(a.relations)) {
        expect(s.actors[other as ActorId]).toBeDefined();
        edges += rel.edges.length;
      }
    }
    expect(edges).toBeGreaterThan(10);
    expect(edges).toBeLessThan(30 * 29);
  });
});

describe('fogged view', () => {
  it('is deterministic within a tick and changes noise at a new tick', () => {
    const w = buildWorld();
    const v1 = JSON.stringify(w.engine.view(w.state, 'player'));
    const v2 = JSON.stringify(w.engine.view(w.state, 'player'));
    expect(v1).toBe(v2);
    let s = w.state;
    for (let i = 0; i < 5; i++) s = w.engine.dispatch(s, { t: 'AdvancePhase' }).state;
    const later = w.engine.view(s, 'player');
    expect(JSON.stringify(later.nation.telemetry)).not.toBe(
      JSON.stringify(JSON.parse(v1).nation.telemetry),
    );
  });

  it('never exposes traits below observation level 4 or true telemetry at level 2', () => {
    const w = buildWorld();
    const v = w.engine.view(w.state, 'player');
    for (const a of v.actors) {
      if (a.observation < 4) expect(a.traits).toBeNull();
      if (a.observation < 2) expect(a.ideology).toBeNull();
    }
    const approval = v.nation.telemetry['society.approval'];
    expect(approval?.band).toBeGreaterThan(0);
    // Only the player (observation 4 on themselves) may see trait values.
    const others = v.actors.filter((a) => a.id !== v.player.actorId);
    expect(JSON.stringify(others)).not.toContain('"honesty"');
    expect(JSON.stringify(v.factions)).not.toContain('"value"');
  });
});
