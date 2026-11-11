/**
 * Capture a save fixture from the current build (section 19: every schema bump keeps a stored
 * fixture of the old version). Usage: npx tsx packages/testkit/scripts/capture-fixture.ts <out>
 */
import { writeFileSync } from 'node:fs';
import { serializeSave } from '@mandate/core';
import { defaultSetup, testEngine } from '../src/index';

const out = process.argv[2];
if (!out) throw new Error('usage: capture-fixture.ts <out.json>');
const engine = testEngine();
let s = engine.init(defaultSetup(5));
for (let i = 0; i < 7; i++) s = engine.dispatch(s, { t: 'AdvancePhase' }).state;
writeFileSync(out, serializeSave(s, engine.content.contentHash));
console.log(`wrote ${out} (version ${s.version}, tick ${s.tick}, phase ${s.phase})`);
