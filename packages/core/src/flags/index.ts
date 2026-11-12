/**
 * Flag store lifecycle (section 15): plant, strengthen on re-plant, decay by half-life, purge.
 * Sprout evaluation lands in M6; this module owns storage and lifecycle only.
 */
import { detPow } from '../math';
import { brand, type EventId, type FlagId, type Tick } from '../state/ids';
import type { Flag, FlagStore, FlagSubject } from '../state/types';

export interface PlantArgs {
  key: string;
  subjects: FlagSubject[];
  strength: number;
  visible: boolean;
  /** Cycles until expiry (null = never expires). */
  ttl: number | null;
  halfLife: number | null;
  source: EventId | null;
  data?: Record<string, number | string | boolean>;
}

export interface PlantResult {
  flag: Flag;
  created: boolean;
}

export function createFlagStore(): FlagStore {
  return { byId: {}, byKey: {}, nextSeq: 0 };
}

/** Clamp strength into [0, 1]. */
function unit(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/**
 * Plant a flag, or strengthen it if the key already exists:
 * `s' = s + gain * strength * (1 - s)` (diminishing returns; never exceeds 1).
 */
export function plantFlag(
  store: FlagStore,
  args: PlantArgs,
  tick: Tick,
  replantGain: number,
): PlantResult {
  const existingId = store.byKey[args.key];
  const expires = args.ttl === null ? null : tick + args.ttl;
  if (existingId !== undefined) {
    const f = store.byId[existingId];
    if (f !== undefined) {
      f.strength = unit(f.strength + replantGain * unit(args.strength) * (1 - f.strength));
      f.visible = f.visible || args.visible;
      if (expires !== null)
        f.expiresTick = f.expiresTick === null ? null : Math.max(f.expiresTick, expires);
      for (const s of args.subjects) if (!f.subjects.includes(s)) f.subjects.push(s);
      f.subjects.sort();
      return { flag: f, created: false };
    }
  }
  const id = brand<FlagId>(`flag:${store.nextSeq}`);
  store.nextSeq += 1;
  const flag: Flag = {
    id,
    key: args.key,
    plantedTick: tick,
    source: args.source,
    subjects: [...args.subjects].sort(),
    strength: unit(args.strength),
    visible: args.visible,
    expiresTick: expires,
    data: { ...(args.data ?? {}) },
    halfLife: args.halfLife,
  };
  store.byId[id] = flag;
  store.byKey[args.key] = id;
  return { flag, created: true };
}

/** Flags in stable id order (determinism rule 4). */
/**
 * A subject leaves the world (a pruned bill, a merged party): flags that named it now name
 * `to` instead, or simply drop it when `to` is null. Flags keep their keys and strength.
 */
export function retargetSubject(store: FlagStore, from: FlagSubject, to: FlagSubject | null): void {
  for (const id of Object.keys(store.byId).sort()) {
    const f = store.byId[id as FlagId];
    if (!f || !f.subjects.includes(from)) continue;
    const next = f.subjects.filter((x) => x !== from);
    if (to !== null && !next.includes(to)) next.push(to);
    f.subjects = next.sort();
  }
}

/** Remove a flag outright (a consumed request). Returns whether it existed. */
export function removeFlag(store: FlagStore, key: string): boolean {
  const id = store.byKey[key];
  if (id === undefined) return false;
  const byId: Record<FlagId, Flag> = {};
  for (const k of Object.keys(store.byId) as FlagId[])
    if (k !== id) byId[k] = store.byId[k] as Flag;
  const byKey: Record<string, FlagId> = {};
  for (const k of Object.keys(store.byKey)) if (k !== key) byKey[k] = store.byKey[k] as FlagId;
  store.byId = byId;
  store.byKey = byKey;
  return true;
}

export function flagsSorted(store: FlagStore): Flag[] {
  return Object.keys(store.byId)
    .sort((a, b) => flagSeq(a) - flagSeq(b))
    .map((k) => store.byId[k as FlagId])
    .filter((f): f is Flag => f !== undefined);
}

function flagSeq(id: string): number {
  return Number(id.slice('flag:'.length));
}

/** Decay every flag with a half-life by one cycle. */
export function decayFlags(store: FlagStore): void {
  for (const f of flagsSorted(store)) {
    if (f.halfLife !== null && f.halfLife > 0)
      f.strength = unit(f.strength * detPow(0.5, 1 / f.halfLife));
  }
}

/** Remove expired or negligible flags. Returns the removed flags in stable order. */
export function purgeFlags(store: FlagStore, tick: Tick, minStrength: number): Flag[] {
  const removed: Flag[] = [];
  for (const f of flagsSorted(store)) {
    const expired = f.expiresTick !== null && f.expiresTick <= tick;
    if (expired || f.strength < minStrength) {
      removed.push(f);
      // Records keyed by id are the persisted shape (JSON-serializable); deletion is intended.
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete store.byId[f.id];
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete store.byKey[f.key];
    }
  }
  return removed;
}

/** Look up a flag by key. */
export function getFlag(store: FlagStore, key: string): Flag | null {
  const id = store.byKey[key];
  return id === undefined ? null : (store.byId[id] ?? null);
}
