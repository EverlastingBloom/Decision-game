/**
 * M10 slice 6a: summits and crisis diplomacy (section 13 mini-game). Opening a summit with the
 * diplomacy verb, the nation's acceptance against its reservation, counters, leverage, the weak-
 * coalition rule, threats and bluffs, agreements and their effects, crisis summits that open by
 * themselves, escalate, and lapse, and the summit command through the engine.
 */
import { describe, expect, it } from 'vitest';
import {
  applyDiplomacy,
  cloneJson,
  deserializeSave,
  Emitter,
  majorityMargin,
  nationIds,
  openSummit,
  planDiplomacy,
  serializeSave,
  STATE_VERSION,
  summitLeverage,
  summitMove,
  summitReservation,
  summitUpkeep,
  summitUtility,
  validateState,
  type GameEvent,
  type NationId,
  type Summit,
  type SummitOffer,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';

const content = loadContent();
const S = content.diplomacy.summits;

function world(seed: number): WorldState {
  return cloneJson(buildWorld({ seed }).state);
}

const byArchetype = (s: WorldState, a: string): NationId =>
  nationIds(s).find((id) => s.world.nations[id]?.archetype === a)!;

function summit(s: WorldState, n: NationId, crisis = false): Summit {
  const r = openSummit(s, content, n, crisis, null, null);
  if (typeof r === 'string') throw new Error(r);
  return r;
}

/** A move, with Attention topped up (tests make more moves than one cycle allows). */
function move(s: WorldState, sum: Summit, m: SummitOffer): void {
  s.player.attention = content.tunables.player.attentionMax;
  const e = summitMove(s, content, null, sum.id, m);
  if (e) throw new Error(e.message);
}

/** The live copy of a summit (moves replace arrays, not the summit object). */
const live = (s: WorldState, id: string): Summit => s.world.summits.find((x) => x.id === id)!;

/** The table that suits them best. */
const theirTable = (sum: Summit): { issue: string; position: number }[] =>
  sum.issues.map((i) => ({ issue: i.id, position: i.ideal }));
/** The table that suits you best (everything your way). */
const myTable = (sum: Summit): { issue: string; position: number }[] =>
  sum.issues.map((i) => ({ issue: i.id, position: i.id === 'basing' ? 0 : 1 }));

describe('opening a summit', () => {
  it('the diplomacy verb opens one; only one at a time with a nation', () => {
    const s = world(1);
    const n = byArchetype(s, 'regionalPower');
    const p = planDiplomacy(s, content, { kind: 'nation', id: n }, { act: 'summit' });
    if (typeof p === 'string') throw new Error(p);
    applyDiplomacy(s, content, p, 'success', 1);
    const sum = s.world.summits.find((x) => x.nation === n)!;
    expect(sum.status).toBe('open');
    expect(sum.crisis).toBe(false);
    expect(sum.maxRounds).toBe(S.maxRounds);
    expect(planDiplomacy(s, content, { kind: 'nation', id: n }, { act: 'summit' })).toMatch(
      /already open/,
    );
    expect(validateState(s)).toEqual([]);
  });

  it('sanctions are on the table only while they sanction you', () => {
    const s = world(2);
    const n = byArchetype(s, 'hegemon');
    expect(summit(s, n).issues.some((i) => i.id === 'sanctions')).toBe(false);
    const t = world(2);
    t.world.sanctions = [
      { id: 'x', target: 'player', by: [n], sinceTick: t.tick, liftedTick: null, player: false },
    ];
    expect(summit(t, n).issues.some((i) => i.id === 'sanctions')).toBe(true);
  });
});

describe('their side', () => {
  it('they accept the table that suits them, and counter one that does not', () => {
    const s = world(3);
    const n = byArchetype(s, 'regionalPower');
    const sum = summit(s, n);
    move(s, sum, { t: 'Package', items: myTable(sum) });
    const after = live(s, sum.id);
    expect(after.status).toBe('open');
    expect(after.counter).not.toBeNull();
    move(s, after, { t: 'Package', items: theirTable(after) });
    expect(live(s, sum.id).status).toBe('agreed');
  });

  it('accepting their counter moves the table their way', () => {
    const s = world(4);
    const sum = summit(s, byArchetype(s, 'regionalPower'));
    move(s, sum, { t: 'Package', items: myTable(sum) });
    const a = live(s, sum.id);
    const u0 = summitUtility(a, a.positions);
    const counter = { ...a.counter! };
    move(s, a, { t: 'Accept' });
    const b = live(s, sum.id);
    expect(summitUtility(b, counter)).toBeGreaterThan(u0);
  });

  it('leverage lowers their reservation: a stronger army, their dependence, a stronger ally', () => {
    const s = world(5);
    const n = s.world.nations[byArchetype(s, 'rival')]!;
    const l0 = summitLeverage(s, content, n).value;
    n.relationToPlayer.tradeDependence = 95;
    n.military.strength = 10;
    const l1 = summitLeverage(s, content, n).value;
    expect(l1).toBeGreaterThan(l0);
    const sum = summit(s, n.id);
    const r1 = summitReservation(s, content, sum).value;
    sum.leverage = -1;
    expect(summitReservation(s, content, sum).value).toBeGreaterThan(r1);
  });

  it('every summit ends within its rounds, whatever you do', () => {
    const moves = (sum: Summit, k: number): SummitOffer => {
      const i = sum.issues[k % sum.issues.length]!;
      return [
        { t: 'Offer', issue: i.id, position: i.binary ? k % 2 : (k % 5) / 4 },
        { t: 'Bluff' },
        { t: 'Threat' },
        { t: 'Package', items: myTable(sum) },
      ][k % 4] as SummitOffer;
    };
    for (let seed = 1; seed <= 20; seed++) {
      const s = world(seed);
      for (const n of nationIds(s)) {
        let sum = summit(s, n);
        for (let k = 0; k < 20 && sum.status === 'open'; k++) {
          move(s, sum, moves(sum, k + seed));
          sum = live(s, sum.id);
        }
        expect(sum.status).not.toBe('open');
        expect(sum.round).toBeLessThanOrEqual(sum.maxRounds);
      }
      expect(validateState(s)).toEqual([]);
    }
  });

  it('a leader with a thin majority cannot concede', () => {
    const s = world(6);
    const sum = summit(s, byArchetype(s, 'hegemon'));
    const issue = sum.issues[0]!.id;
    if (majorityMargin(s) >= S.weakMargin) {
      move(s, sum, { t: 'Concede', issue });
      expect(live(s, sum.id).round).toBe(1);
    }
    // Strip the government of its majority.
    for (const p of Object.values(s.parties)) if (p.inGovernment) p.seats = Math.floor(p.seats / 2);
    expect(majorityMargin(s)).toBeLessThan(S.weakMargin);
    const t = live(s, sum.id);
    if (t.status === 'open') {
      const e = summitMove(s, content, null, t.id, { t: 'Concede', issue });
      expect(e?.message).toMatch(/too thin/);
    }
  });

  it('a believed threat lowers their reservation; a failed one costs trust', () => {
    let lowered = 0;
    let cost = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = world(seed);
      const n = byArchetype(s, 'smallAlly');
      const sum = summit(s, n);
      const r0 = summitReservation(s, content, sum).value;
      const t0 = s.world.nations[n]!.relationToPlayer.trust;
      move(s, sum, { t: 'Threat' });
      const a = live(s, sum.id);
      if (a.pressure.threats > 0) {
        lowered += 1;
        expect(summitReservation(s, content, a).value).toBeLessThan(r0 + 1e-9);
      } else if (s.world.nations[n]!.relationToPlayer.trust < t0) cost += 1;
    }
    expect(lowered).toBeGreaterThan(0);
    expect(cost).toBeGreaterThan(0);
  });
});

describe('agreements', () => {
  it('an agreement cools the border, lifts sanctions, and gives you a photo-op', () => {
    const s = world(7);
    const n = byArchetype(s, 'hegemon');
    s.world.sanctions = [
      { id: 'x', target: 'player', by: [n], sinceTick: s.tick, liftedTick: null, player: false },
    ];
    s.nation.security.borderTension[n] = 40;
    const a0 = s.nation.society.approval;
    const sum = summit(s, n);
    sum.leverage = 1;
    sum.pressure.threats = 1;
    move(s, sum, { t: 'Package', items: myTable(sum) });
    expect(live(s, sum.id).status).toBe('agreed');
    expect(s.nation.security.borderTension[n]).toBeLessThan(40);
    expect(s.world.sanctions.some((x) => x.target === 'player' && x.liftedTick === null)).toBe(
      false,
    );
    expect(s.nation.society.approval).toBeGreaterThan(a0);
    expect(validateState(s)).toEqual([]);
  });

  it('granting bases at a summit signs a basing agreement for ratification', () => {
    const s = world(8);
    const n = byArchetype(s, 'hegemon');
    const sum = summit(s, n);
    expect(sum.issues.some((i) => i.id === 'basing')).toBe(true);
    move(s, sum, {
      t: 'Package',
      items: sum.issues.map((i) => ({ issue: i.id, position: i.id === 'basing' ? 1 : i.ideal })),
    });
    expect(live(s, sum.id).status).toBe('agreed');
    const t = Object.values(s.world.treaties).find(
      (x) => x.template === 'basing_agreement' && x.parties.includes(n),
    );
    expect(t?.status).toBe('signed');
    expect(s.laws.pipeline.some((b) => b.treaty === t?.id)).toBe(true);
  });

  it('walking out costs their trust', () => {
    const s = world(9);
    const n = byArchetype(s, 'rival');
    const t0 = s.world.nations[n]!.relationToPlayer.trust;
    move(s, summit(s, n), { t: 'WalkAway' });
    expect(s.world.nations[n]!.relationToPlayer.trust).toBeLessThan(t0);
  });
});

describe('crisis diplomacy', () => {
  const upkeep = (s: WorldState): GameEvent[] => {
    const em = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
    const root = em.emit('PhaseAdvanced', { from: 'Resolution', to: 'Aftermath' });
    summitUpkeep(s, content, em, root);
    s.tick += 1;
    return em.all();
  };

  it('a crisis summit opens by itself once, when escalation reaches its rung', () => {
    const s = world(10);
    const n = byArchetype(s, 'rival');
    s.nation.security.escalation[n] = S.crisis.opensAt;
    const ev = upkeep(s);
    expect(ev.filter((e) => e.kind === 'SummitOpened')).toHaveLength(1);
    const sum = s.world.summits.find((x) => x.nation === n)!;
    expect(sum.crisis).toBe(true);
    expect(sum.maxRounds).toBe(S.crisis.rounds);
    expect(sum.issues.map((i) => i.id).sort()).toEqual([...S.crisis.issues].sort());
    move(s, sum, { t: 'WalkAway' });
    // Still at the rung: no second crisis summit until it eases.
    expect(upkeep(s).some((e) => e.kind === 'SummitOpened')).toBe(false);
    s.nation.security.escalation[n] = 'none';
    upkeep(s);
    s.nation.security.escalation[n] = S.crisis.opensAt;
    expect(upkeep(s).filter((e) => e.kind === 'SummitOpened')).toHaveLength(1);
  });

  it('threats come later; each failed round raises border tension', () => {
    const s = world(11);
    const n = byArchetype(s, 'rival');
    const sum = summit(s, n, true);
    expect(summitMove(s, content, null, sum.id, { t: 'Threat' })?.message).toMatch(
      /not on the table/,
    );
    const b0 = s.nation.security.borderTension[n] ?? 0;
    move(s, sum, { t: 'Package', items: myTable(sum) });
    if (live(s, sum.id).status === 'open')
      expect(s.nation.security.borderTension[n]).toBeGreaterThan(b0);
  });

  it('a crisis left unanswered lapses at its deadline and hardens', () => {
    const s = world(12);
    const n = byArchetype(s, 'rival');
    const sum = summit(s, n, true);
    const b0 = s.nation.security.borderTension[n] ?? 0;
    const ev: GameEvent[] = [];
    for (let i = 0; i <= S.crisis.deadline + 1; i++) ev.push(...upkeep(s));
    expect(live(s, sum.id).status).toBe('lapsed');
    expect(ev.some((e) => e.kind === 'SummitConcluded')).toBe(true);
    expect(s.nation.security.borderTension[n]).toBeGreaterThan(b0);
  });
});

describe('through the engine', () => {
  it('summit moves happen in Negotiation, and show in the view', () => {
    const engine = testEngine({ shocks: false, sandbox: true });
    let s = world(13);
    const sum = summit(s, byArchetype(s, 'regionalPower'));
    const early = engine.dispatch(s, { t: 'SummitMove', summit: sum.id, move: { t: 'Bluff' } });
    if (s.phase !== 'Negotiation') expect(early.errors[0]?.code).toBe('WrongPhase');
    for (let i = 0; i < 12 && s.phase !== 'Negotiation'; i++)
      s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
    const r = engine.dispatch(s, {
      t: 'SummitMove',
      summit: sum.id,
      move: { t: 'Package', items: myTable(sum) },
    });
    expect(r.errors).toEqual([]);
    expect(r.events.some((e) => e.kind === 'SummitRound')).toBe(true);
    const v = engine.view(r.state, 'player').world.summits.find((x) => x.id === sum.id)!;
    expect(v.round).toBe(1);
    expect(JSON.stringify(v)).not.toContain('ideal');
  });
});

describe('saves', () => {
  it('migrates a v15 save to v16', () => {
    const s = world(14);
    const { summits: _s, crisisLatch: _c, ...w } = s.world;
    (s as unknown as { world: unknown }).world = w;
    s.version = 15;
    const { save } = deserializeSave(serializeSave(s, content.contentHash), {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    expect(save.state.world.summits).toEqual([]);
    expect(save.state.world.crisisLatch).toEqual([]);
    expect(validateState(save.state)).toEqual([]);
  });
});
