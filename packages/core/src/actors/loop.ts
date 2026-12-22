/**
 * The actor loop (section 7), run in Aftermath for every active actor in sorted ActorId order:
 *   1. perceive (memory arrives through `Witnessed` events; actors never read hidden state)
 *   2. update beliefs about the player
 *   3. score goals; take the top goal whose preconditions hold
 *   4. choose an action from the same verb set the player has, filtered by role:
 *      utility = expectedGain * successChance - cost - riskOfExposure * exposurePenalty + noise
 *      (low competence picks randomly among the top choices); active counters (section 16) add
 *      their verbs to the options of the observer's own people, with a capped utility bonus
 *   5. act: the choice is queued and resolves through the same pipeline in the next Resolution
 *   6. remember: the pipeline writes memories when it resolves
 */
import type { ContentBundle } from '@mandate/content/schema';
import {
  counterVerbsFor,
  noteFired,
  npcBonus,
  npcBonusCap,
  type CounterTerm,
} from '../dossier/counters';
import { clamp } from '../math';
import { rngStream } from '../rng';
import type { ActorId, FactionId, PartyId } from '../state/ids';
import type { Actor, Goal, GoalKind, QueuedVerb, TargetRef, WorldState } from '../state/types';
import type { GameEvent } from '../engine/events';
import { neighbors } from './graph';
import { emitAt, prepareVerb, queueVerb, verbDef, verbOdds, type VerbCtx } from '../verbs/pipeline';
import { targetExists, targetKey } from '../verbs/targets';

/** Add or strengthen a goal, keeping at most `maxLive` (strongest first). */
export function adoptGoal(actor: Actor, goal: Goal, content: ContentBundle): boolean {
  const same = actor.goals.find((g) => g.kind === goal.kind && g.target === goal.target);
  if (same) {
    same.weight = Math.max(same.weight, goal.weight);
    same.deadline = goal.deadline ?? same.deadline;
    return false;
  }
  actor.goals.push(goal);
  actor.goals.sort(
    (a, b) => b.weight - a.weight || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0),
  );
  actor.goals = actor.goals.slice(0, content.actorEngine.goals.maxLive);
  return actor.goals.includes(goal);
}

const round2 = (x: number): number => Math.round(x * 100) / 100;

/** Does a goal's precondition hold now? */
function goalLive(s: WorldState, a: Actor, g: Goal): boolean {
  if (g.deadline !== null && s.tick > g.deadline) return false;
  if (g.target !== null && g.target.startsWith('act:')) {
    const t = s.actors[g.target as ActorId];
    if (!t || !t.alive || t.status === 'dead') return false;
  }
  switch (g.kind) {
    case 'keepOffice':
      return a.office !== null;
    case 'gainOffice':
      return a.office === null || a.traits.ambition >= 70;
    default:
      return true;
  }
}

function opposition(s: WorldState): PartyId[] {
  return (Object.keys(s.parties).sort() as PartyId[]).filter((p) => !s.parties[p]?.inGovernment);
}

/** Candidate targets for a goal (small, deterministic, never hidden state the actor lacks). */
function goalTargets(s: WorldState, a: Actor, g: Goal): TargetRef[] {
  const player: TargetRef = { kind: 'actor', id: s.player.actorId };
  const asActor = (id: string | null): TargetRef[] =>
    id !== null && s.actors[id as ActorId]?.alive && id !== a.id
      ? [{ kind: 'actor', id: id as ActorId }]
      : [];
  const rivals = neighbors(s, a.id, ['rival']).map((n) => n.id);
  switch (g.kind) {
    case 'avengeSlight':
    case 'removeRival':
      return g.target !== null ? asActor(g.target) : rivals.slice(0, 2).flatMap((r) => asActor(r));
    case 'gainOffice': {
      const holders = Object.values(s.institutions.offices)
        .filter(
          (o) =>
            o.institution === 'executive' &&
            o.holder !== null &&
            o.holder !== a.id &&
            o.holder !== s.player.actorId,
        )
        .map((o) => o.holder as ActorId)
        .sort()
        .slice(0, 2);
      return [player, ...holders.flatMap((h) => asActor(h))];
    }
    case 'keepOffice':
    case 'survive':
      return [player, ...rivals.slice(0, 1).flatMap((r) => asActor(r))];
    case 'enrichSelf': {
      const f = (Object.keys(s.factions).sort() as FactionId[]).find(
        (x) => s.factions[x]?.kind === 'oligarchs' || s.factions[x]?.kind === 'business',
      );
      return [...(f ? [{ kind: 'faction', id: f } as TargetRef] : []), player];
    }
    case 'passPolicy':
    case 'blockPolicy': {
      const bills = s.laws.pipeline.slice(0, 1).map((b): TargetRef => ({ kind: 'bill', id: b.id }));
      const parties = opposition(s)
        .slice(0, 1)
        .map((p): TargetRef => ({ kind: 'party', id: p }));
      return [...bills, ...parties, player];
    }
    case 'protectFaction':
      return a.factionId !== null ? [{ kind: 'faction', id: a.factionId }, player] : [player];
    case 'serveForeignPatron':
    case 'seizePower':
      return [player];
    case 'reformSystem': {
      const corrupt = (Object.keys(s.actors).sort() as ActorId[])
        .filter(
          (id) =>
            id !== a.id &&
            s.info.secrets.some((x) => x.revealedTick === null && x.about.includes(id)),
        )
        .slice(0, 2);
      return [...corrupt.flatMap((c) => asActor(c)), { kind: 'institution', id: 'bureaucracy' }];
    }
  }
}

export interface Intent {
  actor: ActorId;
  goal: GoalKind;
  verb: string;
  target: TargetRef;
  utility: number;
  /** Counters whose bonus is in `utility` (M9, section 16). */
  counters?: CounterTerm[];
}

/**
 * Score an actor's options for its top live goal. Pure except for fork draws. The caller may pass
 * a `floor`: an intent below it is of no use, so it may come back as null.
 */
export function chooseIntent(
  s: WorldState,
  content: ContentBundle,
  a: Actor,
  floor = -Infinity,
): Intent | null {
  const A = content.actorEngine;
  const allowed = A.roles[a.role as string];
  if (!allowed || allowed.length === 0) return null;
  const goal = a.goals.find((g) => goalLive(s, a, g));
  if (!goal) return null;
  const goalVerbs = A.goals.actions[goal.kind] ?? [];
  // Counters the actor's party or faction has switched on bring their verbs along.
  const extraVerbs = counterVerbsFor(s, content, a.id).filter((v) => !goalVerbs.includes(v));
  const verbs = [...goalVerbs, ...extraVerbs].filter((v) => allowed.includes(v));
  const targets = goalTargets(s, a, goal).filter((t) => targetExists(s, t));
  const fork = rngStream(s.rng, 'actors').fork(`t${s.tick}|${a.id}`);
  const L = A.loop;
  const options: Intent[] = [];
  // Pruning (D-111): the actor picks among its own top k options, so an option whose best
  // possible utility still rounds below the k-th best so far can never be picked; skip its
  // prepareVerb and verbOdds. The noise is drawn first for every option, as before, so the
  // RNG draws are unchanged and so are all outcomes.
  const k = a.traits.competence < L.lowCompetence ? L.topK : 1;
  const best: number[] = []; // the k best rounded utilities so far, highest first
  const bonusBound = npcBonusCap(s, content) + 1e-4; // npcBonus rounds its capped value to 4 dp
  const { pMin, pMax } = content.checks;
  verbs.forEach((verb, vi) => {
    const def = verbDef(content, verb);
    if (!def) return;
    const extra = extraVerbs.includes(verb);
    const hostile = def.tags.includes('hostile') || def.tags.includes('coercive');
    const fit = 1 - vi * VERB_ORDER_DISCOUNT;
    const gain = goal.weight * L.gainScale * fit;
    const risk =
      (def.exposure.base / 100) * (1 - a.traits.courage / 100) * L.exposurePenalty * L.gainScale;
    const cost = def.cost.capital * L.costPerCapital;
    for (const target of targets) {
      if (extra && !def.targets.includes(target.kind)) continue;
      // Hostile verbs aimed at the player only when the actor is hostile; friendly ones otherwise.
      const isPlayer = target.kind === 'actor' && target.id === s.player.actorId;
      if (isPlayer && hostile !== a.beliefs.playerHostility > 50) continue;
      const noise =
        (fork.next() * 2 - 1) *
        (a.traits.ambition * L.noise.ambition + a.traits.courage * L.noise.courage);
      // With k = 1 the actor's pick is its best option, so the floor prunes the same way. (With
      // k > 1 it picks at random among several, so dropping one could change the pick.)
      const need = Math.max(
        best.length >= k ? (best[k - 1] as number) : -Infinity,
        k === 1 ? floor : -Infinity,
      );
      if (need > -Infinity) {
        const bound = Math.max(gain * pMax, gain * pMin) - cost - risk + noise + bonusBound;
        if (round2(bound + 1e-9) < need) continue;
      }
      const probe: QueuedVerb = {
        seq: -1,
        verb,
        actor: a.id,
        target,
        params: {},
        priority: def.priority,
        queuedTick: s.tick,
        source: 'npc',
        side: 'npc',
        planId: null,
        stepId: null,
        checkAdjust: [],
        capitalSpent: 0,
        causedBy: null,
      };
      const prep = prepareVerb(s, content, probe);
      if (!prep) continue; // only for an unknown verb, already filtered out above
      const p = verbOdds(s, content, prep).p;
      const adapt = npcBonus(s, content, a.id, verb, target);
      const utility = round2(gain * p - cost - risk + noise + adapt.bonus);
      options.push({
        actor: a.id,
        goal: goal.kind,
        verb,
        target,
        utility,
        ...(adapt.terms.length > 0 ? { counters: adapt.terms } : {}),
      });
      if (best.length < k || utility > (best[best.length - 1] as number)) {
        best.push(utility);
        best.sort((x, y) => y - x);
        if (best.length > k) best.pop();
      }
    }
  });
  if (options.length === 0) return null;
  options.sort(
    (x, y) =>
      y.utility - x.utility ||
      (x.verb < y.verb ? -1 : x.verb > y.verb ? 1 : 0) ||
      (targetKey(x.target) < targetKey(y.target) ? -1 : 1),
  );
  const top =
    a.traits.competence < L.lowCompetence ? options.slice(0, L.topK) : options.slice(0, 1);
  const pick = top[Math.floor(fork.next() * top.length)] ?? top[0];
  return pick && pick.utility >= L.minUtility ? pick : null;
}

const VERB_ORDER_DISCOUNT = 0.15;

/** Chance an actor makes a move this cycle: ambitious people act more often. */
function activityChance(a: Actor): number {
  return clamp(ACTIVITY_BASE + a.traits.ambition / ACTIVITY_PER_AMBITION, 0, 1);
}
const ACTIVITY_BASE = 0.25;
const ACTIVITY_PER_AMBITION = 200;

/** Update an actor's beliefs about the player (section 7 step 2). */
export function updateBeliefs(s: WorldState, content: ContentBundle, a: Actor): void {
  const alpha = content.actorEngine.beliefs.alpha;
  const party = s.actors[s.player.actorId]?.partyId;
  const seatShare = party
    ? (s.parties[party]?.seats ?? 0) /
      Math.max(1, s.institutions.legislature.chambers[0]?.size ?? 1)
    : 0;
  const strength = clamp(
    0.6 * s.nation.society.approval + 40 * seatShare + 0.2 * s.derived.legitimacy,
    0,
    100,
  );
  const r = a.relations[s.player.actorId];
  const hostility = r
    ? clamp(50 + r.resentment - (r.trust - 50) - (a.partyId === party ? 15 : 0), 0, 100)
    : a.beliefs.playerHostility;
  a.beliefs.playerStrength = round2(
    a.beliefs.playerStrength + alpha * (strength - a.beliefs.playerStrength),
  );
  a.beliefs.playerHonesty = round2(
    a.beliefs.playerHonesty + alpha * (s.derived.cred - a.beliefs.playerHonesty),
  );
  a.beliefs.playerHostility = round2(
    a.beliefs.playerHostility + alpha * (hostility - a.beliefs.playerHostility),
  );
}

/** Goal triggers re-checked each Aftermath: deadlines, coup opportunity, scandal (section 7). */
export function refreshGoals(
  s: WorldState,
  content: ContentBundle,
  a: Actor,
  emit: (g: Goal) => void,
): void {
  const G = content.actorEngine.goals;
  a.goals = a.goals.filter((g) => g.deadline === null || s.tick <= g.deadline);
  if (s.derived.cri >= G.coupCri && a.traits.ambition >= G.coupAmbition && a.role === 'general') {
    const g: Goal = {
      kind: 'seizePower',
      target: null,
      weight: round2(a.traits.ambition / 100),
      hidden: true,
      deadline: null,
    };
    if (adoptGoal(a, g, content)) emit(g);
  }
  const scandal = s.flags.byKey[`scandal:${a.id}`];
  if (scandal !== undefined && s.flags.byId[scandal]?.visible) {
    const g: Goal = {
      kind: 'survive',
      target: null,
      weight: 0.9,
      hidden: false,
      deadline: s.tick + G.avengeDeadline,
    };
    if (adoptGoal(a, g, content)) emit(g);
  }
  if (a.office !== null && !a.goals.some((g) => g.kind === 'keepOffice')) {
    const g: Goal = {
      kind: 'keepOffice',
      target: null,
      weight: round2(clamp(0.4 + a.traits.ambition / 250, 0, 1)),
      hidden: false,
      deadline: null,
    };
    if (adoptGoal(a, g, content)) emit(g);
  }
}

/**
 * Run the loop for every active NPC: beliefs, goals, and one queued action for the most
 * motivated (at most `maxActionsPerCycle` per cycle, highest utility first).
 */
export function runActorLoop(ctx: VerbCtx, parent: GameEvent): void {
  const { state: s, content } = ctx;
  const intents: Intent[] = [];
  // Only the best `maxActs` intents act; once that many are in, the weakest of them is the floor.
  const maxActs = content.actorEngine.loop.maxActionsPerCycle;
  const leading: number[] = [];
  for (const id of Object.keys(s.actors).sort() as ActorId[]) {
    const a = s.actors[id];
    if (!a || id === s.player.actorId || !a.alive || a.status !== 'active') continue;
    updateBeliefs(s, content, a);
    refreshGoals(s, content, a, (g) =>
      ctx.emitter.emitFollowUp(
        parent,
        'GoalAdopted',
        { actor: a.id, goal: g.kind, target: g.target, weight: g.weight },
        { actors: [a.id] },
      ),
    );
    const gate = rngStream(s.rng, 'actors').fork(`t${s.tick}|gate|${a.id}`).next();
    if (gate >= activityChance(a)) continue;
    const intent = chooseIntent(s, content, a, leading[maxActs - 1]);
    if (!intent) continue;
    intents.push(intent);
    leading.push(intent.utility);
    leading.sort((x, y) => y - x);
    if (leading.length > maxActs) leading.pop();
  }
  intents.sort((x, y) => y.utility - x.utility || (x.actor < y.actor ? -1 : 1));
  for (const it of intents.slice(0, maxActs)) {
    const r = queueVerb(ctx, {
      verb: it.verb,
      actor: it.actor,
      target: it.target,
      params: {},
      source: 'npc',
      side: 'npc',
    });
    if (!r.ok) continue;
    for (const c of it.counters ?? [])
      noteFired(s, content, {
        tick: s.tick,
        counter: c.counter,
        channel: 'npcAction',
        detail: `${it.actor}|${it.verb}`,
        value: c.value,
      });
    emitAt(
      ctx,
      parent,
      'ActorIntent',
      {
        actor: it.actor,
        goal: it.goal,
        verb: it.verb,
        target: targetKey(it.target),
        utility: it.utility,
      },
      [it.actor],
    );
  }
}
