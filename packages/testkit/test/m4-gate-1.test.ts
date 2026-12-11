/**
 * M4 gate shard 1/4 (section 21): NPC-only simulation, player passive, 100 cycles x seeds
 * 1-25 (100 runs across four parallel shards), validated after every dispatch. Every run
 * produces off-screen events, and at least 40% of runs see at least one betrayal.
 */
import { describe, expect, it } from 'vitest';
import { runNpcSeeds } from '../src/gate';
import { FULL_GATES, gateSize } from './tier';

/** Fast tier (D-108): 5 seeds with per-run checks; the betrayal ratio is judged only at full size. */
const TO = gateSize(25, 5);

describe('M4 gate', () => {
  it(`NPC-only: 100 cycles x seeds 1-${TO}, off-screen events in every run, betrayals in >= 40%`, () => {
    const runs = runNpcSeeds(1, TO, 100, true);
    for (const r of runs) {
      expect(r.error, `seed ${r.seed}`).toBeNull();
      expect(r.violations, `seed ${r.seed}`).toBe(0);
      expect(r.cycles, `seed ${r.seed}`).toBe(100);
      expect(r.offscreen, `seed ${r.seed}`).toBeGreaterThan(0);
    }
    if (!FULL_GATES) return;
    const withBetrayal = runs.filter((r) => r.betrayals > 0).length;
    expect(withBetrayal / runs.length).toBeGreaterThanOrEqual(0.4);
  }, 900_000);
});
