/**
 * M10 slice 5: diplomacy and treaties (section 13). The diplomacy verb on nation targets,
 * treaties as data (clauses, tests, breaches, expiry), ratification through the legislature,
 * secret annexes, defense-pact triggers and obligations, and section 13 acceptance tests 2 and 4.
 */
import { describe, expect, it } from 'vitest';
import {
  applyDiplomacy,
  brand,
  cloneJson,
  deserializeSave,
  diplomacyOdds,
  Emitter,
  foreignAfterVerb,
  foreignUpkeep,
  nationIds,
  planDiplomacy,
  serializeSave,
  signTreaty,
  STATE_VERSION,
  treatyUpkeep,
  validateState,
  type DiplomacyPlan,
  type Engine,
  type GameEvent,
  type NationId,
  type QueuedVerb,
  type Treaty,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';

const content = loadContent();

function world(seed: number): WorldState {
  return cloneJson(buildWorld({ seed }).state);
}

const byArchetype = (s: WorldState, a: string): NationId =>
  nationIds(s).find((id) => s.world.nations[id]?.archetype === a)!;

/** One world update (Aftermath's step), then the next tick. */
function cycle(s: WorldState): GameEvent[] {
  const em = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
  const root = em.emit('PhaseAdvanced', { from: 'Resolution', to: 'Aftermath' });
  foreignUpkeep(s, content, em, root);
  s.tick += 1;
  return em.all();
}

/** Only the treaty step (no nation acts), then the next tick. */
function treatyCycle(s: WorldState): GameEvent[] {
  const em = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
  const root = em.emit('PhaseAdvanced', { from: 'Resolution', to: 'Aftermath' });
  treatyUpkeep(s, content, [], em, root);
  s.tick += 1;
  return em.all();
}

function playerVerb(s: WorldState, verb: string, nation: NationId, params = {}): QueuedVerb {
  return {
    seq: 1,
    verb,
    actor: s.player.actorId,
    target: { kind: 'nation', id: nation },
    params,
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

function plan(s: WorldState, nation: NationId, params: Record<string, string>): DiplomacyPlan {
  const p = planDiplomacy(s, content, { kind: 'nation', id: nation }, params);
  if (typeof p === 'string') throw new Error(p);
  return p;
}

function sign(
  s: WorldState,
  template: string,
  nation: NationId,
  annex: string | null = null,
): Treaty {
  const t = signTreaty(s, content, {
    template,
    parties: [nation],
    player: true,
    annex,
    key: `test:${s.tick}`,
  });
  if (typeof t === 'string') throw new Error(t);
  return t;
}

function advance(
  engine: Engine,
  s: WorldState,
  cycles: number,
  until?: (s: WorldState) => boolean,
) {
  let st = s;
  const events: GameEvent[] = [];
  const end = st.tick + cycles;
  for (let i = 0; i < cycles * 12 && st.tick < end; i++) {
    const r = engine.dispatch(st, { t: 'AdvancePhase' });
    events.push(...r.events);
    st = r.state;
    if (until?.(st)) break;
  }
  return { s: st, events };
}

const concord = (s: WorldState): Treaty =>
  Object.values(s.world.treaties).find((t) => t.template === 'defense_pact' && t.player)!;

describe('the treaties the world starts with', () => {
  it("the Concord's defense pact binds you, the Concord, and Morvane, in force from the start", () => {
    const s = world(1);
    const t = concord(s);
    expect(t.status).toBe('inForce');
    expect(t.kind).toBe('defense');
    expect(t.parties).toEqual(['nation:aurelian_concord', 'nation:morvane']);
    expect(t.clauses.some((c) => c.trigger === 'attack')).toBe(true);
    expect(
      s.world.nations[brand<NationId>('nation:morvane')]!.relations[
        brand<NationId>('nation:aurelian_concord')
      ]!.defensePact,
    ).toBe(true);
    expect(nationIds(s).every((id) => s.world.nations[id]!.embassy)).toBe(true);
    expect(validateState(s)).toEqual([]);
  });
});

describe('the diplomacy verb', () => {
  it('refuses acts it cannot do, before anything is paid', () => {
    const s = world(2);
    const n = byArchetype(s, 'rival');
    const t = { kind: 'nation' as const, id: n };
    expect((planDiplomacy(s, content, t, {}) as DiplomacyPlan).act.id).toBe(
      content.diplomacy.defaultAct,
    );
    expect(planDiplomacy(s, content, t, { act: 3 })).toMatch(/needs an act/);
    expect(planDiplomacy(s, content, t, { act: 'moon_landing' })).toMatch(/unknown/);
    expect(planDiplomacy(s, content, t, { act: 'open_embassy' })).toMatch(/already open/);
    expect(planDiplomacy(s, content, t, { act: 'lift_sanctions' })).toMatch(/do not sanction/);
    expect(planDiplomacy(s, content, t, { act: 'propose_treaty' })).toMatch(/needs a treaty/);
    expect(planDiplomacy(s, content, t, { act: 'propose_treaty', treaty: 'x' })).toMatch(/unknown/);
    const ally = byArchetype(s, 'smallAlly');
    expect(
      planDiplomacy(
        s,
        content,
        { kind: 'nation', id: ally },
        {
          act: 'propose_treaty',
          treaty: 'defense_pact',
        },
      ),
    ).toMatch(/already signed/);
    const engine = testEngine({ shocks: false, sandbox: true });
    let st = s;
    for (let i = 0; i < 12 && st.phase !== 'Agenda'; i++)
      st = engine.dispatch(st, { t: 'AdvancePhase' }).state;
    const r = engine.dispatch(st, {
      t: 'ApplyVerb',
      verb: brand<VerbId>('diplomacy'),
      actor: { kind: 'player' },
      target: t,
      params: { act: 'moon_landing' },
    });
    expect(r.errors[0]?.code).toBe('InvalidPayload');
    expect(r.state).toBe(st);
  });

  it('goodwill, interests, and annexes move the odds; below their minimum trust they will not sign', () => {
    const s = world(3);
    const n = byArchetype(s, 'regionalPower');
    const nat = s.world.nations[n]!;
    const p = (): number =>
      diplomacyOdds(s, content, plan(s, n, { act: 'propose_treaty', treaty: 'trade_pact' })).base;
    nat.relationToPlayer.trust = 80;
    const warm = p();
    nat.relationToPlayer.trust = 50;
    const cool = p();
    expect(warm).toBeGreaterThan(cool);
    const withAnnex = diplomacyOdds(
      s,
      content,
      plan(s, n, { act: 'propose_treaty', treaty: 'trade_pact', annex: 'arms_deal' }),
    ).base;
    expect(withAnnex).toBeGreaterThan(cool);
    nat.relationToPlayer.trust = 10;
    expect(p()).toBe(1);
  });

  it('through the engine: a proposal resolves and, signed, sends a ratification bill', () => {
    const engine = testEngine({ shocks: false, sandbox: true });
    let signed = 0;
    for (let seed = 1; seed <= 6 && signed === 0; seed++) {
      let s = world(seed);
      const n = byArchetype(s, 'regionalPower');
      s.world.nations[n]!.relationToPlayer.trust = 95;
      for (let i = 0; i < 12 && s.phase !== 'Agenda'; i++)
        s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
      const r = engine.dispatch(s, {
        t: 'ApplyVerb',
        verb: brand<VerbId>('diplomacy'),
        actor: { kind: 'player' },
        target: { kind: 'nation', id: n },
        params: { act: 'propose_treaty', treaty: 'trade_pact' },
      });
      expect(r.errors).toEqual([]);
      const out = advance(engine, r.state, 1);
      expect(out.events.some((e) => e.kind === 'DiplomacyResolved')).toBe(true);
      const ev = out.events.find((e) => e.kind === 'TreatySigned');
      if (!ev) continue;
      signed += 1;
      const t = out.s.world.treaties[ev.data.treaty as never] as Treaty;
      expect(t.parties).toEqual([n]);
      const bill = out.s.laws.pipeline.find((b) => b.treaty === t.id);
      expect(bill?.tags).toContain('treaty');
      expect(validateState(out.s)).toEqual([]);
    }
    expect(signed).toBeGreaterThan(0);
  });
});

describe('section 13 acceptance test 4', () => {
  it('ratification fails without the threshold, and the log carries the vote tally', () => {
    const engine = testEngine({ shocks: false, sandbox: true });
    const govShare = (st: WorldState): number =>
      Object.values(st.parties)
        .filter((p) => p.inGovernment)
        .reduce((x, p) => x + p.seats, 0) / (st.institutions.legislature.chambers[0]?.size ?? 1);
    // A seed whose government has less than two thirds of the seats (most do).
    let seed = 4;
    while (govShare(world(seed)) >= 0.6667) seed += 1;
    const s = world(seed);
    const n = byArchetype(s, 'hegemon');
    // Bases on your soil need two thirds of all members; the government has less.
    const t = sign(s, 'basing_agreement', n);
    expect(t.status).toBe('signed');
    expect(t.ratification).toEqual({
      required: true,
      threshold: { kind: 'fraction', fraction: 0.6667, of: 'members' },
    });
    const govSeats = Object.values(s.parties)
      .filter((p) => p.inGovernment)
      .reduce((x, p) => x + p.seats, 0);
    const members = s.institutions.legislature.chambers[0]?.size ?? 0;
    expect(govSeats).toBeLessThan(members * 0.6667);
    // The opposition will not back it: the bill sits far from every party outside government.
    const bill = s.laws.pipeline.find((b) => b.treaty === t.id)!;
    const gov = Object.values(s.parties).find((p) => p.inGovernment)!;
    bill.position = {
      economic: gov.ideology.economic >= 0 ? 100 : -100,
      social: gov.ideology.social >= 0 ? 100 : -100,
      national: gov.ideology.national >= 0 ? 100 : -100,
      authority: gov.ideology.authority >= 0 ? 100 : -100,
    };
    const trust0 = s.world.nations[n]!.relationToPlayer.trust;
    const out = advance(engine, s, 8, (st) => st.world.treaties[t.id]?.status !== 'signed');
    const after = out.s.world.treaties[t.id]!;
    expect(after.status).toBe('rejected');
    const rej = out.events.find((e) => e.kind === 'TreatyRejected');
    expect(rej).toBeDefined();
    const tally = rej!.data.tally as { yes: number; no: number; abstain: number };
    expect(tally.yes + tally.no + tally.abstain).toBeGreaterThan(0);
    expect(tally.yes).toBeLessThan(members * 0.6667);
    expect(rej!.data.threshold).toEqual({ kind: 'fraction', fraction: 0.6667, of: 'members' });
    // The same tally as the vote itself.
    const vote = out.events.filter((e) => e.kind === 'VoteHeld').pop();
    expect((vote!.data as { record: { tally: unknown; passed: boolean } }).record.tally).toEqual(
      tally,
    );
    expect(out.s.laws.pipeline.some((b) => b.treaty === t.id)).toBe(false);
    expect(out.s.world.nations[n]!.relationToPlayer.trust).toBeLessThan(trust0 + 5);
    expect(validateState(out.s)).toEqual([]);
  });

  it('a treaty the government can carry is ratified and comes into force', () => {
    const engine = testEngine({ shocks: false, sandbox: true });
    const s = world(5);
    const n = byArchetype(s, 'regionalPower');
    const t = sign(s, 'trade_pact', n);
    const out = advance(engine, s, 8, (st) => st.world.treaties[t.id]?.status !== 'signed');
    expect(out.s.world.treaties[t.id]!.status).toBe('inForce');
    expect(out.events.some((e) => e.kind === 'TreatyRatified')).toBe(true);
    expect(out.s.world.treaties[t.id]!.vote?.passed).toBe(true);
    expect(validateState(out.s)).toEqual([]);
  });

  it('a pact that needs no ratification is in force at once', () => {
    const s = world(6);
    const t = sign(s, 'non_aggression', byArchetype(s, 'rival'));
    expect(t.status).toBe('inForce');
    expect(s.laws.pipeline.some((b) => b.treaty === t.id)).toBe(false);
  });
});

describe('section 13 acceptance test 2', () => {
  it('a defense-pact trigger fires exactly once when its condition is met, obliging the other parties', () => {
    const s = world(7);
    const t = concord(s);
    const rival = byArchetype(s, 'rival');
    expect(t.parties).not.toContain(rival);
    s.nation.security.escalation[rival] = 'limitedWar';
    const events = [...treatyCycle(s), ...treatyCycle(s), ...treatyCycle(s)];
    const fired = events.filter((e) => e.kind === 'PactTriggered');
    expect(fired).toHaveLength(1);
    expect(fired[0]!.data).toEqual({ treaty: t.id, aggressor: rival, victim: 'player' });
    const obs = s.world.obligations.filter((o) => o.treaty === t.id);
    expect(obs.map((o) => o.party).sort()).toEqual([...t.parties].sort());
    expect(obs.every((o) => o.aggressor === rival && o.victim === 'player')).toBe(true);
    expect(obs.every((o) => o.status === 'honoured' || o.status === 'broken')).toBe(true);
    expect(
      events.filter((e) => e.kind === 'PactHonoured' || e.kind === 'PactAbandoned'),
    ).toHaveLength(t.parties.length);
    // The incident ends; a new attack is a new incident.
    s.nation.security.escalation[rival] = 'none';
    expect(treatyCycle(s).some((e) => e.kind === 'PactTriggered')).toBe(false);
    s.nation.security.escalation[rival] = 'fullWar';
    expect(treatyCycle(s).filter((e) => e.kind === 'PactTriggered')).toHaveLength(1);
    expect(validateState(s)).toEqual([]);
  });

  it('an attack on a partner obliges you (and the other partner), and you have a few cycles to act', () => {
    const s = world(8);
    const rival = byArchetype(s, 'rival');
    const morvane = brand<NationId>('nation:morvane');
    s.world.nations[rival]!.relations[morvane]!.tension = 90;
    const ev = treatyCycle(s);
    const fired = ev.filter((e) => e.kind === 'PactTriggered');
    expect(fired).toHaveLength(1);
    expect(fired[0]!.data).toMatchObject({ aggressor: rival, victim: morvane });
    const mine = s.world.obligations.find((o) => o.party === 'player');
    expect(mine?.status).toBe('open');
    expect(mine?.victim).toBe(morvane);
    expect(s.world.obligations.map((o) => o.party).sort()).toEqual(
      ['nation:aurelian_concord', 'player'].sort(),
    );
    expect(ev.some((e) => e.kind === 'ObligationIncurred')).toBe(true);
    // Acting against the aggressor honours it.
    const honoured = cloneJson(s);
    foreignAfterVerb(
      honoured,
      content,
      playerVerb(honoured, 'diplomacy', rival, { act: 'show_of_force' }),
      'success',
      null,
      null,
    );
    expect(honoured.world.obligations.find((o) => o.party === 'player')?.status).toBe('honoured');
    // Doing nothing breaks it once it is due.
    const trust0 = s.world.nations[morvane]!.relationToPlayer.trust;
    const rel0 = s.world.nations[rival]!.beliefs.reliability;
    const later: GameEvent[] = [];
    for (let i = 0; i < content.diplomacy.pacts.playerDue + 2; i++) later.push(...treatyCycle(s));
    expect(s.world.obligations.find((o) => o.party === 'player')?.status).toBe('broken');
    expect(later.some((e) => e.kind === 'ObligationBroken')).toBe(true);
    expect(s.world.nations[morvane]!.relationToPlayer.trust).toBeLessThan(trust0);
    expect(s.world.nations[rival]!.beliefs.reliability).toBeLessThan(rel0);
    expect(concord(s).breaches).toBe(1);
    expect(validateState(s)).toEqual([]);
  });

  it('in seeded trials, allies honour a pact more often when they trust you', () => {
    const honoured = (trust: number): number => {
      let n = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const s = world(seed);
        for (const p of concord(s).parties) s.world.nations[p]!.relationToPlayer.trust = trust;
        s.nation.security.escalation[byArchetype(s, 'rival')] = 'limitedWar';
        treatyCycle(s);
        n += s.world.obligations.filter((o) => o.status === 'honoured').length;
      }
      return n;
    };
    expect(honoured(90)).toBeGreaterThan(honoured(20));
  });
});

describe('clauses', () => {
  it('your acts against a partner breach the clauses that forbid them; enough breaches break it', () => {
    const s = world(9);
    const n = byArchetype(s, 'regionalPower');
    const t = signTreaty(s, content, {
      template: 'trade_pact',
      parties: [n],
      player: true,
      annex: null,
      key: 'x',
      inForce: true,
    }) as Treaty;
    const trust0 = s.world.nations[n]!.relationToPlayer.trust;
    foreignAfterVerb(
      s,
      content,
      playerVerb(s, 'diplomacy', n, { act: 'tariffs' }),
      'success',
      null,
      null,
    );
    expect(t.breaches).toBe(1);
    expect(s.world.nations[n]!.relationToPlayer.trust).toBeLessThan(trust0);
    expect(s.world.nations[n]!.grudges.some((g) => g.against === 'player')).toBe(true);
    foreignAfterVerb(
      s,
      content,
      playerVerb(s, 'diplomacy', n, { act: 'sanction' }),
      'success',
      null,
      null,
    );
    expect(t.status).toBe('broken');
  });

  it('a clause test that fails is a breach, once per fall', () => {
    const s = world(10);
    const t = signTreaty(s, content, {
      template: 'trade_pact',
      parties: [byArchetype(s, 'regionalPower')],
      player: true,
      annex: null,
      key: 'x',
      inForce: true,
    }) as Treaty;
    s.nation.econ.inflation = 25;
    const ev = [...treatyCycle(s), ...treatyCycle(s)];
    expect(ev.filter((e) => e.kind === 'TreatyBreached')).toHaveLength(1);
    expect(t.clauses.find((c) => c.id === 'stable_prices')?.status).toBe('breached');
    s.nation.econ.inflation = 3;
    treatyCycle(s);
    expect(t.clauses.find((c) => c.id === 'stable_prices')?.status).toBe('active');
  });

  it('a treaty expires on time', () => {
    const s = world(11);
    const t = sign(s, 'non_aggression', byArchetype(s, 'rival'));
    const exp = t.expiryTick!;
    expect(exp).toBe(
      s.tick + content.diplomacy.treaties.find((x) => x.id === 'non_aggression')!.expiry!,
    );
    s.tick = exp;
    expect(treatyCycle(s).some((e) => e.kind === 'TreatyExpired')).toBe(true);
    expect(t.status).toBe('expired');
  });

  it('a trade pact in force adds export demand', () => {
    const a = world(12);
    const b = cloneJson(a);
    signTreaty(b, content, {
      template: 'trade_pact',
      parties: [byArchetype(b, 'regionalPower')],
      player: true,
      annex: null,
      key: 'x',
      inForce: true,
    });
    cycle(a);
    cycle(b);
    expect(b.world.demandDrag).toBeLessThan(a.world.demandDrag);
  });
});

describe('secret annexes', () => {
  it('an annex is a secret about you, held by you and the partner; rivals with spies learn it', () => {
    const s = world(13);
    const n = byArchetype(s, 'hegemon');
    const t = sign(s, 'trade_pact', n, 'arms_deal');
    expect(t.secretAnnexes.map((c) => c.id)).toEqual(['arms_deal']);
    const sec = s.info.secrets.find((x) => x.id === t.secretId)!;
    expect(sec.about).toContain(s.player.actorId);
    expect(sec.holders).toContain(s.player.actorId);
    expect(sec.holders).toContain(s.world.nations[n]!.leader);
    // Bring it into force, and let a rival with deep penetration find out.
    t.status = 'inForce';
    t.inForceTick = s.tick;
    t.billId = null;
    s.laws.pipeline = s.laws.pipeline.filter((b) => b.treaty !== t.id);
    const rival = s.world.nations[byArchetype(s, 'rival')]!;
    rival.intel.penetrationOfPlayer = 100;
    for (let i = 0; i < 30 && !sec.holders.includes(rival.leader); i++) treatyCycle(s);
    expect(sec.holders).toContain(rival.leader);
    const v = testEngine({ shocks: false }).view(s, 'player').world;
    expect(v.treaties.find((x) => x.id === t.id)?.annex).toBe('arms_deal');
    expect(validateState(s)).toEqual([]);
  });

  it('a partial success signs the treaty without the annex', () => {
    const s = world(14);
    const n = byArchetype(s, 'hegemon');
    const p = plan(s, n, { act: 'propose_treaty', treaty: 'trade_pact', annex: 'basing_rights' });
    const r = applyDiplomacy(s, content, p, 'partial', 7);
    const t = s.world.treaties[r.signed!.treaty as never] as Treaty;
    expect(t.annex).toBeNull();
    expect(t.secretId).toBeNull();
  });
});

describe('the rest of the toolbox', () => {
  it('your sanctions hurt their economy and their trust; lifting them ends the regime', () => {
    const a = world(15);
    const b = cloneJson(a);
    const n = byArchetype(b, 'rival');
    const trust0 = b.world.nations[n]!.relationToPlayer.trust;
    applyDiplomacy(b, content, plan(b, n, { act: 'sanction' }), 'success', 1);
    expect(b.world.sanctions.some((x) => x.target === n && x.player && x.liftedTick === null)).toBe(
      true,
    );
    expect(b.world.nations[n]!.relationToPlayer.trust).toBeLessThan(trust0);
    for (let i = 0; i < 4; i++) {
      cycle(a);
      cycle(b);
    }
    expect(b.world.nations[n]!.econ.growth).toBeLessThan(a.world.nations[n]!.econ.growth);
    applyDiplomacy(b, content, plan(b, n, { act: 'lift_sanctions' }), 'success', 2);
    expect(b.world.sanctions.some((x) => x.target === n && x.liftedTick === null)).toBe(false);
  });

  it('recalling an ambassador closes the embassy; it can be reopened', () => {
    const s = world(16);
    const n = byArchetype(s, 'rival');
    applyDiplomacy(s, content, plan(s, n, { act: 'recall_ambassador' }), 'success', 1);
    expect(s.world.nations[n]!.embassy).toBe(false);
    expect(plan(s, n, { act: 'open_embassy' }).act.id).toBe('open_embassy');
    applyDiplomacy(s, content, plan(s, n, { act: 'open_embassy' }), 'success', 2);
    expect(s.world.nations[n]!.embassy).toBe(true);
  });

  it('espionage raises observation; a covert act that fails quietly does nothing, caught it costs', () => {
    const s = world(17);
    const n = byArchetype(s, 'rival');
    const rec = s.info.observation[`nation:${n}`]!;
    rec.level = 0;
    applyDiplomacy(s, content, plan(s, n, { act: 'espionage' }), 'success', 1);
    expect(rec.level).toBe(1);
    const trust0 = s.world.nations[n]!.relationToPlayer.trust;
    applyDiplomacy(s, content, plan(s, n, { act: 'espionage' }), 'failure', 2);
    expect(s.world.nations[n]!.relationToPlayer.trust).toBe(trust0);
    const r = applyDiplomacy(s, content, plan(s, n, { act: 'espionage' }), 'critical_failure', 3);
    expect(r.caught).toBe(true);
    expect(s.world.nations[n]!.relationToPlayer.trust).toBeLessThan(trust0);
  });

  it("a hostile act is remembered, and courting the bloc leader's rival is a defection", () => {
    const s = world(18);
    const rival = byArchetype(s, 'rival');
    foreignAfterVerb(
      s,
      content,
      playerVerb(s, 'diplomacy', rival, { act: 'tariffs' }),
      'success',
      null,
      null,
    );
    expect(s.world.nations[rival]!.grudges.some((g) => g.against === 'player')).toBe(true);
    const w = cloneJson(world(18));
    foreignAfterVerb(
      w,
      content,
      playerVerb(w, 'diplomacy', rival, { act: 'aid' }),
      'success',
      null,
      null,
    );
    expect(w.world.defections).toHaveLength(1);
  });
});

describe('saves', () => {
  it('migrates a v14 save to v15: embassies, obligations, the starting treaties', () => {
    const s = world(19);
    const raw = s as unknown as Record<string, unknown> & { world: Record<string, unknown> };
    const nations: Record<string, unknown> = {};
    for (const id of nationIds(s)) {
      const { embassy: _e, ...rest } = s.world.nations[id]!;
      nations[id] = rest;
    }
    const { obligations: _o, ...w } = s.world;
    raw.world = {
      ...w,
      nations,
      treaties: {},
      sanctions: s.world.sanctions.map(({ player: _p, ...x }) => x),
    };
    s.laws.pipeline = s.laws.pipeline.map(({ treaty: _t, ...b }) => b) as never;
    s.version = 14;
    const { save } = deserializeSave(serializeSave(s, content.contentHash), {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    expect(concord(save.state).status).toBe('inForce');
    expect(save.state.world.obligations).toEqual([]);
    expect(validateState(save.state)).toEqual([]);
  });
});
