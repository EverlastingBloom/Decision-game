/**
 * M10 slice 1: the operations layer (section 12). The Power model and R -> P as the check base
 * (section 12 acceptance test 2), mission planning and resolution through the engine, the
 * escalation ladder, war weariness, and the v8 -> v9 migration.
 */
import { describe, expect, it } from 'vitest';
import {
  brand,
  cloneJson,
  computeOdds,
  deserializeSave,
  escalationOf,
  forcePower,
  militaryUpkeep,
  missionOdds,
  operationBase,
  planMission,
  serializeSave,
  STATE_VERSION,
  stepLadder,
  validateState,
  warOdds,
  type Engine,
  type GameEvent,
  type MissionPlan,
  type NationId,
  type RegionId,
  type TargetRef,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent, testEngine } from '../src';

const content = loadContent();

function advanceTo(engine: Engine, s: WorldState, phase: WorldState['phase']): WorldState {
  let st = s;
  for (let i = 0; i < 12 && st.phase !== phase; i++)
    st = engine.dispatch(st, { t: 'AdvancePhase' }).state;
  return st;
}

/** Advance until `phase`, collecting every event on the way. */
function runTo(
  engine: Engine,
  s: WorldState,
  phase: WorldState['phase'],
): { s: WorldState; events: GameEvent[] } {
  let st = s;
  const events: GameEvent[] = [];
  for (let i = 0; i < 12 && st.phase !== phase; i++) {
    const r = engine.dispatch(st, { t: 'AdvancePhase' });
    events.push(...r.events);
    st = r.state;
  }
  return { s: st, events };
}

const nations = (s: WorldState): NationId[] => (Object.keys(s.world.nations) as NationId[]).sort();
const rival = (s: WorldState): NationId =>
  nations(s).find((n) => s.world.nations[n]?.archetype === 'rival') as NationId;
const firstRegion = (s: WorldState): RegionId =>
  (Object.keys(s.nation.society.regions) as RegionId[]).sort()[0] as RegionId;

function plan(s: WorldState, target: TargetRef, params: Record<string, string> = {}): MissionPlan {
  const p = planMission(s, content, target, params);
  if (typeof p === 'string') throw new Error(p);
  return p;
}

describe('the Power model (section 12)', () => {
  it('is the section 12 product', () => {
    const f = {
      size: 50000,
      quality: 60,
      readiness: 70,
      equipment: 80,
      morale: 50,
      logistics: 0.9,
      intelAdv: 0.16,
      terrain: 1.2,
      cmdSkill: 75,
    };
    const P = content.military.power;
    const morale = P.morale.base + 0.5 * P.morale.span;
    const cmd = P.commander.base + 0.75 * P.commander.span;
    const want = (50000 / P.sizeUnit) * 60 * 0.7 * 0.8 * 0.9 * morale * 1.16 * 1.2 * cmd;
    expect(forcePower(content, f)).toBeCloseTo(want, 6);
  });

  it('acceptance test 2: R = 2 beats R = 1, and success rises with R across a 50-point table', () => {
    const pOf = (R: number): number =>
      computeOdds(operationBase(content, warOdds(content, R)), [], content).p;
    expect(pOf(2)).toBeGreaterThan(pOf(1));
    let prev = -1;
    for (let i = 0; i < 50; i++) {
      const R = 0.2 * Math.pow(25, i / 49); // 0.2 .. 5, log-spaced
      const p = pOf(R);
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
    // The inverted base reproduces P exactly inside the band.
    expect(pOf(1)).toBeCloseTo(warOdds(content, 1), 3);
    expect(warOdds(content, 1)).toBeCloseTo(0.5, 6);
  });

  it('doubling the branch doubles R and raises the mission odds', () => {
    const { state } = buildWorld({ seed: 3 });
    const s = cloneJson(state);
    const target: TargetRef = { kind: 'nation', id: rival(s) };
    const p = plan(s, target, { mission: 'border_defense' });
    const a = missionOdds(s, content, p);
    const b0 = s.nation.military.branches[p.branch];
    if (!b0) throw new Error('no branch');
    b0.size *= 2;
    const b = missionOdds(s, content, p);
    expect(b.R).toBeCloseTo(a.R * 2, 1);
    expect(b.p).toBeGreaterThan(a.p);
  });

  it('distance hurts logistics and intel helps', () => {
    const { state } = buildWorld({ seed: 4 });
    const s = cloneJson(state);
    const near = rival(s);
    const far = nations(s).find((n) => (s.world.nations[n]?.distance ?? 1) > 1) as NationId;
    expect(far).toBeDefined();
    // Same opponent strength, different distance: the far mission is weaker.
    const nf = s.world.nations[far];
    const nn = s.world.nations[near];
    if (!nf || !nn) throw new Error('nations');
    nf.military = { ...nn.military };
    const pn = missionOdds(
      s,
      content,
      plan(s, { kind: 'nation', id: near }, { mission: 'show_of_force' }),
    );
    const pf = missionOdds(
      s,
      content,
      plan(s, { kind: 'nation', id: far }, { mission: 'show_of_force' }),
    );
    expect(pf.R).toBeLessThan(pn.R);
    const key = `nation:${near}`;
    const rec = s.info.observation[key];
    if (!rec) throw new Error('no observation record');
    rec.level = 0;
    const blind = missionOdds(
      s,
      content,
      plan(s, { kind: 'nation', id: near }, { mission: 'show_of_force' }),
    );
    rec.level = 4;
    const seen = missionOdds(
      s,
      content,
      plan(s, { kind: 'nation', id: near }, { mission: 'show_of_force' }),
    );
    expect(seen.R).toBeGreaterThan(blind.R);
  });
});

describe('mission planning', () => {
  it('a generated world has foreign nations, each with border tension and an observation record', () => {
    const { state: s } = buildWorld({ seed: 1 });
    expect(nations(s).length).toBeGreaterThanOrEqual(3);
    for (const n of nations(s)) {
      expect(s.nation.security.borderTension[n]).toBeGreaterThanOrEqual(0);
      expect(s.info.observation[`nation:${n}`]).toBeDefined();
    }
    expect(validateState(s)).toEqual([]);
  });

  it('every mission plans against a target it accepts, with defaults for branch and commander', () => {
    const { state: s } = buildWorld({ seed: 2 });
    for (const m of content.military.missions) {
      const kind = m.targets[0] as 'nation' | 'region';
      const target: TargetRef =
        kind === 'nation' ? { kind, id: rival(s) } : { kind, id: firstRegion(s) };
      const p = plan(s, target, { mission: m.id });
      expect(s.nation.military.branches[p.branch]).toBeDefined();
      const o = missionOdds(s, content, p);
      expect(o.p).toBeGreaterThan(0);
      expect(o.p).toBeLessThan(1);
    }
    // No mission named: the first that fits the target.
    expect(plan(s, { kind: 'region', id: firstRegion(s) }).def.targets).toContain('region');
    expect(planMission(s, content, { kind: 'nation', id: rival(s) }, { mission: 'nope' })).toMatch(
      /unknown mission/,
    );
    expect(
      planMission(
        s,
        content,
        { kind: 'region', id: firstRegion(s) },
        { mission: 'naval_blockade' },
      ),
    ).toMatch(/cannot target/);
  });
});

describe('missions through the engine', () => {
  it('a show of force abroad resolves, records the deployment, and climbs the ladder', () => {
    const engine = testEngine({ shocks: false, sandbox: true });
    const { state } = buildWorld({ seed: 5 });
    let s = advanceTo(engine, state, 'Agenda');
    s = cloneJson(s);
    s.player.capitals.military = 40;
    const n = rival(s);
    const tension0 = s.nation.security.borderTension[n] ?? 0;
    const r = engine.dispatch(s, {
      t: 'ApplyVerb',
      verb: brand<VerbId>('mission'),
      actor: { kind: 'player' },
      target: { kind: 'nation', id: n },
      params: { mission: 'show_of_force' },
    });
    expect(r.errors).toEqual([]);
    const after = runTo(engine, r.state, 'Aftermath');
    const done = after.events.find((e) => e.kind === 'MissionResolved');
    expect(done).toBeDefined();
    const st = after.s;
    const dep = st.nation.military.deployments.find((d) => d.mission === 'show_of_force');
    expect(dep?.nation).toBe(n);
    expect(dep?.objective).not.toBeNull();
    expect(st.nation.security.borderTension[n] ?? 0).toBeGreaterThan(tension0);
    // A show of force forces at least that rung of the ladder.
    expect(['showOfForce', 'skirmish', 'limitedWar', 'fullWar']).toContain(escalationOf(st, n));
    expect(validateState(st)).toEqual([]);
  });

  it('an unknown mission is refused before anything is paid', () => {
    const engine = testEngine({ shocks: false, sandbox: true });
    const { state } = buildWorld({ seed: 6 });
    const s = advanceTo(engine, state, 'Agenda');
    const r = engine.dispatch(s, {
      t: 'ApplyVerb',
      verb: brand<VerbId>('mission'),
      actor: { kind: 'player' },
      target: { kind: 'nation', id: rival(s) },
      params: { mission: 'moon_landing' },
    });
    expect(r.errors[0]?.code).toBe('InvalidPayload');
    expect(r.state).toBe(s);
  });
});

describe('the escalation ladder', () => {
  const E = content.military.escalation;
  it('rises at once to the rung tension reaches, falls one rung below the gap, and keeps a floor', () => {
    expect(stepLadder(content, 'none', E.up.limitedWar + 1)).toBe('limitedWar');
    // Inside the gap: stays.
    expect(stepLadder(content, 'limitedWar', E.up.limitedWar - E.downGap + 1)).toBe('limitedWar');
    // Below the gap: one step down only.
    expect(stepLadder(content, 'limitedWar', 0)).toBe('skirmish');
    expect(stepLadder(content, 'skirmish', 0, 'showOfForce')).toBe('showOfForce');
  });

  it('war costs approval and raises unrest, more the longer it lasts; peace cools tension', () => {
    const { state } = buildWorld({ seed: 7 });
    const war = cloneJson(state);
    const peace = cloneJson(state);
    const n = rival(war);
    war.nation.security.escalation[n] = 'fullWar';
    war.nation.security.borderTension[n] = 95;
    for (let i = 0; i < 6; i++) {
      militaryUpkeep(war, content, null, null);
      militaryUpkeep(peace, content, null, null);
    }
    expect(war.nation.society.approval).toBeLessThan(peace.nation.society.approval);
    expect(war.nation.society.unrest).toBeGreaterThan(peace.nation.society.unrest);
    expect(war.nation.military.warCycles[n]).toBe(6);
    expect(war.nation.military.casualties.reduce((a, c) => a + c.count, 0)).toBeGreaterThan(0);
    expect(validateState(war)).toEqual([]);
    // Tension above the relation's baseline cools in peace.
    const cool = cloneJson(state);
    const base = cool.world.nations[n]?.relationToPlayer.tension ?? 0;
    cool.nation.security.borderTension[n] = base + 10;
    militaryUpkeep(cool, content, null, null);
    expect(cool.nation.security.borderTension[n]).toBeLessThan(base + 10);
  });
});

describe('saves', () => {
  it('migrates a v8 save to v9 and keeps it valid', () => {
    // A v8 world: no foreign nations, no ladder, no war bookkeeping, plain deployments.
    const { state } = buildWorld({ seed: 8 });
    const s = cloneJson(state);
    s.world.nations = {};
    // No treaties either (they arrive with v15, D-116).
    s.world.treaties = {};
    s.nation.security.borderTension = {};
    s.info.observation = Object.fromEntries(
      Object.entries(s.info.observation).filter(([k]) => !k.startsWith('nation:')),
    );
    const sec = s.nation.security as unknown as Record<string, unknown>;
    delete sec['escalation'];
    const mil = s.nation.military as unknown as Record<string, unknown>;
    delete mil['casualties'];
    delete mil['warCycles'];
    s.version = 8;
    const text = serializeSave(s, content.contentHash);
    expect(text).toContain('"version":8');
    const { save } = deserializeSave(text, {
      expectedContentHash: null,
      strictContent: false,
      content,
    });
    expect(save.version).toBe(STATE_VERSION);
    expect(save.state.nation.security.escalation).toEqual({});
    expect(save.state.nation.military.warCycles).toEqual({});
    expect(validateState(save.state)).toEqual([]);
  });
});
