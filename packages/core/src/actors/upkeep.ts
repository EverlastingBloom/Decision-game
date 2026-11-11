/**
 * Actor upkeep (section 7): the actorMemory subscriber, Aftermath decay and relation refresh,
 * the favor ledger, rumor and leverage fading, and off-screen plots (rate-limited).
 */
import type { ContentBundle } from '@mandate/content/schema';
import { plantFlag } from '../flags';
import { clamp } from '../math';
import { rngStream } from '../rng';
import type { ActorId, PartyId } from '../state/ids';
import type { Actor, Goal, MemoryKind, Plot, PlotKind, WorldState } from '../state/types';
import type { Emitter } from '../engine/bus';
import type { GameEvent, GameEventOf } from '../engine/events';
import { vacate } from '../verbs/effects';
import { spreadRumor, type VerbCtx } from '../verbs/pipeline';
import { hasEdge, neighbors } from './graph';
import { adoptGoal } from './loop';
import {
  addMemory,
  decayMemory,
  fadeOffsets,
  recomputeAll,
  recomputeRelation,
  relationOf,
} from './memory';
import { addMemoryNote } from './notes';

/** Memory kinds that count as a slight worth avenging. */
const SLIGHTS: readonly MemoryKind[] = [
  'insult',
  'betrayal',
  'threat',
  'exposure',
  'snub',
  'promiseBroken',
];

/**
 * actorMemory subscriber (section 3 order, second): record `Witnessed` memories, refresh the
 * relation cache, and adopt revenge goals on humiliation (section 7 goal triggers).
 */
export function onWitnessed(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter,
  ev: GameEventOf<'Witnessed'>,
): void {
  const d = ev.data;
  const observer = s.actors[d.observer as ActorId];
  if (!observer) return;
  const entry = addMemory(
    observer,
    {
      kind: d.kind as MemoryKind,
      other: d.other as ActorId,
      magnitude: d.magnitude,
      sourceEvent: ev.causedBy ?? ev.id,
      known: d.known,
    },
    s.tick,
    content,
  );
  if (!entry) return;
  if (s.actors[d.other as ActorId] !== undefined) {
    relationOf(s, observer.id, d.other as ActorId, content);
    recomputeRelation(s, observer.id, d.other as ActorId, content);
  }
  const G = content.actorEngine.goals;
  if (
    observer.id !== s.player.actorId &&
    SLIGHTS.includes(entry.kind) &&
    entry.magnitude <= -G.slightThreshold
  ) {
    const goal: Goal = {
      kind: 'avengeSlight',
      target: d.other as ActorId,
      weight:
        Math.round(
          clamp((-entry.magnitude / 100) * (0.6 + observer.traits.vanity / 250), 0, 1) * 100,
        ) / 100,
      hidden: observer.traits.paranoia < 50,
      deadline: s.tick + G.avengeDeadline,
    };
    if (adoptGoal(observer, goal, content))
      emitter.emitFollowUp(
        ev,
        'GoalAdopted',
        { actor: observer.id, goal: goal.kind, target: goal.target, weight: goal.weight },
        { actors: [observer.id] },
      );
  }
}

/** Aftermath: memory decay, relation refresh, favors, rumors, leverage, scheduled items. */
export function actorUpkeep(ctx: VerbCtx, parent: GameEvent): void {
  const { state: s, content } = ctx;
  for (const id of Object.keys(s.actors).sort() as ActorId[]) {
    const a = s.actors[id];
    if (!a) continue;
    decayMemory(a, content);
    fadeOffsets(a);
    recomputeAll(s, a, content);
  }
  // Favors the player owes fall due; an unpaid one is a broken promise (section 7 ledger).
  const F = content.actorEngine.favors;
  const due = s.player.favors.filter(
    (f) => f.owedBy === s.player.actorId && f.dueTick !== null && f.dueTick <= s.tick,
  );
  for (const f of due) {
    addMemoryNote(ctx.emitter, parent, {
      observer: f.owedTo,
      other: s.player.actorId,
      kind: 'promiseBroken',
      magnitude: F.brokenMagnitude * f.weight,
      known: true,
      act: -1,
    });
    s.derived.credInputs.promiseKeeping = clamp(
      s.derived.credInputs.promiseKeeping - BROKEN_FAVOR_CRED * f.weight,
      0,
      100,
    );
    ctx.emitter.emitFollowUp(
      parent,
      'FavorBroken',
      { owedBy: f.owedBy, owedTo: f.owedTo, weight: f.weight },
      { actors: [f.owedTo] },
    );
  }
  s.player.favors = s.player.favors.filter((f) => !due.includes(f));
  // Rumors fade unless something feeds them.
  for (const r of s.info.rumors) r.strength = Math.round(r.strength * RUMOR_KEEP * 1000) / 1000;
  s.info.rumors = s.info.rumors.filter((r) => r.strength >= RUMOR_FLOOR);
  // Leverage fades between cycles.
  const keep = content.verbEngine.leverage.keep;
  for (const k of Object.keys(s.verbs.leverage).sort()) {
    const v = (s.verbs.leverage[k] ?? 0) * keep;
    // Records keyed by target are the persisted shape; deleting a faded key is intended.
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    if (Math.abs(v) < LEVERAGE_FLOOR) delete s.verbs.leverage[k];
    else s.verbs.leverage[k] = Math.round(v * 100) / 100;
  }
  // Scheduled items that came due.
  const dueItems = s.scheduled.filter((x) => x.kind === 'other' && x.dueTick <= s.tick);
  for (const x of dueItems)
    ctx.emitter.emitFollowUp(
      parent,
      'ScheduledDue',
      { id: x.id, item: String(x.data['item'] ?? '') },
      { actors: [] },
    );
  s.scheduled = s.scheduled.filter((x) => !dueItems.includes(x));
}

const BROKEN_FAVOR_CRED = 4;
const RUMOR_KEEP = 0.8;
const RUMOR_FLOOR = 0.15;
const LEVERAGE_FLOOR = 0.5;

// ---------------------------------------------------------------------------------------------
// Off-screen drama (section 7): plots surface as rumors and become facts when investigated
// or when they come to a head. At most `maxOffscreenPlots` run at once.
// ---------------------------------------------------------------------------------------------

function feasible(s: WorldState, a: Actor, kind: PlotKind): string | null | false {
  switch (kind) {
    case 'powerBase':
      return a.traits.ambition >= 50 ? null : false;
    case 'alliance': {
      const peer = (Object.keys(s.actors).sort() as ActorId[]).find((id) => {
        const b = s.actors[id];
        return (
          b &&
          id !== a.id &&
          id !== s.player.actorId &&
          b.status === 'active' &&
          b.partyId === a.partyId &&
          b.partyId !== null &&
          !hasEdge(s, a.id, id, ['ally', 'rival'])
        );
      });
      return peer ?? false;
    }
    case 'courtParty': {
      if (a.role !== 'general') return false;
      const p = (Object.keys(s.parties).sort() as PartyId[]).find(
        (x) => !s.parties[x]?.inGovernment,
      );
      return p ?? false;
    }
    case 'foreignDebt':
      return a.traits.corruption >= 50 ? null : false;
    case 'defection': {
      if (a.partyId === null || s.parties[a.partyId]?.leader === a.id) return false;
      if (a.traits.loyalty >= 50 || a.traits.ambition < 40) return false;
      const own = s.parties[a.partyId];
      const better = (Object.keys(s.parties).sort() as PartyId[]).find(
        (x) => x !== a.partyId && (s.parties[x]?.voteShare ?? 0) > (own?.voteShare ?? 0),
      );
      return better ?? false;
    }
  }
}

function completePlot(ctx: VerbCtx, parent: GameEvent, p: Plot): void {
  const { state: s, content } = ctx;
  const a = s.actors[p.actor];
  if (!a) return;
  const P = content.actorEngine.plots;
  switch (p.kind) {
    case 'powerBase':
      a.powerBase = clamp(a.powerBase + P.powerBaseGain * 2, 0, 100);
      break;
    case 'alliance':
      if (p.other !== null && s.actors[p.other as ActorId]) {
        for (const [x, y] of [
          [a.id, p.other as ActorId],
          [p.other as ActorId, a.id],
        ] as const) {
          const r = relationOf(s, x, y, content);
          if (r && !r.edges.some((e) => e.kind === 'ally'))
            r.edges.push({ kind: 'ally', hidden: true });
          recomputeRelation(s, x, y, content);
        }
      }
      break;
    case 'courtParty': {
      const leader = p.other !== null ? s.parties[p.other as PartyId]?.leader : undefined;
      if (leader) {
        const r = relationOf(s, a.id, leader, content);
        if (r && !r.edges.some((e) => e.kind === 'ally'))
          r.edges.push({ kind: 'ally', hidden: true });
        recomputeRelation(s, a.id, leader, content);
      }
      break;
    }
    case 'foreignDebt':
      a.traits.foreignInfluence = clamp(a.traits.foreignInfluence + P.foreignInfluenceGain, 0, 100);
      break;
    case 'defection': {
      const to = p.other as PartyId | null;
      if (to === null || !s.parties[to] || a.partyId === null) break;
      const from = a.partyId;
      // Leaving the party is a betrayal of the people who carried them (section 7).
      const betrayed = neighbors(s, a.id, ['colleague', 'patron', 'client', 'ally'])
        .map((n) => n.id)
        .filter((id) => s.actors[id]?.partyId === from);
      const leader = s.parties[from]?.leader;
      if (leader && !betrayed.includes(leader) && leader !== a.id) betrayed.push(leader);
      for (const b of betrayed.sort()) {
        addMemoryNote(ctx.emitter, parent, {
          observer: b,
          other: a.id,
          kind: 'betrayal',
          magnitude: content.actorEngine.betrayal.magnitude,
          known: true,
          act: -1,
        });
        ctx.emitter.emitFollowUp(
          parent,
          'Betrayal',
          { betrayer: a.id, betrayed: b, seq: -1 },
          { actors: [a.id, b] },
        );
        s.actorSys.stats.betrayals += 1;
      }
      const office = s.actors[a.id]?.office ?? null;
      if (
        office !== null &&
        s.institutions.offices[office]?.institution === 'executive' &&
        !s.parties[to]?.inGovernment
      )
        vacate(s, a.id);
      a.partyId = to;
      break;
    }
  }
  const subj =
    p.other !== null && s.actors[p.other as ActorId] ? [a.id, p.other as ActorId].sort() : [a.id];
  plantFlag(
    s.flags,
    {
      key: `plot:${p.kind}:${a.id}`,
      subjects: subj as never,
      strength: 0.7,
      visible: true,
      ttl: null,
      halfLife: 10,
      source: parent.id,
    },
    s.tick,
    content.tunables.flags.replantGain,
  );
}

/** Advance running plots and maybe start one (Aftermath). */
export function advancePlots(ctx: VerbCtx, parent: GameEvent): void {
  const { state: s, content } = ctx;
  const P = content.actorEngine.plots;
  const f = rngStream(s.rng, 'plots').fork(`t${s.tick}`);
  for (const p of [...s.actorSys.plots]) {
    const a = s.actors[p.actor];
    if (!a || a.status !== 'active') {
      s.actorSys.plots = s.actorSys.plots.filter((x) => x.id !== p.id);
      continue;
    }
    p.stage += 1;
    s.actorSys.stats.offscreen += 1;
    if (p.kind === 'powerBase' || p.kind === 'foreignDebt')
      a.powerBase = clamp(a.powerBase + P.powerBaseGain / 2, 0, 100);
    ctx.emitter.emitFollowUp(
      parent,
      'PlotAdvanced',
      { plotId: p.id, kind: p.kind, actor: p.actor, stage: p.stage },
      { actors: [p.actor] },
    );
    if (f.next() < P.rumorChance)
      spreadRumor(ctx, parent, `plot.${p.kind}`, `actor:${p.actor}`, null);
    if (p.stage >= P.stages) {
      completePlot(ctx, parent, p);
      s.actorSys.plots = s.actorSys.plots.filter((x) => x.id !== p.id);
      ctx.emitter.emitFollowUp(
        parent,
        'PlotRevealed',
        { plotId: p.id, kind: p.kind, actor: p.actor, other: p.other },
        { actors: [p.actor] },
      );
    }
  }
  if (
    s.actorSys.plots.length >= content.tunables.engine.maxOffscreenPlots ||
    f.next() >= P.startChance
  )
    return;
  // The most ambitious and powerful free actors are the likeliest plotters.
  const busy = new Set(s.actorSys.plots.map((x) => x.actor));
  const pool = (Object.keys(s.actors).sort() as ActorId[])
    .map((id) => s.actors[id] as Actor)
    .filter(
      (a) => a && a.id !== s.player.actorId && a.status === 'active' && a.alive && !busy.has(a.id),
    )
    .sort(
      (x, y) =>
        y.traits.ambition + y.powerBase - (x.traits.ambition + x.powerBase) ||
        (x.id < y.id ? -1 : 1),
    )
    .slice(0, PLOTTER_POOL);
  if (pool.length === 0) return;
  const a = pool[Math.floor(f.next() * pool.length)] as Actor;
  const kinds = P.kinds.filter((k) => feasible(s, a, k) !== false);
  if (kinds.length === 0) return;
  const kind = kinds[Math.floor(f.next() * kinds.length)] as PlotKind;
  const other = feasible(s, a, kind);
  const plot: Plot = {
    id: `plotx:${s.actorSys.nextSeq++}`,
    kind,
    actor: a.id,
    other: other === false ? null : other,
    stage: 0,
    startedTick: s.tick,
    revealed: false,
  };
  s.actorSys.plots.push(plot);
  s.actorSys.stats.offscreen += 1;
  ctx.emitter.emitFollowUp(
    parent,
    'PlotStarted',
    { plotId: plot.id, kind, actor: a.id, other: plot.other },
    { actors: [a.id] },
  );
}

const PLOTTER_POOL = 5;
