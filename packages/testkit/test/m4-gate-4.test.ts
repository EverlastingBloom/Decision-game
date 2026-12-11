/**
 * M4 gate shard 4/4 (section 21): NPC-only simulation, player passive, 100 cycles x seeds
 * 76-100 (100 runs across four parallel shards), validated after every dispatch. Every run
 * produces off-screen events, and at least 40% of runs see at least one betrayal.
 */
import { describe, expect } from 'vitest';
import { runNpcSeeds } from '../src/gate';
import { gateIt } from './tier';

describe('M4 gate', () => {
  // Gate tier only (D-108).
  gateIt(
    'NPC-only: 100 cycles x seeds 76-100, off-screen events in every run, betrayals in >= 40%',
    () => {
      const runs = runNpcSeeds(76, 100, 100, true);
      for (const r of runs) {
        expect(r.error, `seed ${r.seed}`).toBeNull();
        expect(r.violations, `seed ${r.seed}`).toBe(0);
        expect(r.cycles, `seed ${r.seed}`).toBe(100);
        expect(r.offscreen, `seed ${r.seed}`).toBeGreaterThan(0);
      }
      const withBetrayal = runs.filter((r) => r.betrayals > 0).length;
      expect(withBetrayal / runs.length).toBeGreaterThanOrEqual(0.4);
    },
    900_000,
  );
});
