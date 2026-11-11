/**
 * Engine surface (SPEC, section 3): init, dispatch (pure), view, serialize.
 * dispatch clones the state, applies the command, drains the event bus through ordered
 * subscribers, validates invariants (dev), and returns the new state plus events. On any
 * command error the original state is returned unchanged.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { serializeSave } from '../save';
import { cloneJson } from '../save/canonical';
import { generateWorld, type NewGameSetup } from '../state/generate';
import type { DecisionId } from '../state/ids';
import type { AgendaItem, WorldState } from '../state/types';
import { assertValidState } from '../state/validate';
import { drain, Emitter, type Subscriber, type SubscriberName } from './bus';
import type { Command, CommandError } from './commands';
import type { GameEvent } from './events';
import { proposeBill } from '../politics/procedure';
import { handleDebug } from './debug';
import { advancePhase, type PhaseContext } from './phases';
import { buildView, type FoggedView } from './view';

export interface DispatchResult {
  state: WorldState;
  events: GameEvent[];
  errors: CommandError[];
}

export interface Engine {
  init(setup: NewGameSetup): WorldState;
  dispatch(state: WorldState, cmd: Command): DispatchResult;
  view(state: WorldState, observer: 'player'): FoggedView;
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
}

/** Subscribers in the documented order. M1 stubs: behavior arrives with their systems. */
function makeSubscribers(): Record<SubscriberName, Subscriber> {
  return {
    flags: () => {
      /* M6: sprout index updates */
    },
    actorMemory: () => {
      /* M4: actors remember what they witnessed */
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
  const subscribers = makeSubscribers();

  function dispatch(state: WorldState, cmd: Command): DispatchResult {
    if (state.phase === 'GameOver' && cmd.t !== 'Debug')
      return { state, events: [], errors: err('GameOver', 'the run has ended') };
    const draft = cloneJson(state);
    const emitter = new Emitter(draft, content.tunables.engine.eventBusMaxDepth);
    const ctx: PhaseContext = { state: draft, content, emitter, shocks: options.shocks ?? true };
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
      case 'CommitPlan':
      case 'Negotiate':
        errors = err(
          'NotYetImplemented',
          `${cmd.t} arrives in a later milestone (see docs/DESIGN.md section 21)`,
        );
        break;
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
    serialize: (state) => serializeSave(state, content.contentHash),
  };
}

export type { Command, CommandError } from './commands';
export type { GameEvent, EventKind } from './events';
export type { FoggedView } from './view';
