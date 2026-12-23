/**
 * Secrets and leaks (section 14), M8 slice 4.
 *
 * Each Aftermath, every holder of an unrevealed secret may leak it:
 *   chance = base + grudge * resentment + price * corruption + streak * recentLeaks
 *            + press * mediaFreedom + agePressure * age - loyalty * loyalty - fear (if in it)
 * Strong evidence makes a scandal (revealed, damage applied with force fading by age, the
 * `scandal` flag, a high-severity story); weak evidence only a rumor. The player can pre-empt
 * (release a controlled version), bury (holds leaks down for a while, but a burial that
 * surfaces is a cover-up: the story's impact is multiplied, the press feels played, and
 * `cover_up` is planted), or discredit a fresh leak (backfires on strong evidence). The
 * player's own leaks are traced against their poker face.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { plantFlag } from '../flags';
import { emitTemplate } from '../flags/templates';
import { clamp, roundTo } from '../math';
import { rngStream } from '../rng';
import type { ActorId } from '../state/ids';
import type { QueuedVerb, Secret, WorldState } from '../state/types';
import { newRumor } from './rumors';

export type SecretAction = 'preempt' | 'bury' | 'discredit';

/** Secrets the player knows about: held by them, or about them. */
export function knownToPlayer(s: WorldState, sec: Secret): boolean {
  return sec.holders.includes(s.player.actorId) || sec.about.includes(s.player.actorId);
}

function force(s: WorldState, content: ContentBundle, sec: Secret): number {
  const L = content.info.leaks;
  return Math.max(L.forceFloor, 1 - L.forceFade * Math.max(0, s.tick - sec.heldSince));
}

function plant(
  s: WorldState,
  content: ContentBundle,
  key: string,
  subject: string,
  strength: number,
  visible: boolean,
  source: string | null,
): void {
  plantFlag(
    s.flags,
    {
      key,
      subjects: [subject as ActorId],
      strength,
      visible,
      ttl: null,
      halfLife: 6,
      source: source as never,
    },
    s.tick,
    content.tunables.flags.replantGain,
  );
}

/**
 * The secret comes out. `controlled` is the player's own release (pre-empt): less damage and a
 * softer story, never a cover-up.
 */
function release(
  s: WorldState,
  content: ContentBundle,
  sec: Secret,
  by: string,
  emitter: Emitter | null,
  cause: GameEvent | null,
  controlled: boolean,
): void {
  const L = content.info.leaks;
  const H = content.info.handling;
  const subject = sec.about[0] ?? null;
  const strong = controlled || sec.evidence >= L.scandalEvidence;
  s.info.leakLog = [...s.info.leakLog.filter((t) => s.tick - t < L.streakWindow), s.tick];
  const emitLeak = (scandal: boolean): GameEvent | null => {
    const data = { secretId: sec.id, scandal, by };
    if (!emitter) return null;
    return cause
      ? emitter.emitFollowUp(cause, 'SecretLeaked', data)
      : emitter.emit('SecretLeaked', data, { actors: [] });
  };
  if (!strong) {
    // Weak evidence: only talk.
    const r = newRumor(
      s,
      content,
      L.rumorTopic,
      subject === null ? 'public' : `actor:${subject}`,
      'true',
      0.4,
    );
    r.origin = by as never;
    emitLeak(false);
    return;
  }
  sec.revealedTick = s.tick;
  const f = force(s, content, sec) * (controlled ? H.preempt.damageFactor : 1);
  const soc = s.nation.society;
  for (const a of sec.about) {
    const victim = s.actors[a as ActorId];
    if (!victim) continue;
    victim.powerBase = roundTo(clamp(victim.powerBase - (sec.damage.trust / 2) * f, 0, 100), 2);
    if (victim.id === s.player.actorId) {
      soc.approval = roundTo(clamp(soc.approval - sec.damage.approval * f, 0, 100), 2) + 0;
      soc.institutionalTrust = roundTo(
        clamp(soc.institutionalTrust - (sec.damage.trust / 5) * f, 0, 100),
        2,
      );
    }
  }
  const ev = emitLeak(true);
  if (subject !== null && s.actors[subject as ActorId])
    plant(s, content, `scandal:${subject}`, subject, roundTo(0.6 * f, 3), true, ev?.id ?? null);
  emitTemplate(
    s,
    content,
    emitter,
    cause,
    controlled ? H.preempt.template : L.scandalTemplate,
    subject,
    'leak',
  );
  const story = s.info.attention[s.info.attention.length - 1];
  if (story) sec.storyId = story.id;
  if (sec.buried && !controlled && story) {
    // A burial that surfaces: the story hits harder and the press feels played (Y5 backfire).
    story.coverUp = true;
    plant(s, content, `cover_up:${s.player.actorId}`, s.player.actorId, 0.8, true, ev?.id ?? null);
    for (const o of Object.values(s.info.outlets))
      o.access = roundTo(clamp(o.access + H.bury.pressAccess, 0, 1), 3);
  }
}

/** Aftermath: holders may leak what they hold. */
export function leakUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter,
  cause: GameEvent,
): void {
  const L = content.info.leaks;
  const H = content.info.handling;
  const recent = s.info.leakLog.filter((t) => s.tick - t < L.streakWindow).length;
  let leaked = 0;
  const secrets = [...s.info.secrets]
    .filter((x) => x.revealedTick === null)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const sec of secrets) {
    if (leaked >= L.maxPerCycle) break;
    const age = Math.max(0, s.tick - sec.heldSince);
    for (const holder of [...sec.holders].sort()) {
      if (holder === s.player.actorId) continue;
      const a = s.actors[holder as ActorId];
      if (!a || !a.alive) continue;
      const target = sec.about.find((x) => x !== holder) ?? sec.about[0];
      const resent = target ? (a.relations[target as ActorId]?.resentment ?? 0) : 0;
      const inIt = sec.about.includes(holder as ActorId);
      let chance =
        L.base +
        (L.grudge * clamp(resent, 0, 100)) / 100 +
        (L.price * a.traits.corruption) / 100 +
        L.streak * recent +
        (L.press * s.nation.society.mediaFreedom) / 100 +
        L.agePressure * age -
        (L.loyalty * a.traits.loyalty) / 100 -
        (inIt ? L.fear : 0);
      if (sec.buriedUntil !== null && s.tick < sec.buriedUntil) chance *= H.bury.hold;
      const roll = rngStream(s.rng, 'leaks').fork(`${s.tick}:${sec.id}:${holder}`).next();
      if (roll < chance) {
        release(s, content, sec, holder, emitter, cause, false);
        leaked++;
        break;
      }
    }
  }
}

/** The player handles a secret. Returns an error message, or null on success. */
export function handleSecret(
  s: WorldState,
  content: ContentBundle,
  secretId: string,
  action: SecretAction,
  emitter: Emitter,
): string | null {
  const H = content.info.handling;
  const sec = s.info.secrets.find((x) => x.id === secretId);
  if (!sec || !knownToPlayer(s, sec)) return `unknown secret ${secretId}`;
  const cost = H[action];
  const elite = 'elite' in cost ? cost.elite : 0;
  if (s.player.attention < cost.attention) return 'not enough Attention';
  if (s.player.capitals.elite < elite) return 'not enough capital';
  switch (action) {
    case 'preempt':
      if (sec.revealedTick !== null) return `secret ${secretId} is already out`;
      break;
    case 'bury':
      if (sec.revealedTick !== null) return `secret ${secretId} is already out`;
      break;
    case 'discredit': {
      const story = s.info.attention.find((x) => x.id === sec.storyId);
      if (sec.revealedTick === null || !story) return `nothing about ${secretId} is in the news`;
      break;
    }
  }
  s.player.attention -= cost.attention;
  s.player.capitals.elite -= elite;
  s.player.capital = s.player.capitals.public + s.player.capitals.elite;
  switch (action) {
    case 'preempt':
      release(s, content, sec, s.player.actorId, emitter, null, true);
      break;
    case 'bury':
      sec.buried = true;
      sec.buriedUntil = s.tick + H.bury.cycles;
      break;
    case 'discredit': {
      const story = s.info.attention.find((x) => x.id === sec.storyId);
      if (story) {
        if (sec.evidence >= H.discredit.backfireEvidence) {
          // The evidence holds up; attacking the messenger keeps the story alive.
          story.heat = roundTo(story.heat * (1 + H.discredit.heatCut / 2), 4);
          plant(
            s,
            content,
            `caught_denying:${s.player.actorId}`,
            s.player.actorId,
            0.6,
            false,
            null,
          );
        } else story.heat = roundTo(story.heat * (1 - H.discredit.heatCut), 4);
      }
      break;
    }
  }
  emitter.emit('SecretHandled', { secretId, action }, { actors: [s.player.actorId] });
  return null;
}

/**
 * After a verb resolves: the player's own leak may be traced back to them (section 14, poker
 * face and attribution). Plants `leaker_identified`, which the M9 dossier reads.
 */
export function attributionAfterVerb(
  s: WorldState,
  content: ContentBundle,
  item: QueuedVerb,
  tier: string,
  emitter: Emitter,
  parent: GameEvent,
): void {
  if (item.side !== 'player') return;
  const def = content.verbs.find((v) => v.id === item.verb);
  if (!def?.tags.includes('leak') || (tier !== 'success' && tier !== 'critical_success')) return;
  const p = content.info.attribution.traceBase * (1 - s.info.playerPokerFace / 100) * 2;
  const roll = rngStream(s.rng, 'leaks').fork(`trace:${s.tick}:${item.seq}`).next();
  if (roll >= p) return;
  const ev = emitter.emitFollowUp(parent, 'LeakTraced', { verb: item.verb });
  plant(s, content, `leaker_identified:${s.player.actorId}`, s.player.actorId, 0.7, true, ev.id);
}
