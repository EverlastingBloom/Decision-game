/** M1 gate shard 1/4: random bot, 20 cycles, seeds 1-125 (500 seeds across four parallel shards). */
import { describe, expect, it } from 'vitest';
import { runGateSeeds } from '../src/gate';

describe('M1 gate', () => {
  it('random bot: 20 cycles x seeds 1-125, zero invariant failures, replays reproduce', () => {
    expect(runGateSeeds(1, 125, 20)).toEqual([]);
  }, 600_000);
});
