/**
 * pnpm replay:record --seed 42 --cycles 20 --bot random --out packages/testkit/replays/x.json
 */
import { writeFileSync } from 'node:fs';
import { canonicalJson } from '@mandate/core';
import { num, parseArgs, str } from '../args';
import { makeEngine, runGame } from '../run';

const args = parseArgs(process.argv.slice(2));
const seed = num(args, 'seed', 42);
const cycles = num(args, 'cycles', 20);
const bot = str(args, 'bot', 'random');
const out = str(args, 'out', `packages/testkit/replays/golden-seed${seed}-c${cycles}.json`);
const engine = makeEngine({ validateEachDispatch: true, roundTripEachDispatch: true });
const r = runGame(engine, {
  seed,
  cycles,
  bot,
  validateEachDispatch: true,
  roundTripEachDispatch: true,
});
writeFileSync(out, canonicalJson(r.replay) + '\n');
console.log(
  `recorded ${r.replay.commands.length} commands, ${r.replay.checkpoints.length} checkpoints -> ${out}  final=${r.finalHash}`,
);
