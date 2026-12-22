/**
 * Voter-bloc election model (section 8), government formation (placeholder until M5), and
 * legislator seating.
 *
 * Blocs are aggregated voters with an ideology, size, turnout, and rural share. Each bloc gives
 * each party a utility (ideological distance, party appeal, incumbency, leader oratory, regional
 * lean, election noise); shares come from a softmax. Districts are composed from their region's
 * blocs with a stable per-district jitter, so geography matters under district systems.
 */
import { calmLadder, seatWeightedIdeology } from '../coalition/state';
import type { ContentBundle } from '@mandate/content/schema';
import { getFlag } from '../flags';
import { hashToUnit } from '../hash';
import { clamp, detExp, detLn } from '../math';
import { rngStream, type RngStream } from '../rng';
import {
  brand,
  type ActorId,
  type ChamberId,
  type LegislatorId,
  type OfficeId,
  type PartyId,
  type RegionId,
  type Tick,
} from '../state/ids';
import type {
  Ideology,
  LadderState,
  Legislator,
  Party,
  VoterBloc,
  WorldState,
} from '../state/types';
import {
  allocateDHondt,
  allocateFPTP,
  allocateIRV,
  allocateLargestRemainder,
  allocateMMP,
  allocateSainteLague,
  type Ballot,
  type Seats,
  type Votes,
} from './electoral';

/** Roles whose holders sit in the legislature, in seating priority order. */
const SEATED_ROLES = ['leader', 'party_leader', 'speaker', 'minister', 'backbencher'];

export function ideologyDistance(a: Ideology, b: Ideology): number {
  return (
    (Math.abs(a.economic - b.economic) +
      Math.abs(a.social - b.social) +
      Math.abs(a.national - b.national) +
      Math.abs(a.authority - b.authority)) /
    4
  );
}

function partyIds(s: WorldState): PartyId[] {
  return (Object.keys(s.parties) as PartyId[]).sort();
}

export function lowerChamber(s: WorldState): { id: ChamberId; size: number } {
  const c = s.institutions.legislature.chambers[0];
  if (!c) throw new Error('no chamber');
  return { id: c.id, size: c.size };
}

export function majorityOf(size: number): number {
  return Math.floor(size / 2) + 1;
}

/** Sample voter blocs; sizes are normalized to 100. */
export function generateBlocs(content: ContentBundle, r: RngStream): VoterBloc[] {
  const raw = content.politics.blocs.map((b) => ({
    id: b.id,
    size: b.size[0] + (b.size[1] - b.size[0]) * r.next(),
    turnout: b.turnout[0] + (b.turnout[1] - b.turnout[0]) * r.next(),
    ideology: { ...b.ideology },
    rural: b.rural,
  }));
  const total = raw.reduce((n, b) => n + b.size, 0);
  return raw.map((b) => ({ ...b, size: (b.size / total) * 100 }));
}

// ---------------------------------------------------------------------------------------------
// Utilities and shares
// ---------------------------------------------------------------------------------------------

export interface ElectionContext {
  /** Per-party utility noise for this election. */
  noise: Record<string, number>;
  /** Include incumbency terms (false at world generation). */
  incumbency: boolean;
}

function softmax(us: number[]): number[] {
  const m = Math.max(...us);
  const ex = us.map((u) => detExp(u - m));
  const t = ex.reduce((a, b) => a + b, 0);
  return ex.map((e) => e / t);
}

/** The flag that says a foreign power pays for a party's campaign. */
export const foreignMoneyFlag = (p: PartyId): string => `foreign_money:${p}`;

/** Base utility of a party for a bloc (no regional lean). */
export function partyUtility(
  s: WorldState,
  content: ContentBundle,
  bloc: VoterBloc,
  p: Party,
  ctx: ElectionContext,
  meanAppeal: number,
): number {
  const E = content.politics.election;
  let u = -ideologyDistance(bloc.ideology, p.ideology) / E.distanceScale;
  u += E.appealWeight * detLn(Math.max(1e-6, p.appeal) / Math.max(1e-6, meanAppeal));
  // The founding vote has no flags yet, and no campaign money.
  if (ctx.incumbency)
    u += E.foreignMoney * (getFlag(s.flags, foreignMoneyFlag(p.id))?.strength ?? 0);
  if (ctx.incumbency && p.inGovernment) {
    // Voters judge change since the start of the run, so neutral play is neutral at the polls.
    const A = s.nation.econ.anchors;
    u +=
      E.incumbencyApproval *
        content.difficulty.tiers[s.difficulty.tier].approvalAtPollsScale *
        (s.nation.society.approval - A.approval0) +
      E.incumbencyEhi * (s.derived.ehi - A.ehi0);
  }
  const leader = s.actors[p.leader];
  if (leader) u += E.leaderOratory * (leader.skills.oratory - 50);
  return u + (ctx.noise[p.id] ?? 0);
}

function regionLean(s: WorldState, content: ContentBundle, region: string, party: string): number {
  return (
    (hashToUnit('lean', s.seed, region, party) * 2 - 1) * content.politics.election.regionalLean
  );
}

/** Shares per bloc per region: shares[blocIndex][region][party]. */
export function blocRegionShares(
  s: WorldState,
  content: ContentBundle,
  ctx: ElectionContext,
): Record<string, Votes>[] {
  const ps = partyIds(s)
    .map((id) => s.parties[id])
    .filter((p): p is Party => p !== undefined);
  const meanAppeal = ps.reduce((n, p) => n + p.appeal, 0) / Math.max(1, ps.length);
  const regions = Object.keys(s.nation.society.regions).sort();
  return s.politics.blocs.map((b) => {
    const base = ps.map((p) => partyUtility(s, content, b, p, ctx, meanAppeal));
    const byRegion: Record<string, Votes> = {};
    for (const r of regions) {
      const sh = softmax(base.map((u, i) => u + regionLean(s, content, r, ps[i]?.id ?? '')));
      const v: Votes = {};
      ps.forEach((p, i) => (v[p.id] = sh[i] ?? 0));
      byRegion[r] = v;
    }
    return byRegion;
  });
}

function blocWeightIn(b: VoterBloc, rural: boolean): number {
  return b.size * (rural ? b.rural : 1 - b.rural);
}

/** Districts per region, proportional to population (largest remainder). */
export function districtRegions(s: WorldState, count: number): string[] {
  const regions = Object.keys(s.nation.society.regions).sort();
  const pops: Votes = {};
  for (const r of regions) pops[r] = s.nation.society.regions[r as RegionId]?.population ?? 0;
  const alloc = allocateLargestRemainder(pops, count);
  const out: string[] = [];
  for (const r of regions) for (let i = 0; i < (alloc[r] ?? 0); i++) out.push(r);
  return out;
}

/** Votes (in turnout-weighted electorate units) cast in a district. */
function districtVotes(
  s: WorldState,
  content: ContentBundle,
  shares: Record<string, Votes>[],
  d: number,
  region: string,
): Votes {
  const reg = s.nation.society.regions[region as RegionId];
  const jitter = content.politics.election.districtJitter;
  const out: Votes = {};
  s.politics.blocs.forEach((b, i) => {
    const w =
      blocWeightIn(b, reg?.rural ?? false) *
      (1 + jitter * (hashToUnit('district', s.seed, d, b.id) * 2 - 1)) *
      b.turnout;
    const sh = shares[i]?.[region] ?? {};
    for (const p of Object.keys(sh).sort()) out[p] = (out[p] ?? 0) + w * (sh[p] ?? 0);
  });
  // Local candidates and party machines: a stable per-district lean (multiplicative = utility shift).
  const lean = content.politics.election.districtLean;
  for (const p of Object.keys(out).sort())
    out[p] = (out[p] ?? 0) * detExp((hashToUnit('dlean', s.seed, d, p) * 2 - 1) * lean);
  return out;
}

/** National vote shares (percent) and turnout for given bloc-region shares. */
function nationalResult(
  s: WorldState,
  shares: Record<string, Votes>[],
): { votesPct: Record<PartyId, number>; turnout: number } {
  const regions = Object.keys(s.nation.society.regions).sort();
  const popTotal = regions.reduce(
    (n, k) => n + (s.nation.society.regions[k as RegionId]?.population ?? 0),
    0,
  );
  const national: Votes = {};
  let turnoutNum = 0;
  let turnoutDen = 0;
  for (const reg of regions) {
    const region = s.nation.society.regions[reg as RegionId];
    const popShare = popTotal > 0 ? (region?.population ?? 0) / popTotal : 0;
    const wsum = s.politics.blocs.reduce((n, b) => n + blocWeightIn(b, region?.rural ?? false), 0);
    s.politics.blocs.forEach((b, i) => {
      const w = (popShare * blocWeightIn(b, region?.rural ?? false)) / Math.max(1e-9, wsum);
      turnoutNum += w * b.turnout;
      turnoutDen += w;
      const sh = shares[i]?.[reg] ?? {};
      for (const p of Object.keys(sh).sort())
        national[p] = (national[p] ?? 0) + w * b.turnout * (sh[p] ?? 0);
    });
  }
  const natTotal = Object.values(national).reduce((a, b) => a + b, 0);
  const votesPct: Record<PartyId, number> = {};
  for (const p of partyIds(s))
    votesPct[p] = natTotal > 0 ? ((national[p] ?? 0) / natTotal) * 100 : 0;
  return { votesPct, turnout: turnoutDen > 0 ? (turnoutNum / turnoutDen) * 100 : 0 };
}

/**
 * Fit party appeal so a noise-free election reproduces target vote shares (world generation):
 * the template's popularity sets national strength, the bloc model sets where it lives.
 */
export function calibrateAppeal(
  s: WorldState,
  content: ContentBundle,
  targetPct: Record<PartyId, number>,
): void {
  const E = content.politics.election;
  for (let it = 0; it < E.calibrationIterations; it++) {
    const { votesPct } = nationalResult(
      s,
      blocRegionShares(s, content, { noise: {}, incumbency: false }),
    );
    for (const p of partyIds(s)) {
      const party = s.parties[p];
      const got = votesPct[p] ?? 0;
      const want = targetPct[p] ?? 0;
      if (party && got > 0 && want > 0 && E.appealWeight > 0)
        party.appeal *= detExp(detLn(want / got) / E.appealWeight);
    }
  }
}

/** Hopeless voters move to the top two (strategic voting under plurality rules). */
function strategic(v: Votes, factor: number): Votes {
  if (factor <= 0) return v;
  const ranked = Object.keys(v).sort((a, b) => (v[b] ?? 0) - (v[a] ?? 0) || (a < b ? -1 : 1));
  const [a, b] = ranked;
  if (a === undefined || b === undefined) return v;
  const out: Votes = { ...v };
  let moved = 0;
  for (const k of ranked.slice(2)) {
    const m = (v[k] ?? 0) * factor;
    out[k] = (v[k] ?? 0) - m;
    moved += m;
  }
  const top = (v[a] ?? 0) + (v[b] ?? 0);
  out[a] = (out[a] ?? 0) + (top > 0 ? (moved * (v[a] ?? 0)) / top : moved / 2);
  out[b] = (out[b] ?? 0) + (top > 0 ? (moved * (v[b] ?? 0)) / top : moved / 2);
  return out;
}

export interface ElectionOutcome {
  /** National vote share percent by party. */
  votesPct: Record<PartyId, number>;
  seats: Record<PartyId, number>;
  totalSeats: number;
  turnout: number;
  /** District winners in district order (district systems), else empty. */
  districtWinners: PartyId[];
}

/** Run an election for the lower chamber under the constitution's electoral rule. */
export function runElection(
  s: WorldState,
  content: ContentBundle,
  r: RngStream,
  incumbency: boolean,
  noiseScale = 1,
): ElectionOutcome {
  const ch = lowerChamber(s);
  const rule = s.constitution.electoral[ch.id.slice('chamber:'.length)];
  if (!rule) throw new Error(`no electoral rule for ${ch.id}`);
  const vol = s.world.volatility / 50;
  const noise: Record<string, number> = {};
  for (const p of partyIds(s))
    noise[p] = (r.next() * 2 - 1) * content.politics.election.noise * vol * noiseScale;
  const shares = blocRegionShares(s, content, { noise, incumbency });

  const { votesPct, turnout } = nationalResult(s, shares);
  const national: Votes = { ...votesPct };

  let seats: Seats;
  let totalSeats = ch.size;
  let districtWinners: PartyId[] = [];
  const districtResults = (count: number): Votes[] =>
    districtRegions(s, count).map((reg, d) =>
      strategic(districtVotes(s, content, shares, d, reg), rule.strategicVoting),
    );
  const winnersOf = (results: Votes[]): PartyId[] =>
    results.map((v) => {
      const keys = Object.keys(v).sort();
      const best = Math.max(...keys.map((k) => v[k] ?? 0));
      return keys.find((k) => (v[k] ?? 0) === best) as PartyId;
    });
  switch (rule.system) {
    case 'fptp': {
      const res = districtResults(ch.size);
      seats = allocateFPTP(res, r);
      districtWinners = winnersOf(res);
      break;
    }
    case 'irv': {
      const regs = districtRegions(s, ch.size);
      const ballots: Ballot[][] = regs.map((reg, d) => {
        const region = s.nation.society.regions[reg as RegionId];
        const list: Ballot[] = [];
        s.politics.blocs.forEach((b, i) => {
          const sh = shares[i]?.[reg] ?? {};
          const ranking = Object.keys(sh).sort(
            (x, y) => (sh[y] ?? 0) - (sh[x] ?? 0) || (x < y ? -1 : 1),
          );
          const w =
            blocWeightIn(b, region?.rural ?? false) *
            (1 +
              content.politics.election.districtJitter *
                (hashToUnit('district', s.seed, d, b.id) * 2 - 1)) *
            b.turnout;
          for (const first of ranking)
            list.push({
              ranking: [first, ...ranking.filter((x) => x !== first)],
              weight: w * (sh[first] ?? 0),
            });
        });
        return list;
      });
      seats = allocateIRV(ballots, r);
      break;
    }
    case 'dhondt':
      seats = allocateDHondt(national, ch.size, rule.threshold, r);
      break;
    case 'sainteLague':
      seats = allocateSainteLague(national, ch.size, rule.threshold, r);
      break;
    case 'largestRemainder':
      seats = allocateLargestRemainder(national, ch.size, rule.threshold, r);
      break;
    case 'mmp': {
      const nDistricts = Math.round(ch.size * (1 - rule.listShare));
      const res = districtResults(nDistricts);
      const dSeats = allocateFPTP(res, r);
      districtWinners = winnersOf(res);
      const mmp = allocateMMP(dSeats, national, ch.size, rule.threshold, rule.overhang, r);
      seats = mmp.seats;
      totalSeats = mmp.totalSeats;
      break;
    }
    case 'electoralCollege':
      throw new Error('the electoral college elects a head of state, not a chamber');
  }
  const out: Record<PartyId, number> = {};
  for (const p of partyIds(s)) out[p] = seats[p] ?? 0;
  return { votesPct, seats: out, totalSeats, turnout, districtWinners };
}

// ---------------------------------------------------------------------------------------------
// Government formation (placeholder until coalition bargaining, M5)
// ---------------------------------------------------------------------------------------------

export interface Government {
  formateur: PartyId;
  members: PartyId[];
  seats: number;
}

/** Largest party forms; adds nearest partners until a majority (or everyone is in). */
export function chooseGovernment(
  parties: Record<PartyId, Party>,
  majority: number,
  exclude: readonly PartyId[] = [],
): Government {
  const ids = (Object.keys(parties) as PartyId[]).sort().filter((p) => !exclude.includes(p));
  const bySeats = [...ids].sort(
    (a, b) =>
      (parties[b]?.seats ?? 0) - (parties[a]?.seats ?? 0) ||
      (parties[b]?.voteShare ?? 0) - (parties[a]?.voteShare ?? 0) ||
      (a < b ? -1 : 1),
  );
  const formateur = bySeats[0];
  if (formateur === undefined) throw new Error('no parties to form a government');
  const f = parties[formateur];
  const members: PartyId[] = [formateur];
  let seats = f?.seats ?? 0;
  const rest = ids
    .filter((p) => p !== formateur)
    .sort((a, b) => {
      const pa = parties[a];
      const pb = parties[b];
      if (!pa || !pb || !f) return 0;
      return (
        ideologyDistance(pa.ideology, f.ideology) - ideologyDistance(pb.ideology, f.ideology) ||
        (a < b ? -1 : 1)
      );
    });
  for (const p of rest) {
    if (seats >= majority) break;
    if ((parties[p]?.seats ?? 0) === 0) continue;
    members.push(p);
    seats += parties[p]?.seats ?? 0;
  }
  return { formateur, members: members.sort(), seats };
}

/**
 * Apply a government: inGovernment flags, coalition record, portfolios. Continuing partners
 * keep their trust and ladder position; new partners start at the content's initial trust.
 */
export function applyGovernment(
  s: WorldState,
  gov: Government,
  tick: Tick,
  content: ContentBundle,
): void {
  const prevTrust = s.coalition?.trust ?? {};
  const prevLadder = s.coalition?.ladder ?? {};
  const prevMembers = s.coalition?.members ?? (s.coalitionSys ? [] : []);
  // A new government starts from its own seat-weighted position; a continuing one keeps policy.
  if (s.coalitionSys) {
    const same =
      prevMembers.length === gov.members.length &&
      prevMembers.every((m) => gov.members.includes(m));
    if (!same || tick <= 1) s.coalitionSys.policy = seatWeightedIdeology(s.parties, gov.members);
  }
  for (const p of partyIds(s)) {
    const party = s.parties[p];
    if (party) party.inGovernment = gov.members.includes(p);
  }
  if (gov.members.length <= 1) {
    s.coalition = null;
    return;
  }
  const trust: Record<PartyId, number> = {};
  const ladder: Record<PartyId, LadderState> = {};
  for (const p of gov.members)
    if (p !== gov.formateur) {
      trust[p] = prevTrust[p] ?? content.coalition.partners.initialTrust;
      ladder[p] = prevLadder[p] ?? calmLadder(tick);
    }
  const portfolios: Record<OfficeId, PartyId> = {};
  for (const oid of (Object.keys(s.institutions.offices) as OfficeId[]).sort()) {
    const o = s.institutions.offices[oid];
    const holder = o?.holder ? s.actors[o.holder] : undefined;
    if (o?.institution === 'executive' && holder?.partyId && gov.members.includes(holder.partyId))
      portfolios[oid] = holder.partyId;
  }
  s.coalition = {
    members: [...gov.members],
    formedTick: tick,
    seats: gov.seats,
    clauses: [],
    trust,
    portfolios,
    exitTriggers: [],
    history: [
      ...(s.coalition?.history ?? []),
      { tick, kind: 'formed' as const, party: null, event: null },
    ].slice(-20),
    formateur: gov.formateur,
    ladder,
  };
}

// ---------------------------------------------------------------------------------------------
// Legislators
// ---------------------------------------------------------------------------------------------

function weightedPick(r: RngStream, weights: Record<string, number>): string {
  const keys = Object.keys(weights).sort();
  const total = keys.reduce((n, k) => n + (weights[k] ?? 0), 0);
  let x = r.next() * total;
  for (const k of keys) {
    x -= weights[k] ?? 0;
    if (x < 0) return k;
  }
  return keys[keys.length - 1] ?? '';
}

function newLegislator(
  s: WorldState,
  content: ContentBundle,
  r: RngStream,
  partyId: PartyId,
  chamber: ChamberId,
  actorId: ActorId | null,
): Legislator {
  const L = content.politics.legislators;
  const id = brand<LegislatorId>(`mp:${s.politics.nextSeq}`);
  s.politics.nextSeq += 1;
  const party = s.parties[partyId];
  const actor = actorId ? s.actors[actorId] : undefined;
  const between = ([lo, hi]: readonly [number, number]): number =>
    Math.round(lo + (hi - lo) * r.next());
  const jit = (c: number): number =>
    Math.round(clamp(c + (r.next() * 2 - 1) * L.ideologySpread, -100, 100));
  const base = party?.ideology ?? { economic: 0, social: 0, national: 0, authority: 0 };
  return {
    id,
    chamber,
    partyId,
    district: null,
    actorId,
    ideology: actor
      ? { ...actor.ideology }
      : {
          economic: jit(base.economic),
          social: jit(base.social),
          national: jit(base.national),
          authority: jit(base.authority),
        },
    archetype: actor ? actor.archetype : weightedPick(r, L.archetypes),
    courage: actor ? actor.traits.courage : between(L.courage),
    loyalty: actor ? actor.traits.loyalty : between(L.loyalty),
    venality: actor ? actor.traits.corruption : between(L.venality),
    trust: between(L.trust),
    sinceTick: s.tick,
  };
}

/**
 * Seat the chamber after an election: each party keeps actor-linked members first, then its
 * most senior incumbents, and fills gains with new legislators. District systems assign each
 * party's members to the districts it won.
 */
export function seatLegislators(
  s: WorldState,
  content: ContentBundle,
  outcome: ElectionOutcome,
): void {
  const r = rngStream(s.rng, 'politics.legislators');
  const ch = lowerChamber(s);
  const byParty = new Map<PartyId, Legislator[]>();
  for (const id of (Object.keys(s.legislators) as LegislatorId[]).sort(
    (a, b) => Number(a.slice(3)) - Number(b.slice(3)),
  )) {
    const l = s.legislators[id];
    if (l) byParty.set(l.partyId, [...(byParty.get(l.partyId) ?? []), l]);
  }
  const next: Record<LegislatorId, Legislator> = {};
  for (const p of partyIds(s)) {
    const want = outcome.seats[p] ?? 0;
    const seatedActorIds = new Set(
      (byParty.get(p) ?? []).map((l) => l.actorId).filter((a): a is ActorId => a !== null),
    );
    const eligible = (Object.keys(s.actors) as ActorId[])
      .sort()
      .filter((a) => {
        const act = s.actors[a];
        return (
          act &&
          act.alive &&
          act.status === 'active' &&
          act.partyId === p &&
          SEATED_ROLES.includes(act.role) &&
          !seatedActorIds.has(a)
        );
      })
      .sort(
        (a, b) =>
          SEATED_ROLES.indexOf(s.actors[a]?.role ?? '') -
            SEATED_ROLES.indexOf(s.actors[b]?.role ?? '') || (a < b ? -1 : 1),
      );
    const incumbents = (byParty.get(p) ?? [])
      .slice()
      .sort(
        (a, b) =>
          Number(b.actorId !== null) - Number(a.actorId !== null) ||
          a.sinceTick - b.sinceTick ||
          Number(a.id.slice(3)) - Number(b.id.slice(3)),
      );
    const kept = incumbents.slice(0, want);
    for (const a of eligible) {
      if (kept.length >= want) break;
      kept.push(newLegislator(s, content, r, p, ch.id, a));
    }
    while (kept.length < want) kept.push(newLegislator(s, content, r, p, ch.id, null));
    for (const l of kept) {
      l.district = null;
      next[l.id] = l;
    }
  }
  // District assignment in district order.
  const pools = new Map<PartyId, Legislator[]>();
  for (const id of (Object.keys(next) as LegislatorId[]).sort(
    (a, b) => Number(a.slice(3)) - Number(b.slice(3)),
  )) {
    const l = next[id];
    if (l) pools.set(l.partyId, [...(pools.get(l.partyId) ?? []), l]);
  }
  outcome.districtWinners.forEach((p, d) => {
    const pool = pools.get(p);
    const l = pool?.find((x) => x.district === null);
    if (l) l.district = d;
  });
  s.legislators = next;
}
