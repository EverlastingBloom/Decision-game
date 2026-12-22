/**
 * M10 slice 6c: the remaining section 15 scenarios (shadow cabinet, foreign asset, oligarch media
 * capture, regional separatism, border crisis, constitutional crisis) and the framework pieces
 * they need: region, nation, and outlet roles, the matching condition paths, the entity effect,
 * and the court's `court_struck` flag. Also the telegraph rule for the four catastrophic ones.
 */
import { describe, expect, it } from 'vitest';
import { lintContent } from '@mandate/content/loader';
import type { ContentData } from '@mandate/content/schema';
import {
  applyEntity,
  castRoles,
  cloneJson,
  Emitter,
  reviewBill,
  draftBill,
  resolvePath,
  scenarioDef,
  scenarioUpkeep,
  startScenario,
  validateState,
  type ActorId,
  type GameEvent,
  type NationId,
  type OutletId,
  type RegionId,
  type ScenarioInstance,
  type WorldState,
} from '@mandate/core';
import { buildWorld, loadContent } from '../src';

const content = loadContent();

function world(seed = 2): WorldState {
  return cloneJson(buildWorld({ seed }).state);
}

function cycle(s: WorldState): { events: GameEvent[]; removed: string | null } {
  const em = new Emitter(s, content.tunables.engine.eventBusMaxDepth);
  const r = scenarioUpkeep(s, content, em, null);
  s.tick += 1;
  return { events: em.all(), removed: r.removed };
}

/** A successful player verb on a target this cycle (what player outs look for). */
function verbOn(s: WorldState, verb: string, targetKey: string): void {
  s.verbs.history.push({
    seq: 9000 + s.verbs.history.length,
    tick: s.tick,
    verb,
    actor: s.player.actorId,
    side: 'player',
    targetKey,
    tags: [verb],
    tier: 'success',
    fallback: false,
    event: 'ev:0' as never,
  });
}

const env = (s: WorldState) => ({ state: s, events: [], plan: null });

describe('framework pieces', () => {
  it('casts region, nation, and outlet roles by their numbers', () => {
    const s = world();
    const regions = Object.values(s.nation.society.regions);
    const top = [...regions].sort(
      (a, b) => b.separatism - a.separatism || (a.id < b.id ? -1 : 1),
    )[0]!;
    expect(castRoles(s, scenarioDef(content, 'regional_separatism')!)?.['region']).toBe(top.id);
    const nations = Object.keys(s.world.nations) as NationId[];
    const hot = nations[1]!;
    s.nation.security.borderTension[hot] = 99;
    expect(castRoles(s, scenarioDef(content, 'border_crisis')!)?.['rival']).toBe(hot);
    const outlets = Object.values(s.info.outlets);
    const weakest = [...outlets].sort(
      (a, b) => a.independence - b.independence || (a.id < b.id ? -1 : 1),
    )[0]!;
    expect(castRoles(s, scenarioDef(content, 'oligarch_media_capture')!)?.['outlet']).toBe(
      weakest.id,
    );
  });

  it('a foreign asset is cast from domestic figures only', () => {
    const s = world();
    const roles = castRoles(s, scenarioDef(content, 'foreign_asset')!)!;
    const asset = s.actors[roles['asset'] as ActorId]!;
    expect(asset.role).not.toBe('foreign_leader');
    expect(asset.id).not.toBe(s.player.actorId);
    expect(s.world.nations[roles['patron'] as NationId]).toBeDefined();
  });

  it('reads region, nation, outlet, and court paths', () => {
    const s = world();
    const r = Object.values(s.nation.society.regions)[0]!;
    const n = Object.keys(s.world.nations)[0] as NationId;
    const o = Object.values(s.info.outlets)[0]!;
    s.nation.security.borderTension[n] = 42;
    s.nation.security.escalation[n] = 'skirmish';
    expect(resolvePath(env(s), `region.${r.id}.separatism`)).toBe(r.separatism);
    expect(resolvePath(env(s), `nation.${n}.border`)).toBe(42);
    expect(resolvePath(env(s), `nation.${n}.escalation`)).toBe(2);
    expect(resolvePath(env(s), `nation.${n}.trust`)).toBe(
      s.world.nations[n]!.relationToPlayer.trust,
    );
    expect(resolvePath(env(s), `outlet.${o.id}.independence`)).toBe(o.independence);
    expect(resolvePath(env(s), 'courts.packed')).toBe(false);
  });

  it('the entity effect moves numbers on each kind, clamped', () => {
    const s = world();
    const r = Object.values(s.nation.society.regions)[0]!;
    const n = Object.keys(s.world.nations)[0] as NationId;
    const o = Object.values(s.info.outlets)[0]!;
    const a = s.nation.military.commanders[0] as ActorId;
    applyEntity(s, r.id, 'separatism', 500);
    expect(s.nation.society.regions[r.id as RegionId]!.separatism).toBe(100);
    applyEntity(s, n, 'border', 30);
    expect(s.nation.security.borderTension[n]).toBeGreaterThanOrEqual(30);
    applyEntity(s, o.id, 'independence', -5);
    expect(s.info.outlets[o.id as OutletId]!.independence).toBe(0);
    applyEntity(s, a, 'loyalty', -500);
    expect(s.actors[a]!.traits.loyalty).toBe(0);
    applyEntity(s, 'courts', 'packed', 1);
    expect(s.institutions.courts.packed).toBe(true);
    applyEntity(s, 'player', 'slide', 7);
    expect(s.player.slide).toBe(7);
    applyEntity(s, r.id, 'loyalty', 10); // not a region field: ignored
    expect(validateState(s)).toEqual([]);
  });

  it('a struck law plants the visible court_struck flag', () => {
    const s = world();
    s.institutions.courts.independence = 100;
    s.institutions.courts.judicialReview = 'strong';
    for (let i = 0; i < 40 && !s.flags.byKey['court_struck']; i++) {
      const b = draftBill(s, {
        title: 'Test',
        position: { economic: 0, social: 100, national: 100, authority: 100 },
        tags: ['rights', 'retroactivity', 'delegation', 'federalism'],
        publicSupport: 0,
      });
      b.constitutionalRisk = 100;
      reviewBill(s, content, b);
      s.tick += 1;
    }
    expect(s.flags.byKey['court_struck']).toBeDefined();
  });

  it('lint refuses an entity field the role kind does not have', () => {
    const { contentHash: _h, rulesHash: _r, stringsHash: _s, ...rest } = loadContent();
    const d = JSON.parse(JSON.stringify(rest)) as ContentData;
    const sc = d.scenarios.find((x) => x.id === 'border_crisis')!;
    sc.states['Brink']!.onEnter.push({ entity: { ref: '{rival}', field: 'separatism', delta: 1 } });
    expect(lintContent(d).errors.some((e) => e.message.includes('has no field'))).toBe(true);
  });
});

describe('the scenarios', () => {
  it('shadow cabinet: a deputy running a parallel government can take it, ending the run', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = world(seed);
      const sc = startScenario(s, content, null, null, 'shadow_cabinet');
      if (!sc) continue;
      s.nation.society.approval = 15;
      s.player.health = 20;
      sc.state = 'Parallel';
      sc.stateSince = s.tick - 3;
      let removed: string | null = null;
      for (let i = 0; i < 30 && sc.outcome === null; i++) removed = cycle(s).removed ?? removed;
      if (sc.outcome !== 'usurped') continue;
      expect(removed).toBe('usurped');
      return;
    }
    throw new Error('no seed was usurped');
  });

  it('shadow cabinet: delegating shares power and plants the flag the trigger reads', () => {
    const s = world();
    const sc = startScenario(s, content, null, null, 'shadow_cabinet')!;
    const deputy = sc.roles['deputy'] as ActorId;
    const ambition = s.actors[deputy]!.traits.ambition;
    verbOn(s, 'delegate', `actor:${deputy}`);
    cycle(s);
    expect(sc.outcome).toBe('power_sharing');
    expect(s.actors[deputy]!.traits.ambition).toBe(Math.max(0, ambition - 20));
    expect(s.flags.byKey[`deputy_power:${deputy}`]).toBeDefined();
  });

  it('foreign asset: an audit exposes and expels them, and their patron bristles', () => {
    const s = world();
    const sc = startScenario(s, content, null, null, 'foreign_asset')!;
    const asset = sc.roles['asset'] as ActorId;
    const patron = sc.roles['patron'] as NationId;
    const tension = s.world.nations[patron]!.relationToPlayer.tension;
    verbOn(s, 'audit', `actor:${asset}`);
    cycle(s);
    expect(sc.outcome).toBe('expelled');
    expect(s.actors[asset]!.traits.foreignInfluence).toBe(0);
    expect(s.world.nations[patron]!.relationToPlayer.tension).toBeGreaterThan(tension);
  });

  it('foreign asset: left alone it may hide, a long con that makes the next one likelier', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = world(seed);
      const sc = startScenario(s, content, null, null, 'foreign_asset');
      if (!sc) continue;
      for (let i = 0; i < 30 && sc.outcome === null; i++) cycle(s);
      if (sc.outcome !== 'hidden') continue;
      expect(s.flags.byKey[`long_con:${sc.roles['asset']}`]).toBeDefined();
      return;
    }
    throw new Error('no asset stayed hidden');
  });

  it('media capture: regulating the press reforms the outlet; left alone it is captured', () => {
    const s = world();
    const sc = startScenario(s, content, null, null, 'oligarch_media_capture')!;
    const o = sc.roles['outlet'] as OutletId;
    const before = s.info.outlets[o]!.independence;
    verbOn(s, 'audit', 'institution:press');
    cycle(s);
    expect(sc.outcome).toBe('reform');
    expect(s.info.outlets[o]!.independence).toBeGreaterThan(before);
    const t = world(3);
    const sc2 = startScenario(t, content, null, null, 'oligarch_media_capture')!;
    for (let i = 0; i < 40 && sc2.outcome === null; i++) cycle(t);
    expect(sc2.outcome).toBe('captured');
  });

  it('separatism: devolving on the region grants autonomy; repression feeds the fire', () => {
    const s = world();
    const sc = startScenario(s, content, null, null, 'regional_separatism')!;
    const r = sc.roles['region'] as RegionId;
    const sep = s.nation.society.regions[r]!.separatism;
    verbOn(s, 'negotiate', `region:${r}`);
    cycle(s);
    expect(sc.outcome).toBe('autonomy');
    expect(s.nation.society.regions[r]!.separatism).toBeCloseTo(Math.max(0, sep - 15), 5);
    const t = world();
    const sc2 = startScenario(t, content, null, null, 'regional_separatism')!;
    const r2 = sc2.roles['region'] as RegionId;
    sc2.state = 'Surge';
    const unrest = t.nation.society.regions[r2]!.unrest;
    verbOn(t, 'arrest', `region:${r2}`);
    cycle(t);
    expect(sc2.state).toBe('Repression');
    expect(t.nation.society.regions[r2]!.unrest).toBeGreaterThan(unrest);
  });

  it('separatism: a referendum on a separatist region can end in secession', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = world(seed);
      const sc = startScenario(s, content, null, null, 'regional_separatism');
      if (!sc) continue;
      const r = sc.roles['region'] as RegionId;
      s.nation.society.regions[r]!.separatism = 60;
      sc.state = 'Referendum';
      sc.stateSince = s.tick - 2;
      sc.warnings = 1;
      sc.lastWarningTick = s.tick - 1;
      for (let i = 0; i < 10 && sc.outcome === null; i++) cycle(s);
      if (sc.outcome !== 'secession') continue;
      expect(s.flags.byKey['secession']).toBeDefined();
      expect(validateState(s)).toEqual([]);
      return;
    }
    throw new Error('no secession');
  });

  it('border crisis: talks de-escalate; a war raises border tension onto the ladder', () => {
    const s = world();
    const sc = startScenario(s, content, null, null, 'border_crisis')!;
    const n = sc.roles['rival'] as NationId;
    s.nation.security.borderTension[n] = 40;
    verbOn(s, 'diplomacy', `nation:${n}`);
    cycle(s);
    expect(sc.outcome).toBe('deescalation');
    expect(s.nation.security.borderTension[n]).toBe(30);
    const t = world();
    const sc2 = startScenario(t, content, null, null, 'border_crisis')!;
    const n2 = sc2.roles['rival'] as NationId;
    t.nation.security.borderTension[n2] = 50;
    sc2.state = 'Brink';
    sc2.stateSince = t.tick - 2;
    sc2.warnings = 1;
    sc2.lastWarningTick = t.tick - 1;
    for (let i = 0; i < 30 && sc2.state !== 'LimitedWar' && sc2.outcome === null; i++) {
      t.nation.security.borderTension[n2] = 65;
      cycle(t);
    }
    expect(sc2.state).toBe('LimitedWar');
    expect(t.nation.security.borderTension[n2]).toBeGreaterThanOrEqual(85);
  });

  it('constitutional crisis: a struck law starts it; packing the court costs its independence', () => {
    const s = world();
    expect(startScenario(s, content, null, null, 'constitutional_crisis')).not.toBeNull();
    const sc = s.butterfly.scenarios.find((x) => x.def === 'constitutional_crisis')!;
    const ind = s.institutions.courts.independence;
    verbOn(s, 'appoint', 'institution:courts');
    cycle(s);
    expect(sc.state).toBe('Packing');
    expect(s.institutions.courts.packed).toBe(true);
    expect(s.institutions.courts.independence).toBeCloseTo(Math.max(0, ind - 20), 5);
    expect(s.player.slide).toBe(5);
    // Obeying the court ends it under the rule of law.
    const t = world();
    const sc2 = startScenario(t, content, null, null, 'constitutional_crisis')!;
    verbOn(t, 'concede', 'institution:courts');
    cycle(t);
    expect(sc2.outcome).toBe('rule_of_law');
  });

  it('constitutional crisis: the trigger needs a struck law', () => {
    const s = world();
    const def = scenarioDef(content, 'constitutional_crisis')!;
    expect(resolvePath(env(s), 'flag:court_struck')).toBe(0);
    expect(def.trigger?.when).toContain('flag:court_struck');
  });
});

describe('telegraph rule for the new catastrophic scenarios', () => {
  const RIG: Record<
    string,
    { state: string; to: string; rig: (s: WorldState, sc: ScenarioInstance) => void }
  > = {
    shadow_cabinet: {
      state: 'Parallel',
      to: 'Usurpation',
      rig: (s) => {
        s.nation.society.approval = 10;
        s.player.health = 20;
      },
    },
    regional_separatism: {
      state: 'Referendum',
      to: 'Secession',
      rig: (s, sc) => {
        s.nation.society.regions[sc.roles['region'] as RegionId]!.separatism = 70;
      },
    },
    border_crisis: {
      state: 'Brink',
      to: 'LimitedWar',
      rig: (s, sc) => {
        s.nation.security.borderTension[sc.roles['rival'] as NationId] = 70;
      },
    },
    constitutional_crisis: {
      state: 'Defiance',
      to: 'Autocracy',
      rig: (s) => {
        s.player.slide = 80;
      },
    },
  };

  it.each(Object.keys(RIG))('%s never turns irreversible without an earlier warning', (def) => {
    const r = RIG[def]!;
    let reached = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = world(seed);
      const sc = startScenario(s, content, null, null, def);
      if (!sc) continue;
      // Straight into the state before the irreversible one, with no warning yet.
      sc.state = r.state;
      sc.stateSince = s.tick - 5;
      sc.warnings = 0;
      sc.lastWarningTick = null;
      const warnings: number[] = [];
      let enteredAt: number | null = null;
      for (let i = 0; i < 30 && sc.outcome === null && enteredAt === null; i++) {
        r.rig(s, sc);
        for (const e of cycle(s).events) {
          if (e.kind === 'SystemicEvent' && e.data.warning) warnings.push(e.tick);
          if (e.kind === 'ScenarioAdvanced' && e.data.to === r.to) enteredAt = e.tick;
        }
      }
      if (enteredAt === null) continue;
      reached += 1;
      expect(warnings.some((t) => t < enteredAt!)).toBe(true);
    }
    expect(reached).toBeGreaterThan(5);
  });
});
