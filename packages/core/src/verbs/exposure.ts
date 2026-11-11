/**
 * Exposure and witnesses (section 6). For each observer, the chance it learns *that* a verb
 * happened, and *who* did it, comes from the verb's exposure, the observer's strength, the
 * leader's poker face, and a trace roll on the 'exposure' stream (forked per act and observer,
 * so outcomes depend only on stable inputs). Outcomes: unseen, seen but unattributed (a rumor),
 * attributed (a fact plus a flag). Dirty work done by an executor is attributed to them; the
 * chain reaches the player only with `chainToPlayer` probability.
 */
import type { ContentBundle, VerbDef } from '@mandate/content/schema';
import { clamp } from '../math';
import { rngStream } from '../rng';
import type { ActorId } from '../state/ids';
import type { OutcomeTier, QueuedVerb, WorldState } from '../state/types';
import { neighbors } from '../actors/graph';
import { leaderOf, partyOf } from './targets';

export type ObserverType = 'press' | 'rival_intel' | 'target' | 'bystanders';
export type WitnessOutcome = 'unseen' | 'rumor' | 'attributed';

export interface Witness {
  type: ObserverType;
  /** The observing actor, or null for the press as a whole. */
  observer: ActorId | null;
  outcome: WitnessOutcome;
  /** Who they think did it (null unless attributed). */
  attributedTo: ActorId | null;
  /** They also traced it past the executor to the player. */
  tracedToPlayer: boolean;
  pSeen: number;
}

export interface ExposureInput {
  verb: VerbDef;
  item: QueuedVerb;
  tier: OutcomeTier;
  /** The actor who physically did it (executor or performer). */
  doer: ActorId;
  /** Extra exposure points (illegality, synergies, an unwilling staff). */
  bonus: number;
}

/** Effective exposure points for an act. */
export function exposurePoints(s: WorldState, content: ContentBundle, x: ExposureInput): number {
  const E = content.verbEngine.exposure;
  const poker = x.doer === s.player.actorId ? s.info.playerPokerFace * E.pokerFacePerPoint : 0;
  return clamp(x.verb.exposure.base + x.bonus + (E.tierShift[x.tier] ?? 0) - poker, 0, 100);
}

function rivalObservers(s: WorldState, x: ExposureInput): ActorId[] {
  const out = new Set<ActorId>();
  const spy =
    s.institutions.offices['office:intelligence_chief' as keyof typeof s.institutions.offices]
      ?.holder;
  if (spy && spy !== x.doer && x.item.side === 'npc') out.add(spy);
  // Opposition party leaders watch the government; government leaders watch NPC schemers.
  const myParty = s.actors[x.item.actor]?.partyId ?? null;
  for (const pid of Object.keys(s.parties).sort()) {
    const p = s.parties[pid as keyof typeof s.parties];
    if (!p || p.id === myParty) continue;
    const watching = x.item.side === 'player' ? !p.inGovernment : p.inGovernment;
    if (watching && p.leader !== x.doer && s.actors[p.leader]?.status === 'active')
      out.add(p.leader);
  }
  return [...out].sort().slice(0, MAX_RIVAL_OBSERVERS);
}

const MAX_RIVAL_OBSERVERS = 3;

/** Roll every observer for one act. Pure given state; draws only from forks. */
export function witnesses(
  s: WorldState,
  content: ContentBundle,
  x: ExposureInput,
  executor: ActorId | null,
): Witness[] {
  const E = content.verbEngine.exposure;
  const O = E.observers;
  const points = exposurePoints(s, content, x);
  const traced = new Set(x.verb.exposure.tracedBy);
  const out: Witness[] = [];
  const stream = rngStream(s.rng, 'exposure');
  const roll = (observer: string): { a: number; b: number; c: number } => {
    const f = stream.fork(`t${s.tick}|v${x.item.seq}|c${s.player.commandSeq}|o${observer}`);
    return { a: f.next(), b: f.next(), c: f.next() };
  };
  const decide = (
    type: ObserverType,
    observer: ActorId | null,
    strength: number,
    forceAttribute: boolean,
  ): void => {
    const pSeen = forceAttribute ? 1 : clamp((points / 100) * (0.5 + strength / 100), 0, 1);
    const r = roll(observer ?? type);
    if (r.a >= pSeen) {
      out.push({
        type,
        observer,
        outcome: 'unseen',
        attributedTo: null,
        tracedToPlayer: false,
        pSeen,
      });
      return;
    }
    const pAttr = forceAttribute
      ? 1
      : clamp(E.attribution.base + strength * E.attribution.perStrength, 0, 1);
    if (r.b >= pAttr) {
      out.push({
        type,
        observer,
        outcome: 'rumor',
        attributedTo: null,
        tracedToPlayer: false,
        pSeen,
      });
      return;
    }
    const chained = executor !== null && x.item.actor === s.player.actorId && r.c < E.chainToPlayer;
    out.push({
      type,
      observer,
      outcome: 'attributed',
      attributedTo: x.doer,
      tracedToPlayer: chained,
      pSeen,
    });
  };

  const lead = leaderOf(s, x.item.target);
  // The target notices according to its paranoia; face-to-face verbs are always known.
  if (lead !== null && lead !== x.doer) {
    const strength = O.target.base + O.target.perParanoia * (s.actors[lead]?.traits.paranoia ?? 50);
    decide('target', lead, strength, x.verb.exposure.targetAware);
  }
  if (traced.has('press')) {
    const strength = O.press.base + O.press.perMediaFreedom * s.nation.society.mediaFreedom;
    decide('press', null, strength, false);
  }
  if (traced.has('rival_intel')) {
    for (const id of rivalObservers(s, x)) {
      if (id === lead) continue;
      const strength =
        O.rival_intel.base + O.rival_intel.perIntrigue * (s.actors[id]?.skills.intrigue ?? 0);
      decide('rival_intel', id, strength, false);
    }
  }
  if (traced.has('bystanders') && lead !== null) {
    const party = partyOf(s, x.item.target);
    const near = neighbors(s, lead)
      .map((n) => n.id)
      .filter(
        (id) => id !== x.doer && id !== s.player.actorId && s.actors[id]?.status === 'active',
      );
    // Party colleagues of a party target count as bystanders too.
    if (party !== null && near.length === 0) {
      const leaderId = s.parties[party]?.leader;
      if (leaderId && leaderId !== x.doer) near.push(leaderId);
    }
    for (const id of near.slice(0, O.bystanders.max))
      decide('bystanders', id, O.bystanders.base, false);
  }
  return out;
}
