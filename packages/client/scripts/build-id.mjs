/** The build ID: the version, the short commit, and `-dirty` for uncommitted changes (D-142). */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...args) =>
  execFileSync('git', args, {
    cwd: new URL('..', import.meta.url),
    stdio: ['ignore', 'pipe', 'ignore'],
  })
    .toString()
    .trim();

export function buildId() {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  try {
    const dirty = git('status', '--porcelain', '--untracked-files=no') ? '-dirty' : '';
    return `${version}-${git('rev-parse', '--short=8', 'HEAD')}${dirty}`;
  } catch {
    return 'dev';
  }
}
