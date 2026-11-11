/**
 * Bots (section 20). M1 ships Random; Heuristic Competent, Habitual, and Oracle arrive with
 * the systems they exercise (M4-M9). Bots read the FoggedView (Oracle alone may read truth).
 */
import {
  brand,
  detachedStream,
  type Command,
  type DecisionId,
  type FoggedView,
  type RngStream,
  type VerbId,
} from '@mandate/core';

export interface Bot {
  readonly name: string;
  /** Choose the next command given what the player can see. */
  choose(view: FoggedView): Command;
}

/** Probability the random bot sets an agenda when it is in the Agenda phase. */
const RANDOM_AGENDA_CHANCE = 0.7;
/** Probability the random bot tries a verb in each Agenda and Negotiation phase (M4). */
const RANDOM_VERB_CHANCE = 0.6;

/** Uniformly random legal play. Deterministic for a given seed. */
export function randomBot(seed: number): Bot {
  const rng: RngStream = detachedStream(seed, 'bot.random');
  let agendaDoneForTick = -1;
  const verbTriesForTick = new Map<string, true>();
  return {
    name: 'random',
    choose(view: FoggedView): Command {
      const decision = view.pendingDecisions[0];
      if (decision && decision.options.length > 0) {
        return {
          t: 'ResolveDecision',
          decisionId: brand<DecisionId>(decision.id),
          optionId: rng.pick(decision.options).id,
        };
      }
      // M4: try a random verb on a random legal target now and then (anything goes, FAFO).
      if (
        (view.phase === 'Agenda' || view.phase === 'Negotiation') &&
        verbTriesForTick.get(view.tick + view.phase) === undefined
      ) {
        verbTriesForTick.set(view.tick + view.phase, true);
        const affordable = view.verbs.catalog.filter(
          (v) =>
            v.cost.attention <= view.player.attention &&
            v.cost.capital <= view.player.capital &&
            Object.entries(v.cost.capitals).every(
              ([k, n]) => n <= (view.player.capitals[k as keyof typeof view.player.capitals] ?? 0),
            ),
        );
        if (
          rng.chance(RANDOM_VERB_CHANCE) &&
          affordable.length > 0 &&
          view.verbs.targets.length > 0
        ) {
          const verb = rng.pick(affordable);
          return {
            t: 'ApplyVerb',
            verb: brand<VerbId>(verb.id),
            actor: { kind: 'player' },
            target: rng.pick(view.verbs.targets),
            params: {},
          };
        }
      }
      if (view.phase === 'Agenda' && agendaDoneForTick !== view.tick) {
        agendaDoneForTick = view.tick;
        if (rng.chance(RANDOM_AGENDA_CHANCE) && view.agendaOptions.length > 0) {
          const n = rng.int(view.player.attention + 1);
          const items = rng
            .shuffle(view.agendaOptions)
            .slice(0, n)
            .map((target) => ({ kind: 'focus' as const, target }));
          return { t: 'SetAgenda', items };
        }
      }
      return { t: 'AdvancePhase' };
    },
  };
}

/** Never acts: only advances phases (NPC-only simulations, the M4 gate). */
export function passiveBot(): Bot {
  return { name: 'passive', choose: () => ({ t: 'AdvancePhase' }) };
}

export function makeBot(name: string, seed: number): Bot {
  switch (name) {
    case 'random':
      return randomBot(seed);
    case 'passive':
      return passiveBot();
    default:
      throw new Error(`unknown bot "${name}" (ships: random, passive)`);
  }
}
