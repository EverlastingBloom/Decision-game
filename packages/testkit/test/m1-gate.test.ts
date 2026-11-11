/**
 * M1 gate (section 21): a random bot completes 20 cycles with zero invariant failures across
 * 500 seeds; replay reproduces hashes. The engine validates after every dispatch and throws on
 * the first violation, so a clean pass means every intermediate state was valid.
 */
import { describe, expect, it } from 'vitest';
import { createEngine, playReplay, recordReplay, validateState } from '@mandate/core';
import { defaultSetup, loadContent, randomBot } from '../src';

const SEEDS = 500;
const CYCLES = 20;
/** Commands per cycle before we call the phase machine stuck (section 20: no stuck phase). */
const STUCK_LIMIT = 50;

describe('M1 gate', () => {
  it(`random bot: ${CYCLES} cycles x ${SEEDS} seeds, zero invariant failures, replays reproduce`, () => {
    const engine = createEngine(loadContent(), { validate: true });
    const failures: string[] = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      try {
        const rec = recordReplay(engine, defaultSetup(seed));
        const bot = randomBot(seed);
        const end = rec.state.tick + CYCLES;
        while (rec.state.tick < end && rec.state.phase !== 'GameOver') {
          const tick = rec.state.tick;
          let n = 0;
          while (rec.state.tick === tick) {
            const r = rec.dispatch(bot.choose(engine.view(rec.state, 'player')));
            if (r.errors.length > 0) rec.dispatch({ t: 'AdvancePhase' });
            if (++n > STUCK_LIMIT)
              throw new Error(`stuck at tick ${tick} phase ${rec.state.phase}`);
          }
        }
        const v = validateState(rec.state, { roundTrip: 'full' });
        if (v.length > 0) failures.push(`seed ${seed}: ${v.length} violations`);
        if (seed % 50 === 0 && !playReplay(engine, rec.finish()).matches)
          failures.push(`seed ${seed}: replay mismatch`);
      } catch (e) {
        failures.push(`seed ${seed}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    expect(failures).toEqual([]);
  }, 600_000);
});
