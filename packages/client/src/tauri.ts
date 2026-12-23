/**
 * The desktop shell (src-tauri), and the only place that talks to it. The commands are listed in
 * src-tauri/build.rs and allowed one by one in src-tauri/capabilities/default.json.
 */
interface Internals {
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  transformCallback: (fn: (event: unknown) => void) => number;
}

const internals = (): Internals | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as Window & { __TAURI_INTERNALS__?: Internals }).__TAURI_INTERNALS__;

/** True in the game's own window; false in the dev browser. */
export const isDesktop = (): boolean => typeof internals()?.invoke === 'function';

export type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

export const invoke: Invoke = async <T>(cmd: string, args?: Record<string, unknown>) => {
  const shell = internals();
  if (!shell) throw new Error('no desktop shell');
  return (await shell.invoke(cmd, args)) as T;
};

/** Close the window now. */
export const closeWindow = (): Promise<void> => invoke('shell_close');

/** Hear that the player wants to close the window. The shell waits a moment for `closeWindow`. */
export function onClosing(fn: () => void): void {
  const shell = internals();
  if (!shell) return;
  void shell.invoke('plugin:event|listen', {
    event: 'mandate-closing',
    target: { kind: 'Any' },
    handler: shell.transformCallback(fn),
  });
}
