/** Quick NPC-only measurement for tuning the M4 gate. Usage: tsx npc-probe.ts <from> <to> <cycles> */
import { runNpcSeeds } from '../src/gate';

const [from, to, cycles] = process.argv.slice(2).map(Number);
const t0 = performance.now();
const r = runNpcSeeds(from ?? 1, to ?? 10, cycles ?? 100, process.argv[5] === 'validate');
const ms = performance.now() - t0;
const withBetrayal = r.filter((x) => x.betrayals > 0).length;
console.log(
  r
    .map(
      (x) =>
        `seed ${x.seed}: cycles ${x.cycles} off ${x.offscreen} npc ${x.npcActions} betr ${x.betrayals} viol ${x.violations} ${x.error ?? ''}`,
    )
    .join('\n'),
);
console.log(
  `betrayal runs ${withBetrayal}/${r.length}; ${(ms / r.length).toFixed(0)} ms/run; ${(ms / r.length / (cycles ?? 100)).toFixed(1)} ms/cycle`,
);
