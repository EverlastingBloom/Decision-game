/**
 * A late run as the client stores it, for `pnpm test:perf` (D-149): the Oracle plays Valdoria to
 * cycle 40. Usage: npx tsx packages/testkit/scripts/perf-save.ts <out.json>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { serializeSave, STATE_VERSION } from '@mandate/core';
import { defaultSetup, makeBot, testEngine } from '../src/index';

const CYCLES = 40;
const out = process.argv[2];
if (!out) throw new Error('usage: perf-save.ts <out.json>');
const engine = testEngine();

/** The first seed whose run lasts that long. */
function play(): ReturnType<typeof engine.init> {
  for (let seed = 1; seed < 50; seed++) {
    let s = engine.init(defaultSetup(seed));
    const bot = makeBot('oracle', seed);
    while (s.phase !== 'GameOver' && s.tick < CYCLES) {
      let r = engine.dispatch(s, bot.choose(engine.view(s, 'player'), s, engine.content));
      if (r.errors.length > 0) r = engine.dispatch(s, { t: 'AdvancePhase' });
      s = r.state;
    }
    if (s.phase !== 'GameOver') return s;
  }
  throw new Error(`no run reached cycle ${CYCLES}`);
}

const s = play();
const packed = `gz:${gzipSync(serializeSave(s, engine.content)).toString('base64')}`;
const meta = {
  id: 'slot1',
  kind: 'manual',
  slot: 1,
  runId: 'perf',
  savedAt: 1,
  nation: s.nation.name,
  term: 3,
  cycle: CYCLES,
  phase: s.phase,
  tier: s.difficulty.tier,
  policy: 'termCheckpoint',
  version: STATE_VERSION,
  contentHash: engine.content.contentHash,
  bytes: packed.length,
  file: 'saves/slot1.sav',
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  JSON.stringify({
    'saves/slot1.sav': `${JSON.stringify(meta)}\n${packed}`,
    'saves/index.json': JSON.stringify({ v: 2, saves: [meta] }),
  }),
);
console.log(`wrote ${out}: seed ${s.seed}, cycle ${s.tick}, ${s.phase}`);
