/** NPC action mix for tuning. Usage: tsx npc-mix.ts <seed> <cycles> */
import { createEngine } from '@mandate/core';
import { defaultSetup, loadContent } from '../src/index';

const [seed, cycles] = process.argv.slice(2).map(Number);
const engine = createEngine(loadContent(), { validate: false, sandbox: true });
let s = engine.init(defaultSetup(seed ?? 1));
const byVerb = new Map<string, number>();
const byTier = new Map<string, number>();
let atPlayer = 0;
let total = 0;
const kinds = new Map<string, number>();
while (s.tick < 1 + (cycles ?? 40)) {
  const r = engine.dispatch(s, { t: 'AdvancePhase' });
  s = r.state;
  for (const e of r.events) {
    kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + 1);
    if (e.kind === 'VerbApplied' && e.data.side === 'npc') {
      total++;
      byVerb.set(e.data.verb, (byVerb.get(e.data.verb) ?? 0) + 1);
      byTier.set(e.data.tier, (byTier.get(e.data.tier) ?? 0) + 1);
      if (e.data.target === `actor:${s.player.actorId}`) atPlayer++;
    }
  }
}
console.log('npc verbs', total, 'at player', atPlayer);
console.log([...byVerb].sort((a, b) => b[1] - a[1]));
console.log([...byTier]);
console.log([...kinds].sort((a, b) => b[1] - a[1]).slice(0, 30));
console.log(
  'approval',
  s.nation.society.approval,
  'capitals',
  s.player.capitals,
  'rumors',
  s.info.rumors.length,
  'flags',
  Object.keys(s.flags.byId).length,
);
console.log(
  'statuses',
  Object.values(s.actors)
    .map((a) => a.status)
    .filter((x) => x !== 'active'),
);
