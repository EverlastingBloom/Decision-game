/**
 * Desktop feel (D-088): the shipped game is a Windows program (D-053), so the page behaviours a
 * browser adds are switched off. No browser right-click menu (right-click belongs to the game),
 * no dragging pictures or links out of the window, and, in release builds, no browser shortcuts
 * (reload, find, print, save page, view source, history, caret browsing, developer tools).
 * Text inputs keep their own editing menu and keys. Text selection is turned off in CSS.
 */

/** Keys a browser would act on. Lower-case `key` with modifiers, as `ctrl+r`, `f5`. */
const BROWSER_KEYS = new Set([
  'f3',
  'f5',
  'f7',
  'f12',
  'ctrl+r',
  'ctrl+shift+r',
  'ctrl+f',
  'ctrl+g',
  'ctrl+shift+g',
  'ctrl+p',
  'ctrl+s',
  'ctrl+u',
  'ctrl+j',
  'ctrl+h',
  'ctrl+o',
  'ctrl+n',
  'ctrl+t',
  'ctrl+w',
  'ctrl+shift+i',
  'ctrl+shift+j',
  'ctrl+shift+c',
  'ctrl+=',
  'ctrl++',
  'ctrl+-',
  'ctrl+0',
  'alt+arrowleft',
  'alt+arrowright',
  'browserback',
  'browserforward',
  'browserrefresh',
]);

export function keyName(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
): string {
  const mods = [
    e.ctrlKey || e.metaKey ? 'ctrl' : '',
    e.altKey ? 'alt' : '',
    e.shiftKey ? 'shift' : '',
  ].filter(Boolean);
  return [...mods, e.key.toLowerCase()].join('+');
}

export function isBrowserKey(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
): boolean {
  return BROWSER_KEYS.has(keyName(e));
}

function isEditable(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable;
}

/**
 * Install once at start-up. `blockKeys` is off in the dev harness so reload and developer tools
 * still work there; the browser menu stays reachable in dev with Shift + right-click.
 */
export function installDesktopFeel(opts: { blockKeys: boolean; dev: boolean }): void {
  window.addEventListener(
    'contextmenu',
    (e) => {
      if (isEditable(e.target)) return;
      if (opts.dev && e.shiftKey) return;
      e.preventDefault();
    },
    { capture: true },
  );
  window.addEventListener('dragstart', (e) => {
    if (!isEditable(e.target)) e.preventDefault();
  });
  // Middle-click auto-scroll and "open in new window" are browser things.
  window.addEventListener(
    'auxclick',
    (e) => {
      if (e.button === 1) e.preventDefault();
    },
    { capture: true },
  );
  window.addEventListener(
    'mousedown',
    (e) => {
      if (e.button === 1) e.preventDefault();
    },
    { capture: true },
  );
  if (opts.blockKeys) {
    window.addEventListener(
      'keydown',
      (e) => {
        if (isEditable(e.target) && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
          // Let inputs keep copy, paste, undo, select all.
          if (['a', 'c', 'v', 'x', 'z', 'y'].includes(e.key.toLowerCase())) return;
        }
        if (isBrowserKey(e)) e.preventDefault();
      },
      { capture: true },
    );
    // Ctrl + mouse wheel zooms the page in a browser; the game has its own size setting.
    window.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey) e.preventDefault();
      },
      { capture: true, passive: false },
    );
  }
}
