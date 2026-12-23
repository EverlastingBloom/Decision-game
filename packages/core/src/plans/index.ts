/**
 * Multi-step plans (section 6). A plan chains verbs; it pays Attention once per step group
 * (once per cycle in which it has steps to run) instead of per verb, and reserves its capital
 * up front, in exchange for rigidity:
 * - steps resolve inside the normal Resolution ordering;
 * - contingencies are evaluated after every resolution step and fire at most once per cycle,
 *   at a capital discount and no Attention, with a rigidity penalty on their checks;
 * - Plan B tokens retry a failed step once without paying Attention;
 * - abort conditions cancel the remaining steps and refund half the unspent capital.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { CommandError, Plan, PlanStep } from '../engine/commands';
import type { GameEvent } from '../engine/events';
import type { ActorId } from '../state/ids';
import type {
  ActivePlan,
  ConditionAst,
  OutcomeTier,
  PlanStepState,
  QueuedVerb,
  WorldState,
} from '../state/types';
import { emitAt, isFailure, queueVerb, verbDef, type VerbCtx } from '../verbs/pipeline';
import { targetExists, targetKey } from '../verbs/targets';
import { ConditionError, evaluate, parseCondition, type CondEnv } from './condition';
import { label } from '../text';

export * from './condition';

const err = (message: string): CommandError[] => [{ code: 'PlanInvalid', message }];

function parseAll(src: readonly string[]): ConditionAst[] {
  return src.map((x) => parseCondition(x));
}

/** May `actor` carry out a plan step for the player? The leader, or their cabinet and party. */
function canAct(s: WorldState, actor: ActorId): boolean {
  const a = s.actors[actor];
  if (!a || a.status !== 'active') return false;
  if (actor === s.player.actorId) return true;
  const myParty = s.actors[s.player.actorId]?.partyId ?? null;
  const office = a.office ? s.institutions.offices[a.office] : undefined;
  return (myParty !== null && a.partyId === myParty) || office?.institution === 'executive';
}

function stepState(s: WorldState, st: PlanStep): PlanStepState {
  const requiresSrc = [...(st.requires ?? [])];
  return {
    id: st.id,
    verb: st.verb,
    actor: st.actor.kind === 'player' ? { kind: 'player' } : { kind: 'actor', id: st.actor.id },
    target: { ...st.target } as PlanStepState['target'],
    params: { ...(st.params ?? {}) },
    after: [...(st.after ?? [])],
    delayCycles: Math.max(0, Math.floor(st.delayCycles ?? 0)),
    requires: parseAll(requiresSrc),
    requiresSrc,
    planB: st.planB === true,
    status: 'pending',
    outcome: null,
    resolvedTick: null,
    retried: false,
  };
  void s;
}

/** Validate and commit a plan: reserve its capital; Attention is paid per step group. */
export function commitPlan(ctx: VerbCtx, plan: Plan, parent: GameEvent | null): CommandError[] {
  const { state: s, content } = ctx;
  const P = content.verbEngine.plans;
  const active = s.plans.active.filter((p) => p.status === 'active');
  if (active.length >= P.maxActive) return err(`at most ${P.maxActive} plans can run at once`);
  if (plan.steps.length === 0) return err('a plan needs at least one step');
  const allSteps = [...plan.steps, ...plan.contingencies.flatMap((c) => c.then)];
  if (allSteps.length > P.maxSteps) return err(`a plan holds at most ${P.maxSteps} steps`);
  const ids = new Set<string>();
  for (const st of allSteps) {
    if (ids.has(st.id)) return err(`duplicate step id "${st.id}"`);
    ids.add(st.id);
    if (!verbDef(content, st.verb)) return err(`step ${st.id}: unknown verb "${st.verb}"`);
    if (!targetExists(s, st.target))
      return err(`step ${st.id}: unknown target ${targetKey(st.target)}`);
    const who = st.actor.kind === 'player' ? s.player.actorId : st.actor.id;
    if (!canAct(s, who)) return err(`step ${st.id}: ${who} does not take orders from you`);
  }
  const mainIds = new Set(plan.steps.map((x) => x.id));
  for (const st of plan.steps)
    for (const a of st.after ?? [])
      if (!mainIds.has(a)) return err(`step ${st.id}: "after" names unknown step "${a}"`);
  // No cycles in `after` (depth-first over the main steps).
  const state = new Map<string, number>();
  const byId = new Map(plan.steps.map((x) => [x.id, x]));
  const cyclic = (id: string): boolean => {
    if (state.get(id) === 1) return true;
    if (state.get(id) === 2) return false;
    state.set(id, 1);
    for (const a of byId.get(id)?.after ?? []) if (cyclic(a)) return true;
    state.set(id, 2);
    return false;
  };
  for (const st of plan.steps)
    if (cyclic(st.id)) return err(`steps form a cycle through "${st.id}"`);
  const budgetAttention = Math.max(0, Math.floor(plan.budget.attention));
  const budgetCapital = Math.max(0, plan.budget.capital);
  if (budgetAttention < 1) return err('a plan needs an Attention budget of at least 1');
  if (budgetCapital > s.player.capitals.public + s.player.capitals.elite + 1e-9)
    return err(`not enough capital to reserve ${budgetCapital}`);
  let steps: PlanStepState[];
  let contingencies: ActivePlan['contingencies'];
  let abort: ConditionAst[];
  try {
    steps = plan.steps.map((st) => stepState(s, st));
    contingencies = plan.contingencies.map((c, i) => ({
      id: `c${i}`,
      when: parseCondition(c.when),
      whenSrc: c.when,
      then: c.then.map((st) => stepState(s, st)),
      priority: c.priority,
      firedTicks: [],
    }));
    abort = parseAll(plan.abort);
  } catch (e) {
    if (e instanceof ConditionError) return err(`condition: ${e.message} at ${e.position}`);
    throw e;
  }
  // Reserve capital (public first, then elite).
  const fromPublic = Math.min(s.player.capitals.public, budgetCapital);
  s.player.capitals.public -= fromPublic;
  s.player.capitals.elite -= budgetCapital - fromPublic;
  s.player.capital = s.player.capitals.public + s.player.capitals.elite;
  const id = `plan:${s.plans.nextSeq++}`;
  const ap: ActivePlan = {
    id,
    name: plan.name,
    steps,
    contingencies,
    abort,
    abortSrc: [...plan.abort],
    budget: { attention: budgetAttention, capital: budgetCapital },
    capitalLeft: budgetCapital,
    attentionSpent: 0,
    committedTick: s.tick,
    status: 'active',
    lastPaidTick: null,
  };
  s.plans.active.push(ap);
  emitAt(
    ctx,
    parent,
    'PlanCommitted',
    { planId: id, name: plan.name, steps: steps.length, contingencies: contingencies.length },
    [s.player.actorId],
  );
  return [];
}

function env(ctx: VerbCtx, plan: ActivePlan | null): CondEnv {
  return { state: ctx.state, events: ctx.emitter.all(), plan };
}

function performer(s: WorldState, st: PlanStepState): ActorId {
  return st.actor.kind === 'player' ? s.player.actorId : st.actor.id;
}

const RESOLVED = new Set(['done', 'failed', 'skipped']);

/** Finish or abort plans whose work is over. */
function closePlan(
  ctx: VerbCtx,
  plan: ActivePlan,
  parent: GameEvent | null,
  abortReason: string | null,
): void {
  const s = ctx.state;
  const P = ctx.content.verbEngine.plans;
  const refund = abortReason === null ? plan.capitalLeft : plan.capitalLeft * P.abortRefund;
  // Refunds land in public capital first, never above caps.
  const room = s.player.capitalCaps.public - s.player.capitals.public;
  const toPublic = Math.min(room, refund);
  s.player.capitals.public += toPublic;
  s.player.capitals.elite = Math.min(
    s.player.capitalCaps.elite,
    s.player.capitals.elite + (refund - toPublic),
  );
  s.player.capital = s.player.capitals.public + s.player.capitals.elite;
  plan.capitalLeft = 0;
  plan.status = abortReason === null ? 'done' : 'aborted';
  for (const st of plan.steps) if (st.status === 'pending') st.status = 'skipped';
  s.verbs.queue = s.verbs.queue.filter((q) => q.planId !== plan.id || q.source === 'contingency');
  s.plans.active = s.plans.active.filter((p) => p.id !== plan.id);
  s.plans.finished.push(plan);
  if (s.plans.finished.length > MAX_FINISHED)
    s.plans.finished.splice(0, s.plans.finished.length - MAX_FINISHED);
  if (abortReason === null)
    emitAt(ctx, parent, 'PlanFinished', { planId: plan.id }, [s.player.actorId]);
  else
    emitAt(
      ctx,
      parent,
      'PlanAborted',
      { planId: plan.id, refund: Math.round(refund * 100) / 100, reason: abortReason },
      [s.player.actorId],
    );
}

const MAX_FINISHED = 5;

/**
 * Queue every plan step that is ready now (dependencies resolved, delay elapsed, requirements
 * hold). Each cycle with ready steps costs the plan one Attention (a step group); free retries
 * (Plan B) cost none. Steps whose requirements fail when they come due are skipped.
 */
export function schedulePlans(ctx: VerbCtx, parent: GameEvent | null): void {
  const s = ctx.state;
  for (const plan of [...s.plans.active].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (plan.status !== 'active') continue;
    const e = env(ctx, plan);
    const aborted = plan.abort.findIndex((c) => evaluate(c, e));
    if (aborted >= 0) {
      closePlan(ctx, plan, parent, plan.abortSrc[aborted] ?? 'abort');
      continue;
    }
    const ready: PlanStepState[] = [];
    for (const st of plan.steps) {
      if (st.status !== 'pending') continue;
      const deps = st.after.map((a) => plan.steps.find((x) => x.id === a));
      if (deps.some((d) => !d || !RESOLVED.has(d.status))) continue;
      const since = Math.max(
        plan.committedTick,
        ...deps.map((d) => d?.resolvedTick ?? plan.committedTick),
      );
      if (s.tick < since + st.delayCycles) continue;
      if (!st.requires.every((c) => evaluate(c, e))) {
        st.status = 'skipped';
        continue;
      }
      ready.push(st);
    }
    const paying = ready.some((st) => !st.retried);
    if (ready.length > 0 && paying && plan.lastPaidTick !== s.tick) {
      if (s.player.attention < 1 || plan.attentionSpent >= plan.budget.attention) continue;
      s.player.attention -= 1;
      plan.attentionSpent += 1;
      plan.lastPaidTick = s.tick;
    }
    for (const st of ready) {
      const budget = { left: plan.capitalLeft };
      const r = queueVerb(ctx, {
        verb: st.verb,
        actor: performer(s, st),
        target: st.target,
        params: st.params,
        source: 'plan',
        side: 'player',
        planId: plan.id,
        stepId: st.id,
        payAttention: false,
        fromBudget: budget,
      });
      if (!r.ok) {
        st.status = 'failed';
        st.resolvedTick = s.tick;
        continue;
      }
      plan.capitalLeft = budget.left;
      st.status = 'queued';
      emitAt(
        ctx,
        parent,
        'PlanStepQueued',
        { planId: plan.id, stepId: st.id, seq: r.item.seq, contingency: null },
        [s.player.actorId],
      );
    }
    if (plan.steps.every((st) => RESOLVED.has(st.status))) closePlan(ctx, plan, parent, null);
  }
}

/** Record a resolved plan step; spend a Plan B token on a failed step that allows it. */
export function onStepResolved(
  ctx: VerbCtx,
  item: QueuedVerb,
  tier: OutcomeTier,
  parent: GameEvent | null,
): void {
  const s = ctx.state;
  if (item.planId === null || item.stepId === null) return;
  const plan = s.plans.active.find((p) => p.id === item.planId);
  const st = plan?.steps.find((x) => x.id === item.stepId);
  if (!plan || !st) return;
  st.outcome = tier;
  st.resolvedTick = s.tick;
  st.status = isFailure(tier) ? 'failed' : 'done';
  emitAt(ctx, parent, 'PlanStepResolved', { planId: plan.id, stepId: st.id, tier }, [
    s.player.actorId,
  ]);
  if (st.status === 'failed' && st.planB && !st.retried && s.player.planBTokens > 0) {
    s.player.planBTokens -= 1;
    st.retried = true;
    st.status = 'pending';
    st.resolvedTick = null;
    emitAt(
      ctx,
      parent,
      'PlanBUsed',
      { planId: plan.id, stepId: st.id, tokensLeft: s.player.planBTokens },
      [s.player.actorId],
    );
  }
}

/**
 * Evaluate contingencies against everything that happened so far this cycle. A matching one
 * fires once per cycle: its steps queue at the capital discount, with no Attention, carrying
 * the rigidity penalty (decided before the facts).
 */
export function evaluateContingencies(ctx: VerbCtx, parent: GameEvent | null): QueuedVerb[] {
  const { state: s, content } = ctx;
  const P = content.verbEngine.plans;
  const queued: QueuedVerb[] = [];
  for (const plan of [...s.plans.active].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (plan.status !== 'active') continue;
    const e = env(ctx, plan);
    const order = [...plan.contingencies].sort(
      (a, b) => b.priority - a.priority || (a.id < b.id ? -1 : 1),
    );
    for (const c of order) {
      if (c.firedTicks.includes(s.tick) || !evaluate(c.when, e)) continue;
      c.firedTicks.push(s.tick);
      const fired = emitAt(
        ctx,
        parent,
        'ContingencyFired',
        { planId: plan.id, contingencyId: c.id, when: c.whenSrc },
        [s.player.actorId],
      );
      for (const st of c.then) {
        const budget = { left: plan.capitalLeft };
        const fromPlan =
          (verbDef(content, st.verb)?.cost.capital ?? 0) * P.contingencyCapitalDiscount <=
          plan.capitalLeft;
        const r = queueVerb(ctx, {
          verb: st.verb,
          actor: performer(s, st),
          target: st.target,
          params: st.params,
          source: 'contingency',
          side: 'player',
          planId: plan.id,
          stepId: null,
          payAttention: false,
          capitalScale: P.contingencyCapitalDiscount,
          ...(fromPlan ? { fromBudget: budget } : {}),
          checkAdjust: [
            {
              source: 'plan:rigidity',
              label: label('mod.rigid'),
              value: -P.rigidityPenalty,
            },
          ],
          causedBy: fired.id,
        });
        if (!r.ok) continue;
        if (fromPlan) plan.capitalLeft = budget.left;
        queued.push(r.item);
        emitAt(
          ctx,
          fired,
          'PlanStepQueued',
          { planId: plan.id, stepId: st.id, seq: r.item.seq, contingency: c.id },
          [s.player.actorId],
        );
      }
    }
  }
  return queued;
}

/** Content used by plans (re-exported for tools). */
export type { ContentBundle };
