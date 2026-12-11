/**
 * Test tiers (D-108). `pnpm test` is the fast tier: unit, property and integration tests, plus a
 * smoke size of each milestone gate. `pnpm test:gates` (vitest.gates.config.ts) sets
 * MANDATE_GATES=full and runs every gate at full size, including the statistical band tests,
 * which are skipped in the fast tier and never shrunk (a smaller sample makes the bands flaky).
 */
import { describe, it } from 'vitest';

/** True in the gate tier (`pnpm test:gates`). */
export const FULL_GATES = process.env['MANDATE_GATES'] === 'full';

/** The full size in the gate tier, the smoke size in the fast tier. */
export function gateSize<T>(full: T, smoke: T): T {
  return FULL_GATES ? full : smoke;
}

/** A test that runs only in the gate tier: statistical bands and full-size gate shards. */
export const gateIt = FULL_GATES ? it : it.skip;

/** A suite that runs only in the gate tier. */
export const gateDescribe = FULL_GATES ? describe : describe.skip;
