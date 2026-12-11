/**
 * M1 gate runner (section 21): a random bot plays `cycles` cycles per seed with validation after
 * every dispatch. Losing office (an election or confidence vote) ends a run early and is a
 * legitimate outcome, not a failure. Returns failure descriptions (empty when the gate passes).
 */
import {
  createEngine,
  playReplay,
  recordReplay,
  validateState,
  type Command,
  type Engine,
  type NewGameSetup,
  type WorldState,
} from '@mandate/core';
import { randomBot } from './bots';
import { defaultSetup, loadContent } from './index';

/** Commands per cycle before the phase machine counts as stuck (section 20). */
export const STUCK_LIMIT = 50;

/** Seeds whose replay is re-played and checked; the others skip recording (D-111). */
const REPLAY_EVERY = 50;

/** The engine loop without replay recording: same state updates as `recordReplay`'s dispatch. */
function plainRun(engine: Engine, setup: NewGameSetup) {
  let state: WorldState = engine.init(setup);
  return {
    get state(): WorldState {
      return state;
    },
    dispatch(cmd: Command) {
      const r = engine.dispatch(state, cmd);
      if (r.errors.length === 0) state = r.state;
      return { events: r.events, errors: r.errors };
    },
  };
}

export function runGateSeeds(fromSeed: number, toSeed: number, cycles: number): string[] {
  const engine = createEngine(loadContent(), { validate: true });
  const failures: string[] = [];
  for (let seed = fromSeed; seed <= toSeed; seed++) {
    try {
      const replayed = seed % REPLAY_EVERY === 0;
      const rec = replayed
        ? recordReplay(engine, defaultSetup(seed))
        : plainRun(engine, defaultSetup(seed));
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
      if (replayed && 'finish' in rec && !playReplay(engine, rec.finish()).matches)
        failures.push(`seed ${seed}: replay mismatch`);
    } catch (e) {
      failures.push(`seed ${seed}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return failures;
}

export interface NpcRunResult {
  seed: number;
  cycles: number;
  /** Off-screen events: plots started, advanced, or revealed, and NPC-chosen actions. */
  offscreen: number;
  npcActions: number;
  betrayals: number;
  violations: number;
  error: string | null;
}

/**
 * M4 gate runner (section 21): an NPC-only simulation. The player is passive, and the engine
 * runs in observer sandbox so the run reaches `cycles` even if the player loses office.
 * Validation runs on the final state (and on every dispatch when `validateEach` is set).
 */
export function runNpcSeeds(
  fromSeed: number,
  toSeed: number,
  cycles: number,
  validateEach = false,
): NpcRunResult[] {
  const engine = createEngine(loadContent(), { validate: validateEach, sandbox: true });
  const out: NpcRunResult[] = [];
  for (let seed = fromSeed; seed <= toSeed; seed++) {
    let s = engine.init(defaultSetup(seed));
    const start = s.tick;
    let error: string | null = null;
    try {
      let guard = 0;
      while (s.tick < start + cycles) {
        s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
        if (++guard > cycles * STUCK_LIMIT)
          throw new Error(`stuck at tick ${s.tick} phase ${s.phase}`);
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    out.push({
      seed,
      cycles: s.tick - start,
      offscreen: s.actorSys.stats.offscreen,
      npcActions: s.actorSys.stats.npcActions,
      betrayals: s.actorSys.stats.betrayals,
      violations: validateState(s).length,
      error,
    });
  }
  return out;
}
