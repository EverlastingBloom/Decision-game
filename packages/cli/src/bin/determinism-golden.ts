/**
 * pnpm determinism:golden : (re)generate packages/core/test/golden/determinism.json.
 * The same values are recomputed by core tests in Node and by the client page in a browser
 * (Playwright); any mismatch means a platform-dependent result leaked into the simulation.
 * Re-run after any content change (the engine probe depends on the content hash).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { computeDeterminismProbe, engineProbeHash } from '@mandate/core';
import { loadContent } from '@mandate/testkit';

/** Engine probe parameters (must match the client page). */
export const ENGINE_PROBE = { seed: 42, cycles: 10 } as const;

mkdirSync('packages/core/test/golden', { recursive: true });
const probe = computeDeterminismProbe();
const content = loadContent();
const engine = {
  contentHash: content.contentHash,
  ...ENGINE_PROBE,
  hash: engineProbeHash(content, ENGINE_PROBE.seed, ENGINE_PROBE.cycles),
};
writeFileSync(
  'packages/core/test/golden/determinism.json',
  JSON.stringify({ ...probe, engine }, null, 2) + '\n',
);
console.log(
  `determinism golden written: probeHash=${probe.probeHash} engineHash=${engine.hash} content=${engine.contentHash}`,
);
