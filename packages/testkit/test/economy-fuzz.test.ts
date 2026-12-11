/**
 * M2 gate: economy fuzz (section 11 acceptance 4). 10,000 seeded random policy sequences over
 * 40 cycles never produce NaN, negative GDP, or negative population, and keep the debt identity.
 */
import { describe, expect, it } from 'vitest';
import {
  cloneJson,
  createRngState,
  detachedStream,
  economyCycle,
  readMetric,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent } from '../src';
import { gateSize } from './tier';

/** 10,000 sequences in the gate tier, 1,000 in the fast tier (D-108). */
const SEQUENCES = gateSize(10_000, 1_000);
const CYCLES = 40;

describe('economy fuzz (M2 gate)', () => {
  it(`${SEQUENCES} random policy sequences x ${CYCLES} cycles stay finite and valid`, () => {
    const content = loadContent();
    const R = content.economy.policyRanges;
    const bases: WorldState[] = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => buildWorld({ seed }).state);
    const failures: string[] = [];
    for (let seq = 0; seq < SEQUENCES; seq++) {
      const s = cloneJson(bases[seq % bases.length]!);
      s.rng = createRngState(seq + 1000); // fresh noise and shocks per sequence
      const pick = detachedStream(seq, 'fuzz.policy');
      const between = ([lo, hi]: [number, number]): number => lo + (hi - lo) * pick.next();
      try {
        for (let c = 0; c < CYCLES; c++) {
          const p = s.nation.econ.policy;
          if (pick.chance(0.5)) p.playerRate = between(R.playerRate);
          if (pick.chance(0.4)) p.spendingPct = between(R.spendingPct);
          if (pick.chance(0.3)) p.transfersPct = between(R.transfersPct);
          if (pick.chance(0.4)) p.taxAdjust = between(R.taxAdjust);
          if (pick.chance(0.2)) p.regulation = between(R.regulation);
          if (pick.chance(0.1)) p.devaluePending = between(R.devalue);
          if (pick.chance(0.2)) s.institutions.centralBank.independence = pick.next();
          if (pick.chance(0.1))
            s.derived.credInputs = {
              promiseKeeping: pick.next() * 100,
              statHonesty: pick.next() * 100,
            };
          s.tick += 1;
          economyCycle(s, content, { shocks: true });
          const e = s.nation.econ;
          if (!(e.gdp > 0) || !(e.realGdp > 0) || s.nation.population < 0)
            throw new Error(`gdp ${e.gdp} real ${e.realGdp}`);
          if (Math.abs(e.debtToGdp - (e.debt / e.gdp) * 100) > 1e-6)
            throw new Error('debt identity');
          for (const path of Object.keys(content.economy.ranges)) {
            if (!Number.isFinite(readMetric(s, path))) throw new Error(`non-finite ${path}`);
          }
        }
      } catch (err) {
        failures.push(`seq ${seq}: ${err instanceof Error ? err.message : String(err)}`);
        if (failures.length > 20) break;
      }
    }
    expect(failures).toEqual([]);
  }, 900_000);
});
