/**
 * M1 gate shard 1/4: random bot, 20 cycles, seeds 1-125 (500 seeds across four parallel shards).
 * Fast tier (D-108): seeds 26-50 only, which includes seed 50, so one replay is still verified.
 */
import { describe, expect, it } from 'vitest';
import { runGateSeeds } from '../src/gate';
import { gateSize } from './tier';

const [FROM, TO] = gateSize([1, 125], [26, 50]);

describe('M1 gate', () => {
  it(`random bot: 20 cycles x seeds ${FROM}-${TO}, zero invariant failures, replays reproduce`, () => {
    expect(runGateSeeds(FROM, TO, 20)).toEqual([]);
  }, 600_000);
});
