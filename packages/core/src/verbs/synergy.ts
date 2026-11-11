/**
 * Synergy and combo rules (section 6). A rule lists conditions over recent actions on the same
 * target within `within` cycles. The last condition matches the verb being resolved; earlier
 * ones must appear in that order in the history. A last condition with an `outcome` filter is
 * checked after the roll (its effects apply then; it carries no check modifier).
 */
import type { ContentBundle, SynergyDef, VerbDef } from '@mandate/content/schema';
import type { ActorId, Tick } from '../state/ids';
import type { OutcomeTier, VerbRecord, WorldState } from '../state/types';

type When = SynergyDef['when'][number];

export interface Current {
  verb: VerbDef;
  actor: ActorId;
  side: 'player' | 'npc';
  targetKey: string;
}

function matchesVerb(w: When, verb: string, tags: readonly string[]): boolean {
  return (w.verb === undefined || w.verb === verb) && (w.tag === undefined || tags.includes(w.tag));
}

function byOk(w: When, rec: VerbRecord, cur: Current): boolean {
  const self = cur.side === 'player' ? rec.side === 'player' : rec.actor === cur.actor;
  return w.by === 'any' || (w.by === 'self' ? self : !self);
}

function recMatches(w: When, rec: VerbRecord, cur: Current): boolean {
  return (
    rec.targetKey === cur.targetKey &&
    matchesVerb(w, rec.verb, rec.tags) &&
    byOk(w, rec, cur) &&
    (w.outcome === undefined || w.outcome.includes(rec.tier))
  );
}

/** Does `rule` hold for the current verb (pre-roll part; `tier` given = post-roll part)? */
export function synergyHolds(
  rule: SynergyDef,
  history: readonly VerbRecord[],
  cur: Current,
  tick: Tick,
  tier: OutcomeTier | null,
): boolean {
  const last = rule.when[rule.when.length - 1];
  if (!last || !matchesVerb(last, cur.verb.id, cur.verb.tags)) return false;
  if (last.outcome !== undefined && (tier === null || !last.outcome.includes(tier))) return false;
  const recent = history
    .filter((r) => r.tick >= tick - rule.within && r.targetKey === cur.targetKey)
    .sort((a, b) => a.seq - b.seq);
  // The current action counts toward the last condition's count only if `by` admits it.
  const curCounts = last.by !== 'other';
  let cursor = 0;
  const need = (w: When, includeCurrent: boolean): boolean => {
    let n = includeCurrent ? 1 : 0;
    while (cursor < recent.length && n < w.count) {
      const r = recent[cursor];
      cursor++;
      if (r && recMatches(w, r, cur)) n++;
    }
    return n >= w.count;
  };
  for (let i = 0; i < rule.when.length - 1; i++) {
    const w = rule.when[i];
    if (!w || !need(w, false)) return false;
  }
  return need(last, curCounts);
}

/** Pre-roll rules: last condition has no outcome filter. */
export function preRollSynergies(
  s: WorldState,
  content: ContentBundle,
  cur: Current,
): SynergyDef[] {
  return content.synergies.filter(
    (r) =>
      r.when[r.when.length - 1]?.outcome === undefined &&
      synergyHolds(r, s.verbs.history, cur, s.tick, null),
  );
}

/** Post-roll rules: last condition filters on the outcome tier. */
export function postRollSynergies(
  s: WorldState,
  content: ContentBundle,
  cur: Current,
  tier: OutcomeTier,
): SynergyDef[] {
  return content.synergies.filter(
    (r) =>
      r.when[r.when.length - 1]?.outcome !== undefined &&
      synergyHolds(r, s.verbs.history, cur, s.tick, tier),
  );
}
