/**
 * Rumors (section 14), M8 slice 2: SIR-style spread and fade, drift, rumors the world starts
 * on its own, self-fulfilling rules (a bank-insolvency rumor can start the bank run), and the
 * player's responses (deny, counter-rumor, investigate the source, leak the truth).
 *
 *   reach' = reach + beta * contacts * credibility * reach * (1 - reach)
 *            - gamma * (1 + denials) - ageFade * age
 *
 * Credibility follows the rumor's hidden truth, so false stories tend to burn out sooner, but
 * the player never sees which is which.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { plantFlag } from '../flags';
import { clamp, roundTo } from '../math';
import { evaluate, parseConditionCached } from '../plans/condition';
import { rngStream } from '../rng';
import type { ActorId } from '../state/ids';
import type { Rumor, WorldState } from '../state/types';
import { setObservationOf } from '../verbs/targets';
import { claimHolds } from './index';

export type RumorResponse = 'deny' | 'counter' | 'investigate' | 'leakTruth';

export function newRumor(
  s: WorldState,
  content: ContentBundle,
  topic: string,
  subject: string,
  truth: Rumor['truth'],
  strength: number,
): Rumor {
  const rule = content.info.rumors.selfFulfilling.find((x) => x.topic === topic);
  const r: Rumor = {
    id: `rumor:info:${s.info.nextSeq++}`,
    claim: { topic, subject, value: true },
    origin: null,
    truth,
    strength,
    credibilityByGroup: {},
    mutation: 0,
    selfFulfilling: rule ? { ruleId: rule.id, threshold: rule.threshold } : null,
    bornTick: s.tick,
    denials: 0,
    originKnown: false,
    mutated: false,
  };
  s.info.rumors.push(r);
  const keep = content.info.rumors.keep;
  if (s.info.rumors.length > keep) s.info.rumors.splice(0, s.info.rumors.length - keep);
  return r;
}

/** Briefing: the world starts rumors of its own when their conditions hold. */
export function seedRumors(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter,
  cause: GameEvent,
): void {
  const R = content.info.rumors;
  const live = new Set(s.info.rumors.map((r) => r.claim.topic));
  R.seeds.forEach((seed, i) => {
    if (live.has(seed.topic)) return;
    if (!evaluate(parseConditionCached(seed.when), { state: s, events: [], plan: null })) return;
    const roll = rngStream(s.rng, 'rumors').fork(`seed:${s.tick}:${i}`).next();
    if (roll >= seed.chance) return;
    const topic = content.info.topics.find((t) => t.id === seed.claim);
    const truth = topic && claimHolds(s, topic, s.nation.id) ? 'true' : 'false';
    const r = newRumor(s, content, seed.topic, s.nation.id, truth, seed.strength);
    live.add(seed.topic);
    emitter.emitFollowUp(cause, 'RumorSpread', {
      rumorId: r.id,
      topic: r.claim.topic,
      subject: String(r.claim.subject),
    });
  });
}

/** Someone close to the subject (same party), for drift; null when nobody fits. */
function driftTarget(s: WorldState, subject: string, roll: number): string | null {
  const key = subject.startsWith('actor:') ? subject.slice('actor:'.length) : subject;
  const a = s.actors[key as ActorId];
  if (!a || a.partyId === null) return null;
  const near = Object.keys(s.actors)
    .sort()
    .filter((id) => {
      const b = s.actors[id as ActorId];
      return (
        b !== undefined &&
        b.alive &&
        id !== key &&
        b.partyId === a.partyId &&
        id !== s.player.actorId
      );
    });
  if (near.length === 0) return null;
  const pick = near[Math.floor(roll * near.length)] ?? null;
  if (pick === null) return null;
  return subject.startsWith('actor:') ? `actor:${pick}` : pick;
}

/** Aftermath: rumors spread, fade, drift, and may make themselves true. */
export function rumorUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter,
  cause: GameEvent,
): void {
  const R = content.info.rumors;
  for (const r of s.info.rumors) {
    const f = rngStream(s.rng, 'rumors').fork(`${s.tick}:${r.id}`);
    const cred = R.credibility[r.truth];
    const reach = r.strength;
    const age = Math.max(0, s.tick - r.bornTick);
    const growth = R.beta * R.contacts * cred * reach * (1 - reach);
    const fade = R.gamma * (1 + r.denials) + R.ageFade * age;
    r.strength = roundTo(clamp(reach + growth - fade, 0, 1), 3);
    r.denials = roundTo(r.denials * (1 - R.denialFade), 3);
    if (f.next() < R.mutationChance) {
      const next = driftTarget(s, String(r.claim.subject), f.next());
      if (next !== null) {
        r.claim.subject = next;
        r.mutated = true;
        r.mutation += 1;
      }
    }
    const sf = r.selfFulfilling;
    if (sf && r.strength >= sf.threshold) {
      r.selfFulfilling = null;
      const rule = R.selfFulfilling.find((x) => x.id === sf.ruleId);
      const running = rule
        ? s.butterfly.scenarios.some((i) => i.def === rule.scenario && i.outcome === null)
        : true;
      if (rule && !running && f.next() < rule.chance) {
        const ev = emitter.emitFollowUp(cause, 'RumorFulfilled', {
          rumorId: r.id,
          rule: rule.id,
          scenario: rule.scenario,
        });
        plantFlag(
          s.flags,
          {
            key: `scenario_request:${rule.scenario}`,
            subjects: [],
            strength: 1,
            visible: false,
            ttl: null,
            halfLife: null,
            source: ev.id,
          },
          s.tick,
          content.tunables.flags.replantGain,
        );
        // It came true.
        r.truth = 'true';
      }
    }
  }
  s.info.rumors = s.info.rumors.filter((r) => r.strength >= R.floor);
}

/** What a response costs, for the view and the command handler. */
export function responseCost(
  content: ContentBundle,
  action: RumorResponse,
): { attention: number; public: number; elite: number } {
  const R = content.info.rumors.responses;
  switch (action) {
    case 'deny':
      return { attention: R.deny.attention, public: 0, elite: 0 };
    case 'counter':
      return { attention: R.counter.attention, public: 0, elite: R.counter.elite };
    case 'investigate':
      return { attention: R.investigate.attention, public: 0, elite: 0 };
    case 'leakTruth':
      return { attention: R.leakTruth.attention, public: R.leakTruth.public, elite: 0 };
  }
}

/** Apply a response to a rumor. Returns an error message, or null on success. */
export function respondToRumor(
  s: WorldState,
  content: ContentBundle,
  rumorId: string,
  action: RumorResponse,
  emitter: Emitter,
): string | null {
  const r = s.info.rumors.find((x) => x.id === rumorId);
  if (!r) return `unknown rumor ${rumorId}`;
  const R = content.info.rumors.responses;
  const cost = responseCost(content, action);
  if (s.player.attention < cost.attention) return 'not enough Attention';
  if (s.player.capitals.public < cost.public || s.player.capitals.elite < cost.elite)
    return 'not enough capital';
  s.player.attention -= cost.attention;
  s.player.capitals.public -= cost.public;
  s.player.capitals.elite -= cost.elite;
  s.player.capital = s.player.capitals.public + s.player.capitals.elite;
  let outcome = 'done';
  switch (action) {
    case 'deny':
      if (r.truth === 'true') {
        // Denying something true feeds it, and people remember who denied it.
        r.strength = roundTo(clamp(r.strength + R.deny.backfire, 0, 1), 3);
        outcome = 'backfired';
        const ev = emitter.emit(
          'RumorAnswered',
          { rumorId: r.id, action, outcome },
          { actors: [s.player.actorId] },
        );
        plantFlag(
          s.flags,
          {
            key: `caught_denying:${s.player.actorId}`,
            subjects: [s.player.actorId],
            strength: 0.8,
            visible: false,
            ttl: null,
            halfLife: 6,
            source: ev.id,
          },
          s.tick,
          content.tunables.flags.replantGain,
        );
        return null;
      }
      r.strength = roundTo(clamp(r.strength - R.deny.drop, 0, 1), 3);
      r.denials += 1;
      break;
    case 'counter': {
      r.strength = roundTo(clamp(r.strength - R.counter.drop, 0, 1), 3);
      const decoy = newRumor(
        s,
        content,
        R.counter.decoyTopic,
        'public',
        'false',
        R.counter.decoyStrength,
      );
      decoy.origin = s.player.actorId;
      break;
    }
    case 'investigate':
      r.originKnown = true;
      if (r.origin !== null && s.actors[r.origin as ActorId]) {
        const a = s.actors[r.origin as ActorId];
        if (a)
          setObservationOf(
            s,
            { kind: 'actor', id: r.origin as ActorId },
            a.observation + R.investigate.observationGain,
          );
      }
      break;
    case 'leakTruth':
      if (r.truth === 'false')
        r.strength = roundTo(clamp(r.strength - R.leakTruth.dropIfFalse, 0, 1), 3);
      else {
        r.strength = roundTo(clamp(r.strength + R.leakTruth.gainIfTrue, 0, 1), 3);
        outcome = 'confirmed';
      }
      break;
  }
  emitter.emit('RumorAnswered', { rumorId: r.id, action, outcome }, { actors: [s.player.actorId] });
  return null;
}
