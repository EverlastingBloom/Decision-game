/**
 * Resolution pipeline for one verb (section 6):
 *   1. validate (target exists, performer can act, resources), price illegal-but-possible use
 *   2. pay costs up front (at queue time; refunds only through explicit effects)
 *   3. run the check (section 5); contested checks add the target side's counter-pressure
 *   4. apply outcome effects in listed order (authored for the target kind, else the fallback)
 *   5. exposure and witnesses
 *   6. emit events (VerbApplied, CheckResolved, effect events), each with causedBy set
 *   7. notify subscribers through `Witnessed` events (actor memory, betrayals, ripple)
 * Contested groups (opposing sides on one target) share one roll.
 */
import { poach } from '../coalition/fragmentation';
import type { ContentBundle, OutcomesDef, VerbDef } from '@mandate/content/schema';
import { addMemoryNote } from '../actors/notes';
import { rememberedValence } from '../actors/memory';
import { hasEdge, ripple } from '../actors/graph';
import {
  checkForkKey,
  collectModifiers,
  computeOdds,
  resolveCheck,
  tierFor,
  type CheckInputs,
  type CheckModifier,
  type CheckSpec,
  type DifficultyClass,
} from '../checks';
import { checkAdaptation } from '../dossier/counters';
import { tensionHint } from '../difficulty/tension';
import { intelCostScale } from '../difficulty/tiers';
import { actionClassOf } from '../dossier';
import { outOfCharacter } from '../dossier/rivals';
import { plantFlag } from '../flags';
import { clamp } from '../math';
import { rngStream } from '../rng';
import { missionOdds, planMission } from '../military/operations';
import { diplomacyOdds, planDiplomacy } from '../foreign/diplomacy';
import type { ActorId, EventId, SecretId } from '../state/ids';
import type { Capitals, OutcomeTier, QueuedVerb, TargetRef, WorldState } from '../state/types';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { applyEffect, isLegal, type Effect, type EffectContext } from './effects';
import { witnesses, type Witness } from './exposure';
import { postRollSynergies, preRollSynergies, type Current } from './synergy';
import { leaderOf, observationOf, targetExists, targetKey } from './targets';
import { label } from '../text';

export interface VerbCtx {
  state: WorldState;
  content: ContentBundle;
  emitter: Emitter;
}

export const CLASS_ORDER: readonly DifficultyClass[] = ['ZAYIN', 'TETH', 'HE', 'WAW', 'ALEPH'];
const MIRROR: Record<OutcomeTier, OutcomeTier> = {
  critical_success: 'critical_failure',
  success: 'failure',
  partial: 'partial',
  failure: 'success',
  critical_failure: 'critical_success',
};
const FAILURE_TIERS: readonly OutcomeTier[] = ['failure', 'critical_failure'];

export function verbDef(content: ContentBundle, id: string): VerbDef | null {
  return content.verbs.find((v) => v.id === id) ?? null;
}

export function verbClass(v: VerbDef): string {
  return v.class ?? v.category;
}

/** Emit as a follow-up of `parent`, or as a root event. */
export function emitAt<K extends GameEvent['kind']>(
  ctx: VerbCtx,
  parent: GameEvent | null,
  kind: K,
  data: Extract<GameEvent, { kind: K }>['data'],
  actors: GameEvent['actors'],
): GameEvent {
  return (
    parent
      ? ctx.emitter.emitFollowUp(parent, kind, data as never, { actors })
      : ctx.emitter.emit(kind, data as never, { actors })
  ) as GameEvent;
}

// ---------------------------------------------------------------------------------------------
// Queueing (validate and pay)
// ---------------------------------------------------------------------------------------------

export interface QueueArgs {
  verb: string;
  actor: ActorId;
  target: TargetRef;
  params: QueuedVerb['params'];
  source: QueuedVerb['source'];
  side: QueuedVerb['side'];
  planId?: string | null;
  stepId?: string | null;
  checkAdjust?: QueuedVerb['checkAdjust'];
  causedBy?: EventId | null;
  /** Pay the verb's Attention cost (plans and contingencies pay differently). */
  payAttention?: boolean;
  /** Multiplier on capital costs (contingency discount); 0 = already paid from a plan budget. */
  capitalScale?: number;
  /** For plan steps: capital drawn from the plan's reserved budget instead of the player. */
  fromBudget?: { left: number };
}

export type QueueResult =
  | { ok: true; item: QueuedVerb }
  | {
      ok: false;
      code:
        | 'UnknownVerb'
        | 'UnknownTarget'
        | 'InsufficientAttention'
        | 'InsufficientCapital'
        | 'InvalidPayload';
      message: string;
    };

const CAPITAL_KEYS: readonly (keyof Capitals)[] = [
  'public',
  'elite',
  'donor',
  'military',
  'foreign',
];

/** Validate, pay costs, and append a verb to the queue. Never mutates state on failure. */
export function queueVerb(ctx: VerbCtx, a: QueueArgs): QueueResult {
  const { state: s, content } = ctx;
  const def = verbDef(content, a.verb);
  if (!def) return { ok: false, code: 'UnknownVerb', message: `unknown verb "${a.verb}"` };
  if (!targetExists(s, a.target))
    return { ok: false, code: 'UnknownTarget', message: `unknown target ${targetKey(a.target)}` };
  const performer = s.actors[a.actor];
  if (!performer || !performer.alive)
    return { ok: false, code: 'InvalidPayload', message: `${a.actor} cannot act` };
  // M10: a mission must name a real mission, branch, and commander (or none, for the defaults).
  if (
    def.check.kind === 'operation' &&
    (a.target.kind === 'nation' || a.target.kind === 'region')
  ) {
    const plan = planMission(s, content, a.target, a.params);
    if (typeof plan === 'string') return { ok: false, code: 'InvalidPayload', message: plan };
  }
  // M10 slice 5: a diplomacy act must name a real act (and treaty) the nation can take.
  if (def.check.kind === 'diplomacy') {
    const plan = planDiplomacy(s, content, a.target, a.params);
    if (typeof plan === 'string') return { ok: false, code: 'InvalidPayload', message: plan };
  }
  if (s.verbs.queue.length >= content.verbEngine.queueMax)
    return { ok: false, code: 'InvalidPayload', message: 'the verb queue is full this cycle' };
  // M9: intel verbs cost the player more on harder tiers (section 17).
  const scale = (a.capitalScale ?? 1) * (a.side === 'player' ? intelCostScale(s, content, def) : 1);
  const extra = typeof a.params['spend'] === 'number' ? Math.max(0, a.params['spend']) : 0;
  const capital = def.cost.capital * scale + extra;
  const typed: Partial<Capitals> = {};
  for (const k of CAPITAL_KEYS) {
    const v = (def.cost.capitals[k] ?? 0) * scale;
    if (v > 0) typed[k] = v;
  }
  const attention = a.payAttention === false ? 0 : def.cost.attention;

  if (a.side === 'player' && a.source !== 'delegate') {
    const p = s.player;
    if (attention > p.attention)
      return {
        ok: false,
        code: 'InsufficientAttention',
        message: `${def.id} needs ${attention} attention, ${p.attention} left`,
      };
    if (a.fromBudget) {
      if (capital > a.fromBudget.left + 1e-9)
        return {
          ok: false,
          code: 'InsufficientCapital',
          message: `plan budget has ${a.fromBudget.left} capital, step needs ${capital}`,
        };
    } else if (capital > p.capitals.public + p.capitals.elite + 1e-9)
      return {
        ok: false,
        code: 'InsufficientCapital',
        message: `${def.id} needs ${capital} capital`,
      };
    for (const k of CAPITAL_KEYS)
      if ((typed[k] ?? 0) > p.capitals[k] + 1e-9)
        return {
          ok: false,
          code: 'InsufficientCapital',
          message: `${def.id} needs ${typed[k]} ${k} capital`,
        };
    // Pay (section 6 step 2).
    p.attention -= attention;
    if (a.fromBudget) a.fromBudget.left -= capital;
    else {
      const fromPublic = Math.min(p.capitals.public, capital);
      p.capitals.public -= fromPublic;
      p.capitals.elite -= capital - fromPublic;
    }
    for (const k of CAPITAL_KEYS) p.capitals[k] -= typed[k] ?? 0;
    for (const k of CAPITAL_KEYS) p.capitals[k] = Math.round(p.capitals[k] * 1000) / 1000;
    p.capital = p.capitals.public + p.capitals.elite;
  } else if (a.side === 'npc') {
    performer.powerBase = Math.max(
      0,
      performer.powerBase - capital * content.actorEngine.loop.powerBaseCost,
    );
  }

  const item: QueuedVerb = {
    seq: s.verbs.nextSeq++,
    verb: def.id,
    actor: a.actor,
    target: { ...a.target } as TargetRef,
    params: { ...a.params },
    priority: def.priority,
    queuedTick: s.tick,
    source: a.source,
    side: a.side,
    planId: a.planId ?? null,
    stepId: a.stepId ?? null,
    checkAdjust: [...(a.checkAdjust ?? [])],
    capitalSpent: capital,
    causedBy: a.causedBy ?? null,
  };
  s.verbs.queue.push(item);
  return { ok: true, item };
}

/** Section 6: queue order is (priority desc, queuedTick asc, actorId asc), then seq. */
export function compareQueued(x: QueuedVerb, y: QueuedVerb): number {
  if (x.priority !== y.priority) return y.priority - x.priority;
  if (x.queuedTick !== y.queuedTick) return x.queuedTick - y.queuedTick;
  if (x.actor !== y.actor) return x.actor < y.actor ? -1 : 1;
  return x.seq - y.seq;
}

// ---------------------------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------------------------

function maxClass(a: DifficultyClass, b: DifficultyClass): DifficultyClass {
  return CLASS_ORDER.indexOf(a) >= CLASS_ORDER.indexOf(b) ? a : b;
}

export interface Prepared {
  def: VerbDef;
  spec: CheckSpec;
  inputs: CheckInputs & { extra: CheckModifier[] };
  executor: ActorId | null;
  doer: ActorId;
  legal: boolean;
  exposureBonus: number;
  synergies: string[];
  unlocks: string[];
}

/** Y3: pick the staff member who carries out dirty work, by willingness. */
export function chooseExecutor(
  s: WorldState,
  content: ContentBundle,
  def: VerbDef,
  item: QueuedVerb,
): { executor: ActorId | null; unwilling: boolean } {
  const X = content.actorEngine.executor;
  const dirty = def.tags.some((t) => X.tags.includes(t));
  if (!dirty || item.actor !== s.player.actorId || item.params['personal'] === true)
    return { executor: null, unwilling: false };
  const myParty = s.actors[s.player.actorId]?.partyId ?? null;
  const targetLead = leaderOf(s, item.target);
  let best: ActorId | null = null;
  let bestW = -Infinity;
  for (const id of Object.keys(s.actors).sort() as ActorId[]) {
    const a = s.actors[id];
    if (!a || id === s.player.actorId || id === targetLead || a.status !== 'active' || !a.alive)
      continue;
    const office = a.office ? s.institutions.offices[a.office] : undefined;
    const staff =
      (office !== undefined &&
        (office.institution === 'executive' || a.office === 'office:intelligence_chief')) ||
      (myParty !== null && a.partyId === myParty);
    if (!staff) continue;
    const t = a.traits;
    const trust = a.relations[s.player.actorId]?.trust ?? 50;
    const w =
      0.4 * t.loyalty +
      0.3 * t.corruption +
      0.2 * t.ambition +
      0.2 * t.courage -
      0.3 * t.honesty +
      0.2 * (trust - 50);
    if (w > bestW) {
      bestW = w;
      best = id;
    }
  }
  if (best === null || bestW < X.minWillingness) return { executor: null, unwilling: true };
  return { executor: best, unwilling: false };
}

/** Build the check for a queued verb: spec, inputs, executor, legality, synergies. Pure. */
export function prepareVerb(
  s: WorldState,
  content: ContentBundle,
  item: QueuedVerb,
): Prepared | null {
  const def = verbDef(content, item.verb);
  if (!def) return null;
  const VE = content.verbEngine;
  const { executor, unwilling } = chooseExecutor(s, content, def, item);
  const doer = executor ?? item.actor;
  const legal = isLegal(s, def, item.actor, item.target);
  let exposureBonus = legal ? 0 : def.legality.exposureBonus;
  if (unwilling) exposureBonus += content.actorEngine.executor.unwillingExposureBonus;

  const lead = leaderOf(s, item.target);
  const leadActor = lead ? s.actors[lead] : undefined;
  let cls = def.difficultyClass as DifficultyClass;
  if (leadActor)
    for (const band of VE.difficultyByTargetPower)
      if (leadActor.powerBase >= band.minPowerBase) {
        cls = maxClass(cls, band.class as DifficultyClass);
        break;
      }

  const extra: CheckModifier[] = [];
  // Target traits named by the verb (hidden resistance R).
  for (const m of def.check.modifiers) {
    if (!('actorTrait' in m) || !leadActor || lead === doer) continue;
    extra.push({
      term: 'R',
      source: `trait:${m.actorTrait}`,
      label: label('mod.trait', { trait: label(`trait.${m.actorTrait}`) }),
      value: m.sign * m.weight * (leadActor.traits[m.actorTrait] - 50),
      visibleToPlayer: false,
    });
  }
  // Grudges and gratitude (section 7): the target's memories of the acting actor.
  if (leadActor && lead !== item.actor) {
    const R = content.actorEngine.relations;
    const { entries } = rememberedValence(leadActor, item.actor);
    const raw = entries.map((e) => e.magnitude * R.grudgePerPoint);
    const total = raw.reduce((n, v) => n + v, 0);
    const k = Math.abs(total) > R.grudgeCap ? R.grudgeCap / Math.abs(total) : 1;
    entries.forEach((e, i) => {
      const v = (raw[i] ?? 0) * k;
      if (Math.abs(v) >= 0.05)
        extra.push({
          term: 'R',
          source: `memory:${e.kind}:${e.sourceEvent}`,
          label: label(v < 0 ? 'mod.grudge' : 'mod.gratitude'),
          value: v,
          visibleToPlayer: false,
        });
    });
  }
  // Synergies (pre-roll).
  const cur: Current = {
    verb: def,
    actor: item.actor,
    side: item.side,
    targetKey: targetKey(item.target),
  };
  const syn = preRollSynergies(s, content, cur);
  for (const r of syn) {
    const cm = r.effect.checkModifier;
    if (cm)
      extra.push({
        term: 'F',
        source: `synergy:${r.id}`,
        label: label(`mod.synergy.${r.id}`),
        value: cm.value,
        visibleToPlayer: cm.visible,
      });
    exposureBonus += r.effect.exposure ?? 0;
  }
  for (const adj of item.checkAdjust)
    extra.push({
      term: 'F',
      source: adj.source,
      label: adj.label,
      value: adj.value,
      visibleToPlayer: true,
    });
  // M9 (section 17): a restless faction is harder to deal with (above its hint line).
  if (item.side === 'player') {
    const hint = tensionHint(s, content, item.target);
    if (hint) extra.push(hint);
  }
  // M9 (section 16): breaking your own established habit costs a little practice.
  if (item.side === 'player' && outOfCharacter(s, content, item.verb, item.target.kind))
    extra.push({
      term: 'F',
      source: 'dossier:unpracticed',
      label: label('mod.unpracticed'),
      value: -content.dossier.rivals.unpracticed,
      visibleToPlayer: true,
    });
  if (!legal)
    extra.push({
      term: 'F',
      source: 'legality',
      label: label('mod.illegal'),
      value: 0,
      visibleToPlayer: true,
    });

  // M10: an operation's base is the section 12 Power model's P (inverted through section 5).
  let base = def.check.base;
  if (def.check.kind === 'operation') {
    const plan = planMission(s, content, item.target, item.params);
    if (typeof plan !== 'string') base = missionOdds(s, content, plan).base;
  }
  // M10 slice 5: a diplomacy act's base comes from the act and the nation's goodwill.
  if (def.check.kind === 'diplomacy') {
    const plan = planDiplomacy(s, content, item.target, item.params);
    if (typeof plan !== 'string') base = diplomacyOdds(s, content, plan).base;
  }
  const spec: CheckSpec = {
    id: `verb:${item.seq}`,
    kind: def.id,
    actor: doer,
    target: item.target,
    base,
    difficultyClass: cls,
    tags: [...new Set([def.id, ...def.tags])].sort(),
    stakes: 1,
  };
  // M9: counters the world has switched on against the player's habits (section 16); a counter
  // whose observers did not see this act coming misfires into a surprise bonus.
  const adapt =
    item.side === 'player'
      ? checkAdaptation(
          s,
          content,
          spec.kind,
          spec.tags,
          actionClassOf(content, item.verb, item.target.kind),
        )
      : { terms: [], surprise: [] };
  for (const t of adapt.surprise)
    extra.push({
      term: 'A',
      source: t.source,
      label: t.label,
      value: t.value,
      visibleToPlayer: false,
    });
  const inputs = {
    curves: def.check.modifiers.flatMap((m) =>
      'curve' in m ? [{ curve: m.curve, weight: m.weight }] : [],
    ),
    skill: def.check.skill,
    capitalSpent: item.side === 'player' ? item.capitalSpent : 0,
    observation: item.side === 'player' ? observationOf(s, item.target) : NPC_OBSERVATION,
    extraResistance: [],
    adapt: 0,
    adaptTerms: adapt.terms,
    extra: extra.filter((m) => m.source !== 'legality'),
  };
  return {
    def,
    spec,
    inputs,
    executor,
    doer,
    legal,
    exposureBonus,
    synergies: syn.map((r) => r.id),
    unlocks: syn.flatMap((r) => (r.effect.unlock ? [r.effect.unlock] : [])),
  };
}

/** NPCs act on what they know about each other: a middling observation level. */
const NPC_OBSERVATION = 2 as const;

/** Contested checks: the target side rolls a counter-pressure (section 6 step 3). */
function counterPressure(s: WorldState, content: ContentBundle, p: Prepared): CheckModifier | null {
  if (p.def.check.kind !== 'contested') return null;
  const C = content.verbEngine.contested;
  const lead = leaderOf(s, p.spec.target ?? { kind: 'public', id: 'public' });
  const la = lead && lead !== p.doer ? s.actors[lead] : undefined;
  const skill = la ? (la.skills[p.def.check.skill] - 50) / C.skillDivisor : 0;
  const u = rngStream(s.rng, 'checks')
    .fork(`${checkForkKey(s, p.spec)}|counter`)
    .next();
  return {
    term: 'R',
    source: 'contest:counter',
    label: label('mod.counterPressure'),
    value: -(skill + (u * 2 - 1) * C.spread),
    visibleToPlayer: false,
  };
}

/** Odds for a prepared verb without rolling (contested groups, NPC planning, previews). */
export function verbOdds(
  s: WorldState,
  content: ContentBundle,
  p: Prepared,
): { P: number; p: number; modifiers: CheckModifier[] } {
  const mods = collectModifiers(s, content, p.spec, p.inputs);
  return computeOdds(p.spec.base, mods, content);
}

// ---------------------------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------------------------

/** Outcome effects for a tier: authored when the verb lists the target kind, else fallback. */
export function outcomeEffects(
  content: ContentBundle,
  def: VerbDef,
  kind: TargetRef['kind'],
  tier: OutcomeTier,
): { effects: Effect[]; fallback: boolean } {
  const authored = def.targets.includes('any') || (def.targets as string[]).includes(kind);
  if (authored) return { effects: def.outcomes[tier], fallback: false };
  return { effects: fallbackEffects(content, def, tier), fallback: true };
}

/**
 * Generic fallback resolver (section 1A rule 2): effects from the verb's tags (in tag order,
 * the first two tags that define this tier), plus the defaults, so every pair resolves.
 */
export function fallbackEffects(content: ContentBundle, def: VerbDef, tier: OutcomeTier): Effect[] {
  const F = content.verbEngine.fallback;
  const out: Effect[] = [];
  let used = 0;
  for (const tag of def.tags) {
    const byTier = F.byTag[tag] as Partial<OutcomesDef> | undefined;
    const list = byTier?.[tier];
    if (list && list.length > 0 && used < FALLBACK_TAGS) {
      out.push(...list);
      used++;
    }
  }
  out.push(...F.default[tier]);
  return out;
}

const FALLBACK_TAGS = 2;

export interface Resolved {
  item: QueuedVerb;
  tier: OutcomeTier;
  event: GameEvent;
  queued: QueuedVerb[];
}

/**
 * Resolve one queued verb. `forced` carries a contested group's tier and check event; the
 * verb then skips its own roll. Returns null when the verb was cancelled (performer or target
 * gone), which emits `VerbCancelled`.
 */
export function resolveOne(
  ctx: VerbCtx,
  parent: GameEvent | null,
  item: QueuedVerb,
  forced: { tier: OutcomeTier; check: GameEvent } | null = null,
): Resolved | null {
  const { state: s, content } = ctx;
  const VE = content.verbEngine;
  const performer = s.actors[item.actor];
  const cancel = (reason: string): null => {
    emitAt(ctx, parent, 'VerbCancelled', { seq: item.seq, verb: item.verb, reason }, [item.actor]);
    return null;
  };
  if (!performer || !performer.alive || performer.status !== 'active')
    return cancel('performer unavailable');
  if (!targetExists(s, item.target)) return cancel('target gone');
  const p = prepareVerb(s, content, item);
  if (!p) return cancel('verb no longer exists');

  // Check (or the group's shared roll).
  let tier: OutcomeTier;
  let checkData: Extract<GameEvent, { kind: 'CheckResolved' }>['data'] | null = null;
  if (forced) tier = forced.tier;
  else {
    const counter = counterPressure(s, content, p);
    if (counter) p.inputs.extra.push(counter);
    const r = resolveCheck(s, content, p.spec, p.inputs);
    tier = r.tier;
    checkData = {
      checkId: p.spec.id,
      kind: p.spec.kind,
      actor: p.spec.actor,
      target: targetKey(item.target),
      difficultyClass: p.spec.difficultyClass,
      base: p.spec.base,
      P: r.P,
      p: r.p,
      r: r.r,
      tier: r.tier,
      forkKey: r.forkKey,
      modifiers: r.modifiers.map((m) => ({ ...m })),
    };
  }

  // Learning budget (section 1A rule 4): first use of a verb class early in a run is capped.
  let harmScale = 1;
  let capped = false;
  const cls = verbClass(p.def);
  if (item.side === 'player') {
    if (s.verbs.classesUsed[cls] === undefined) {
      if (s.tick <= VE.learningBudget.lastTick) {
        capped = true;
        harmScale = VE.learningBudget.severityScale;
        if (tier === 'critical_failure') tier = 'failure';
      }
      s.verbs.classesUsed[cls] = s.tick;
    }
  }

  const { effects, fallback } = outcomeEffects(content, p.def, item.target.kind, tier);
  const direction: 1 | -1 =
    item.side === 'player' ? 1 : performer.beliefs.playerHostility > HOSTILE_ABOVE ? -1 : 1;
  const applied = emitAt(
    ctx,
    forced?.check ?? parent,
    'VerbApplied',
    {
      seq: item.seq,
      verb: p.def.id,
      actor: item.actor,
      executor: p.executor,
      target: targetKey(item.target),
      tier,
      fallback,
      legal: p.legal,
      side: item.side,
      source: item.source,
      planId: item.planId,
      stepId: item.stepId,
      checkId: p.spec.id,
      flavorKey: fallback ? VE.fallback.flavorKey : p.def.flavorKey,
      synergies: p.synergies,
      capped,
      dossierSignals: { ...p.def.dossierSignals },
    },
    [
      item.actor,
      ...(p.executor ? [p.executor] : []),
      ...(leaderOf(s, item.target) ? [leaderOf(s, item.target) as ActorId] : []),
    ],
  );
  if (checkData)
    ctx.emitter.emitFollowUp(applied, 'CheckResolved', checkData, { actors: [p.spec.actor] });

  // Illegal-but-possible: a rule-of-law cost now, more if it is traced (section 6 step 1).
  if (!p.legal && item.side === 'player') {
    const soc = s.nation.society;
    soc.institutionalTrust = clamp(
      soc.institutionalTrust - p.def.legality.trustCost * harmScale,
      0,
      100,
    );
  }

  // Effects in listed order (section 6 step 4), then post-roll synergies.
  const ec: EffectContext = {
    s,
    content,
    verb: p.def,
    item,
    tier,
    doer: p.doer,
    direction,
    harmScale,
    source: applied.id,
    memories: [],
    queued: [],
    notes: [],
  };
  const cur: Current = {
    verb: p.def,
    actor: item.actor,
    side: item.side,
    targetKey: targetKey(item.target),
  };
  for (const e of effects) {
    const r = applyEffect(ec, e);
    ctx.emitter.emitFollowUp(
      applied,
      'EffectApplied',
      { seq: item.seq, effect: r.effect, detail: r.detail },
      { actors: [item.actor] },
    );
  }
  const post = postRollSynergies(s, content, cur, tier);
  for (const syn of [...preRollSynergies(s, content, cur), ...post]) {
    if (syn.effect.addTension) {
      const r = applyEffect(ec, {
        effect: 'addTension',
        who: syn.effect.addTension.who === '$T' ? 'target' : 'targetFaction',
        delta: syn.effect.addTension.delta,
      });
      ctx.emitter.emitFollowUp(
        applied,
        'EffectApplied',
        { seq: item.seq, effect: r.effect, detail: `synergy ${syn.id}: ${r.detail}` },
        { actors: [item.actor] },
      );
    }
    if (syn.effect.plantFlag) {
      const r = applyEffect(ec, {
        effect: 'plantFlag',
        key: syn.effect.plantFlag,
        visible: true,
        strength: 0.5,
        ttl: null,
        halfLife: 8,
      });
      ctx.emitter.emitFollowUp(
        applied,
        'EffectApplied',
        { seq: item.seq, effect: r.effect, detail: `synergy ${syn.id}: ${r.detail}` },
        { actors: [item.actor] },
      );
    }
  }
  for (const u of [
    ...p.unlocks,
    ...post.flatMap((r) => (r.effect.unlock ? [r.effect.unlock] : [])),
  ]) {
    const r = applyEffect(ec, {
      effect: 'plantFlag',
      key: `unlocked:${u}:{target}`,
      visible: true,
      strength: 0.8,
      ttl: 3,
      halfLife: null,
    });
    ctx.emitter.emitFollowUp(
      applied,
      'EffectApplied',
      { seq: item.seq, effect: r.effect, detail: `unlock ${u}` },
      { actors: [item.actor] },
    );
  }
  for (const n of ec.notes)
    ctx.emitter.emitFollowUp(applied, n.kind, n.data as never, { actors: [item.actor] });

  // Exposure and witnesses (section 6 step 5) -> memories, rumors, facts, ripple.
  exposeAndRemember(ctx, applied, item, p, tier, ec);

  // Y3: dirty work done by someone else leaves a complicity record and a secret.
  if (p.executor !== null) recordComplicity(ctx, applied, item, p);

  // History for synergies (section 6) and plans.
  s.verbs.history.push({
    seq: item.seq,
    tick: s.tick,
    verb: p.def.id,
    actor: item.actor,
    side: item.side,
    targetKey: targetKey(item.target),
    tags: [...p.def.tags],
    tier,
    fallback,
    event: applied.id,
    // M9: the true chance, for the post-mortem's "what you did not know".
    p:
      checkData?.p ??
      (forced?.check.kind === 'CheckResolved' ? forced.check.data.p : undefined) ??
      1,
  });
  if (item.side === 'npc') s.actorSys.stats.npcActions += 1;
  // M5: poaching. A successful Reward, Persuade, or Bribe with `poach: true` on a seated
  // member of another party brings them across the floor.
  if (
    item.side === 'player' &&
    item.params['poach'] === true &&
    item.target.kind === 'actor' &&
    (tier === 'success' || tier === 'critical_success') &&
    p.def.tags.some((t) => POACH_TAGS.includes(t))
  )
    poach(s, ctx.content, ctx.emitter, applied, item.target.id);
  // Delegated tasks join the queue (they resolve later in this Resolution).
  const queued: QueuedVerb[] = [];
  for (const q of ec.queued) {
    q.seq = s.verbs.nextSeq++;
    s.verbs.queue.push(q);
    queued.push(q);
  }
  return { item, tier, event: applied, queued };
}

/** Verb tags that can bring a member across the floor (M5 poaching). */
const POACH_TAGS: readonly string[] = ['reward', 'persuade', 'bribe'];

/** Beliefs above this mean an NPC works against the player when it shifts positions. */
const HOSTILE_ABOVE = 50;

function exposeAndRemember(
  ctx: VerbCtx,
  applied: GameEvent,
  item: QueuedVerb,
  p: Prepared,
  tier: OutcomeTier,
  ec: EffectContext,
): void {
  const { state: s, content } = ctx;
  const A = content.actorEngine;
  const ws: Witness[] = witnesses(
    s,
    content,
    { verb: p.def, item, tier, doer: p.doer, bonus: p.exposureBonus },
    p.executor,
  );
  const lead = leaderOf(s, item.target);
  const scale = content.verbEngine.memoryByTier[tier] ?? 1;
  const base = p.def.memory;
  let targetMem: {
    kind: typeof base extends null ? never : NonNullable<typeof base>['kind'];
    magnitude: number;
  } | null = base ? { kind: base.kind, magnitude: base.magnitude * scale * ec.harmScale } : null;
  // A hostile act across a close tie is remembered as a betrayal (section 7).
  const hostile = p.def.tags.includes('hostile') || (base !== null && base.magnitude < 0);
  const betrayal = lead !== null && hostile && hasEdge(s, lead, p.doer, A.betrayal.edges);
  if (betrayal)
    targetMem = {
      kind: 'betrayal',
      magnitude: Math.min(targetMem?.magnitude ?? 0, A.betrayal.magnitude),
    };

  for (const w of ws) {
    ctx.emitter.emitFollowUp(
      applied,
      'WitnessReport',
      {
        seq: item.seq,
        observerType: w.type,
        observer: w.observer,
        outcome: w.outcome,
        attributedTo: w.attributedTo,
        tracedToPlayer: w.tracedToPlayer,
      },
      { actors: w.observer ? [w.observer] : [] },
    );
    if (w.outcome === 'unseen') continue;
    if (w.type === 'press') {
      if (w.outcome === 'rumor')
        spreadRumor(
          ctx,
          applied,
          content.verbEngine.exposure.defaultRumor,
          targetKey(item.target),
          null,
        );
      else {
        const who = w.attributedTo as ActorId;
        plantFlag(
          s.flags,
          {
            key: `exposed:${p.def.id}:${who}`,
            subjects: [who],
            strength: 0.6,
            visible: true,
            ttl: null,
            halfLife: 8,
            source: applied.id,
          },
          s.tick,
          content.tunables.flags.replantGain,
        );
        if (w.tracedToPlayer)
          plantFlag(
            s.flags,
            {
              key: `exposed:${p.def.id}:${s.player.actorId}`,
              subjects: [s.player.actorId],
              strength: 0.6,
              visible: true,
              ttl: null,
              halfLife: 8,
              source: applied.id,
            },
            s.tick,
            content.tunables.flags.replantGain,
          );
        // Traced illegal acts cost legitimacy (section 6 step 1).
        if (!p.legal && (who === s.player.actorId || w.tracedToPlayer)) {
          const soc = s.nation.society;
          const cost = p.def.legality.trustCost * ec.harmScale;
          soc.institutionalTrust = clamp(soc.institutionalTrust - cost, 0, 100);
          soc.approval = clamp(soc.approval - cost / 2, 0, 100);
        }
      }
      continue;
    }
    if (w.outcome !== 'attributed' || w.observer === null) continue;
    const attributed = w.attributedTo as ActorId;
    const others = w.tracedToPlayer ? [attributed, s.player.actorId] : [attributed];
    if (w.type === 'target' && targetMem) {
      for (const o of others)
        addMemoryNote(ctx.emitter, applied, {
          observer: w.observer,
          other: o,
          kind: targetMem.kind,
          magnitude: targetMem.magnitude,
          known: true,
          act: item.seq,
        });
      if (betrayal) {
        s.actorSys.stats.betrayals += 1;
        ctx.emitter.emitFollowUp(
          applied,
          'Betrayal',
          { betrayer: p.doer, betrayed: w.observer, seq: item.seq },
          { actors: [p.doer, w.observer] },
        );
      }
    } else if (targetMem && targetMem.magnitude < 0 && w.type === 'bystanders') {
      for (const o of others)
        addMemoryNote(ctx.emitter, applied, {
          observer: w.observer,
          other: o,
          kind: 'insult',
          magnitude: targetMem.magnitude * BYSTANDER_SHARE,
          known: true,
          act: item.seq,
        });
    }
  }
  // Hitting one node ripples through its ties when exposure is high (section 7).
  const targetSaw = ws.find((w) => w.type === 'target' && w.outcome === 'attributed');
  if (lead !== null && targetMem && targetSaw && p.def.exposure.base > A.ripple.exposureThreshold) {
    for (const h of ripple(s, lead, targetMem.magnitude, content)) {
      if (h.actor === p.doer || h.actor === s.player.actorId) continue;
      addMemoryNote(ctx.emitter, applied, {
        observer: h.actor,
        other: targetSaw.attributedTo as ActorId,
        kind: targetMem.kind,
        magnitude: h.magnitude,
        known: false,
        act: item.seq,
      });
    }
  }
  // The performer remembers what it did (section 7 loop step 6); the player has no memory AI.
  if (item.side === 'npc' && lead !== null && lead !== item.actor && base) {
    const own = base.magnitude < 0 ? 'threat' : 'favorGiven';
    addMemoryNote(ctx.emitter, applied, {
      observer: item.actor,
      other: lead,
      kind: own,
      magnitude: -Math.abs(base.magnitude) * 0.3,
      known: true,
      act: item.seq,
    });
  }
  for (const m of ec.memories) addMemoryNote(ctx.emitter, applied, { ...m, act: item.seq });
}

const BYSTANDER_SHARE = 0.3;

/** Put a rumor into circulation (seen but not attributed). */
export function spreadRumor(
  ctx: VerbCtx,
  parent: GameEvent,
  topic: string,
  subject: string,
  origin: ActorId | null,
): void {
  const s = ctx.state;
  const id = `rumor:${s.actorSys.nextSeq++}`;
  s.info.rumors.push({
    id,
    claim: { topic, subject, value: true },
    origin,
    truth: 'true',
    strength: 0.5,
    credibilityByGroup: {},
    mutation: 0,
    selfFulfilling: null,
    bornTick: s.tick,
    denials: 0,
    originKnown: false,
    mutated: false,
  });
  if (s.info.rumors.length > MAX_RUMORS) s.info.rumors.splice(0, s.info.rumors.length - MAX_RUMORS);
  ctx.emitter.emitFollowUp(
    parent,
    'RumorSpread',
    { rumorId: id, topic, subject },
    { actors: origin ? [origin] : [] },
  );
}

const MAX_RUMORS = 40;

function recordComplicity(ctx: VerbCtx, applied: GameEvent, item: QueuedVerb, p: Prepared): void {
  const s = ctx.state;
  const ex = p.executor as ActorId;
  const X = ctx.content.actorEngine.executor;
  const n = s.actorSys.nextSeq++;
  const secretId = `secret:dirty:${n}` as SecretId;
  s.info.secrets.push({
    id: secretId,
    fact: { topic: 'dirty_act', subject: p.def.id, value: targetKey(item.target) },
    about: [s.player.actorId, ex],
    holders: [ex, s.player.actorId].sort(),
    evidence: 40,
    damage: { approval: 4, trust: 10, legal: 10, foreign: 0 },
    leakPressure: 0,
    expiresTick: null,
    revealedTick: null,
    heldSince: s.tick,
    buriedUntil: null,
    buried: false,
    storyId: null,
  });
  s.actorSys.complicity.push({
    id: `complicity:${n}`,
    executor: ex,
    act: applied.id,
    verb: p.def.id,
    tick: s.tick,
    knowledge: 3,
    guilt: Math.round(
      (p.def.exposure.base * X.guiltPerExposure * (s.actors[ex]?.traits.honesty ?? 50)) / 50,
    ),
    leverageOverPlayer: p.def.exposure.base,
    leverageOfPlayer: 50,
    treatment: 'none',
    secret: secretId,
  });
  addMemoryNote(ctx.emitter, applied, {
    observer: ex,
    other: s.player.actorId,
    kind: 'complicity',
    magnitude: -p.def.exposure.base / 2,
    known: true,
    act: item.seq,
  });
  ctx.emitter.emitFollowUp(
    applied,
    'ComplicityRecorded',
    { complicityId: `complicity:${n}`, executor: ex, verb: p.def.id, secretId },
    { actors: [ex] },
  );
}

/**
 * Contested group (section 6): verbs from both sides on one target. Pressure scores sum by
 * side, one roll decides; the player side gets the tier, the other side its mirror.
 */
export function resolveGroup(
  ctx: VerbCtx,
  parent: GameEvent | null,
  group: readonly QueuedVerb[],
): Resolved[] {
  const { state: s, content } = ctx;
  const C = content.checks;
  const scored = group.map((item) => {
    const p = prepareVerb(s, content, item);
    return { item, P: p ? verbOdds(s, content, p).P : 0 };
  });
  const sum = (side: 'player' | 'npc'): number =>
    scored.filter((x) => x.item.side === side).reduce((n, x) => n + x.P, 0);
  const Pa = sum('player');
  const Pb = sum('npc');
  const P = Pa - Pb;
  const odds = computeOdds(
    0,
    [
      {
        term: 'S',
        source: 'contest',
        label: label('mod.pressure'),
        value: P,
        visibleToPlayer: true,
      },
    ],
    content,
  );
  const tk = targetKey(group[0]?.target ?? { kind: 'public', id: 'public' });
  const forkKey = `t${s.tick}|group|x${tk}|c${s.player.commandSeq}|s${group.map((g) => g.seq).join(',')}`;
  const r = rngStream(s.rng, 'checks').fork(forkKey).next();
  const tierA = tierFor(r, odds.p, content);
  const head = emitAt(
    ctx,
    parent,
    'ContestedGroupResolved',
    { target: tk, members: group.map((g) => g.seq), playerSide: Pa, otherSide: Pb, tier: tierA },
    group.map((g) => g.actor),
  );
  const check = ctx.emitter.emitFollowUp(
    head,
    'CheckResolved',
    {
      checkId: `group:${group.map((g) => g.seq).join(',')}`,
      kind: 'contested_group',
      actor: s.player.actorId,
      target: tk,
      difficultyClass: 'TETH',
      base: 0,
      P,
      p: odds.p,
      r,
      tier: tierA,
      forkKey,
      modifiers: scored.map((x) => ({
        term: 'S',
        source: `verb:${x.item.seq}`,
        label: label(x.item.side === 'player' ? 'mod.yourSide' : 'mod.theirSide', {
          verb: label(`verb.${x.item.verb}.label`),
        }),
        value: x.item.side === 'player' ? x.P : -x.P,
        visibleToPlayer: x.item.side === 'player',
      })),
    },
    { actors: [s.player.actorId] },
  );
  void C;
  const out: Resolved[] = [];
  for (const x of scored) {
    const tier = x.item.side === 'player' ? tierA : MIRROR[tierA];
    const res = resolveOne(ctx, parent, x.item, { tier, check: check as GameEvent });
    if (res) out.push(res);
  }
  return out;
}

/** Is a tier a failure (for Plan B and contingencies)? */
export function isFailure(t: OutcomeTier): boolean {
  return FAILURE_TIERS.includes(t);
}

/** Keep only recent history (synergy windows never exceed `historyCycles`). */
export function pruneHistory(s: WorldState, content: ContentBundle): void {
  const keep = s.tick - content.verbEngine.historyCycles;
  s.verbs.history = s.verbs.history.filter((r) => r.tick >= keep);
}
