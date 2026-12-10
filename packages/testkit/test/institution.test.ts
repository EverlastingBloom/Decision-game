/**
 * M10 slice 2: the army as an institution (section 12). Procurement with delivery and
 * kickbacks, conscription, doctrine, officers' discontent from its drivers, the CRI with
 * counterintelligence wired, the coup-proofing options and their costs, and section 12
 * acceptance test 3 (the purge).
 */
import { describe, expect, it } from 'vitest';
import {
  applyCoupProof,
  applyProcure,
  applyPurge,
  applyReform,
  brand,
  cloneJson,
  computeCri,
  computeDerived,
  counterintelReports,
  coupProofingScore,
  deserializeSave,
  falsePositiveChance,
  GUARD_BRANCH,
  institutionUpkeep,
  missionOdds,
  paranoiaOf,
  planMission,
  plantFlag,
  serializeSave,
  STATE_VERSION,
  validateState,
  type ActorId,
  type BranchId,
  type Engine,
  type RegionId,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';

const content = loadContent();
const ARMY = brand<BranchId>('branch:army');

function world(seed: number): WorldState {
  return cloneJson(buildWorld({ seed }).state);
}

function upkeep(s: WorldState, n: number): void {
  for (let i = 0; i < n; i++) {
    institutionUpkeep(s, content, null, null);
    s.tick += 1;
  }
}

function advanceTo(engine: Engine, s: WorldState, phase: WorldState['phase']): WorldState {
  let st = s;
  for (let i = 0; i < 12 && st.phase !== phase; i++)
    st = engine.dispatch(st, { t: 'AdvancePhase' }).state;
  return st;
}

const firstRegion = (s: WorldState): RegionId =>
  (Object.keys(s.nation.society.regions) as RegionId[]).sort()[0] as RegionId;

describe("officers' discontent", () => {
  it('a new world starts in equilibrium: nothing drifts until something changes', () => {
    for (const seed of [1, 2, 3]) {
      const s = world(seed);
      const d0 = s.nation.military.officerCorps.discontent;
      upkeep(s, 6);
      expect(Math.abs(s.nation.military.officerCorps.discontent - d0)).toBeLessThan(0.5);
      expect(validateState(s)).toEqual([]);
    }
  });

  it('a humiliation builds discontent slowly and it fades slowly once the flag is gone', () => {
    const s = world(4);
    const d0 = s.nation.military.officerCorps.discontent;
    plantFlag(
      s.flags,
      {
        key: 'military_humiliation',
        subjects: [s.nation.id],
        strength: 0.8,
        visible: true,
        ttl: null,
        halfLife: null,
        source: null,
      },
      s.tick,
      0.5,
    );
    upkeep(s, 1);
    const one = s.nation.military.officerCorps.discontent;
    expect(one).toBeGreaterThan(d0);
    expect(s.nation.military.institution.drivers.humiliation).toBe(80);
    // Slow: one cycle covers only part of the way.
    expect(one - d0).toBeLessThan(0.3 * 80 * 0.5);
    upkeep(s, 8);
    const peak = s.nation.military.officerCorps.discontent;
    expect(peak).toBeGreaterThan(one);
    // Lift the flag: it comes back down, not at once.
    s.flags = cloneJson(world(4).flags);
    upkeep(s, 1);
    const after = s.nation.military.officerCorps.discontent;
    expect(after).toBeLessThan(peak);
    expect(after).toBeGreaterThan(d0 + 1);
  });

  it('a budget cut is a grievance; their expectation comes down only slowly', () => {
    const s = world(5);
    const d0 = s.nation.military.officerCorps.discontent;
    applyReform(s, content, { budget: 'down' }, 'critical_success', 1);
    applyReform(s, content, { budget: 'down' }, 'critical_success', 1);
    upkeep(s, 1);
    expect(s.nation.military.institution.drivers.budgetCuts).toBeGreaterThan(0);
    upkeep(s, 6);
    expect(s.nation.military.officerCorps.discontent).toBeGreaterThan(d0);
    // A raise above what they expect resets the grievance.
    const up = world(5);
    applyReform(up, content, {}, 'success', 1);
    upkeep(up, 2);
    expect(up.nation.military.institution.drivers.budgetCuts).toBe(0);
    expect(up.nation.military.budgetShare).toBeGreaterThan(world(5).nation.military.budgetShare);
  });
});

describe('procurement', () => {
  it('an order costs now, arrives later, and raises the branch', () => {
    const s = world(6);
    s.nation.society.corruption = 0;
    const debt0 = s.nation.econ.debt;
    const b0 = cloneJson(s.nation.military.branches[ARMY]!);
    const r = applyProcure(s, content, { item: 'armor' }, 'success', 1);
    expect(r.item).toBe('armor');
    expect(s.nation.econ.debt).toBeGreaterThan(debt0);
    expect(s.nation.military.branches[ARMY]?.procurementQueue).toHaveLength(1);
    // Nothing before the delivery tick.
    s.tick += 1;
    institutionUpkeep(s, content, null, null);
    expect(s.nation.military.branches[ARMY]?.equipment).toBe(b0.equipment);
    s.tick = r.deliveryTick as number;
    institutionUpkeep(s, content, null, null);
    expect(s.nation.military.branches[ARMY]?.procurementQueue).toHaveLength(0);
    expect(s.nation.military.branches[ARMY]?.equipment).toBeGreaterThan(b0.equipment);
    expect(validateState(s)).toEqual([]);
  });

  it('with no item named, it buys for the branch with the worst equipment', () => {
    const s = world(7);
    for (const b of Object.values(s.nation.military.branches)) b.equipment = 80;
    s.nation.military.branches[brand<BranchId>('branch:navy')]!.equipment = 10;
    expect(applyProcure(s, content, {}, 'success', 1).item).toBe('warships');
  });

  it('kickbacks follow corruption: they skim value, make a secret, and raise corruption', () => {
    const clean = world(8);
    clean.nation.society.corruption = 0;
    const dirty = world(8);
    dirty.nation.society.corruption = 100;
    let cleanCuts = 0;
    let dirtyCuts = 0;
    for (let i = 0; i < 40; i++) {
      if (applyProcure(clean, content, { item: 'small_arms' }, 'success', i).kickback) cleanCuts++;
      if (applyProcure(dirty, content, { item: 'small_arms' }, 'failure', i).kickback) dirtyCuts++;
    }
    expect(dirtyCuts).toBeGreaterThan(cleanCuts + 10);
    const secrets = dirty.info.secrets.filter((x) => x.fact.topic === 'kickback');
    expect(secrets.length).toBe(dirtyCuts);
    for (const x of secrets) expect(dirty.nation.military.commanders).toContain(x.holders[0]);
    const cut = dirty.nation.military.branches[
      brand<BranchId>('branch:gendarmerie')
    ]!.procurementQueue.find((q) => q.kickback !== null);
    expect(cut?.value).toBeLessThan(content.military.institution.procurement.tiers.failure.value);
    expect(validateState(dirty)).toEqual([]);
  });
});

describe('conscription and doctrine', () => {
  it('conscription trades quality and approval for size', () => {
    const s = world(9);
    const army0 = cloneJson(s.nation.military.branches[ARMY]!);
    const approval0 = s.nation.society.approval;
    applyReform(s, content, { conscription: 'universal' }, 'success', 1);
    const army = s.nation.military.branches[ARMY]!;
    expect(s.nation.military.conscription).toBe('universal');
    expect(army.size).toBeGreaterThan(army0.size);
    expect(army.quality).toBeLessThan(army0.quality);
    expect(s.nation.society.approval).toBeLessThan(approval0);
    // And it costs every cycle.
    const debt0 = s.nation.econ.debt;
    upkeep(s, 1);
    expect(s.nation.econ.debt).toBeGreaterThan(debt0);
  });

  it('internal-security doctrine favours repression missions and pulls officers into politics', () => {
    const s = world(10);
    const t = { kind: 'region' as const, id: firstRegion(s) };
    const p = planMission(s, content, t, { mission: 'internal_security' });
    if (typeof p === 'string') throw new Error(p);
    const before = missionOdds(s, content, p).R;
    const cri0 = s.derived.cri;
    applyReform(s, content, { doctrine: 'internalSecurity' }, 'success', 1);
    expect(s.nation.military.doctrine).toBe('internalSecurity');
    // Readiness dips at the change, but the doctrine bonus outweighs it.
    expect(missionOdds(s, content, p).R).toBeGreaterThan(before);
    upkeep(s, 12);
    expect(s.nation.military.officerCorps.politicization).toBeGreaterThan(35);
    computeDerived(s, content, false);
    expect(s.derived.cri).toBeGreaterThan(cri0);
  });
});

describe('coup-proofing (section 12: each has a cost)', () => {
  it('counterbalance, commissars, rotation, and counterintel lower the CRI', () => {
    const s = world(11);
    s.nation.military.officerCorps.discontent = 70;
    computeDerived(s, content, false);
    const cri0 = s.derived.cri;
    for (const m of ['counterbalance', 'politicalCommissars', 'rotation', 'counterintel'])
      for (let i = 0; i < 4; i++) applyCoupProof(s, content, { measure: m }, 'success', 1);
    expect(coupProofingScore(s, content)).toBeGreaterThan(40);
    computeDerived(s, content, false);
    expect(s.derived.cri).toBeLessThan(cri0 - 10);
  });

  it('every measure pays: rivalry, slower command, readiness, corruption, press, money', () => {
    const base = world(12);
    const debt = (s: WorldState): number => {
      const c = cloneJson(s);
      upkeep(c, 1);
      return c.nation.econ.debt;
    };
    const step = (m: string, n = 3): WorldState => {
      const s = cloneJson(base);
      for (let i = 0; i < n; i++) applyCoupProof(s, content, { measure: m }, 'success', 1);
      return s;
    };
    const cb = step('counterbalance');
    expect(cb.nation.military.officerCorps.cohesion).toBeLessThan(
      base.nation.military.officerCorps.cohesion,
    );
    expect(cb.nation.military.branches[GUARD_BRANCH]?.size).toBeGreaterThan(0);
    const rot = step('rotation');
    expect(rot.nation.military.branches[ARMY]!.readiness).toBeLessThan(
      base.nation.military.branches[ARMY]!.readiness,
    );
    const pat = step('patronage');
    expect(pat.nation.society.corruption).toBeGreaterThan(base.nation.society.corruption);
    const ci = step('counterintel');
    expect(ci.nation.society.mediaFreedom).toBeLessThan(base.nation.society.mediaFreedom);
    // Commissars slow the command: a mission's odds fall.
    const com = step('politicalCommissars', 5);
    const t = { kind: 'region' as const, id: firstRegion(base) };
    const p = planMission(base, content, t, { mission: 'counter_insurgency' });
    if (typeof p === 'string') throw new Error(p);
    expect(missionOdds(com, content, p).R).toBeLessThan(missionOdds(base, content, p).R);
    // And all of them cost money every cycle.
    const d0 = debt(base);
    for (const s of [cb, rot, pat, ci, com]) expect(debt(s)).toBeGreaterThan(d0);
  });

  it('patronage buys calm, and cutting it back leaves a grievance (dependency)', () => {
    const s = world(13);
    const d0 = s.nation.military.officerCorps.discontent;
    for (let i = 0; i < 5; i++) applyCoupProof(s, content, { measure: 'patronage' }, 'success', 1);
    upkeep(s, 8);
    const bought = s.nation.military.officerCorps.discontent;
    expect(bought).toBeLessThan(d0);
    for (let i = 0; i < 5; i++)
      applyCoupProof(s, content, { measure: 'patronage', lower: true }, 'success', 1);
    upkeep(s, 1);
    expect(s.nation.military.institution.drivers.withdrawal).toBeGreaterThan(30);
    upkeep(s, 6);
    expect(s.nation.military.officerCorps.discontent).toBeGreaterThan(d0);
  });
});

describe('section 12 acceptance test 3: the purge', () => {
  it('removes the commander from the CRI, raises purgeScars, and a second purge raises false positives', () => {
    for (const seed of [14, 15, 16]) {
      const s = world(seed);
      const cmds = [...s.nation.military.commanders].sort() as ActorId[];
      expect(cmds.length).toBeGreaterThanOrEqual(2);
      // The most ambitious officer, clearly so.
      const [hawk, other] = cmds as [ActorId, ActorId];
      for (const id of cmds) s.actors[id]!.traits.ambition = 20;
      s.actors[hawk]!.traits.ambition = 95;
      s.nation.military.officerCorps.discontent = 60;
      computeDerived(s, content, false);
      const cri0 = computeCri(s, content, s.derived.up, s.derived.legitimacy).cri;

      const first = applyPurge(s, content, hawk, 1);
      expect(first.officer).toBe(true);
      expect(s.nation.military.commanders).not.toContain(hawk);
      expect(s.nation.military.coupProofing.purgeScars).toBe(1);
      const cri1 = computeCri(s, content, s.derived.up, s.derived.legitimacy).cri;
      const w = content.telemetry.indices.cri.ambition;
      expect(cri1).toBeCloseTo(cri0 - w * (95 - 20), 6);
      const fp1 = falsePositiveChance(s, content);

      applyPurge(s, content, other, 1);
      expect(s.nation.military.coupProofing.purgeScars).toBe(2);
      expect(paranoiaOf(s, content)).toBeGreaterThan(0);
      expect(falsePositiveChance(s, content)).toBeGreaterThan(fp1);
      expect(validateState(s)).toEqual([]);
    }
  });

  it('paranoia names innocent officers more often after the second purge', () => {
    const count = (purges: number): number => {
      const s = world(17);
      s.actorSys.plots = [];
      const cmds = [...s.nation.military.commanders].sort() as ActorId[];
      // Keep at least one officer to accuse.
      for (const id of cmds.slice(0, Math.min(purges, cmds.length - 1)))
        applyPurge(s, content, id, 1);
      s.nation.military.coupProofing.purgeScars = purges;
      let filed = 0;
      for (let t = 0; t < 200; t++) {
        s.tick += 1;
        filed += counterintelReports(s, content, null, null);
      }
      // Every one of them is a false claim.
      expect(s.info.reports.filter((r) => r.claim.topic === 'plot').every((r) => !r.isTrue)).toBe(
        true,
      );
      return filed;
    };
    expect(count(1)).toBe(0);
    expect(count(2)).toBeGreaterThan(5);
    expect(count(3)).toBeGreaterThan(count(2));
  });

  it('a respected officer becomes a martyr; a civilian is purged from office instead', () => {
    const engine = testEngine({ shocks: false, sandbox: true });
    let s = advanceTo(engine, buildWorld({ seed: 18 }).state, 'Agenda');
    s = cloneJson(s);
    s.player.capitals.military = 40;
    s.player.capital = s.player.capitalCap;
    const officer = [...s.nation.military.commanders].sort()[0] as ActorId;
    s.actors[officer]!.skills.military = 90;
    const r = engine.dispatch(s, {
      t: 'ApplyVerb',
      verb: brand<VerbId>('purge'),
      actor: { kind: 'player' },
      target: { kind: 'actor', id: officer },
      params: {},
    });
    expect(r.errors).toEqual([]);
    let st = advanceTo(engine, r.state, 'Aftermath');
    expect(st.nation.military.commanders).not.toContain(officer);
    expect(st.nation.military.coupProofing.purgeScars).toBeGreaterThan(0);
    expect(Object.values(st.flags.byId).some((f) => f.key === `martyr:${officer}`)).toBe(true);
    expect(validateState(st)).toEqual([]);
    st = advanceTo(engine, st, 'Briefing');
    expect(validateState(st)).toEqual([]);
  });
});

describe('the new verbs through the engine', () => {
  it('procure, military_reform, and coup_proof resolve for the player and leave a valid world', () => {
    const engine = testEngine({ shocks: false, sandbox: true });
    let s = advanceTo(engine, buildWorld({ seed: 19 }).state, 'Agenda');
    s = cloneJson(s);
    s.player.capitals.military = 40;
    s.player.capital = s.player.capitalCap;
    s.player.attention = 3;
    const mil = { kind: 'institution' as const, id: 'military' };
    const orders: [string, Record<string, string | boolean>][] = [
      ['procure', { item: 'training' }],
      ['military_reform', { doctrine: 'deterrence' }],
      ['coup_proof', { measure: 'counterintel' }],
    ];
    for (const [verb, params] of orders) {
      const r = engine.dispatch(s, {
        t: 'ApplyVerb',
        verb: brand<VerbId>(verb),
        actor: { kind: 'player' },
        target: mil,
        params,
      });
      expect(r.errors).toEqual([]);
      s = r.state;
    }
    const { events, st } = (() => {
      let st2 = s;
      const ev: string[] = [];
      for (let i = 0; i < 12 && st2.phase !== 'Aftermath'; i++) {
        const r = engine.dispatch(st2, { t: 'AdvancePhase' });
        ev.push(...r.events.map((e) => e.kind));
        st2 = r.state;
      }
      return { events: ev, st: st2 };
    })();
    expect(events).toContain('ProcurementOrdered');
    expect(events).toContain('MilitaryReformed');
    expect(events).toContain('CoupProofingChanged');
    expect(st.nation.military.doctrine).toBe('deterrence');
    expect(st.nation.military.coupProofing.counterintel).toBeGreaterThan(0);
    expect(validateState(st)).toEqual([]);
  });
});

describe('saves', () => {
  it('migrates a v9 save to v10 and keeps it valid', () => {
    const s = world(20);
    const mil = s.nation.military as unknown as Record<string, unknown>;
    delete mil['institution'];
    const cp = s.nation.military.coupProofing as unknown as Record<string, unknown>;
    delete cp['patronage'];
    delete cp['counterintel'];
    s.version = 9;
    const text = serializeSave(s, content.contentHash);
    const { save } = deserializeSave(text, {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    expect(save.state.nation.military.coupProofing.counterintel).toBe(0);
    expect(save.state.nation.military.institution.paranoia).toBe(0);
    expect(validateState(save.state)).toEqual([]);
    // Loaded at equilibrium: no drift.
    const d0 = save.state.nation.military.officerCorps.discontent;
    upkeep(save.state, 3);
    expect(Math.abs(save.state.nation.military.officerCorps.discontent - d0)).toBeLessThan(0.5);
  });
});
