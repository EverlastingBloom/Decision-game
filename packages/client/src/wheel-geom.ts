/**
 * Pure geometry and grouping for the action wheel (D-088). No DOM, so it is unit-tested in
 * `packages/client/test/wheel.test.ts`. Sizes are in CSS pixels.
 */

/** Centre disc radius, inner-ring start and end, and the gap before the action list. */
export const WHEEL = { core: 50, ringIn: 56, ringOut: 122, listGap: 14 } as const;

/** How far the wheel (with its action list) must stay from the window edge. */
export const WHEEL_MARGIN = { x: 250, y: 200 } as const;

/**
 * Category order around the wheel, clockwise from the top. Fixed so a category sits in the same
 * part of the wheel for every target (muscle memory); categories a target lacks are skipped.
 * Unknown categories (new content) go last, alphabetically.
 */
export const CATEGORY_ORDER = [
  'influence',
  'communication',
  'deception',
  'transaction',
  'patronage',
  'management',
  'accommodation',
  'procedure',
  'lawmaking',
  'legal',
  'coercion',
  'force',
  'information',
  'probe',
] as const;

export function orderCategories(cats: readonly string[]): string[] {
  const known = CATEGORY_ORDER as readonly string[];
  const uniq = [...new Set(cats)];
  const rank = (c: string): number => {
    const i = known.indexOf(c);
    return i < 0 ? known.length : i;
  };
  return uniq.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
}

/** Verbs written for this target kind (the same rule as the target drawer, plus `any`). */
export function verbsForKind<T extends { targets: readonly string[] }>(
  catalog: readonly T[],
  kind: string,
): T[] {
  return catalog.filter(
    (c) => c.targets.length === 0 || c.targets.includes(kind) || c.targets.includes('any'),
  );
}

export interface Sector {
  /** Start and end angle in radians, clockwise from the top (0 = up). */
  a0: number;
  a1: number;
  /** Middle angle. */
  mid: number;
}

/** Equal sectors, the first centred on the top of the wheel. */
export function sectors(n: number): Sector[] {
  if (n <= 0) return [];
  const step = (Math.PI * 2) / n;
  return Array.from({ length: n }, (_, i) => {
    const mid = i * step;
    return { a0: mid - step / 2, a1: mid + step / 2, mid };
  });
}

/** A point at radius r and angle a (clockwise from the top), relative to the centre. */
export function polar(r: number, a: number): { x: number; y: number } {
  return { x: r * Math.sin(a), y: -r * Math.cos(a) };
}

const f = (n: number): string => n.toFixed(2);

/** SVG path for a ring sector between radii r0 and r1, with a small gap between sectors. */
export function sectorPath(s: Sector, r0: number, r1: number, gap = 0.035): string {
  const a0 = s.a0 + gap;
  const a1 = s.a1 - gap;
  if (s.a1 - s.a0 >= Math.PI * 2 - 0.001) {
    // A single category: a full ring drawn as two halves.
    const p = (r: number, a: number): string => {
      const q = polar(r, a);
      return `${f(q.x)} ${f(q.y)}`;
    };
    return (
      `M ${p(r1, 0)} A ${r1} ${r1} 0 1 1 ${p(r1, Math.PI)} A ${r1} ${r1} 0 1 1 ${p(r1, 0)} ` +
      `M ${p(r0, 0)} A ${r0} ${r0} 0 1 0 ${p(r0, Math.PI)} A ${r0} ${r0} 0 1 0 ${p(r0, 0)} Z`
    );
  }
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const o0 = polar(r1, a0);
  const o1 = polar(r1, a1);
  const i1 = polar(r0, a1);
  const i0 = polar(r0, a0);
  return (
    `M ${f(o0.x)} ${f(o0.y)} A ${r1} ${r1} 0 ${large} 1 ${f(o1.x)} ${f(o1.y)} ` +
    `L ${f(i1.x)} ${f(i1.y)} A ${r0} ${r0} 0 ${large} 0 ${f(i0.x)} ${f(i0.y)} Z`
  );
}

/** Which side of the wheel the action list opens on, from the category's middle angle. */
export type ListSide = 'right' | 'left' | 'top' | 'bottom';

export function listSide(mid: number): ListSide {
  const x = Math.sin(mid);
  const y = -Math.cos(mid);
  if (Math.abs(x) >= Math.abs(y) * 0.8) return x >= 0 ? 'right' : 'left';
  return y < 0 ? 'top' : 'bottom';
}

/** Keep the wheel centre far enough from the edges of a w x h window (centred if too small). */
export function clampCentre(
  x: number,
  y: number,
  w: number,
  h: number,
  margin: { x: number; y: number } = WHEEL_MARGIN,
): { x: number; y: number } {
  const cx = w < margin.x * 2 ? w / 2 : Math.min(Math.max(x, margin.x), w - margin.x);
  const cy = h < margin.y * 2 ? h / 2 : Math.min(Math.max(y, margin.y), h - margin.y);
  return { x: cx, y: cy };
}
