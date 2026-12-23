/**
 * Why did that happen? (section 1A test 3, D-143). An event is explained when walking up its
 * `causedBy` chain meets something other than the clock: a command of the player, an act of
 * somebody named, or a cause declared here with its reason. The clock (a phase passed) is where
 * almost every chain ends, so it never counts as a reason: a list that accepted it would find
 * nothing, ever.
 *
 * A kind that hangs on the clock and is not in this list is an unexplained outcome. Before adding
 * one, look for the cause at the place that emits it and pass that along instead.
 */
import type { EventKind, GameEvent } from '../engine/events';

/** Time passing. Explains itself and nothing else. */
export const CLOCK: ReadonlySet<EventKind> = new Set<EventKind>([
  'PhaseAdvanced',
  'CycleStarted',
  'ResolutionStarted',
  'AftermathApplied',
  'EconomyAdvanced',
  'BriefingIssued',
  'ResourcesRefilled',
  'TermEnded',
]);

/** Clock events that open a dispatch, so they have no parent. */
export const CLOCK_ROOTS: ReadonlySet<EventKind> = new Set<EventKind>([
  'PhaseAdvanced',
  'TermEnded',
]);

export type Declared = { reason: string } & (
  | /** It happens every cycle or on a known date. */ { why: 'calendar' }
  /** The event names who chose it, or what it came from. */
  | { why: 'named'; field: string }
  /** Something about the same subject happened before. */
  | { why: 'after'; field: string }
);

export const DECLARED: Readonly<Partial<Record<EventKind, Declared>>> = {
  // The calendar.
  ElectionHeld: { why: 'calendar', reason: 'elections have a date on the calendar' },
  PresidentialElectionHeld: { why: 'calendar', reason: 'so do presidential ones' },
  FrontPagePrinted: { why: 'calendar', reason: 'the papers come out every cycle' },
  AdviceIssued: { why: 'calendar', reason: 'advisers write every cycle' },
  AdviceReviewed: { why: 'calendar', reason: 'advisers compare their advice with what you did' },
  CentralBankDecision: { why: 'calendar', reason: 'the bank sets its rate every cycle' },
  IntelReported: { why: 'named', field: 'topic', reason: 'a report on a topic, every briefing' },
  FlagExpired: { why: 'named', field: 'key', reason: 'a memory of something faded' },
  ObservationFaded: { why: 'named', field: 'target', reason: 'you have not looked for a while' },

  // Somebody decided.
  VerbApplied: { why: 'named', field: 'actor', reason: 'an actor did it' },
  ActorIntent: { why: 'named', field: 'actor', reason: 'an actor chose it' },
  GoalAdopted: { why: 'named', field: 'actor', reason: 'an actor wants something new' },
  PlotStarted: { why: 'named', field: 'actor', reason: 'an actor began a plot' },
  NationActed: { why: 'named', field: 'nation', reason: 'another government did it' },
  SpeechGiven: { why: 'named', field: 'speaker', reason: 'a member spoke in the debate' },
  AmendmentProposed: { why: 'named', field: 'by', reason: 'a member proposed it' },
  MotionTabled: { why: 'named', field: 'tabledBy', reason: 'a party tabled it' },
  SanctionsImposed: { why: 'named', field: 'by', reason: 'a government imposed them' },
  SanctionsLifted: { why: 'named', field: 'by', reason: 'a government lifted them' },
  SummitOpened: { why: 'named', field: 'nation', reason: 'a government asked for talks' },
  LadderMoved: { why: 'named', field: 'party', reason: 'a partner has a grievance, by size' },
  SecretLeaked: { why: 'named', field: 'by', reason: 'somebody let it out' },
  CoalitionPartnerLeft: { why: 'named', field: 'reason', reason: 'it says why they left' },
  MinistersResigned: { why: 'named', field: 'party', reason: 'a partner pulled its ministers' },
  PlayerFolded: { why: 'named', field: 'to', reason: 'you gave way to them in a standoff' },
  FavorBroken: { why: 'named', field: 'owedBy', reason: 'somebody did not repay a favour' },
  Betrayal: { why: 'named', field: 'betrayer', reason: 'somebody turned' },
  Witnessed: { why: 'named', field: 'other', reason: 'somebody saw what another did' },

  ModeChanged: { why: 'named', field: 'actor', reason: 'an actor changed their approach' },
  PartySplit: { why: 'named', field: 'leader', reason: 'somebody led part of a party out' },
  PartiesMerged: { why: 'named', field: 'from', reason: 'a party joined another' },
  MemberCrossed: { why: 'named', field: 'reason', reason: 'it says why they crossed' },
  DissolutionWarned: { why: 'named', field: 'president', reason: 'the president threatened it' },
  AssemblyDissolved: { why: 'named', field: 'president', reason: 'the president did it' },
  SecretClauseLeaked: { why: 'named', field: 'clause', reason: 'a secret side deal came out' },
  TreatyBroken: { why: 'named', field: 'by', reason: 'a government walked away' },
  PactTriggered: { why: 'named', field: 'aggressor', reason: 'an attack on a partner' },
  PactHonoured: { why: 'named', field: 'nation', reason: 'a partner came to help' },
  PactAbandoned: { why: 'named', field: 'nation', reason: 'a partner did not' },
  ObligationIncurred: { why: 'named', field: 'aggressor', reason: 'an attack on your partner' },

  // The event carries its cause.
  DebtSpiralWarning: { why: 'calendar', reason: 'it states the debt and the yield behind it' },
  RolloverShortfall: { why: 'calendar', reason: 'so does a failed auction' },
  Overreaction: { why: 'named', field: 'reportId', reason: 'somebody believed a report' },
  SproutFired: { why: 'named', field: 'breakdown', reason: 'its odds are listed by source' },
  SystemicEvent: { why: 'named', field: 'source', reason: 'it says what set it off' },
  WorldShock: { why: 'named', field: 'cause', reason: 'it says what set it off' },
  ShockStarted: { why: 'named', field: 'shockId', reason: 'an outside shock, drawn by chance' },
  NationStatusChanged: { why: 'named', field: 'from', reason: 'another country, by its own state' },
  EscalationChanged: { why: 'named', field: 'nation', reason: 'the ladder with that country' },
  RumorSpread: { why: 'named', field: 'topic', reason: 'talk about something named' },
  ScenarioStarted: { why: 'named', field: 'def', reason: 'its conditions held, after a tripwire' },
  ContestedGroupResolved: { why: 'named', field: 'members', reason: 'the acts it weighs' },
  CoupPlotDetected: { why: 'named', field: 'how', reason: 'it says how the plot was found' },
  CoupRoundResolved: { why: 'named', field: 'site', reason: 'the fight for a place, in a coup' },
  UprisingTipped: { why: 'named', field: 'point', reason: 'the streets passed a known point' },
  StreetsCleared: { why: 'named', field: 'refusedShare', reason: 'who fired and who refused' },
  SpillPledgesMoved: { why: 'named', field: 'move', reason: 'a move in a leadership fight' },
  SpillVoteHeld: { why: 'named', field: 'challenger', reason: 'somebody challenged you' },
  BlocDefection: { why: 'named', field: 'verb', reason: 'an ally refused to join this act' },
  VerbCancelled: { why: 'named', field: 'reason', reason: 'it says why the act fell through' },
  DecisionResolved: { why: 'named', field: 'decisionId', reason: 'silence was the answer' },
  SuccessorTookOffice: { why: 'named', field: 'predecessor', reason: 'the office was empty' },
  LeakTraced: { why: 'named', field: 'verb', reason: 'your own earlier act was traced' },
  ManualNoteAdded: { why: 'named', field: 'id', reason: 'a note on something that happened' },

  // Something earlier, taken further.
  ImpeachmentVoted: { why: 'named', field: 'motionId', reason: 'the sitting it was set for' },
  UpperVoteHeld: { why: 'named', field: 'purpose', reason: 'the other chamber sat on it' },
  Filibustered: { why: 'named', field: 'billId', reason: 'a bill was talked out' },
  ProcurementDelivered: { why: 'named', field: 'item', reason: 'an order arrived' },
  TreatyBreached: { why: 'named', field: 'clause', reason: 'a term of the treaty is not met' },
  TreatyRatified: { why: 'named', field: 'treaty', reason: 'the sitting it was set for' },
  TreatyRejected: { why: 'named', field: 'treaty', reason: 'the same' },
  TreatyInForce: { why: 'named', field: 'treaty', reason: 'its first day came' },
  TreatyExpired: { why: 'named', field: 'treaty', reason: 'its last day came' },
  ObligationHonoured: { why: 'named', field: 'treaty', reason: 'you kept your word in time' },
  ObligationBroken: { why: 'named', field: 'treaty', reason: 'the time to help ran out' },
  ClauseKept: { why: 'named', field: 'clause', reason: 'a term of the agreement came due' },
  ClauseBreached: { why: 'named', field: 'responsible', reason: 'so did this one, unmet' },
  FormationFailed: { why: 'after', field: 'formateur', reason: 'the talks ran out of time' },
  BillStageChanged: { why: 'named', field: 'billId', reason: 'a bill moves on every sitting' },
  VoteHeld: { why: 'named', field: 'record', reason: 'the sitting its motion was set for' },
  LawEnacted: { why: 'after', field: 'billId', reason: 'its bill passed' },
  LawEffect: { why: 'after', field: 'billId', reason: 'a law at work' },
  JudicialRuling: { why: 'after', field: 'billId', reason: 'the court took up a law' },
  ShockEnded: { why: 'after', field: 'shockId', reason: 'the shock ran out' },
  PlotAdvanced: { why: 'after', field: 'plotId', reason: 'a plot goes on' },
  PlotRevealed: { why: 'after', field: 'plotId', reason: 'a plot was found' },
  ScenarioAdvanced: { why: 'after', field: 'scenario', reason: 'a crisis goes on, by listed odds' },
  ScenarioEnded: { why: 'after', field: 'scenario', reason: 'a crisis ended' },
  SummitConcluded: { why: 'after', field: 'summit', reason: 'the talks ran out of time' },
};

/** Fields that name a subject later events can come back to. */
const SUBJECTS = ['billId', 'shockId', 'plotId', 'scenario', 'summit', 'formateur'] as const;

export function subjectsOf(ev: GameEvent): string[] {
  const data = ev.data as Record<string, unknown>;
  const out: string[] = [];
  for (const f of SUBJECTS) if (typeof data[f] === 'string') out.push(`${f}:${data[f]}`);
  // A shock that came from another country is that shock from then on.
  if (ev.kind === 'WorldShock') out.push(`shockId:${ev.data.shock}`);
  return out;
}

/** Does this kind's declared reason hold for this event? */
export function isDeclared(ev: GameEvent, seen: (subject: string) => boolean): boolean {
  const rule = DECLARED[ev.kind];
  if (!rule) return false;
  if (rule.why === 'calendar') return true;
  const value = (ev.data as Record<string, unknown>)[rule.field];
  if (rule.why === 'after') return typeof value === 'string' && seen(`${rule.field}:${value}`);
  if (typeof value === 'number') return true;
  if (Array.isArray(value)) return value.length > 0;
  return typeof value === 'string' ? value !== '' : typeof value === 'object' && value !== null;
}
