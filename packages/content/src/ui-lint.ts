/**
 * FAFO UI lint (section 1A, placed in M7): the UI must not label any option as recommended,
 * best, or optimal, and must not colour options as good or bad.
 *
 * Two halves, both pure (no I/O; the CLI and tests pass the files in):
 * - `lintUiLabels`: label strings (UI chrome, decision options, verb and clause names) may not
 *   use value-judging words. In-world speech is exempt: advisors, rumors, the papers, and event
 *   text may say anything, because characters have opinions and may lie.
 * - `lintClientSource`: client code and styles may not use good/bad class names or put
 *   value-judging words in string literals (comments are ignored).
 */
import type { ContentData } from '../schema/index';
import type { LintIssue } from './lint';

/** Words that pass judgement on a choice. Whole words, case-insensitive. */
export const VALUE_JUDGING =
  /\b(recommended|recommend|recommendation|best|optimal|optimum|ideal|correct|incorrect|right choice|wrong choice|wise|unwise|smart|foolish|stupid|mistake|bad idea|good idea|good choice|bad choice|safe choice|safest|risky|winning move)\b/i;

/** String-key prefixes that are UI labels (not in-world speech). */
export const LABEL_PREFIXES = [
  'ui.',
  'verb.',
  'plans.',
  'law.',
  'talks.',
  'decisions.',
  'formation.',
  'coalition.',
  'category.',
  'tier.',
  'error.',
  'param.',
  'target.',
] as const;

/** Class names that would mark something as good or bad. */
export const JUDGING_CLASS =
  /^(good|bad|positive|negative|danger|dangerous|success|succeed|fail|failure|recommended|optimal|best|safe|risky|correct|wrong|wise|unwise)$/i;

export function lintUiLabels(data: ContentData): LintIssue[] {
  const out: LintIssue[] = [];
  const hit = (file: string, path: string, text: string): void => {
    const m = VALUE_JUDGING.exec(text);
    if (m)
      out.push({
        rule: 'fafo-label',
        file,
        path,
        message: `label judges the choice ("${m[0]}"): "${text}"`,
        suggestion: 'Describe what it is or does; let the player judge (section 1A).',
      });
  };
  const en = data.strings['en'] ?? {};
  const optionKeys = new Set<string>();
  for (const e of data.events)
    for (const o of e.generator?.interrupt?.options ?? []) optionKeys.add(o.labelKey);
  for (const key of Object.keys(en).sort()) {
    const text = en[key] ?? '';
    if (LABEL_PREFIXES.some((p) => key.startsWith(p)) || optionKeys.has(key))
      hit('strings/en', key, text);
  }
  for (const v of data.verbs)
    hit('strings/en', `verb.${v.id}.label`, en[`verb.${v.id}.label`] ?? '');
  for (const c of data.clauses)
    hit('strings/en', `clause.${c.id}.title`, en[`clause.${c.id}.title`] ?? '');
  return out;
}

/** Remove comments so prose about the rule itself never trips it. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');
}

function lineOf(src: string, index: number): number {
  return src.slice(0, index).split('\n').length;
}

export function lintClientSource(files: readonly { path: string; text: string }[]): LintIssue[] {
  const out: LintIssue[] = [];
  const push = (path: string, line: number, message: string): void => {
    out.push({
      rule: 'fafo-ui',
      file: path,
      path: `line ${line}`,
      message,
      suggestion: 'Options are never styled or worded as good or bad (section 1A).',
    });
  };
  for (const f of files) {
    const src = stripComments(f.text);
    if (f.path.endsWith('.css')) {
      for (const m of src.matchAll(/\.([a-zA-Z][\w-]*)/g)) {
        const name = m[1] ?? '';
        if (name.split('-').some((part) => JUDGING_CLASS.test(part)))
          push(f.path, lineOf(src, m.index ?? 0), `class ".${name}" marks good or bad`);
      }
      continue;
    }
    for (const m of src.matchAll(/\bclass(?:Name)?=\{?\s*(['"`])([^'"`]*)\1/g)) {
      for (const name of (m[2] ?? '').split(/\s+/).filter(Boolean))
        if (name.split('-').some((part) => JUDGING_CLASS.test(part)))
          push(f.path, lineOf(src, m.index ?? 0), `class "${name}" marks good or bad`);
    }
    for (const m of src.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)) {
      const text = m[2] ?? '';
      // String keys such as 'advice.recommend' name a string; the string itself is linted above.
      if (/^[a-z][\w]*(\.[\w${}]+)+$/.test(text)) continue;
      const w = VALUE_JUDGING.exec(text);
      if (w) push(f.path, lineOf(src, m.index ?? 0), `literal judges a choice ("${w[0]}")`);
    }
  }
  return out;
}
