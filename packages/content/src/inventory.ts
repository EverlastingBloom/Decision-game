/**
 * Section 19's content inventory (M11 slice 4, D-127): what the content ships against the MVP and
 * v1 targets. `pnpm content:lint` prints it; a test holds every type at its MVP floor. The targets
 * are the spec's numbers, not game tunables, so they live here beside the linter.
 */
import type { ContentData } from '../schema';

export interface InventoryRow {
  type: string;
  /** How many ship; null when the type is not content yet (see `note`). */
  have: number | null;
  mvp: number;
  v1: number;
  section: string;
  note?: string;
}

// SPEC section 19, "Content inventory targets" (MVP is M1 to M6; v1 is by M11).
const TARGETS: { type: string; mvp: number; v1: number; section: string }[] = [
  { type: 'Verbs', mvp: 16, v1: 24, section: '6' },
  { type: 'Clauses', mvp: 25, v1: 70, section: '9' },
  { type: 'Bill templates', mvp: 8, v1: 25, section: '9' },
  { type: 'Systemic event templates', mvp: 20, v1: 70, section: '15' },
  { type: 'Sprout rules', mvp: 12, v1: 45, section: '15' },
  { type: 'Scenarios', mvp: 3, v1: 12, section: '15' },
  { type: 'Synergy rules', mvp: 8, v1: 24, section: '6' },
  { type: 'Counter entries', mvp: 8, v1: 28, section: '16' },
  { type: 'Personality archetypes', mvp: 6, v1: 14, section: '7' },
  { type: 'Constitutions', mvp: 2, v1: 5, section: '8' },
  { type: 'Nation templates', mvp: 1, v1: 4, section: '11' },
  { type: 'Portrait parts', mvp: 0, v1: 150, section: '18' },
];

/**
 * Portraits are drawn in code (D-151), so whoever can load the client passes the number of shapes
 * its generator has; recolours do not count.
 */
export function contentInventory(
  d: ContentData,
  portraitShapes: number | null = null,
): InventoryRow[] {
  const have: Record<string, { n: number | null; note?: string }> = {
    Verbs: { n: d.verbs.length },
    Clauses: { n: d.clauses.length },
    'Bill templates': { n: d.billTemplates.length },
    'Systemic event templates': { n: d.events.length },
    'Sprout rules': { n: d.sprouts.length },
    Scenarios: { n: d.scenarios.length },
    'Synergy rules': { n: d.synergies.length },
    'Counter entries': { n: d.counters.length },
    'Personality archetypes': { n: d.archetypes.length },
    Constitutions: { n: d.constitutions.length },
    'Nation templates': { n: d.nations.length },
    'Portrait parts': {
      n: portraitShapes,
      note: 'shapes drawn by packages/client/src/portrait.ts',
    },
  };
  return TARGETS.map((t) => {
    const h = have[t.type];
    return {
      ...t,
      have: h?.n ?? null,
      ...(h?.note !== undefined ? { note: h.note } : {}),
    };
  });
}

/** One line per type: `Clauses  25 / 70 (MVP 25)`, with a mark for each gap to v1. */
export function formatInventory(rows: readonly InventoryRow[]): string[] {
  const w = Math.max(...rows.map((r) => r.type.length));
  return rows.map((r) => {
    const have = r.have === null ? '-' : String(r.have);
    const mark =
      r.have === null ? '?' : r.have >= r.v1 ? 'ok' : r.have >= r.mvp ? 'v1 gap' : 'BELOW MVP';
    return `  ${r.type.padEnd(w)}  ${have.padStart(3)} / ${String(r.v1).padStart(3)} (MVP ${r.mvp})  ${mark}${r.note ? `  ${r.note}` : ''}`;
  });
}
