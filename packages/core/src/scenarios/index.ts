/**
 * The scenario framework (section 15): reusable state machines that run across cycles.
 *
 * Each Aftermath: requests (`scenario_request:<id>` flags from law effects and sprouts) start
 * scenarios, then each definition's own trigger may start it, then every running scenario
 * (sorted by id) answers the player's outs, rolls its tripwires, and tries its transitions in
 * order. Telegraph rule (MUST): a scenario cannot enter an irreversible state unless a warning
 * went out at least one cycle earlier; if none has, the engine emits one now and holds the
 * transition. Outcomes may make a partner leave or end the run. Scenarios overlap: conditions
 * can read other scenarios (`scenario.<id>.state`). Every transition stores its probability
 * breakdown. Deterministic: forks of the 'scenarios' stream keyed by tick, instance, and step.
 */
import type { ContentBundle, ScenarioDef } from '@mandate/content/schema';
import { exitPartner } from '../coalition/compliance';
import type { Emitter } from '../engine/bus';
import type { EventDataMap, GameEvent } from '../engine/events';
import { flagsSorted, removeFlag } from '../flags';
import { coupExecutionHook, coupPlotHook, type HookCtx, type HookStep } from '../military/coup';
import { spillHook } from '../politics/spill';
import { uprisingHook } from '../politics/uprising';
import { applyEffects, emitTemplate, fill } from '../flags/templates';
import { clamp } from '../math';
import { evaluate, parseConditionCached } from '../plans/condition';
import { rngStream } from '../rng';
import { FOREIGN_LEADER_ROLE } from '../foreign/setup';
import type { ActorId, NationId, OfficeId, PartyId, RegionId } from '../state/ids';
import type { GameOverRecord, ProbabilityTerm, ScenarioInstance, WorldState } from '../state/types';

type Roles = Record<string, string>;

/** The code hooks a scenario state can hand over to (content names them with `engine`). */
const SCENARIO_HOOKS: Record<
  'coupPlot' | 'coupExecution' | 'uprising' | 'spill',
  (x: HookCtx) => HookStep | null
> = {
  coupPlot: coupPlotHook,
  coupExecution: coupExecutionHook,
  uprising: uprisingHook,
  spill: spillHook,
};

export interface ScenarioResult {
  removed: GameOverRecord['cause'] | null;
  event: GameEvent | null;
}

function out<K extends keyof EventDataMap>(
  emitter: Emitter | null,
  cause: GameEvent | null,
  kind: K,
  data: EventDataMap[K],
  actors: string[],
): GameEvent | null {
  if (!emitter) return null;
  const ev = cause
    ? emitter.emitFollowUp(cause, kind, data, { actors: actors as ActorId[] })
    : emitter.emit(kind, data, { actors: actors as ActorId[] });
  return ev as GameEvent;
}

export function scenarioDef(content: ContentBundle, id: string): ScenarioDef | undefined {
  return content.scenarios.find((d) => d.id === id);
}

function holds(s: WorldState, text: string, roles: Roles): boolean {
  return evaluate(parseConditionCached(fill(text, roles)), { state: s, events: [], plan: null });
}

// ---------------------------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------------------------

function actorPool(s: WorldState, from: string): ActorId[] {
  const alive = (id: ActorId): boolean => s.actors[id]?.alive === true;
  switch (from) {
    case 'commanders':
      return [...s.nation.military.commanders].filter(alive).sort();
    case 'cabinet':
      return (Object.keys(s.institutions.offices) as OfficeId[])
        .sort()
        .map((o) => s.institutions.offices[o])
        .filter((o) => o?.institution === 'executive' && o.holder)
        .map((o) => o?.holder as ActorId)
        .filter((a) => alive(a) && a !== s.player.actorId);
    case 'partyLeaders':
      return Object.values(s.parties)
        .map((p) => p.leader)
        .filter((a) => alive(a) && a !== s.player.actorId)
        .sort();
    case 'opposition':
      return Object.values(s.parties)
        .filter((p) => !p.inGovernment)
        .map((p) => p.leader)
        .filter(alive)
        .sort();
    case 'ownParty': {
      // M10 slice 3b: members of the player's party who could challenge for its leadership.
      const own = s.actors[s.player.actorId]?.partyId ?? null;
      return (Object.keys(s.actors) as ActorId[])
        .filter(
          (a) =>
            own !== null &&
            alive(a) &&
            a !== s.player.actorId &&
            s.actors[a]?.status === 'active' &&
            s.actors[a]?.partyId === own,
        )
        .sort();
    }
    case 'domestic':
      // M10 slice 6c: domestic figures only (foreign leaders are inert actors abroad).
      return (Object.keys(s.actors) as ActorId[])
        .filter(
          (a) =>
            alive(a) &&
            a !== s.player.actorId &&
            s.actors[a]?.status === 'active' &&
            s.actors[a]?.role !== FOREIGN_LEADER_ROLE,
        )
        .sort();
    default:
      return (Object.keys(s.actors) as ActorId[])
        .filter((a) => alive(a) && a !== s.player.actorId)
        .sort();
  }
}

/**
 * M10 slice 6c: a region, a foreign nation, or a press outlet, scored by `by`. Regions read their
 * own fields; nations read `border` (border tension), `tension` and `trust` (toward you),
 * `hostility` (what they believe of you), or their own numeric fields; outlets their fields.
 */
function placeScores(s: WorldState, kind: string, by: string): [string, number][] {
  const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
  if (kind === 'region')
    return Object.values(s.nation.society.regions).map((r) => [
      r.id,
      num((r as unknown as Record<string, unknown>)[by]),
    ]);
  if (kind === 'nation')
    return Object.values(s.world.nations).map((n) => [
      n.id,
      by === 'border'
        ? (s.nation.security.borderTension[n.id] ?? 0)
        : by === 'tension' || by === 'trust'
          ? n.relationToPlayer[by]
          : by === 'hostility'
            ? n.beliefs.hostility
            : num((n as unknown as Record<string, unknown>)[by]),
    ]);
  return Object.values(s.info.outlets).map((o) => [
    o.id,
    num((o as unknown as Record<string, unknown>)[by]),
  ]);
}

function partyPool(s: WorldState, from: string): PartyId[] {
  const all = (Object.keys(s.parties) as PartyId[]).sort();
  const c = s.coalition;
  if (from === 'partners') return c ? c.members.filter((m) => m !== c.formateur).sort() : [];
  if (from === 'opposition') return all.filter((p) => !s.parties[p]?.inGovernment);
  if (from === 'ownParty') {
    const own = s.actors[s.player.actorId]?.partyId ?? null;
    return own !== null && s.parties[own] ? [own] : [];
  }
  return all;
}

function partyScore(s: WorldState, p: PartyId, by: string): number {
  if (by === 'trust') return s.coalition?.trust[p] ?? 50;
  const v = (s.parties[p] as unknown as Record<string, unknown> | undefined)?.[by];
  return typeof v === 'number' ? v : 0;
}

/** Cast every role not already given. Null when a role cannot be filled. */
export function castRoles(s: WorldState, def: ScenarioDef, given: Roles = {}): Roles | null {
  const roles: Roles = { ...given };
  for (const name of Object.keys(def.roles).sort((a, b) => {
    const da = def.roles[a]?.notRoles.length ?? 0;
    const db = def.roles[b]?.notRoles.length ?? 0;
    return da - db || (a < b ? -1 : 1);
  })) {
    if (roles[name]) continue;
    const sel = def.roles[name];
    if (!sel) return null;
    const taken = new Set(sel.notRoles.map((r) => roles[r]).filter(Boolean));
    const sign = sel.lowest ? 1 : -1;
    if (sel.kind === 'region' || sel.kind === 'nation' || sel.kind === 'outlet') {
      const pick = placeScores(s, sel.kind, sel.by)
        .filter(([id]) => !taken.has(id))
        .sort((a, b) => sign * (a[1] - b[1]) || (a[0] < b[0] ? -1 : 1))[0];
      if (!pick) return null;
      roles[name] = pick[0];
    } else if (sel.kind === 'actor') {
      const pick = actorPool(s, sel.from)
        .filter((a) => !taken.has(a))
        .sort((a, b) => {
          const ta =
            (s.actors[a]?.traits as unknown as Record<string, number> | undefined)?.[sel.by] ?? 0;
          const tb =
            (s.actors[b]?.traits as unknown as Record<string, number> | undefined)?.[sel.by] ?? 0;
          return sign * (ta - tb) || (a < b ? -1 : 1);
        })[0];
      if (!pick) return null;
      roles[name] = pick;
    } else {
      const pick = partyPool(s, sel.from)
        .filter((p) => !taken.has(p))
        .sort(
          (a, b) =>
            sign * (partyScore(s, a, sel.by) - partyScore(s, b, sel.by)) || (a < b ? -1 : 1),
        )[0];
      if (!pick) return null;
      roles[name] = pick;
    }
  }
  return roles;
}

// ---------------------------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------------------------

function active(s: WorldState): ScenarioInstance[] {
  return s.butterfly.scenarios.filter((x) => x.outcome === null);
}

interface Ctx {
  s: WorldState;
  content: ContentBundle;
  emitter: Emitter | null;
  cause: GameEvent | null;
  removed: GameOverRecord['cause'] | null;
  terminal: GameEvent | null;
}

/** Start a scenario (one instance per definition at a time). Returns the instance or null. */
export function startScenario(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
  defId: string,
  given: Roles = {},
): ScenarioInstance | null {
  const x: Ctx = { s, content, emitter, cause, removed: null, terminal: null };
  return start(x, defId, given);
}

function start(x: Ctx, defId: string, given: Roles): ScenarioInstance | null {
  const { s, content } = x;
  const def = scenarioDef(content, defId);
  if (!def) return null;
  if (active(s).some((i) => i.def === defId)) return null;
  if (active(s).length >= content.butterfly.scenarios.maxActive) return null;
  const roles = castRoles(s, def, given);
  if (!roles) return null;
  const inst: ScenarioInstance = {
    id: `sc:${s.butterfly.nextSeq++}`,
    def: def.id,
    state: def.start,
    roles,
    startedTick: s.tick,
    stateSince: s.tick,
    history: [{ state: def.start, tick: s.tick, p: 1, breakdown: [{ source: 'start', value: 1 }] }],
    warnings: 0,
    lastWarningTick: null,
    outcome: null,
  };
  s.butterfly.scenarios.push(inst);
  out(
    x.emitter,
    x.cause,
    'ScenarioStarted',
    { scenario: inst.id, def: def.id, roles: { ...roles } },
    [s.player.actorId],
  );
  enterState(x, inst, def, def.start, 1, [{ source: 'start', value: 1 }], false);
  return inst;
}

function enterState(
  x: Ctx,
  inst: ScenarioInstance,
  def: ScenarioDef,
  to: string,
  p: number,
  breakdown: ProbabilityTerm[],
  record = true,
): void {
  const { s, content } = x;
  const from = inst.state;
  inst.state = to;
  inst.stateSince = s.tick;
  if (record) inst.history.push({ state: to, tick: s.tick, p, breakdown });
  const st = def.states[to];
  const ev = record
    ? out(
        x.emitter,
        x.cause,
        'ScenarioAdvanced',
        { scenario: inst.id, def: def.id, from, to, p, breakdown },
        [s.player.actorId],
      )
    : null;
  if (!st) return;
  // M10: a herald goes out on entry (section 12: every step of the coup emits a warning).
  if (st.herald !== undefined) {
    const h = emitTemplate(
      s,
      content,
      x.emitter,
      ev ?? x.cause,
      st.herald,
      Object.values(inst.roles)[0] ?? null,
      `scenario:${def.id}`,
      inst.roles,
    );
    const t = content.events.find((e) => e.id === st.herald);
    if (t?.warning && (h !== null || x.emitter === null)) {
      inst.warnings += 1;
      inst.lastWarningTick = s.tick;
    }
  }
  applyEffects(s, content, st.onEnter, inst.roles, [], ev?.id ?? null);
  const o = st.outcome;
  if (!o) return;
  inst.outcome = o.id;
  const subject = Object.values(inst.roles)[0] ?? null;
  const endEv = o.event
    ? emitTemplate(
        s,
        content,
        x.emitter,
        ev ?? x.cause,
        o.event,
        subject,
        `scenario:${def.id}`,
        inst.roles,
      )
    : null;
  out(
    x.emitter,
    ev ?? x.cause,
    'ScenarioEnded',
    { scenario: inst.id, def: def.id, outcome: o.id },
    [s.player.actorId],
  );
  if (o.partnerExits) {
    const p2 = inst.roles[o.partnerExits];
    if (p2)
      exitPartner(
        s,
        content,
        x.emitter,
        endEv ?? ev ?? x.cause,
        p2 as PartyId,
        `scenario:${def.id}`,
      );
  }
  if (o.gameOver && x.removed === null) {
    x.removed = o.gameOver;
    x.terminal = endEv ?? ev;
  }
}

function roleKeys(s: WorldState, value: string): Set<string> {
  const keys = new Set<string>([value]);
  // M10 slice 6c: a region or nation role is hit by a verb on that region or nation (and a
  // region's by one on its governor).
  const region = s.nation.society.regions[value as RegionId];
  if (region) {
    keys.add(`region:${value}`);
    if (region.governor) keys.add(`actor:${region.governor}`);
  }
  if (s.world.nations[value as NationId]) keys.add(`nation:${value}`);
  if (s.actors[value as ActorId]) keys.add(`actor:${value}`);
  const party = s.parties[value as PartyId];
  if (party) {
    keys.add(`party:${value}`);
    keys.add(`actor:${party.leader}`);
  }
  return keys;
}

const SUCCESS = new Set(['critical_success', 'success']);

function warn(
  x: Ctx,
  inst: ScenarioInstance,
  def: ScenarioDef,
  eventId: string,
  subject: string | null,
): void {
  emitTemplate(
    x.s,
    x.content,
    x.emitter,
    x.cause,
    eventId,
    subject,
    `scenario:${def.id}`,
    inst.roles,
  );
  inst.warnings += 1;
  inst.lastWarningTick = x.s.tick;
}

/** A warning template for the telegraph rule: this state's first tripwire, or any in the def. */
function anyWarning(def: ScenarioDef, state: string): { event: string; subject?: string } | null {
  const here = def.states[state]?.tripwires[0];
  if (here) return here;
  for (const k of Object.keys(def.states).sort()) {
    const t = def.states[k]?.tripwires[0];
    if (t) return t;
  }
  return null;
}

function step(x: Ctx, inst: ScenarioInstance, def: ScenarioDef): void {
  const { s } = x;
  const st = def.states[inst.state];
  if (!st || inst.outcome !== null) return;
  // A role that left the world ends the scenario.
  for (const v of Object.values(inst.roles)) {
    const a = s.actors[v as ActorId];
    if ((a && !a.alive) || (v.startsWith('party:') && !s.parties[v as PartyId])) {
      inst.outcome = 'moot';
      out(
        x.emitter,
        x.cause,
        'ScenarioEnded',
        { scenario: inst.id, def: def.id, outcome: 'moot' },
        [s.player.actorId],
      );
      return;
    }
  }
  // Player outs: a successful verb on the role this cycle.
  for (const o of st.outs) {
    const target = inst.roles[o.role] ?? o.role;
    const keys = roleKeys(s, target);
    const hit = s.verbs.history.find(
      (v) =>
        v.tick === s.tick &&
        v.side === 'player' &&
        SUCCESS.has(v.tier) &&
        o.verbs.includes(v.verb) &&
        keys.has(v.targetKey),
    );
    if (hit) {
      enterState(x, inst, def, o.to, 1, [{ source: `out:${hit.verb}`, value: 1 }]);
      return;
    }
  }
  // M10: a code hook (the coup's plot and execution) may move the scenario itself.
  if (st.engine !== undefined) {
    const next = SCENARIO_HOOKS[st.engine]({
      s,
      content: x.content,
      emitter: x.emitter,
      cause: x.cause,
      inst,
    });
    if (next && def.states[next.to]) {
      enterState(x, inst, def, next.to, next.p, next.breakdown);
      return;
    }
  }
  // Tripwires.
  const fork = rngStream(s.rng, 'scenarios').fork(`${s.tick}|${inst.id}`);
  for (const t of st.tripwires) {
    if (fork.next() < t.chance)
      warn(x, inst, def, t.event, t.subject ? fill(t.subject, inst.roles) : null);
  }
  // Transitions, in order. The true chance of each one tried is kept for the post-mortem.
  const odds = { tick: s.tick, state: inst.state, next: [] as { to: string; p: number }[] };
  inst.odds = [...(inst.odds ?? []), odds].slice(-x.content.butterfly.scenarios.oddsKeep);
  for (const tr of st.transitions) {
    if (s.tick - inst.stateSince < tr.minCycles) continue;
    if (!holds(s, tr.when, inst.roles)) continue;
    const breakdown: ProbabilityTerm[] = [{ source: 'base', value: tr.chance.base }];
    for (const m of tr.chance.modifiers)
      if (holds(s, m.when, inst.roles)) breakdown.push({ source: m.when, value: m.add });
    const p = clamp(
      breakdown.reduce((n, t) => n + t.value, 0),
      0,
      1,
    );
    odds.next.push({ to: tr.to, p: Math.round(p * 1000) / 1000 });
    if (fork.next() >= p) continue;
    const target = def.states[tr.to];
    if (
      target?.irreversible &&
      !(inst.warnings > 0 && inst.lastWarningTick !== null && inst.lastWarningTick < s.tick)
    ) {
      // Telegraph rule: warn now, and hold the step until a later cycle.
      const w = anyWarning(def, inst.state);
      if (w) warn(x, inst, def, w.event, w.subject ? fill(w.subject, inst.roles) : null);
      return;
    }
    enterState(x, inst, def, tr.to, p, breakdown);
    return;
  }
}

/** Aftermath: start requested and triggered scenarios, then step every running one. */
export function scenarioUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): ScenarioResult {
  const x: Ctx = { s, content, emitter, cause, removed: null, terminal: null };
  // 1. Requests from laws and sprouts.
  for (const f of flagsSorted(s.flags)) {
    if (!f.key.startsWith('scenario_request:')) continue;
    const roles: Roles = {};
    for (const [k, v] of Object.entries(f.data))
      if (k.startsWith('role.')) roles[k.slice(5)] = String(v);
    start(x, f.key.slice('scenario_request:'.length), roles);
    removeFlag(s.flags, f.key);
  }
  // 2. Triggers.
  const cd = s.butterfly.sprouts.cooldowns;
  for (const def of [...content.scenarios].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const t = def.trigger;
    if (!t || def.deprecated || active(s).some((i) => i.def === def.id)) continue;
    const key = `scenario:${def.id}`;
    if ((cd[key] ?? -1) > s.tick) continue;
    const roles = castRoles(s, def);
    if (!roles || !holds(s, t.when, roles)) continue;
    let p = t.chance.base;
    for (const m of t.chance.modifiers) if (holds(s, m.when, roles)) p += m.add;
    if (rngStream(s.rng, 'scenarios').fork(`${s.tick}|trigger|${def.id}`).next() >= clamp(p, 0, 1))
      continue;
    cd[key] = s.tick + Math.max(1, t.cooldown);
    start(x, def.id, roles);
  }
  // 3. Step.
  for (const inst of [...active(s)].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const def = scenarioDef(content, inst.def);
    if (def) step(x, inst, def);
  }
  // Keep a few ended ones for the post-mortem.
  const ended = s.butterfly.scenarios.filter((i) => i.outcome !== null);
  const drop = new Set(
    ended
      .slice(0, Math.max(0, ended.length - content.butterfly.scenarios.keepEnded))
      .map((i) => i.id),
  );
  if (drop.size > 0) s.butterfly.scenarios = s.butterfly.scenarios.filter((i) => !drop.has(i.id));
  return { removed: x.removed, event: x.terminal };
}
