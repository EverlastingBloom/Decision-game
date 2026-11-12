/**
 * M4 world seeding, shared by the generator and the v3 -> v4 migration: relations recomputed
 * from the edge table, rivalry goals, secrets for the corrupt and the foreign-funded, informal
 * influence (Y9), and the empty verb, plan, and actor-system state.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { clamp } from '../math';
import { rngStream } from '../rng';
import type { ActorId, SecretId } from '../state/ids';
import type { ActorSystemState, PlanState, VerbState, WorldState } from '../state/types';
import { neighbors } from './graph';
import { adoptGoal } from './loop';
import { recomputeAll, zeroFields } from './memory';

export function emptyVerbState(): VerbState {
  return { queue: [], history: [], nextSeq: 0, leverage: {}, classesUsed: {}, probes: [] };
}
export function emptyPlanState(): PlanState {
  return { active: [], finished: [], nextSeq: 0 };
}
export function emptyActorSys(): ActorSystemState {
  return {
    plots: [],
    advice: [],
    complicity: [],
    nextSeq: 0,
    stats: { offscreen: 0, betrayals: 0, npcActions: 0 },
  };
}

/** Ambition at or above this turns a rivalry into a goal to remove the rival. */
const RIVAL_GOAL_AMBITION = 50;

export function seedActors(s: WorldState, content: ContentBundle): void {
  const ids = Object.keys(s.actors).sort() as ActorId[];
  const me = s.player.actorId;
  const myParty = s.actors[me]?.partyId ?? null;
  for (const id of ids) {
    const a = s.actors[id];
    if (!a) continue;
    for (const other of Object.keys(a.relations).sort()) {
      const r = a.relations[other as ActorId];
      if (r) r.offsets ??= zeroFields();
    }
    recomputeAll(s, a, content);
    a.mode ??= { kind: 'normal' };
    a.scars ??= [];
    a.comeback ??= null;
    a.gatekeeper ??= false;
    a.ignoredAdvice ??= 0;
    a.informalInfluence = Math.round(
      clamp(
        a.powerBase * INFLUENCE_PER_POWER +
          (myParty !== null && a.partyId === myParty ? INFLUENCE_PARTY_BONUS : 0),
        0,
        100,
      ),
    );
    // Rivalries become goals for the ambitious (section 7 goal generation).
    if (id !== me && a.traits.ambition >= RIVAL_GOAL_AMBITION) {
      const rival = neighbors(s, id, ['rival']).find((n) => n.id !== me);
      if (rival)
        adoptGoal(
          a,
          {
            kind: 'removeRival',
            target: rival.id,
            weight: Math.round((a.traits.ambition / 100) * 0.8 * 100) / 100,
            hidden: true,
            deadline: null,
          },
          content,
        );
    }
  }
  // Secrets (section 14 shape): what the corrupt and the foreign-funded have to hide.
  const X = content.actorEngine.secrets;
  const r = rngStream(s.rng, 'secrets');
  for (const id of ids) {
    const a = s.actors[id];
    if (!a || id === me) continue;
    const kinds: string[] = [];
    if (a.traits.corruption >= X.corruptionAbove) kinds.push('graft');
    if (a.traits.foreignInfluence >= X.foreignAbove) kinds.push('foreign_money');
    for (const kind of kinds) {
      const secretId = `secret:${kind}:${id}` as SecretId;
      if (s.info.secrets.some((x) => x.id === secretId)) continue;
      const evidence = Math.round(X.evidence[0] + (X.evidence[1] - X.evidence[0]) * r.next());
      s.info.secrets.push({
        id: secretId,
        fact: { topic: kind, subject: id, value: true },
        about: [id],
        holders: [id],
        evidence,
        damage: {
          approval: 2,
          trust: Math.round(evidence / 4),
          legal: Math.round(evidence / 5),
          foreign: kind === 'foreign_money' ? 10 : 0,
        },
        leakPressure: 0,
        expiresTick: null,
        revealedTick: null,
        heldSince: s.tick,
        buriedUntil: null,
        buried: false,
        storyId: null,
      });
      const fear = a.fears.find((f) => f.kind === 'exposure' && f.linkedSecret === null);
      if (fear) fear.linkedSecret = secretId;
    }
  }
}

const INFLUENCE_PER_POWER = 0.5;
const INFLUENCE_PARTY_BONUS = 15;
