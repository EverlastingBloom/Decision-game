/**
 * Memory and relations (section 7).
 *
 * Memory is a bounded ring per actor: low-magnitude entries are evicted first, and sticky kinds
 * (betrayal, rescue) are never evicted while |magnitude| is above the sticky threshold.
 * `relations[other]` fields are derived caches recomputed from structural edges, memory, and
 * fading direct offsets; both the memory and the cache are persisted.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { clamp } from '../math';
import type { ActorId, EventId, FactionId, Tick } from '../state/ids';
import type {
  Actor,
  MemoryEntry,
  MemoryKind,
  Relation,
  RelationField,
  RelationFields,
  WorldState,
} from '../state/types';

export const RELATION_FIELDS: readonly RelationField[] = [
  'trust',
  'respect',
  'fear',
  'resentment',
  'debt',
];

/** Fraction of each direct offset kept per cycle. */
export const OFFSET_KEEP = 0.9;

export function zeroFields(): RelationFields {
  return { trust: 0, respect: 0, fear: 0, resentment: 0, debt: 0 };
}

/** Get or create the directed relation `from -> to`. */
export function relationOf(
  s: WorldState,
  from: ActorId,
  to: ActorId,
  content: ContentBundle,
): Relation | null {
  const a = s.actors[from];
  if (!a || from === to || s.actors[to] === undefined) return null;
  let r = a.relations[to];
  if (!r) {
    const b = content.actorEngine.relations.base;
    r = {
      edges: [],
      trust: b.trust,
      respect: b.respect,
      fear: b.fear,
      resentment: b.resentment,
      debt: b.debt,
      offsets: zeroFields(),
    };
    a.relations[to] = r;
  }
  return r;
}

function isSticky(e: MemoryEntry, content: ContentBundle): boolean {
  const M = content.actorEngine.memory;
  return M.stickyKinds.includes(e.kind) && Math.abs(e.magnitude) > M.stickyAbove;
}

export interface MemoryInput {
  kind: MemoryKind;
  other: ActorId | FactionId;
  magnitude: number;
  sourceEvent: EventId;
  known: boolean;
}

/**
 * Add a memory entry. When the ring is full, evict the lowest |magnitude| non-sticky entry
 * (ties: oldest first). If every entry is sticky and the new one is weaker, it is dropped.
 */
export function addMemory(
  actor: Actor,
  input: MemoryInput,
  tick: Tick,
  content: ContentBundle,
): MemoryEntry | null {
  const ring = content.tunables.engine.memoryRingSize;
  const rate = content.actorEngine.memory.decayRate[input.kind] ?? 0.05;
  const entry: MemoryEntry = {
    id: `mem:${actor.id}:${input.sourceEvent}:${input.kind}:${input.other}`,
    tick,
    kind: input.kind,
    other: input.other,
    magnitude: clamp(input.magnitude, -100, 100),
    decayRate: rate,
    sourceEvent: input.sourceEvent,
    known: input.known,
  };
  // The same event can only leave one memory of a kind about one other actor.
  const dup = actor.memory.findIndex((m) => m.id === entry.id);
  if (dup >= 0) {
    actor.memory[dup] = entry;
    return entry;
  }
  if (actor.memory.length >= ring) {
    let victim = -1;
    for (let i = 0; i < actor.memory.length; i++) {
      const m = actor.memory[i];
      if (!m || isSticky(m, content)) continue;
      const v = actor.memory[victim];
      if (victim < 0 || !v || Math.abs(m.magnitude) < Math.abs(v.magnitude)) victim = i;
    }
    if (victim < 0) {
      if (!isSticky(entry, content)) return null;
      // All sticky: drop the weakest sticky entry if the new one is stronger.
      let weakest = 0;
      for (let i = 1; i < actor.memory.length; i++)
        if (
          Math.abs(actor.memory[i]?.magnitude ?? 0) <
          Math.abs(actor.memory[weakest]?.magnitude ?? 0)
        )
          weakest = i;
      if (Math.abs(actor.memory[weakest]?.magnitude ?? 0) >= Math.abs(entry.magnitude)) return null;
      victim = weakest;
    }
    actor.memory.splice(victim, 1);
  }
  actor.memory.push(entry);
  return entry;
}

/** Decay every memory by its rate; forget entries that fade below the floor. */
export function decayMemory(actor: Actor, content: ContentBundle): void {
  const floor = content.actorEngine.memory.dropBelow;
  for (const m of actor.memory) m.magnitude = m.magnitude * (1 - m.decayRate);
  actor.memory = actor.memory.filter((m) => Math.abs(m.magnitude) >= floor);
}

/** Recompute the derived relation cache `from -> to` from edges, memory, and offsets. */
export function recomputeRelation(
  s: WorldState,
  from: ActorId,
  to: ActorId,
  content: ContentBundle,
): void {
  const a = s.actors[from];
  const r = a?.relations[to];
  if (!a || !r) return;
  const R = content.actorEngine.relations;
  const per = content.actorEngine.memory.relationPerPoint;
  const out: RelationFields = { ...R.base };
  for (const e of r.edges) {
    const d = R.edges[e.kind];
    if (!d) continue;
    for (const f of RELATION_FIELDS) out[f] += d[f];
  }
  for (const m of a.memory) {
    if (m.other !== to) continue;
    const d = per[m.kind];
    if (!d) continue;
    for (const f of RELATION_FIELDS) out[f] += d[f] * m.magnitude;
  }
  for (const f of RELATION_FIELDS)
    r[f] = Math.round(clamp(out[f] + r.offsets[f], 0, 100) * 100) / 100;
}

/** Recompute every relation an actor holds (after decay). */
export function recomputeAll(s: WorldState, actor: Actor, content: ContentBundle): void {
  for (const other of Object.keys(actor.relations).sort())
    recomputeRelation(s, actor.id, other as ActorId, content);
}

/** Fade direct relation offsets by one cycle. */
export function fadeOffsets(actor: Actor): void {
  for (const other of Object.keys(actor.relations).sort()) {
    const r = actor.relations[other as ActorId];
    if (!r) continue;
    for (const f of RELATION_FIELDS) {
      const v = r.offsets[f] * OFFSET_KEEP;
      r.offsets[f] = Math.abs(v) < 0.05 ? 0 : Math.round(v * 1000) / 1000;
    }
  }
}

/** Apply a direct relation adjustment (`who` feels `delta` more `field` toward `toward`). */
export function adjustRelation(
  s: WorldState,
  who: ActorId,
  toward: ActorId,
  field: RelationField,
  delta: number,
  content: ContentBundle,
): boolean {
  const r = relationOf(s, who, toward, content);
  if (!r) return false;
  r.offsets[field] = clamp(r.offsets[field] + delta, -100, 100);
  recomputeRelation(s, who, toward, content);
  return true;
}

/**
 * Net remembered valence of `who` toward `other`: the sum of current magnitudes. Negative
 * means grudges outweigh gratitude. Used for R_hidden (section 7).
 */
export function rememberedValence(
  actor: Actor,
  other: ActorId,
): { net: number; entries: MemoryEntry[] } {
  const entries = actor.memory.filter((m) => m.other === other);
  return { net: entries.reduce((n, m) => n + m.magnitude, 0), entries };
}
