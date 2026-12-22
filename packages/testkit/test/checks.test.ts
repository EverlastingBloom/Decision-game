/**
 * Check resolver (section 5), fog of odds, derived indices, and FAFO consistency tests.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  brand,
  cloneJson,
  collectModifiers,
  computeCri,
  computeDerived,
  computeEhi,
  computeOdds,
  computeUp,
  createEngine,
  curveValue,
  displayModifiers,
  displayOdds,
  effectiveOddsLevel,
  plantFlag,
  resolveCheck,
  tierFor,
  TIERS,
  type ActorId,
  type CheckInputs,
  type CheckModifier,
  type CheckSpec,
  type ObservationLevel,
  type PartyId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent } from '../src';

const content = loadContent();

/** The section 5 worked example, built from a real world state. */
function workedExample(): { s: WorldState; spec: CheckSpec; inputs: CheckInputs } {
  const s = buildWorld({ seed: 42 }).state;
  const minor = (Object.keys(s.parties) as PartyId[]).find((p) => !s.parties[p]?.inGovernment)!;
  const leaderId = s.parties[minor]!.leader;
  s.actors[leaderId]!.traits.ideologyRigidity = 80; // hidden rigidity: -12
  s.actors[s.player.actorId]!.skills.negotiation = 75; // +5
  s.derived.coalitionCohesion = 70; // +4
  s.nation.society.approval = 38; // -6
  s.player.burnout = 0;
  s.player.health = 85;
  plantFlag(
    s.flags,
    {
      key: 'broke_promise:minor_party',
      subjects: [leaderId],
      strength: 0.6,
      visible: true,
      ttl: null,
      halfLife: null,
      source: null,
    },
    1,
    0.5,
  );
  const spec: CheckSpec = {
    id: 'worked-example',
    kind: 'persuade',
    actor: s.player.actorId,
    target: { kind: 'actor', id: leaderId },
    base: 40,
    difficultyClass: 'TETH',
    tags: ['persuade'],
    stakes: 1,
  };
  const inputs: CheckInputs = {
    curves: [{ curve: 'coalition_cohesion' }, { curve: 'election_fear' }],
    skill: 'negotiation',
    capitalSpent: 20,
    observation: 2,
    extraResistance: [],
    adapt: 4,
  };
  return { s, spec, inputs };
}

describe('check resolver (section 5)', () => {
  it('reproduces the worked example: nine modifiers with the right signs, P = 23.8, p = 0.773', () => {
    const { s, spec, inputs } = workedExample();
    const mods = collectModifiers(s, content, spec, inputs);
    const byTerm = (t: CheckModifier['term']) =>
      mods.filter((m) => m.term === t).map((m) => Math.round(m.value * 10) / 10);
    expect(mods).toHaveLength(9);
    expect(byTerm('T').sort((a, b) => a - b)).toEqual([-6, 4]);
    expect(byTerm('S')).toEqual([5]);
    expect(byTerm('C')).toEqual([8.8]);
    expect(byTerm('I')).toEqual([3]);
    expect(byTerm('F')).toEqual([-9]);
    expect(byTerm('R')).toEqual([-12]);
    expect(byTerm('D')).toEqual([-6]);
    expect(byTerm('A')).toEqual([-4]);
    const odds = computeOdds(spec.base, mods, content);
    expect(odds.P).toBeCloseTo(23.8, 1);
    expect(odds.p).toBeCloseTo(0.773, 2);
    // At observation level 2 the player sees a ~15-point band that contains the truth ("about 65 to 80%").
    const shown = displayOdds(odds.p, spec.id, s.tick, 2, content);
    expect(shown.kind).toBe('band');
    if (shown.kind === 'band') {
      expect(shown.hi - shown.lo).toBe(15);
      expect(shown.lo).toBeLessThanOrEqual(odds.p * 100);
      expect(shown.hi).toBeGreaterThanOrEqual(odds.p * 100);
    }
  });

  it('never yields 0% or 100% (property)', () => {
    fc.assert(
      fc.property(fc.double({ min: -1000, max: 1000, noNaN: true }), (P) => {
        const { p } = computeOdds(P, [], content);
        return p >= content.checks.pMin && p <= content.checks.pMax;
      }),
    );
  });

  it.each([
    [0.5, 0.0, 'critical_success'],
    [0.5, 0.059, 'critical_success'],
    [0.5, 0.06, 'success'],
    [0.5, 0.499, 'success'],
    [0.5, 0.5, 'partial'],
    [0.5, 0.674, 'partial'],
    [0.5, 0.675, 'failure'],
    [0.5, 0.939, 'failure'],
    [0.5, 0.94, 'critical_failure'],
    [0.5, 0.999, 'critical_failure'],
  ] as const)('maps p=%s r=%s to %s', (p, r, tier) => {
    expect(tierFor(r, p, content)).toBe(tier);
  });

  it('produces all five tiers over 1,000 seeded resolutions at mid-range P', () => {
    const { s, spec, inputs } = workedExample();
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      s.player.commandSeq = i;
      seen.add(
        resolveCheck(
          s,
          content,
          { ...spec, base: 0 },
          { ...inputs, curves: [], capitalSpent: 0, adapt: 0 },
        ).tier,
      );
    }
    expect([...seen].sort()).toEqual([...TIERS].sort());
  });

  it('anti-save-scum: the same command in the same situation re-rolls identically; a new command differs', () => {
    const { s, spec, inputs } = workedExample();
    const a = resolveCheck(cloneJson(s), content, spec, inputs);
    const b = resolveCheck(cloneJson(s), content, spec, inputs);
    expect(b.r).toBe(a.r);
    expect(b.tier).toBe(a.tier);
    const rs = new Set<number>();
    for (let seq = 0; seq < 20; seq++) {
      const t = cloneJson(s);
      t.player.commandSeq = seq;
      rs.add(resolveCheck(t, content, spec, inputs).r);
    }
    expect(rs.size).toBe(20);
  });

  it('FAFO consistency: success odds do not depend on recent failures or successes (5,000 draws)', () => {
    const { s, spec, inputs } = workedExample();
    let afterFail = 0;
    let afterFailWins = 0;
    let afterWin = 0;
    let afterWinWins = 0;
    let prevWin: boolean | null = null;
    const neutral = { ...spec, base: 0 };
    const plain = {
      ...inputs,
      curves: [],
      capitalSpent: 0,
      adapt: 0,
      observation: 0 as ObservationLevel,
    };
    for (let i = 0; i < 5000; i++) {
      s.player.commandSeq = i;
      const r = resolveCheck(s, content, neutral, plain);
      const win = r.tier === 'success' || r.tier === 'critical_success';
      if (prevWin === false) {
        afterFail++;
        if (win) afterFailWins++;
      } else if (prevWin === true) {
        afterWin++;
        if (win) afterWinWins++;
      }
      prevWin = win;
    }
    expect(Math.abs(afterFailWins / afterFail - afterWinWins / afterWin)).toBeLessThan(0.05);
  });

  it('Y7: burnout 80 costs 2 points; health below 40 costs too; only for the leader', () => {
    const { s, spec, inputs } = workedExample();
    s.player.burnout = 80;
    s.player.health = 30;
    const y7 = collectModifiers(s, content, spec, inputs).filter((m) => m.term === 'Y7');
    expect(y7.map((m) => Math.round(m.value * 10) / 10).sort((a, b) => a - b)).toEqual([-2, -1]);
    const npcSpec = {
      ...spec,
      actor: (Object.keys(s.actors) as ActorId[]).find((a) => a !== s.player.actorId)!,
    };
    expect(collectModifiers(s, content, npcSpec, inputs).some((m) => m.term === 'Y7')).toBe(false);
  });

  it('scales hidden resistance by difficulty tier', () => {
    const { s, spec, inputs } = workedExample();
    s.difficulty.tier = 'Day50';
    const r = collectModifiers(s, content, spec, inputs).find((m) => m.term === 'R');
    expect(r?.value).toBeCloseTo(-12 * 1.4, 6);
  });

  it('emits CheckResolved with the full breakdown through the debug check command', () => {
    const { s, spec, inputs } = workedExample();
    const engine = createEngine(content, { allowDebug: true });
    const res = engine.dispatch(s, { t: 'Debug', payload: { op: 'check', spec, inputs } });
    expect(res.errors).toEqual([]);
    const ev = res.events.find((e) => e.kind === 'CheckResolved');
    expect(ev?.kind).toBe('CheckResolved');
    if (ev?.kind === 'CheckResolved') {
      expect(ev.data.modifiers.length).toBeGreaterThanOrEqual(9);
      expect(ev.data.p).toBeGreaterThan(0.6);
      expect(ev.data.forkKey).toContain('kpersuade');
    }
  });
});

describe('fog of odds (section 5)', () => {
  it('shows words, bands, points, or exact odds by observation level', () => {
    expect(displayOdds(0.8, 'c', 3, 0, content)).toEqual({
      level: 0,
      kind: 'word',
      wordKey: 'odds.word.likely',
    });
    expect(displayOdds(0.1, 'c', 3, 0, content)).toEqual({
      level: 0,
      kind: 'word',
      wordKey: 'odds.word.gamble',
    });
    const b1 = displayOdds(0.5, 'c', 3, 1, content);
    expect(b1.kind === 'band' && b1.hi - b1.lo === 30).toBe(true);
    const pt = displayOdds(0.5, 'c', 3, 3, content);
    expect(pt.kind === 'point' && Math.abs(pt.value - 50) <= 5).toBe(true);
    expect(displayOdds(0.5, 'c', 3, 4, content)).toEqual({ level: 4, kind: 'exact', value: 50 });
  });

  it('is deterministic (no refresh abuse) and every band contains the truth (property)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.03, max: 0.97, noNaN: true }),
        fc.string(),
        fc.integer({ min: 1, max: 80 }),
        fc.constantFrom<ObservationLevel>(1, 2),
        (p, id, tick, lvl) => {
          const a = displayOdds(p, id, tick, lvl, content);
          const b = displayOdds(p, id, tick, lvl, content);
          return (
            JSON.stringify(a) === JSON.stringify(b) &&
            a.kind === 'band' &&
            a.lo <= Math.round(p * 100) + 0.5 &&
            a.hi >= Math.round(p * 100) - 0.5
          );
        },
      ),
    );
  });

  it('applies difficulty generosity and caps', () => {
    expect(effectiveOddsLevel(3, 'Observer', content)).toBe(4);
    expect(effectiveOddsLevel(2, 'Statesman', content)).toBe(2);
    expect(effectiveOddsLevel(4, 'Realpolitik', content)).toBe(2);
    expect(effectiveOddsLevel(4, 'Day50', content)).toBe(0);
  });

  it('shows hidden modifiers as "?" until level 4', () => {
    const mods: CheckModifier[] = [
      { term: 'R', source: 'x', label: 'Their convictions', value: -12, visibleToPlayer: false },
      { term: 'S', source: 'y', label: 'Skill', value: 5, visibleToPlayer: true },
    ];
    expect(displayModifiers(mods, 2)).toEqual([
      { label: '?', value: null },
      { label: 'Skill', value: 5 },
    ]);
    expect(displayModifiers(mods, 4)[0]).toEqual({ label: 'Their convictions', value: -12 });
  });
});

describe('derived indices (section 5)', () => {
  it('EHI follows its formula on a known state', () => {
    const s = buildWorld({ seed: 3 }).state;
    Object.assign(s.nation.econ, {
      gdpGrowth: 2,
      inflation: 2,
      unemployment: 5,
      debtToGdp: 60,
      bondYield: 4,
      currency: 100,
    });
    s.institutions.centralBank.inflationTarget = 2;
    // growth 80*0.3 + 100*0.2 + 80*0.2 + 100*0.2 + 100*0.1
    expect(computeEhi(s, content)).toBeCloseTo(24 + 20 + 16 + 20 + 10, 9);
    Object.assign(s.nation.econ, {
      gdpGrowth: -2,
      inflation: 8,
      unemployment: 15,
      debtToGdp: 120,
      bondYield: 10,
      currency: 70,
    });
    // growth 20*0.3 + (100-60)*0.2 + 40*0.2 + 0*0.2 (debt stress saturates) + 40*0.1
    expect(computeEhi(s, content)).toBeCloseTo(6 + 8 + 8 + 0 + 4, 9);
  });

  it('UP rises when the economy and approval fall', () => {
    const s = buildWorld({ seed: 3 }).state;
    const calm = computeUp(s, content, 80);
    s.nation.society.approval = 20;
    expect(computeUp(s, content, 30)).toBeGreaterThan(calm + 20);
  });

  it('idle military income does not lower the CRI, and spending the capital raises it (D-138)', () => {
    const s = buildWorld({ seed: 3 }).state;
    const criAt = (military: number): number => {
      s.player.capitals.military = military;
      return computeCri(s, content, 50, 50).cri;
    };
    const start = content.tunables.player.startingCapitals.military;
    expect(criAt(s.player.capitalCaps.military)).toBe(criAt(start));
    expect(criAt(0)).toBeGreaterThan(criAt(start));
  });

  it('CRI crosses 60 with discontent 80 and no coup-proofing on every seed, stays under 40 at baseline, and coup-proofing lowers it', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = buildWorld({ seed }).state;
      expect(s.derived.cri).toBeLessThan(40);
      s.nation.military.officerCorps.discontent = 80;
      computeDerived(s, content, false);
      expect(s.derived.cri).toBeGreaterThan(60);
      s.nation.military.coupProofing = {
        counterbalance: 90,
        purgeScars: 0,
        politicalCommissars: 90,
        rotation: 90,
        patronage: 0,
        counterintel: 0,
      };
      computeDerived(s, content, false);
      expect(s.derived.cri).toBeLessThan(60);
    }
  });

  it('CRED is a rolling average that only advances once per cycle', () => {
    const s = buildWorld({ seed: 4 }).state;
    const before = s.derived.cred;
    s.derived.credInputs = { promiseKeeping: 0, statHonesty: 0 };
    computeDerived(s, content, false);
    expect(s.derived.cred).toBe(before);
    computeDerived(s, content, true);
    expect(s.derived.cred).toBeCloseTo(before * (1 - content.telemetry.indices.cred.alpha), 9);
  });

  it('curves are piecewise linear and clamped', () => {
    const c = {
      points: [
        [0, -10],
        [50, 0],
        [100, 10],
      ] as [number, number][],
    };
    expect(curveValue(c, -5)).toBe(-10);
    expect(curveValue(c, 25)).toBe(-5);
    expect(curveValue(c, 75)).toBe(5);
    expect(curveValue(c, 500)).toBe(10);
  });

  it('every derived index stays in [0, 100] across random worlds (property)', () => {
    const engine = createEngine(content, { validate: false });
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e6 }), (seed) => {
        const s = engine.init({
          seed,
          templateId: 'valdoria',
          difficulty: {
            tier: 'Statesman',
            adaptation: 'Observant',
            chaosMode: false,
            consequenceSpeed: 1,
          },
          constitutionId: null,
        });
        const d = s.derived;
        return [d.ehi, d.up, d.cri, d.cred, d.gov, d.legitimacy].every((v) => v >= 0 && v <= 100);
      }),
      { numRuns: 60 },
    );
  });
});

void brand;
