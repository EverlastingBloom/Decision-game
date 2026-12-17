/**
 * Pseudo-locale (M11 slice 3, D-126): a test build in which every string is accented and about
 * 35% longer, wrapped in brackets, so clipped or overflowing text and missing `t()` calls show up
 * before any real translation. Built with `vite build --mode pseudo` (`pnpm test:pseudo`); release
 * builds never include it: the mode check in `t()` is a build-time constant.
 *
 * `{param}` placeholders and the characters `\n` are kept as they are, so parameterized strings
 * still fill in.
 */
const PLAIN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ACCENTED = 'áƀçďéƒĝĥíĵķĺɱñöþʠŕšţüṽŵẋýžÁƁÇĎÉƑĜĤÍĴĶĹṀÑÖÞǪŔŠŢÜṼŴẊÝŽ';
const ACCENTED_CHARS = Array.from(ACCENTED);
const ACCENT = new Map(Array.from(PLAIN, (ch, i) => [ch, ACCENTED_CHARS[i] ?? ch]));

/** How much longer than English the pseudo-locale is (German and Finnish run 30 to 35% longer). */
export const PSEUDO_EXPANSION = 0.35;
const PAD = '~·';
/**
 * The padding is split into words no longer than this, so it wraps the way a translation does. One
 * unbroken run (a hundred characters on a paragraph) is wider than any real word and would flag
 * every paragraph box as overflowing.
 */
const PAD_WORD = 8;

export function pseudoLocalize(text: string): string {
  let out = '';
  let letters = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (ch === '{') {
      const end = text.indexOf('}', i);
      if (end > i) {
        out += text.slice(i, end + 1);
        i = end;
        continue;
      }
    }
    if (/[A-Za-z]/.test(ch)) letters++;
    out += ACCENT.get(ch) ?? ch;
  }
  const extra = Math.ceil(letters * PSEUDO_EXPANSION);
  let pad = '';
  while (pad.length < extra) pad += PAD;
  pad = pad.slice(0, extra);
  const words: string[] = [];
  for (let i = 0; i < pad.length; i += PAD_WORD) words.push(pad.slice(i, i + PAD_WORD));
  return `[${out}${words.length > 0 ? ' ' + words.join(' ') : ''}]`;
}
