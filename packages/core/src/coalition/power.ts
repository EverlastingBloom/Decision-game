/**
 * Power indices (section 9): seat count is not power.
 *
 * Banzhaf: a party's swing count is the number of winning coalitions it belongs to that lose
 * when it leaves. The normalized index divides by the total swings. Exact enumeration over
 * 2^n subsets in integer arithmetic, so the result is the same on every engine.
 */
import type { PartyId } from '../state/ids';

/** Enumeration cap: 2^16 subsets is still instant; larger chambers of parties never occur. */
export const MAX_POWER_PARTIES = 16;

export interface PowerIndex {
  /** Swing counts per party (integers). */
  swings: Record<PartyId, number>;
  totalSwings: number;
  /** Normalized Banzhaf index, 0..1, summing to 1 (all 0 if nobody is ever pivotal). */
  banzhaf: Record<PartyId, number>;
}

/**
 * Banzhaf index for a weighted majority game. Parties with no seats are kept in the output
 * with zero swings. Party order is sorted, so the result never depends on object key order.
 */
export function banzhafIndex(seats: Readonly<Record<PartyId, number>>, quota: number): PowerIndex {
  const all = (Object.keys(seats) as PartyId[]).sort();
  const ids = all.filter((p) => (seats[p] ?? 0) > 0);
  if (ids.length > MAX_POWER_PARTIES)
    throw new Error(`banzhafIndex: ${ids.length} seated parties exceeds ${MAX_POWER_PARTIES}`);
  const w = ids.map((p) => seats[p] ?? 0);
  const n = ids.length;
  const counts = new Array<number>(n).fill(0);
  const subsets = 1 << n;
  for (let mask = 0; mask < subsets; mask++) {
    let total = 0;
    for (let i = 0; i < n; i++) if (mask & (1 << i)) total += w[i] ?? 0;
    if (total < quota) continue;
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i) && total - (w[i] ?? 0) < quota) counts[i] = (counts[i] ?? 0) + 1;
    }
  }
  const totalSwings = counts.reduce((a, b) => a + b, 0);
  const swings: Record<PartyId, number> = {};
  const banzhaf: Record<PartyId, number> = {};
  for (const p of all) {
    swings[p] = 0;
    banzhaf[p] = 0;
  }
  ids.forEach((p, i) => {
    const c = counts[i] ?? 0;
    swings[p] = c;
    banzhaf[p] = totalSwings > 0 ? c / totalSwings : 0;
  });
  return { swings, totalSwings, banzhaf };
}

/**
 * Kingmaker ratio: power share over seat share. Above 1 a party punches above its size; the
 * UI and party AI use it to price demands (a tiny pivotal party asks for more).
 */
export function powerRatio(
  index: PowerIndex,
  seats: Readonly<Record<PartyId, number>>,
): Record<PartyId, number> {
  const ids = (Object.keys(seats) as PartyId[]).sort();
  const total = ids.reduce((n, p) => n + (seats[p] ?? 0), 0);
  const out: Record<PartyId, number> = {};
  for (const p of ids) {
    const share = total > 0 ? (seats[p] ?? 0) / total : 0;
    out[p] = share > 0 ? (index.banzhaf[p] ?? 0) / share : 0;
  }
  return out;
}
