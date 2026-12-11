/**
 * Escalating quotas and the punishment ladder (section 17).
 *
 * - Each term sets minimum targets: base + perTerm x (quotaGrowth / growthUnit) x (term - 1), never
 *   past the metric's limit. Statesman (quotaGrowth = growthUnit) gives the spec's example table.
 *   Day 50 starts `quotaTermOffset` terms in. Coalition cohesion is the seat-weighted cohesion of
 *   the governing parties.
 * - At the end of a term (its last cycle's Aftermath), a term that misses any target is a strike
 *   (the spec counts "a miss of one metric" as a strike; several misses in one term are still one
 *   strike, so the ladder is climbed term by term); a successful term takes one strike off.
 * - The ladder: 1 strike, coalition and press warnings; 2, a no-confidence motion is tabled (a
 *   party spill threat where the constitution has no confidence votes); 3, external intervention
 *   by what was missed (lenders when growth or debt, the generals when stability), else a forced
 *   early election.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { plantFlag } from '../flags';
import { emitTemplate } from '../flags/templates';
import { roundTo } from '../math';
import { tableNoConfidence, type PolEvent } from '../politics/procedure';
import type { PartyId } from '../state/ids';
import type { QuotaRecord, WorldState } from '../state/types';
import { readMetric } from '../telemetry';

export function termNumber(s: WorldState, content: ContentBundle): number {
  return Math.floor((s.tick - 1) / content.tunables.engine.cyclesPerTerm) + 1;
}

export function isLastCycleOfTerm(s: WorldState, content: ContentBundle): boolean {
  return s.tick % content.tunables.engine.cyclesPerTerm === 0;
}

/** The quota term a run is in (Day 50 starts deeper). */
export function quotaTerm(
  s: WorldState,
  content: ContentBundle,
  term = termNumber(s, content),
): number {
  return term + content.difficulty.tiers[s.difficulty.tier].start.quotaTermOffset;
}

/** Targets for a quota term. */
export function quotaTargets(
  content: ContentBundle,
  tier: WorldState['difficulty']['tier'],
  term: number,
): Record<string, number> {
  const Q = content.difficulty.quotas;
  const growth = content.difficulty.tiers[tier].quotaGrowth / Q.growthUnit;
  const out: Record<string, number> = {};
  for (const m of Q.metrics) {
    const v = m.base + m.perTerm * growth * (term - 1);
    out[m.id] = roundTo(m.perTerm >= 0 ? Math.min(v, m.limit) : Math.max(v, m.limit), 2);
  }
  return out;
}

/** Seat-weighted cohesion of the governing parties (the player's party when none govern). */
export function coalitionCohesion(s: WorldState): number {
  const gov = (Object.keys(s.parties).sort() as PartyId[]).filter(
    (p) => s.parties[p]?.inGovernment,
  );
  const own = s.actors[s.player.actorId]?.partyId ?? null;
  const ids = gov.length > 0 ? gov : own ? [own] : [];
  let seats = 0;
  let sum = 0;
  for (const p of ids) {
    const party = s.parties[p];
    if (!party) continue;
    const w = Math.max(1, party.seats);
    seats += w;
    sum += w * party.cohesion;
  }
  return seats > 0 ? roundTo(sum / seats, 2) : 0;
}

/** The metrics a set of targets is missing right now. */
export function quotaMisses(
  s: WorldState,
  content: ContentBundle,
  targets: Readonly<Record<string, number>>,
): string[] {
  const missed: string[] = [];
  for (const m of content.difficulty.quotas.metrics) {
    const target = targets[m.id];
    if (target === undefined) continue;
    const v = m.id === 'coalitionCohesion' ? coalitionCohesion(s) : readMetric(s, m.path ?? '');
    if (m.direction === 'min' ? v < target : v > target) missed.push(m.id);
  }
  return missed;
}

/**
 * Aftermath: at the end of a term, judge it and climb or descend the ladder. Returns the record
 * (null mid-term) and any politics events the phase machine must emit (a tabled motion).
 */
export function quotaUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): { record: QuotaRecord | null; politics: PolEvent[] } {
  if (!isLastCycleOfTerm(s, content)) return { record: null, politics: [] };
  const Q = s.pressure.quota;
  const L = content.difficulty.quotas.ladder;
  const missed = quotaMisses(s, content, Q.targets);
  Q.strikes = missed.length > 0 ? Math.min(MAX_STRIKES, Q.strikes + 1) : Math.max(0, Q.strikes - 1);
  const rung = missed.length > 0 ? Q.strikes : 0;
  const politics: PolEvent[] = [];
  const say = (template: string): void => {
    emitTemplate(s, content, emitter, cause, template, null, 'quota');
  };
  if (rung === 1) for (const t of L.warning) say(t);
  if (rung === 2) {
    const pending = s.politics.motions.some(
      (m) => m.kind === 'noConfidence' || m.kind === 'constructiveNoConfidence',
    );
    if (s.constitution.confidence.required && !pending && !s.coalitionSys.formation) {
      say(L.noConfidence);
      const m = tableNoConfidence(s, content, s.tick + 1);
      politics.push({
        kind: 'MotionTabled',
        data: {
          motionId: m.id,
          motionKind: m.kind,
          tabledBy: m.tabledBy,
          voteTick: m.voteTick,
          successor: [...m.successor],
        },
      });
    } else {
      say(L.spillThreat);
      // M10 slice 3b: the threat can become a real spill (the leadership_spill scenario).
      if (L.spillScenario !== undefined)
        plantFlag(
          s.flags,
          {
            key: `scenario_request:${L.spillScenario}`,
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
    }
  }
  if (rung === 3) {
    if (missed.includes('gdpGrowth') || missed.includes('debtToGdp')) say(L.imf);
    else if (missed.includes('stability')) say(L.militaryUltimatum);
    else {
      say(L.forcedElection);
      s.politics.snapPending = true;
    }
  }
  const record: QuotaRecord = {
    term: Q.term,
    targets: { ...Q.targets },
    missed,
    strikes: Q.strikes,
    rung,
  };
  Q.history.push(record);
  Q.term += 1;
  Q.targets = quotaTargets(content, s.difficulty.tier, Q.term);
  return { record, politics };
}

const MAX_STRIKES = 3;
