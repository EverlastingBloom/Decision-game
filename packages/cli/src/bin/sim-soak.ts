/**
 * pnpm sim:soak --runs 500 --cycles 20 [--bot random] [--start 1] [--full] [--jobs N]
 *               [--constitution presidential_republic] [--nation <template id>] [--pack <pack id>] [--coverage]
 * --coverage (M10 slice 7, D-122): also count, per scenario, the runs that started it, and fail
 * when any scenario in content never fired (the alpha gate runs it at --runs 2000).
 * Runs many seeded games; asserts zero invariant failures, no exceptions, no stuck phases,
 * and that every run terminates (section 20). Also re-verifies every 25th run's replay hash.
 * Games run on `--jobs N` worker processes (default: one per physical core; D-110), and the report
 * is printed in seed order, the same for any N.
 */
import { playReplay } from '@mandate/core';
import { num, parseArgs, str } from '../args';
import { defaultJobs, isPoolWorker, runPool, serveJobs } from '../pool';
import { makeEngine, runGame } from '../run';

const args = parseArgs(process.argv.slice(2));
const runs = num(args, 'runs', 500);
const cycles = num(args, 'cycles', 20);
const start = num(args, 'start', 1);
const bot = str(args, 'bot', 'random');
const roundTrip = args['full'] === true;
const jobs = num(args, 'jobs', defaultJobs());
const constitution = str(args, 'constitution', '') || null;
const nation = str(args, 'nation', '') || null;
const pack = str(args, 'pack', '') || null;
const coverage = args['coverage'] === true;

// Validate after every dispatch (throws on the first violation), full re-serialization with --full.
const engine = makeEngine({ validateEachDispatch: true, roundTripEachDispatch: roundTrip });

interface Soak {
  seed: number;
  /** A line for the failure report, or null when the run is clean. */
  failure: string | null;
  /** A line for the replay report, or null when it matches or was not checked. */
  mismatch: string | null;
  /** Scenario defs this run started. */
  scenarios: string[];
}

function soak(i: number): Soak {
  const seed = start + i;
  const r = runGame(engine, {
    seed,
    cycles,
    bot,
    constitution,
    nation,
    pack,
    validateEachDispatch: true,
    roundTripEachDispatch: roundTrip,
  });
  const completed = r.finalState.phase === 'GameOver' || r.cycles.length >= cycles;
  const failure =
    r.error || r.stuck || r.violations.length > 0 || !completed
      ? `seed ${seed}: error=${r.error ?? 'none'} stuck=${r.stuck} violations=${r.violations.length} cycles=${r.cycles.length}`
      : null;
  let mismatch: string | null = null;
  if (i % 25 === 0) {
    const rp = playReplay(engine, r.replay);
    if (!rp.matches)
      mismatch = `seed ${seed}: replay mismatch (checkpoint ${rp.firstDivergentCheckpoint}, rejected ${rp.rejectedCommand})`;
  }
  return { seed, failure, mismatch, scenarios: r.scenariosStarted };
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const results = await runPool(
    Array.from({ length: runs }, (_, i) => i),
    jobs,
    soak,
  );
  let failures = 0;
  let replayMismatches = 0;
  for (const r of results) {
    if (r.failure) {
      failures++;
      console.error(r.failure);
    }
    if (r.mismatch) {
      replayMismatches++;
      console.error(r.mismatch);
    }
  }
  let unfired = 0;
  if (coverage) {
    const fired = new Map<string, number>();
    for (const r of results) for (const d of r.scenarios) fired.set(d, (fired.get(d) ?? 0) + 1);
    console.log('scenario coverage (runs that started each):');
    for (const def of engine.content.scenarios.map((x) => x.id).sort()) {
      const n = fired.get(def) ?? 0;
      if (n === 0) unfired++;
      console.log(`  ${def.padEnd(28)} ${String(n).padStart(5)}${n === 0 ? '  NEVER' : ''}`);
    }
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(
    `soak: runs=${runs} cycles=${cycles} bot=${bot} failures=${failures} replayMismatches=${replayMismatches}${coverage ? ` unfiredScenarios=${unfired}` : ''} time=${secs}s workers=${Math.min(jobs, runs)}`,
  );
  process.exit(failures + replayMismatches + unfired > 0 ? 1 : 0);
}

if (isPoolWorker()) serveJobs(soak);
else
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
