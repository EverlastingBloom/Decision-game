/**
 * StorageAdapter (CLAUDE.md platform rule): everything the game keeps between runs goes through
 * here, never straight to a browser API, so the desktop build can swap in its own store (the
 * Tauri app data folder) without touching game code. M9 slice 6 keeps the KnowledgeBase (the
 * Field Manual and your legend) between runs; save games and the tier's save policy follow.
 */
import type { KnowledgeBase } from '@mandate/core';

export interface StorageAdapter {
  load(key: string): string | null;
  save(key: string, value: string): void;
  remove(key: string): void;
}

/**
 * The default store. In the WebView2 desktop shell this lives in the app's own data folder; in
 * the dev browser it is the page's storage. Failures (storage off, quota) never break the game.
 */
export const webStorage: StorageAdapter = {
  load(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  save(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* unavailable: the value lasts for this session only */
    }
  },
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* nothing to remove */
    }
  },
};

const KNOWLEDGE_KEY = 'mandate.knowledge.v1';

/** What earlier runs taught you (null on a first run, or if the record is unreadable). */
export function loadKnowledge(store: StorageAdapter = webStorage): KnowledgeBase | null {
  const raw = store.load(KNOWLEDGE_KEY);
  if (!raw) return null;
  try {
    const kb = JSON.parse(raw) as KnowledgeBase;
    return kb && typeof kb.runsCompleted === 'number' && kb.entries ? kb : null;
  } catch {
    return null;
  }
}

/** Keep what this run taught you for the next one. */
export function saveKnowledge(kb: KnowledgeBase, store: StorageAdapter = webStorage): void {
  store.save(KNOWLEDGE_KEY, JSON.stringify(kb));
}

/** Forget every run (a clean slate: no Field Manual, no legend). */
export function forgetKnowledge(store: StorageAdapter = webStorage): void {
  store.remove(KNOWLEDGE_KEY);
}
