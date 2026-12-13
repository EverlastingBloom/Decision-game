/**
 * Verb resolution driver (section 6, "Contested resolution order"). In Resolution, plan steps
 * that are due join the queue; the queue is sorted by (priority desc, queuedTick asc, actorId
 * asc); verbs from both sides aimed at one target resolve as a single contested group; after
 * every step, plan bookkeeping runs and contingencies are evaluated.
 */
import type { GameEvent } from './events';
import { evaluateContingencies, onStepResolved, schedulePlans } from '../plans';
import {
  compareQueued,
  resolveGroup,
  resolveOne,
  type Resolved,
  type VerbCtx,
} from '../verbs/pipeline';
import { targetKey } from '../verbs/targets';
import { overreactionAfterVerb } from '../info';
import { attributionAfterVerb } from '../info/secrets';
import { recordNotebook } from '../info/knowledge';
import { dossierAfterVerb } from '../dossier';
import { tensionAfterVerb } from '../difficulty/tension';
import { foreignAfterVerb } from '../foreign';

/** Guard against runaway delegation chains within one Resolution. */
const MAX_RESOLUTIONS = 200;

function afterResolved(ctx: VerbCtx, parent: GameEvent, resolved: readonly Resolved[]): void {
  for (const r of resolved) {
    onStepResolved(ctx, r.item, r.tier, parent);
    overreactionAfterVerb(ctx.state, ctx.content, r.item, ctx.emitter, parent);
    attributionAfterVerb(ctx.state, ctx.content, r.item, r.tier, ctx.emitter, parent);
    recordNotebook(ctx.state, ctx.content, r.item, r.tier);
    dossierAfterVerb(ctx.state, ctx.content, r.item, ctx.emitter.all(), r.tier);
    tensionAfterVerb(ctx.state, ctx.content, r.item, r.tier);
    // M10 slice 4: nations read the player's visible acts toward them (section 13).
    foreignAfterVerb(ctx.state, ctx.content, r.item, r.tier, ctx.emitter, parent);
  }
  if (resolved.some((r) => r.item.planId !== null)) schedulePlans(ctx, parent);
  evaluateContingencies(ctx, parent);
}

/** Resolve everything queued (and anything queued along the way). */
export function drainQueue(ctx: VerbCtx, parent: GameEvent): void {
  const s = ctx.state;
  let n = 0;
  while (s.verbs.queue.length > 0 && n++ < MAX_RESOLUTIONS) {
    s.verbs.queue.sort(compareQueued);
    const head = s.verbs.queue[0];
    if (!head) break;
    const key = targetKey(head.target);
    const same = s.verbs.queue.filter((q) => targetKey(q.target) === key);
    const contested = same.length > 1 && new Set(same.map((q) => q.side)).size > 1;
    let resolved: Resolved[];
    if (contested) {
      s.verbs.queue = s.verbs.queue.filter((q) => targetKey(q.target) !== key);
      resolved = resolveGroup(ctx, parent, same);
    } else {
      s.verbs.queue = s.verbs.queue.filter((q) => q !== head);
      const r = resolveOne(ctx, parent, head);
      resolved = r ? [r] : [];
    }
    afterResolved(ctx, parent, resolved);
  }
  // Anything left over (a runaway chain) is dropped rather than carried forever.
  s.verbs.queue = [];
}

/** Resolution phase, verb part: schedule plan steps, then drain the queue. */
export function runVerbResolution(ctx: VerbCtx, parent: GameEvent): void {
  schedulePlans(ctx, parent);
  evaluateContingencies(ctx, parent);
  drainQueue(ctx, parent);
}

/** After votes and bills: contingencies may react (`vote.failed`), and their steps resolve now. */
export function afterPolitics(ctx: VerbCtx, parent: GameEvent): void {
  evaluateContingencies(ctx, parent);
  if (ctx.state.verbs.queue.length > 0) drainQueue(ctx, parent);
}
