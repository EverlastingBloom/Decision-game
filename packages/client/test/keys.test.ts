/** The key table (D-146): every action has one key, and no player can lock themselves out. */
import { describe, expect, it } from 'vitest';
import {
  actionFor,
  ACTIONS,
  DEFAULT_KEYS,
  keyLabel,
  keyOf,
  readKeys,
  refuseKey,
  type KeyPress,
} from '../src/keys';
import { t } from '../src/session';

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code: '',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...more,
});

describe('the key table', () => {
  it('gives every action a name and a key of its own', () => {
    expect(new Set(Object.values(DEFAULT_KEYS)).size).toBe(ACTIONS.length);
    for (const a of ACTIONS) {
      expect(actionFor(press(DEFAULT_KEYS[a]), DEFAULT_KEYS)).toBe(a);
      expect(t(`ui.controls.${a}`)).not.toMatch(/^ui\./);
      expect(keyLabel(DEFAULT_KEYS[a]).trim()).not.toBe('');
    }
  });

  it('reads the digit row by its place, so rooms open on a French keyboard too', () => {
    expect(keyOf({ key: '&', code: 'Digit1' })).toBe('1');
    expect(keyOf({ key: '1', code: 'Numpad1' })).toBe('1');
    expect(keyOf({ key: 'Q', code: 'KeyA' })).toBe('q');
  });

  it('leaves key combinations to others', () => {
    expect(actionFor(press('1', { ctrlKey: true }), DEFAULT_KEYS)).toBeNull();
    expect(actionFor(press('1', { altKey: true }), DEFAULT_KEYS)).toBeNull();
  });

  it('refuses keys that go back, press, move, or belong to another action', () => {
    for (const key of ['Escape', 'Enter', 'Tab', 'ArrowUp', 'F5', 'F1', 'Delete', 'Dead'])
      expect(refuseKey(press(key), 'inbox', DEFAULT_KEYS), key).toEqual({ why: 'reserved' });
    expect(refuseKey(press('r', { ctrlKey: true }), 'inbox', DEFAULT_KEYS)?.why).toBe('reserved');
    expect(refuseKey(press('2'), 'inbox', DEFAULT_KEYS)).toEqual({ why: 'taken', by: 'room2' });
    expect(refuseKey(press('i'), 'inbox', DEFAULT_KEYS)).toBeNull();
    for (const key of ['q', 'é', 'ж', ';', ' '])
      expect(refuseKey(press(key), 'endPhase', DEFAULT_KEYS), key).toBeNull();
  });

  it('makes a stored table whole, and drops one that cannot be used', () => {
    expect(readKeys(null)).toEqual(DEFAULT_KEYS);
    expect(readKeys({ inbox: 'q', room1: 7, other: 'x' })).toEqual({ ...DEFAULT_KEYS, inbox: 'q' });
    expect(readKeys({ inbox: 'Escape' })).toEqual(DEFAULT_KEYS);
    expect(readKeys({ inbox: '1' })).toEqual(DEFAULT_KEYS); // two actions on one key
    expect(readKeys({ room1: '2', room2: '1' })).toMatchObject({ room1: '2', room2: '1' });
  });
});
