/**
 * Term Cycle state machine (section 3):
 * Briefing -> Agenda -> Negotiation -> Resolution -> Aftermath -> (Election ->) Briefing,
 * with GameOver reachable on hard fail or end of run.
 *
 * Entering a phase runs that phase's engine work. M1 implements resource refill, agenda,
 * flag decay and purge, term boundaries, and a placeholder election; systems from later
 * milestones plug into the marked hooks.
 */
import { defaultEventDecisions, generatorUpkeep } from '../flags/generator';
import { militaryUpkeep } from '../military/operations';
import { foreignUpkeep } from '../foreign';
import { counterintelReports, institutionUpkeep } from '../military/institution';
import { scenarioUpkeep } from '../scenarios';
import { sproutUpkeep } from '../flags/sprouts';
import { budgetUpkeep, sunsetUpkeep } from '../law/special';
import { lawUpkeep } from '../law';
import { formationUpkeep } from '../coalition/government';
import type { ContentBundle } from '@mandate/content/schema';
import { economyCycle } from '../economy';
import { decayFlags, plantFlag, purgeFlags } from '../flags';
import {
  electionDue,
  holdElection,
  maybeTableOpposition,
  processResolution,
  type PolEvent,
} from '../politics/procedure';
import type { GameOverRecord, Phase, WorldState } from '../state/types';
import type { Emitter } from './bus';
import { issueAdvice, maybeStartLongCon, reviewAdvice } from '../actors/advisors';
import { decayObservation, issueReports } from '../info';
import { rumorUpkeep, seedRumors } from '../info/rumors';
import { pressUpkeep } from '../info/press';
import { leakUpkeep } from '../info/secrets';
import { manualUpkeep } from '../info/knowledge';
import { dossierUpkeep } from '../dossier';
import { closeRun } from '../dossier/legend';
import { baitUpkeep } from '../dossier/baits';
import { quotaUpkeep } from '../difficulty/quotas';
import { successorUpkeep } from '../difficulty/successors';
import { refuseUltimatums, tensionUpkeep } from '../difficulty/tension';
import { baselessRumor } from '../difficulty/tiers';
import { runActorLoop } from '../actors/loop';
import { actorUpkeep, advancePlots } from '../actors/upkeep';
import { evaluateContingencies } from '../plans';
import { coalitionUpkeep } from '../coalition/compliance';
import { fragmentationUpkeep } from '../coalition/fragmentation';
import { pruneHistory } from '../verbs/pipeline';
import { afterPolitics, runVerbResolution } from './resolution';
import type { GameEvent } from './events';

export const PHASE_ORDER: readonly Phase[] = [
  'Briefing',
  'Agenda',
  'Negotiation',
  'Resolution',
  'Aftermath',
];

export interface PhaseContext {
  state: WorldState;
  content: ContentBundle;
  emitter: Emitter;
  /** Draw economic shocks at Briefing (engine option; tests disable it for steady-state runs). */
  shocks: boolean;
  /**
   * Observer sandbox (test and soak harness only): hard fails and the run limit do not end
   * the run, so NPC-only simulations can run past an election loss (M4 gate).
   */
  sandbox: boolean;
}

/** 1-based term number for a tick. */
export function termOf(tick: number, cyclesPerTerm: number): number {
  return Math.floor((tick - 1) / cyclesPerTerm) + 1;
}

/** 1-based cycle within its term. */
export function cycleInTerm(tick: number, cyclesPerTerm: number): number {
  return ((tick - 1) % cyclesPerTerm) + 1;
}

function syncDerivedCapital(s: WorldState): void {
  s.player.capital = s.player.capitals.public + s.player.capitals.elite;
  s.player.capitalCap = s.player.capitalCaps.public + s.player.capitalCaps.elite;
}

/** Briefing: advance the cycle, refill Attention and capital income, issue reports. */
function enterBriefing(ctx: PhaseContext, cause: GameEvent): void {
  const { state: s, content, emitter } = ctx;
  const tun = content.tunables;
  emitter.emitFollowUp(cause, 'CycleStarted', {
    term: s.politics.term,
    cycleInTerm: electoralCycle(s),
  });

  s.player.attention = s.player.attentionMax;
  s.player.agenda = [];
  const gained: Record<string, number> = {};
  for (const k of ['public', 'elite', 'donor', 'military', 'foreign'] as const) {
    const before = s.player.capitals[k];
    const after = Math.min(s.player.capitalCaps[k], before + tun.player.incomePerCycle[k]);
    s.player.capitals[k] = after;
    gained[k] = after - before;
  }
  syncDerivedCapital(s);
  emitter.emitFollowUp(cause, 'ResourcesRefilled', {
    attention: s.player.attention,
    capitalsGained: gained,
  });
  // M5: laws take effect first (section 11 update order: scheduled policy effects lead).
  for (const ev of [
    ...budgetUpkeep(s, content),
    ...sunsetUpkeep(s, content),
    ...lawUpkeep(s, content),
  ])
    emitter.emitFollowUp(cause, ev.kind, ev.data as never, { actors: [s.player.actorId] });
  // Economy v1 (M2): monthly sub-steps, central bank, bonds, shocks, derived indices.
  const econEvents = economyCycle(s, content, { shocks: ctx.shocks });
  // M6: the systemic event generator draws from the fresh state (section 15).
  generatorUpkeep(s, content, emitter, cause);
  // M9: a bait may be set for a habit someone believes in; armed traps spring (section 16).
  baitUpkeep(s, content, emitter, cause);
  const econRoot = emitter.emitFollowUp(cause, 'EconomyAdvanced', {
    substeps: tun.engine.economySubsteps,
  });
  for (const ev of econEvents) {
    const e = emitter.emitFollowUp(econRoot, ev.kind, ev.data as never, { actors: [s.nation.id] });
    if (ev.kind === 'RolloverShortfall') {
      // A failed auction is public; the Bank Run and Debt Spiral scenario (M6) reads this flag.
      plantFlag(
        s.flags,
        {
          key: 'rollover:shortfall',
          subjects: [s.nation.id],
          strength: 1,
          visible: true,
          ttl: null,
          halfLife: 8,
          source: e.id,
        },
        s.tick,
        tun.flags.replantGain,
      );
    }
  }
  // M4: synergy history window; advisors read the fresh numbers and give advice.
  pruneHistory(s, content);
  issueAdvice(ctx, cause);
  // M8: intel sources file this cycle's reports (section 14).
  const reports =
    issueReports(s, content, emitter, cause) +
    // M10 slice 2: counterintelligence finds plotters, and paranoia names the innocent.
    counterintelReports(s, content, emitter, cause);
  seedRumors(s, content, emitter, cause);
  // M9: the tier's rumor false-rate: now and then a rumor with nothing behind it (section 17).
  baselessRumor(s, content, emitter, cause);
  emitter.emitFollowUp(cause, 'BriefingIssued', { reports });
}

/** Aftermath: long-tail effects, flag decay and purge, actor memory, world AI (later milestones). */
function enterAftermath(ctx: PhaseContext, cause: GameEvent): void {
  const { state: s, content, emitter } = ctx;
  const decaying = Object.keys(s.flags.byId).length;
  decayFlags(s.flags);
  for (const f of purgeFlags(s.flags, s.tick, content.tunables.flags.purgeBelowStrength)) {
    emitter.emitFollowUp(cause, 'FlagExpired', { flagId: f.id, key: f.key });
  }
  // M10 slice 4: the world update loop: economies, shocks, contagion, the nations' goal
  // engines, sanctions, relations, fogged world events (section 13).
  foreignUpkeep(s, content, emitter, cause);
  // M10: the escalation ladder, its costs, war casualties, and war weariness (section 12).
  militaryUpkeep(s, content, emitter, cause);
  // M10 slice 2: deliveries, what the forces cost, the drivers of discontent, paranoia.
  institutionUpkeep(s, content, emitter, cause);
  // M9: tension meters (section 17): neglect, demands, grievances, and the lines they cross.
  tensionUpkeep(s, content, emitter, cause);
  // M9: offices lost to permanent losses are refilled by successors (section 17).
  successorUpkeep(s, content, emitter, cause);
  // M4: actors remember, forget, plot, judge their advice, and decide what to do next cycle.
  actorUpkeep(ctx, cause);
  advancePlots(ctx, cause);
  reviewAdvice(ctx, cause);
  maybeStartLongCon(ctx, cause);
  runActorLoop(ctx, cause);
  evaluateContingencies(ctx, cause);
  // M5: coalition clauses are tested, secrets leak, partners climb or leave the ladder.
  formationUpkeep(s, content, emitter, cause);
  coalitionUpkeep(s, content, emitter, cause);
  fragmentationUpkeep(s, content, emitter, cause);
  // M8: rumors spread, fade, drift, and may make themselves true (section 14).
  rumorUpkeep(s, content, emitter, cause);
  // M6: the butterfly system. Planted flags sprout into events (section 15).
  sproutUpkeep(s, content, emitter, cause);
  // M6: scenarios start, warn, and move; an ending may end the run.
  const sc = scenarioUpkeep(s, content, emitter, cause);
  if (sc.removed && !ctx.sandbox) {
    enterGameOver(ctx, sc.removed, sc.event ?? cause);
    return;
  }
  // M8: holders may leak what they hold (section 14); leaks make the papers this cycle.
  leakUpkeep(s, content, emitter, cause);
  // M8: the papers print what this cycle was about; blocs read their papers (section 14, Y5).
  pressUpkeep(s, content, emitter, cause);
  // M8: the Field Manual notes what you witnessed this cycle (section 17).
  manualUpkeep(s, content, emitter, cause);
  // M9: the world's views of you fade a little; pattern memory decays; counters switch on and
  // off by what each observer now believes (section 16).
  dossierUpkeep(s, content, emitter, cause);
  // M8: what you have not refreshed goes stale (section 14).
  decayObservation(s, content, emitter, cause);
  // M9: at a term's end its quotas are judged and the punishment ladder climbs (section 17).
  emitPolitics(ctx, cause, quotaUpkeep(s, content, emitter, cause).politics);
  // Opposition behaviour (M3): table no-confidence when the government looks weak.
  emitPolitics(ctx, cause, maybeTableOpposition(s, content));
  emitter.emitFollowUp(cause, 'AftermathApplied', { flagsDecayed: decaying });
}

/** Cycles since the last election (1-based), for display and events. */
export function electoralCycle(s: WorldState): number {
  return s.tick - (s.politics.lastElectionTick ?? 0);
}

function emitPolitics(
  ctx: PhaseContext,
  cause: GameEvent,
  events: readonly PolEvent[],
): GameEvent | null {
  let last: GameEvent | null = null;
  // The vote or the election that the later steps in this batch follow from.
  let decided: GameEvent | null = null;
  for (const ev of events) {
    const parent = CONSEQUENCES.has(ev.kind) ? (decided ?? cause) : cause;
    last = ctx.emitter.emitFollowUp(parent, ev.kind, ev.data as never, {
      actors: [ctx.state.player.actorId],
    }) as GameEvent;
    if (DECIDES.has(ev.kind)) decided = last;
  }
  return last;
}

/** Procedure returns its events in order, without links: which of them decide something... */
const DECIDES: ReadonlySet<PolEvent['kind']> = new Set<PolEvent['kind']>([
  'VoteHeld',
  'ImpeachmentVoted',
  'ElectionHeld',
  'PresidentialElectionHeld',
  'AssemblyDissolved',
  'UpperVoteHeld',
  'GovernmentFell',
]);
/** ...and which only follow from that (D-143). */
const CONSEQUENCES: ReadonlySet<PolEvent['kind']> = new Set<PolEvent['kind']>([
  'GovernmentFell',
  'GovernmentFormed',
  'FormationStarted',
  'SnapElectionCalled',
]);

/** Length of a full run in cycles (run.terms x cyclesPerTerm). */
export function runLength(content: ContentBundle): number {
  return content.tunables.run.terms * content.tunables.engine.cyclesPerTerm;
}

/**
 * Hard-fail checks not tied to a specific event. Elections and confidence votes end the run
 * directly (M3); coups and assassinations arrive with M6/M10.
 */
export function checkHardFail(_s: WorldState): GameOverRecord['cause'] | null {
  return null;
}

/** Transition into GameOver. */
export function enterGameOver(
  ctx: PhaseContext,
  cause: GameOverRecord['cause'],
  parent: GameEvent | null,
): void {
  const { state: s, emitter } = ctx;
  s.phase = 'GameOver';
  const ev = parent
    ? emitter.emitFollowUp(parent, 'GameOver', { cause })
    : emitter.emit('GameOver', { cause }, { actors: [s.player.actorId] });
  s.gameOver = { tick: s.tick, cause, terminalEvent: ev.id };
  // M9: knowledge persists across runs (section 17); the legend is this run's habits.
  closeRun(s);
}

/** Compute the next phase from the current one (pure). */
export function nextPhase(s: WorldState, content: ContentBundle): Phase {
  switch (s.phase) {
    case 'Briefing':
      return 'Agenda';
    case 'Agenda':
      return 'Negotiation';
    case 'Negotiation':
      return 'Resolution';
    case 'Resolution':
      return 'Aftermath';
    case 'Aftermath':
      return electionDue(s) && s.tick < runLength(content) ? 'Election' : 'Briefing';
    case 'Election':
      return 'Briefing';
    case 'GameOver':
      return 'GameOver';
  }
}

/** Apply one AdvancePhase. Caller has validated that advancing is legal. */
export function advancePhase(ctx: PhaseContext): void {
  const { state: s, content, emitter } = ctx;
  const from = s.phase;
  const to = nextPhase(s, content);

  if (from === 'Aftermath' && s.tick >= runLength(content) && !ctx.sandbox) {
    const ended = emitter.emit(
      'TermEnded',
      { term: s.politics.term },
      { actors: [s.player.actorId] },
    );
    enterGameOver(ctx, 'termLimit', ended);
    return;
  }
  if (from === 'Aftermath' && to === 'Election') {
    emitter.emit('TermEnded', { term: s.politics.term }, { actors: [s.player.actorId] });
  }

  const leavingCycle = to === 'Briefing';
  if (leavingCycle) s.tick += 1;
  s.phase = to;
  const ev = emitter.emit('PhaseAdvanced', { from, to }, { actors: [s.player.actorId] });

  switch (to) {
    case 'Briefing':
      enterBriefing(ctx, ev);
      break;
    case 'Resolution': {
      // M6: event decisions left unanswered take their first option (doing nothing is a choice).
      defaultEventDecisions(s, content, emitter, ev);
      // M9: an ultimatum left unanswered is refused (section 17).
      refuseUltimatums(s, content, emitter, ev, false);
      // M4: queued verbs, plan steps, contested groups; then votes and bills (M3).
      emitter.emitFollowUp(ev, 'ResolutionStarted', { queued: s.verbs.queue.length });
      runVerbResolution(ctx, ev);
      const r = processResolution(s, content);
      const last = emitPolitics(ctx, ev, r.events);
      if (r.removed && !ctx.sandbox) {
        enterGameOver(ctx, r.removed, last ?? ev);
        return;
      }
      afterPolitics(ctx, ev);
      break;
    }
    case 'Aftermath':
      enterAftermath(ctx, ev);
      break;
    case 'Election': {
      const r = holdElection(s, content);
      const last = emitPolitics(ctx, ev, r.events);
      if (r.removed && !ctx.sandbox) {
        enterGameOver(ctx, r.removed, last ?? ev);
        return;
      }
      break;
    }
    default:
      break;
  }

  const fail = checkHardFail(s);
  if (fail !== null && !ctx.sandbox) enterGameOver(ctx, fail, ev);
}
