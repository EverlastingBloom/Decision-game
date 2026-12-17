/**
 * Engine surface (SPEC, section 3): init, dispatch (pure), view, serialize.
 * dispatch clones the state, applies the command, drains the event bus through ordered
 * subscribers, validates invariants (dev), and returns the new state plus events. On any
 * command error the original state is returned unchanged.
 */
import { summitMove } from '../foreign/summit';
import { resolveEventDecision } from '../flags/generator';
import { resolveUltimatum, ultimatumAfterAction } from '../difficulty/tension';
import { decree, draftRepeal, setBudgetLines } from '../law/special';
import { giveSpeech, resolveAmendment } from '../law/amendments';
import { draftFromClauses } from '../law';
import { openSession, playerNegotiate } from '../coalition/negotiation';
import { expelMember } from '../coalition/fragmentation';
import { verifyReport } from '../info';
import { respondToRumor } from '../info/rumors';
import { pressAction } from '../info/press';
import { handleSecret } from '../info/secrets';
import { confirmHypothesis, dropHypothesis, pinHypothesis } from '../info/knowledge';
import { emitTemplate } from '../flags/templates';
import type { ContentBundle } from '@mandate/content/schema';
import { serializeSave } from '../save';
import { fastClone } from '../save/canonical';
import { generateWorld, type NewGameSetup } from '../state/generate';
import type { DecisionId } from '../state/ids';
import type { AgendaItem, WorldState } from '../state/types';
import { assertValidState } from '../state/validate';
import { drain, Emitter, type Subscriber, type SubscriberName } from './bus';
import type { Command, CommandError } from './commands';
import type { GameEvent } from './events';
import { proposeBill } from '../politics/procedure';
import { handleDebug } from './debug';
import { advancePhase, enterGameOver, type PhaseContext } from './phases';
import { buildView, type FoggedView } from './view';
import { previewOdds, type OddsPreview } from './odds-preview';
import { onWitnessed } from '../actors/upkeep';
import { commitPlan } from '../plans';
import { queueVerb, resolveOne } from '../verbs/pipeline';
import type { ActorRef, TargetRef } from '../state/types';
import type { VerbParams } from './commands';
import type { VerbId } from '../state/ids';
import { afterPolitics } from './resolution';

export interface DispatchResult {
  state: WorldState;
  events: GameEvent[];
  errors: CommandError[];
}

export interface Engine {
  init(setup: NewGameSetup): WorldState;
  dispatch(state: WorldState, cmd: Command): DispatchResult;
  view(state: WorldState, observer: 'player'): FoggedView;
  /** M8: fogged odds for a verb the player is considering (never changes the state). */
  odds(state: WorldState, verb: string, target: TargetRef): OddsPreview | null;
  serialize(state: WorldState): string;
  readonly content: ContentBundle;
}

export interface EngineOptions {
  /** Run validateState after every dispatch (default true: dev builds and tests). */
  validate?: boolean;
  /** Also re-serialize to prove round-trip after every dispatch (slow; default false). */
  validateRoundTrip?: boolean;
  /** Allow Debug commands (dev builds only; default false). */
  allowDebug?: boolean;
  /** Draw economic shocks at Briefing (default true; steady-state tests turn it off). */
  shocks?: boolean;
  /**
   * Observer sandbox (test and soak harness only, never the game): losing office and the run
   * limit do not end the run, so NPC-only simulations can run 100 cycles (M4 gate).
   */
  sandbox?: boolean;
}

/** Subscribers in the documented order. Later systems fill the remaining stubs. */
function makeSubscribers(content: ContentBundle): Record<SubscriberName, Subscriber> {
  return {
    flags: () => {
      /* M6: sprout index updates */
    },
    actorMemory: (ev, ctx) => {
      // M4: actors remember what they witnessed (verb exposure, ripple, plots, advice).
      if (ev.kind === 'Witnessed') onWitnessed(ctx.state, content, ctx.emitter, ev);
    },
    dossier: () => {
      /* M9: observers update their view of the player */
    },
    press: () => {
      /* M8: salience, framing, front page */
    },
    log: (_ev, ctx) => {
      ctx.state.log.count += 1;
    },
  };
}

const err = (code: CommandError['code'], message: string): CommandError[] => [{ code, message }];

/** Phases in which the player may queue verbs (they resolve in Resolution). */
const QUEUE_PHASES = new Set(['Briefing', 'Agenda', 'Negotiation']);

/**
 * ApplyVerb (section 6). Before Resolution the verb is queued (costs paid now); during
 * Resolution it resolves at once, as a live response (+3 improvisation with spare Attention
 * while a Decision is pending). The player acts as the leader; others act through Delegate.
 */
function handleApplyVerb(
  ctx: PhaseContext,
  cmd: { verb: VerbId; actor: ActorRef; target: TargetRef; params: VerbParams },
): CommandError[] {
  const { state: s, content } = ctx;
  if (!QUEUE_PHASES.has(s.phase) && s.phase !== 'Resolution')
    return err('WrongPhase', `verbs are applied from Briefing to Resolution (now ${s.phase})`);
  if (cmd.actor.kind !== 'player' && cmd.actor.id !== s.player.actorId)
    return err('InvalidPayload', 'you act as the leader; hand tasks to others with Delegate');
  const improvised = s.phase === 'Resolution' && s.pendingDecisions.length > 0;
  const r = queueVerb(ctx, {
    verb: cmd.verb,
    actor: s.player.actorId,
    target: cmd.target,
    params: cmd.params ?? {},
    source: 'player',
    side: 'player',
  });
  if (!r.ok) return err(r.code, r.message);
  const queued = ctx.emitter.emit(
    'VerbQueued',
    {
      seq: r.item.seq,
      verb: r.item.verb,
      actor: r.item.actor,
      target: `${cmd.target.kind}:${String(cmd.target.id)}`,
      source: 'player',
    },
    { actors: [s.player.actorId] },
  );
  // M9: an ultimatum's deadline is measured in player actions (section 17).
  ultimatumAfterAction(s, content, ctx.emitter, queued);
  if (s.phase === 'Resolution') {
    if (improvised && s.player.attention >= 1)
      r.item.checkAdjust.push({
        source: 'plan:improvisation',
        label: 'Improvised response',
        value: content.verbEngine.plans.improvisationBonus,
      });
    for (const d of s.pendingDecisions) d.actionsRemaining = Math.max(0, d.actionsRemaining - 1);
    s.verbs.queue = s.verbs.queue.filter((q) => q !== r.item);
    resolveOne(ctx, queued, r.item);
    afterPolitics(ctx, queued);
  }
  return [];
}

function handleSetAgenda(ctx: PhaseContext, items: AgendaItem[]): CommandError[] {
  const { state: s, content } = ctx;
  if (s.phase !== 'Agenda')
    return err('WrongPhase', `SetAgenda is only legal in Agenda (now ${s.phase})`);
  const cost = items.length * content.tunables.player.agendaAttentionCost;
  const refund = s.player.agenda.length * content.tunables.player.agendaAttentionCost;
  if (cost > s.player.attention + refund)
    return err(
      'InsufficientAttention',
      `agenda needs ${cost} attention, ${s.player.attention + refund} available`,
    );
  for (const it of items) {
    const t = it.target;
    const exists =
      (t.kind === 'faction' && s.factions[t.id] !== undefined) ||
      (t.kind === 'party' && s.parties[t.id] !== undefined) ||
      (t.kind === 'actor' && s.actors[t.id] !== undefined) ||
      (t.kind === 'region' && s.nation.society.regions[t.id] !== undefined) ||
      t.kind === 'public';
    if (!exists) return err('UnknownTarget', `unknown agenda target ${t.kind}:${String(t.id)}`);
  }
  s.player.attention = s.player.attention + refund - cost;
  s.player.agenda = items.map((i) => ({ kind: i.kind, target: { ...i.target } }) as AgendaItem);
  ctx.emitter.emit(
    'AgendaSet',
    { items: s.player.agenda, attentionSpent: cost },
    { actors: [s.player.actorId] },
  );
  return [];
}

function handleResolveDecision(
  ctx: PhaseContext,
  decisionId: DecisionId,
  optionId: string,
): CommandError[] {
  const { state: s, emitter } = ctx;
  const idx = s.pendingDecisions.findIndex((d) => d.id === decisionId);
  const d = s.pendingDecisions[idx];
  if (!d) return err('UnknownDecision', `no pending decision ${decisionId}`);
  if (!d.options.some((o) => o.id === optionId))
    return err('InvalidPayload', `decision ${decisionId} has no option ${optionId}`);
  s.pendingDecisions.splice(idx, 1);
  // M6: an event decision applies the chosen option's effects; M9: or answers an ultimatum.
  if (!resolveEventDecision(s, ctx.content, d, optionId))
    resolveUltimatum(s, ctx.content, d, optionId);
  emitter.emit(
    'DecisionResolved',
    { decisionId, optionId },
    { actors: [s.player.actorId], causedBy: d.causedBy },
  );
  return [];
}

/** Create an engine bound to a compiled content bundle. */
export function createEngine(content: ContentBundle, options: EngineOptions = {}): Engine {
  const validate = options.validate ?? true;
  const roundTrip = options.validateRoundTrip === true ? 'full' : 'walk';
  const subscribers = makeSubscribers(content);

  function dispatch(state: WorldState, cmd: Command): DispatchResult {
    if (state.phase === 'GameOver' && cmd.t !== 'Debug')
      return { state, events: [], errors: err('GameOver', 'the run has ended') };
    const draft = fastClone(state); // JSON-exact copy, ~4x faster than a round-trip (D-108)
    const emitter = new Emitter(draft, content.tunables.engine.eventBusMaxDepth);
    const ctx: PhaseContext = {
      state: draft,
      content,
      emitter,
      shocks: options.shocks ?? true,
      sandbox: options.sandbox === true,
    };
    let errors: CommandError[];

    switch (cmd.t) {
      case 'AdvancePhase':
        if (draft.phase === 'Resolution' && draft.pendingDecisions.length > 0) {
          errors = err('DecisionPending', 'resolve pending decisions before leaving Resolution');
        } else {
          advancePhase(ctx);
          errors = [];
        }
        break;
      case 'SetAgenda':
        errors = handleSetAgenda(ctx, cmd.items);
        break;
      case 'ResolveDecision':
        errors = handleResolveDecision(ctx, cmd.decisionId, cmd.optionId);
        break;
      case 'PinHypothesis': {
        const msg = pinHypothesis(draft, content, cmd.verb, cmd.archetype, cmd.expect);
        errors = msg === null ? [] : err('InvalidPayload', msg);
        break;
      }
      case 'DropHypothesis': {
        const msg = dropHypothesis(draft, cmd.id);
        errors = msg === null ? [] : err('InvalidPayload', msg);
        break;
      }
      case 'ConfirmHypothesis': {
        const msg = confirmHypothesis(draft, content, cmd.id, emitter);
        errors = msg === null ? [] : err('InvalidPayload', msg);
        break;
      }
      case 'HandleSecret': {
        if (!QUEUE_PHASES.has(draft.phase)) {
          errors = err('WrongPhase', `secrets are handled before Resolution (now ${draft.phase})`);
          break;
        }
        const msg = handleSecret(draft, content, cmd.secretId, cmd.action, emitter);
        errors =
          msg === null
            ? []
            : msg.startsWith('not enough Attention')
              ? err('InsufficientAttention', msg)
              : msg.startsWith('not enough capital')
                ? err('InsufficientCapital', msg)
                : err('InvalidPayload', msg);
        break;
      }
      case 'PressAction': {
        if (!QUEUE_PHASES.has(draft.phase)) {
          errors = err('WrongPhase', `the press is handled before Resolution (now ${draft.phase})`);
          break;
        }
        const msg = pressAction(draft, content, cmd.outletId, cmd.action, emitter, (id) => {
          emitTemplate(draft, content, emitter, null, id, null, 'press');
        });
        errors =
          msg === null
            ? []
            : msg.startsWith('not enough Attention')
              ? err('InsufficientAttention', msg)
              : msg.startsWith('not enough capital')
                ? err('InsufficientCapital', msg)
                : err('InvalidPayload', msg);
        break;
      }
      case 'RespondRumor': {
        if (!QUEUE_PHASES.has(draft.phase)) {
          errors = err('WrongPhase', `rumors are answered before Resolution (now ${draft.phase})`);
          break;
        }
        const msg = respondToRumor(draft, content, cmd.rumorId, cmd.action, emitter);
        errors =
          msg === null
            ? []
            : msg.startsWith('not enough Attention')
              ? err('InsufficientAttention', msg)
              : msg.startsWith('not enough capital')
                ? err('InsufficientCapital', msg)
                : err('InvalidPayload', msg);
        break;
      }
      case 'VerifyReport': {
        const cost = content.info.verification.attention;
        if (!QUEUE_PHASES.has(draft.phase)) {
          errors = err('WrongPhase', `reports are checked before Resolution (now ${draft.phase})`);
          break;
        }
        if (draft.player.attention < cost) {
          errors = err('InsufficientAttention', `a cross-check needs ${cost} Attention`);
          break;
        }
        const msg = verifyReport(draft, content, cmd.reportId, emitter);
        if (msg !== null) errors = err('InvalidPayload', msg);
        else {
          draft.player.attention -= cost;
          errors = [];
        }
        break;
      }
      case 'Debug':
        errors = options.allowDebug
          ? handleDebug(ctx, cmd.payload)
          : err('DebugDisabled', 'debug commands are disabled');
        break;
      case 'Propose': {
        if (!['Briefing', 'Agenda', 'Negotiation'].includes(draft.phase)) {
          errors = err('WrongPhase', `bills are proposed before Resolution (now ${draft.phase})`);
          break;
        }
        const msg = proposeBill(draft, cmd.billId, cmd.action);
        if (msg !== null) errors = err('InvalidPayload', msg);
        else {
          errors = [];
          emitter.emit(
            'BillStageChanged',
            { billId: cmd.billId, from: 'Draft', to: cmd.action },
            { actors: [draft.player.actorId] },
          );
        }
        break;
      }
      case 'ApplyVerb':
        errors = handleApplyVerb(ctx, cmd);
        break;
      case 'Resign':
        // M10 slice 7: "resign on terms" (section 15 soft coup): you leave before they remove you.
        errors = [];
        enterGameOver(ctx, 'resigned', null);
        break;
      case 'CommitPlan':
        errors = QUEUE_PHASES.has(draft.phase)
          ? commitPlan(ctx, cmd.plan, null)
          : err('WrongPhase', `plans are committed before Resolution (now ${draft.phase})`);
        break;
      case 'OpenNegotiation': {
        if (draft.phase !== 'Agenda' && draft.phase !== 'Negotiation') {
          errors = err('WrongPhase', `talks open in Agenda or Negotiation (now ${draft.phase})`);
          break;
        }
        const { t: _t, ...args } = cmd;
        const r = openSession(draft, content, emitter, args);
        errors = r.ok ? [] : err(r.error.code, r.error.message);
        break;
      }
      case 'DraftBill': {
        if (!['Briefing', 'Agenda', 'Negotiation'].includes(draft.phase)) {
          errors = err('WrongPhase', `bills are drafted before Resolution (now ${draft.phase})`);
          break;
        }
        const r = draftFromClauses(draft, content, {
          clauses: cmd.clauses,
          ...(cmd.title !== undefined ? { title: cmd.title } : {}),
          ...(cmd.sunsetCycles !== undefined ? { sunsetCycles: cmd.sunsetCycles } : {}),
        });
        if (typeof r === 'string') errors = err('InvalidPayload', r);
        else {
          errors = [];
          emitter.emit(
            'BillStageChanged',
            { billId: r.id, from: 'none', to: 'Draft' },
            { actors: [draft.player.actorId] },
          );
        }
        break;
      }
      case 'Amend': {
        if (!['Briefing', 'Agenda', 'Negotiation'].includes(draft.phase)) {
          errors = err(
            'WrongPhase',
            `amendments are settled before Resolution (now ${draft.phase})`,
          );
          break;
        }
        const bill = draft.laws.pipeline.find((x) => x.id === cmd.billId);
        const msg = bill
          ? resolveAmendment(draft, content, bill, cmd.amendmentId, cmd.accept, null)
          : `no bill ${cmd.billId} in the pipeline`;
        if (msg) errors = err('InvalidPayload', msg);
        else {
          errors = [];
          emitter.emit(
            'AmendmentResolved',
            { billId: cmd.billId, amendment: cmd.amendmentId, accepted: cmd.accept },
            { actors: [draft.player.actorId] },
          );
        }
        break;
      }
      case 'Speech': {
        if (draft.phase !== 'Negotiation') {
          errors = err('WrongPhase', `speeches are given in Negotiation (now ${draft.phase})`);
          break;
        }
        const bill = draft.laws.pipeline.find((x) => x.id === cmd.billId);
        const cost = content.law.speeches.attention;
        if (!bill || bill.status !== 'Debate')
          errors = err('InvalidPayload', 'that bill is not in debate');
        else if (draft.player.attention < cost)
          errors = err('InsufficientAttention', `a speech costs ${cost} attention`);
        else {
          draft.player.attention -= cost;
          const r = giveSpeech(draft, content, bill, cmd.tone, draft.player.actorId, 'government');
          errors = [];
          emitter.emit(
            'SpeechGiven',
            {
              billId: bill.id,
              speaker: draft.player.actorId,
              tone: cmd.tone,
              tier: r.tier,
              support: r.support,
            },
            { actors: [draft.player.actorId] },
          );
        }
        break;
      }
      case 'SetBudget':
      case 'Decree':
      case 'Repeal': {
        if (!['Briefing', 'Agenda', 'Negotiation'].includes(draft.phase)) {
          errors = err('WrongPhase', `${cmd.t} happens before Resolution (now ${draft.phase})`);
          break;
        }
        if (cmd.t === 'SetBudget') {
          const msg = setBudgetLines(draft, content, cmd.billId, cmd.lines);
          errors = msg ? err('InvalidPayload', msg) : [];
        } else if (cmd.t === 'Repeal') {
          const r = draftRepeal(draft, content, cmd.billId);
          if (typeof r === 'string') errors = err('InvalidPayload', r);
          else {
            errors = [];
            emitter.emit(
              'BillStageChanged',
              { billId: r.id, from: 'none', to: 'Draft' },
              { actors: [draft.player.actorId] },
            );
          }
        } else {
          const r = decree(draft, content, {
            clauses: cmd.clauses,
            ...(cmd.title !== undefined ? { title: cmd.title } : {}),
          });
          if (typeof r === 'string') errors = err('InvalidPayload', r);
          else {
            errors = [];
            for (const ev of r.events)
              emitter.emit(ev.kind, ev.data as never, { actors: [draft.player.actorId] });
          }
        }
        break;
      }
      case 'Expel': {
        if (draft.phase !== 'Agenda' && draft.phase !== 'Negotiation') {
          errors = err(
            'WrongPhase',
            `members are expelled in Agenda or Negotiation (now ${draft.phase})`,
          );
          break;
        }
        const e = expelMember(draft, content, emitter, null, cmd.actor);
        errors = e ? err(e.code, e.message) : [];
        break;
      }
      case 'SummitMove': {
        // M10 slice 6a: summit moves, like negotiation moves, happen in Negotiation.
        if (draft.phase !== 'Negotiation') {
          errors = err('WrongPhase', `summit moves happen in Negotiation (now ${draft.phase})`);
          break;
        }
        const e = summitMove(draft, content, emitter, cmd.summit, cmd.move);
        errors = e ? err(e.code, e.message) : [];
        break;
      }
      case 'Negotiate': {
        if (draft.phase !== 'Negotiation') {
          errors = err(
            'WrongPhase',
            `negotiation moves happen in Negotiation (now ${draft.phase})`,
          );
          break;
        }
        const e = playerNegotiate(draft, content, emitter, cmd.session, cmd.offer);
        errors = e ? err(e.code, e.message) : [];
        break;
      }
    }

    if (errors.length > 0) return { state, events: [], errors };
    draft.player.commandSeq += 1;
    drain(subscribers, { state: draft, emitter });
    if (validate) assertValidState(draft, { roundTrip });
    return { state: draft, events: emitter.all(), errors: [] };
  }

  return {
    content,
    init(setup: NewGameSetup): WorldState {
      const s = generateWorld(content, setup);
      if (validate) assertValidState(s, { roundTrip });
      return s;
    },
    dispatch,
    view: (state) => buildView(state, content),
    odds: (state, verb, target) => previewOdds(state, content, verb, target),
    serialize: (state) => serializeSave(state, content.contentHash),
  };
}

export type { Command, CommandError } from './commands';
export type { GameEvent, EventKind } from './events';
export type { FoggedView } from './view';
