/** Clause helpers shared by drafting and amendments (section 10). */
import type { ClauseDef, ContentBundle } from '@mandate/content/schema';
import { clamp } from '../math';
import type { ClauseInstance, Ideology } from '../state/types';

const AXES: readonly (keyof Ideology)[] = ['economic', 'social', 'national', 'authority'];

export function clauseDef(content: ContentBundle, id: string): ClauseDef | undefined {
  return content.clauses.find((c) => c.id === id);
}

/**
 * A bill's ideological position: the mean of its clauses' positions, each scaled by how hard
 * its parameters are pushed (value / default, between 0.25 and 2).
 */
export function billPosition(
  content: ContentBundle,
  clauses: readonly ClauseInstance[],
): Ideology | null {
  if (clauses.length === 0) return null;
  const out: Ideology = { economic: 0, social: 0, national: 0, authority: 0 };
  for (const c of clauses) {
    const def = clauseDef(content, c.def);
    if (!def) continue;
    const ratios = def.params.map((p) => {
      const v = c.params[p.name];
      return typeof v === 'number' && p.default !== 0 ? Math.abs(v / p.default) : 1;
    });
    const intensity =
      ratios.length === 0 ? 1 : clamp(ratios.reduce((a, b) => a + b, 0) / ratios.length, 0.25, 2);
    for (const a of AXES) out[a] += (def.ideology[a] * intensity) / clauses.length;
  }
  for (const a of AXES) out[a] = Math.round(clamp(out[a], -100, 100) * 10) / 10 + 0; // no -0
  return out;
}

/** Constitutional risk of a set of clauses: the riskiest clause plus a little per risky tag. */
export function billRisk(content: ContentBundle, clauses: readonly ClauseInstance[]): number {
  const R = content.law.review;
  let max = 0;
  const tags = new Set<string>();
  for (const c of clauses) {
    const def = clauseDef(content, c.def);
    if (!def) continue;
    max = Math.max(max, def.constitutionalRisk);
    for (const t of def.tags) if (R.riskyTags.includes(t)) tags.add(t);
  }
  return clamp(max + R.perRiskyTag * tags.size, 0, 100);
}
