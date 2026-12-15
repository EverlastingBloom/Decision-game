/**
 * Fragmentation dynamics (section 9): party cohesion, faction splits, poaching, mergers, and
 * expulsions. Seats move between parties mid-term; the chamber size never changes.
 *
 * Cohesion (0..100) falls each cycle when a governing party's ideology is far from government
 * policy, when visible scandal flags name the party, and with every ambitious deputy who sees
 * an opening; it recovers slowly toward a baseline. Below the split threshold a faction may
 * break away with a share of the seats, led by the party's most ambitious member. Poaching
 * (a successful Reward, Persuade, or Bribe with `poach: true` on a seated actor of another
 * party) moves that member to the player's party. Small, close opposition parties may merge.
 * The player may expel a member of their own party, who crosses to the nearest other party
 * holding a grudge. Deterministic: sorted ids, forks of the 'coalition' stream per tick.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { addMemory } from '../actors/memory';
import type { Emitter } from '../engine/bus';
import type { EventDataMap, GameEvent } from '../engine/events';
import { clamp } from '../math';
import { retargetSubject } from '../flags';
import { rngStream } from '../rng';
import type { ActorId, EventId, LegislatorId, PartyId } from '../state/ids';
import { brand } from '../state/ids';
import type { Ideology, Party, WorldState } from '../state/types';

const AXES: readonly (keyof Ideology)[] = ['economic', 'social', 'national', 'authority'];

type Out = <K extends keyof EventDataMap>(
  kind: K,
  data: EventDataMap[K],
  actors: (ActorId | PartyId)[],
) => void;

function outFor(emitter: Emitter | null, cause: GameEvent | null): Out {
  return (kind, data, actors) => {
    if (!emitter) return;
    if (cause) emitter.emitFollowUp(cause, kind, data, { actors });
    else emitter.emit(kind, data, { actors });
  };
}

function distance(a: Ideology, b: Ideology): number {
  return AXES.reduce((n, k) => n + Math.abs(a[k] - b[k]), 0) / 4;
}

function partyIds(s: WorldState): PartyId[] {
  return (Object.keys(s.parties) as PartyId[]).sort();
}

function playerPartyOf(s: WorldState): PartyId | null {
  return s.actors[s.player.actorId]?.partyId ?? null;
}

function seatedLegislators(s: WorldState, p: PartyId): LegislatorId[] {
  return (Object.keys(s.legislators) as LegislatorId[])
    .sort()
    .filter((l) => s.legislators[l]?.partyId === p);
}

/** Recount party seats from legislators and refresh coalition seats (chamber total unchanged). */
export function recountSeats(s: WorldState): void {
  const counts: Record<string, number> = {};
  for (const l of Object.values(s.legislators)) counts[l.partyId] = (counts[l.partyId] ?? 0) + 1;
  for (const p of partyIds(s)) {
    const party = s.parties[p];
    if (party) party.seats = counts[p] ?? 0;
  }
  if (s.coalition)
    s.coalition.seats = s.coalition.members.reduce((n, m) => n + (s.parties[m]?.seats ?? 0), 0);
}

/** Move one legislator (and the actor behind the seat, if any) to another party. */
function moveLegislator(s: WorldState, l: LegislatorId, to: PartyId): void {
  const leg = s.legislators[l];
  if (!leg) return;
  leg.partyId = to;
  leg.sinceTick = s.tick;
  if (leg.actorId) {
    const a = s.actors[leg.actorId];
    if (a) a.partyId = to;
  }
}

// ---------------------------------------------------------------------------------------------
// Cohesion and splits
// ---------------------------------------------------------------------------------------------

/** Pressure on a party's cohesion this cycle, with labelled terms. */
export function cohesionPressure(
  s: WorldState,
  content: ContentBundle,
  p: PartyId,
): { delta: number; terms: { source: string; value: number }[] } {
  const F = content.coalition.fragmentation;
  const party = s.parties[p];
  const terms: { source: string; value: number }[] = [];
  if (!party) return { delta: 0, terms };
  if (party.inGovernment) {
    const d = distance(party.ideology, s.coalitionSys.policy);
    const strain = Math.max(0, d - F.strainFree) * F.policyStrain;
    if (strain > 0) terms.push({ source: 'policyStrain', value: -strain });
  }
  const scandals = Object.values(s.flags.byId).filter(
    (f) => f.visible && f.subjects.includes(p) && F.scandalKeys.some((k) => f.key.startsWith(k)),
  ).length;
  if (scandals > 0) terms.push({ source: 'scandals', value: -scandals * F.scandalHit });
  const ambitious = Object.values(s.actors).filter(
    (a) =>
      a.alive && a.partyId === p && a.id !== party.leader && a.traits.ambition >= F.ambitiousAt,
  ).length;
  if (ambitious > 0) terms.push({ source: 'ambition', value: -ambitious * F.ambitionDrag });
  if (party.cohesion < F.baseline) terms.push({ source: 'recovery', value: F.recovery });
  return { delta: terms.reduce((n, t) => n + t.value, 0), terms };
}

function splitIdentity(
  s: WorldState,
  content: ContentBundle,
  parent: Party,
): { id: PartyId; name: string; short: string } {
  const base = parent.id.replace(/^party:/, '');
  let n = 1;
  while (s.parties[`party:${base}_${n}` as PartyId]) n += 1;
  const patterns = content.coalition.fragmentation.split.names;
  const pattern = patterns[(n - 1) % patterns.length] ?? '{name} {n}';
  return {
    id: brand<PartyId>(`party:${base}_${n}`),
    name: pattern.replace('{name}', parent.name).replace('{n}', String(n)),
    short: `${parent.short}${n}`.slice(0, 6),
  };
}

/**
 * A faction breaks away from party p with `share` of its seats. Returns the new party id.
 * M10 slice 3b: `pick` may name the breakaway leader (a member of p) and the seats that go
 * first (a beaten challenger and the members pledged to them).
 */
export function splitParty(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
  p: PartyId,
  share: number,
  pick: { leader?: ActorId; seats?: LegislatorId[] } = {},
): PartyId | null {
  const F = content.coalition.fragmentation;
  const parent = s.parties[p];
  if (!parent) return null;
  if (partyIds(s).length >= F.split.maxParties) return null;
  const seats = seatedLegislators(s, p);
  const take = Math.max(F.split.minSeats > 0 ? 2 : 1, Math.round(seats.length * share));
  if (seats.length - take < 1 || take < 2) return null;
  // The breakaway leader: the most ambitious living member who is not the leader or the player.
  const chosen = pick.leader !== undefined ? s.actors[pick.leader] : undefined;
  const rebel =
    chosen && chosen.alive && chosen.partyId === p && chosen.id !== s.player.actorId
      ? chosen
      : Object.values(s.actors)
          .filter(
            (a) =>
              a.alive && a.partyId === p && a.id !== parent.leader && a.id !== s.player.actorId,
          )
          .sort((a, b) => b.traits.ambition - a.traits.ambition || (a.id < b.id ? -1 : 1))[0];
  if (!rebel) return null;

  const ident = splitIdentity(s, content, parent);
  const lean = AXES.reduce(
    (best, k) => (Math.abs(parent.ideology[k]) > Math.abs(parent.ideology[best]) ? k : best),
    'economic' as keyof Ideology,
  );
  const ideology = { ...parent.ideology };
  ideology[lean] = clamp(
    ideology[lean] + Math.sign(ideology[lean] || 1) * F.split.drift,
    -100,
    100,
  );
  const appeal = parent.appeal * (take / seats.length);
  const party: Party = {
    id: ident.id,
    name: ident.name,
    leader: rebel.id,
    ideology,
    seats: 0,
    voteShare: Math.round(parent.voteShare * (take / seats.length) * 10) / 10,
    funding: {},
    cohesion: F.split.newCohesion,
    redLines: [
      {
        id: `partner_${p.replace(/^party:/, '')}`,
        labelKey: 'redline.partner',
        kind: 'partner',
        target: p,
        hidden: false,
      },
    ],
    demands: [],
    inGovernment: false,
    short: ident.short,
    color: partyIds(s).length,
    appeal,
    salience: { ...parent.salience },
    origin: { kind: 'split', from: [p], tick: s.tick },
  };
  s.parties[party.id] = party;
  parent.appeal = Math.max(0.01, parent.appeal - appeal);
  parent.voteShare = Math.max(0, Math.round((parent.voteShare - party.voteShare) * 10) / 10);
  parent.cohesion = clamp(parent.cohesion + F.split.parentCohesionGain, 0, 100);
  s.coalitionSys.credibility[party.id] = content.coalition.partners.initialCredibility;

  // The rebel's own seat goes first, then the least loyal members.
  const rebelSeat = seats.find((l) => s.legislators[l]?.actorId === rebel.id);
  const rest = seats
    .filter(
      (l) =>
        l !== rebelSeat &&
        s.legislators[l]?.actorId !== parent.leader &&
        s.legislators[l]?.actorId !== s.player.actorId,
    )
    .sort(
      (a, b) =>
        (s.legislators[a]?.loyalty ?? 0) - (s.legislators[b]?.loyalty ?? 0) || (a < b ? -1 : 1),
    );
  const first = (pick.seats ?? []).filter((l) => rest.includes(l));
  const moving = [
    ...(rebelSeat ? [rebelSeat] : []),
    ...first,
    ...rest.filter((l) => !first.includes(l)),
  ].slice(0, take);
  for (const l of moving) moveLegislator(s, l, party.id);
  rebel.partyId = party.id;
  recountSeats(s);
  s.coalitionSys.stats.splits += 1;
  outFor(emitter, cause)(
    'PartySplit',
    { party: p, newParty: party.id, seats: party.seats, leader: rebel.id },
    [p, party.id],
  );
  // A governing party that splits keeps its place; the breakaway sits in opposition.
  return party.id;
}

// ---------------------------------------------------------------------------------------------
// Poaching and expulsion
// ---------------------------------------------------------------------------------------------

/** Move a seated actor of another party into the player's party (after a successful verb). */
export function poach(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
  actor: ActorId,
): boolean {
  const F = content.coalition.fragmentation;
  const own = playerPartyOf(s);
  const a = s.actors[actor];
  if (!own || !a?.alive || !a.partyId || a.partyId === own) return false;
  const victim = a.partyId;
  if (s.parties[victim]?.leader === actor) return false; // leaders do not cross the floor
  const seat = (Object.keys(s.legislators) as LegislatorId[])
    .sort()
    .find((l) => s.legislators[l]?.actorId === actor);
  if (!seat) return false;
  if (seatedLegislators(s, victim).length <= 1) return false;
  moveLegislator(s, seat, own);
  recountSeats(s);
  const c = s.coalition;
  if (c && c.trust[victim] !== undefined)
    c.trust[victim] = clamp(c.trust[victim] - F.poach.victimTrust, 0, 100);
  const cr = s.coalitionSys.credibility;
  cr[victim] = clamp((cr[victim] ?? 50) - F.poach.victimCredibility, 0, 100);
  const party = s.parties[victim];
  if (party) party.cohesion = clamp(party.cohesion - F.poach.victimCohesion, 0, 100);
  outFor(emitter, cause)('MemberCrossed', { actor, from: victim, to: own, reason: 'poached' }, [
    actor,
    victim,
    own,
  ]);
  return true;
}

export interface ExpelError {
  code: 'InvalidPayload';
  message: string;
}

/** The player expels a member of their own party; they cross to the nearest party, aggrieved. */
export function expelMember(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
  actor: ActorId,
): ExpelError | null {
  const own = playerPartyOf(s);
  const a = s.actors[actor];
  if (!own || !a) return { code: 'InvalidPayload', message: `unknown actor ${actor}` };
  if (a.partyId !== own)
    return { code: 'InvalidPayload', message: 'you can only expel members of your own party' };
  if (actor === s.player.actorId)
    return { code: 'InvalidPayload', message: 'you cannot expel yourself' };
  const seat = (Object.keys(s.legislators) as LegislatorId[])
    .sort()
    .find((l) => s.legislators[l]?.actorId === actor);
  if (!seat) return { code: 'InvalidPayload', message: `${actor} holds no seat` };
  const leg = s.legislators[seat];
  const to = partyIds(s)
    .filter((p) => p !== own)
    .sort((x, y) => {
      const px = s.parties[x];
      const py = s.parties[y];
      if (!px || !py || !leg) return 0;
      return (
        distance(leg.ideology, px.ideology) - distance(leg.ideology, py.ideology) ||
        (x < y ? -1 : 1)
      );
    })[0];
  if (!to) return { code: 'InvalidPayload', message: 'there is nowhere for them to go' };
  moveLegislator(s, seat, to);
  recountSeats(s);
  const ev = emitter
    ? cause
      ? emitter.emitFollowUp(
          cause,
          'MemberCrossed',
          { actor, from: own, to, reason: 'expelled' },
          { actors: [actor, own, to] },
        )
      : emitter.emit(
          'MemberCrossed',
          { actor, from: own, to, reason: 'expelled' },
          { actors: [actor, own, to] },
        )
    : null;
  addMemory(
    a,
    {
      kind: 'betrayal',
      other: s.player.actorId,
      magnitude: content.coalition.fragmentation.expel.grudge,
      sourceEvent: ev?.id ?? brand<EventId>(`ev:expel:${s.tick}`),
      known: true,
    },
    s.tick,
    content,
  );
  return null;
}

// ---------------------------------------------------------------------------------------------
// Mergers
// ---------------------------------------------------------------------------------------------

/** Fold opposition party `from` into `into`: seats, members, appeal; every reference retargeted. */
export function mergeParties(
  s: WorldState,
  emitter: Emitter | null,
  cause: GameEvent | null,
  from: PartyId,
  into: PartyId,
): boolean {
  const a = s.parties[from];
  const b = s.parties[into];
  if (!a || !b || from === into) return false;
  if (a.inGovernment || b.inGovernment) return false;
  const own = playerPartyOf(s);
  if (from === own || into === own) return false;
  if (
    s.coalitionSys.sessions.some(
      (x) => x.status === 'open' && (x.parties.includes(from) || x.parties.includes(into)),
    )
  )
    return false;
  for (const l of seatedLegislators(s, from)) moveLegislator(s, l, into);
  for (const actor of Object.values(s.actors)) if (actor.partyId === from) actor.partyId = into;
  b.appeal += a.appeal;
  b.voteShare = Math.round((b.voteShare + a.voteShare) * 10) / 10;
  b.cohesion = Math.round((b.cohesion + a.cohesion) / 2);
  b.origin = { kind: 'merger', from: [from, into].sort(), tick: s.tick };
  // References to the absorbed party.
  const parties: Record<PartyId, Party> = {};
  for (const p of partyIds(s)) if (p !== from) parties[p] = s.parties[p] as Party;
  s.parties = parties;
  for (const p of Object.values(s.parties))
    p.redLines = p.redLines.filter((l) => !(l.kind === 'partner' && l.target === from));
  const cred: Record<PartyId, number> = {};
  for (const p of Object.keys(s.coalitionSys.credibility).sort() as PartyId[])
    if (p !== from) cred[p] = s.coalitionSys.credibility[p] ?? 50;
  s.coalitionSys.credibility = cred;
  const obs: typeof s.info.observation = {};
  for (const k of Object.keys(s.info.observation).sort())
    if (k !== `party:${from}`) obs[k] = s.info.observation[k] as (typeof obs)[string];
  s.info.observation = obs;
  for (const m of s.politics.motions) {
    const lines: typeof m.partyLines = {};
    for (const p of Object.keys(m.partyLines).sort() as PartyId[])
      if (p !== from) lines[p] = m.partyLines[p] as (typeof lines)[PartyId];
    m.partyLines = lines;
    m.successor = m.successor.filter((p) => p !== from);
  }
  // M10 slice 6b: the second chamber's seats and the presidency follow the merger.
  const up = s.institutions.legislature.upper;
  if (up && up.seats[from] !== undefined) {
    const seats: Record<PartyId, number> = {};
    for (const p of Object.keys(up.seats).sort() as PartyId[])
      if (p !== from) seats[p] = up.seats[p] ?? 0;
    seats[into] = (seats[into] ?? 0) + (up.seats[from] ?? 0);
    up.seats = seats;
  }
  const pres = s.politics.presidency;
  if (pres?.party === from) pres.party = into;
  retargetSubject(s.flags, from, into);
  for (const ses of s.coalitionSys.sessions) {
    ses.parties = ses.parties.filter((p) => p !== from);
    ses.accepted = ses.accepted.filter((p) => p !== from);
  }
  recountSeats(s);
  outFor(emitter, cause)('PartiesMerged', { from, into, seats: b.seats }, [from, into]);
  return true;
}

// ---------------------------------------------------------------------------------------------
// Aftermath upkeep
// ---------------------------------------------------------------------------------------------

export function fragmentationUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const F = content.coalition.fragmentation;
  const fork = (key: string): number =>
    rngStream(s.rng, 'coalition').fork(`frag|${s.tick}|${key}`).next();

  // 1. Cohesion moves.
  for (const p of partyIds(s)) {
    const party = s.parties[p];
    if (!party) continue;
    const { delta } = cohesionPressure(s, content, p);
    party.cohesion = Math.round(clamp(party.cohesion + delta, 0, 100) * 100) / 100;
  }

  // 2. Splits: at most one a cycle, weakest cohesion first.
  const brittle = partyIds(s)
    .filter(
      (p) =>
        (s.parties[p]?.cohesion ?? 100) < F.split.threshold &&
        (s.parties[p]?.seats ?? 0) >= F.split.minSeats,
    )
    .sort(
      (x, y) => (s.parties[x]?.cohesion ?? 0) - (s.parties[y]?.cohesion ?? 0) || (x < y ? -1 : 1),
    );
  for (const p of brittle) {
    if (fork(`split|${p}`) >= F.split.chance) continue;
    const share = F.split.share[0] + fork(`share|${p}`) * (F.split.share[1] - F.split.share[0]);
    if (splitParty(s, content, emitter, cause, p, share)) break;
  }

  // 3. Mergers: close, small opposition parties, rarely.
  const total = Object.values(s.parties).reduce((n, x) => n + x.seats, 0);
  const ids = partyIds(s);
  outer: for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const x = ids[i] as PartyId;
      const y = ids[j] as PartyId;
      const px = s.parties[x];
      const py = s.parties[y];
      if (!px || !py || px.inGovernment || py.inGovernment) continue;
      if (Math.min(px.seats, py.seats) > total * F.merge.smallShare) continue;
      if (distance(px.ideology, py.ideology) > F.merge.distance) continue;
      if (
        px.redLines.some((l) => l.kind === 'partner' && l.target === y) ||
        py.redLines.some((l) => l.kind === 'partner' && l.target === x)
      )
        continue;
      if (fork(`merge|${x}|${y}`) >= F.merge.chance) continue;
      const [from, into] = px.seats <= py.seats ? [x, y] : [y, x];
      if (mergeParties(s, emitter, cause, from, into)) break outer;
    }
}
