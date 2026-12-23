/** Files in the game's own folder, through the shell's store commands (src-tauri/src/store.rs). */
import { isStorageErrorCode, StorageError, storageErrorOf, type StorageBackend } from './storage';
import { invoke, type Invoke } from './tauri';

export function tauriBackend(call: Invoke = invoke): StorageBackend {
  /** The shell answers a failure with a bare StorageErrorCode. */
  const ask = async <T>(cmd: string, args: Record<string, unknown>): Promise<T> => {
    try {
      return await call<T>(cmd, args);
    } catch (e) {
      throw isStorageErrorCode(e) ? new StorageError(e) : storageErrorOf(e);
    }
  };
  const tell = async (cmd: string, args: Record<string, unknown>): Promise<void> => {
    await ask(cmd, args);
  };
  return {
    read: (name) => ask<string | null>('store_read', { name }),
    write: (name, text) => tell('store_write', { name, text }),
    append: (name, line) => tell('store_append', { name, line }),
    remove: (name) => tell('store_remove', { name }),
    list: (prefix) => ask<string[]>('store_list', { prefix }),
  };
}
