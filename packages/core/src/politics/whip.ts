/**
 * Whip count and vote resolution (section 8).
 *
 *   s = w1 ideoFit + w2 partyWhip + w3 constituency + w4 deal + w5 trust + w6 donors + w7 pressure
 *   p_yes = logistic(s / kVote)
 *
 * The preview (whipCount) uses no randomness. The real vote draws exactly once per legislator
 * from the 'votes' stream, in sorted legislator order; that single draw decides absence too.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { hashToUnit } from '../hash';
import { clamp, logistic } from '../math';
import { rngStream } from '../rng';
import type { LegislatorId, PartyId } from '../state/ids';
import type {
  Ideology,
  Legislator,
  Motion,
  ObservationLevel,
  VoteRecord,
  VoteTally,
  WorldState,
} from '../state/types';
import { thresholdMet } from './electoral';
import { ideologyDistance, lowerChamber } from './elections';

export type WhipCategory = 'yes' | 'leanYes' | 'undecided' | 'leanNo' | 'no';
export const WHIP_CATEGORIES: readonly WhipCategory[] = [
  'yes',
  'leanYes',
  'undecided',
  'leanNo',
  'no',
];

export interface WhipEntry {
  legislator: LegislatorId;
  partyId: PartyId;
  pYes: number;
  category: WhipCategory;
  buyable: boolean;
}

export interface RollCallEntry {
  legislator: LegislatorId;
  partyId: PartyId;
  vote: 'yes' | 'no' | 'abstain';
}

/** Seat-weighted ideology of a set of parties. */
export function blocPosition(s: WorldState, parties: readonly PartyId[]): Ideology {
  let seats = 0;
  const acc = { economic: 0, social: 0, national: 0, authority: 0 };
  for (const p of parties) {
    const party = s.parties[p];
    if (!party) continue;
    const w = Math.max(1, party.seats);
    seats += w;
    acc.economic += w * party.ideology.economic;
    acc.social += w * party.ideology.social;
    acc.national += w * party.ideology.national;
    acc.authority += w * party.ideology.authority;
  }
  const d = Math.max(1, seats);
  return {
    economic: acc.economic / d,
    social: acc.social / d,
    national: acc.national / d,
    authority: acc.authority / d,
  };
}

export function governmentParties(s: WorldState): PartyId[] {
  return (Object.keys(s.parties) as PartyId[]).sort().filter((p) => s.parties[p]?.inGovernment);
}

/** Does a yes vote support the player's government? (+1 yes, -1 against.) */
export function motionDirection(m: Motion): 1 | -1 {
  return m.kind === 'noConfidence' || m.kind === 'constructiveNoConfidence'
    ? -1
    : m.tabledBy === 'government'
      ? 1
      : -1;
}

function fit(content: ContentBundle, leg: Ideology, pos: Ideology): number {
  const scale = content.politics.whip.ideoFitScale;
  return clamp((scale - ideologyDistance(leg, pos)) / scale, -2, 1);
}

/** Ideological fit of a yes vote for this legislator. */
export function ideoFit(s: WorldState, content: ContentBundle, m: Motion, l: Legislator): number {
  const gov = blocPosition(s, governmentParties(s));
  switch (m.kind) {
    case 'confidence':
      return fit(content, l.ideology, gov);
    case 'noConfidence':
      return -fit(content, l.ideology, gov);
    case 'constructiveNoConfidence':
      return (
        (fit(content, l.ideology, blocPosition(s, m.successor)) - fit(content, l.ideology, gov)) / 2
      );
    default:
      return m.position ? fit(content, l.ideology, m.position) : 0;
  }
}

/**
 * Leverage from verbs (M4, shiftPosition) on the legislator's party and linked actor, in units
 * of the whip `pressure` term. Positive leverage pulls toward the government's side.
 */
export function leveragePull(
  s: WorldState,
  content: ContentBundle,
  l: Legislator,
  dir: number,
): number {
  const lev = s.verbs.leverage;
  const raw =
    (lev[`party:${l.partyId}`] ?? 0) + (l.actorId !== null ? (lev[`actor:${l.actorId}`] ?? 0) : 0);
  return (dir * raw) / content.verbEngine.leverage.whipScale;
}

/** Support score and p_yes for one legislator (pure, no RNG). */
export function supportFor(
  s: WorldState,
  content: ContentBundle,
  m: Motion,
  l: Legislator,
): { score: number; pYes: number } {
  const W = content.politics.whip;
  const w = { ...W.weights, ...(W.archetypeWeights[l.archetype] ?? {}) };
  const party = s.parties[l.partyId];
  const line = m.partyLines[l.partyId] ?? 'free';
  const confidenceStakes = m.tiedToConfidence || m.kind !== 'bill' ? W.confidenceWhipMultiplier : 1;
  const partyWhip =
    (line === 'yes' ? 1 : line === 'no' ? -1 : 0) *
    ((party?.cohesion ?? 50) / 100) *
    (l.loyalty / 100) *
    confidenceStakes;
  const dir = motionDirection(m);
  const trust = (dir * (l.trust - 50)) / 50;
  const score =
    w.ideoFit * ideoFit(s, content, m, l) +
    w.partyWhip * partyWhip +
    w.constituency * m.publicSupport +
    w.deal * 0 +
    w.trust * trust +
    w.donors * 0 +
    w.pressure * leveragePull(s, content, l, dir);
  return { score, pYes: logistic(score / W.kVote) };
}

export function categoryOf(p: number, content: ContentBundle): WhipCategory {
  const c = content.politics.whip.categories;
  return p > c.yes
    ? 'yes'
    : p > c.leanYes
      ? 'leanYes'
      : p > c.undecided
        ? 'undecided'
        : p > c.leanNo
          ? 'leanNo'
          : 'no';
}

function legislatorsOf(s: WorldState, m: Motion): Legislator[] {
  return (Object.keys(s.legislators) as LegislatorId[])
    .sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)))
    .map((id) => s.legislators[id])
    .filter((l): l is Legislator => l !== undefined && l.chamber === m.chamber);
}

/** The true whip count (no fog, no RNG). Repeated calls return identical results. */
export function whipCount(s: WorldState, content: ContentBundle, m: Motion): WhipEntry[] {
  const B = content.politics.whip.buyable;
  return legislatorsOf(s, m).map((l) => {
    const { pYes } = supportFor(s, content, m, l);
    const category = categoryOf(pYes, content);
    const cost = Math.max(0, content.politics.whip.categories.yes - pYes) * 100 * B.costPerPoint;
    const buyable =
      l.venality >= B.minVenality &&
      (category === 'undecided' || category === 'leanNo') &&
      cost <= s.player.capitals.elite;
    return { legislator: l.id, partyId: l.partyId, pYes, category, buyable };
  });
}

export interface FoggedWhipCount {
  counts: Record<WhipCategory | 'unknown', number>;
  buyable: number;
}

/** What the player sees: positions hidden below the party's observation threshold, blurred at it. */
export function foggedWhipCount(s: WorldState, content: ContentBundle, m: Motion): FoggedWhipCount {
  const W = content.politics.whip;
  const own = s.actors[s.player.actorId]?.partyId ?? null;
  const counts: Record<WhipCategory | 'unknown', number> = {
    yes: 0,
    leanYes: 0,
    undecided: 0,
    leanNo: 0,
    no: 0,
    unknown: 0,
  };
  let buyable = 0;
  for (const e of whipCount(s, content, m)) {
    const obs = s.info.observation[`party:${e.partyId}`]?.level ?? 0;
    /** The player always knows their own party well. */
    const OWN_PARTY_LEVEL = 3;
    const level = (e.partyId === own ? Math.max(obs, OWN_PARTY_LEVEL) : obs) as ObservationLevel;
    if (level < W.unknownBelowLevel) {
      counts.unknown++;
      continue;
    }
    let idx = WHIP_CATEGORIES.indexOf(e.category);
    if (level === W.unknownBelowLevel) {
      const h = hashToUnit('whip', e.legislator, m.id, s.tick);
      if (h < W.fogShiftChance)
        idx = clamp(idx + (h < W.fogShiftChance / 2 ? -1 : 1), 0, WHIP_CATEGORIES.length - 1);
    } else if (e.buyable) buyable++;
    const cat = WHIP_CATEGORIES[idx] ?? e.category;
    counts[cat]++;
  }
  return { counts, buyable };
}

/**
 * Hold the vote. One draw per legislator: below p_absent abstains/absent, otherwise yes when
 * the rescaled draw is below p_yes. Cross-pressured, timid members stay away more often.
 */
export function resolveVote(
  s: WorldState,
  content: ContentBundle,
  m: Motion,
): { record: VoteRecord; rollCall: RollCallEntry[] } {
  const A = content.politics.whip.absence;
  const stream = rngStream(s.rng, 'votes');
  const tally: VoteTally = { yes: 0, no: 0, abstain: 0 };
  const byParty: Record<PartyId, VoteTally> = {};
  const rollCall: RollCallEntry[] = [];
  for (const l of legislatorsOf(s, m)) {
    const { pYes } = supportFor(s, content, m, l);
    const closeness = 1 - Math.abs(2 * pYes - 1);
    const pAbsent = clamp(A.base + A.crossPressure * (1 - l.courage / 100) * closeness, 0, 0.9);
    const r = stream.next();
    const vote: RollCallEntry['vote'] =
      r < pAbsent ? 'abstain' : (r - pAbsent) / (1 - pAbsent) < pYes ? 'yes' : 'no';
    tally[vote]++;
    const bp = (byParty[l.partyId] ??= { yes: 0, no: 0, abstain: 0 });
    bp[vote]++;
    rollCall.push({ legislator: l.id, partyId: l.partyId, vote });
  }
  const members = lowerChamber(s).size;
  return {
    record: {
      motionId: m.id,
      kind: m.kind,
      tick: s.tick,
      tally,
      passed: thresholdMet(m.threshold, tally, members),
      byParty,
    },
    rollCall,
  };
}
