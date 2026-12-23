/**
 * FAFO UI lint (section 1A, M7): no option is labelled recommended, best, or optimal, and none
 * is styled as good or bad. The shipped content and client pass; planted defects fail.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { lintClientSource, lintContent } from '@mandate/content/loader';
import type { ContentData } from '@mandate/content/schema';
import { loadContent } from '../src';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function data(): ContentData {
  const { contentHash: _h, rulesHash: _r, stringsHash: _s, ...rest } = loadContent();
  return clone(rest);
}

function clientFiles(dir: string): { path: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return clientFiles(p);
    if (!/\.(tsx?|css)$/.test(e.name)) return [];
    return [{ path: relative(ROOT, p), text: readFileSync(p, 'utf8') }];
  });
}

const rules = (d: ContentData): string[] => lintContent(d).errors.map((e) => e.rule);

describe('FAFO UI lint (section 1A)', () => {
  it('passes the shipped strings, verbs, clauses, and client source', () => {
    expect(rules(data())).not.toContain('fafo-label');
    expect(lintClientSource(clientFiles(join(ROOT, 'packages', 'client', 'src')))).toEqual([]);
  });

  it('fails a UI label that recommends', () => {
    const d = data();
    d.strings['en'] = { ...d.strings['en'], 'ui.planted': 'Recommended move' };
    expect(rules(d)).toContain('fafo-label');
  });

  it('fails a decision option that calls itself the best', () => {
    const d = data();
    const ev = d.events.find((e) => e.generator?.interrupt);
    const key = ev?.generator?.interrupt?.options[0]?.labelKey;
    expect(key).toBeDefined();
    d.strings['en'] = { ...d.strings['en'], [key ?? '']: 'The best option' };
    expect(rules(d)).toContain('fafo-label');
  });

  it('fails a verb or clause named as optimal', () => {
    const d = data();
    for (const key of [`verb.${d.verbs[0]?.id}.label`, `clause.${d.clauses[0]?.id}.title`]) {
      const named = data();
      expect(named.strings['en']?.[key]).toBeDefined();
      named.strings['en'] = { ...named.strings['en'], [key]: 'Optimal persuasion' };
      expect(rules(named), key).toContain('fafo-label');
    }
  });

  it('lets in-world speech have opinions', () => {
    const d = data();
    d.strings['en'] = { ...d.strings['en'], 'advice.planted': 'The best course is to wait.' };
    expect(rules(d)).not.toContain('fafo-label');
  });

  it('fails good/bad class names and judging literals in client code', () => {
    const found = lintClientSource([
      { path: 'a.css', text: '.option.good { color: green; }\n.choice-bad { color: red; }' },
      { path: 'b.tsx', text: 'const x = <button class="choice recommended">{label}</button>;' },
      { path: 'c.tsx', text: "const hint = 'This is the best choice';" },
    ]);
    expect(found.filter((f) => f.file === 'a.css')).toHaveLength(2);
    expect(found.some((f) => f.file === 'b.tsx' && f.message.includes('class'))).toBe(true);
    expect(found.some((f) => f.file === 'c.tsx')).toBe(true);
  });

  it('ignores comments and string keys', () => {
    const found = lintClientSource([
      { path: 'd.tsx', text: "/* nothing is recommended */\nconst s = t('advice.recommend');" },
      { path: 'e.css', text: '/* .good is banned */\n.tag { color: var(--ink); }' },
    ]);
    expect(found).toEqual([]);
  });
});
