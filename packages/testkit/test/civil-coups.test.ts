/**
 * M10 slice 3b: the civil coup (mass uprising) and the soft coup (leadership spill), section 15.
 *
 * Uprising: mobilization grows from UP with the organizers as multipliers; the tipping points
 * (elite defections, economic paralysis, army refusal); the player's answers (repression through
 * the orders-refused check, dialogue, a called election, a concession); and the end, where the
 * leader falls only when mobilization x eliteSplit x paralysis crosses the threshold and the
 * order to clear the streets fails the refusal check.
 *
 * Spill: secret pledges among the caucus, a fogged count in the view, the counter-moves
 * (pre-emptive vote, buying the swing group, reshuffle, exposure, a snap election, expelling the
 * challenger), and the vote with its three endings.
 */
import { describe, expect, it } from 'vitest';
import {
  brand,
  caucusSeats,
  cloneJson,
  computeDerived,
  deserializeSave,
  eliteSplitOf,
  Emitter,
  organizerMultiplier,
  plantFlag,
  pledgeChances,
  scenarioUpkeep,
  serializeSave,
  spillHook,
  spillRecord,
  spillView,
  startScenario,
  STATE_VERSION,
  uprisingHook,
  uprisingRecord,
  validateState,
  type ActorId,
  type EventId,
  type FactionId,
  type GameEvent,
  type PartyId,
  type RegionId,
  type ScenarioInstance,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';

const content = loadContent();

function world(seed: number): WorldState {
  return cloneJson(buildWorld({ seed }).state);
}

/** One Aftermath's worth of scenario work (derived first, as the Briefing does). */
function cycle(s: WorldState): { events: GameEvent[]; removed: string | null } {
  const em = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
  const root = em.emit('PhaseAdvanced', { from: 'Resolution', to: 'Aftermath' });
  computeDerived(s, content, false);
  const r = scenarioUpkeep(s, content, em, root);
  s.tick += 1;
  return { events: em.all(), removed: r.removed };
}

/** Start a scenario and put it straight into a state, warned a cycle ago. */
function startIn(s: WorldState, def: string, state: string): ScenarioInstance {
  const sc = startScenario(s, content, null, null, def);
  if (!sc) throw new Error(`no ${def}`);
  sc.state = state;
  sc.stateSince = s.tick - 1;
  sc.warnings = 1;
  sc.lastWarningTick = s.tick - 1;
  return sc;
}

/** A successful player verb this cycle, as the verb pipeline records it. */
function did(s: WorldState, verb: string, targetKey: string): void {
  s.verbs.history.push({
    seq: 9000 + s.verbs.history.length,
    tick: s.tick,
    verb,
    actor: s.player.actorId,
    side: 'player',
    targetKey,
    tags: [],
    tier: 'success',
    fallback: false,
    event: brand<EventId>('ev:0'),
  });
}

const hook = (s: WorldState, inst: ScenarioInstance) => ({
  s,
  content,
  emitter: null,
  cause: null,
  inst,
});

function factionsOf(s: WorldState, kind: string): FactionId[] {
  return (Object.keys(s.factions) as FactionId[])
    .sort()
    .filter((f) => s.factions[f]?.kind === kind);
}

/** Make the elites turn (loyalty 0) or stay (loyalty 100). */
function elites(s: WorldState, loyalty: number): void {
  for (const f of Object.values(s.factions))
    if (content.politics.uprising.elite.kinds.includes(f.kind)) f.loyaltyToPlayer = loyalty;
}

// ---------------------------------------------------------------------------------------------
// The mass uprising
// ---------------------------------------------------------------------------------------------

describe('mass uprising: mobilization', () => {
  it('grows with unrest pressure, and faster with organizers behind it', () => {
    const run = (up: number, tension: number): number => {
      const s = world(3);
      for (const k of ['unions', 'students', 'church'])
        for (const f of factionsOf(s, k)) s.tension[f]!.value = tension;
      const sc = startIn(s, 'mass_uprising', 'Simmering');
      s.derived.up = up;
      uprisingHook(hook(s, sc));
      return uprisingRecord(s, content, sc).mobilization;
    };
    expect(run(45, 0)).toBeGreaterThan(run(35, 0));
    expect(run(35, 0)).toBeGreaterThan(run(25, 0));
    expect(run(40, 80)).toBeGreaterThan(run(40, 0));
    const s = world(3);
    for (const f of factionsOf(s, 'unions')) s.tension[f]!.value = 100;
    expect(organizerMultiplier(s, content)).toBeGreaterThan(1.5);
  });

  it('dialogue and a called election take the crowds off the streets', () => {
    const base = (): { s: WorldState; sc: ScenarioInstance } => {
      const s = world(4);
      const sc = startIn(s, 'mass_uprising', 'Organizing');
      uprisingRecord(s, content, sc).mobilization = 60;
      s.derived.up = 35;
      return { s, sc };
    };
    const quiet = base();
    uprisingHook(hook(quiet.s, quiet.sc));
    const talk = base();
    did(talk.s, 'negotiate', 'public:public');
    uprisingHook(hook(talk.s, talk.sc));
    const vote = base();
    vote.s.politics.snapPending = true;
    uprisingHook(hook(vote.s, vote.sc));
    const m = (x: { s: WorldState; sc: ScenarioInstance }): number =>
      uprisingRecord(x.s, content, x.sc).mobilization;
    expect(m(talk)).toBeLessThan(m(quiet) - content.politics.uprising.dialogue + 0.01);
    expect(m(vote)).toBeLessThan(m(quiet) - 15);
    // The election counts once.
    uprisingHook(hook(vote.s, vote.sc));
    expect(
      uprisingRecord(vote.s, content, vote.sc).marks.filter((k) => k === 'election'),
    ).toHaveLength(1);
  });

  it('a concession ends it in reform', () => {
    const s = world(5);
    startIn(s, 'mass_uprising', 'Mobilized');
    did(s, 'concede', 'public:public');
    cycle(s);
    expect(s.butterfly.scenarios.find((x) => x.def === 'mass_uprising')?.outcome).toBe('reform');
  });
});

describe('mass uprising: tipping points', () => {
  it('elite defections are the strength-weighted share of elites that turned', () => {
    const s = world(6);
    elites(s, 100);
    expect(eliteSplitOf(s, content)).toBe(0);
    elites(s, 0);
    // Partners still trust the government, so they hold some weight back.
    expect(eliteSplitOf(s, content)).toBeGreaterThan(0.6);
    const sc = startIn(s, 'mass_uprising', 'Mobilized');
    s.derived.up = 35;
    uprisingHook(hook(s, sc));
    expect(uprisingRecord(s, content, sc).marks).toContain('elite');
  });

  it('a general strike builds above the floor, costs growth, and recedes below it', () => {
    const s = world(7);
    const sc = startIn(s, 'mass_uprising', 'Mobilized');
    const rec = uprisingRecord(s, content, sc);
    const g0 = s.nation.econ.gdpGrowth;
    for (let i = 0; i < 8; i++) {
      rec.mobilization = 90;
      s.derived.up = 40;
      uprisingHook(hook(s, sc));
    }
    expect(rec.paralysis).toBeGreaterThanOrEqual(content.politics.uprising.tipping.paralysis);
    expect(rec.marks).toContain('paralysis');
    expect(s.nation.econ.gdpGrowth).toBeLessThan(g0);
    const p = rec.paralysis;
    rec.mobilization = 0;
    s.derived.up = 0;
    uprisingHook(hook(s, sc));
    expect(rec.paralysis).toBeLessThan(p);
  });
});

describe('mass uprising: the end', () => {
  /** An uprising in Tipping with every tipping point set; the army decides. */
  function tipped(
    seed: number,
    soldiers: number,
    trust: number,
  ): { s: WorldState; sc: ScenarioInstance } {
    const s = world(seed);
    elites(s, 0);
    s.nation.society.institutionalTrust = trust;
    s.nation.society.approval = trust;
    s.nation.society.corruption = 100 - trust;
    for (const b of Object.values(s.nation.military.branches)) {
      b.morale = soldiers;
      b.loyalty['player'] = soldiers;
    }
    const sc = startIn(s, 'mass_uprising', 'Tipping');
    const rec = uprisingRecord(s, content, sc);
    rec.mobilization = 100;
    rec.paralysis = 1;
    return { s, sc };
  }

  it('the leader falls only when the army refuses to clear the streets', () => {
    const ends = new Map<string, number>();
    let removed = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { s, sc } = tipped(seed, 5, 5);
      const r = cycle(s);
      const end = s.butterfly.scenarios.find((x) => x.id === sc.id)?.outcome ?? 'running';
      ends.set(end, (ends.get(end) ?? 0) + 1);
      if (end === 'regime_change') {
        expect(r.removed).toBe('uprising');
        expect(s.politics.uprising?.refusedShare).toBeGreaterThanOrEqual(
          content.politics.uprising.clearing.regimeChange,
        );
        expect(r.events.some((e) => e.kind === 'StreetsCleared')).toBe(true);
        removed += 1;
      }
    }
    expect(removed).toBeGreaterThan(20);
  });

  it('a loyal army clears the streets: a crackdown, police violence, and a legitimacy bill', () => {
    let crackdowns = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { s, sc } = tipped(seed, 100, 95);
      const r = cycle(s);
      expect(r.removed).toBeNull();
      if (s.butterfly.scenarios.find((x) => x.id === sc.id)?.outcome !== 'crackdown') continue;
      crackdowns += 1;
      expect(s.flags.byKey['police_violence']).toBeDefined();
    }
    expect(crackdowns).toBeGreaterThan(20);
  });

  it('between the two, the army splits: every ending shows up across seeds', () => {
    const ends = new Set<string>();
    for (let seed = 1; seed <= 80; seed++) {
      const { s, sc } = tipped(seed, 45, 45);
      cycle(s);
      ends.add(s.butterfly.scenarios.find((x) => x.id === sc.id)?.outcome ?? 'running');
    }
    expect(ends).toContain('civil_war');
    expect(ends).toContain('crackdown');
    expect(ends).toContain('regime_change');
  });

  it('without the elite split and the strike, the same refusing army cannot bring the leader down', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { s, sc } = tipped(seed, 5, 5);
      elites(s, 100);
      if (s.coalition) for (const p of s.coalition.members) s.coalition.trust[p] = 100;
      const r = cycle(s);
      expect(r.removed).toBeNull();
      expect(s.butterfly.scenarios.find((x) => x.id === sc.id)?.state).not.toBe('RegimeChange');
    }
  });

  it('the clearing waits a cycle after the warning that the streets are lost', () => {
    const { s, sc } = tipped(2, 5, 5);
    sc.stateSince = s.tick;
    const r = cycle(s);
    expect(r.removed).toBeNull();
    expect(s.politics.uprising?.refusedShare).toBeNull();
  });
});

describe('mass uprising: repression', () => {
  /** Send troops against the crowds through the engine; returns the record after Resolution. */
  function repress(seed: number, soldiers: number, legit: number): WorldState | null {
    const engine = testEngine({ shocks: false, sandbox: true });
    let s = world(seed);
    for (let i = 0; i < 12 && s.phase !== 'Agenda'; i++)
      s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
    s = cloneJson(s);
    const sc = startIn(s, 'mass_uprising', 'Mobilized');
    uprisingRecord(s, content, sc).mobilization = 70;
    s.nation.society.institutionalTrust = legit;
    s.nation.society.approval = legit;
    s.nation.society.corruption = 100 - legit;
    computeDerived(s, content, false);
    for (const b of Object.values(s.nation.military.branches)) {
      b.morale = soldiers;
      b.loyalty['player'] = soldiers;
    }
    s.player.capitals.military = s.player.capitalCaps.military;
    s.player.capital = s.player.capitalCap;
    // A calm region: with an uprising running, the crowds are there anyway.
    const region = (Object.keys(s.nation.society.regions) as RegionId[]).sort()[0]!;
    s.nation.society.regions[region]!.unrest = 0;
    const r = engine.dispatch(s, {
      t: 'ApplyVerb',
      verb: brand<VerbId>('mission'),
      actor: { kind: 'player' },
      target: { kind: 'region', id: region },
      params: { mission: 'internal_security' },
    });
    if (r.errors.length > 0) return null;
    let st = r.state;
    for (let i = 0; i < 12 && st.phase !== 'Aftermath'; i++)
      st = engine.dispatch(st, { t: 'AdvancePhase' }).state;
    return st;
  }

  it('an obeyed order thins the crowds and leaves police violence; a refused one feeds them', () => {
    let obeyed = 0;
    let refused = 0;
    for (let seed = 1; seed <= 30 && (obeyed === 0 || refused === 0); seed++) {
      const loyal = repress(seed, 100, 90);
      const u1 = loyal?.politics.uprising;
      if (u1 && u1.repressions > 0 && !u1.armyRefused) {
        expect(u1.mobilization).toBeLessThan(70);
        expect(loyal!.flags.byKey['police_violence']).toBeDefined();
        expect(validateState(loyal!)).toEqual([]);
        obeyed += 1;
      }
      const mutinous = repress(seed, 5, 5);
      const u2 = mutinous?.politics.uprising;
      if (u2 && u2.repressions > 0 && u2.armyRefused) {
        expect(u2.mobilization).toBeGreaterThan(70);
        refused += 1;
      }
    }
    expect(obeyed).toBeGreaterThan(0);
    expect(refused).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
// The leadership spill
// ---------------------------------------------------------------------------------------------

function spillWorld(seed: number, approval: number): { s: WorldState; sc: ScenarioInstance } {
  const s = world(seed);
  s.nation.society.approval = approval;
  const sc = startIn(s, 'leadership_spill', 'Plotting');
  return { s, sc };
}

function pledged(s: WorldState, side: 'for' | 'against'): number {
  return Object.values(s.politics.spill?.pledges ?? {}).filter((v) => v === side).length;
}

/** Pledge a share of the caucus to the challenger, the least trusting first. */
function pledge(s: WorldState, sc: ScenarioInstance, share: number): void {
  const rec = spillRecord(s, sc);
  const seats = caucusSeats(s, rec);
  rec.caucus = seats.length;
  for (const l of seats.slice(0, Math.round(share * seats.length)))
    rec.pledges = { ...rec.pledges, [l]: 'for' };
}

describe('leadership spill: pledges', () => {
  it('casts a challenger from your own party, and your party', () => {
    const { s, sc } = spillWorld(1, 30);
    const own = s.actors[s.player.actorId]!.partyId;
    expect(sc.roles['party']).toBe(own);
    const ch = s.actors[sc.roles['challenger'] as ActorId]!;
    expect(ch.partyId).toBe(own);
    expect(ch.id).not.toBe(s.player.actorId);
  });

  it('collects pledges in secret, more when approval and trust are low', () => {
    const count = (approval: number, trust: number): number => {
      let n = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const { s, sc } = spillWorld(seed, approval);
        for (const l of Object.values(s.legislators)) l.trust = trust;
        spillHook(hook(s, sc));
        spillHook(hook(s, sc));
        n += pledged(s, 'for');
      }
      return n;
    };
    expect(count(20, 30)).toBeGreaterThan(count(45, 70));
    const { s, sc } = spillWorld(2, 25);
    const rec = spillRecord(s, sc);
    const l = caucusSeats(s, rec)[0]!;
    const low = pledgeChances(s, content, rec, l, 'Plotting');
    const murmur = pledgeChances(s, content, rec, l, 'Murmurs');
    expect(murmur.pFor).toBeLessThan(low.pFor);
  });

  it('shows a fogged count that holds the truth, narrower the better you know the challenger', () => {
    const { s, sc } = spillWorld(3, 25);
    pledge(s, sc, 0.3);
    const ch = s.actors[sc.roles['challenger'] as ActorId]!;
    const truth = pledged(s, 'for');
    const width = (obs: 0 | 4): number => {
      ch.observation = obs;
      const v = spillView(s, content)!;
      expect(v.pledgesFor[0]).toBeLessThanOrEqual(truth);
      expect(v.pledgesFor[1]).toBeGreaterThanOrEqual(truth);
      return v.pledgesFor[1] - v.pledgesFor[0];
    };
    expect(width(4)).toBeLessThan(width(0));
    // Through the engine view.
    const engine = testEngine({ shocks: false });
    expect(engine.view(s, 'player').crises.spill?.challenger).toBe(ch.id);
  });
});

describe('leadership spill: the vote', () => {
  it('a challenger with the numbers replaces you and ends the run', () => {
    const { s, sc } = spillWorld(4, 25);
    sc.state = 'Challenge';
    pledge(s, sc, 0.7);
    const r = cycle(s);
    expect(s.butterfly.scenarios.find((x) => x.id === sc.id)?.outcome).toBe('replaced');
    expect(r.removed).toBe('spill');
    expect(r.events.some((e) => e.kind === 'SpillVoteHeld')).toBe(true);
  });

  it('a popular leader survives a thin challenge', () => {
    const { s, sc } = spillWorld(5, 60);
    sc.state = 'Challenge';
    for (const l of Object.values(s.legislators)) l.trust = 80;
    const r = cycle(s);
    expect(r.removed).toBeNull();
    expect(s.butterfly.scenarios.find((x) => x.id === sc.id)?.outcome).toBe('survived');
  });

  it('a beaten challenger with enough pledges walks out and splits the party', () => {
    let splits = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { s, sc } = spillWorld(seed, 70);
      sc.state = 'Challenge';
      for (const l of Object.values(s.legislators)) l.trust = 90;
      pledge(s, sc, 0.35);
      const parties = Object.keys(s.parties).length;
      const r = cycle(s);
      expect(r.removed).toBeNull();
      if (s.butterfly.scenarios.find((x) => x.id === sc.id)?.outcome !== 'split') continue;
      splits += 1;
      expect(Object.keys(s.parties).length).toBe(parties + 1);
      const ch = s.actors[sc.roles['challenger'] as ActorId]!;
      expect(ch.partyId).not.toBe(sc.roles['party']);
      expect(s.parties[ch.partyId as PartyId]?.leader).toBe(ch.id);
      expect(validateState(s)).toEqual([]);
    }
    expect(splits).toBeGreaterThan(0);
  });

  it('the vote waits a cycle after the resignations that warn of it', () => {
    const { s, sc } = spillWorld(6, 25);
    sc.state = 'Challenge';
    sc.stateSince = s.tick;
    pledge(s, sc, 0.7);
    expect(cycle(s).removed).toBeNull();
    expect(s.politics.spill?.vote).toBeNull();
  });
});

describe('leadership spill: counter-moves', () => {
  it('a confidence vote you call yourself comes early and leans your way', () => {
    let survived = 0;
    let tries = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { s, sc } = spillWorld(seed, 35);
      sc.state = 'Murmurs';
      pledge(s, sc, 0.1);
      did(s, 'summon', `party:${sc.roles['party']}`);
      cycle(s);
      expect(s.politics.spill?.vote?.preempted).toBe(true);
      tries += 1;
      if (s.butterfly.scenarios.find((x) => x.id === sc.id)?.outcome === 'survived') survived += 1;
    }
    expect(survived / tries).toBeGreaterThan(0.6);
  });

  it('buying off the swing group turns the most venal members', () => {
    const { s, sc } = spillWorld(7, 30);
    pledge(s, sc, 0.3);
    const before = pledged(s, 'for');
    did(s, 'reward', `party:${sc.roles['party']}`);
    spillHook(hook(s, sc));
    const rec = spillRecord(s, sc);
    expect(rec.moves.some((m) => m.move === 'swing' && m.changed > 0)).toBe(true);
    expect(pledged(s, 'against')).toBeGreaterThanOrEqual(
      Math.round(content.politics.spill.moves.swing * rec.caucus),
    );
    expect(pledged(s, 'for')).toBeLessThanOrEqual(before + rec.caucus);
  });

  it('exposing the challenger and a reshuffle cost them pledges', () => {
    for (const move of ['leak', 'dismiss'] as const) {
      const { s, sc } = spillWorld(8, 30);
      pledge(s, sc, 0.5);
      const before = pledged(s, 'for');
      did(s, move, move === 'leak' ? `actor:${sc.roles['challenger']}` : 'actor:nobody');
      // No new pledges this cycle, so only the move shows.
      const rec = spillRecord(s, sc);
      for (const l of caucusSeats(s, rec))
        if (rec.pledges[l] === undefined) rec.pledges = { ...rec.pledges, [l]: 'against' };
      spillHook(hook(s, sc));
      expect(pledged(s, 'for'), move).toBeLessThan(before);
    }
  });

  it('a snap election closes ranks: pledges go and the plot steps back', () => {
    const { s, sc } = spillWorld(9, 30);
    sc.state = 'Challenge';
    pledge(s, sc, 0.5);
    const before = pledged(s, 'for');
    s.politics.snapPending = true;
    cycle(s);
    expect(s.butterfly.scenarios.find((x) => x.id === sc.id)?.state).toBe('Murmurs');
    expect(pledged(s, 'for')).toBeLessThan(before);
  });

  it('an expelled challenger walks out with a large following, or alone', () => {
    const run = (share: number): string | null => {
      const { s, sc } = spillWorld(10, 30);
      pledge(s, sc, share);
      const ch = s.actors[sc.roles['challenger'] as ActorId]!;
      const other = (Object.keys(s.parties) as PartyId[]).sort().find((p) => p !== ch.partyId)!;
      ch.partyId = other;
      cycle(s);
      return s.butterfly.scenarios.find((x) => x.id === sc.id)?.outcome ?? null;
    };
    expect(run(0.05)).toBe('survived');
    expect(run(0.5)).toBe('split');
  });

  it('sharing power with the challenger ends the murmurs', () => {
    const { s, sc } = spillWorld(11, 30);
    sc.state = 'Murmurs';
    did(s, 'reward', `actor:${sc.roles['challenger']}`);
    cycle(s);
    expect(s.butterfly.scenarios.find((x) => x.id === sc.id)?.outcome).toBe('survived');
  });
});

describe('the scenarios start', () => {
  it('a spill threat on the quota ladder names the leadership spill', () => {
    expect(content.difficulty.quotas.ladder.spillScenario).toBe('leadership_spill');
    const s = world(12);
    plantFlag(
      s.flags,
      {
        key: 'scenario_request:leadership_spill',
        subjects: [],
        strength: 1,
        visible: false,
        ttl: null,
        halfLife: null,
        source: null,
      },
      s.tick,
      content.tunables.flags.replantGain,
    );
    cycle(s);
    expect(s.butterfly.scenarios.some((x) => x.def === 'leadership_spill')).toBe(true);
  });

  it('the uprising starts under high unrest pressure and not in calm', () => {
    const triggered = (calm: boolean): number => {
      let n = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const s = world(seed);
        s.nation.society.unrest = calm ? 10 : 80;
        s.nation.society.approval = calm ? 70 : 10;
        s.nation.society.gini = calm ? 25 : 60;
        for (const r of Object.values(s.nation.society.regions)) r.unrest = calm ? 10 : 90;
        s.nation.econ.inflation = calm ? 2 : 12;
        for (let i = 0; i < 4; i++) cycle(s);
        if (s.butterfly.scenarios.some((x) => x.def === 'mass_uprising')) n += 1;
      }
      return n;
    };
    expect(triggered(true)).toBe(0);
    expect(triggered(false)).toBeGreaterThan(0);
  });
});

describe('saves', () => {
  it('migrates a v12 save to v13', () => {
    const s = world(13);
    const pol = s.politics as unknown as Record<string, unknown>;
    delete pol['uprising'];
    delete pol['spill'];
    s.version = 12;
    const { save } = deserializeSave(serializeSave(s, content.contentHash), {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    expect(save.state.politics.uprising).toBeNull();
    expect(save.state.politics.spill).toBeNull();
    expect(validateState(save.state)).toEqual([]);
  });

  it('a running uprising and spill survive a save round trip', () => {
    const s = world(14);
    const u = startIn(s, 'mass_uprising', 'Organizing');
    uprisingRecord(s, content, u);
    const sp = startIn(s, 'leadership_spill', 'Plotting');
    pledge(s, sp, 0.2);
    const { save } = deserializeSave(serializeSave(s, content.contentHash), {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.state.politics).toEqual(s.politics);
    expect(validateState(save.state)).toEqual([]);
  });
});
