/**
 * M5 gate (section 21): a scripted playthrough passes a budget, loses a partner, and rebuilds
 * a coalition, through engine commands with full state validation on every dispatch.
 */
import { describe, expect, it } from 'vitest';
import { runM5Gate } from '../src';

describe('M5 gate', () => {
  it('passes a budget, loses a partner over broken promises, and rebuilds a majority', () => {
    let eligible = 0;
    let fullStory = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const r = runM5Gate(seed);
      if (r.steps.includes('no suitable coalition')) continue;
      eligible += 1;
      expect(r.budgetEnacted, `seed ${seed}: ${r.steps.join(' | ')}`).not.toBeNull();
      expect(r.partnerLost, `seed ${seed}: ${r.steps.join(' | ')}`).not.toBeNull();
      if (r.rebuilt && !r.removed) fullStory += 1;
    }
    expect(eligible).toBeGreaterThanOrEqual(10);
    expect(fullStory).toBeGreaterThanOrEqual(8);
  }, 600_000);

  it('the playthrough is deterministic', () => {
    const a = runM5Gate(6);
    const b = runM5Gate(6);
    expect(a.finalHash).toBe(b.finalHash);
    expect(a.rebuilt).toEqual(b.rebuilt);
  }, 600_000);
});
