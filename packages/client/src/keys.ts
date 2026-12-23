/**
 * The keys (section 18 `InputMap`, D-146): one table of what a key does, which the player can
 * change in Settings. Escape always goes back and Enter always presses, so nobody can lock
 * themselves out. A digit means the key in the digit row, on every keyboard layout.
 */
import { t } from './session';
import { isBrowserKey } from './desktop';

export const ACTIONS = [
  'endPhase',
  'room1',
  'room2',
  'room3',
  'room4',
  'room5',
  'room6',
  'inbox',
] as const;
export type Action = (typeof ACTIONS)[number];
export type Keymap = Record<Action, string>;

export const DEFAULT_KEYS: Readonly<Keymap> = {
  endPhase: ' ',
  room1: '1',
  room2: '2',
  room3: '3',
  room4: '4',
  room5: '5',
  room6: '6',
  inbox: 'i',
};

export type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'
>;

/** The key as the table stores it. */
export function keyOf(e: Pick<KeyPress, 'key' | 'code'>): string {
  return /^Digit(\d)$/.exec(e.code)?.[1] ?? e.key.toLowerCase();
}

/** One printable character: what a game key can be. */
export const isGameKey = (key: string): boolean => [...key].length === 1 && !/\p{C}/u.test(key);

export function actionFor(e: KeyPress, keys: Keymap): Action | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const key = keyOf(e);
  return ACTIONS.find((a) => keys[a] === key) ?? null;
}

export type Refusal = { why: 'reserved' } | { why: 'taken'; by: Action };

/** Can this action have this key? Null when it can. */
export function refuseKey(e: KeyPress, action: Action, keys: Keymap): Refusal | null {
  const key = keyOf(e);
  if (e.ctrlKey || e.metaKey || e.altKey || !isGameKey(key) || isBrowserKey(e))
    return { why: 'reserved' };
  const by = ACTIONS.find((a) => a !== action && keys[a] === key);
  return by ? { why: 'taken', by } : null;
}

/** Stored keys, made whole: anything unusable or doubled gives the whole table its defaults. */
export function readKeys(raw: unknown): Keymap {
  const kept = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<Action, unknown>>;
  const keys = { ...DEFAULT_KEYS };
  for (const a of ACTIONS) {
    const k = kept[a];
    if (typeof k === 'string' && isGameKey(k)) keys[a] = k;
  }
  return new Set(Object.values(keys)).size === ACTIONS.length ? keys : { ...DEFAULT_KEYS };
}

/** What is printed on the key. */
export const keyLabel = (key: string): string =>
  key === ' ' ? t('ui.key.space') : key.toUpperCase();
