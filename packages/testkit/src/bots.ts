/**
 * Bots (section 20). M1 ships Random; Heuristic Competent, Habitual, and Oracle arrive with
 * the systems they exercise (M4-M9). Bots read the FoggedView (Oracle alone may read truth).
 */
import {
  brand,
  detachedStream,
  type Command,
  type DecisionId,
  type BillId,
  type FoggedView,
  type PartyId,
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
/** M5: chance to open talks in a Negotiation phase, and moves per phase at most. */
const RANDOM_TALK_CHANCE = 0.4;
const RANDOM_TALK_MOVES = 3;
/** M5: chance to draft a bill from a random clause in an Agenda phase. */
const RANDOM_DRAFT_CHANCE = 0.25;

/** Uniformly random legal play. Deterministic for a given seed. */
export function randomBot(seed: number): Bot {
  const rng: RngStream = detachedStream(seed, 'bot.random');
  let agendaDoneForTick = -1;
  const verbTriesForTick = new Map<string, true>();
  const talkMoves = new Map<number, number>();
  let lawTriesForTick = -1;
  let speechTick = -1;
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
          const target = rng.pick(view.verbs.targets);
          return {
            t: 'ApplyVerb',
            verb: brand<VerbId>(verb.id),
            actor: { kind: 'player' },
            target,
            // M5: sometimes the aim is to bring a member across the floor.
            params: target.kind === 'actor' && rng.chance(0.2) ? { poach: true } : {},
          };
        }
      }
      // M5: speak in a debate now and then.
      const debate = view.legislature.bills.find((b) => b.status === 'Debate');
      if (
        view.phase === 'Negotiation' &&
        debate &&
        speechTick !== view.tick &&
        view.player.attention >= 1
      ) {
        speechTick = view.tick;
        if (rng.chance(0.4))
          return {
            t: 'Speech',
            billId: brand<BillId>(debate.id),
            tone: rng.pick(['technical', 'emotional', 'partisan', 'conciliatory'] as const),
          };
      }
      // M5: open talks with a party or two, then make a few random moves (anything goes).
      if (view.phase === 'Negotiation' && (talkMoves.get(view.tick) ?? 0) < RANDOM_TALK_MOVES) {
        talkMoves.set(view.tick, (talkMoves.get(view.tick) ?? 0) + 1);
        const open = view.negotiations.find((n) => n.status === 'open');
        if (open && view.player.attention >= 1) {
          const roll = rng.next();
          const party = brand<PartyId>(rng.pick(open.parties));
          if (roll < 0.05)
            return { t: 'Negotiate', session: brand(open.id), offer: { t: 'WalkAway' } };
          if (roll < 0.15)
            return {
              t: 'Negotiate',
              session: brand(open.id),
              offer: { t: 'Bluff', claim: 'We have other options', to: party },
            };
          if (roll < 0.25 && open.lastWord[party]?.move === 'Counter')
            return { t: 'Negotiate', session: brand(open.id), offer: { t: 'Accept', from: party } };
          const issue = rng.pick(open.issues);
          const position =
            issue.kind === 'portfolio'
              ? rng.pick(open.parties)
              : issue.kind === 'budget'
                ? rng.int(41) - 20
                : rng.int(201) - 100;
          return {
            t: 'Negotiate',
            session: brand(open.id),
            offer: {
              issue: issue.id,
              position,
              // M5: a direct offer is sometimes a secret side-deal.
              ...(rng.chance(0.5) ? { to: party, secret: rng.chance(0.3) } : {}),
            },
          };
        }
        const mine = view.parties.find((p) => p.leader === view.player.actorId)?.id;
        const firstSet = view.formation?.options[0]?.filter((p) => p !== mine) ?? [];
        if (!open && view.formation && firstSet.length > 0)
          return { t: 'OpenNegotiation', parties: firstSet as PartyId[], purpose: 'formation' };
        const busy = new Set(
          view.negotiations.filter((n) => n.status === 'open').flatMap((n) => n.parties),
        );
        const free = view.parties.filter((p) => p.id !== mine && !busy.has(p.id) && p.seats > 0);
        if (!open && free.length > 0 && rng.chance(RANDOM_TALK_CHANCE)) {
          const parties = rng
            .shuffle(free)
            .slice(0, 1 + rng.int(2))
            .map((p) => p.id);
          return { t: 'OpenNegotiation', parties, purpose: 'deal' };
        }
      }
      // M5: introduce any draft, and now and then draft a bill from a random clause.
      if (view.phase === 'Agenda' && lawTriesForTick !== view.tick) {
        lawTriesForTick = view.tick;
        for (const bill of view.legislature.bills) {
          const am = bill.amendments.find((a) => a.status === 'proposed');
          if (am)
            return {
              t: 'Amend',
              billId: brand<BillId>(bill.id),
              amendmentId: am.id,
              accept: rng.chance(0.5),
            };
        }
        const draftBill = view.legislature.bills.find((b) => b.status === 'Draft');
        if (draftBill)
          return { t: 'Propose', billId: brand<BillId>(draftBill.id), action: 'introduce' };
        if (rng.chance(RANDOM_DRAFT_CHANCE) && view.laws.catalog.length > 0) {
          const c = rng.pick(view.laws.catalog);
          const params: Record<string, number> = {};
          for (const p of c.params) {
            const steps = Math.floor((p.max - p.min) / p.step);
            params[p.name] = p.min + rng.int(steps + 1) * p.step;
          }
          return { t: 'DraftBill', clauses: [{ def: c.id, params }] };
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
