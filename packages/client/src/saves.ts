/**
 * Run saves (section 19): manual slots and rotating autosaves, kept through the StorageAdapter.
 *
 * A save is the canonical `{ version, contentHash, rulesHash, seed, state }` text from core, gzipped and
 * base64-encoded (section 19: compress for storage). An index record lists every save's metadata so
 * menus can show the list without unpacking a run. A save never touches the one it replaces: the
 * payload goes to a key the index does not use, both writes are read back, and only then is the
 * old payload removed (the key-value stand-in for "write to a temp file and rename"). A write that
 * fails at any point leaves every earlier save as it was.
 *
 * The tier's save policy (section 17) decides what is allowed: manual saves on Observer and
 * Statesman, an autosave every phase on Realpolitik, and one autosave and no manual saves on
 * Day 50. Observer and Statesman also keep a checkpoint at the start of each term.
 */
import { webStorage, type StorageAdapter } from './storage';

export type SavePolicy = 'free' | 'termCheckpoint' | 'autosavePhase' | 'singleAutosave';
export type SaveKind = 'manual' | 'auto';

export interface SaveMeta {
  id: string;
  kind: SaveKind;
  /** Manual slot number (1-based); 0 for autosaves. */
  slot: number;
  /** Which run the save belongs to (a run's autosaves rotate together). */
  runId: string;
  /** Epoch milliseconds. */
  savedAt: number;
  nation: string;
  term: number;
  cycle: number;
  phase: string;
  tier: string;
  policy: SavePolicy;
  version: number;
  contentHash: string;
  /** Packed payload length, for the list's "size" hint and quota checks. */
  bytes: number;
  /** Where the payload is stored; absent on older entries, which use the id's own key. */
  dataKey?: string;
}

/** What the game knows about a run when it saves (taken from the view, never from the state). */
export type SaveSummary = Omit<SaveMeta, 'id' | 'kind' | 'slot' | 'savedAt' | 'bytes' | 'dataKey'>;

export const MANUAL_SLOTS = 6;
/** Section 19: keep the last three autosaves. */
export const AUTOSAVES_KEPT = 3;

const INDEX_KEY = 'mandate.saves.index.v1';
const payloadKey = (id: string): string => `mandate.saves.data.${id}`;
const dataKeyOf = (m: SaveMeta): string => m.dataKey ?? payloadKey(m.id);
/** The key a new payload for `id` goes to: one of two, never the one the saved entry uses. */
function freeKey(id: string, current: SaveMeta | undefined): string {
  const main = payloadKey(id);
  return current && dataKeyOf(current) === main ? `${main}.b` : main;
}

export function canManualSave(policy: SavePolicy): boolean {
  return policy === 'free' || policy === 'termCheckpoint';
}

/**
 * Whether moving from one point of the run to the next should write an autosave: every phase on
 * the autosave tiers, and once per term (a checkpoint) on the free tiers. A finished run is never
 * autosaved.
 */
export function shouldAutosave(
  policy: SavePolicy,
  before: { term: number; phase: string; tick: number },
  after: { term: number; phase: string; tick: number },
): boolean {
  if (after.phase === 'GameOver') return false;
  if (policy === 'autosavePhase' || policy === 'singleAutosave')
    return after.phase !== before.phase || after.tick !== before.tick;
  return after.term !== before.term;
}

// ---------------------------------------------------------------------------------------------
// The index
// ---------------------------------------------------------------------------------------------

export function listSaves(store: StorageAdapter = webStorage): SaveMeta[] {
  const raw = store.load(INDEX_KEY);
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as SaveMeta[];
    if (!Array.isArray(list)) return [];
    return list
      .filter((m) => m && typeof m.id === 'string' && typeof m.savedAt === 'number')
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

/** Write a value and read it back: a full store drops a write silently through the adapter. */
function writeChecked(key: string, value: string, store: StorageAdapter): boolean {
  store.save(key, value);
  return store.load(key) === value;
}

function writeIndex(list: SaveMeta[], store: StorageAdapter): boolean {
  return writeChecked(INDEX_KEY, JSON.stringify(list), store);
}

/** Take saves off the index, then remove their payloads (kept if the index cannot be written). */
function dropSaves(gone: (m: SaveMeta) => boolean, store: StorageAdapter): void {
  const list = listSaves(store);
  const drop = list.filter(gone);
  if (drop.length === 0) return;
  const kept = list.filter((m) => !drop.includes(m));
  if (writeIndex(kept, store)) for (const m of drop) store.remove(dataKeyOf(m));
}

/**
 * Save work runs one job at a time, in the order it was asked for. Packing is asynchronous, so
 * two quick autosaves could otherwise finish in the wrong order and prune the newer one.
 */
let tail: Promise<unknown> = Promise.resolve();
function inOrder<T>(job: () => T | Promise<T>): Promise<T> {
  const run = tail.then(job);
  tail = run.catch(() => undefined);
  return run;
}

/** The most recent save of any kind (the main menu's Continue), or null. */
export function latestSave(store: StorageAdapter = webStorage): SaveMeta | null {
  return listSaves(store)[0] ?? null;
}

export function deleteSave(id: string, store: StorageAdapter = webStorage): void {
  dropSaves((m) => m.id === id, store);
}

/**
 * Drop every save of a run (Day 50: a lost run cannot be reloaded): at once, and again after any
 * save still being written, which would otherwise bring the run back.
 */
export function deleteRun(runId: string, store: StorageAdapter = webStorage): Promise<void> {
  const drop = (): void => dropSaves((m) => m.runId === runId, store);
  drop();
  return inOrder(drop);
}

// ---------------------------------------------------------------------------------------------
// Packing (gzip + base64), injectable so tests can run without CompressionStream
// ---------------------------------------------------------------------------------------------

export interface Codec {
  pack(text: string): Promise<string>;
  unpack(packed: string): Promise<string>;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK)
    s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: GenericTransformStream): Promise<Uint8Array> {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** gzip through the platform's CompressionStream (WebView2 and Node 18+ both have it). */
export const gzipCodec: Codec = {
  async pack(text) {
    const gz = await pipe(new TextEncoder().encode(text), new CompressionStream('gzip'));
    return `gz:${toBase64(gz)}`;
  },
  async unpack(packed) {
    if (!packed.startsWith('gz:')) return packed;
    const raw = await pipe(fromBase64(packed.slice(3)), new DecompressionStream('gzip'));
    return new TextDecoder().decode(raw);
  },
};

// ---------------------------------------------------------------------------------------------
// Writing and reading
// ---------------------------------------------------------------------------------------------

export class SaveWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SaveWriteError';
  }
}

export interface WriteOptions {
  store?: StorageAdapter;
  codec?: Codec;
  now?: number;
}

/**
 * Write a save. A manual save takes a slot (overwriting what was there). An autosave is added and
 * the oldest are pruned: the last AUTOSAVES_KEPT overall, and only one for a single-autosave run.
 */
export async function writeSave(
  kind: SaveKind,
  slot: number,
  summary: SaveSummary,
  text: string,
  opts: WriteOptions = {},
): Promise<SaveMeta> {
  const store = opts.store ?? webStorage;
  const codec = opts.codec ?? gzipCodec;
  const now = opts.now ?? Date.now();
  if (kind === 'manual' && !canManualSave(summary.policy))
    throw new SaveWriteError('manual saves are off at this difficulty');
  if (kind === 'manual' && (slot < 1 || slot > MANUAL_SLOTS))
    throw new SaveWriteError(`no manual slot ${slot}`);
  return inOrder(async () => {
    const packed = await codec.pack(text);
    const meta: SaveMeta = {
      ...summary,
      id: kind === 'manual' ? `slot${slot}` : `auto-${summary.runId}-${now.toString(36)}`,
      kind,
      slot: kind === 'manual' ? slot : 0,
      savedAt: now,
      bytes: packed.length,
    };
    return commit(meta, packed, store);
  });
}

/** Store a packed save: new payload, then the index, then remove what it replaced or pruned. */
function commit(entry: SaveMeta, packed: string, store: StorageAdapter): SaveMeta {
  const list = listSaves(store);
  const replaced = list.find((m) => m.id === entry.id);
  const meta: SaveMeta = { ...entry, dataKey: freeKey(entry.id, replaced) };
  const key = dataKeyOf(meta);
  const kept = [meta, ...list.filter((m) => m !== replaced)];
  const drop = new Set<SaveMeta>(replaced ? [replaced] : []);
  if (meta.kind === 'auto') {
    const keepForRun = meta.policy === 'singleAutosave' ? 1 : AUTOSAVES_KEPT;
    const autos = kept.filter((m) => m.kind === 'auto');
    for (const m of autos.filter((m) => m.runId === meta.runId).slice(keepForRun)) drop.add(m);
    for (const m of autos.filter((m) => !drop.has(m)).slice(AUTOSAVES_KEPT)) drop.add(m);
  }
  if (
    !writeChecked(key, packed, store) ||
    !writeIndex(
      kept.filter((m) => !drop.has(m)),
      store,
    )
  ) {
    store.remove(key);
    throw new SaveWriteError('the save could not be written (storage full or unavailable)');
  }
  for (const m of drop) store.remove(dataKeyOf(m));
  return meta;
}

/** The canonical save text, or null when the save is gone or unreadable. */
export async function readSave(
  id: string,
  opts: { store?: StorageAdapter; codec?: Codec } = {},
): Promise<string | null> {
  const store = opts.store ?? webStorage;
  const meta = listSaves(store).find((m) => m.id === id);
  const packed = store.load(meta ? dataKeyOf(meta) : payloadKey(id));
  if (!packed) return null;
  try {
    return await (opts.codec ?? gzipCodec).unpack(packed);
  } catch {
    return null;
  }
}

/** A fresh run id (client-side: the wall clock is fine here, it never reaches the engine). */
export function newRunId(): string {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}
