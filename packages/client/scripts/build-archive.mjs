/**
 * Keep the content of a release build, so a tester's report can be played on the rules that made
 * it: archive/<build id>/bundle.json.gz (not in git). The last step of `pnpm desktop:build`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const id = readFileSync(new URL('../dist/build-id.txt', import.meta.url), 'utf8').trim();
const dir = new URL(`../../../archive/${id}/`, import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(
  new URL('bundle.json.gz', dir),
  gzipSync(readFileSync(new URL('../../content/dist/bundle.json', import.meta.url))),
);
console.log(`archived the content of build ${id}`);
