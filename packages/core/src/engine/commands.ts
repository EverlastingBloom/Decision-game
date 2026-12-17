/**
 * Command surface (SPEC, section 3). The client sends commands; it never mutates state.
 * Shapes for later milestones are reserved here so the union stays stable.
 */
import type { SummitOffer } from '../foreign/summit';
import type { ActorId, BillId, DecisionId, NegotiationId, PartyId, VerbId } from '../state/ids';
import type { ActorRef, AgendaItem, IssueKind, TargetRef } from '../state/types';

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

/**
 * Negotiation move by the player (section 9). The SPEC shape `{ issue, position }` is an offer
 * (to one party with `to`, else to everyone at the table); the other moves follow the SPEC
 * `NegotiationMove` union. `Accept` adopts a party's last counter.
 */
export type Offer =
  | { issue: string; position: number | string; to?: PartyId; secret?: boolean }
  | {
      t: 'Package';
      items: { issue: string; position: number | string }[];
      to?: PartyId;
      /** A secret side-deal (needs `to`): its clauses are invisible to other partners. */
      secret?: boolean;
    }
  | { t: 'Threat'; verb: VerbId; target: PartyId }
  | { t: 'Sweetener'; kind: 'post' | 'money' | 'favor' | 'pardon'; value: number; to: PartyId }
  | { t: 'Bluff'; claim: string; to: PartyId }
  | { t: 'Accept'; from: PartyId }
  | { t: 'WalkAway' };

/** Open a negotiation session (section 9). Formation opens its own sessions. */
export interface OpenNegotiationArgs {
  parties: PartyId[];
  purpose: 'formation' | 'deal';
  /** Issues on the table; default: the four policy axes (plus portfolios for formation). */
  issues?: { kind: IssueKind; subject: string }[];
  /** Default from content (6); the party AI still ends by `patienceRounds`. */
  maxRounds?: number;
}

export type Command =
  | { t: 'SetAgenda'; items: AgendaItem[] }
  | { t: 'ApplyVerb'; verb: VerbId; actor: ActorRef; target: TargetRef; params: VerbParams }
  | { t: 'CommitPlan'; plan: Plan }
  | { t: 'Propose'; billId: BillId; action: BillAction }
  | { t: 'Negotiate'; session: NegotiationId; offer: Offer }
  | ({ t: 'OpenNegotiation' } & OpenNegotiationArgs)
  /** M5: expel a member of your own party (section 9 fragmentation). */
  | { t: 'Expel'; actor: ActorId }
  /** M5: draft a bill from clauses (section 10); then `Propose` introduces it. */
  | {
      t: 'DraftBill';
      clauses: {
        def: string;
        params?: Record<string, number>;
        enforcementLevel?: 'lenient' | 'standard' | 'strict';
        exemptions?: string[];
      }[];
      title?: string;
      sunsetCycles?: number;
    }
  /** M5: accept or reject a committee amendment (section 10). */
  | { t: 'Amend'; billId: BillId; amendmentId: string; accept: boolean }
  /** M5: rewrite the annual budget's line items before its debate (section 10). */
  | {
      t: 'SetBudget';
      billId: BillId;
      lines: { spendingPct?: number; transfersPct?: number; taxAdjust?: number };
    }
  /** M5: rule by emergency decree (section 10). */
  | {
      t: 'Decree';
      clauses: {
        def: string;
        params?: Record<string, number>;
        enforcementLevel?: 'lenient' | 'standard' | 'strict';
      }[];
      title?: string;
    }
  /** M5: draft a bill repealing an enacted law (section 10). */
  | { t: 'Repeal'; billId: BillId }
  /** M5: speak in a bill's debate (section 10). */
  | { t: 'Speech'; billId: BillId; tone: 'technical' | 'emotional' | 'partisan' | 'conciliatory' }
  /** M10 slice 6a: a move at a summit (section 13). */
  | { t: 'SummitMove'; summit: string; move: SummitOffer }
  | { t: 'AdvancePhase' }
  /** M10 slice 7: step down. Ends the run (cause `resigned`), on your terms rather than theirs. */
  | { t: 'Resign' }
  | { t: 'ResolveDecision'; decisionId: DecisionId; optionId: string }
  /** M8: cross-check an intel report with an independent source (costs Attention). */
  | { t: 'VerifyReport'; reportId: string }
  /** M8: answer a rumor (section 14 player tools). */
  | { t: 'RespondRumor'; rumorId: string; action: 'deny' | 'counter' | 'investigate' | 'leakTruth' }
  /** M8: the Hypothesis Board (section 1A): pin a belief, drop it, or confirm it. */
  | { t: 'PinHypothesis'; verb: string; archetype: string | null; expect: 'works' | 'fails' }
  | { t: 'DropHypothesis'; id: string }
  | { t: 'ConfirmHypothesis'; id: string }
  /** M8: handle a secret you know about: release it first, bury it, or discredit the leak. */
  | { t: 'HandleSecret'; secretId: string; action: 'preempt' | 'bury' | 'discredit' }
  /** M8: deal with the press (section 14 press actions, Y5 feeding the news cycle). */
  | {
      t: 'PressAction';
      outletId: string;
      action:
        | 'grantAccess'
        | 'denyAccess'
        | 'exclusive'
        | 'threaten'
        | 'regulate'
        | 'pressConference';
    }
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
