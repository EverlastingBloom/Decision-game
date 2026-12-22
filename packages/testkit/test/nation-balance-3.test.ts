/** The nation guard, shard 3/3 (M11 slice 6e): no nation or pack is unwinnable. Gate tier only. */
import { describe, expect } from 'vitest';
import { oracleGuard } from '../src';
import { gateIt } from './tier';

describe('nation balance', () => {
  gateIt(
    'Lunmark: the Oracle wins at least 40% of 40 runs on Statesman',
    () => {
      const r = oracleGuard({ nation: 'lunmark' }, 40, 16);
      expect(r.survived, `${r.survived} of ${r.played} runs`).toBeGreaterThanOrEqual(16);
    },
    900_000,
  );
  gateIt(
    'Brinkmanship: the Oracle wins at least 40% of 40 runs on Statesman',
    () => {
      const r = oracleGuard({ pack: 'brinkmanship' }, 40, 16);
      expect(r.survived, `${r.survived} of ${r.played} runs`).toBeGreaterThanOrEqual(16);
    },
    900_000,
  );
});
