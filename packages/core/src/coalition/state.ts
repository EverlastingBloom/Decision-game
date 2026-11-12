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
    policy: { economic: 0, social: 0, national: 0, authority: 0 },
    nextSeq: 0,
    stats: { sessions: 0, breaches: 0, leaks: 0, exits: 0, splits: 0 },
  };
}

/** Seat-weighted ideology of a set of parties (the government's starting policy). */
export function seatWeightedIdeology(
  parties: Readonly<Record<PartyId, Party>>,
  members: readonly PartyId[],
): Ideology {
  const out = { economic: 0, social: 0, national: 0, authority: 0 };
  const seats = members.reduce((n, p) => n + (parties[p]?.seats ?? 0), 0);
  for (const p of [...members].sort()) {
    const party = parties[p];
    if (!party) continue;
    const w = seats > 0 ? party.seats / seats : 1 / members.length;
    for (const a of AXES) out[a] += party.ideology[a] * w;
  }
  for (const a of AXES) out[a] = Math.round(out[a] * 100) / 100 + 0; // no -0
  return out;
}

/** Enacting a bill moves government policy part of the way toward the bill's position. */
export function shiftPolicy(
  coalitionSys: CoalitionSystemState,
  position: Ideology,
  share: number,
): void {
  for (const a of AXES) {
    const v = coalitionSys.policy[a] + (position[a] - coalitionSys.policy[a]) * share;
    coalitionSys.policy[a] = Math.round(v * 100) / 100 + 0; // no -0
  }
}

/** Partners on the boycott rung or above (they vote against the government's bills). */
export function boycottingPartners(
  coalition: { ladder: Record<PartyId, LadderState> } | null,
): PartyId[] {
  if (!coalition) return [];
  const from = LADDER_STEPS.indexOf('boycott');
  return (Object.keys(coalition.ladder) as PartyId[])
    .sort()
    .filter((p) => LADDER_STEPS.indexOf(coalition.ladder[p]?.step ?? 'none') >= from);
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
