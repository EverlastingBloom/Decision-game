/**
 * Memory notes: the verb pipeline and other systems never write memory directly. They emit
 * `Witnessed` events; the actorMemory subscriber (section 3 order: flags -> actorMemory ->
 * dossier -> press -> log) records them, refreshes relations, and adopts revenge goals.
 */
import type { ActorId } from '../state/ids';
import type { MemoryKind } from '../state/types';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';

export interface MemoryNote {
  observer: ActorId;
  other: ActorId;
  kind: MemoryKind;
  magnitude: number;
  known: boolean;
  /** Verb seq (or -1) the memory came from, for tracing. */
  act: number;
}

export function addMemoryNote(emitter: Emitter, parent: GameEvent, m: MemoryNote): void {
  if (m.observer === m.other || m.magnitude === 0) return;
  emitter.emitFollowUp(
    parent,
    'Witnessed',
    {
      observer: m.observer,
      other: m.other,
      kind: m.kind,
      magnitude: Math.round(m.magnitude * 100) / 100,
      known: m.known,
      act: m.act,
    },
    { actors: [m.observer, m.other] },
  );
}
