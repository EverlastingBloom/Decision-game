/**
 * How a party looks, everywhere (section 18, D-146): a colour and, in colourblind mode, a pattern.
 * Both follow the party's place in the sorted list, so they never shuffle mid-run, and no two of
 * the first 64 parties share the pair.
 */
import type { FoggedView } from '@mandate/core';
import type { JSX } from 'preact';

const PALETTE = [
  '#e8a54b',
  '#5fa8d3',
  '#8fbf6a',
  '#c77dba',
  '#e0735e',
  '#4fbfae',
  '#c9b27f',
  '#8a8fe0',
] as const;

/** The marks of each pattern on a tile of 8 by 8; the first is plain. */
const MARKS: readonly JSX.Element[] = [
  <g />,
  <path d="M-2 6L6 -2M2 10L10 2" />,
  <path d="M2 -2L10 6M-2 2L6 10" />,
  <circle cx="4" cy="4" r="1.7" class="dot" />,
  <path d="M0 0L8 8M8 0L0 8" />,
  <path d="M0 0H4V4H0ZM4 4H8V8H4Z" class="dot" />,
  <path d="M0 4H8" />,
  <path d="M4 0V8" />,
];
export const PATTERNS = MARKS.length;

export interface PartyStyle {
  colour: string;
  /** 0 to 7; 0 is plain. Also the class `pat-<n>` (patterns.css). */
  pattern: number;
  /** Names its fill inside a drawing that has `PartyPatterns`. */
  id: string;
}

export const NO_PARTY: PartyStyle = { colour: '#999', pattern: 0, id: 'none' };

export function styleAt(i: number): PartyStyle {
  const n = PALETTE.length;
  return {
    colour: PALETTE[i % n] ?? NO_PARTY.colour,
    // The ninth party has the first colour again, with the next pattern.
    pattern: (i + Math.floor(i / n)) % PATTERNS,
    id: String(i),
  };
}

export type PartyStyles = Record<string, PartyStyle>;

export function partyStyles(v: FoggedView): PartyStyles {
  const out: PartyStyles = {};
  v.parties
    .map((p) => p.id as string)
    .sort()
    .forEach((id, i) => (out[id] = styleAt(i)));
  return out;
}

/** Attributes for an element that carries its party's colour (`--party`) and pattern. */
export const partyProps = (
  s: PartyStyle = NO_PARTY,
): { class: string; style: Record<string, string> } => ({
  class: `pat-${s.pattern}`,
  style: { '--party': s.colour },
});

export function PartyDot({ party }: { party?: PartyStyle | undefined }) {
  const p = partyProps(party);
  return <span {...p} class={`pdot ${p.class}`} aria-hidden="true" />;
}

/** The short name on the party's colour; its pattern stands before the text, not under it. */
export function PartyTag({
  party,
  big,
  children,
}: {
  party?: PartyStyle | undefined;
  big?: boolean;
  children: string;
}) {
  const p = partyProps(party);
  return (
    <span {...p} class={`party-tag${big ? ' big' : ''} ${p.class}`}>
      {children}
    </span>
  );
}

/** Pattern fills for a drawing. `size` is one tile, in the drawing's own units. */
export function PartyPatterns({ styles, size }: { styles: PartyStyles; size: number }) {
  return (
    <defs>
      {Object.values(styles).map((s) => (
        <pattern
          key={s.id}
          id={`party-${size}-${s.id}`}
          width={size}
          height={size}
          patternUnits="userSpaceOnUse"
          viewBox="0 0 8 8"
        >
          <rect width="8" height="8" fill={s.colour} />
          <g class="party-marks">{MARKS[s.pattern]}</g>
        </pattern>
      ))}
    </defs>
  );
}

/** The style of a shape in such a drawing: patterns.css paints it in colourblind mode. */
export const patternVar = (s: PartyStyle, size: number): Record<string, string> => ({
  '--pattern': `url(#party-${size}-${s.id})`,
});
