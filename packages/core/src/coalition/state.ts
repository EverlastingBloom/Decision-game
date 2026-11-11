/**
 * Coalition system state (M5): constructors used by world generation, government formation,
 * and the v4 -> v5 migration. No politics imports here, so politics may depend on it.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { RngStream } from '../rng';
import type { PartyId, Tick } from '../state/ids';
import type {
  CoalitionSystemState,
  Ideology,
  LadderState,
  LadderStep,
  Party,
} from '../state/types';

const AXES: readonly (keyof Ideology)[] = ['economic', 'social', 'national', 'authority'];

/** The reaction ladder in order (section 9). */
export const LADDER_STEPS: readonly LadderStep[] = [
  'none',
  'privateComplaint',
  'publicWarning',
  'ultimatum',
  'boycott',
  'resignation',
  'exit',
];

export function emptyCoalitionSys(
  parties: Readonly<Record<PartyId, Party>>,
  content: ContentBundle,
): CoalitionSystemState {
  const credibility: Record<PartyId, number> = {};
  for (const p of (Object.keys(parties) as PartyId[]).sort())
    credibility[p] = content.coalition.partners.initialCredibility;
  return {
    sessions: [],
    formation: null,
    credibility,
    playerBreaches: 0,
    nextSeq: 0,
    stats: { sessions: 0, breaches: 0, leaks: 0, exits: 0, splits: 0 },
  };
}

/** A partner at the bottom of the reaction ladder. */
export function calmLadder(tick: Tick): LadderState {
  return { step: 'none', grievance: 0, since: tick, deadline: null };
}

/** Issue weights w_k per axis, drawn in sorted party order, rounded to 0.01. */
export function seedSalience(
  parties: Record<PartyId, Party>,
  content: ContentBundle,
  r: RngStream,
): void {
  const { min, max } = content.coalition.salience;
  for (const id of (Object.keys(parties) as PartyId[]).sort()) {
    const p = parties[id];
    if (!p) continue;
    const w = { economic: 0, social: 0, national: 0, authority: 0 };
    for (const axis of AXES) w[axis] = Math.round((min + r.next() * (max - min)) * 100) / 100;
    p.salience = w;
  }
}
