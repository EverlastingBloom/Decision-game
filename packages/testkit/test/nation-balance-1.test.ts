/** The nation guard, shard 1/3 (M11 slice 6e): no nation or pack is unwinnable. Gate tier only. */
import { describe, expect, it } from 'vitest';
import { loadContent, oracleGuard } from '../src';
import { gateIt } from './tier';

describe('nation balance', () => {
  it('guards every nation and pack', () => {
    // Shards 1 to 3 name them; a new one needs a line in one of the files.
    const c = loadContent();
    expect(c.nations.map((n) => n.id).sort()).toEqual([
      'ardesh',
      'lunmark',
      'sarvenia',
      'valdoria',
    ]);
    expect(c.packs.map((p) => p.id).sort()).toEqual(['brinkmanship', 'fragile_republic']);
  });

  gateIt(
    'Valdoria: the Oracle wins at least 40% of 40 runs on Statesman',
    () => {
      const r = oracleGuard({ nation: 'valdoria' }, 40, 16);
      expect(r.survived, `${r.survived} of ${r.played} runs`).toBeGreaterThanOrEqual(16);
    },
    900_000,
  );
  gateIt(
    'Ardesh: the Oracle wins at least 40% of 40 runs on Statesman',
    () => {
      const r = oracleGuard({ nation: 'ardesh' }, 40, 16);
      expect(r.survived, `${r.survived} of ${r.played} runs`).toBeGreaterThanOrEqual(16);
    },
    900_000,
  );
});
