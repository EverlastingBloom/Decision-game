/**
 * Section 1A acceptance (the parts M4 owns): every (verb, target kind) pair resolves to a
 * non-empty outcome; checks do not rubber-band; probes report within their band and leave a
 * trace; the learning budget caps a first use in cycle 1 but not in cycle 3.
 */
import { describe, expect, it } from 'vitest';
import {
  cloneJson,
  Emitter,
  outcomeEffects,
  positionOf,
  prepareVerb,
  resolveCheck,
  resolveOne,
  TARGET_KIND_LIST,
  TIERS,
  type ActorId,
  type GameEvent,
  type OutcomeTier,
  type QueuedVerb,
  type TargetRef,
  type WorldState,
} from '@mandate/core';
import { defaultSetup, forceRoll, loadContent, testEngine } from '../src';

const content = loadContent();

function world(seed: number): WorldState {
  const engine = testEngine({ shocks: false });
  let s = engine.init(defaultSetup(seed));
  s = engine.dispatch(s, {
    t: 'Debug',
    payload: {
      op: 'draftBill',
      title: 'A bill',
      position: { economic: 0, social: 0, national: 0, authority: 0 },
    },
  }).state;
  return s;
}

function targetOfKind(s: WorldState, kind: TargetRef['kind']): TargetRef {
  const actor = (Object.keys(s.actors).sort() as ActorId[]).find(
    (id) => id !== s.player.actorId && s.actors[id]?.status === 'active',
  )!;
  switch (kind) {
    case 'actor':
      return { kind, id: actor };
    case 'party':
      return { kind, id: Object.keys(s.parties).sort()[1] as never };
    case 'faction':
      return { kind, id: Object.keys(s.factions).sort()[0] as never };
    case 'nation':
      return { kind, id: s.nation.id };
    case 'bill':
      return { kind, id: s.laws.pipeline[0]!.id };
    case 'region':
      return { kind, id: Object.keys(s.nation.society.regions).sort()[0] as never };
    case 'institution':
      return { kind, id: 'courts' };
    case 'public':
      return { kind, id: 'public' };
    case 'secret':
      return { kind, id: s.info.secrets[0]!.id };
  }
}

function item(s: WorldState, verb: string, target: TargetRef, seq: number): QueuedVerb {
  return {
    seq,
    verb,
    actor: s.player.actorId,
    target,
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

describe('FAFO (section 1A)', () => {
  it('acceptance 1: every (verb, target kind) pair resolves, in every tier, to a non-empty outcome', () => {
    const base = world(17);
    expect(base.info.secrets.length).toBeGreaterThan(0);
    let pairs = 0;
    for (const v of content.verbs) {
      for (const kind of TARGET_KIND_LIST) {
        for (const tier of TIERS as readonly OutcomeTier[]) {
          expect(
            outcomeEffects(content, v, kind, tier).effects.length,
            `${v.id} x ${kind} ${tier}`,
          ).toBeGreaterThan(0);
        }
        // And the real pipeline resolves it without error (forced tier: partial).
        const s = cloneJson(base);
        s.phase = 'Resolution';
        const em = new Emitter(s, 8);
        const root = em.emit('ResolutionStarted', { queued: 0 }) as GameEvent;
        const it = item(s, v.id, targetOfKind(s, kind), 5000 + pairs);
        const r = resolveOne({ state: s, content, emitter: em }, root, it, {
          tier: 'partial',
          check: root,
        });
        expect(r, `${v.id} x ${kind}`).not.toBeNull();
        const effects = em.all().filter((e) => e.kind === 'EffectApplied' && e.data.seq === it.seq);
        expect(effects.length, `${v.id} x ${kind}`).toBeGreaterThan(0);
        pairs++;
      }
    }
    expect(pairs).toBe(content.verbs.length * TARGET_KIND_LIST.length);
  });

  it('acceptance 2: an identical check succeeds at the same rate whatever happened just before', () => {
    const s = world(3);
    const actor = targetOfKind(s, 'actor');
    const prep = prepareVerb(s, content, item(s, 'persuade', actor, 1))!;
    let afterSuccess = [0, 0];
    let afterFailure = [0, 0];
    let prev: boolean | null = null;
    for (let i = 0; i < 5000; i++) {
      s.player.commandSeq = i;
      // Plant fake recent history: a streak of failures must not change the odds.
      s.verbs.history =
        prev === false
          ? [
              {
                seq: i,
                tick: s.tick,
                verb: 'bribe',
                actor: s.player.actorId,
                side: 'player',
                targetKey: 'public:public',
                tags: [],
                tier: 'failure',
                fallback: false,
                event: 'ev:0' as never,
              },
            ]
          : [];
      const r = resolveCheck(s, content, prep.spec, prep.inputs);
      const ok = r.tier === 'success' || r.tier === 'critical_success';
      if (prev !== null) {
        const b = prev ? afterSuccess : afterFailure;
        b[0]! += 1;
        if (ok) b[1]! += 1;
      }
      prev = ok;
    }
    const rate = (b: number[]): number => b[1]! / b[0]!;
    expect(Math.abs(rate(afterSuccess) - rate(afterFailure))).toBeLessThan(0.04);
    afterSuccess = [];
    afterFailure = [];
  });

  it('acceptance 4: probes report within their declared band and always leave a trace', () => {
    for (const probe of content.verbs.filter((v) => v.probe)) {
      for (let seed = 1; seed <= 8; seed++) {
        const s = world(seed);
        const kind = probe.targets[0] === 'any' ? 'public' : probe.targets[0];
        const target = targetOfKind(s, kind as TargetRef['kind']);
        if (target.kind === 'actor') s.actors[target.id]!.traits.honesty = 90; // nobody lies here
        const truth = probe.id === 'sound_out' ? positionOf(s, target) : null;
        const em = new Emitter(s, 8);
        const root = em.emit('ResolutionStarted', { queued: 0 }) as GameEvent;
        const it = item(s, probe.id, target, 100 + seed);
        resolveOne({ state: s, content, emitter: em }, root, it, { tier: 'success', check: root });
        const rep = s.verbs.probes.at(-1)!;
        expect(rep).toBeDefined();
        const effect = probe.outcomes.success.find((e) => e.effect === 'probe');
        const acc = effect && effect.effect === 'probe' ? effect.accuracy : 0;
        expect(rep.hi - rep.lo).toBeLessThanOrEqual(2 * acc + 1);
        if (truth !== null) {
          expect(rep.lo).toBeLessThanOrEqual(Math.round(truth) + 1);
          expect(rep.hi).toBeGreaterThanOrEqual(Math.round(truth) - 1);
        }
        const applied = em.all().find((e) => e.kind === 'VerbApplied');
        const traced = em.all().some((e) => e.kind === 'WitnessReport');
        const signals =
          applied && applied.kind === 'VerbApplied'
            ? Object.keys(applied.data.dossierSignals).length
            : 0;
        expect(traced || signals > 0).toBe(true);
      }
    }
  });

  it('a liar answers falsely when sounded out', () => {
    const s = world(5);
    const target = targetOfKind(s, 'actor');
    s.actors[target.id as ActorId]!.traits.honesty = 0;
    const truth = positionOf(s, target);
    const em = new Emitter(s, 8);
    const root = em.emit('ResolutionStarted', { queued: 0 }) as GameEvent;
    resolveOne({ state: s, content, emitter: em }, root, item(s, 'sound_out', target, 7), {
      tier: 'critical_success',
      check: root,
    });
    const rep = s.verbs.probes.at(-1)!;
    expect((rep.lo + rep.hi) / 2).toBeGreaterThan(truth);
  });

  it('acceptance 7: a verb-class first use in cycle 1 never exceeds the severity cap; in cycle 3 it may', () => {
    const run = (tick: number): { tier: string; capped: boolean; approvalDrop: number } => {
      let s = world(13);
      s.tick = tick;
      s.phase = 'Resolution';
      // Force the roll to the very top: a critical failure for any p.
      s = forceRoll(s, 'checks', 0.5, 0.99999);
      const before = s.nation.society.approval;
      const em = new Emitter(s, 8);
      const root = em.emit('ResolutionStarted', { queued: 0 }) as GameEvent;
      const r = resolveOne(
        { state: s, content, emitter: em },
        root,
        item(s, 'distract', { kind: 'public', id: 'public' }, 3),
      )!;
      const applied = em.all().find((e) => e.kind === 'VerbApplied');
      return {
        tier: r.tier,
        capped: applied?.kind === 'VerbApplied' ? applied.data.capped : false,
        approvalDrop: before - s.nation.society.approval,
      };
    };
    const early = run(1);
    expect(early.tier).not.toBe('critical_failure');
    expect(early.capped).toBe(true);
    const late = run(3);
    expect(late.tier).toBe('critical_failure');
    expect(late.capped).toBe(false);
    expect(late.approvalDrop).toBeGreaterThan(early.approvalDrop);
  });
});
