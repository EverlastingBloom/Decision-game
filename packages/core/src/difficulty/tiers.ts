/**
 * The rest of the section 17 tier table (M9): what changes at generation (advisor honesty, a
 * captured advisor, Day 50's crises), intel costs, the rumor false-rate, Habit Meter visibility,
 * and the save and curiosity policies the client enforces. Observation, odds, hidden resistance,
 * and volatility were wired in M1 and M2; cascade coupling scales sprout chances (D-139).
 */
import type { ContentBundle, VerbDef } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { adoptGoal } from '../actors/loop';
import { claimHolds } from '../info';
import { newRumor } from '../info/rumors';
import { clamp } from '../math';
import { rngStream } from '../rng';
import { startScenario } from '../scenarios';
import type { OfficeId } from '../state/ids';
import type { WorldState } from '../state/types';
import { quotaTargets, quotaTerm, termNumber } from './quotas';

export function tierOf(s: WorldState, content: ContentBundle) {
  return content.difficulty.tiers[s.difficulty.tier];
}

/** Holders of the advising offices (sorted by office). */
function advisors(s: WorldState, content: ContentBundle) {
  return Object.keys(content.actorEngine.advisors.offices)
    .sort()
    .flatMap((raw) => {
      const h = s.institutions.offices[`office:${raw}` as OfficeId]?.holder;
      const a = h ? s.actors[h] : undefined;
      return a ? [a] : [];
    });
}

/**
 * At generation, after the world is built: advisor honesty by tier, Day 50's captured advisor
 * and live crises, and the first term's quotas.
 */
export function applyTierStart(s: WorldState, content: ContentBundle): void {
  const T = tierOf(s, content);
  for (const a of advisors(s, content))
    a.traits.honesty = Math.round(clamp(a.traits.honesty + T.advisorHonestyShift, 0, 100));
  if (T.capturedAdvisor) {
    const first = advisors(s, content)[0];
    const above = content.actorEngine.advisors.longCon.foreignInfluenceAbove;
    if (first) {
      first.traits.foreignInfluence = Math.max(
        first.traits.foreignInfluence,
        above + CAPTURE_MARGIN,
      );
      // The patron's errand is the goal that matters most to them (the goal cap still holds).
      adoptGoal(
        first,
        {
          kind: 'serveForeignPatron',
          target: null,
          weight: 1,
          hidden: true,
          deadline: null,
        },
        content,
      );
    }
  }
  for (const c of T.start.crises) startScenario(s, content, null, null, c);
  s.pressure.quota.term = quotaTerm(s, content, termNumber(s, content));
  s.pressure.quota.targets = quotaTargets(content, s.difficulty.tier, s.pressure.quota.term);
}

/** How far past the capture line a guaranteed captured advisor sits. */
const CAPTURE_MARGIN = 10;

/** Capital cost scale for a verb: intel verbs cost more on harder tiers. */
export function intelCostScale(s: WorldState, content: ContentBundle, def: VerbDef): number {
  return def.tags.some((t) => content.difficulty.intelTags.includes(t))
    ? tierOf(s, content).intelCostScale
    : 1;
}

/** Can the player see their own Habit Meter and What They Think (section 16 fairness 1)? */
export function habitMeterVisible(s: WorldState, content: ContentBundle): boolean {
  switch (tierOf(s, content).habitMeter) {
    case 'visible':
      return true;
    case 'afterFirstTerm':
      return termNumber(s, content) > 1;
    case 'intel':
      // Earned: counterintelligence has mapped who reads you.
      return s.dossier.intel.length > 0;
  }
}

/**
 * Briefing: the tier's rumor false-rate. Now and then a rumor starts with nothing behind it: a
 * seeded topic whose claim does not hold, not already going round.
 */
export function baselessRumor(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): string | null {
  const chance = tierOf(s, content).baselessRumorChance;
  const r = rngStream(s.rng, 'rumors').fork(`baseless:${s.tick}`);
  if (r.next() >= chance) return null;
  const R = content.info.rumors;
  const live = new Set(s.info.rumors.map((x) => x.claim.topic));
  const pool = R.seeds.filter((seed) => {
    if (live.has(seed.topic)) return false;
    const topic = content.info.topics.find((t) => t.id === seed.claim);
    return !topic || !claimHolds(s, topic, s.nation.id);
  });
  const seed = pool[Math.floor(r.next() * pool.length)];
  if (!seed) return null;
  const rumor = newRumor(s, content, seed.topic, s.nation.id, 'false', seed.strength);
  if (emitter && cause)
    emitter.emitFollowUp(cause, 'RumorSpread', {
      rumorId: rumor.id,
      topic: rumor.claim.topic,
      subject: String(rumor.claim.subject),
    });
  return rumor.id;
}
