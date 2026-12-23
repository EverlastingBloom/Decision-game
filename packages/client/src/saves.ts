/**
 * Run saves (section 19): manual slots and rotating autosaves, one record each on the device.
 *
 * A save is the canonical `{ version, contentHash, rulesHash, seed, state }` text from core, gzipped and
 * base64-encoded (section 19: compress for storage), under a first line with its metadata. The
 * index record repeats every save's metadata so menus can show the list without opening a run; if
 * it is lost, those first lines rebuild it. A save never touches the one it replaces: the payload
 * goes to a name the index does not use, then the index is written, and only then is the old
 * payload removed. A write that fails at any point leaves every earlier save as it was.
 *
 * The tier's save policy (section 17) decides what is allowed: manual saves on Observer and
 * Statesman, an autosave every phase on Realpolitik, and one autosave and no manual saves on
 * Day 50. Observer and Statesman also keep a checkpoint at the start of each term.
 */
import type { RunRecord } from '@mandate/core';
import { device, StorageError, storageErrorOf, type Device } from './storage';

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
  /** The build that made it (D-142); older saves lack it. */
  build?: string;
  /** Packed payload length, for the list's "size" hint and quota checks. */
  bytes: number;
  /** The record that holds the payload. */
  file: string;
}

/** What the game knows about a run when it saves (taken from the view, never from the state). */
export type SaveSummary = Omit<SaveMeta, 'id' | 'kind' | 'slot' | 'savedAt' | 'bytes' | 'file'>;

export const MANUAL_SLOTS = 6;
/** Section 19: keep the last three autosaves. */
export const AUTOSAVES_KEPT = 3;

export const SAVES_DIR = 'saves/';
export const SAVES_INDEX = `${SAVES_DIR}index.json`;
const SAVE_EXT = '.sav';
/** Beside a payload: the run's setup and commands, packed (crash reports, D-142). Optional. */
const RUN_EXT = '.run';
const runFile = (payload: string): string => payload.slice(0, -SAVE_EXT.length) + RUN_EXT;
const EVENTS_EXT = '.events.jsonl';
/** Every event of a run (event-log.ts); it goes when the run's last save has gone. */
export const eventFile = (runId: string): string => `${SAVES_DIR}${runId}${EVENTS_EXT}`;
/** The record a new payload for `id` goes to: one of two, never the one the saved entry uses. */
function freeFile(id: string, current: SaveMeta | undefined): string {
  const main = `${SAVES_DIR}${id}${SAVE_EXT}`;
  return current?.file === main ? `${SAVES_DIR}${id}.b${SAVE_EXT}` : main;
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

const newestFirst = (list: SaveMeta[]): SaveMeta[] =>
  [...list].sort((a, b) => b.savedAt - a.savedAt);

const isMeta = (m: SaveMeta | null | undefined): m is SaveMeta =>
  !!m && typeof m.id === 'string' && typeof m.savedAt === 'number' && typeof m.file === 'string';

export function listSaves(dev: Device = device()): SaveMeta[] {
  return dev.saves;
}

/** Inside a job only. The list in memory changes only once the device has it. */
async function writeIndex(list: SaveMeta[], dev: Device): Promise<void> {
  const saves = newestFirst(list);
  await dev.backend.write(SAVES_INDEX, JSON.stringify({ v: 2, saves }));
  dev.saves = saves;
}

/** A stored save: its metadata on the first line, then the packed run. */
const payloadOf = (meta: SaveMeta, packed: string): string => `${JSON.stringify(meta)}\n${packed}`;

export function openPayload(text: string, file: string): { meta: SaveMeta; packed: string } | null {
  const cut = text.indexOf('\n');
  if (cut < 0) return null;
  try {
    const meta = { ...(JSON.parse(text.slice(0, cut)) as SaveMeta), file };
    return isMeta(meta) ? { meta, packed: text.slice(cut + 1) } : null;
  } catch {
    return null;
  }
}

/** Inside a job only. Store a packed save under `meta.file` and check that it can be read back. */
export async function storePayload(meta: SaveMeta, packed: string, dev: Device): Promise<void> {
  const text = payloadOf(meta, packed);
  await dev.backend.write(meta.file, text);
  if ((await dev.backend.read(meta.file)) !== text) throw new StorageError('corrupt', meta.file);
}

/** Inside a job only. Add saves to the index (the import of older builds' saves). */
export async function indexSaves(add: SaveMeta[], dev: Device): Promise<void> {
  if (add.length > 0) await writeIndex([...dev.saves, ...add], dev);
}

/**
 * Fill the save list from the device. A missing or unreadable index is rebuilt from the first
 * line of every payload; a payload that cannot be read is left alone and out of the list.
 */
export async function loadSaveIndex(dev: Device): Promise<void> {
  const parsed = await dev.backend
    .read(SAVES_INDEX)
    .then((raw) => (raw ? (JSON.parse(raw) as { v?: number; saves?: SaveMeta[] } | null) : null))
    .catch(() => null);
  if (parsed?.v === 2 && Array.isArray(parsed.saves)) {
    dev.saves = newestFirst(parsed.saves.filter(isMeta));
    return;
  }
  const found = new Map<string, SaveMeta>();
  try {
    for (const file of await dev.backend.list(SAVES_DIR)) {
      if (!file.endsWith(SAVE_EXT)) continue;
      const text = await dev.backend.read(file).catch(() => null);
      const meta = text ? openPayload(text, file)?.meta : null;
      // An overwrite cut short leaves two payloads for one slot: the newer one is whole too.
      if (meta && meta.savedAt >= (found.get(meta.id)?.savedAt ?? -Infinity))
        found.set(meta.id, meta);
    }
    dev.saves = newestFirst([...found.values()]);
    if (found.size > 0) await writeIndex(dev.saves, dev);
  } catch (e) {
    dev.report(e);
  }
}

/** The autosaves past what is kept, for each run and in all; `list` is newest first. */
function surplusAutos(list: SaveMeta[]): SaveMeta[] {
  const perRun = new Map<string, number>();
  let all = 0;
  return list.filter((m) => {
    if (m.kind !== 'auto') return false;
    const n = perRun.get(m.runId) ?? 0;
    if (n >= (m.policy === 'singleAutosave' ? 1 : AUTOSAVES_KEPT) || all >= AUTOSAVES_KEPT)
      return true;
    perRun.set(m.runId, n + 1);
    all += 1;
    return false;
  });
}

/**
 * Inside a job only. Payloads the index does not name: the game ended between two steps of a
 * write. A whole one goes back on the list (it may be the newest) and the usual rotation then
 * drops what is too many. A Day 50 autosave does not come back, because its run may be over, and
 * a file that is not one of ours is left alone.
 */
export async function adoptStrays(dev: Device): Promise<void> {
  const named = new Set(dev.saves.map((m) => m.file));
  const all = await dev.backend.list(SAVES_DIR);
  const strays = all.filter((f) => f.endsWith(SAVE_EXT) && !named.has(f));
  const found: SaveMeta[] = [];
  const gone: string[] = [];
  for (const file of strays) {
    const text = await dev.backend.read(file).catch(() => null);
    const opened = text ? openPayload(text, file) : null;
    if (!opened || opened.packed.length !== opened.meta.bytes) continue;
    const { meta } = opened;
    if (meta.policy === 'singleAutosave' && meta.kind === 'auto') gone.push(file);
    else if (dev.saves.some((m) => m.id === meta.id)) gone.push(file);
    else found.push(meta);
  }
  if (found.length > 0) {
    const list = newestFirst([...dev.saves, ...found]);
    const drop = new Set(surplusAutos(list));
    if (found.some((m) => !drop.has(m)))
      await writeIndex(
        list.filter((m) => !drop.has(m)),
        dev,
      );
    for (const m of drop) if (!dev.saves.includes(m)) gone.push(m.file);
  }
  for (const file of gone) await removeQuietly(file, dev);

  // What belongs to a payload or a run that is no longer there.
  const payloads = new Set(all.filter((f) => f.endsWith(SAVE_EXT)).map(runFile));
  const runs = new Set(dev.saves.map((m) => eventFile(m.runId)));
  for (const file of all)
    if (
      (file.endsWith(RUN_EXT) && !payloads.has(file)) ||
      (file.endsWith(EVENTS_EXT) && !runs.has(file))
    )
      await dev.backend.remove(file).catch(() => undefined);
}

/**
 * Inside a job only. Look at every payload, so the menus can say which saves are damaged and
 * Continue can pass them over. The packed text itself is checked when a run is loaded.
 */
export async function checkSaves(dev: Device): Promise<void> {
  const bad = new Set<string>();
  for (const m of dev.saves) {
    const text = await dev.backend.read(m.file).catch(() => null);
    if (!text || openPayload(text, m.file)?.packed.length !== m.bytes) bad.add(m.id);
  }
  dev.damaged = bad;
}

function markDamaged(id: string, damaged: boolean, dev: Device): void {
  if (dev.damaged.has(id) === damaged) return;
  const next = new Set(dev.damaged);
  if (damaged) next.add(id);
  else next.delete(id);
  dev.damaged = next;
}

/** Inside a job only. Take saves off the index, then remove their payloads. */
async function dropSaves(gone: (m: SaveMeta) => boolean, dev: Device): Promise<void> {
  const drop = dev.saves.filter(gone);
  if (drop.length === 0) return;
  await writeIndex(
    dev.saves.filter((m) => !drop.includes(m)),
    dev,
  );
  for (const m of drop) await removeQuietly(m.file, dev);
}

/** The index no longer names this payload, so failing to remove it costs only space. */
async function removeQuietly(file: string, dev: Device): Promise<void> {
  await dev.backend.remove(file).catch(() => undefined);
  await dev.backend.remove(runFile(file)).catch(() => undefined);
}

/** The most recent readable save of any kind (the main menu's Continue), or null. */
export function latestSave(dev: Device = device()): SaveMeta | null {
  return dev.saves.find((m) => !dev.damaged.has(m.id)) ?? null;
}

export const isDamaged = (m: SaveMeta, dev: Device = device()): boolean => dev.damaged.has(m.id);

/** Throws a StorageError when the device refuses; the save is then still there. */
export function deleteSave(id: string, dev: Device = device()): Promise<void> {
  return dev.inOrder(() => dropSaves((m) => m.id === id, dev));
}

/**
 * Drop every save of a run (Day 50: a lost run cannot be reloaded), after any save of it still
 * being written, which would otherwise bring the run back. It leaves the menus at once.
 */
export function deleteRun(runId: string, dev: Device = device()): Promise<void> {
  const mine = (m: SaveMeta): boolean => m.runId === runId;
  const hidden = dev.saves.filter(mine);
  dev.saves = dev.saves.filter((m) => !mine(m));
  return dev.inOrder(async () => {
    // Put back what was hidden, so the drop writes the index and removes the payloads.
    dev.saves = [...dev.saves, ...hidden.filter((h) => !dev.saves.some((m) => m.id === h.id))];
    try {
      await dropSaves(mine, dev);
    } catch (e) {
      dev.saves = dev.saves.filter((m) => !mine(m));
      dev.report(e);
    }
  });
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

/** A save the rules do not allow (the menus never offer one). Device failures are StorageErrors. */
export class SaveWriteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SaveWriteError';
  }
}

export interface WriteOptions {
  /** How the run came to be, kept beside the save. */
  run?: RunRecord;
  dev?: Device;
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
  const dev = opts.dev ?? device();
  const codec = opts.codec ?? gzipCodec;
  const now = opts.now ?? Date.now();
  if (kind === 'manual' && !canManualSave(summary.policy))
    throw new SaveWriteError('manual saves are off at this difficulty');
  if (kind === 'manual' && (slot < 1 || slot > MANUAL_SLOTS))
    throw new SaveWriteError(`no manual slot ${slot}`);
  return dev.inOrder(async () => {
    const packed = await codec.pack(text);
    const entry: SaveMeta = {
      ...summary,
      id: kind === 'manual' ? `slot${slot}` : `auto-${summary.runId}-${now.toString(36)}`,
      kind,
      slot: kind === 'manual' ? slot : 0,
      savedAt: now,
      bytes: packed.length,
      file: '',
    };
    const run = opts.run ? await codec.pack(JSON.stringify({ savedAt: now, run: opts.run })) : null;
    return commit(entry, packed, run, dev);
  });
}

/** Store a packed save: new payload, then the index, then remove what it replaced or pruned. */
async function commit(
  entry: SaveMeta,
  packed: string,
  run: string | null,
  dev: Device,
): Promise<SaveMeta> {
  const list = dev.saves;
  const replaced = list.find((m) => m.id === entry.id);
  const meta: SaveMeta = { ...entry, file: freeFile(entry.id, replaced) };
  const kept = [meta, ...list.filter((m) => m !== replaced)];
  const drop = new Set<SaveMeta>(replaced ? [replaced] : []);
  for (const m of surplusAutos(kept)) drop.add(m);
  try {
    await storePayload(meta, packed, dev);
    // Before the index, so a listed save has it. The save is good without it.
    if (run) await dev.backend.write(runFile(meta.file), run).catch(() => undefined);
    await writeIndex(
      kept.filter((m) => !drop.has(m)),
      dev,
    );
  } catch (e) {
    await removeQuietly(meta.file, dev);
    throw storageErrorOf(e);
  }
  markDamaged(meta.id, false, dev);
  for (const m of drop) await removeQuietly(m.file, dev);
  return meta;
}

/** The canonical save text. Throws a StorageError: `missing`, `corrupt`, or the device's own. */
export async function readSave(
  id: string,
  opts: { dev?: Device; codec?: Codec } = {},
): Promise<string> {
  const dev = opts.dev ?? device();
  try {
    return await unpackSave(id, dev, opts.codec ?? gzipCodec);
  } catch (e) {
    const err = storageErrorOf(e);
    if (err.code === 'corrupt' || err.code === 'missing') markDamaged(id, true, dev);
    throw err;
  }
}

/** The record beside a save, or null: an older build made it, or it is not this save's. */
export async function readRun(
  id: string,
  opts: { dev?: Device; codec?: Codec } = {},
): Promise<RunRecord | null> {
  const dev = opts.dev ?? device();
  const meta = dev.saves.find((m) => m.id === id);
  if (!meta) return null;
  try {
    const packed = await dev.inOrder(() => dev.backend.read(runFile(meta.file)));
    if (!packed) return null;
    const kept = JSON.parse(await (opts.codec ?? gzipCodec).unpack(packed)) as {
      savedAt?: number;
      run?: RunRecord;
    };
    return kept.savedAt === meta.savedAt && kept.run?.v === 1 && Array.isArray(kept.run.commands)
      ? kept.run
      : null;
  } catch {
    return null;
  }
}

async function unpackSave(id: string, dev: Device, codec: Codec): Promise<string> {
  // In turn: an autosave still being written may be about to replace this very payload.
  const packed = await dev.inOrder(async () => {
    const file = dev.saves.find((m) => m.id === id)?.file;
    const text = file ? await dev.backend.read(file) : null;
    if (!file || text === null) throw new StorageError('missing', id);
    return openPayload(text, file)?.packed;
  });
  if (!packed) throw new StorageError('corrupt', id);
  try {
    return await codec.unpack(packed);
  } catch {
    throw new StorageError('corrupt', id);
  }
}

/** A fresh run id (client-side: the wall clock is fine here, it never reaches the engine). */
export function newRunId(): string {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}
