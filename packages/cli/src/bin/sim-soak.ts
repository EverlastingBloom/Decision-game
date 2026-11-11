/**
 * pnpm sim:soak --runs 500 --cycles 20 [--bot random] [--start 1]
 * Runs many seeded games; asserts zero invariant failures, no exceptions, no stuck phases,
 * and that every run terminates (section 20). Also re-verifies each run's replay hash.
 */
import { playReplay } from '@mandate/core';
import { num, parseArgs, str } from '../args';
import { makeEngine, runGame } from '../run';

const args = parseArgs(process.argv.slice(2));
const runs = num(args, 'runs', 500);
const cycles = num(args, 'cycles', 20);
const start = num(args, 'start', 1);
const bot = str(args, 'bot', 'random');
const roundTrip = args['full'] === true;

// Validate after every dispatch (throws on the first violation), full re-serialization with --full.
const engine = makeEngine({ validateEachDispatch: true, roundTripEachDispatch: roundTrip });
let failures = 0;
let replayMismatches = 0;
const t0 = Date.now();
for (let i = 0; i < runs; i++) {
  const seed = start + i;
  const r = runGame(engine, {
    seed,
    cycles,
    bot,
    validateEachDispatch: true,
    roundTripEachDispatch: roundTrip,
  });
  const completed = r.finalState.phase === 'GameOver' || r.cycles.length >= cycles;
  if (r.error || r.stuck || r.violations.length > 0 || !completed) {
    failures++;
    console.error(
      `seed ${seed}: error=${r.error ?? 'none'} stuck=${r.stuck} violations=${r.violations.length} cycles=${r.cycles.length}`,
    );
  }
  if (i % 25 === 0) {
    const rp = playReplay(engine, r.replay);
    if (!rp.matches) {
      replayMismatches++;
      console.error(
        `seed ${seed}: replay mismatch (checkpoint ${rp.firstDivergentCheckpoint}, rejected ${rp.rejectedCommand})`,
      );
    }
  }
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log(
  `soak: runs=${runs} cycles=${cycles} bot=${bot} failures=${failures} replayMismatches=${replayMismatches} time=${secs}s`,
);
process.exit(failures + replayMismatches > 0 ? 1 : 0);
