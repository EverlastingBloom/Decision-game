/**
 * What the game keeps between runs, and where (CLAUDE.md platform rule: never straight to a
 * browser API). Slice 7b (D-140).
 *
 * A `StorageBackend` is the device: named records, every call asynchronous, every failure thrown
 * as a `StorageError` with a code the player can be told about. A `Device` sits on top. It holds
 * the profile (settings and the KnowledgeBase) and the save list in memory, so screens read them
 * at once, and it sends every write to the backend in the order it was asked for. `hydrate`
 * (hydrate.ts) fills it before the first screen is drawn.
 */
import type { KnowledgeBase } from '@mandate/core';
import type { SaveMeta } from './saves';

export const STORAGE_ERROR_CODES = [
  'full',
  'denied',
  'missing',
  'corrupt',
  /** Another copy of the game has the files. */
  'busy',
  'unknown',
] as const;
export type StorageErrorCode = (typeof STORAGE_ERROR_CODES)[number];
export const isStorageErrorCode = (x: unknown): x is StorageErrorCode =>
  (STORAGE_ERROR_CODES as readonly unknown[]).includes(x);

export class StorageError extends Error {
  constructor(
    readonly code: StorageErrorCode,
    detail = '',
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'StorageError';
  }
}

/** Any thrown value as a StorageError (`unknown` when it is not one already). */
export function storageErrorOf(e: unknown): StorageError {
  if (e instanceof StorageError) return e;
  return new StorageError('unknown', e instanceof Error ? e.message : String(e));
}

/** The device. Every write either lands completely or throws; it never half-writes. */
export interface StorageBackend {
  /** The record's text, or null when there is none. */
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
  append(name: string, line: string): Promise<void>;
  /** Removing a record that is not there is not an error. */
  remove(name: string): Promise<void>;
  /** The names of every record that starts with `prefix`, sorted. */
  list(prefix: string): Promise<string[]>;
}

/** Lives as long as the page: tests, and the stand-in until `hydrate` has run. */
export function memoryBackend(
  data = new Map<string, string>(),
): StorageBackend & { data: Map<string, string> } {
  return {
    data,
    read: async (name) => data.get(name) ?? null,
    write: async (name, text) => void data.set(name, text),
    append: async (name, line) => void data.set(name, `${data.get(name) ?? ''}${line}\n`),
    remove: async (name) => void data.delete(name),
    list: async (prefix) => [...data.keys()].filter((k) => k.startsWith(prefix)).sort(),
  };
}

const WEB_PREFIX = 'mandate/';

function webError(e: unknown): StorageError {
  const name = e instanceof Error ? e.name : '';
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED')
    return new StorageError('full');
  if (name === 'SecurityError') return new StorageError('denied');
  return storageErrorOf(e);
}

/**
 * The page's localStorage: the dev browser. The .exe keeps files (storage-tauri.ts).
 * The spec names IndexedDB for the web build, but the game ships only as an .exe (D-053).
 */
export function webBackend(open: () => Storage = () => window.localStorage): StorageBackend {
  const use = async <T>(job: (s: Storage) => T): Promise<T> => {
    try {
      return job(open());
    } catch (e) {
      throw webError(e);
    }
  };
  return {
    read: (name) => use((s) => s.getItem(WEB_PREFIX + name)),
    write: (name, text) => use((s) => s.setItem(WEB_PREFIX + name, text)),
    append: (name, line) =>
      use((s) => s.setItem(WEB_PREFIX + name, `${s.getItem(WEB_PREFIX + name) ?? ''}${line}\n`)),
    remove: (name) => use((s) => s.removeItem(WEB_PREFIX + name)),
    list: (prefix) =>
      use((s) =>
        Array.from({ length: s.length }, (_, i) => s.key(i) ?? '')
          .filter((k) => k.startsWith(WEB_PREFIX + prefix))
          .map((k) => k.slice(WEB_PREFIX.length))
          .sort(),
      ),
  };
}

// ---------------------------------------------------------------------------------------------
// The device
// ---------------------------------------------------------------------------------------------

export const PROFILE = 'profile.json';

/** Section 19: one `profile` record for everything that is not a run. */
export interface Profile {
  v: 1;
  /** As stored; settings.tsx checks every field. */
  settings: unknown;
  /** As stored; `loadKnowledge` checks it. */
  knowledge: unknown;
  /** Set once the records of builds before 7b have been brought over. */
  importedFrom: string | null;
}

const emptyProfile = (): Profile => ({
  v: 1,
  settings: null,
  knowledge: null,
  importedFrom: null,
});

/** The profile in `text`, or null when it is not one. */
function parseProfile(text: string | null): Profile | null {
  if (!text) return null;
  try {
    const p = JSON.parse(text) as Partial<Profile> | null;
    if (!p || typeof p !== 'object' || p.v !== 1) return null;
    return {
      v: 1,
      settings: p.settings ?? null,
      knowledge: p.knowledge ?? null,
      importedFrom: typeof p.importedFrom === 'string' ? p.importedFrom : null,
    };
  } catch {
    return null;
  }
}

export class Device {
  profile: Profile = emptyProfile();
  /** Newest first. Kept by saves.ts. */
  saves: SaveMeta[] = [];
  /** Ids of listed saves whose payload is gone or damaged. */
  damaged: ReadonlySet<string> = new Set();
  /** Another copy of the game has the files: nothing can be read or kept. */
  busy = false;
  /** The stored profile could not be read, so it must not be overwritten unseen. */
  private unread = false;
  private tail: Promise<unknown> = Promise.resolve();
  private profileJob: Promise<void> | null = null;
  private listener: ((e: StorageError) => void) | null = null;
  private unheard: StorageError | null = null;

  constructor(readonly backend: StorageBackend) {}

  /**
   * Storage work runs one job at a time, in the order it was asked for. Packing a save is
   * asynchronous, so two quick autosaves could otherwise finish in the wrong order and prune the
   * newer one.
   */
  inOrder<T>(job: () => T | Promise<T>): Promise<T> {
    const run = this.tail.then(job);
    this.tail = run.catch(() => undefined);
    return run;
  }

  /** Resolves when everything asked for so far has been written or has failed. */
  async settled(): Promise<void> {
    let seen: Promise<unknown>;
    do {
      seen = this.tail;
      await seen;
    } while (seen !== this.tail);
  }

  /** Who tells the player about a failure that no dialog is waiting for. */
  listen(fn: ((e: StorageError) => void) | null): void {
    this.listener = fn;
    if (fn && this.unheard) {
      const e = this.unheard;
      this.unheard = null;
      fn(e);
    }
  }

  report(e: unknown): void {
    const err = storageErrorOf(e);
    if (this.listener) this.listener(err);
    else this.unheard = err;
  }

  async readProfile(): Promise<void> {
    try {
      this.profile = parseProfile(await this.backend.read(PROFILE)) ?? emptyProfile();
      this.unread = false;
    } catch (e) {
      const { code } = storageErrorOf(e);
      this.busy = code === 'busy';
      // A damaged record holds nothing to protect; any other failure may pass.
      this.unread = code !== 'corrupt';
      this.report(e);
    }
  }

  /**
   * Store the profile as it stands when its turn comes, so a dragged slider is one or two writes
   * rather than fifty. Never rejects: a failure goes to `report`.
   */
  saveProfile(): Promise<void> {
    this.profileJob ??= this.inOrder(async () => {
      this.profileJob = null;
      try {
        await this.writeProfile();
      } catch (e) {
        this.report(e);
      }
    });
    return this.profileJob;
  }

  /** Inside a job only. Throws. */
  async writeProfile(): Promise<void> {
    if (this.unread) {
      // It could not be read at the start (a file held open, say). Look again before replacing it:
      // what this session has not set itself comes from the stored record.
      const kept = parseProfile(await this.backend.read(PROFILE));
      this.unread = false;
      if (kept)
        this.profile = {
          v: 1,
          settings: this.profile.settings ?? kept.settings,
          knowledge: this.profile.knowledge ?? kept.knowledge,
          importedFrom: this.profile.importedFrom ?? kept.importedFrom,
        };
    }
    await this.backend.write(PROFILE, JSON.stringify(this.profile));
  }
}

let current = new Device(memoryBackend());

/** The device in use. Until `hydrate` has run it is an empty one in memory. */
export const device = (): Device => current;
export function useDevice(dev: Device): void {
  current = dev;
}

// ---------------------------------------------------------------------------------------------
// The KnowledgeBase
// ---------------------------------------------------------------------------------------------

/** What earlier runs taught you (null on a first run, or if the record is unusable). */
export function loadKnowledge(dev: Device = device()): KnowledgeBase | null {
  const kb = dev.profile.knowledge as KnowledgeBase | null;
  return kb && typeof kb === 'object' && typeof kb.runsCompleted === 'number' && kb.entries
    ? kb
    : null;
}

/** Keep what this run taught you for the next one. */
export function saveKnowledge(kb: KnowledgeBase, dev: Device = device()): Promise<void> {
  dev.profile = { ...dev.profile, knowledge: kb };
  return dev.saveProfile();
}

/** Forget every run (a clean slate: no Field Manual, no legend). */
export function forgetKnowledge(dev: Device = device()): Promise<void> {
  dev.profile = { ...dev.profile, knowledge: null };
  return dev.saveProfile();
}
