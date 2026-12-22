/**
 * M10 slice 4: the world AI (section 13). The world update loop (economies, world shocks, the
 * goal engine, sanction packages, relations, fog), contagion, the player's visible acts (folding
 * under sanctions, bloc defection), and section 13 acceptance tests 1 and 3.
 */
import { describe, expect, it } from 'vitest';
import {
  chooseIntent,
  cloneJson,
  computeDerived,
  deserializeSave,
  Emitter,
  FOREIGN_LEADER_ROLE,
  getFlag,
  plantFlag,
  rngStream,
  runElection,
  foreignAfterVerb,
  foreignMoneyFlag,
  foreignUpkeep,
  nationIds,
  sanctionersOf,
  scoreActions,
  serializeSave,
  STATE_VERSION,
  validateState,
  type GameEvent,
  type NationId,
  type PartyId,
  type QueuedVerb,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';

const content = loadContent();

function world(seed: number): WorldState {
  return cloneJson(buildWorld({ seed }).state);
}

/** One world update (Aftermath's step), then the next tick. */
function cycle(s: WorldState): GameEvent[] {
  const em = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
  const root = em.emit('PhaseAdvanced', { from: 'Resolution', to: 'Aftermath' });
  foreignUpkeep(s, content, em, root);
  s.tick += 1;
  return em.all();
}

const byArchetype = (s: WorldState, a: string): NationId =>
  nationIds(s).find((id) => s.world.nations[id]?.archetype === a)!;

/** A resolved player verb on a nation, as the resolution step hands it over. */
function playerVerb(s: WorldState, verb: string, nation: NationId): QueuedVerb {
  return {
    seq: 1,
    verb,
    actor: s.player.actorId,
    target: { kind: 'nation', id: nation },
    params: {},
    priority: 0,
    queuedTick: s.tick,
    source: 'player',
    side: 'player',
    planId: null,
    stepId: null,
    checkAdjust: [],
    capitalSpent: 0,
    causedBy: null,
  };
}

const HOSTILE = new Set(content.foreign.actions.filter((a) => a.hostile).map((a) => a.id));
const PROBES = new Set(content.foreign.actions.filter((a) => a.probe).map((a) => a.id));

describe('the world at the start', () => {
  it('every nation has a leader actor, goals, relations with every other nation, and a status', () => {
    const s = world(1);
    for (const id of nationIds(s)) {
      const n = s.world.nations[id]!;
      const leader = s.actors[n.leader];
      expect(leader?.role).toBe(FOREIGN_LEADER_ROLE);
      expect(leader?.partyId).toBeNull();
      expect(n.goals.length).toBeGreaterThan(0);
      expect(Object.keys(n.relations).sort()).toEqual(nationIds(s).filter((o) => o !== id));
      expect(n.status).toBe('stable');
    }
    expect(s.world.blocs.some((b) => b.player)).toBe(true);
    expect(validateState(s)).toEqual([]);
  });

  it('foreign leaders never act in the domestic actor loop', () => {
    const s = world(2);
    for (const id of nationIds(s)) {
      const leader = s.actors[s.world.nations[id]!.leader]!;
      expect(chooseIntent(s, content, leader)).toBeNull();
    }
  });

  it('the hegemon distrusts its rival from the start', () => {
    const s = world(3);
    const heg = s.world.nations[byArchetype(s, 'hegemon')]!;
    expect(heg.relations[byArchetype(s, 'rival')]!.trust).toBeLessThan(
      content.foreign.targeting.rivalTrustBelow,
    );
  });
});

describe('section 13 acceptance test 1', () => {
  it('for a fixed seed, 100 cycles bring at least one world-level shock and no impossible state', () => {
    const s = world(2);
    const kinds = new Set<string>();
    for (let i = 0; i < 100; i++) {
      for (const e of cycle(s)) if (e.kind === 'WorldShock') kinds.add(String(e.data.kind));
      if (i % 10 === 9) expect(validateState(s), `cycle ${i}`).toEqual([]);
    }
    expect(s.world.shocks.length).toBeGreaterThan(0);
    expect(kinds.size).toBeGreaterThan(0);
    for (const id of nationIds(s)) expect(s.world.nations[id]!.econ.gdp).toBeGreaterThan(0);
  });

  it('most seeds see a world shock in 100 cycles; none breaks an invariant', () => {
    let shocked = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const s = world(seed);
      for (let i = 0; i < 100; i++) cycle(s);
      if (s.world.shocks.length > 0) shocked += 1;
      expect(validateState(s), `seed ${seed}`).toEqual([]);
    }
    expect(shocked).toBeGreaterThanOrEqual(6);
  });

  it('a global recession starts when the three largest economies all contract', () => {
    const s = world(4);
    for (const id of nationIds(s)) s.world.nations[id]!.econ.trend = -6;
    s.world.demandCycle = -20;
    s.nation.econ.gdpGrowth = -2;
    s.nation.econ.gdp = 10_000; // the player is among the largest
    for (let i = 0; i < 6 && !s.world.shocks.some((x) => x.kind === 'recession'); i++) cycle(s);
    expect(s.world.shocks.some((x) => x.kind === 'recession')).toBe(true);
    expect(s.nation.econ.shocks.some((x) => x.shockId === 'global_recession')).toBe(true);
  });

  it("a commodity producer's instability swings commodity prices", () => {
    const s = world(5);
    const producer = nationIds(s).find(
      (id) =>
        s.world.nations[id]!.econ.commodityExposure >=
        content.foreign.shocks.commodity.exposureAbove,
    )!;
    expect(producer).toBeDefined();
    s.world.nations[producer]!.domesticStability = 5;
    for (let i = 0; i < 3 && !s.world.shocks.some((x) => x.kind === 'commodity'); i++) cycle(s);
    expect(s.world.shocks.some((x) => x.kind === 'commodity')).toBe(true);
    expect(s.nation.econ.shocks.some((x) => x.shockId === 'commodity_swing')).toBe(true);
  });
});

describe('section 13 acceptance test 3', () => {
  it('a hegemon penalizes bloc defection within 2 cycles in at least 80% of seeded trials', () => {
    let punished = 0;
    let unprovoked = 0;
    const trials = 100;
    for (let seed = 1; seed <= trials; seed++) {
      const run = (defect: boolean): boolean => {
        const s = world(seed);
        const heg = byArchetype(s, 'hegemon');
        const rival = byArchetype(s, 'rival');
        if (defect)
          foreignAfterVerb(s, content, playerVerb(s, 'negotiate', rival), 'success', null, null);
        if (defect) expect(s.world.defections.length).toBe(1);
        const from = s.tick;
        for (let i = 0; i < 2; i++) cycle(s);
        return s.world.log.some(
          (a) =>
            a.nation === heg && a.target === 'player' && HOSTILE.has(a.action) && a.tick >= from,
        );
      };
      if (run(true)) punished += 1;
      if (run(false)) unprovoked += 1;
    }
    expect(punished / trials).toBeGreaterThanOrEqual(0.8);
    expect(unprovoked / trials).toBeLessThan(0.2);
  });

  it('a rival probes more after the player folds to sanctions (300 runs)', () => {
    let after = 0;
    let before = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const count = (fold: boolean): number => {
        const s = world(seed);
        const heg = byArchetype(s, 'hegemon');
        const rival = byArchetype(s, 'rival');
        // The hegemon sanctions you; you fold (or not).
        s.world.sanctions = [
          {
            id: 'sanctions:player:1',
            target: 'player',
            by: [heg],
            sinceTick: s.tick,
            liftedTick: null,
            player: false,
          },
        ];
        if (fold)
          foreignAfterVerb(s, content, playerVerb(s, 'concede', heg), 'success', null, null);
        else s.world.sanctions = [];
        for (let i = 0; i < 4; i++) cycle(s);
        return s.world.log.filter(
          (a) => a.nation === rival && a.target === 'player' && PROBES.has(a.action),
        ).length;
      };
      after += count(true);
      before += count(false);
    }
    expect(after).toBeGreaterThan(before * 1.15);
  });
});

describe('the player in the world', () => {
  it('folding lifts the sanctions and every nation sees weaker resolve', () => {
    const s = world(6);
    const heg = byArchetype(s, 'hegemon');
    s.world.sanctions = [
      {
        id: 'sanctions:player:1',
        target: 'player',
        by: [heg],
        sinceTick: s.tick,
        liftedTick: null,
        player: false,
      },
    ];
    const before = nationIds(s).map((id) => s.world.nations[id]!.beliefs.resolve);
    foreignAfterVerb(s, content, playerVerb(s, 'concede', heg), 'success', null, null);
    expect(sanctionersOf(s, 'player')).toEqual([]);
    expect(s.world.folds).toHaveLength(1);
    nationIds(s).forEach((id, i) =>
      expect(s.world.nations[id]!.beliefs.resolve).toBeLessThan(before[i]!),
    );
  });

  it('sanctions on you drag demand for your exports, and the economy feels it', () => {
    const s = world(7);
    const heg = byArchetype(s, 'hegemon');
    s.world.sanctions = [
      {
        id: 'sanctions:player:1',
        target: 'player',
        by: [heg],
        sinceTick: s.tick,
        liftedTick: null,
        player: false,
      },
    ];
    cycle(s);
    expect(s.world.demandDrag).toBeGreaterThan(0);
  });

  it('a hostile act leaves a grudge and a hostile view of you', () => {
    const s = world(8);
    const rival = byArchetype(s, 'rival');
    const n = s.world.nations[rival]!;
    const h = n.beliefs.hostility;
    foreignAfterVerb(s, content, playerVerb(s, 'pressure', rival), 'success', null, null);
    expect(n.beliefs.hostility).toBeGreaterThan(h);
    expect(n.grudges.some((g) => g.against === 'player')).toBe(true);
  });

  it('acting against your own bloc is a defection too', () => {
    const s = world(9);
    const ally = byArchetype(s, 'smallAlly');
    foreignAfterVerb(s, content, playerVerb(s, 'mission', ally), 'failure', null, null);
    expect(s.world.defections).toHaveLength(1);
  });

  it('nations act on what they believe: low resolve makes the rival probe', () => {
    const s = world(10);
    const n = s.world.nations[byArchetype(s, 'rival')]!;
    const probeU = (): number =>
      Math.max(
        ...scoreActions(s, content, n)
          .filter((o) => o.target === 'player' && PROBES.has(o.action))
          .map((o) => o.utility),
      );
    n.beliefs.resolve = 80;
    const firm = probeU();
    n.beliefs.resolve = 20;
    expect(probeU()).toBeGreaterThan(firm);
  });
});

describe('contagion', () => {
  it("a neighbour's civil war sends refugees and raises border tension", () => {
    const s = world(11);
    const id = nationIds(s).find((x) => s.world.nations[x]!.distance === 1)!;
    const n = s.world.nations[id]!;
    n.status = 'civilWar';
    n.statusSince = s.tick;
    const t = s.nation.security.borderTension[id] ?? 0;
    cycle(s);
    expect(s.flags.byKey['refugee_flow']).toBeDefined();
    expect(s.nation.security.borderTension[id] ?? 0).toBeGreaterThan(t - 1e-9);
  });

  it("a regional ally's coup is a precedent that raises your CRI", () => {
    let found = false;
    for (let seed = 1; seed <= 40 && !found; seed++) {
      const s = world(seed);
      const ally = byArchetype(s, 'smallAlly');
      computeDerived(s, content, false);
      const cri = s.derived.cri;
      s.world.nations[ally]!.domesticStability = 0;
      const old = s.world.nations[ally]!.leader;
      for (let i = 0; i < 4 && !s.flags.byKey['regional_coup_precedent']; i++) cycle(s);
      if (!s.flags.byKey['regional_coup_precedent']) continue;
      found = true;
      expect(s.world.nations[ally]!.leader).not.toBe(old);
      expect(s.actors[old]?.status).toBe('exiled');
      computeDerived(s, content, false);
      expect(s.derived.cri).toBeGreaterThan(cri);
      expect(validateState(s)).toEqual([]);
    }
    expect(found).toBe(true);
  });
});

describe('foreign money (D-137)', () => {
  it('pays for the opposition as a flag that fades, never as lasting appeal', () => {
    const s = cloneJson(buildWorld({ seed: 3, templateId: 'sarvenia' }).state);
    const appeal = (): number[] =>
      Object.keys(s.parties)
        .sort()
        .map((p) => s.parties[p as PartyId]!.appeal);
    const before = appeal();
    let funded: PartyId | null = null;
    for (let i = 0; i < 60; i++) {
      cycle(s);
      funded ??=
        (Object.keys(s.parties) as PartyId[]).find((p) => getFlag(s.flags, foreignMoneyFlag(p))) ??
        null;
    }
    expect(s.world.log.some((a) => a.action === 'fund_party')).toBe(true);
    expect(funded).not.toBeNull();
    // It used to compound: +5% appeal for good, every time, with nothing the player could do.
    expect(appeal()).toEqual(before);
  });

  it('wins the funded party votes while it lasts', () => {
    const s = cloneJson(buildWorld({ seed: 3, templateId: 'sarvenia' }).state);
    const p = (Object.keys(s.parties) as PartyId[])
      .sort()
      .find((x) => !s.parties[x]!.inGovernment)!;
    const share = (): number =>
      runElection(s, content, rngStream(s.rng, 'elections').fork('test'), true).votesPct[p]!;
    const base = share();
    plantFlag(
      s.flags,
      {
        key: foreignMoneyFlag(p),
        subjects: [p],
        strength: 1,
        visible: false,
        ttl: null,
        halfLife: 6,
        source: null,
      },
      s.tick,
      0.5,
    );
    expect(share()).toBeGreaterThan(base);
    expect(share()).toBeLessThan(base * 1.35);
  });
});

describe('fog', () => {
  it('covert acts reach the view only when seen; public ones always do', () => {
    let hidden = 0;
    for (let seed = 1; seed <= 15; seed++) {
      const s = world(seed);
      for (let i = 0; i < 30; i++) cycle(s);
      const covert = new Set(content.foreign.actions.filter((a) => a.covert > 0).map((a) => a.id));
      const public_ = s.world.log.filter((a) => !covert.has(a.action));
      expect(public_.every((a) => a.seen)).toBe(true);
      const v = testEngine({ shocks: false }).view(s, 'player').world;
      const unseen = s.world.log.filter((a) => !a.seen);
      hidden += unseen.length;
      for (const u of unseen)
        expect(
          v.recent.some((r) => r.tick === u.tick && r.nation === u.nation && r.action === u.action),
        ).toBe(false);
    }
    expect(hidden).toBeGreaterThan(0);
  });

  it('trust and tension need an observation level', () => {
    const s = world(12);
    for (const id of nationIds(s)) s.info.observation[`nation:${id}`]!.level = 0;
    const v = testEngine({ shocks: false }).view(s, 'player').world;
    expect(v.nations.every((n) => n.trust === null && n.tension === null)).toBe(true);
    expect(v.nations.every((n) => n.status !== '')).toBe(true);
  });
});

describe('through the engine', () => {
  it('the world runs every Aftermath, and a run stays valid', () => {
    const engine = testEngine({ shocks: true, sandbox: true });
    let s = world(13);
    const t0 = s.tick;
    for (let i = 0; i < 80 && s.tick < t0 + 6; i++)
      s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
    expect(s.world.log.length).toBeGreaterThan(0);
    expect(validateState(s)).toEqual([]);
  });
});

/** A copy of a record without some keys (no dynamic delete). */
function drop(r: object, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k)));
}

describe('saves', () => {
  it('migrates a v13 save to v14, seeding the world AI', () => {
    const s = world(14);
    const raw = s as unknown as Record<string, unknown> & { world: Record<string, unknown> };
    const leaders = nationIds(s).map((id) => String(s.world.nations[id]!.leader));
    raw['actors'] = drop(s.actors, leaders);
    const nations: Record<string, unknown> = {};
    for (const id of nationIds(s)) {
      const n = s.world.nations[id]!;
      const lite = drop(n, [
        'leader',
        'goals',
        'relations',
        'intel',
        'status',
        'statusSince',
        'beliefs',
        'grudges',
      ]);
      nations[id] = { ...lite, econ: drop(n.econ, ['trend']) };
    }
    raw.world = drop({ ...s.world, nations }, [
      'demandCycle',
      'demandDrag',
      'drags',
      'blocs',
      'sanctions',
      'shocks',
      'shockCooldowns',
      'log',
      'defections',
      'folds',
      'foreignBacking',
    ]);
    s.version = 13;
    const { save } = deserializeSave(serializeSave(s, content), {
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    for (const id of nationIds(save.state)) {
      const n = save.state.world.nations[id]!;
      expect(save.state.actors[n.leader]?.role).toBe(FOREIGN_LEADER_ROLE);
      expect(n.goals.length).toBeGreaterThan(0);
    }
    expect(save.state.world.blocs.length).toBeGreaterThan(0);
    expect(validateState(save.state)).toEqual([]);
  });
});
