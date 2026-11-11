import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  detExp,
  detLn,
  detPow,
  logistic,
  pow15,
  powInt,
  LOGISTIC_TABLE_MAX,
  LOGISTIC_TABLE_MIN,
} from '../src/math';

const rel = (a: number, b: number): number => Math.abs(a - b) / Math.max(1e-300, Math.abs(b));

describe('deterministic math', () => {
  it('detExp matches the platform exp to ~1e-14 relative', () => {
    for (const x of [-50, -10, -1, -0.5, 0, 1e-8, 0.3, 1, 2.5, 10, 50, 300]) {
      expect(rel(detExp(x), Math.exp(x))).toBeLessThan(1e-13);
    }
  });

  it('detLn matches the platform log to ~1e-14 relative', () => {
    for (const x of [1e-9, 0.001, 0.5, 1, 1.5, 2, Math.E, 10, 12345.678, 1e12]) {
      const expected = Math.log(x);
      if (expected === 0) expect(Math.abs(detLn(x))).toBeLessThan(1e-15);
      else expect(rel(detLn(x), expected)).toBeLessThan(1e-13);
    }
    expect(detLn(0)).toBe(Number.NEGATIVE_INFINITY);
    expect(Number.isNaN(detLn(-1))).toBe(true);
  });

  it('logistic table interpolates within 2e-5 of the true curve', () => {
    for (let x = -15; x <= 15; x += 0.173) {
      expect(Math.abs(logistic(x) - 1 / (1 + Math.exp(-x)))).toBeLessThan(2e-5);
    }
  });

  it('logistic reproduces the section 5 worked example (P = 23.8, k = 18 -> p = 0.773)', () => {
    const P = 40 + 4 - 6 + 5 + 8 * detLn(3) + 3 - 9 - 12 - 6 - 4;
    expect(P).toBeCloseTo(23.79, 1);
    const p = 0.03 + 0.94 * logistic(P / 18);
    expect(logistic(23.8 / 18)).toBeCloseTo(0.79, 3);
    expect(p).toBeCloseTo(0.773, 2);
  });

  it('logistic is monotonic and bounded in (0, 1) (property)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -40, max: 40, noNaN: true }),
        fc.double({ min: 0, max: 5, noNaN: true }),
        (x, d) => {
          const a = logistic(x);
          const b = logistic(x + d);
          return a > 0 && a < 1 && b >= a;
        },
      ),
    );
    expect(logistic(LOGISTIC_TABLE_MIN - 100)).toBe(logistic(LOGISTIC_TABLE_MIN));
    expect(logistic(LOGISTIC_TABLE_MAX + 100)).toBe(logistic(LOGISTIC_TABLE_MAX));
  });

  it('powInt, pow15, and detPow agree with expectations', () => {
    expect(powInt(2, 10)).toBe(1024);
    expect(powInt(2, -2)).toBe(0.25);
    expect(pow15(4)).toBe(8);
    expect(pow15(-1)).toBe(0);
    expect(rel(detPow(0.5, 1 / 6), Math.pow(0.5, 1 / 6))).toBeLessThan(1e-13);
    expect(detPow(3, 3)).toBe(27);
  });
});
