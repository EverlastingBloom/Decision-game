/**
 * Electoral systems (section 8) as pure functions. All return seat allocations keyed by party.
 * Ties break by larger remainder (or larger vote), then by the injected tie-breaker (the
 * engine passes the 'elections' RNG stream; tests may pass null for lowest-id order).
 */
import type { RngStream } from '../rng';
import type { ThresholdRule, VoteTally } from '../state/types';

export type Votes = Record<string, number>;
export type Seats = Record<string, number>;
export type TieBreak = RngStream | null;

function ids(v: Votes): string[] {
  return Object.keys(v).sort();
}

function total(v: Votes): number {
  return ids(v).reduce((s, k) => s + (v[k] ?? 0), 0);
}

function zeroSeats(v: Votes): Seats {
  const out: Seats = {};
  for (const k of ids(v)) out[k] = 0;
  return out;
}

/** Pick among tied candidates (already sorted by id). */
function breakTie<T>(cands: T[], tie: TieBreak): T {
  if (cands.length === 1 || tie === null) return cands[0] as T;
  return tie.pick(cands);
}

/** Remove parties below a threshold (percent of all valid votes) before allocation. */
export function applyThreshold(votes: Votes, thresholdPct: number): Votes {
  const t = total(votes);
  const out: Votes = {};
  for (const k of ids(votes)) {
    const v = votes[k] ?? 0;
    out[k] = t > 0 && (v / t) * 100 >= thresholdPct ? v : 0;
  }
  return out;
}

/** Highest-averages allocation with a divisor sequence. */
function highestAverages(
  votes: Votes,
  seats: number,
  thresholdPct: number,
  divisor: (n: number) => number,
  tie: TieBreak,
): Seats {
  const eligible = applyThreshold(votes, thresholdPct);
  const out = zeroSeats(votes);
  const keys = ids(eligible).filter((k) => (eligible[k] ?? 0) > 0);
  if (keys.length === 0) return out;
  for (let s = 0; s < seats; s++) {
    let best = -1;
    let cands: string[] = [];
    for (const k of keys) {
      const q = (eligible[k] ?? 0) / divisor(out[k] ?? 0);
      if (q > best + 1e-12) {
        best = q;
        cands = [k];
      } else if (Math.abs(q - best) <= 1e-12) cands.push(k);
    }
    // tie: the party with more votes first ("larger remainder"), then the tie-breaker
    const maxVotes = Math.max(...cands.map((k) => eligible[k] ?? 0));
    const winner = breakTie(
      cands.filter((k) => (eligible[k] ?? 0) === maxVotes),
      tie,
    );
    out[winner] = (out[winner] ?? 0) + 1;
  }
  return out;
}

/** D'Hondt: divisors 1, 2, 3, ... */
export function allocateDHondt(
  votes: Votes,
  seats: number,
  thresholdPct = 0,
  tie: TieBreak = null,
): Seats {
  return highestAverages(votes, seats, thresholdPct, (n) => n + 1, tie);
}

/** Sainte-Lague: divisors 1, 3, 5, ... */
export function allocateSainteLague(
  votes: Votes,
  seats: number,
  thresholdPct = 0,
  tie: TieBreak = null,
): Seats {
  return highestAverages(votes, seats, thresholdPct, (n) => 2 * n + 1, tie);
}

/** Largest remainder with the Hare quota. */
export function allocateLargestRemainder(
  votes: Votes,
  seats: number,
  thresholdPct = 0,
  tie: TieBreak = null,
): Seats {
  const eligible = applyThreshold(votes, thresholdPct);
  const out = zeroSeats(votes);
  const t = total(eligible);
  if (t <= 0) return out;
  const rem: { k: string; r: number; v: number }[] = [];
  let used = 0;
  for (const k of ids(eligible)) {
    const exact = ((eligible[k] ?? 0) / t) * seats;
    const base = Math.floor(exact);
    out[k] = base;
    used += base;
    rem.push({ k, r: exact - base, v: eligible[k] ?? 0 });
  }
  for (let i = used; i < seats; i++) {
    const bestR = Math.max(...rem.map((x) => x.r));
    const top = rem.filter((x) => Math.abs(x.r - bestR) <= 1e-12);
    const bestV = Math.max(...top.map((x) => x.v));
    const pick = breakTie(
      top.filter((x) => x.v === bestV),
      tie,
    );
    out[pick.k] = (out[pick.k] ?? 0) + 1;
    pick.r = -1;
  }
  return out;
}

/** First past the post: one seat per district to the plurality winner. */
export function allocateFPTP(votesByDistrict: readonly Votes[], tie: TieBreak = null): Seats {
  const out: Seats = {};
  for (const d of votesByDistrict) for (const k of ids(d)) out[k] ??= 0;
  for (const d of votesByDistrict) {
    const keys = ids(d);
    if (keys.length === 0) continue;
    const best = Math.max(...keys.map((k) => d[k] ?? 0));
    const winner = breakTie(
      keys.filter((k) => (d[k] ?? 0) === best),
      tie,
    );
    out[winner] = (out[winner] ?? 0) + 1;
  }
  return out;
}

export interface MmpResult {
  seats: Seats;
  totalSeats: number;
  districtSeats: Seats;
  listSeats: Seats;
}

/**
 * Mixed-member proportional. Entitlement by Sainte-Lague on list votes among parties above the
 * threshold (or holding district seats). Overhang 'keep' grows the house by the overhang;
 * 'compensate' grows it until every party's entitlement covers its district seats.
 */
export function allocateMMP(
  districtSeats: Seats,
  listVotes: Votes,
  seats: number,
  thresholdPct: number,
  overhang: 'compensate' | 'keep',
  tie: TieBreak = null,
): MmpResult {
  const keys = [...new Set([...Object.keys(districtSeats), ...Object.keys(listVotes)])].sort();
  const above = applyThreshold(listVotes, thresholdPct);
  const eligible: Votes = {};
  for (const k of keys)
    eligible[k] = (above[k] ?? 0) > 0 || (districtSeats[k] ?? 0) > 0 ? (listVotes[k] ?? 0) : 0;
  const entitle = (size: number): Seats => allocateSainteLague(eligible, size, 0, tie);
  let size = seats;
  let ent = entitle(size);
  const over = (e: Seats): number =>
    keys.reduce((s, k) => s + Math.max(0, (districtSeats[k] ?? 0) - (e[k] ?? 0)), 0);
  if (overhang === 'compensate') {
    /** Upper bound on house growth (section 22 scale limit: 400 per chamber). */
    const MAX_GROWTH = 400;
    while (over(ent) > 0 && size < seats + MAX_GROWTH) ent = entitle(++size);
  }
  const final: Seats = {};
  const list: Seats = {};
  for (const k of keys) {
    const d = districtSeats[k] ?? 0;
    final[k] = Math.max(d, ent[k] ?? 0);
    list[k] = final[k] - d;
  }
  const totalSeats = keys.reduce((s, k) => s + (final[k] ?? 0), 0);
  const dist: Seats = {};
  for (const k of keys) dist[k] = districtSeats[k] ?? 0;
  return { seats: final, totalSeats, districtSeats: dist, listSeats: list };
}

export interface Ballot {
  ranking: string[];
  weight: number;
}

/** Instant-runoff winner of one district (elimination rounds; lowest first-preference count out). */
export function instantRunoffWinner(
  ballots: readonly Ballot[],
  tie: TieBreak = null,
): string | null {
  const alive = new Set<string>();
  for (const b of ballots) for (const p of b.ranking) alive.add(p);
  /** Rounds are bounded by the number of candidates. */
  for (let round = 0; round <= alive.size + 1; round++) {
    const counts: Votes = {};
    for (const p of alive) counts[p] = 0;
    let live = 0;
    for (const b of ballots) {
      const top = b.ranking.find((p) => alive.has(p));
      if (top !== undefined) {
        counts[top] = (counts[top] ?? 0) + b.weight;
        live += b.weight;
      }
    }
    const keys = ids(counts);
    if (keys.length === 0) return null;
    const leader = Math.max(...keys.map((k) => counts[k] ?? 0));
    if (leader * 2 > live || keys.length === 1)
      return breakTie(
        keys.filter((k) => (counts[k] ?? 0) === leader),
        tie,
      );
    const low = Math.min(...keys.map((k) => counts[k] ?? 0));
    alive.delete(
      breakTie(
        keys.filter((k) => (counts[k] ?? 0) === low),
        tie,
      ),
    );
  }
  return null;
}

/** IRV across districts: one seat per district. */
export function allocateIRV(
  ballotsByDistrict: readonly (readonly Ballot[])[],
  tie: TieBreak = null,
): Seats {
  const out: Seats = {};
  for (const d of ballotsByDistrict) for (const b of d) for (const p of b.ranking) out[p] ??= 0;
  for (const d of ballotsByDistrict) {
    const w = instantRunoffWinner(d, tie);
    if (w !== null) out[w] = (out[w] ?? 0) + 1;
  }
  return out;
}

/** Electoral college: winner-take-all or proportional (largest remainder) per state. */
export function allocateElectoralCollege(
  statePopularResults: Record<string, Votes>,
  ecVotes: Record<string, number>,
  rule: 'winnerTakeAll' | 'proportional',
  tie: TieBreak = null,
): Seats {
  const out: Seats = {};
  for (const st of Object.keys(statePopularResults).sort()) {
    const res = statePopularResults[st] ?? {};
    for (const k of ids(res)) out[k] ??= 0;
    const n = ecVotes[st] ?? 0;
    if (rule === 'winnerTakeAll') {
      const keys = ids(res);
      if (keys.length === 0) continue;
      const best = Math.max(...keys.map((k) => res[k] ?? 0));
      const w = breakTie(
        keys.filter((k) => (res[k] ?? 0) === best),
        tie,
      );
      out[w] = (out[w] ?? 0) + n;
    } else {
      const alloc = allocateLargestRemainder(res, n, 0, tie);
      for (const k of ids(alloc)) out[k] = (out[k] ?? 0) + (alloc[k] ?? 0);
    }
  }
  return out;
}

/** Sum of an allocation. */
export function seatTotal(s: Seats): number {
  return Object.values(s).reduce((a, b) => a + b, 0);
}

// ---------------------------------------------------------------------------------------------
// Thresholds and overrides
// ---------------------------------------------------------------------------------------------

/** Votes needed to pass under a rule, given turnout and membership. */
export function votesNeeded(rule: ThresholdRule, tally: VoteTally, members: number): number {
  const present = tally.yes + tally.no;
  const base = rule.of === 'members' ? members : present;
  switch (rule.kind) {
    case 'simple':
      return rule.of === 'members' ? Math.floor(members / 2) + 1 : Math.floor(present / 2) + 1;
    case 'absolute':
      return Math.floor(members / 2) + 1;
    case 'fraction':
      return Math.ceil((rule.fraction ?? 0.5) * base - 1e-9);
  }
}

/** Does a tally meet a threshold? A simple majority of those present needs more yes than no. */
export function thresholdMet(rule: ThresholdRule, tally: VoteTally, members: number): boolean {
  if (tally.yes === 0) return false; // nothing passes without a single vote in favour
  if (rule.kind === 'simple' && rule.of === 'present') return tally.yes > tally.no;
  return tally.yes >= votesNeeded(rule, tally, members);
}

/** A veto override succeeds only if every chamber meets the override threshold. */
export function overrideSucceeds(
  rule: ThresholdRule,
  chambers: readonly { tally: VoteTally; members: number }[],
): boolean {
  return chambers.length > 0 && chambers.every((c) => thresholdMet(rule, c.tally, c.members));
}
