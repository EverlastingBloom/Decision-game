/** Every storage backend behind one table, so each storage test runs on all of them (slice 7b). */
import {
  Device,
  memoryBackend,
  StorageError,
  webBackend,
  type StorageBackend,
  type StorageErrorCode,
} from '../src/storage';
import { tauriBackend } from '../src/storage-tauri';
import type { Invoke } from '../src/tauri';

/** The shell's store commands (src-tauri/src/store.rs) on a map: same names, same answers. */
export function fakeShell(data = new Map<string, string>()): Invoke {
  const commands: Record<string, (a: Record<string, string>) => unknown> = {
    store_read: (a) => data.get(a['name']!) ?? null,
    store_write: (a) => void data.set(a['name']!, a['text']!),
    store_append: (a) => void data.set(a['name']!, `${data.get(a['name']!) ?? ''}${a['line']!}\n`),
    store_remove: (a) => void data.delete(a['name']!),
    store_list: (a) => [...data.keys()].filter((k) => k.startsWith(a['prefix']!)).sort(),
  };
  // The rule of store.rs: a name outside it is refused, so the client must never send one.
  const good = /^((saves|logs|crash|reports)\/)?[a-z0-9_-]+(\.[a-z0-9]+)*$/;
  return async <T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> => {
    const run = commands[cmd];
    if (!run) throw `Command ${cmd} not found`;
    if ('name' in args && !good.test(String(args['name']))) throw 'denied';
    return run(args as Record<string, string>) as T;
  };
}

/** A browser's localStorage, with an optional limit on characters like the real one. */
export function fakeLocalStorage(limit = Infinity): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      const used = [...data].reduce((n, [a, b]) => n + (a === k ? 0 : a.length + b.length), 0);
      if (used + k.length + v.length > limit) {
        const e = new Error('full');
        e.name = 'QuotaExceededError';
        throw e;
      }
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
}

export const BACKENDS: [string, () => StorageBackend][] = [
  ['memory', () => memoryBackend()],
  [
    'web',
    () => {
      const s = fakeLocalStorage();
      return webBackend(() => s);
    },
  ],
  ['desktop', () => tauriBackend(fakeShell())],
];

export const deviceOn = (backend: StorageBackend): Device => new Device(backend);

/** The same device, but writes to matching names fail with `code`. */
export function broken(
  backend: StorageBackend,
  code: StorageErrorCode,
  hit: (name: string) => boolean = () => true,
): StorageBackend {
  return {
    ...backend,
    write: async (name, text) => {
      if (hit(name)) throw new StorageError(code);
      return backend.write(name, text);
    },
  };
}

export const payloads = async (dev: Device): Promise<string[]> =>
  (await dev.backend.list('saves/')).filter((n) => n.endsWith('.sav'));
