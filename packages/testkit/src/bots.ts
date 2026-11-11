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
} from '@mandate/core';

export interface Bot {
  readonly name: string;
  /** Choose the next command given what the player can see. */
  choose(view: FoggedView): Command;
}

/** Probability the random bot sets an agenda when it is in the Agenda phase. */
const RANDOM_AGENDA_CHANCE = 0.7;

/** Uniformly random legal play. Deterministic for a given seed. */
export function randomBot(seed: number): Bot {
  const rng: RngStream = detachedStream(seed, 'bot.random');
  let agendaDoneForTick = -1;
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

export function makeBot(name: string, seed: number): Bot {
  switch (name) {
    case 'random':
      return randomBot(seed);
    default:
      throw new Error(`unknown bot "${name}" (M1 ships: random)`);
  }
}
