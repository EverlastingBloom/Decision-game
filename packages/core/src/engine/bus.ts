/**
 * Event bus (section 3). Subscribers run in a fixed, documented order:
 * flags -> actorMemory -> dossier -> press -> log.
 * Subscribers may emit follow-up events; depth is capped (content `eventBusMaxDepth`, default 8)
 * and total events per dispatch are capped, so no unbounded loop is possible.
 */
import { brand, type EventId } from '../state/ids';
import type { WorldState } from '../state/types';
import type { EventDataMap, EventKind, GameEvent, GameEventOf } from './events';

export const SUBSCRIBER_ORDER = ['flags', 'actorMemory', 'dossier', 'press', 'log'] as const;
export type SubscriberName = (typeof SUBSCRIBER_ORDER)[number];

/** Hard cap on events processed in one dispatch (guards against runaway fan-out). */
export const MAX_EVENTS_PER_DISPATCH = 10000;

export class EventBusError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EventBusError';
  }
}

export interface EmitOptions {
  actors?: GameEvent['actors'];
  causedBy?: EventId | null;
}

/** Collects events for one dispatch; ids come from the state's log counter. */
export class Emitter {
  private readonly queue: GameEvent[] = [];
  private cursor = 0;

  constructor(
    private readonly state: WorldState,
    private readonly maxDepth: number,
  ) {}

  /** Emit a root event (depth 0) or, inside a subscriber, use `emitFollowUp`. */
  emit<K extends EventKind>(
    kind: K,
    data: EventDataMap[K],
    opts: EmitOptions = {},
  ): GameEventOf<K> {
    return this.push(kind, data, opts, 0);
  }

  emitFollowUp<K extends EventKind>(
    parent: GameEvent,
    kind: K,
    data: EventDataMap[K],
    opts: EmitOptions = {},
  ): GameEventOf<K> {
    return this.push(kind, data, { causedBy: parent.id, ...opts }, parent.depth + 1);
  }

  private push<K extends EventKind>(
    kind: K,
    data: EventDataMap[K],
    opts: EmitOptions,
    depth: number,
  ): GameEventOf<K> {
    if (depth > this.maxDepth) {
      throw new EventBusError(
        `follow-up depth ${depth} exceeds max ${this.maxDepth} (kind ${kind})`,
      );
    }
    if (this.queue.length >= MAX_EVENTS_PER_DISPATCH) {
      throw new EventBusError(`more than ${MAX_EVENTS_PER_DISPATCH} events in one dispatch`);
    }
    const seq = this.state.log.nextSeq;
    this.state.log.nextSeq = seq + 1;
    const ev = {
      id: brand<EventId>(`ev:${seq}`),
      tick: this.state.tick,
      kind,
      actors: [...(opts.actors ?? [])].sort(),
      causedBy: opts.causedBy ?? null,
      data,
      depth,
    } as GameEventOf<K>;
    this.queue.push(ev as GameEvent);
    return ev;
  }

  /** Next unprocessed event, or null. */
  nextPending(): GameEvent | null {
    const ev = this.queue[this.cursor];
    if (ev === undefined) return null;
    this.cursor += 1;
    return ev;
  }

  all(): GameEvent[] {
    return this.queue.slice();
  }
}

export interface SubscriberContext {
  state: WorldState;
  emitter: Emitter;
}

export type Subscriber = (ev: GameEvent, ctx: SubscriberContext) => void;

/** Process every queued event through all subscribers in order (FIFO). */
export function drain(
  subscribers: Record<SubscriberName, Subscriber>,
  ctx: SubscriberContext,
): void {
  for (let ev = ctx.emitter.nextPending(); ev !== null; ev = ctx.emitter.nextPending()) {
    for (const name of SUBSCRIBER_ORDER) subscribers[name](ev, ctx);
  }
}
