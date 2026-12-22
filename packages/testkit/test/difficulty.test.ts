/**
 * Section 17 (M9 slice 4): difficulty. Test 1 (tension: an ignored faction with an unmet demand
 * crosses 60 and breaks; a faction met every 3 cycles stays under 60), test 2 (a reloaded command
 * gives the same outcome; a different commandSeq changes it), test 3 (the quota ladder in order),
 * plus tension lines and ultimatums, successors, and the rest of the tier table.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyTierStart,
  brand,
  cloneJson,
  deserializeSave,
  Emitter,
  habitMeterVisible,
  quotaTargets,
  quotaUpkeep,
  resolveUltimatum,
  rngStream,
  runElection,
  serializeSave,
  successorUpkeep,
  tensionHint,
  tensionUpkeep,
  validateState,
  type ActorId,
  type Command,
  type FactionId,
  type GameEvent,
  type OfficeId,
  type TargetRef,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';
import { gateIt } from './tier';

const content = loadContent();
const engine = testEngine();
type Tier = WorldState['difficulty']['tier'];

function world(seed = 21, tier: Tier = 'Statesman'): WorldState {
  return cloneJson(
    buildWorld({
      seed,
      difficulty: { tier, adaptation: 'Observant', chaosMode: false, consequenceSpeed: 1 },
    }).state,
  );
}

const UNIONS = 'faction:unions' as FactionId;

function topUp(s: WorldState): void {
  s.player.attention = s.player.attentionMax;
  const caps = s.player.capitalCaps as unknown as Record<string, number>;
  const have = s.player.capitals as unknown as Record<string, number>;
  for (const k of Object.keys(have)) have[k] = caps[k] ?? have[k] ?? 0;
}

/** Play whole cycles; `agenda(s, cycle)` may name a verb to apply in Agenda. */
function play(
  s0: WorldState,
  cycles: number,
  agenda: (s: WorldState, cycle: number) => { verb: string; target: TargetRef } | null = () => null,
  each: (s: WorldState, cycle: number) => void = () => undefined,
): { s: WorldState; events: GameEvent[] } {
  let s = s0;
  const events: GameEvent[] = [];
  const run = (cmd: Command): void => {
    const r = engine.dispatch(s, cmd);
    s = r.state;
    events.push(...r.events);
  };
  for (let c = 0; c < cycles && s.phase !== 'GameOver'; c++) {
    const start = s.tick;
    let acted = false;
    let guard = 0;
    while (s.tick === start && s.phase !== 'GameOver' && guard++ < 30) {
      const d = s.pendingDecisions[0];
      if (d && d.options[0]) {
        run({ t: 'ResolveDecision', decisionId: d.id, optionId: d.options[0].id });
        continue;
      }
      if (s.phase === 'Agenda' && !acted) {
        acted = true;
        const p = agenda(s, c);
        if (p) {
          s = cloneJson(s);
          topUp(s);
          run({
            t: 'ApplyVerb',
            verb: brand<VerbId>(p.verb),
            actor: { kind: 'player' },
            target: p.target,
            params: {},
          });
        }
      }
      run({ t: 'AdvancePhase' });
    }
    each(s, c);
  }
  return { s, events };
}

function withDemand(s: WorldState): WorldState {
  s.tension[UNIONS]!.demands.push({ id: 'wages', sinceTick: s.tick, ultimatum: false });
  return s;
}

describe('section 17 test 1: tension meters', () => {
  const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

  gateIt(
    'ignored with an unmet demand: crosses 60 in 8 cycles (>= 80%), breaks by cycle 14 (>= 50%)',
    () => {
      let crossed = 0;
      let broke = 0;
      for (const seed of SEEDS) {
        let peak8 = 0;
        const { events } = play(withDemand(world(seed)), 14, undefined, (s, c) => {
          if (c < 8) peak8 = Math.max(peak8, s.tension[UNIONS]!.value);
        });
        if (peak8 >= 60) crossed += 1;
        if (
          events.some(
            (e) =>
              e.kind === 'SystemicEvent' &&
              e.data.source === `tension:${UNIONS}` &&
              e.data.template === 'general_strike',
          )
        )
          broke += 1;
      }
      expect(crossed / SEEDS.length).toBeGreaterThanOrEqual(0.8);
      expect(broke / SEEDS.length).toBeGreaterThanOrEqual(0.5);
    },
  );

  gateIt('met every 3 cycles: stays under 60 in >= 90% of runs', () => {
    let under = 0;
    for (const seed of SEEDS) {
      let peak = 0;
      play(
        withDemand(world(seed)),
        14,
        (_s, c) =>
          c % 3 === 0 ? { verb: 'summon', target: { kind: 'faction', id: UNIONS } } : null,
        (s) => {
          peak = Math.max(peak, s.tension[UNIONS]!.value);
        },
      );
      if (peak < 60) under += 1;
    }
    expect(under / SEEDS.length).toBeGreaterThanOrEqual(0.9);
  });
});

describe('tension lines', () => {
  const em = (s: WorldState): { e: Emitter; root: GameEvent } => {
    const e = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
    return { e, root: e.emit('AftermathApplied', { flagsDecayed: 0 }) as GameEvent };
  };

  it('40: a hidden, labelled penalty on checks against them', () => {
    const s = world();
    s.tension[UNIONS]!.value = 30;
    expect(tensionHint(s, content, { kind: 'faction', id: UNIONS })).toBeNull();
    s.tension[UNIONS]!.value = 70;
    const h = tensionHint(s, content, { kind: 'faction', id: UNIONS });
    expect(h?.value).toBeCloseTo(-3, 6);
    expect(h?.visibleToPlayer).toBe(false);
    expect(h?.label).toBe('They are restless');
  });

  it('60 warns once; 80 issues an ultimatum with a deadline in actions; refusing angers them', () => {
    const s = world();
    const m = s.tension[UNIONS]!;
    m.value = 62;
    const a = em(s);
    tensionUpkeep(s, content, a.e, a.root);
    const warned = a.e
      .all()
      .filter((e) => e.kind === 'SystemicEvent' && e.data.template === 'general_strike_threat');
    expect(warned.length).toBe(1);
    // It does not warn again while it stays up there.
    const b = em(s);
    tensionUpkeep(s, content, b.e, b.root);
    expect(
      b.e
        .all()
        .some((e) => e.kind === 'SystemicEvent' && e.data.template === 'general_strike_threat'),
    ).toBe(false);
    m.value = 85;
    tensionUpkeep(s, content, null, null);
    const d = s.pendingDecisions.find((x) => x.kind === `ultimatum:${UNIONS}`);
    expect(d?.actionsRemaining).toBe(content.difficulty.tension.ultimatum.actions);
    expect(d?.options.map((o) => o.id)).toEqual(['refuse', 'meet']);
    expect(m.demands.some((x) => x.ultimatum)).toBe(true);
    const before = m.value;
    resolveUltimatum(s, content, d!, 'refuse');
    expect(m.value).toBeCloseTo(
      Math.min(100, before + content.difficulty.tension.ultimatum.refuseAnger),
      6,
    );
    expect(m.demands.some((x) => x.ultimatum)).toBe(false);
  });

  it('meeting an ultimatum relieves them, at a price', () => {
    const s = world();
    const m = s.tension[UNIONS]!;
    m.value = 85;
    tensionUpkeep(s, content, null, null);
    const d = s.pendingDecisions.find((x) => x.kind === `ultimatum:${UNIONS}`)!;
    const U = content.difficulty.tension.ultimatum;
    const elite = s.player.capitals.elite;
    const before = m.value;
    resolveUltimatum(s, content, d, 'meet');
    expect(m.value).toBeCloseTo(Math.max(0, before - U.meetRelief), 6);
    expect(s.player.capitals.elite).toBeCloseTo(Math.max(0, elite - U.meetCost.amount), 6);
  });

  it('player actions count an ultimatum down; at zero it is refused', () => {
    let s = world();
    s.tension[UNIONS]!.value = 85;
    tensionUpkeep(s, content, null, null);
    expect(s.pendingDecisions.some((d) => d.kind.startsWith('ultimatum:'))).toBe(true);
    let guard = 0;
    while (s.phase !== 'Agenda' && guard++ < 10)
      s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
    for (let i = 0; i < content.difficulty.tension.ultimatum.actions; i++) {
      s = cloneJson(s);
      topUp(s);
      s = engine.dispatch(s, {
        t: 'ApplyVerb',
        verb: brand<VerbId>('poll'),
        actor: { kind: 'player' },
        target: { kind: 'public', id: 'public' as never },
        params: {},
      }).state;
    }
    expect(s.pendingDecisions.some((d) => d.kind.startsWith('ultimatum:'))).toBe(false);
  });

  it('100: the army breaks into a coup plot; then it vents and cools down', () => {
    const s = world();
    const army = 'faction:military' as FactionId;
    const m = s.tension[army]!;
    // Provoked past the line (damping pulls a meter at 100 back a little on its own).
    m.value = 96;
    m.level = 80;
    m.provocation = 3;
    const a = em(s);
    tensionUpkeep(s, content, a.e, a.root);
    expect(s.butterfly.scenarios.some((x) => x.def === 'military_coup' && x.outcome === null)).toBe(
      true,
    );
    expect(m.value).toBeLessThan(100);
    expect(m.breakpointTick).toBe(s.tick);
    // Cooling down: provoked straight back over, it does not break again yet.
    m.value = 96;
    m.level = 80;
    m.provocation = 3;
    s.tick += 1;
    tensionUpkeep(s, content, null, null);
    expect(m.breakpointTick).toBe(s.tick - 1);
  });
});

describe('section 17 test 2: anti-save-scum', () => {
  it('a reloaded command gives the same outcome; a different commandSeq changes it', () => {
    let s = world(5);
    let guard = 0;
    while (s.phase !== 'Resolution' && guard++ < 10) {
      const d = s.pendingDecisions[0];
      s = d
        ? engine.dispatch(s, { t: 'ResolveDecision', decisionId: d.id, optionId: d.options[0]!.id })
            .state
        : engine.dispatch(s, { t: 'AdvancePhase' }).state;
    }
    for (const d of [...s.pendingDecisions])
      s = engine.dispatch(s, {
        t: 'ResolveDecision',
        decisionId: d.id,
        optionId: d.options[0]!.id,
      }).state;
    const text = serializeSave(s, content);
    const load = (): WorldState => {
      const t = deserializeSave(text, { content }).save.state;
      topUp(t);
      return t;
    };
    const actors = Object.keys(s.actors)
      .filter((id) => id !== s.player.actorId)
      .sort();
    const roll = (t: WorldState, i: number): string => {
      const r = engine.dispatch(t, {
        t: 'ApplyVerb',
        verb: brand<VerbId>(i % 2 === 0 ? 'persuade' : 'sound_out'),
        actor: { kind: 'player' },
        target: { kind: 'actor', id: actors[i % actors.length] as ActorId },
        params: {},
      });
      const c = r.events.find((e) => e.kind === 'CheckResolved');
      return c?.kind === 'CheckResolved' ? `${c.data.r}|${c.data.tier}` : 'none';
    };
    let changed = 0;
    for (let i = 0; i < 200; i++) {
      const a = roll(load(), i);
      expect(a).not.toBe('none');
      expect(roll(load(), i)).toBe(a);
      const other = load();
      other.player.commandSeq += 1;
      if (roll(other, i) !== a) changed += 1;
    }
    expect(changed).toBeGreaterThanOrEqual(190);
  });
});

describe('section 17 test 3: the quota ladder', () => {
  /** At the last cycle of term `term`, with every quota badly missed (approval and growth). */
  function endOfTerm(s: WorldState, term: number): void {
    s.tick = term * content.tunables.engine.cyclesPerTerm;
    s.nation.society.approval = 5;
    s.nation.econ.gdpGrowth = -3;
  }

  it('three consecutive misses: warnings, then a no-confidence motion, then intervention', () => {
    const s = world();
    const rungs: number[] = [];
    const templates: string[][] = [];
    for (let term = 1; term <= 3; term++) {
      endOfTerm(s, term);
      s.politics.motions = [];
      const e = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
      const root = e.emit('AftermathApplied', { flagsDecayed: 0 }) as GameEvent;
      const r = quotaUpkeep(s, content, e, root);
      rungs.push(r.record?.rung ?? -1);
      templates.push(e.all().flatMap((x) => (x.kind === 'SystemicEvent' ? [x.data.template] : [])));
      if (term === 2) expect(r.politics.map((p) => p.kind)).toEqual(['MotionTabled']);
    }
    expect(rungs).toEqual([1, 2, 3]);
    expect(templates[0]).toEqual(['quota_coalition_warns', 'quota_press_warns']);
    expect(templates[1]).toEqual(['quota_confidence_motion']);
    expect(templates[2]).toEqual(['imf_conditions']);
    expect(s.pressure.quota.strikes).toBe(3);
    // A successful term takes a strike off.
    s.tick = 4 * content.tunables.engine.cyclesPerTerm;
    s.nation.society.approval = 95;
    s.nation.society.stability = 95;
    s.nation.econ.gdpGrowth = 5;
    s.nation.econ.debtToGdp = 10;
    for (const p of Object.values(s.parties)) p.cohesion = 100;
    expect(quotaUpkeep(s, content, null, null).record?.missed).toEqual([]);
    expect(s.pressure.quota.strikes).toBe(2);
  });

  it('mid-term nothing is judged; Statesman targets match the spec table', () => {
    const s = world();
    s.tick = 5;
    expect(quotaUpkeep(s, content, null, null).record).toBeNull();
    const t = (term: number) => quotaTargets(content, 'Statesman', term);
    expect([1, 2, 3, 4, 5].map((n) => t(n)['approval'])).toEqual([40, 42, 44, 46, 48]);
    expect([1, 2, 3, 4, 5].map((n) => t(n)['stability'])).toEqual([50, 52, 54, 56, 58]);
    // Harder tiers tighten faster; easier ones slower.
    expect(quotaTargets(content, 'Realpolitik', 3)['approval']).toBeGreaterThan(t(3)['approval']!);
    expect(quotaTargets(content, 'Observer', 3)['approval']).toBeLessThan(t(3)['approval']!);
  });

  it('a third strike missing only stability brings the generals; otherwise an election', () => {
    const s = world();
    s.pressure.quota.strikes = 2;
    s.tick = content.tunables.engine.cyclesPerTerm;
    s.nation.society.approval = 95;
    s.nation.econ.gdpGrowth = 5;
    s.nation.econ.debtToGdp = 10;
    for (const p of Object.values(s.parties)) p.cohesion = 100;
    s.nation.society.stability = 0;
    const e = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
    const root = e.emit('AftermathApplied', { flagsDecayed: 0 }) as GameEvent;
    quotaUpkeep(s, content, e, root);
    expect(
      e
        .all()
        .some((x) => x.kind === 'SystemicEvent' && x.data.template === 'military_quota_ultimatum'),
    ).toBe(true);
  });
});

describe('permanent losses: successors', () => {
  it('a jailed minister is replaced, after the delay, by a new face from the same party', () => {
    const s = world();
    const oid = Object.keys(s.institutions.offices)
      .sort()
      .find((o) => {
        const h = s.institutions.offices[o as OfficeId]?.holder;
        return h && h !== s.player.actorId;
      }) as OfficeId;
    const old = s.institutions.offices[oid]!.holder as ActorId;
    const pred = s.actors[old]!;
    pred.status = 'jailed';
    expect(successorUpkeep(s, content, null, null)).toEqual(
      content.difficulty.successors.delay === 0 ? expect.any(Array) : [],
    );
    expect(s.institutions.offices[oid]!.holder).toBeNull();
    s.tick += content.difficulty.successors.delay;
    const made = successorUpkeep(s, content, null, null);
    expect(made.length).toBe(1);
    const succ = s.actors[made[0]!]!;
    expect(s.institutions.offices[oid]!.holder).toBe(succ.id);
    expect(succ.office).toBe(oid);
    expect(succ.partyId).toBe(pred.partyId);
    expect(succ.observation).toBe(0);
    expect(succ.id).not.toBe(old);
    expect(pred.office).toBeNull();
    expect(validateState(s)).toEqual([]);
  });

  it('an office filled meanwhile by appointment is left alone', () => {
    const s = world();
    const oid = Object.keys(s.institutions.offices)
      .sort()
      .find((o) => {
        const h = s.institutions.offices[o as OfficeId]?.holder;
        return h && h !== s.player.actorId;
      }) as OfficeId;
    const old = s.institutions.offices[oid]!.holder as ActorId;
    s.actors[old]!.status = 'exiled';
    successorUpkeep(s, content, null, null);
    const other = Object.keys(s.actors)
      .sort()
      .find((id) => id !== s.player.actorId && s.actors[id as ActorId]!.office === null) as ActorId;
    s.institutions.offices[oid]!.holder = other;
    s.actors[other]!.office = oid;
    s.tick += 5;
    expect(successorUpkeep(s, content, null, null)).toEqual([]);
    expect(s.institutions.offices[oid]!.holder).toBe(other);
  });
});

describe('the tier table', () => {
  const advisorsHonesty = (s: WorldState): number[] =>
    Object.keys(content.actorEngine.advisors.offices)
      .sort()
      .flatMap((raw) => {
        const h = s.institutions.offices[`office:${raw}` as OfficeId]?.holder;
        return h ? [s.actors[h]!.traits.honesty] : [];
      });

  it('advisors are more honest on easier tiers', () => {
    const easy = advisorsHonesty(world(9, 'Observer'));
    const hard = advisorsHonesty(world(9, 'Realpolitik'));
    expect(easy.reduce((a, b) => a + b, 0)).toBeGreaterThan(hard.reduce((a, b) => a + b, 0));
  });

  it('Day 50: a captured advisor, two live crises, and third-term quotas', () => {
    const s = world(9, 'Day50');
    const above = content.actorEngine.advisors.longCon.foreignInfluenceAbove;
    const first = Object.keys(content.actorEngine.advisors.offices)
      .sort()
      .map((raw) => s.institutions.offices[`office:${raw}` as OfficeId]?.holder)
      .find((h) => h);
    expect(s.actors[first as ActorId]!.traits.foreignInfluence).toBeGreaterThanOrEqual(above);
    const live = s.butterfly.scenarios.filter((x) => x.outcome === null).map((x) => x.def);
    for (const c of content.difficulty.tiers.Day50.start.crises) expect(live).toContain(c);
    expect(s.pressure.quota.term).toBe(3);
    expect(s.pressure.quota.targets).toEqual(quotaTargets(content, 'Day50', 3));
    expect(validateState(s)).toEqual([]);
    // applyTierStart again is harmless for goals (the cap holds).
    applyTierStart(s, content);
    for (const a of Object.values(s.actors)) expect(a.goals.length).toBeLessThanOrEqual(4);
  });

  it('voters judge a fall in approval harder on harder tiers (D-139)', () => {
    const vote = (tier: Tier, fall: number): number => {
      const s = world(9, tier);
      s.difficulty.tier = tier;
      s.nation.society.approval = s.nation.econ.anchors.approval0 - fall;
      const r = runElection(s, content, rngStream(s.rng, 'elections').fork('test'), true);
      return Object.values(s.parties)
        .filter((p) => p.inGovernment)
        .reduce((n, p) => n + (r.votesPct[p.id] ?? 0), 0);
    };
    const tiers: Tier[] = ['Observer', 'Statesman', 'Realpolitik', 'Day50'];
    const lost = tiers.map((t) => vote(t, 0) - vote(t, 10));
    for (const l of lost) expect(l).toBeGreaterThan(0);
    expect(lost[1]).toBeGreaterThan(lost[0]!);
    expect(lost[3]).toBeGreaterThan(lost[1]!);
  });

  it('the engine reads every number in the tier table (cascadeCoupling sat unused until D-139)', () => {
    const root = join(__dirname, '../../core/src');
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory()
          ? files(join(dir, e.name))
          : e.name.endsWith('.ts')
            ? [join(dir, e.name)]
            : [],
      );
    // Comments do not count as a reader.
    const code = files(root)
      .map((f) =>
        readFileSync(f, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\/\/.*$/gm, ''),
      )
      .join('\n');
    const unread = Object.entries(content.difficulty.tiers.Statesman)
      .filter(([, v]) => typeof v === 'number')
      .map(([k]) => k)
      .filter((k) => !new RegExp(`\\.${k}\\b`).test(code));
    expect(unread).toEqual([]);
  });

  it('intel costs more on harder tiers, in the queue and in the verb panel', () => {
    const cost = (tier: Tier): number =>
      engine.view(world(9, tier), 'player').verbs.catalog.find((v) => v.id === 'counterintel')!.cost
        .capital;
    expect(cost('Observer')).toBeLessThan(cost('Statesman'));
    expect(cost('Realpolitik')).toBeGreaterThan(cost('Statesman'));
    // Non-intel verbs are not scaled.
    const deploy = (tier: Tier): number =>
      engine.view(world(9, tier), 'player').verbs.catalog.find((v) => v.id === 'deploy')!.cost
        .capital;
    expect(deploy('Observer')).toBe(deploy('Realpolitik'));
  });

  it('the Habit Meter: visible, after the first term, or earned through intel', () => {
    expect(habitMeterVisible(world(9, 'Observer'), content)).toBe(true);
    const st = world(9, 'Statesman');
    expect(habitMeterVisible(st, content)).toBe(false);
    st.tick = content.tunables.engine.cyclesPerTerm + 1;
    expect(habitMeterVisible(st, content)).toBe(true);
    const rp = world(9, 'Realpolitik');
    expect(engine.view(rp, 'player').difficulty.habitMeter).toBeNull();
    rp.dossier.intel.push({ tick: 1, observer: 'public', accuracy: 1, axes: [], blur: 10 });
    expect(engine.view(rp, 'player').difficulty.habitMeter).not.toBeNull();
  });

  it('save policy and curiosity prompts reach the view', () => {
    const v = (tier: Tier) => engine.view(world(9, tier), 'player').difficulty;
    expect(v('Observer').savePolicy).toBe('free');
    expect(v('Day50').savePolicy).toBe('singleAutosave');
    expect(v('Observer').curiosityPrompts).toBe('on');
    expect(v('Realpolitik').curiosityPrompts).toBe('off');
  });

  gateIt('harder tiers start more baseless rumors', () => {
    const falseRumors = (tier: Tier): number => {
      let n = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const { s } = play(world(seed, tier), 8);
        n += s.info.rumors.filter((r) => r.truth === 'false').length;
      }
      return n;
    };
    expect(falseRumors('Day50')).toBeGreaterThan(falseRumors('Observer'));
  });
});
