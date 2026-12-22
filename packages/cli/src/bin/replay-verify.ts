/**
 * pnpm replay:verify [file ...] : re-simulate replays and compare hashes.
 * With no arguments, verifies every golden replay in packages/testkit/replays/.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createEngine, playReplay, replayContentFault, type ReplayFile } from '@mandate/core';
import { loadContent } from '@mandate/testkit';

const dir = 'packages/testkit/replays';
const files =
  process.argv.slice(2).length > 0
    ? process.argv.slice(2)
    : readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .map((f) => join(dir, f));
const engine = createEngine(loadContent(), { validate: true });
let bad = 0;
for (const f of files) {
  const replay = JSON.parse(readFileSync(f, 'utf8')) as ReplayFile;
  // A replay reproduces only under the rules it was recorded with (D-121); strings do not count.
  const fault = replayContentFault(replay, engine.content);
  const r = playReplay(engine, replay);
  console.log(
    `${r.matches && !fault ? 'ok  ' : 'FAIL'} ${f}  expected=${replay.finalHash} got=${r.finalHash}${fault ? `  (${fault})` : ''}`,
  );
  if (!r.matches || fault) bad++;
}
process.exit(bad > 0 ? 1 : 0);
