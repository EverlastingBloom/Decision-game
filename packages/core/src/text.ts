/**
 * Words belong to the screen (section 19: content and engine reference string keys). Where the
 * engine names something, it writes a label: `@key`, or `@key|name=value|...` when the sentence
 * has parts. A value that starts with `@` is a label itself, so "Repeal of {law}" can name a bill
 * that is a sentence too. Labels are plain strings, so events, saves and hashes hold them as they
 * are, and whoever shows one calls `renderText` (D-147).
 *
 * Text without the `@` is shown as it stands: names, and the English in saves from before D-147.
 */
export type Label = string;

const MARK = '@';
const ESCAPES: readonly [string, string][] = [
  ['%', '%25'], // first: the others contain it
  ['|', '%7C'],
  ['=', '%3D'],
];
const escape = (s: string): string => ESCAPES.reduce((x, [a, b]) => x.split(a).join(b), s);
const unescape = (s: string): string =>
  [...ESCAPES].reverse().reduce((x, [a, b]) => x.split(b).join(a), s);

/** Write a label. Values are names, numbers, or labels. */
export function label(key: string, values: Readonly<Record<string, string | number>> = {}): Label {
  return (
    MARK +
    key +
    Object.entries(values)
      .map(([k, v]) => `|${k}=${escape(String(v))}`)
      .join('')
  );
}

export const isLabel = (s: string): boolean => s.startsWith(MARK);

export function parseLabel(s: Label): { key: string; values: Record<string, string> } {
  const [key = '', ...parts] = s.slice(MARK.length).split('|');
  const values: Record<string, string> = {};
  for (const p of parts) {
    const at = p.indexOf('=');
    if (at > 0) values[p.slice(0, at)] = unescape(p.slice(at + 1));
  }
  return { key, values };
}

/** Put values in the `{name}` places of a sentence; a place without a value stays. */
export const fillText = (text: string, values: Readonly<Record<string, string | number>>): string =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));

/** A label in words, or any other text as it stands. `lookup` finds the sentence for a key. */
export function renderText(s: string, lookup: (key: string) => string): string {
  if (!isLabel(s)) return s;
  const { key, values } = parseLabel(s);
  const words: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) words[k] = renderText(v, lookup);
  return fillText(lookup(key), words);
}

/**
 * The same value with every label in it put in words. Parts without a label are shared, not
 * copied, so this costs little on a view that is mostly numbers.
 */
export function renderDeep<T>(value: T, lookup: (key: string) => string): T {
  if (typeof value === 'string') return renderText(value, lookup) as T;
  if (Array.isArray(value)) {
    let out: unknown[] | null = null;
    for (let i = 0; i < value.length; i++) {
      const next = renderDeep(value[i] as unknown, lookup);
      if (next !== value[i]) (out ??= value.slice())[i] = next;
    }
    return (out ?? value) as T;
  }
  if (value !== null && typeof value === 'object') {
    let out: Record<string, unknown> | null = null;
    for (const [k, v] of Object.entries(value)) {
      const next = renderDeep(v as unknown, lookup);
      if (next !== v) (out ??= { ...(value as Record<string, unknown>) })[k] = next;
    }
    return (out ?? value) as T;
  }
  return value;
}
