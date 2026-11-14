/**
 * Balance diagnostic (D-102): per bot and tier, the approval drift (vs the start of the run) and
 * the outgoing government's seat margin over the majority at each election.
 * tsx packages/cli/src/bin/sim-elect-probe.ts --runs 12 --bots passive,random,competent,oracle
 */
import type { PartyId, WorldState } from '@mandate/core';
import { loadContent } from '@mandate/testkit';
import { num, parseArgs, str } from '../args';
import { makeEngine, runGame } from '../run';

type Tier = WorldState['difficulty']['tier'];
const ADAPT = {
  Observer: 'Naive',
  Statesman: 'Observant',
  Realpolitik: 'Ruthless',
  Day50: 'Paranoid',
} as const;
const args = parseArgs(process.argv.slice(2));
const runs = num(args, 'runs', 12);
const bots = str(args, 'bots', 'passive,random,competent,oracle').split(',');
const tiers = str(args, 'tiers', 'Observer,Statesman,Realpolitik,Day50').split(',') as Tier[];
const content = loadContent();
const per = content.tunables.engine.cyclesPerTerm;
const engine = makeEngine({ validateEachDispatch: false, roundTripEachDispatch: false });

const mean = (xs: number[] | undefined): string =>
  !xs ? '-' : xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1) : '-';

for (const bot of bots)
  for (const tier of tiers) {
    const drift: number[][] = [[], [], []];
    const margin: number[][] = [[], [], []];
    for (let i = 0; i < runs; i++) {
      // Run election by election so the pre-election government is visible.
      let prevGov: PartyId[] = [];
      for (let e = 0; e < 3; e++) {
        const r = runGame(engine, {
          seed: i + 1,
          cycles: per * (e + 1) - 1,
          bot,
          validateEachDispatch: false,
          roundTripEachDispatch: false,
          tier,
          adaptation: ADAPT[tier],
        });
        const s = r.finalState;
        if (s.phase === 'GameOver') break;
        prevGov = (Object.keys(s.parties) as PartyId[]).filter((p) => s.parties[p]?.inGovernment);
        drift[e]?.push(s.nation.society.approval - s.nation.econ.anchors.approval0);
        const r2 = runGame(engine, {
          seed: i + 1,
          cycles: per * (e + 1),
          bot,
          validateEachDispatch: false,
          roundTripEachDispatch: false,
          tier,
          adaptation: ADAPT[tier],
        });
        const h = r2.finalState.politics.history.at(-1);
        if (!h) break;
        const seats = prevGov.reduce((n, p) => n + (h.seats[p] ?? 0), 0);
        margin[e]?.push(seats - r2.finalState.institutions.legislature.majority);
        if (r2.finalState.phase === 'GameOver') break;
      }
    }
    console.log(
      `${bot.padEnd(10)} ${tier.padEnd(12)} approval drift e1 ${mean(drift[0])} e2 ${mean(drift[1])} e3 ${mean(drift[2])} | camp margin e1 ${mean(margin[0])} e2 ${mean(margin[1])} e3 ${mean(margin[2])}`,
    );
  }
