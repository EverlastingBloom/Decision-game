/**
 * pnpm content:lint [--lock-ids] : validate and lint all content; prints errors and warnings.
 * Also runs the FAFO UI lint over the client's source and styles (section 1A, M7).
 * Also prints the section 19 content inventory against the v1 targets (D-127).
 * Checks the asset manifest against the files, the palette and docs/ASSETS.md (D-151).
 * Checks ids.lock.json (D-121): a removed id is a warning until the lock is enforced, then an
 * error. --lock-ids adds new ids to the lock (it never removes one).
 * Exit code 1 on any error (warnings do not fail until their rule is promoted).
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CONTENT_ROOT,
  compileContent,
  contentInventory,
  extendLock,
  formatInventory,
  lintArt,
  lintClientSource,
  lintIdLock,
  unlockedIds,
  type IdLock,
} from '@mandate/content/loader';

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
const LOCK = join(CONTENT_ROOT, 'ids.lock.json');
let lock = JSON.parse(readFileSync(LOCK, 'utf8')) as IdLock;
if (r.data && process.argv.includes('--lock-ids')) {
  lock = extendLock(r.data, lock);
  writeFileSync(LOCK, JSON.stringify(lock, null, 2) + '\n');
}
const removed = r.data ? lintIdLock(r.data, lock) : [];
const art = lintArt(
  join(CONTENT_ROOT, 'art'),
  readFileSync(join(ROOT, 'docs', 'ASSETS.md'), 'utf8'),
);
// The generator is client code, but pure: it runs here as it does in the game.
const portrait = (await import(pathToFileURL(join(CLIENT_SRC, 'portrait.ts')).href)) as {
  PARTS: { shapes: string[] };
};
const errors = [...r.errors, ...ui, ...art, ...(lock.enforced ? removed : [])];
const warnings = [...r.warnings, ...(lock.enforced ? [] : removed)];
for (const w of warnings)
  console.warn(
    `warn  [${w.rule}] ${w.file} ${w.path}: ${w.message}${w.suggestion ? `  (${w.suggestion})` : ''}`,
  );
for (const e of errors)
  console.error(
    `error [${e.rule}] ${e.file} ${e.path}: ${e.message}${e.suggestion ? `  (${e.suggestion})` : ''}`,
  );
// Section 19 inventory (D-127): a report, not a lint rule; the M11 gate asks for v1.
if (r.data) {
  console.log('content inventory (have / v1 target):');
  for (const line of formatInventory(contentInventory(r.data, portrait.PARTS.shapes.length)))
    console.log(line);
}
if (r.data) {
  const fresh = unlockedIds(r.data, lock);
  if (fresh.length > 0)
    console.log(`id lock: ${fresh.length} new id(s) not locked yet (pnpm content:lint --lock-ids)`);
}
console.log(`content:lint  errors=${errors.length} warnings=${warnings.length}`);
process.exit(errors.length > 0 ? 1 : 0);
