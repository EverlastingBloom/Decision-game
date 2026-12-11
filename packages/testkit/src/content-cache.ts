/**
 * A disk cache for the compiled content bundle (D-111). Every test file runs in its own process,
 * and compiling the YAML (parse, zod, hash) takes about half a second, once per file. The cache
 * holds the compiled bundle with its keys in the original order (not the sorted dist/bundle.json,
 * so nothing that iterates content without sorting can change). It is keyed by a hash of every
 * source file of the content package plus the lockfile, so an edit to YAML, a schema, the
 * loader or a dependency makes it miss and recompile.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { ContentBundle } from '@mandate/content/schema';

const SKIP = new Set(['dist', 'node_modules']);

/** Hash of every file under the content root (paths and bytes) and the workspace lockfile. */
export function contentSourceHash(root: string): string {
  const h = createHash('sha256');
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      if (SKIP.has(name)) continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else {
        h.update(relative(root, p).replace(/\\/g, '/'));
        h.update('\0');
        h.update(readFileSync(p));
        h.update('\0');
      }
    }
  };
  walk(root);
  try {
    h.update(readFileSync(join(root, '..', '..', 'pnpm-lock.yaml')));
  } catch {
    h.update('no-lockfile');
  }
  return h.digest('hex');
}

interface CacheFile {
  sourceHash: string;
  bundle: ContentBundle;
}

const cachePath = (root: string): string => join(root, 'dist', 'bundle.test-cache.json');

/** The cached bundle when its source hash matches, else null. */
export function readContentCache(root: string, sourceHash: string): ContentBundle | null {
  try {
    const c = JSON.parse(readFileSync(cachePath(root), 'utf8')) as CacheFile;
    return c.sourceHash === sourceHash ? c.bundle : null;
  } catch {
    return null;
  }
}

/** Write the cache atomically; a failure (a race, a read-only disk) only costs the next compile. */
export function writeContentCache(root: string, sourceHash: string, bundle: ContentBundle): void {
  try {
    mkdirSync(join(root, 'dist'), { recursive: true });
    const tmp = `${cachePath(root)}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ sourceHash, bundle } satisfies CacheFile));
    renameSync(tmp, cachePath(root));
  } catch {
    /* another process won the race, or the folder is not writable: compile next time */
  }
}
