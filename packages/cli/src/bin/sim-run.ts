/**
 * pnpm sim:run --seed 42 --cycles 20 --bot random [--nation <template id>] [--pack <pack id>]
 * Prints per-cycle summaries and the final state hash.
 */
import { num, parseArgs, str } from '../args';
import { makeEngine, runGame } from '../run';

const args = parseArgs(process.argv.slice(2));
const seed = num(args, 'seed', 42);
const cycles = num(args, 'cycles', 20);
const bot = str(args, 'bot', 'random');
const nation = str(args, 'nation', '') || null;
const pack = str(args, 'pack', '') || null;

const engine = makeEngine({ validateEachDispatch: true, roundTripEachDispatch: true });
const r = runGame(engine, {
  seed,
  cycles,
  bot,
  nation,
  pack,
  validateEachDispatch: true,
  roundTripEachDispatch: true,
});
const s0 = r.finalState;
console.log(
  `Mandate headless run  seed=${seed}  bot=${bot}  nation=${s0.nation.name}  content=${engine.content.contentHash}`,
);
console.log('cycle term  attn  cap(pub/elite)  approval~  flags  events');
for (const c of r.cycles) {
  console.log(
    `${String(c.tick).padStart(5)} ${String(c.term).padStart(4)}  ${String(c.attention).padStart(4)}  ${String(c.capitalPublic).padStart(7)}/${String(c.capitalElite).padEnd(6)}  ${String(c.approvalShown ?? '?').padStart(9)}  ${String(c.flags).padStart(5)}  ${String(c.events).padStart(6)}`,
  );
}
console.log(
  `final tick=${s0.tick} phase=${s0.phase} commands=${r.replay.commands.length} events=${r.events}`,
);
console.log(`final hash ${r.finalHash}`);
if (r.error || r.stuck || r.violations.length > 0) {
  console.error(
    `FAILED: error=${r.error ?? 'none'} stuck=${r.stuck} violations=${r.violations.length}`,
  );
  process.exit(1);
}
