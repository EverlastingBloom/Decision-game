/** Every storage backend behind one table, so each storage test runs on all of them (slice 7b). */
import {
  Device,
  memoryBackend,
  StorageError,
  webBackend,
  type StorageBackend,
  type StorageErrorCode,
} from '../src/storage';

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
