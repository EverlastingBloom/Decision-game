/** M1 gate shard 4/4: random bot, 20 cycles, seeds 376-500 (500 seeds across four parallel shards). */
import { describe, expect } from 'vitest';
import { runGateSeeds } from '../src/gate';
import { gateIt } from './tier';

describe('M1 gate', () => {
  // Gate tier only (D-108).
  gateIt(
    'random bot: 20 cycles x seeds 376-500, zero invariant failures, replays reproduce',
    () => {
      expect(runGateSeeds(376, 500, 20)).toEqual([]);
    },
    600_000,
  );
});
