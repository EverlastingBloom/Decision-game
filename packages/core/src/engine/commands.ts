/**
 * Command surface (SPEC, section 3). The client sends commands; it never mutates state.
 * Shapes for later milestones are reserved here so the union stays stable.
 */
import type { BillId, DecisionId, NegotiationId, VerbId } from '../state/ids';
import type { ActorRef, AgendaItem, TargetRef } from '../state/types';

/** Verb parameters (section 6). Concrete per-verb params land in M4. */
export type VerbParams = Record<string, number | string | boolean>;

/** Multi-step plan (section 6). Full model lands in M4. */
export interface Plan {
  id: string;
  name: string;
  steps: {
    id: string;
    verb: VerbId;
    actor: ActorRef;
    target: TargetRef;
    params: VerbParams | null;
    after: string[];
    delayCycles: number;
  }[];
  contingencies: { when: string; then: string[]; priority: number }[];
  abort: string[];
  budget: { attention: number; capital: number };
}

export type BillAction = 'introduce' | 'withdraw' | 'tieToConfidence' | 'sign' | 'veto';

/** Negotiation offer (section 9). Full model lands in M5. */
export interface Offer {
  issue: string;
  position: number | string;
}

export type Command =
  | { t: 'SetAgenda'; items: AgendaItem[] }
  | { t: 'ApplyVerb'; verb: VerbId; actor: ActorRef; target: TargetRef; params: VerbParams }
  | { t: 'CommitPlan'; plan: Plan }
  | { t: 'Propose'; billId: BillId; action: BillAction }
  | { t: 'Negotiate'; session: NegotiationId; offer: Offer }
  | { t: 'AdvancePhase' }
  | { t: 'ResolveDecision'; decisionId: DecisionId; optionId: string }
  | { t: 'Debug'; payload: unknown };

export type CommandErrorCode =
  | 'WrongPhase'
  | 'GameOver'
  | 'InsufficientAttention'
  | 'InsufficientCapital'
  | 'UnknownTarget'
  | 'DecisionPending'
  | 'UnknownDecision'
  | 'InvalidPayload'
  | 'DebugDisabled'
  | 'NotYetImplemented';

export interface CommandError {
  code: CommandErrorCode;
  message: string;
}
