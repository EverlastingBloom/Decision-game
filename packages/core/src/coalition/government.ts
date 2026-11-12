/**
 * Government formation (section 9, algorithm steps 1 to 6) replacing the M3 placeholder.
 *
 * 1. The formateur is the largest party (ties: vote share, then id); the content can name
 *    another rule later. 2-4. `bestGovernment` takes the top-scored feasible set from the
 *    formation enumerator (partner red lines respected), or the formateur alone if none.
 * 5. When the player's party is the formateur after an election, it governs as a caretaker
 *    (alone) while the player negotiates at the table (`OpenNegotiation`, purpose formation);
 *    an agreed session forms the government from the formateur and everyone who accepted, and
 *    what they agreed becomes clauses. The opposition does not table no-confidence motions
 *    during formation. 6. At the deadline the content fallback applies: a grand coalition
 *    (default), a minority government, or a new election.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { applyGovernment, type Government } from '../politics/elections';
import type { PartyId } from '../state/ids';
import type { FormationProcess, NegotiationSession, Party, WorldState } from '../state/types';
import { clausesFromAgreement } from './compliance';
import { enumerateFormations, leaderEgo, partnerVeto } from './formation';

function sortedParties(parties: Readonly<Record<PartyId, Party>>): PartyId[] {
  return (Object.keys(parties) as PartyId[]).sort();
}

/** The largest party (ties: vote share, then id), skipping `exclude`. */
export function largestParty(
  parties: Readonly<Record<PartyId, Party>>,
  exclude: readonly PartyId[] = [],
): PartyId | null {
  return (
    sortedParties(parties)
      .filter((p) => !exclude.includes(p))
      .sort(
        (a, b) =>
          (parties[b]?.seats ?? 0) - (parties[a]?.seats ?? 0) ||
          (parties[b]?.voteShare ?? 0) - (parties[a]?.voteShare ?? 0) ||
          (a < b ? -1 : 1),
      )[0] ?? null
  );
}

/**
 * The government a formateur builds on default terms: the best feasible set containing it
 * (red lines respected), or the formateur alone (a minority government) if there is none.
 */
export function bestGovernment(
  parties: Readonly<Record<PartyId, Party>>,
  content: ContentBundle,
  majority: number,
  formateur: PartyId,
  opts: { exclude?: readonly PartyId[]; ego?: Readonly<Record<PartyId, number>> } = {},
): Government {
  const pool: Record<PartyId, Party> = {};
  for (const p of sortedParties(parties))
    if (!(opts.exclude ?? []).includes(p) || p === formateur) pool[p] = parties[p] as Party;
  const best = enumerateFormations({
    parties: pool,
    ego: opts.ego ?? {},
    majority,
    def: content.coalition.formation,
    formateur,
  })[0];
  if (best) return { formateur, members: best.members, seats: best.seats };
  return { formateur, members: [formateur], seats: parties[formateur]?.seats ?? 0 };
}

/** Formateur plus the largest parties that will sit with it, until a majority (or nobody is left). */
export function grandCoalition(s: WorldState, formateur: PartyId): Government {
  const members: PartyId[] = [formateur];
  let seats = s.parties[formateur]?.seats ?? 0;
  const majority = s.institutions.legislature.majority;
  const others = sortedParties(s.parties)
    .filter((p) => p !== formateur && (s.parties[p]?.seats ?? 0) > 0)
    .sort((a, b) => (s.parties[b]?.seats ?? 0) - (s.parties[a]?.seats ?? 0) || (a < b ? -1 : 1));
  for (const p of others) {
    if (seats >= majority) break;
    if (partnerVeto(s.parties, [...members, p])) continue;
    members.push(p);
    seats += s.parties[p]?.seats ?? 0;
  }
  return { formateur, members: members.sort(), seats };
}

/** The player's party governs alone as a caretaker while it negotiates (after an election). */
export function startFormation(
  s: WorldState,
  content: ContentBundle,
  formateur: PartyId,
): Government {
  const caretaker: Government = {
    formateur,
    members: [formateur],
    seats: s.parties[formateur]?.seats ?? 0,
  };
  applyGovernment(s, caretaker, s.tick, content);
  s.coalitionSys.formation = {
    formateur,
    startedTick: s.tick,
    deadline: s.tick + content.coalition.formation.deadlineCycles,
    attempt: (s.coalitionSys.formation?.attempt ?? 0) + 1,
    target: null,
  };
  return caretaker;
}

/** The formation in progress, read fresh (callers that just started one need this). */
export function activeFormation(s: WorldState): FormationProcess | null {
  return s.coalitionSys.formation;
}

/** The starting positions the formateur sees (the top few feasible sets). */
export function formationOptions(s: WorldState, content: ContentBundle): PartyId[][] {
  const f = s.coalitionSys.formation;
  if (!f) return [];
  return enumerateFormations({
    parties: s.parties,
    ego: leaderEgo(s),
    majority: s.institutions.legislature.majority,
    def: content.coalition.formation,
    formateur: f.formateur,
  })
    .slice(0, content.coalition.formation.present.max)
    .map((o) => o.members);
}

function emitFormed(
  s: WorldState,
  emitter: Emitter | null,
  cause: GameEvent | null,
  gov: Government,
): void {
  if (!emitter) return;
  const data = { formateur: gov.formateur, members: [...gov.members], seats: gov.seats };
  if (cause) emitter.emitFollowUp(cause, 'GovernmentFormed', data, { actors: [s.player.actorId] });
  else emitter.emit('GovernmentFormed', data, { actors: [s.player.actorId] });
}

/** An agreed formation session forms the government; the agreement becomes clauses. */
/**
 * Mid-term rebuilding (section 9 kingmaker: "replace it by courting another partner"): a
 * government led by the player's party that has lost its majority may court new partners.
 */
export function canCourtPartners(s: WorldState): boolean {
  if (s.coalitionSys.formation) return false;
  const own = s.actors[s.player.actorId]?.partyId;
  if (!own || !s.parties[own]?.inGovernment) return false;
  if (s.coalition && s.coalition.formateur !== own) return false;
  const seats = (Object.keys(s.parties) as PartyId[])
    .filter((p) => s.parties[p]?.inGovernment)
    .reduce((n, p) => n + (s.parties[p]?.seats ?? 0), 0);
  return seats < s.institutions.legislature.majority;
}

/**
 * An agreed formation session forms the government (after an election) or widens it (a
 * minority government rebuilding mid-term). The agreement becomes clauses either way.
 */
export function concludeFormation(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  ses: NegotiationSession,
): Government | null {
  if (ses.purpose !== 'formation' || ses.status !== 'agreed') return null;
  const f = s.coalitionSys.formation;
  const own = s.actors[s.player.actorId]?.partyId;
  const formateur = f?.formateur ?? s.coalition?.formateur ?? own;
  if (!formateur) return null;
  const base = f
    ? [f.formateur]
    : (Object.keys(s.parties) as PartyId[]).filter((p) => s.parties[p]?.inGovernment);
  const members = [...new Set([formateur, ...base, ...ses.accepted])].sort();
  if (partnerVeto(s.parties, members)) return null;
  const gov: Government = {
    formateur,
    members,
    seats: members.reduce((n, p) => n + (s.parties[p]?.seats ?? 0), 0),
  };
  applyGovernment(s, gov, s.tick, content);
  s.coalitionSys.formation = null;
  clausesFromAgreement(s, content, emitter, ses);
  emitFormed(s, emitter, null, gov);
  return gov;
}

/** Aftermath: a formation past its deadline falls back as the content says. */
export function formationUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const f = s.coalitionSys.formation;
  if (!f || s.tick < f.deadline) return;
  // Talks still open for this formation end with it.
  for (const ses of s.coalitionSys.sessions)
    if (ses.status === 'open' && ses.purpose === 'formation') ses.status = 'failed';
  s.coalitionSys.formation = null;
  const fallback = content.coalition.formation.fallback;
  const out = (data: { formateur: string; fallback: string }): void => {
    if (!emitter) return;
    if (cause) emitter.emitFollowUp(cause, 'FormationFailed', data, { actors: [s.player.actorId] });
    else emitter.emit('FormationFailed', data, { actors: [s.player.actorId] });
  };
  out({ formateur: f.formateur, fallback });
  if (fallback === 'grand') {
    const gov = grandCoalition(s, f.formateur);
    applyGovernment(s, gov, s.tick, content);
    emitFormed(s, emitter, cause, gov);
  } else if (fallback === 'election') {
    s.politics.snapPending = true;
  }
  // 'minority': the caretaker simply stays.
}
