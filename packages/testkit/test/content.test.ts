import { describe, expect, it } from 'vitest';
import { compileContent, lintContent } from '@mandate/content/loader';
import { verbSchema, type ContentData } from '@mandate/content/schema';
import { loadContent } from '../src';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function data(): ContentData {
  const { contentHash: _h, rulesHash: _r, stringsHash: _s, ...rest } = loadContent();
  return clone(rest);
}

describe('content pipeline', () => {
  it('compiles the shipped content with no errors and a stable hash', () => {
    const r = compileContent();
    expect(r.errors).toEqual([]);
    expect(r.data).not.toBeNull();
    expect(loadContent().contentHash).toMatch(/^[0-9a-f]{16}$/);
  });

  it('fails on duplicate ids', () => {
    const d = data();
    d.archetypes.push(clone(d.archetypes[0]!));
    expect(lintContent(d).errors.map((e) => e.rule)).toContain('duplicate-id');
  });

  it('fails on a missing string key', () => {
    const d = data();
    d.archetypes[0]!.labelKey = 'archetype.does_not_exist';
    expect(lintContent(d).errors.map((e) => e.rule)).toContain('missing-string');
  });

  it('fails on a dangling archetype or constitution reference', () => {
    const d = data();
    d.nations[0]!.constitution = 'nope';
    d.nations[0]!.cast[0]!.archetypes = { ghost: 1 };
    const rules = lintContent(d).errors.map((e) => `${e.rule}:${e.path}`);
    expect(rules.some((r) => r.startsWith('dangling-ref:constitution'))).toBe(true);
    expect(rules.some((r) => r.includes('archetypes.ghost'))).toBe(true);
  });

  it('enforces the Brief Guide rules (at most 90 words, no numbers)', () => {
    const d = data();
    d.strings['en']!['guide.brief'] = 'word '.repeat(91);
    expect(lintContent(d).errors.map((e) => e.rule)).toContain('fafo-guide');
    const d2 = data();
    d2.strings['en']!['guide.brief'] = 'Spend 20 capital to win.';
    expect(lintContent(d2).errors.map((e) => e.rule)).toContain('fafo-guide');
    const shipped = loadContent().strings['en']!['guide.brief']!;
    expect(shipped.split(/\s+/).length).toBeLessThanOrEqual(90);
  });

  it('rejects effects outside the Effect union and verbs missing an outcome tier', () => {
    const verb = clone(loadContent().verbs[0]!);
    const bad = clone(verb) as unknown as { outcomes: { success: { effect: string }[] } };
    bad.outcomes.success = [{ effect: 'winTheGame' }];
    expect(verbSchema.safeParse(bad).success).toBe(false);
    const missing = clone(verb) as unknown as { outcomes: Record<string, unknown> };
    delete missing.outcomes['partial'];
    expect(verbSchema.safeParse(missing).success).toBe(false);
    expect(verbSchema.safeParse(verb).success).toBe(true);
  });

  it('has no orphan flags, and flags a planted flag nothing reads (section 15 rule 3)', () => {
    expect(compileContent().warnings.filter((w) => w.rule === 'orphan-flag')).toEqual([]);
    const d = data();
    const clause = d.clauses[0]!;
    clause.effects.push({
      at: 1,
      plantFlag: { key: 'nobody:reads_this', strength: 0.5, visible: false },
      hidden: false,
    });
    const r = lintContent(d);
    expect(
      [...r.errors, ...r.warnings].some(
        (w) => w.rule === 'orphan-flag' && w.message.includes('nobody:reads_this'),
      ),
    ).toBe(true);
  });
});
