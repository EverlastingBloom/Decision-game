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
  type TargetRef,
  type RngStream,
  type VerbId,
  type WorldState,
} from '@mandate/core';
import type { ContentBundle } from '@mandate/content/schema';

export interface Bot {
  readonly name: string;
  /**
   * Choose the next command given what the player can see. The true state and the content are
   * passed to every bot, but only the Oracle may read them (section 20: an upper bound, not a
   * player).
   */
  choose(view: FoggedView, truth?: WorldState, content?: ContentBundle): Command;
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

// ---------------------------------------------------------------------------------------------
// M9 slice 7 (section 20): Heuristic Competent, Habitual, and Oracle. One skeleton: answer
// decisions sensibly, form a government after an election, accept counter-offers, then one
// action a cycle chosen by the bot's policy. None drafts laws (a separate skill).
// ---------------------------------------------------------------------------------------------

type Action = { verb: string; target: TargetRef } | null;

interface Policy {
  name: string;
  /** The cycle's action (one), or null to do nothing. */
  act(view: FoggedView, truth: WorldState | undefined): Action;
  /** Factions to put on the agenda (attention), most urgent first. */
  focus(view: FoggedView, truth: WorldState | undefined): TargetRef[];
}

/** A target the view lists (so the command is always one the player could issue). */
function listed(view: FoggedView, kind: string, id?: string): TargetRef | null {
  return (
    view.verbs.targets.find((t) => t.kind === kind && (id === undefined || String(t.id) === id)) ??
    null
  );
}

function affordable(view: FoggedView, verb: string): boolean {
  const v = view.verbs.catalog.find((x) => x.id === verb);
  if (!v) return false;
  return (
    v.cost.attention <= view.player.attention &&
    v.cost.capital <= view.player.capital &&
    Object.entries(v.cost.capitals).every(
      ([k, n]) => n <= (view.player.capitals[k as keyof typeof view.player.capitals] ?? 0),
    )
  );
}

/** Factions by shown tension, most tense first (unknown counts as middling). */
function tenseFactions(view: FoggedView): { id: string; tension: number }[] {
  return view.factions
    .map((f) => ({ id: String(f.id), tension: f.tension.shown ?? UNKNOWN_TENSION }))
    .sort((a, b) => b.tension - a.tension || (a.id < b.id ? -1 : 1));
}
const UNKNOWN_TENSION = 35;
/** Tension at which the competent bot goes to see a faction. */
const TEND_FACTION_AT = 45;
/** Approval under which the competent bot speaks to the public. */
const COURT_PUBLIC_BELOW = 50;
/** Talk moves per Negotiation phase. */
const TALK_MOVES = 4;

function strategicBot(policy: Policy): Bot {
  let agendaTick = -1;
  let actedTick = -1;
  const talkMoves = new Map<number, number>();
  return {
    name: policy.name,
    choose(view: FoggedView, truth?: WorldState): Command {
      // Decisions: meet an ultimatum when it can be afforded; otherwise the first option
      // (the default, which for a bait is the alternative that does not fit any habit).
      const d = view.pendingDecisions[0];
      if (d && d.options.length > 0) {
        const meet = d.options.find((o) => o.id === 'meet');
        const first = d.options[0];
        const pick = meet && view.player.capitals.elite >= ULTIMATUM_COST ? meet : first;
        if (pick)
          return { t: 'ResolveDecision', decisionId: brand<DecisionId>(d.id), optionId: pick.id };
      }
      // Form a government after an election: talk to the first workable set, accept counters.
      if (view.phase === 'Negotiation' && (talkMoves.get(view.tick) ?? 0) < TALK_MOVES) {
        const open = view.negotiations.find((n) => n.status === 'open');
        if (open) {
          talkMoves.set(view.tick, (talkMoves.get(view.tick) ?? 0) + 1);
          const counter = open.parties.find((p) => open.lastWord[p]?.move === 'Counter');
          if (counter)
            return {
              t: 'Negotiate',
              session: brand(open.id),
              offer: { t: 'Accept', from: brand<PartyId>(counter) },
            };
          const issue = open.issues[0];
          if (issue)
            return {
              t: 'Negotiate',
              session: brand(open.id),
              offer: {
                issue: issue.id,
                position: issue.kind === 'portfolio' ? (open.parties[0] as string) : 0,
              },
            };
        }
        const mine = view.parties.find((p) => p.leader === view.player.actorId)?.id;
        const firstSet = view.formation?.options[0]?.filter((p) => p !== mine) ?? [];
        if (!open && view.formation && firstSet.length > 0) {
          talkMoves.set(view.tick, (talkMoves.get(view.tick) ?? 0) + 1);
          return { t: 'OpenNegotiation', parties: firstSet as PartyId[], purpose: 'formation' };
        }
      }
      if (view.phase === 'Agenda' && actedTick !== view.tick) {
        actedTick = view.tick;
        const a = policy.act(view, truth);
        if (a && affordable(view, a.verb))
          return {
            t: 'ApplyVerb',
            verb: brand<VerbId>(a.verb),
            actor: { kind: 'player' },
            target: a.target,
            params: {},
          };
      }
      if (view.phase === 'Agenda' && agendaTick !== view.tick) {
        agendaTick = view.tick;
        const items = policy
          .focus(view, truth)
          .slice(0, Math.max(0, view.player.attention - 1))
          .map((target) => ({ kind: 'focus' as const, target }));
        if (items.length > 0) return { t: 'SetAgenda', items };
      }
      return { t: 'AdvancePhase' };
    },
  };
}
/** Elite capital the bots keep for meeting an ultimatum (content: tension.ultimatum.meetCost). */
const ULTIMATUM_COST = 6;

/** Heuristic Competent: reads the fogged view, tends tense factions and the public, varies. */
export function competentBot(seed: number): Bot {
  const rng = detachedStream(seed, 'bot.competent');
  let turn = 0;
  return strategicBot({
    name: 'competent',
    act(view) {
      turn += 1;
      const worst = tenseFactions(view)[0];
      const approval = view.nation.telemetry['society.approval']?.shown ?? 50;
      // A tense faction first: meet it (summon), or pay it (reward), alternating.
      if (worst && worst.tension >= TEND_FACTION_AT) {
        const t = listed(view, 'faction', worst.id);
        if (t) return { verb: turn % 2 === 0 ? 'reward' : 'summon', target: t };
      }
      // Then the public, by whichever means it has not used lately (no habit to read).
      const pub = listed(view, 'public');
      if (pub && approval < COURT_PUBLIC_BELOW)
        return { verb: rng.pick(['persuade', 'declare', 'poll']), target: pub };
      // Otherwise a partner or the most tense faction, kept warm.
      const partner = view.parties.find((p) => p.inGovernment && p.leader !== view.player.actorId);
      const pt = partner ? listed(view, 'party', String(partner.id)) : null;
      if (pt && rng.chance(0.5)) return { verb: rng.pick(['reward', 'negotiate']), target: pt };
      const ft = worst ? listed(view, 'faction', worst.id) : null;
      return ft ? { verb: 'summon', target: ft } : null;
    },
    focus(view) {
      return tenseFactions(view)
        .slice(0, 2)
        .flatMap((f) => {
          const t = listed(view, 'faction', f.id);
          return t ? [t] : [];
        });
    },
  });
}

/** Habitual: one style, every cycle (default force: deploy to a region). */
export function habitualBot(seed: number, style = 'force'): Bot {
  void seed;
  // Each style: its signature move, then a fallback in the same style when that cannot be paid.
  // Force has none: it waits until it can pay for the next deployment. Income (D-138) buys one
  // about every second cycle. It used to arrest someone in every other cycle instead, which is
  // not a style but the jailing of the whole cast, and it lost every first election.
  const styles: Record<string, { verb: string; kind: string }[]> = {
    force: [{ verb: 'deploy', kind: 'region' }],
    dirty: [
      { verb: 'bribe', kind: 'faction' },
      { verb: 'pressure', kind: 'faction' },
    ],
    speed: [{ verb: 'legislate', kind: 'public' }],
    spending: [{ verb: 'reward', kind: 'faction' }],
  };
  const moves = styles[style] ?? styles['force'] ?? [];
  return strategicBot({
    name: `habitual:${style}`,
    act(view) {
      for (const m of moves) {
        // Never at yourself: the first other person, party, or place the view lists.
        const t =
          view.verbs.targets.find(
            (x) => x.kind === m.kind && String(x.id) !== String(view.player.actorId),
          ) ?? null;
        if (t && affordable(view, m.verb)) return { verb: m.verb, target: t };
      }
      return null;
    },
    focus: () => [],
  });
}

/** Oracle: the competent policy, but reading the true state (an upper bound, section 20). */
export function oracleBot(seed: number): Bot {
  const rng = detachedStream(seed, 'bot.oracle');
  let turn = 0;
  const trueTense = (truth: WorldState): { id: string; tension: number }[] =>
    Object.keys(truth.tension)
      .sort()
      .map((id) => ({ id, tension: truth.tension[id as keyof typeof truth.tension]?.value ?? 0 }))
      .sort((a, b) => b.tension - a.tension || (a.id < b.id ? -1 : 1));
  return strategicBot({
    name: 'oracle',
    act(view, truth) {
      if (!truth) return null;
      turn += 1;
      const worst = trueTense(truth)[0];
      if (worst && worst.tension >= TEND_FACTION_AT) {
        const t = listed(view, 'faction', worst.id);
        if (t) return { verb: turn % 2 === 0 ? 'reward' : 'summon', target: t };
      }
      const pub = listed(view, 'public');
      // It knows the true approval, and when the next election is.
      const toElection = view.legislature.nextElectionTick - view.tick;
      if (pub && (truth.nation.society.approval < COURT_PUBLIC_BELOW + 5 || toElection <= 4))
        return { verb: rng.pick(['persuade', 'declare']), target: pub };
      const partner = view.parties.find((p) => p.inGovernment && p.leader !== view.player.actorId);
      const pt = partner ? listed(view, 'party', String(partner.id)) : null;
      if (pt) return { verb: rng.pick(['reward', 'negotiate']), target: pt };
      return pub ? { verb: 'persuade', target: pub } : null;
    },
    focus(view, truth) {
      if (!truth) return [];
      return trueTense(truth)
        .slice(0, 2)
        .flatMap((f) => {
          const t = listed(view, 'faction', f.id);
          return t ? [t] : [];
        });
    },
  });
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
    case 'competent':
      return competentBot(seed);
    case 'oracle':
      return oracleBot(seed);
    default:
      if (name === 'habitual' || name.startsWith('habitual:'))
        return habitualBot(seed, name.split(':')[1] ?? 'force');
      throw new Error(
        `unknown bot "${name}" (ships: random, passive, competent, habitual[:style], oracle)`,
      );
  }
}
