/**
 * Political procedure (section 8 acceptance tests 2 and 4, plus bills, elections, opposition).
 */
import { describe, expect, it } from 'vitest';
import {
  applyGovernment,
  blocPosition,
  brand,
  cloneJson,
  createEngine,
  foggedWhipCount,
  governmentParties,
  holdElection,
  processResolution,
  resolveVote,
  seatLegislators,
  tableConfidenceVote,
  validateState,
  whipCount,
  type Engine,
  type GameEvent,
  type Motion,
  type MotionId,
  type PartyId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, defaultSetup, loadContent } from '../src';

const content = loadContent();

function world(
  seed: number,
  constitutionId: string | null = null,
): { engine: Engine; state: WorldState } {
  const engine = createEngine(content, { allowDebug: true });
  return { engine, state: engine.init(defaultSetup(seed, { constitutionId })) };
}

function ownParty(s: WorldState): PartyId {
  return s.actors[s.player.actorId]!.partyId!;
}

/** Re-seat the chamber with a chosen distribution and government. */
function reseat(s: WorldState, seats: Record<PartyId, number>, gov: PartyId[]): void {
  for (const p of Object.keys(s.parties) as PartyId[]) s.parties[p]!.seats = seats[p] ?? 0;
  seatLegislators(s, content, {
    seats,
    votesPct: { ...seats },
    totalSeats: 300,
    turnout: 70,
    districtWinners: [],
  });
  const formateur = [...gov].sort((a, b) => (seats[b] ?? 0) - (seats[a] ?? 0))[0]!;
  applyGovernment(
    s,
    { formateur, members: [...gov].sort(), seats: gov.reduce((n, p) => n + (seats[p] ?? 0), 0) },
    s.tick,
    content,
  );
}

function others(s: WorldState): PartyId[] {
  return (Object.keys(s.parties) as PartyId[]).sort().filter((p) => p !== ownParty(s));
}

function motion(
  s: WorldState,
  kind: Motion['kind'],
  lines: Record<string, 'yes' | 'no' | 'free'>,
  successor: PartyId[] = [],
): Motion {
  return {
    id: brand<MotionId>(`motion:test-${kind}`),
    kind,
    chamber: s.institutions.legislature.chambers[0]!.id,
    position: null,
    billId: null,
    partyLines: lines as Record<PartyId, 'yes' | 'no' | 'free'>,
    threshold: { kind: 'absolute', fraction: null, of: 'members' },
    tiedToConfidence: false,
    publicSupport: 0,
    successor,
    tabledBy: successor[0] ?? 'government',
    tabledTick: s.tick,
    voteTick: s.tick,
  };
}

function advance(
  engine: Engine,
  s: WorldState,
  steps: number,
  events: GameEvent[] = [],
): WorldState {
  for (let i = 0; i < steps && s.phase !== 'GameOver'; i++) {
    const r = engine.dispatch(s, { t: 'AdvancePhase' });
    expect(r.errors).toEqual([]);
    events.push(...r.events);
    s = r.state;
  }
  return s;
}

function toPhase(
  engine: Engine,
  s: WorldState,
  phase: WorldState['phase'],
  events: GameEvent[] = [],
): WorldState {
  for (let i = 0; i < 12 && s.phase !== phase && s.phase !== 'GameOver'; i++)
    s = advance(engine, s, 1, events);
  return s;
}

describe('constructive no-confidence (section 8, test 2)', () => {
  it('fails when no successor wins a majority, even though a majority opposes the government', () => {
    const { state } = world(42, 'rhine_style');
    const s = cloneJson(state);
    const own = ownParty(s);
    const [o1, o2, o3, o4] = others(s) as [PartyId, PartyId, PartyId, PartyId];
    reseat(s, { [own]: 100, [o1]: 120, [o2]: 50, [o3]: 30, [o4]: 0 } as Record<PartyId, number>, [
      own,
    ]);
    expect(validateState(s)).toEqual([]);

    // A majority opposes the government: a simple motion backed by all of them would pass ...
    const simple = motion(s, 'noConfidence', {
      [own]: 'no',
      [o1]: 'yes',
      [o2]: 'yes',
      [o3]: 'yes',
      [o4]: 'yes',
    });
    expect(resolveVote(cloneJson(s), content, simple).record.passed).toBe(true);

    // ... but under constructive rules they must elect a successor, and only o1 (120) backs it.
    const lone = motion(
      s,
      'constructiveNoConfidence',
      { [own]: 'no', [o1]: 'yes', [o2]: 'no', [o3]: 'no', [o4]: 'no' },
      [o1],
    );
    const failed = cloneJson(s);
    failed.politics.motions.push(lone);
    const r1 = processResolution(failed, content);
    expect(r1.removed).toBeNull();
    const vote = r1.events.find((e) => e.kind === 'VoteHeld');
    if (vote?.kind !== 'VoteHeld') throw new Error('expected a vote');
    expect(vote.data.record.passed).toBe(false);
    expect(vote.data.record.tally.yes).toBeLessThan(151);
    expect(governmentParties(failed)).toEqual([own]);

    // With a successor coalition that holds a majority, the government is replaced.
    const coalition = [o1, o2, o3].sort();
    const strong = motion(
      s,
      'constructiveNoConfidence',
      { [own]: 'no', [o1]: 'yes', [o2]: 'yes', [o3]: 'yes', [o4]: 'no' },
      coalition,
    );
    const replaced = cloneJson(s);
    replaced.politics.motions.push(strong);
    const r2 = processResolution(replaced, content);
    expect(r2.removed).toBe('noConfidence');
    expect(governmentParties(replaced)).toEqual(coalition);
  });
});

describe('whip count and votes (section 8, test 4)', () => {
  it('previews identically without touching the RNG, and the vote draws once per legislator', () => {
    const { state } = buildWorld({ seed: 7 });
    const s = cloneJson(state);
    const m = tableConfidenceVote(s);
    const drawsBefore = JSON.stringify(s.rng);
    const a = whipCount(s, content, m);
    const b = whipCount(s, content, m);
    expect(b).toEqual(a);
    expect(JSON.stringify(s.rng)).toBe(drawsBefore);
    expect(a).toHaveLength(300);
    const before = s.rng.draws['votes'] ?? 0;
    const { record, rollCall } = resolveVote(s, content, m);
    expect((s.rng.draws['votes'] ?? 0) - before).toBe(300);
    expect(rollCall).toHaveLength(300);
    expect(record.tally.yes + record.tally.no + record.tally.abstain).toBe(300);
  });

  it('categorizes members, and fog hides positions in parties the player does not watch', () => {
    const { state } = buildWorld({ seed: 7 });
    const s = cloneJson(state);
    const m = tableConfidenceVote(s);
    for (const k of Object.keys(s.info.observation)) s.info.observation[k]!.level = 0;
    const fog = foggedWhipCount(s, content, m);
    const own = ownParty(s);
    expect(fog.counts.unknown).toBe(300 - s.parties[own]!.seats);
    expect(Object.values(fog.counts).reduce((x, y) => x + y, 0)).toBe(300);
    const govYes = whipCount(s, content, m).filter(
      (e) =>
        governmentParties(s).includes(e.partyId) &&
        (e.category === 'yes' || e.category === 'leanYes'),
    );
    expect(govYes.length).toBeGreaterThan(0);
  });
});

describe('bills through the procedure engine', () => {
  it('a bill near the government passes committee, debate, and the vote, and is enacted', () => {
    const { engine, state } = world(42);
    const pos = blocPosition(state, governmentParties(state));
    let s = engine.dispatch(state, {
      t: 'Debug',
      payload: { op: 'draftBill', title: 'Ordinary Reform Act', position: pos, publicSupport: 0.2 },
    }).state;
    const billId = s.laws.pipeline[0]!.id;
    s = toPhase(engine, s, 'Agenda');
    const proposed = engine.dispatch(s, { t: 'Propose', billId, action: 'introduce' });
    expect(proposed.errors).toEqual([]);
    s = proposed.state;
    const events: GameEvent[] = [];
    s = advance(engine, s, 30, events);
    const stages = events
      .filter((e) => e.kind === 'BillStageChanged')
      .map((e) => (e.kind === 'BillStageChanged' ? e.data.to : ''));
    expect(stages).toEqual(
      expect.arrayContaining(['Committee', 'Debate', 'ExecutiveAction', 'Enacted']),
    );
    expect(s.laws.enacted.some((b) => b.id === billId)).toBe(true);
    expect(events.some((e) => e.kind === 'VoteHeld')).toBe(true);
  });

  it('a bill nobody wants is killed; tied to confidence, its defeat brings the government down', () => {
    const { engine, state } = world(42);
    const extreme = { economic: -100, social: 100, national: -100, authority: 100 };
    let s = engine.dispatch(state, {
      t: 'Debug',
      payload: { op: 'draftBill', title: 'Unpopular Act', position: extreme, publicSupport: -0.8 },
    }).state;
    const billId = s.laws.pipeline[0]!.id;
    s = toPhase(engine, s, 'Agenda');
    s = engine.dispatch(s, { t: 'Propose', billId, action: 'introduce' }).state;
    s = engine.dispatch(s, { t: 'Propose', billId, action: 'tieToConfidence' }).state;
    const events: GameEvent[] = [];
    s = advance(engine, s, 30, events);
    expect(events.some((e) => e.kind === 'BillStageChanged' && e.data.to === 'Killed')).toBe(true);
    const fell = events.find((e) => e.kind === 'GovernmentFell');
    expect(fell?.kind === 'GovernmentFell' && fell.data.outcome).toBe('election'); // parliamentary republic: early election
    expect(events.some((e) => e.kind === 'ElectionHeld' && e.data.snap)).toBe(true);
  });

  it('rejects proposals during Resolution', () => {
    const { engine, state } = world(42);
    let s = engine.dispatch(state, {
      t: 'Debug',
      payload: {
        op: 'draftBill',
        title: 'Late Act',
        position: { economic: 0, social: 0, national: 0, authority: 0 },
      },
    }).state;
    s = toPhase(engine, s, 'Resolution');
    expect(
      engine.dispatch(s, { t: 'Propose', billId: s.laws.pipeline[0]!.id, action: 'introduce' })
        .errors[0]?.code,
    ).toBe('WrongPhase');
  });
});

describe('elections and early elections', () => {
  it('snap elections respect the cooldown and reset the electoral clock', () => {
    const { engine, state } = world(42);
    expect(
      engine.dispatch(state, { t: 'Debug', payload: { op: 'callSnapElection' } }).errors[0]
        ?.message,
    ).toMatch(/too soon/);
    let s = advance(engine, state, 5 * 4); // four cycles
    s = toPhase(engine, s, 'Agenda');
    const called = engine.dispatch(s, { t: 'Debug', payload: { op: 'callSnapElection' } });
    expect(called.errors).toEqual([]);
    const events: GameEvent[] = [];
    s = toPhase(engine, called.state, 'Election', events);
    const held = events.find((e) => e.kind === 'ElectionHeld');
    expect(held?.kind === 'ElectionHeld' && held.data.snap).toBe(true);
    if (s.phase !== 'GameOver') {
      expect(s.politics.nextElectionTick).toBe(s.tick + 16);
      expect(s.politics.term).toBe(2);
    }
  });

  it('a Rhine-style head of government cannot call an early election', () => {
    const { engine, state } = world(42, 'rhine_style');
    const s = advance(engine, state, 40);
    expect(
      engine.dispatch(s, { t: 'Debug', payload: { op: 'callSnapElection' } }).errors[0]?.message,
    ).toMatch(/does not let/);
  });

  it('losing the election ends the run: the player no longer forms the government', () => {
    const { state } = world(42);
    const s = cloneJson(state);
    s.parties[ownParty(s)]!.appeal = 0.001;
    const r = holdElection(s, content);
    expect(r.removed).toBe('removed');
    expect(validateState(s)).toEqual([]);
  });

  it('the engine ends the run with GameOver(removed) after a lost scheduled election', () => {
    const { engine, state } = world(42);
    const s0 = cloneJson(state);
    s0.parties[ownParty(s0)]!.appeal = 0.001;
    const s = advance(engine, s0, 100);
    expect(s.phase).toBe('GameOver');
    expect(s.gameOver?.cause).toBe('removed');
    expect(s.tick).toBe(16);
  });
});

describe('opposition behaviour', () => {
  it('tables no-confidence against a weak minority government, with a cycle of warning before the vote', () => {
    const { engine, state } = world(42);
    const s0 = cloneJson(state);
    const own = ownParty(s0);
    const [o1, o2, o3, o4] = others(s0) as [PartyId, PartyId, PartyId, PartyId];
    reseat(s0, { [own]: 110, [o1]: 90, [o2]: 50, [o3]: 30, [o4]: 20 } as Record<PartyId, number>, [
      own,
    ]);
    let s = toPhase(engine, s0, 'Negotiation');
    s = engine.dispatch(s, {
      t: 'Debug',
      payload: { op: 'set', path: 'society.approval', value: 20 },
    }).state;
    const events: GameEvent[] = [];
    s = toPhase(engine, s, 'Aftermath', events);
    const tabled = events.find((e) => e.kind === 'MotionTabled');
    expect(tabled?.kind).toBe('MotionTabled');
    const tabledTick = tabled!.tick;
    toPhase(engine, s, 'Resolution', events);
    const vote = events.find((e) => e.kind === 'VoteHeld');
    expect(vote).toBeDefined();
    expect(vote!.tick).toBeGreaterThan(tabledTick); // telegraphed at least one cycle ahead
  });
});
