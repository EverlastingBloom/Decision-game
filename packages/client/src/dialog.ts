/**
 * One rule for every dialog (section 18, D-148): focus moves in when it opens, Tab stays inside,
 * Escape closes it, and focus goes back to what opened it. Dialogs stack, and only the top one
 * hears the keyboard.
 */
import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

interface Layer {
  /** True when the key was for this layer. */
  onKey: (e: KeyboardEvent) => boolean;
  /** The game's own keys (rooms, next phase) still work behind it. */
  gameKeys: boolean;
}

const layers: Layer[] = [];

function onKey(e: KeyboardEvent): void {
  if (!layers.at(-1)?.onKey(e)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}

/** Put a layer on top of the others; returns how to take it off. */
export function pushLayer(layer: Layer): () => void {
  if (layers.length === 0) window.addEventListener('keydown', onKey, { capture: true });
  layers.push(layer);
  return () => {
    layers.splice(layers.indexOf(layer), 1);
    if (layers.length === 0) window.removeEventListener('keydown', onKey, { capture: true });
  };
}

/** Something is open that keeps the game's keys to itself. */
export const keysTaken = (): boolean => layers.some((l) => !l.gameKeys);

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]';

const inside = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.tabIndex >= 0 && el.checkVisibility(),
  );

/** The element Tab goes to from `at`, or null to let the browser move by itself. */
export function nextInTrap<T>(all: readonly T[], at: T | null, back: boolean): T | null {
  const i = at === null ? -1 : all.indexOf(at);
  if (all.length === 0) return null;
  if (i < 0) return (back ? all.at(-1) : all[0]) ?? null;
  if (back && i === 0) return all.at(-1) ?? null;
  if (!back && i === all.length - 1) return all[0] ?? null;
  return null;
}

export interface DialogOptions {
  /** Escape. Without it the dialog cannot be closed by key (the Post-Mortem). */
  onClose?: (() => void) | undefined;
  gameKeys?: boolean;
  /** Focus moves in again when this changes (another person's file in the same drawer). */
  subject?: string;
}

/** Give the returned ref to the element with `role="dialog"`. */
export function useDialog<T extends HTMLElement>(opts: DialogOptions = {}): RefObject<T> {
  const ref = useRef<T>(null);
  const latest = useRef(opts);
  latest.current = opts;

  useLayoutEffect(() => {
    const opener = document.activeElement;
    const off = pushLayer({
      gameKeys: opts.gameKeys ?? false,
      onKey: (e) => {
        const root = ref.current;
        const { onClose } = latest.current;
        if (e.key === 'Escape' && onClose) {
          onClose();
          return true;
        }
        if (e.key !== 'Tab' || !root) return false;
        const to = nextInTrap(
          inside(root),
          document.activeElement as HTMLElement | null,
          e.shiftKey,
        );
        to?.focus();
        return to !== null;
      },
    });
    return () => {
      off();
      // After this render: the opener may be part of what comes back.
      queueMicrotask(() => {
        const lost = document.activeElement === null || document.activeElement === document.body;
        if (lost && opener instanceof Element && opener.isConnected)
          (opener as HTMLElement | SVGElement).focus();
      });
    };
  }, []);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const to = root.querySelector<HTMLElement>('[data-first-focus]') ?? inside(root)[0] ?? root;
    if (to === root) root.tabIndex = -1;
    to.focus();
  }, [opts.subject]);

  return ref;
}
