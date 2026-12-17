/**
 * M10 slice 7 (D-122): the engine side of the World room. Resign ends the run on the player's
 * terms; the military view shows your own forces and borders, deterministically, and keeps the
 * officers' mood hidden (section 12: a plot shows through warnings, not a meter).
 */
import { describe, expect, it } from 'vitest';
import { applyMetric, buildView, cloneJson, validateState, type NationId } from '@mandate/core';
import { buildWorld, loadContent } from '../src';

const content = loadContent();

describe('Resign (M10 slice 7)', () => {
  it('ends the run with cause resigned, and nothing but Debug is accepted after', () => {
    const w = buildWorld({ seed: 4 });
    const r = w.engine.dispatch(w.state, { t: 'Resign' });
    expect(r.errors).toEqual([]);
    expect(r.state.phase).toBe('GameOver');
    expect(r.state.gameOver?.cause).toBe('resigned');
    expect(validateState(r.state, content)).toEqual([]);
    expect(w.engine.dispatch(r.state, { t: 'AdvancePhase' }).errors.length).toBeGreaterThan(0);
    expect(w.engine.dispatch(r.state, { t: 'Resign' }).errors.length).toBeGreaterThan(0);
    const v = buildView(r.state, content);
    expect(v.gameOver?.cause).toBe('resigned');
  });

  it('works in any phase, and the same command gives the same game', () => {
    const w = buildWorld({ seed: 4 });
    let s = w.state;
    for (let i = 0; i < 3; i++) s = w.engine.dispatch(s, { t: 'AdvancePhase' }).state;
    const a = w.engine.dispatch(cloneJson(s), { t: 'Resign' }).state;
    const b = w.engine.dispatch(cloneJson(s), { t: 'Resign' }).state;
    expect(a.gameOver?.cause).toBe('resigned');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('the military view (M10 slice 7)', () => {
  it('lists every branch and every neighbour, sorted, with the ladder rung', () => {
    const w = buildWorld({ seed: 4 });
    const m = buildView(w.state, content).military;
    const branches = Object.keys(w.state.nation.military.branches).sort();
    expect(m.branches.map((b) => b.id)).toEqual(branches);
    const nations = Object.keys(w.state.world.nations).sort();
    expect(m.borders.map((b) => b.nation)).toEqual(nations);
    for (const b of m.borders) {
      expect(['none', 'showOfForce', 'skirmish', 'limitedWar', 'fullWar']).toContain(b.escalation);
      expect(b.tension).toBe(
        Math.round(w.state.nation.security.borderTension[b.nation as NationId] ?? 0),
      );
    }
    expect(m.recentCasualties).toBe(0);
    expect(m.operations).toEqual([]);
  });

  it('shows the border tension as it stands, uncapped by the ladder', () => {
    const w = buildWorld({ seed: 4 });
    const s = cloneJson(w.state);
    const n = Object.keys(s.world.nations).sort()[0] as NationId;
    s.nation.security.borderTension[n] = content.military.escalation.up.fullWar + 1;
    const row = buildView(s, content).military.borders.find((b) => b.nation === n);
    expect(row?.tension).toBe(content.military.escalation.up.fullWar + 1);
  });

  it('keeps the officers hidden: no loyalty, politicization, or coup risk in the view', () => {
    const w = buildWorld({ seed: 4 });
    const json = JSON.stringify(buildView(w.state, content).military);
    for (const hidden of ['loyalty', 'politicization', 'cri', 'grievance', 'plot'])
      expect(json.toLowerCase()).not.toContain(`"${hidden}"`);
  });
});

describe('a scenario effect on debt/GDP keeps the debt identity (D-122 regression)', () => {
  it('moves the debt stock, so debt/GDP still equals debt / GDP x 100', () => {
    const w = buildWorld({ seed: 4 });
    const s = cloneJson(w.state);
    const e = s.nation.econ;
    const before = e.debtToGdp;
    const moved = applyMetric(s, content, 'econ.debtToGdp', 10);
    expect(moved).toBeCloseTo(10, 6);
    expect(e.debtToGdp).toBeCloseTo(before + 10, 6);
    expect(Math.abs(e.debtToGdp - (e.debt / e.gdp) * 100)).toBeLessThan(1e-9);
    expect(validateState(s, content)).toEqual([]);
  });
});
