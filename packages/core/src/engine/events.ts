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
  // M2: checks (section 5, step 6). Carries the full breakdown for the "why" tooltip and post-mortem.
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
