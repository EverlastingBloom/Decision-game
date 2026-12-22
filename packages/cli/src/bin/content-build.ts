/**
 * pnpm content:build : compile YAML into packages/content/dist/bundle.json with its hashes.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT_ROOT } from '@mandate/content/loader';
import { canonicalJson } from '@mandate/core';
import { loadContent } from '@mandate/testkit';

try {
  const bundle = loadContent();
  const outDir = join(CONTENT_ROOT, 'dist');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'bundle.json'), canonicalJson(bundle));
  console.log(
    `content:build ok  hash=${bundle.contentHash} rules=${bundle.rulesHash}  verbs=${bundle.verbs.length} archetypes=${bundle.archetypes.length} nations=${bundle.nations.length}`,
  );
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
