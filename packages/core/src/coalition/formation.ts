/**
 * Coalition formation (section 9, steps 2 to 4): enumerate every feasible set, score it, and
 * present the best few to the formateur.
 *
 *   score = -spread * w_s - redLineConflicts * w_r - egoConflicts * w_e
 *           + (minimalWinning ? w_m : 0) + (connected ? w_c : 0)
 *
 * A partner red line ("will not govern with X") makes a set infeasible outright (U = -inf for
 * that party). A policy red line ("economic<-30") crossed by a partner is a scored conflict:
 * the party may still be bargained into the set, at a price. Pure and deterministic: party ids
 * are sorted and subsets are walked in mask order.
 */
import type { CoalitionDef } from '@mandate/content/schema';
import type { PartyId } from '../state/ids';
import type { Ideology, Party, RedLine, WorldState } from '../state/types';
import { ideologyDistance } from '../politics/elections';

export type Axis = keyof Ideology;
const AXES: readonly Axis[] = ['economic', 'social', 'national', 'authority'];

export interface PolicyRedLine {
  axis: Axis;
  cmp: '<' | '>';
  value: number;
}

/** Parse a policy red line target such as "economic<-30". Null for malformed targets. */
export function parsePolicyRedLine(target: string): PolicyRedLine | null {
  const m = /^(economic|social|national|authority)(<|>)(-?\d+)$/.exec(target);
  if (!m) return null;
  const axis = m[1] as Axis;
  if (!AXES.includes(axis)) return null;
  return { axis, cmp: m[2] as '<' | '>', value: Number(m[3]) };
}

/** Does `partner` cross `line` (held by some other party)? */
export function crossesRedLine(line: RedLine, partner: Party): boolean {
  if (line.kind === 'partner') return line.target === partner.id;
  const p = parsePolicyRedLine(line.target);
  if (!p) return false;
  const v = partner.ideology[p.axis];
  return p.cmp === '<' ? v < p.value : v > p.value;
}

export interface RedLineConflict {
  holder: PartyId;
  partner: PartyId;
  redLine: string;
  kind: RedLine['kind'];
  hidden: boolean;
}

export interface FormationOption {
  members: PartyId[];
  seats: number;
  score: number;
  spread: number;
  minimalWinning: boolean;
  connected: boolean;
  /** Policy red lines crossed inside the set (partner red lines never appear: infeasible). */
  conflicts: RedLineConflict[];
  egoConflicts: number;
}

export interface FormationInput {
  parties: Readonly<Record<PartyId, Party>>;
  /** (vanity + ambition) / 2 of each party's leader; see `leaderEgo`. */
  ego: Readonly<Record<PartyId, number>>;
  majority: number;
  def: CoalitionDef['formation'];
  /** When set, only sets containing this party are returned. */
  formateur?: PartyId | null;
}

/** Leader ego per party from the actor table (0 when the leader is unknown). */
export function leaderEgo(s: WorldState): Record<PartyId, number> {
  const out: Record<PartyId, number> = {};
  for (const id of (Object.keys(s.parties) as PartyId[]).sort()) {
    const leader = s.actors[s.parties[id]?.leader ?? ('' as never)];
    out[id] = leader ? (leader.traits.vanity + leader.traits.ambition) / 2 : 0;
  }
  return out;
}

/** The parties that take part: seated, largest first if there are more than `maxParties`. */
export function formationParties(
  parties: Readonly<Record<PartyId, Party>>,
  maxParties: number,
): PartyId[] {
  const seated = (Object.keys(parties) as PartyId[])
    .sort()
    .filter((p) => (parties[p]?.seats ?? 0) > 0);
  if (seated.length <= maxParties) return seated;
  return [...seated]
    .sort((a, b) => (parties[b]?.seats ?? 0) - (parties[a]?.seats ?? 0) || (a < b ? -1 : 1))
    .slice(0, maxParties)
    .sort();
}

/** True if any member refuses another member outright (partner red line), either way round. */
export function partnerVeto(
  parties: Readonly<Record<PartyId, Party>>,
  members: readonly PartyId[],
): boolean {
  for (const a of members) {
    const pa = parties[a];
    if (!pa) continue;
    for (const line of pa.redLines) {
      if (line.kind !== 'partner') continue;
      if (members.includes(line.target as PartyId) && line.target !== a) return true;
    }
  }
  return false;
}

/** Score one candidate set (no feasibility check; see `enumerateFormations`). */
export function scoreSet(
  input: FormationInput,
  members: readonly PartyId[],
  seated: readonly PartyId[],
): FormationOption {
  const { parties, ego, majority, def } = input;
  const seats = members.reduce((n, p) => n + (parties[p]?.seats ?? 0), 0);

  let spread = 0;
  for (let i = 0; i < members.length; i++)
    for (let j = i + 1; j < members.length; j++) {
      const a = parties[members[i] as PartyId];
      const b = parties[members[j] as PartyId];
      if (a && b) spread = Math.max(spread, ideologyDistance(a.ideology, b.ideology));
    }

  const conflicts: RedLineConflict[] = [];
  for (const h of members) {
    const holder = parties[h];
    if (!holder) continue;
    for (const line of holder.redLines) {
      if (line.kind !== 'policy') continue;
      for (const p of members) {
        const partner = parties[p];
        if (p === h || !partner) continue;
        if (crossesRedLine(line, partner))
          conflicts.push({
            holder: h,
            partner: p,
            redLine: line.id,
            kind: line.kind,
            hidden: line.hidden,
          });
      }
    }
  }

  let egoConflicts = 0;
  for (let i = 0; i < members.length; i++)
    for (let j = i + 1; j < members.length; j++) {
      if (
        (ego[members[i] as PartyId] ?? 0) >= def.egoThreshold &&
        (ego[members[j] as PartyId] ?? 0) >= def.egoThreshold
      )
        egoConflicts += 1;
    }

  const minimalWinning = members.every((p) => seats - (parties[p]?.seats ?? 0) < majority);

  const pos = (p: PartyId): number => parties[p]?.ideology[def.mainAxis] ?? 0;
  const lo = Math.min(...members.map(pos));
  const hi = Math.max(...members.map(pos));
  const connected = seated.every((p) => members.includes(p) || !(pos(p) > lo && pos(p) < hi));

  const w = def.score;
  const score =
    -spread * w.spread -
    conflicts.length * w.redLineConflict -
    egoConflicts * w.egoConflict +
    (minimalWinning ? w.minimalWinning : 0) +
    (connected ? w.connected : 0);

  return {
    members: [...members],
    seats,
    score,
    spread,
    minimalWinning,
    connected,
    conflicts,
    egoConflicts,
  };
}

/**
 * Every feasible set (reaches the majority, no partner veto, contains the formateur if one is
 * given), best first. Ties break on fewer parties, then more seats, then the member list.
 */
export function enumerateFormations(input: FormationInput): FormationOption[] {
  const seated = formationParties(input.parties, input.def.maxParties);
  const n = seated.length;
  const out: FormationOption[] = [];
  for (let mask = 1; mask < 1 << n; mask++) {
    const members = seated.filter((_, i) => (mask & (1 << i)) !== 0);
    if (input.formateur && !members.includes(input.formateur)) continue;
    const seats = members.reduce((acc, p) => acc + (input.parties[p]?.seats ?? 0), 0);
    if (seats < input.majority) continue;
    if (partnerVeto(input.parties, members)) continue;
    out.push(scoreSet(input, members, seated));
  }
  return out.sort(
    (a, b) =>
      b.score - a.score ||
      a.members.length - b.members.length ||
      b.seats - a.seats ||
      (a.members.join(',') < b.members.join(',')
        ? -1
        : a.members.join(',') > b.members.join(',')
          ? 1
          : 0),
  );
}

/** The starting positions shown to the formateur: the top `present.max` feasible sets. */
export function presentFormations(input: FormationInput): FormationOption[] {
  return enumerateFormations(input).slice(0, input.def.present.max);
}
