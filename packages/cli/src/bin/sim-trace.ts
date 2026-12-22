/**
 * pnpm sim:trace [--runs 20] [--start 1] [--bot oracle] [--tier Statesman] [--cycles 80]
 *                [--nation <id>] [--pack <id>] [--constitution <id>] [--seed N]
 *
 * Why runs are lost (M11 slice 6a): for each seed, the cycle and cause of the loss; then the mean
 * of the numbers that decide it (approval, stability, unrest, officers' discontent, coup risk, the
 * government's seats over the majority, debt) cycle by cycle, over the runs still alive. With
 * --seed it prints that one run instead. A diagnosis tool: it reads the truth, not the view.
 */
import type { PartyId, WorldState } from '@mandate/core';
import { num, orExit, parseArgs, str } from '../args';
import { checkSetupIds, makeEngine, runGame } from '../run';
import { mean } from '../stats';

const args = parseArgs(process.argv.slice(2));
const one = args['seed'] !== undefined;
const start = one ? num(args, 'seed', 1) : num(args, 'start', 1);
const runs = one ? 1 : num(args, 'runs', 20);
const bot = str(args, 'bot', 'oracle');
const tier = str(args, 'tier', 'Statesman') as WorldState['difficulty']['tier'];
const ids = {
  nation: str(args, 'nation', '') || null,
  pack: str(args, 'pack', '') || null,
  constitution: str(args, 'constitution', '') || null,
};
const ADAPT = {
  Observer: 'Naive',
  Statesman: 'Observant',
  Realpolitik: 'Ruthless',
  Day50: 'Paranoid',
} as const;

const engine = makeEngine({ validateEachDispatch: false, roundTripEachDispatch: false });
orExit(() => checkSetupIds(engine.content, ids));
const cycles = num(args, 'cycles', 5 * engine.content.tunables.engine.cyclesPerTerm);

const COLUMNS: Record<string, (s: WorldState) => number> = {
  approval: (s) => s.nation.society.approval,
  stability: (s) => s.nation.society.stability,
  unrest: (s) => s.nation.society.unrest,
  discontent: (s) => s.nation.military.officerCorps.discontent,
  cri: (s) => s.derived.cri,
  margin: (s) =>
    (Object.keys(s.parties) as PartyId[])
      .filter((p) => s.parties[p]?.inGovernment)
      .reduce((n, p) => n + (s.parties[p]?.seats ?? 0), 0) - s.institutions.legislature.majority,
  growth: (s) => s.nation.econ.gdpGrowth,
  jobless: (s) => s.nation.econ.unemployment,
  inflation: (s) => s.nation.econ.inflation,
  debt: (s) => s.nation.econ.debtToGdp,
  tension: (s) => Math.max(0, ...Object.values(s.tension).map((m) => m.value)),
};

const byCycle: Record<string, number>[][] = [];
for (let seed = start; seed < start + runs; seed++) {
  let c = 0;
  const r = runGame(engine, {
    seed,
    cycles,
    bot,
    validateEachDispatch: false,
    roundTripEachDispatch: false,
    tier,
    adaptation: ADAPT[tier],
    ...ids,
    onCycle: (s) => {
      const row = Object.fromEntries(Object.entries(COLUMNS).map(([k, read]) => [k, read(s)]));
      (byCycle[c] ??= []).push(row);
      c += 1;
    },
  });
  const over = r.finalState.gameOver;
  const scen = r.scenariosStarted.join(', ');
  console.log(
    `seed ${String(seed).padStart(4)}  ${over ? `${over.cause} at cycle ${over.tick}` : 'survived'}  [${scen}]${r.error ? `  error: ${r.error}` : ''}`,
  );
}
const names = Object.keys(COLUMNS);
console.log(`\ncycle  alive  ${names.map((n) => n.padStart(10)).join(' ')}`);
byCycle.forEach((rows, c) => {
  const cells = names.map((n) => (mean(rows.map((r) => r[n] as number)) ?? 0).toFixed(1));
  console.log(
    `${String(c + 1).padStart(5)}  ${String(rows.length).padStart(5)}  ${cells.map((x) => x.padStart(10)).join(' ')}`,
  );
});
