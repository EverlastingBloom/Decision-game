/** The nation guard, shard 2/3 (M11 slice 6e): no nation or pack is unwinnable. Gate tier only. */
import { describe, expect } from 'vitest';
import { oracleGuard } from '../src';
import { gateIt } from './tier';

describe('nation balance', () => {
  gateIt(
    'Sarvenia: the Oracle wins at least 40% of 40 runs on Statesman',
    () => {
      const r = oracleGuard({ nation: 'sarvenia' }, 40, 16);
      expect(r.survived, `${r.survived} of ${r.played} runs`).toBeGreaterThanOrEqual(16);
    },
    900_000,
  );
  gateIt(
    'Fragile Republic: the Oracle wins at least 40% of 40 runs on Statesman',
    () => {
      const r = oracleGuard({ pack: 'fragile_republic' }, 40, 16);
      expect(r.survived, `${r.survived} of ${r.played} runs`).toBeGreaterThanOrEqual(16);
    },
    900_000,
  );
});
