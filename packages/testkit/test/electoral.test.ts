/**
 * Electoral systems and thresholds (section 8 acceptance tests 1 and 3).
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  allocateDHondt,
  allocateElectoralCollege,
  allocateFPTP,
  allocateIRV,
  allocateLargestRemainder,
  allocateMMP,
  allocateSainteLague,
  instantRunoffWinner,
  overrideSucceeds,
  seatTotal,
  thresholdMet,
  type ThresholdRule,
} from '@mandate/core';

const GOLDEN = { A: 100000, B: 80000, C: 30000, D: 20000 };

describe('electoral golden fixtures (section 8)', () => {
  it("D'Hondt gives A4 B3 C1 D0", () => {
    expect(allocateDHondt(GOLDEN, 8)).toEqual({ A: 4, B: 3, C: 1, D: 0 });
  });

  it('Sainte-Lague gives A3 B3 C1 D1', () => {
    expect(allocateSainteLague(GOLDEN, 8)).toEqual({ A: 3, B: 3, C: 1, D: 1 });
  });

  it('a 10% threshold removes D (8.7%) and Sainte-Lague then gives A4 B3 C1 D0', () => {
    expect(allocateSainteLague(GOLDEN, 8, 10)).toEqual({ A: 4, B: 3, C: 1, D: 0 });
  });

  it('a 5% threshold removes nobody: results are unchanged', () => {
    expect(allocateSainteLague(GOLDEN, 8, 5)).toEqual(allocateSainteLague(GOLDEN, 8));
    expect(allocateDHondt(GOLDEN, 8, 5)).toEqual(allocateDHondt(GOLDEN, 8));
  });

  it('allocations always sum to the seat total (property)', () => {
    fc.assert(
      fc.property(
        fc.dictionary(
          fc.constantFrom('A', 'B', 'C', 'D', 'E', 'F'),
          fc.integer({ min: 1, max: 1_000_000 }),
          { minKeys: 1 },
        ),
        fc.integer({ min: 1, max: 400 }),
        (votes, seats) =>
          seatTotal(allocateDHondt(votes, seats)) === seats &&
          seatTotal(allocateSainteLague(votes, seats)) === seats &&
          seatTotal(allocateLargestRemainder(votes, seats)) === seats,
      ),
      { numRuns: 300 },
    );
  });
});

describe('district and mixed systems', () => {
  it('FPTP gives each district to its plurality winner', () => {
    expect(
      allocateFPTP([
        { A: 40, B: 35, C: 25 },
        { A: 20, B: 50, C: 30 },
        { A: 34, B: 33, C: 33 },
      ]),
    ).toEqual({ A: 2, B: 1, C: 0 });
  });

  it('IRV eliminates the last candidate and transfers preferences', () => {
    const ballots = [
      { ranking: ['A', 'B', 'C'], weight: 40 },
      { ranking: ['B', 'C', 'A'], weight: 35 },
      { ranking: ['C', 'B', 'A'], weight: 25 },
    ];
    expect(instantRunoffWinner(ballots)).toBe('B'); // A would win under FPTP
    expect(allocateIRV([ballots, [{ ranking: ['A'], weight: 1 }]])).toEqual({ A: 1, B: 1, C: 0 });
  });

  it('MMP compensates overhang by growing the house, or keeps it', () => {
    const district = { A: 6, B: 2 };
    const list = { A: 41, B: 39, C: 20 };
    const comp = allocateMMP(district, list, 10, 5, 'compensate');
    expect(comp.seats).toEqual({ A: 6, B: 5, C: 3 });
    expect(comp.totalSeats).toBe(14);
    expect(comp.listSeats).toEqual({ A: 0, B: 3, C: 3 });
    const keep = allocateMMP(district, list, 10, 5, 'keep');
    expect(keep.seats).toEqual({ A: 6, B: 4, C: 2 });
    expect(keep.totalSeats).toBe(12);
  });

  it('electoral college: winner-take-all and proportional', () => {
    const res = { S1: { A: 60, B: 40 }, S2: { A: 45, B: 55 } };
    const ec = { S1: 10, S2: 5 };
    expect(allocateElectoralCollege(res, ec, 'winnerTakeAll')).toEqual({ A: 10, B: 5 });
    expect(allocateElectoralCollege(res, ec, 'proportional')).toEqual({ A: 8, B: 7 });
  });
});

describe('thresholds and veto overrides', () => {
  const twoThirds: ThresholdRule = { kind: 'fraction', fraction: 2 / 3, of: 'present' };

  // [yes1, no1, yes2, no2, expected]: chamber 1 has 100 members, chamber 2 has 50.
  const CASES: [number, number, number, number, boolean][] = [
    [67, 33, 34, 16, true],
    [66, 34, 34, 16, false],
    [67, 33, 33, 17, false],
    [100, 0, 50, 0, true],
    [0, 0, 0, 0, false],
    [60, 30, 30, 15, true],
    [60, 31, 30, 15, false],
    [60, 30, 30, 16, false],
    [2, 1, 2, 1, true],
    [1, 1, 2, 1, false],
    [50, 25, 25, 12, true],
    [50, 26, 25, 12, false],
    [70, 10, 20, 20, false],
    [34, 17, 40, 10, true],
    [33, 17, 40, 10, false],
    [90, 10, 0, 0, false],
    [90, 10, 1, 0, true],
    [45, 23, 30, 14, false],
    [46, 23, 30, 14, true],
    [80, 20, 33, 17, false],
    [80, 20, 34, 17, true],
    [10, 5, 10, 5, true],
    [10, 6, 10, 5, false],
    [99, 1, 49, 1, true],
    [1, 99, 1, 49, false],
    [64, 32, 32, 16, true],
    [64, 33, 32, 16, false],
    [64, 32, 31, 16, false],
    [20, 10, 26, 13, true],
    [20, 11, 26, 13, false],
  ];

  it.each(CASES)(
    'override 2/3 in both chambers: %i-%i and %i-%i -> %s',
    (y1, n1, y2, n2, expected) => {
      const chambers = [
        { tally: { yes: y1, no: n1, abstain: 100 - y1 - n1 }, members: 100 },
        { tally: { yes: y2, no: n2, abstain: 50 - y2 - n2 }, members: 50 },
      ];
      expect(overrideSucceeds(twoThirds, chambers)).toBe(expected);
    },
  );

  it('agrees with an independent integer oracle on every case', () => {
    for (const [y1, n1, y2, n2, expected] of CASES) {
      const oracle = (y: number, n: number): boolean => y > 0 && 3 * y >= 2 * (y + n);
      expect(oracle(y1, n1) && oracle(y2, n2)).toBe(expected);
    }
  });

  it('simple and absolute majorities', () => {
    const simple: ThresholdRule = { kind: 'simple', fraction: null, of: 'present' };
    const absolute: ThresholdRule = { kind: 'absolute', fraction: null, of: 'members' };
    expect(thresholdMet(simple, { yes: 101, no: 100, abstain: 99 }, 300)).toBe(true);
    expect(thresholdMet(simple, { yes: 100, no: 100, abstain: 100 }, 300)).toBe(false);
    expect(thresholdMet(absolute, { yes: 150, no: 10, abstain: 140 }, 300)).toBe(false);
    expect(thresholdMet(absolute, { yes: 151, no: 149, abstain: 0 }, 300)).toBe(true);
  });
});
