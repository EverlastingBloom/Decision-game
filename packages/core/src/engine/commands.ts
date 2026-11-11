/**
 * Command surface (SPEC, section 3). The client sends commands; it never mutates state.
 * Shapes for later milestones are reserved here so the union stays stable.
 */
import type { BillId, DecisionId, NegotiationId, VerbId } from '../state/ids';
import type { ActorRef, AgendaItem, TargetRef } from '../state/types';

/** Verb parameters (section 6). Concrete per-verb params land in M4. */
export type VerbParams = Record<string, number | string | boolean>;

/** SPEC: one plan step (section 6). Conditions are strings in the condition language. */
export interface PlanStep {
  id: string;
  verb: VerbId;
  actor: ActorRef;
  target: TargetRef;
  params?: VerbParams;
  /** Step ids that must have resolved first. */
  after?: string[];
  delayCycles?: number;
  /** e.g. 'step.leak.outcome in [success]' */
  requires?: string[];
  /** Added (M4): spend a Plan B token to retry this step once if it fails. */
  planB?: boolean;
}

/** SPEC: a pre-authorized response (section 6). */
export interface Contingency {
  /** e.g. 'vote.failed', 'actor.general_okoro.status == jailed' */
  when: string;
  then: PlanStep[];
  priority: number;
}

/** SPEC: a multi-step plan (section 6), committed with `CommitPlan`. */
export interface Plan {
  id: string;
  name: string;
  steps: PlanStep[];
  contingencies: Contingency[];
  /** If any holds, cancel remaining steps; refund 50% of unspent capital. */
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
  | 'UnknownVerb'
  | 'PlanInvalid'
  | 'DecisionPending'
  | 'UnknownDecision'
  | 'InvalidPayload'
  | 'DebugDisabled'
  | 'NotYetImplemented';

export interface CommandError {
  code: CommandErrorCode;
  message: string;
}
