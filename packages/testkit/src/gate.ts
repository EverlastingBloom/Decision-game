/**
 * M1 gate runner (section 21): a random bot plays `cycles` cycles per seed with validation after
 * every dispatch. Losing office (an election or confidence vote) ends a run early and is a
 * legitimate outcome, not a failure. Returns failure descriptions (empty when the gate passes).
 */
import { createEngine, playReplay, recordReplay, validateState } from '@mandate/core';
import { randomBot } from './bots';
import { defaultSetup, loadContent } from './index';

/** Commands per cycle before the phase machine counts as stuck (section 20). */
export const STUCK_LIMIT = 50;

export function runGateSeeds(fromSeed: number, toSeed: number, cycles: number): string[] {
  const engine = createEngine(loadContent(), { validate: true });
  const failures: string[] = [];
  for (let seed = fromSeed; seed <= toSeed; seed++) {
    try {
      const rec = recordReplay(engine, defaultSetup(seed));
      const bot = randomBot(seed);
      const end = rec.state.tick + cycles;
      const over = (): boolean => rec.state.phase === 'GameOver';
      while (rec.state.tick < end && !over()) {
        const tick = rec.state.tick;
        let n = 0;
        while (rec.state.tick === tick && !over()) {
          const r = rec.dispatch(bot.choose(engine.view(rec.state, 'player')));
          if (r.errors.length > 0) rec.dispatch({ t: 'AdvancePhase' });
          if (++n > STUCK_LIMIT) throw new Error(`stuck at tick ${tick} phase ${rec.state.phase}`);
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
  return failures;
}
