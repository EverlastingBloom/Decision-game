/** How parties look (D-146): never two alike, and a pattern whenever the colour comes again. */
import { describe, expect, it } from 'vitest';
import { partyStyles, PATTERNS, styleAt } from '../src/party';
import { content, GameSession } from '../src/session';

describe('party styles', () => {
  it('never repeat, for as many parties as a chamber can hold', () => {
    const all = Array.from({ length: 64 }, (_, i) => styleAt(i));
    expect(new Set(all.map((s) => `${s.colour}${s.pattern}`)).size).toBe(64);
    expect(new Set(all.map((s) => s.id)).size).toBe(64);
    // The first eight differ by pattern alone, for a player who sees no colour at all.
    expect(new Set(all.slice(0, 8).map((s) => s.pattern)).size).toBe(8);
    for (const s of all) expect(s.pattern).toBeLessThan(PATTERNS);
  });

  it('cover every party of every constitution, one way for a whole run', () => {
    let most = 0;
    for (const c of content.constitutions) {
      const s = new GameSession({ seed: 3, constitutionId: c.id });
      const v = s.snapshot().view;
      const looks = partyStyles(v);
      most = Math.max(most, v.parties.length);
      expect(Object.keys(looks).sort()).toEqual(v.parties.map((p) => String(p.id)).sort());
      for (let i = 0; i < 5; i++) s.send({ t: 'AdvancePhase' });
      expect(partyStyles(s.snapshot().view)).toEqual(looks);
    }
    expect(most).toBeGreaterThan(4);
  });
});
