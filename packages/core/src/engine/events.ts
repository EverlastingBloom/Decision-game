/**
 * Typed, immutable game events (section 3). Every event carries `causedBy`, which forms the
 * causal graph used by the Post-Mortem (section 15).
 */
import type { ActorId, EventId, FactionId, NationId, PartyId, Tick } from '../state/ids';
import type { AgendaItem, Phase } from '../state/types';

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
  ElectionHeld: { term: number; placeholder: boolean };
  DecisionResolved: { decisionId: string; optionId: string };
  GameOver: { cause: string };
  DebugApplied: { op: string };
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
