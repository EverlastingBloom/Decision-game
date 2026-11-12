/**
 * pnpm content:lint : validate and lint all content; prints errors and warnings.
 * Also runs the FAFO UI lint over the client's source and styles (section 1A, M7).
 * Exit code 1 on any error (warnings do not fail until their rule is promoted).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileContent, lintClientSource } from '@mandate/content/loader';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const CLIENT_SRC = join(ROOT, 'packages', 'client', 'src');

function clientFiles(dir: string): { path: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return clientFiles(p);
    if (!/\.(tsx?|css)$/.test(e.name)) return [];
    return [{ path: relative(ROOT, p).replace(/\\/g, '/'), text: readFileSync(p, 'utf8') }];
  });
}

const r = compileContent();
const ui = lintClientSource(clientFiles(CLIENT_SRC));
const errors = [...r.errors, ...ui];
for (const w of r.warnings)
  console.warn(
    `warn  [${w.rule}] ${w.file} ${w.path}: ${w.message}${w.suggestion ? `  (${w.suggestion})` : ''}`,
  );
for (const e of errors)
  console.error(
    `error [${e.rule}] ${e.file} ${e.path}: ${e.message}${e.suggestion ? `  (${e.suggestion})` : ''}`,
  );
console.log(`content:lint  errors=${errors.length} warnings=${r.warnings.length}`);
process.exit(errors.length > 0 ? 1 : 0);
