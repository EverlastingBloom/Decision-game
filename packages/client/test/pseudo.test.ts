/** The pseudo-locale transform (M11 slice 3, D-126). */
import { describe, expect, it } from 'vitest';
import { pseudoLocalize, PSEUDO_EXPANSION } from '../src/pseudo';

describe('pseudo-locale', () => {
  it('brackets, accents and lengthens every string', () => {
    const p = pseudoLocalize('End Phase');
    expect(p.startsWith('[')).toBe(true);
    expect(p.endsWith(']')).toBe(true);
    expect(p).not.toContain('End');
    expect(p).toContain('Éñď Þĥášé');
    const letters = 'EndPhase'.length;
    expect(p.length - 2).toBeGreaterThanOrEqual('End Phase'.length + letters * PSEUDO_EXPANSION);
  });

  it('pads long strings in word-sized pieces, so paragraphs still wrap', () => {
    const p = pseudoLocalize('You lead a government you do not control. Everyone wants something.');
    const longest = Math.max(...p.split(' ').map((w) => w.length));
    expect(longest).toBeLessThanOrEqual('government'.length + 1);
  });

  it('keeps {param} placeholders, digits and punctuation', () => {
    const p = pseudoLocalize('Cycle {n} of {max}: 50%');
    expect(p).toContain('{n}');
    expect(p).toContain('{max}');
    expect(p).toContain(': 50%');
    expect(p.replace('{n}', '3')).toContain('Çýçĺé 3');
  });
});
