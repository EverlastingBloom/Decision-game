/**
 * pnpm sim:balance [--runs 40] [--start 1] [--bots competent,random,habitual,oracle]
 *                  [--tiers Observer,Statesman,Realpolitik,Day50] [--json out.json]
 *                  [--nation <template id>] [--pack <pack id>] [--constitution <id>] [--check]
 *
 * The balance harness (section 17): survival rates by tier and bot against the section 17
 * targets. Each tier runs with its own adaptation setting (Observer Naive, Statesman Observant,
 * Realpolitik Ruthless, Day 50 Paranoid). The random bot is judged over 3 terms, the others over
 * 5. A run survives when it reaches the end of those terms without a game over (or ends on the
 * term limit). No validation inside the engine (speed); `sim:soak` covers invariants.
 * Each rate comes with its 95% Wilson interval; a rate outside its band whose interval still
 * touches it reads `unsure` (run more seeds). The second line of a cell says why runs were lost:
 * the term, the approval change, the seat margin at each election, and the quota strikes.
 * --check exits 1 when any cell is `low` or `high` (M11 slice 6a).
 * Runs on `--jobs N` worker processes (default: one per physical core; D-110), with results merged in
 * seed order, so the report is the same for any N.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PartyId, WorldState } from '@mandate/core';
import { loadContent } from '@mandate/testkit';
import { num, orExit, parseArgs, str } from '../args';
import { defaultJobs, isPoolWorker, runPool, serveJobs } from '../pool';
import { checkSetupIds, makeEngine, runGame } from '../run';
import { mean, verdictOf, wilson, type Verdict } from '../stats';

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
const nation = str(args, 'nation', '') || null;
const pack = str(args, 'pack', '') || null;
const constitution = str(args, 'constitution', '') || null;
const check = args['check'] === true;

const content = loadContent();
const perTerm = content.tunables.engine.cyclesPerTerm;
const engine = makeEngine({ validateEachDispatch: false, roundTripEachDispatch: false });
orExit(() => {
  checkSetupIds(content, { nation, pack, constitution });
  for (const t of tiers)
    if (!(t in ADAPTATION))
      throw new Error(`--tiers "${t}" is unknown (valid: ${Object.keys(ADAPTATION).join(', ')})`);
});

interface Cell {
  bot: string;
  tier: Tier;
  runs: number;
  survived: number;
  rate: number;
  /** 95% Wilson interval of the rate. */
  interval: [number, number];
  target: [number, number];
  verdict: Verdict;
  meanCycles: number;
  causes: Record<string, number>;
  /** Losses by the term they came in (1-based). */
  lossTerms: Record<string, number>;
  /** Mean change in true approval from the start to the last cycle. */
  approvalChange: number | null;
  /** Mean seats over (or under) the majority the outgoing government kept, by election. */
  seatMargins: (number | null)[];
  /** Share of judged terms that were a strike, and how often each quota was missed. */
  strikeRate: number | null;
  missed: Record<string, number>;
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
  /** The term the run was lost in, or null when it survived. */
  lossTerm: number | null;
  approvalChange: number;
  margins: number[];
  termsJudged: number;
  strikes: number;
  missed: string[];
}

/** One game: survived (or ended on the term limit), its cause, and what led up to it. */
function play(j: Job): Outcome {
  const margins: number[] = [];
  let gov: PartyId[] = [];
  let lastVote: number | null = null;
  const r = runGame(engine, {
    seed: j.seed,
    cycles: j.cycles,
    bot: j.bot,
    validateEachDispatch: false,
    roundTripEachDispatch: false,
    tier: j.tier,
    adaptation: ADAPTATION[j.tier],
    nation,
    pack,
    constitution,
    onCycle: (s) => {
      const last = s.politics.history.at(-1);
      // By tick, not by count: the engine keeps only the latest few elections. The founding vote
      // is in the history from the start, so only later elections have a margin.
      if (lastVote !== null && last && last.tick !== lastVote)
        margins.push(
          gov.reduce((n, p) => n + (last.seats[p] ?? 0), 0) - s.institutions.legislature.majority,
        );
      lastVote = last?.tick ?? 0;
      gov = (Object.keys(s.parties) as PartyId[]).filter((p) => s.parties[p]?.inGovernment);
    },
  });
  const s = r.finalState;
  const over = s.phase === 'GameOver';
  const cause = r.error ? 'error' : over ? (s.gameOver?.cause ?? 'other') : 'survived';
  const ok = !r.error && (!over || cause === 'termLimit');
  const judged = s.pressure.quota.history;
  return {
    ok,
    cause,
    cycles: r.cycles.length,
    lossTerm: ok ? null : Math.floor((s.tick - 1) / perTerm) + 1,
    approvalChange: s.nation.society.approval - s.nation.econ.anchors.approval0,
    margins,
    termsJudged: judged.length,
    strikes: judged.filter((q) => q.missed.length > 0).length,
    missed: judged.flatMap((q) => q.missed),
  };
}

const tally = (xs: readonly string[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const x of [...xs].sort()) out[x] = (out[x] ?? 0) + 1;
  return out;
};
const pctOf = (x: number): string => (x * 100).toFixed(0);
const signed = (x: number | null): string =>
  x === null ? '-' : `${x >= 0 ? '+' : ''}${x.toFixed(1)}`;

function targetsFor(bot: string) {
  const T = TARGETS[bot] ?? TARGETS[bot.split(':')[0] ?? ''] ?? TARGETS['competent'];
  if (!T) throw new Error('no targets');
  return T;
}

function cellOf(bot: string, tier: Tier, outs: readonly Outcome[]): Cell {
  const n = outs.length;
  const survived = outs.filter((o) => o.ok).length;
  const band = targetsFor(bot).band[tier];
  const judged = outs.reduce((a, o) => a + o.termsJudged, 0);
  const elections = Math.max(0, ...outs.map((o) => o.margins.length));
  return {
    bot,
    tier,
    runs: n,
    survived,
    rate: survived / n,
    interval: wilson(survived, n),
    target: [band[0], band[1]],
    verdict: verdictOf(survived, n, band),
    meanCycles: outs.reduce((a, o) => a + o.cycles, 0) / n,
    causes: tally(outs.map((o) => o.cause)),
    lossTerms: tally(outs.flatMap((o) => (o.lossTerm === null ? [] : [`${o.lossTerm}`]))),
    approvalChange: mean(outs.map((o) => o.approvalChange)),
    seatMargins: Array.from({ length: elections }, (_, e) =>
      mean(outs.flatMap((o) => (o.margins[e] === undefined ? [] : [o.margins[e] as number]))),
    ),
    strikeRate: judged > 0 ? outs.reduce((a, o) => a + o.strikes, 0) / judged : null,
    missed: tally(outs.flatMap((o) => o.missed)),
  };
}

function print(c: Cell): void {
  const [lo, hi] = c.target;
  console.log(
    `${c.bot.padEnd(10)} ${c.tier.padEnd(12)} ${String(c.survived).padStart(3)}/${c.runs}  ${pctOf(c.rate).padStart(3)}% [${pctOf(c.interval[0])}-${pctOf(c.interval[1])}]  target ${pctOf(lo)}-${pctOf(hi)}%  ${c.verdict.padEnd(6)}  mean ${c.meanCycles.toFixed(1)} cycles  ${JSON.stringify(c.causes)}`,
  );
  console.log(
    `             losses by term ${JSON.stringify(c.lossTerms)}  approval ${signed(c.approvalChange)}  seat margin ${c.seatMargins.map(signed).join(' ') || '-'}  strikes ${c.strikeRate === null ? '-' : `${pctOf(c.strikeRate)}% of terms`} ${JSON.stringify(c.missed)}`,
  );
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const plan: Job[] = [];
  for (const bot of bots)
    for (const tier of tiers)
      for (let i = 0; i < runs; i++)
        plan.push({ bot, tier, seed: start + i, cycles: targetsFor(bot).terms * perTerm });
  const outcomes = await runPool(plan, jobs, play);

  console.log(
    `setup: nation ${nation ?? 'default'}, constitution ${constitution ?? "the nation's own"}, pack ${pack ?? 'none'}, seeds ${start} to ${start + runs - 1}`,
  );
  const cells: Cell[] = [];
  for (let c = 0; c < plan.length; c += runs) {
    const { bot, tier } = plan[c] as Job;
    const cell = cellOf(bot, tier, outcomes.slice(c, c + runs));
    cells.push(cell);
    print(cell);
  }
  console.log(
    `balance: ${cells.length} cells, ${runs} runs each, ${((Date.now() - t0) / 1000).toFixed(0)}s on ${Math.min(jobs, plan.length)} worker(s)`,
  );
  if (jsonOut) {
    mkdirSync(dirname(jsonOut), { recursive: true });
    writeFileSync(
      jsonOut,
      JSON.stringify({ runs, start, nation, pack, constitution, cells }, null, 2),
    );
  }
  const off = cells.filter((c) => c.verdict === 'low' || c.verdict === 'high');
  if (check && off.length > 0) {
    console.error(
      `check: ${off.length} cell(s) outside their band: ${off.map((c) => `${c.bot} ${c.tier} ${c.verdict}`).join(', ')}`,
    );
    process.exitCode = 1;
  }
}

if (isPoolWorker()) serveJobs(play);
else
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
