/**
 * pnpm bench [--seeds 3] [--cycles 200] [--bot competent] [--budget-ms 50] [--heap-mb 64] [--json]
 *             [--play]  (--play: real endings instead of the observer sandbox)
 *
 * The section 20 performance budget (M11 slice 1, D-124): a full cycle's simulation under 50 ms,
 * and heap growth bounded over 200 cycles. Content loads and the engine is built once, before
 * timing starts, so tsx startup and YAML parsing are not counted (they dominate `sim:run`'s wall
 * time). Each cycle is timed from its Briefing to the next Briefing: the engine's dispatches
 * (`engine` time) and, separately, everything including the bot's choices and the player view it
 * reads (`total` time). The budget applies to the engine time's 95th percentile; the worst cycle
 * is reported too. Heap is measured after a forced GC (run with --expose-gc, which the pnpm script
 * passes) at cycle 10 and at the end, so start-up allocation does not count as growth.
 *
 * Exits 1 when a budget is broken, so CI can run it as a gate.
 */
import { performance } from 'node:perf_hooks';
import { createEngine, type Command } from '@mandate/core';
import { defaultSetup, loadContent, makeBot } from '@mandate/testkit';
import { num, parseArgs, str } from '../args';

const args = parseArgs(process.argv.slice(2));
const seeds = num(args, 'seeds', 3);
const cycles = num(args, 'cycles', 200);
const botName = str(args, 'bot', 'competent');
const budgetMs = num(args, 'budget-ms', 50);
const heapBudgetMb = num(args, 'heap-mb', 64);
const asJson = args['json'] === true;
/** Commands in one cycle before the bench calls it stuck (matches the soak's ceiling). */
const MAX_COMMANDS_PER_CYCLE = 400;
/** Cycles before the heap baseline is taken, so start-up allocation is not counted as growth. */
const WARMUP_CYCLES = 10;

const gc = (globalThis as { gc?: () => void }).gc;
const heapMb = (): number => {
  gc?.();
  return process.memoryUsage().heapUsed / (1024 * 1024);
};

const content = loadContent();
// The observer sandbox (a harness-only engine option) keeps a run going past removal and the
// run-length limit, so one run reaches 200 cycles; the work per cycle is the same as in play.
const sandbox = args['play'] !== true;
const engine = createEngine(content, { validate: false, sandbox });

function pct(xs: number[], p: number): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0;
}

interface SeedResult {
  seed: number;
  cycles: number;
  engineMs: number[];
  totalMs: number[];
  heapGrowthMb: number;
  ended: string | null;
}

function benchSeed(seed: number): SeedResult {
  let state = engine.init(defaultSetup(seed, {}));
  const bot = makeBot(botName, seed);
  const engineMs: number[] = [];
  const totalMs: number[] = [];
  let baseline = heapMb();
  const start = state.tick;
  let done = 0;
  while (state.phase !== 'GameOver' && state.tick < start + cycles) {
    const tick = state.tick;
    let eng = 0;
    const t0 = performance.now();
    for (let n = 0; state.tick === tick && state.phase !== 'GameOver'; n++) {
      if (n > MAX_COMMANDS_PER_CYCLE) throw new Error(`seed ${seed}: stuck at tick ${tick}`);
      const cmd: Command = bot.choose(engine.view(state, 'player'), state, content);
      const a = performance.now();
      let r = engine.dispatch(state, cmd);
      if (r.errors.length > 0) r = engine.dispatch(state, { t: 'AdvancePhase' });
      eng += performance.now() - a;
      state = r.state;
    }
    totalMs.push(performance.now() - t0);
    engineMs.push(eng);
    done++;
    if (done === WARMUP_CYCLES) baseline = heapMb();
  }
  const growth = done > WARMUP_CYCLES ? heapMb() - baseline : 0;
  return {
    seed,
    cycles: done,
    engineMs,
    totalMs,
    heapGrowthMb: growth,
    ended: state.phase === 'GameOver' ? (state.gameOver?.cause ?? 'over') : null,
  };
}

const results = Array.from({ length: seeds }, (_, i) => benchSeed(i + 1));
const allEngine = results.flatMap((r) => r.engineMs);
const allTotal = results.flatMap((r) => r.totalMs);
const r2 = (x: number): number => Math.round(x * 100) / 100;
const summary = {
  bot: botName,
  sandbox,
  seeds,
  cyclesRun: allEngine.length,
  engineMs: {
    mean: r2(allEngine.reduce((a, b) => a + b, 0) / Math.max(1, allEngine.length)),
    p50: r2(pct(allEngine, 0.5)),
    p95: r2(pct(allEngine, 0.95)),
    max: r2(Math.max(0, ...allEngine)),
  },
  totalMs: { p50: r2(pct(allTotal, 0.5)), p95: r2(pct(allTotal, 0.95)) },
  heapGrowthMb: r2(Math.max(0, ...results.map((r) => r.heapGrowthMb))),
  gcForced: gc !== undefined,
  budget: { engineP95Ms: budgetMs, heapGrowthMb: heapBudgetMb },
  perSeed: results.map((r) => ({
    seed: r.seed,
    cycles: r.cycles,
    p95: r2(pct(r.engineMs, 0.95)),
    heapGrowthMb: r2(r.heapGrowthMb),
    ended: r.ended,
  })),
};
const overTime = summary.engineMs.p95 > budgetMs;
const overHeap = summary.heapGrowthMb > heapBudgetMb;
if (asJson) console.log(JSON.stringify(summary, null, 2));
else {
  console.log(
    `bench: bot=${botName}${sandbox ? ' (sandbox)' : ''} seeds=${seeds} cycles=${summary.cyclesRun} engine ms/cycle mean=${summary.engineMs.mean} p50=${summary.engineMs.p50} p95=${summary.engineMs.p95} max=${summary.engineMs.max} (with bot p95=${summary.totalMs.p95}) heapGrowth=${summary.heapGrowthMb}MB${gc ? '' : ' (no --expose-gc: heap figures include garbage)'}`,
  );
  for (const s of summary.perSeed)
    console.log(
      `  seed ${s.seed}: ${s.cycles} cycles, p95 ${s.p95} ms, heap +${s.heapGrowthMb} MB${s.ended ? `, ended: ${s.ended}` : ''}`,
    );
  console.log(
    `budget: engine p95 <= ${budgetMs} ms ${overTime ? 'BROKEN' : 'ok'}; heap growth <= ${heapBudgetMb} MB ${overHeap ? 'BROKEN' : 'ok'}`,
  );
}
process.exit(overTime || overHeap ? 1 : 0);
