/**
 * The second chamber, the presidency, impeachment, and cohabitation (section 8), M10 slice 6b
 * (D-118).
 *
 * Second chamber: bicameral constitutions keep the upper chamber's seats by party
 * (`legislature.upper`, allocated at every election from the national vote under its own rule;
 * district rules fall back to largest remainder). It votes by party bloc: each member holds the
 * party line with `upper.lineHold`, and a free vote goes yes when the party sits near the bill.
 * Bills pass it at the second-chamber stage; a filibuster rule makes a bill short of cloture
 * wait, and die after a few waits. Veto overrides need both chambers.
 *
 * Presidency (presidential and semi-presidential regimes): a two-round election from the
 * national vote (the top two; every other party's voters go to the nearer finalist). Under a
 * presidential regime you are the president: your party governs alone whatever the chambers
 * hold, there is no confidence vote, and losing the run-off ends the run. Under a dual
 * executive the president is a party's candidate; when that party is outside your government,
 * it is cohabitation: the president vetoes more, keeps the decree, and dissolves the assembly
 * (warning first) when your approval sags.
 *
 * Impeachment: where the constitution enables it (outside parliamentary regimes, where the
 * confidence vote does that job), the opposition tables it a cycle ahead when it holds the
 * initiating chamber and you look weak or scandal-struck; the chamber votes; then the trial
 * (the upper chamber by party blocs, or a court) convicts by the constitution's threshold.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { largestParty } from '../coalition/government';
import { getFlag } from '../flags';
import { clamp } from '../math';
import { rngStream } from '../rng';
import type { BillId, ChamberId, PartyId } from '../state/ids';
import { brand } from '../state/ids';
import type {
  Ideology,
  Motion,
  PartyLine,
  Presidency,
  ThresholdRule,
  UpperChamber,
  VoteTally,
  WorldState,
} from '../state/types';
import { ideologyDistance, majorityOf } from './elections';
import {
  allocateDHondt,
  allocateLargestRemainder,
  allocateSainteLague,
  thresholdMet,
} from './electoral';

const partyIds = (s: WorldState): PartyId[] => (Object.keys(s.parties) as PartyId[]).sort();

// ---------------------------------------------------------------------------------------------
// The second chamber
// ---------------------------------------------------------------------------------------------

/** The constitution's upper chamber, if it has one. */
export function upperDef(s: WorldState) {
  return s.constitution.chambers.find((c) => c.role === 'upper') ?? null;
}

/** Seat the upper chamber from the national vote (percent by party). */
export function seatUpper(s: WorldState, votesPct: Readonly<Record<PartyId, number>>): void {
  const def = upperDef(s);
  if (!def) {
    s.institutions.legislature.upper = null;
    return;
  }
  const rule = s.constitution.electoral[def.id];
  const votes: Record<string, number> = {};
  for (const p of partyIds(s)) votes[p] = Math.max(0, votesPct[p] ?? 0);
  const threshold = rule?.threshold ?? 0;
  const alloc =
    rule?.system === 'dhondt'
      ? allocateDHondt(votes, def.size, threshold)
      : rule?.system === 'sainteLague'
        ? allocateSainteLague(votes, def.size, threshold)
        : // District, ranked, and college rules have no districts here: largest remainder.
          allocateLargestRemainder(votes, def.size, threshold);
  const seats: Record<PartyId, number> = {};
  for (const p of partyIds(s)) seats[p] = alloc[p] ?? 0;
  const upper: UpperChamber = {
    chamber: brand<ChamberId>(`chamber:${def.id}`),
    size: def.size,
    majority: majorityOf(def.size),
    seats,
  };
  s.institutions.legislature.upper = upper;
}

/**
 * A party-bloc vote in the upper chamber. `holdOf` may lower a party's hold on its line (members
 * who cross). Deterministic: one draw per seat from the `votes` stream, keyed by the vote.
 */
export function upperVote(
  s: WorldState,
  content: ContentBundle,
  key: string,
  lines: Readonly<Record<PartyId, PartyLine>>,
  position: Ideology | null,
  holdOf?: (p: PartyId, line: PartyLine) => number,
): VoteTally {
  const U = content.politics.upper;
  const up = s.institutions.legislature.upper;
  const tally: VoteTally = { yes: 0, no: 0, abstain: 0 };
  if (!up) return tally;
  for (const p of Object.keys(up.seats).sort() as PartyId[]) {
    const n = up.seats[p] ?? 0;
    const party = s.parties[p];
    let line = lines[p] ?? 'free';
    if (line === 'free')
      line =
        party && position && ideologyDistance(party.ideology, position) <= U.freeDistance
          ? 'yes'
          : 'no';
    const hold = holdOf ? holdOf(p, line) : U.lineHold;
    const r = rngStream(s.rng, 'votes').fork(`upper|${key}|${p}`);
    for (let i = 0; i < n; i++) {
      const keep = r.next() < hold;
      const yes = line === 'yes' ? keep : !keep;
      if (yes) tally.yes += 1;
      else tally.no += 1;
    }
  }
  return tally;
}

/** The lines parties take on a government bill in the upper chamber. */
export function upperLines(s: WorldState): Record<PartyId, PartyLine> {
  const lines: Record<PartyId, PartyLine> = {};
  for (const p of partyIds(s)) lines[p] = s.parties[p]?.inGovernment ? 'yes' : 'free';
  return lines;
}

export interface UpperOutcome {
  /** null: no filibuster rule, or cloture held. */
  cloture: { tally: VoteTally; held: boolean } | null;
  tally: VoteTally | null;
  passed: boolean;
  /** Held back by a filibuster this cycle (not killed yet). */
  waiting: boolean;
}

/** A bill at the second-chamber stage: cloture first under a filibuster rule, then the vote. */
export function upperStage(
  s: WorldState,
  content: ContentBundle,
  billId: BillId,
  position: Ideology | null,
  threshold: ThresholdRule,
): UpperOutcome {
  const up = s.institutions.legislature.upper;
  if (!up) return { cloture: null, tally: null, passed: true, waiting: false };
  const lines = upperLines(s);
  const P = s.constitution.procedure;
  let cloture: UpperOutcome['cloture'] = null;
  if (P.filibuster && P.cloture) {
    const tally = upperVote(s, content, `cloture|${billId}|${s.tick}`, lines, position);
    const held = thresholdMet(P.cloture, tally, up.size);
    cloture = { tally, held };
    if (!held) {
      const pres = s.politics.presidency;
      const waited = (pres?.filibustered[billId] ?? 0) + 1;
      if (pres) pres.filibustered = { ...pres.filibustered, [billId]: waited };
      return {
        cloture,
        tally: null,
        passed: false,
        waiting: waited < content.politics.upper.filibusterCycles,
      };
    }
  }
  const tally = upperVote(s, content, `bill|${billId}|${s.tick}`, lines, position);
  const pres = s.politics.presidency;
  if (pres && pres.filibustered[billId] !== undefined) {
    const { [billId]: _gone, ...rest } = pres.filibustered;
    pres.filibustered = rest;
  }
  return { cloture, tally, passed: thresholdMet(threshold, tally, up.size), waiting: false };
}

// ---------------------------------------------------------------------------------------------
// The presidency
// ---------------------------------------------------------------------------------------------

/** Does this constitution elect a president of its own (outside parliament)? */
export function electsPresident(s: WorldState): boolean {
  return (
    s.constitution.regime !== 'parliamentary' && s.constitution.headOfState.elected === 'direct'
  );
}

/** Cohabitation: a dual executive whose president's party is outside your government. */
export function cohabitation(s: WorldState): boolean {
  const pres = s.politics.presidency;
  if (s.constitution.regime !== 'semiPresidential' || !pres?.party) return false;
  return !s.parties[pres.party]?.inGovernment;
}

/**
 * The two-round run-off from a national vote: the top two, then everyone else's voters split
 * between them by closeness (D-137: all of a party's voters used to go to the nearer finalist, so
 * a point of ideology decided the presidency and the vote and your record hardly counted).
 */
export function runoff(
  s: WorldState,
  content: ContentBundle,
  votesPct: Readonly<Record<PartyId, number>>,
): { finalists: PartyId[]; shares: Record<PartyId, number>; winner: PartyId } | null {
  // The sitting president's party carries an incumbency edge into both rounds, and the
  // government's standing with the public when the president is part of it.
  const sitting = s.politics.presidency?.party ?? null;
  const P = content.politics.presidency;
  const record =
    sitting && s.parties[sitting]?.inGovernment
      ? P.approvalPull * (s.nation.society.approval - P.approvalPivot)
      : 0;
  const first: Record<PartyId, number> = {};
  for (const p of partyIds(s))
    first[p] = Math.max(0, (votesPct[p] ?? 0) + (p === sitting ? P.incumbency + record : 0));
  const ids = partyIds(s).filter((p) => (votesPct[p] ?? 0) > 0);
  const ranked = [...ids].sort((a, b) => (first[b] ?? 0) - (first[a] ?? 0) || (a < b ? -1 : 1));
  const [a, b] = ranked;
  if (!a) return null;
  if (!b) return { finalists: [a], shares: { [a]: 100 } as Record<PartyId, number>, winner: a };
  const pa = s.parties[a];
  const pb = s.parties[b];
  let va = first[a] ?? 0;
  let vb = first[b] ?? 0;
  for (const p of ranked.slice(2)) {
    const party = s.parties[p];
    if (!party || !pa || !pb) continue;
    const da = ideologyDistance(party.ideology, pa.ideology);
    const db = ideologyDistance(party.ideology, pb.ideology);
    const turnout = P.transfer * (votesPct[p] ?? 0);
    const toA = da + db > 0 ? db / (da + db) : 0.5;
    va += turnout * toA;
    vb += turnout * (1 - toA);
  }
  const total = va + vb || 1;
  const shares = {
    [a]: Math.round((va / total) * 1000) / 10,
    [b]: Math.round((vb / total) * 1000) / 10,
  } as Record<PartyId, number>;
  return { finalists: [a, b], shares, winner: va >= vb ? a : b };
}

/** The presidency at the start (null where nobody is elected president). */
export function seedPresidency(
  s: WorldState,
  content: ContentBundle,
  votesPct: Readonly<Record<PartyId, number>>,
  playerParty: PartyId | null,
): Presidency | null {
  if (!electsPresident(s)) return null;
  const r = runoff(s, content, votesPct);
  const party =
    s.constitution.regime === 'presidential' ? playerParty : (r?.winner ?? largestParty(s.parties));
  return {
    party,
    // Counted like the chambers' first term (from cycle 0), so equal terms fall together.
    nextElectionTick: s.tick - 1 + s.constitution.headOfState.termTicks,
    lastRunoff: r ? { tick: s.tick, finalists: r.finalists, shares: r.shares } : null,
    dissolveAt: null,
    filibustered: {},
  };
}

export function presidencyDue(s: WorldState): boolean {
  const pres = s.politics.presidency;
  return !!pres && s.tick >= pres.nextElectionTick;
}

/**
 * Hold the presidential run-off. Returns whether the player lost office (presidential regime:
 * your party is not the winner).
 */
export function presidentialElection(
  s: WorldState,
  content: ContentBundle,
  votesPct: Readonly<Record<PartyId, number>>,
  playerParty: PartyId | null,
): { winner: PartyId | null; shares: Record<PartyId, number>; lost: boolean } {
  const pres = s.politics.presidency;
  const r = runoff(s, content, votesPct);
  if (!pres || !r) return { winner: null, shares: {}, lost: false };
  pres.lastRunoff = { tick: s.tick, finalists: r.finalists, shares: r.shares };
  pres.nextElectionTick = s.tick + s.constitution.headOfState.termTicks;
  pres.dissolveAt = null;
  const lost = s.constitution.regime === 'presidential' && r.winner !== playerParty;
  if (s.constitution.regime !== 'presidential') pres.party = r.winner;
  return { winner: r.winner, shares: r.shares, lost };
}

// ---------------------------------------------------------------------------------------------
// Cohabitation
// ---------------------------------------------------------------------------------------------

/** The veto holder's position and distance rule (a dual executive's president). */
export function presidentialVeto(
  s: WorldState,
  content: ContentBundle,
): { position: Ideology; distance: number } | null {
  const pres = s.politics.presidency;
  if (s.constitution.regime !== 'semiPresidential' || !pres?.party) return null;
  const party = s.parties[pres.party];
  if (!party) return null;
  return {
    position: party.ideology,
    distance: cohabitation(s)
      ? content.politics.cohabitation.vetoDistance
      : content.politics.veto.distance,
  };
}

export type CohabitationEvent =
  | { kind: 'DissolutionWarned'; data: { president: string; atTick: number } }
  | { kind: 'AssemblyDissolved'; data: { president: string } };

/**
 * Aftermath: a president in cohabitation with the dissolution power warns, then dissolves the
 * assembly while your approval stays low (the snap election follows).
 */
export function cohabitationUpkeep(s: WorldState, content: ContentBundle): CohabitationEvent[] {
  const pres = s.politics.presidency;
  const C = content.politics.cohabitation;
  if (!pres?.party) return [];
  const can =
    cohabitation(s) &&
    s.constitution.headOfState.powers.includes('dissolve') &&
    s.constitution.snapElection.whoCalls === 'headOfState' &&
    !s.politics.snapPending &&
    s.tick >= s.politics.snapCallableFromTick;
  const low = s.nation.society.approval < C.dissolveApprovalBelow;
  if (pres.dissolveAt !== null) {
    if (s.tick < pres.dissolveAt) return [];
    pres.dissolveAt = null;
    if (!can || !low) return [];
    s.politics.snapPending = true;
    return [{ kind: 'AssemblyDissolved', data: { president: pres.party } }];
  }
  if (!can || !low) return [];
  pres.dissolveAt = s.tick + C.warning;
  return [{ kind: 'DissolutionWarned', data: { president: pres.party, atTick: pres.dissolveAt } }];
}

// ---------------------------------------------------------------------------------------------
// Impeachment
// ---------------------------------------------------------------------------------------------

/** The scandal weighing on you: the strongest `scandal:<you>` flag. */
export function scandalOnPlayer(s: WorldState): number {
  const key = `scandal:${s.player.actorId}`;
  return getFlag(s.flags, key)?.strength ?? 0;
}

/** May the opposition move to impeach? */
export function impeachable(s: WorldState): boolean {
  const I = s.constitution.impeachment;
  return I.enabled && s.constitution.regime !== 'parliamentary';
}

/** Party lines on impeachment: your party (and partners) stand by you, the rest move against. */
export function impeachmentLines(s: WorldState): Record<PartyId, PartyLine> {
  const lines: Record<PartyId, PartyLine> = {};
  for (const p of partyIds(s)) lines[p] = s.parties[p]?.inGovernment ? 'no' : 'yes';
  return lines;
}

/** The trial: the upper chamber by party blocs, or a court. Returns whether it convicts. */
export function impeachmentTrial(
  s: WorldState,
  content: ContentBundle,
  m: Motion,
): { convicted: boolean; tally: VoteTally | null; p: number | null } {
  const I = content.politics.impeachment;
  const C = s.constitution.impeachment;
  const up = s.institutions.legislature.upper;
  if (C.trial !== 'court' && up && `chamber:${C.trial}` === up.chamber) {
    const approval = s.nation.society.approval;
    // Opposition senators cross to you more when you are popular.
    const cross = clamp(I.crossBase + (approval / 100) * I.approvalPull, 0, 1);
    const tally = upperVote(s, content, `trial|${m.id}`, impeachmentLines(s), null, (p, line) =>
      line === 'yes' && !s.parties[p]?.inGovernment ? 1 - cross : content.politics.upper.lineHold,
    );
    return { convicted: thresholdMet(C.threshold, tally, up.size), tally, p: null };
  }
  const p = clamp(I.court.base + scandalOnPlayer(s) * I.court.scandalWeight, 0, 1);
  const roll = rngStream(s.rng, 'votes').fork(`trial|${m.id}`).next();
  return { convicted: roll < p, tally: null, p };
}
