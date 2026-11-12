/**
 * Section 15 systemic event generator (M6 slice 3): count by volatility, requires and
 * multipliers, no repeats, the pileup limit, interrupt decisions (answered and defaulted),
 * determinism.
 */
import { describe, expect, it } from 'vitest';
import {
  brand,
  eventCandidates,
  eventCount,
  generatorUpkeep,
  stateHash,
  validateState,
  type DecisionId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, defaultSetup, loadContent, testEngine } from '../src';

const content = loadContent();
const G = content.butterfly.generator;

describe('drawing events', () => {
  it('draws 1 to 4 events, more in volatile times', () => {
    const { state: s } = buildWorld({ seed: 2 });
    s.world.volatility = 0;
    expect(eventCount(s, content)).toBe(G.minEvents);
    s.world.volatility = 99;
    expect(eventCount(s, content)).toBe(G.maxEvents);
  });

  it('respects requires and multipliers', () => {
    const { state: s } = buildWorld({ seed: 2 });
    s.nation.econ.bondYield = 3;
    expect(eventCandidates(s, content).some((c) => c.template.id === 'currency_attack')).toBe(
      false,
    );
    s.nation.econ.bondYield = 9;
    s.nation.econ.debtToGdp = 50;
    const w1 = eventCandidates(s, content).find((c) => c.template.id === 'currency_attack')!.weight;
    s.nation.econ.debtToGdp = 95;
    const w2 = eventCandidates(s, content).find((c) => c.template.id === 'currency_attack')!.weight;
    expect(w2).toBeCloseTo(w1 * 2, 9);
  });

  it('never repeats an event in one draw and never has more than two big events open', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { state: s } = buildWorld({ seed });
      s.world.volatility = 99;
      s.nation.society.unrest = 70; // opens the strike and protest events
      for (let t = 0; t < 6; t++) {
        const drawn = generatorUpkeep(s, content, null, null);
        expect(new Set(drawn).size).toBe(drawn.length);
        expect(
          s.butterfly.events.open.filter((o) => o.severity === 'high').length,
        ).toBeLessThanOrEqual(G.maxOpenHigh);
        s.tick += 1;
      }
    }
  });

  it('is deterministic for the same state', () => {
    const run = (): string => {
      const { state: s } = buildWorld({ seed: 5 });
      s.world.volatility = 80;
      for (let t = 0; t < 5; t++) {
        generatorUpkeep(s, content, null, null);
        s.tick += 1;
      }
      return stateHash(s);
    };
    expect(run()).toBe(run());
  });
});

describe('interrupt decisions', () => {
  function withInterrupt(seed: number): WorldState | null {
    const { state: s } = buildWorld({ seed });
    s.world.volatility = 99;
    for (let t = 0; t < 30; t++) {
      generatorUpkeep(s, content, null, null);
      if (s.pendingDecisions.some((d) => d.kind.startsWith('event:'))) return s;
      s.tick += 1;
    }
    return null;
  }

  it('an interrupt opens a decision; answering it applies the chosen option', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = withInterrupt(seed);
      if (!s) continue;
      const d = s.pendingDecisions.find((x) => x.kind.startsWith('event:'))!;
      const engine = testEngine({ shocks: false });
      const option = d.options[1]!;
      const r = engine.dispatch(s, {
        t: 'ResolveDecision',
        decisionId: brand<DecisionId>(d.id),
        optionId: option.id,
      });
      expect(r.errors).toEqual([]);
      expect(r.state.pendingDecisions.some((x) => x.id === d.id)).toBe(false);
      return;
    }
    throw new Error('no interrupt drawn in 40 seeds');
  });

  it('an unanswered interrupt takes its first option when Resolution begins, so play never stalls', () => {
    const engine = testEngine({ shocks: false });
    let s = engine.init(defaultSetup(4));
    s.world.volatility = 99;
    let defaulted = 0;
    for (let i = 0; i < 160 && s.phase !== 'GameOver'; i++) {
      const before = s.pendingDecisions.filter((d) => d.kind.startsWith('event:')).length;
      const r = engine.dispatch(s, { t: 'AdvancePhase' });
      expect(r.errors).toEqual([]);
      if (s.phase === 'Negotiation' && before > 0) {
        expect(r.state.pendingDecisions.filter((d) => d.kind.startsWith('event:')).length).toBe(0);
        defaulted += before;
      }
      s = r.state;
    }
    expect(validateState(s)).toEqual([]);
    expect(defaulted).toBeGreaterThan(0);
  });
});
