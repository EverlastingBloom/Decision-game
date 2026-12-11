/**
 * pnpm sim:balance [--runs 40] [--start 1] [--bots competent,random,habitual,oracle]
 *                  [--tiers Observer,Statesman,Realpolitik,Day50] [--json out.json]
 *
 * The balance harness (section 17): survival rates by tier and bot against the section 17
 * targets. Each tier runs with its own adaptation setting (Observer Naive, Statesman Observant,
 * Realpolitik Ruthless, Day 50 Paranoid). The random bot is judged over 3 terms, the others over
 * 5. A run survives when it reaches the end of those terms without a game over (or ends on the
 * term limit). No validation inside the engine (speed); `sim:soak` covers invariants.
 * Runs on `--jobs N` worker processes (default: one per physical core; D-110), with results merged in
 * seed order, so the report is the same for any N.
 */
import { writeFileSync } from 'node:fs';
import type { WorldState } from '@mandate/core';
import { loadContent } from '@mandate/testkit';
import { num, parseArgs, str } from '../args';
import { defaultJobs, isPoolWorker, runPool, serveJobs } from '../pool';
import { makeEngine, runGame } from '../run';

type Tier = WorldState['difficulty']['tier'];
type Adaptation = WorldState['difficulty']['adaptation'];

const ADAPTATION: Record<Tier, Adaptation> = {
  Observer: 'Naive',
  Statesman: 'Observant',
  Realpolitik: 'Ruthless',
  Day50: 'Paranoid',
};

/** Section 17 targets: [low, high] survival share, and the terms it is judged over. */
const TARGETS: Record<string, { terms: number; band: Record<Tier, [number, number]> }> = {
  competent: {
    terms: 5,
    band: {
      Observer: [0.55, 0.7],
      Statesman: [0.3, 0.45],
      Realpolitik: [0.1, 0.25],
      Day50: [0.03, 0.1],
    },
  },
  random: {
    terms: 3,
    band: { Observer: [0.1, 0.25], Statesman: [0, 0.08], Realpolitik: [0, 0.02], Day50: [0, 0.01] },
  },
  habitual: {
    terms: 5,
    band: {
      Observer: [0.25, 0.45],
      Statesman: [0.1, 0.25],
      Realpolitik: [0.03, 0.12],
      Day50: [0, 0.04],
    },
  },
  // The Oracle must clear Statesman at 70% or more (the game is winnable and fair).
  oracle: {
    terms: 5,
    band: { Observer: [0.7, 1], Statesman: [0.7, 1], Realpolitik: [0, 1], Day50: [0, 1] },
  },
};

const args = parseArgs(process.argv.slice(2));
const runs = num(args, 'runs', 40);
const start = num(args, 'start', 1);
const bots = str(args, 'bots', 'competent,random,habitual,oracle').split(',');
const tiers = str(args, 'tiers', 'Observer,Statesman,Realpolitik,Day50').split(',') as Tier[];
const jsonOut = typeof args['json'] === 'string' ? args['json'] : null;
const jobs = num(args, 'jobs', defaultJobs());

const content = loadContent();
const perTerm = content.tunables.engine.cyclesPerTerm;
const engine = makeEngine({ validateEachDispatch: false, roundTripEachDispatch: false });

interface Cell {
  bot: string;
  tier: Tier;
  runs: number;
  survived: number;
  rate: number;
  target: [number, number];
  verdict: 'in' | 'low' | 'high';
  meanCycles: number;
  causes: Record<string, number>;
}

interface Job {
  bot: string;
  tier: Tier;
  seed: number;
  cycles: number;
}
interface Outcome {
  ok: boolean;
  cause: string;
  cycles: number;
}

/** One game: survived (or ended on the term limit), its cause, and how many cycles it lasted. */
function play(j: Job): Outcome {
  const r = runGame(engine, {
    seed: j.seed,
    cycles: j.cycles,
    bot: j.bot,
    validateEachDispatch: false,
    roundTripEachDispatch: false,
    tier: j.tier,
    adaptation: ADAPTATION[j.tier],
  });
  const s = r.finalState;
  const over = s.phase === 'GameOver';
  const cause = r.error ? 'error' : over ? (s.gameOver?.cause ?? 'other') : 'survived';
  return { ok: !r.error && (!over || cause === 'termLimit'), cause, cycles: r.cycles.length };
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const plan: Job[] = [];
  for (const bot of bots) {
    const T = TARGETS[bot] ?? TARGETS[bot.split(':')[0] ?? ''] ?? TARGETS['competent'];
    if (!T) throw new Error('no targets');
    for (const tier of tiers)
      for (let i = 0; i < runs; i++)
        plan.push({ bot, tier, seed: start + i, cycles: T.terms * perTerm });
  }
  const outcomes = await runPool(plan, jobs, play);

  const cells: Cell[] = [];
  for (let c = 0; c < plan.length; c += runs) {
    const { bot, tier } = plan[c] as Job;
    const T = TARGETS[bot] ?? TARGETS[bot.split(':')[0] ?? ''] ?? TARGETS['competent'];
    if (!T) throw new Error('no targets');
    let survived = 0;
    let total = 0;
    const causes: Record<string, number> = {};
    for (const o of outcomes.slice(c, c + runs)) {
      causes[o.cause] = (causes[o.cause] ?? 0) + 1;
      if (o.ok) survived += 1;
      total += o.cycles;
    }
    const rate = survived / runs;
    const [lo, hi] = T.band[tier];
    const cell: Cell = {
      bot,
      tier,
      runs,
      survived,
      rate,
      target: [lo, hi],
      verdict: rate < lo ? 'low' : rate > hi ? 'high' : 'in',
      meanCycles: total / runs,
      causes,
    };
    cells.push(cell);
    console.log(
      `${bot.padEnd(10)} ${tier.padEnd(12)} ${String(survived).padStart(3)}/${runs}  ${(rate * 100).toFixed(0).padStart(3)}%  target ${Math.round(lo * 100)}-${Math.round(hi * 100)}%  ${cell.verdict.padEnd(4)}  mean ${cell.meanCycles.toFixed(1)} cycles  ${JSON.stringify(causes)}`,
    );
  }
  console.log(
    `balance: ${cells.length} cells, ${runs} runs each, ${((Date.now() - t0) / 1000).toFixed(0)}s on ${Math.min(jobs, plan.length)} worker(s)`,
  );
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ runs, start, cells }, null, 2));
}

if (isPoolWorker()) serveJobs(play);
else
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
