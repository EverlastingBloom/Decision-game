/**
 * Typed, immutable game events (section 3). Every event carries `causedBy`, which forms the
 * causal graph used by the Post-Mortem (section 15).
 */
import type { ActorId, EventId, FactionId, NationId, PartyId, Tick } from '../state/ids';
import type { AgendaItem, Phase, VoteRecord } from '../state/types';
import type { RollCallEntry } from '../politics/whip';

export interface EventDataMap {
  PhaseAdvanced: { from: Phase; to: Phase };
  CycleStarted: { term: number; cycleInTerm: number };
  ResourcesRefilled: { attention: number; capitalsGained: Record<string, number> };
  BriefingIssued: { reports: number };
  /** M8 (section 14): intel. Truth is never in the payload. */
  IntelReported: { reportId: string; topic: string; subject: string };
  ReportVerified: { reportId: string; checkId: string; agree: boolean };
  ObservationFaded: { target: string; level: number };
  Overreaction: { reportId: string; verb: string; subject: string };
  RumorFulfilled: { rumorId: string; rule: string; scenario: string };
  RumorAnswered: { rumorId: string; action: string; outcome: string };
  FrontPagePrinted: { stories: number; approvalShift: number };
  PressActionTaken: { outlet: string; action: string };
  /** `by`: who let it out. */
  SecretLeaked: { secretId: string; scandal: boolean; by: string };
  SecretHandled: { secretId: string; action: string };
  LeakTraced: { verb: string };
  HypothesisConfirmed: { id: string };
  ManualNoteAdded: { id: string };
  AgendaSet: { items: AgendaItem[]; attentionSpent: number };
  ResolutionStarted: { queued: number };
  AftermathApplied: { flagsDecayed: number };
  FlagPlanted: {
    flagId: string;
    key: string;
    strength: number;
    visible: boolean;
    created: boolean;
  };
  FlagExpired: { flagId: string; key: string };
  TermEnded: { term: number };
  ElectionHeld: {
    term: number;
    snap: boolean;
    votes: Record<string, number>;
    seats: Record<string, number>;
    turnout: number;
  };
  // M3: politics
  MotionTabled: {
    motionId: string;
    motionKind: string;
    tabledBy: string;
    voteTick: number;
    successor: string[];
  };
  VoteHeld: { record: VoteRecord; rollCall: RollCallEntry[] };
  GovernmentFell: { motionId: string; outcome: 'election' | 'formation' | 'successor' };
  GovernmentFormed: { formateur: string; members: string[]; seats: number };
  SnapElectionCalled: { electionTick: number };
  BillStageChanged: { billId: string; from: string; to: string };
  DecisionResolved: { decisionId: string; optionId: string };
  GameOver: { cause: string };
  DebugApplied: { op: string };
  // M2: economy (true values; the client must render through FoggedView, never raw events)
  EconomyAdvanced: { substeps: number };
  ShockStarted: { shockId: string; sign: number; untilTick: number; crisis: boolean };
  ShockEnded: { shockId: string };
  CentralBankDecision: { from: number; to: number; independence: number };
  DebtSpiralWarning: { debtToGdp: number; bondYield: number; nominalGrowth: number };
  RolloverShortfall: { bondYield: number; debtToGdp: number };
  PolicySet: { changes: Record<string, number> };
  // M4: verbs (section 6)
  VerbQueued: { seq: number; verb: string; actor: string; target: string; source: string };
  VerbApplied: {
    seq: number;
    verb: string;
    actor: string;
    executor: string | null;
    target: string;
    tier: string;
    fallback: boolean;
    legal: boolean;
    side: string;
    source: string;
    planId: string | null;
    stepId: string | null;
    checkId: string;
    flavorKey: string | null;
    synergies: string[];
    /** Learning budget applied (section 1A rule 4). */
    capped: boolean;
    dossierSignals: Record<string, number>;
  };
  VerbCancelled: { seq: number; verb: string; reason: string };
  EffectApplied: { seq: number; effect: string; detail: string };
  ContestedGroupResolved: {
    target: string;
    members: number[];
    playerSide: number;
    otherSide: number;
    tier: string;
  };
  WitnessReport: {
    seq: number;
    observerType: string;
    observer: string | null;
    outcome: string;
    attributedTo: string | null;
    tracedToPlayer: boolean;
  };
  Witnessed: {
    observer: string;
    other: string;
    kind: string;
    magnitude: number;
    known: boolean;
    act: number;
  };
  Betrayal: { betrayer: string; betrayed: string; seq: number };
  RumorSpread: { rumorId: string; topic: string; subject: string };
  SecretRevealed: { secretId: string; to: string; public: boolean };
  ProbeReported: { verb: string; target: string; measure: string; lo: number; hi: number };
  ScenarioRequested: { scenario: string; target: string };
  FavorChanged: { owedBy: string; owedTo: string; weight: number; change: string };
  OfficeChanged: { actor: string; office: string; change: string };
  StatusChanged: { actor: string; from: string; to: string; office?: string | null };
  Deployed: { target: string; unrest: number };
  // M10: the operations layer (section 12)
  MissionResolved: {
    mission: string;
    target: string;
    branch: string;
    commander: string | null;
    tier: string;
    objective: string;
    casualties: number;
    R: number;
    p: number;
  };
  EscalationChanged: { nation: string; from: string; to: string };
  // M10 slice 2: the army as an institution (section 12)
  ProcurementOrdered: {
    item: string | null;
    deliveryTick: number | null;
    kickback: boolean;
  };
  ProcurementDelivered: { branch: string; item: string; value: number };
  MilitaryReformed: { change: string };
  CoupProofingChanged: { change: string };
  OfficerPurged: { actor: string; martyr: boolean; scars: number };
  // M10 slice 3: the coup's hooks and the orders-refused check
  CoupPlotDetected: {
    plotter: string;
    state: string;
    evidence: number;
    first: boolean;
    how: string;
  };
  CoupRoundResolved: {
    round: number;
    site: string;
    p: number;
    winner: string;
    refused: string | null;
  };
  OrdersRefused: { branch: string; mission: string; p: number };
  // M10 slice 4: the world AI (section 13)
  NationActed: {
    nation: string;
    action: string;
    target: string;
    success: boolean;
    covert: boolean;
  };
  NationStatusChanged: { nation: string; from: string; to: string };
  WorldShock: { kind: string; shock: string; cause: string };
  SanctionsImposed: { by: string; target: string; joined: string[] };
  SanctionsLifted: { by: string; target: string };
  PlayerFolded: { to: string };
  BlocDefection: { bloc: string; verb: string; target: string };
  // M10 slice 5: diplomacy and treaties (section 13).
  DiplomacyResolved: { nation: string; act: string; tier: string; caught: boolean };
  TreatySigned: { treaty: string; template: string; ratification: boolean; nation: string };
  TreatyRatified: {
    treaty: string;
    template: string;
    parties: string[];
    tally: { yes: number; no: number; abstain: number };
    threshold: { kind: string; fraction: number | null; of: string };
  };
  TreatyRejected: {
    treaty: string;
    template: string;
    parties: string[];
    tally: { yes: number; no: number; abstain: number };
    threshold: { kind: string; fraction: number | null; of: string };
  };
  TreatyInForce: { treaty: string };
  TreatyExpired: { treaty: string };
  TreatyBreached: { treaty: string; clause: string; breaches: number };
  TreatyBroken: { treaty: string; by: string };
  PactTriggered: { treaty: string; aggressor: string; victim: string };
  PactHonoured: { treaty: string; nation: string; aggressor: string; victim: string };
  PactAbandoned: { treaty: string; nation: string; aggressor: string; victim: string };
  ObligationIncurred: { treaty: string; aggressor: string; victim: string; dueTick: number };
  ObligationHonoured: { treaty: string; aggressor: string; victim: string };
  ObligationBroken: { treaty: string; aggressor: string; victim: string };
  // M10 slice 6b: the second chamber, impeachment, the presidency, and cohabitation.
  UpperVoteHeld: {
    billId: string;
    chamber: string;
    tally: { yes: number; no: number; abstain: number };
    passed: boolean;
    purpose: string;
  };
  Filibustered: { billId: string; waited: number; killed: boolean };
  ImpeachmentVoted: { motionId: string; stage: string; convicted: boolean };
  PresidentialElectionHeld: {
    finalists: string[];
    shares: Record<string, number>;
    winner: string | null;
  };
  DissolutionWarned: { president: string; atTick: number };
  AssemblyDissolved: { president: string };
  // M10 slice 6a: summits and crisis diplomacy.
  SummitOpened: { summit: string; nation: string; crisis: boolean; issues: string[] };
  SummitRound: {
    summit: string;
    round: number;
    answer: string;
    utility: number;
    reservation: number;
  };
  SummitConcluded: {
    summit: string;
    nation: string;
    crisis: boolean;
    status: string;
    rounds: number;
  };
  // M10 slice 3b: the civil coup (mass uprising) and the soft coup (leadership spill)
  UprisingTipped: { point: string; mobilization: number };
  StreetsCleared: { refusedShare: number; refusers: string[]; result: string | null };
  SpillPledgesMoved: { move: string; changed: number };
  SpillVoteHeld: {
    challenger: string;
    for: number;
    against: number;
    preempted: boolean;
    result: string | null;
  };
  ComplicityRecorded: { complicityId: string; executor: string; verb: string; secretId: string };
  // M4: actors (section 7)
  GoalAdopted: { actor: string; goal: string; target: string | null; weight: number };
  ActorIntent: { actor: string; goal: string; verb: string; target: string; utility: number };
  PlotStarted: { plotId: string; kind: string; actor: string; other: string | null };
  PlotAdvanced: { plotId: string; kind: string; actor: string; stage: number };
  PlotRevealed: { plotId: string; kind: string; actor: string; other: string | null };
  AdviceIssued: { items: number; omitted: number };
  AdviceReviewed: { advisor: string; followed: boolean };
  ModeChanged: { actor: string; mode: string };
  FavorBroken: { owedBy: string; owedTo: string; weight: number };
  ScheduledDue: { id: string; item: string };
  // M4: plans (section 6)
  PlanCommitted: { planId: string; name: string; steps: number; contingencies: number };
  PlanStepQueued: { planId: string; stepId: string; seq: number; contingency: string | null };
  PlanStepResolved: { planId: string; stepId: string; tier: string };
  PlanBUsed: { planId: string; stepId: string; tokensLeft: number };
  ContingencyFired: { planId: string; contingencyId: string; when: string };
  PlanAborted: { planId: string; refund: number; reason: string };
  PlanFinished: { planId: string };
  // M5: coalition bargaining (section 9)
  NegotiationOpened: { session: string; purpose: string; parties: string[]; issues: string[] };
  NegotiationMove: {
    session: string;
    round: number;
    by: string;
    move: string;
    outcome: string | null;
  };
  NegotiationConcluded: { session: string; status: string; accepted: string[]; rounds: number };
  RedLineRevealed: { party: string; redLine: string; kind: string; session: string };
  ClauseAgreed: {
    clause: string;
    kind: string;
    owner: string;
    visible: boolean;
    deadline: number | null;
  };
  ClauseKept: { clause: string; owner: string; trust: number };
  ClauseBreached: {
    clause: string;
    owner: string;
    responsible: string;
    severity: number;
    trustBefore: number;
    trustAfter: number;
  };
  SecretClauseLeaked: { clause: string; excluded: string[] };
  LadderMoved: { party: string; from: string; to: string; grievance: number };
  MinistersResigned: { party: string; offices: string[] };
  CoalitionPartnerLeft: { party: string; reason: string; seatsLeft: number; majority: boolean };
  PartySplit: { party: string; newParty: string; seats: number; leader: string };
  MemberCrossed: { actor: string; from: string; to: string; reason: string };
  PartiesMerged: { from: string; into: string; seats: number };
  FormationStarted: { formateur: string; deadline: number; options: string[][] };
  FormationFailed: { formateur: string; fallback: string };
  JudicialRuling: { billId: string; ruling: string; p: number };
  LawEnacted: { billId: string; fidelity: number[]; reported: number[] };
  LawEffect: { billId: string; clause: string; metric: string; delta: number; hidden: boolean };
  AmendmentProposed: { billId: string; amendment: string; by: string; kind: string };
  AmendmentResolved: { billId: string; amendment: string; accepted: boolean };
  SpeechGiven: { billId: string; speaker: string; tone: string; tier: string; support: number };
  // M6: the butterfly system (section 15)
  SproutFired: {
    sprout: string;
    binding: Record<string, string>;
    p: number;
    breakdown: { source: string; value: number }[];
    dueTick: number;
  };
  SystemicEvent: {
    template: string;
    domain: string;
    severity: string;
    subject: string | null;
    warning: boolean;
    /** How clearly the player sees it, 0..1, from observation of the subject. */
    clarity: number;
    source: string;
  };
  FlagRevealed: { key: string; by: string };
  ScenarioStarted: { scenario: string; def: string; roles: Record<string, string> };
  ScenarioAdvanced: {
    scenario: string;
    def: string;
    from: string;
    to: string;
    p: number;
    breakdown: { source: string; value: number }[];
  };
  ScenarioEnded: { scenario: string; def: string; outcome: string };
  // M2: checks (section 5, step 6). Carries the full breakdown for the "why" tooltip and post-mortem.
  /** M9 (section 17): a generated successor took an office lost to a permanent loss. */
  SuccessorTookOffice: { office: string; actor: string; predecessor: string };
  CheckResolved: {
    checkId: string;
    kind: string;
    actor: string;
    target: string | null;
    difficultyClass: string;
    base: number;
    P: number;
    p: number;
    r: number;
    tier: string;
    forkKey: string;
    modifiers: {
      term: string;
      source: string;
      label: string;
      value: number;
      visibleToPlayer: boolean;
    }[];
  };
}

export type EventKind = keyof EventDataMap;

/** An event as stored in the log and returned from dispatch. */
export interface GameEventOf<K extends EventKind> {
  id: EventId;
  tick: Tick;
  kind: K;
  actors: (ActorId | FactionId | PartyId | NationId)[];
  causedBy: EventId | null;
  data: EventDataMap[K];
  /** Depth in the follow-up chain (0 = emitted by a command handler). Bus caps it (section 3). */
  depth: number;
}

export type GameEvent = { [K in EventKind]: GameEventOf<K> }[EventKind];
