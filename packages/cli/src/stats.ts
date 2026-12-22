/**
 * Statistics for the balance harness (M11 slice 6a): pure, no content and no I/O.
 */

/** z for a two-sided 95% interval. */
const Z95 = 1.959964;

/** 95% Wilson score interval for `k` successes in `n` trials, as shares in 0..1. */
export function wilson(k: number, n: number): [number, number] {
  if (n <= 0) return [0, 1];
  const p = k / n;
  const z2 = Z95 * Z95;
  const mid = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  // At the ends the exact bound is 0 or 1; rounding error must not leave it a hair outside.
  return [k <= 0 ? 0 : Math.max(0, mid - half), k >= n ? 1 : Math.min(1, mid + half)];
}

export type Verdict = 'in' | 'low' | 'high' | 'unsure';

/**
 * A survival rate against its band. `in`: the rate is inside. `low` or `high`: it is outside and
 * its interval does not touch the band. `unsure`: it is outside but the interval touches the
 * band, so more seeds are needed before anyone tunes for it.
 */
export function verdictOf(k: number, n: number, band: readonly [number, number]): Verdict {
  const rate = n > 0 ? k / n : 0;
  const [lo, hi] = band;
  if (rate >= lo && rate <= hi) return 'in';
  const [a, b] = wilson(k, n);
  if (b < lo) return 'low';
  if (a > hi) return 'high';
  return 'unsure';
}

/** Mean of a list (null when empty). */
export function mean(xs: readonly number[]): number | null {
  return xs.length > 0 ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
