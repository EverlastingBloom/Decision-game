/**
 * The fictionality lint (section 23, Y12; M11 slice 5, D-132): every nation, party and person is
 * fictional, so no real country, leader or party name may appear anywhere in content. The names
 * live in `content/blocklist.txt` (one per line, `#` comments), which the build reads but never
 * ships. Matching is whole-word and case-insensitive; an underscore counts as a word break, so
 * ids are checked too.
 *
 * Style labels the spec itself uses for constitutions (Westminster-, Rhine-, Levant-style) name
 * traditions, not states, and are deliberately not on the list.
 */
import type { LintIssue } from './lint';

/** Entries from the blocklist file: trimmed, comments and blank lines dropped. */
export function parseBlocklist(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, '').trim())
    .filter((l) => l.length > 0);
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One pattern for the whole list: a name not touching another letter or digit on either side. */
function pattern(blocklist: readonly string[]): RegExp | null {
  if (blocklist.length === 0) return null;
  // Longest first, so a phrase wins over a word inside it.
  const alts = [...blocklist]
    .sort((a, b) => b.length - a.length)
    .map((e) => escape(e).replace(/\s+/g, '[\\s_]+'));
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
}

/** Every string in `data` (keys of records included), with its path. */
function* strings(node: unknown, path: string): Generator<[string, string]> {
  if (typeof node === 'string') {
    yield [path, node];
  } else if (Array.isArray(node)) {
    for (const [i, v] of node.entries()) yield* strings(v, `${path}.${i}`);
  } else if (node !== null && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      const p = path === '' ? k : `${path}.${k}`;
      yield [p, k];
      yield* strings(v, p);
    }
  }
}

export function lintFictionality(data: unknown, blocklist: readonly string[]): LintIssue[] {
  const re = pattern(blocklist);
  if (!re) return [];
  const out: LintIssue[] = [];
  const seen = new Set<string>();
  for (const [path, text] of strings(data, '')) {
    const m = re.exec(text.replace(/_/g, ' '));
    if (!m) continue;
    const key = `${path}|${m[0].toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      rule: 'fictionality',
      file: path.split('.')[0] ?? '',
      path,
      message: `"${m[0]}" is a real name (content/blocklist.txt)`,
      suggestion: 'use a fictional name; pressures are analogies, never reenactments',
    });
  }
  return out;
}
