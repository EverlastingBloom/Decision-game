/**
 * The FAFO knowledge view (section 1A, section 17): Lab Notebook tallies, the Hypothesis Board
 * with evidence counts, and Field Manual notes. Counts only: nothing here says what is true.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { canConfirm, evidenceFor } from '../info/knowledge';
import type { WorldState } from '../state/types';

export interface KnowledgeView {
  notebook: {
    verb: string;
    /** Target type as known at the time (null: unknown or not a person). */
    archetype: string | null;
    tries: number;
    works: number;
    fails: number;
    mixed: number;
  }[];
  /** The most recent notebook lines, newest first. */
  recent: {
    tick: number;
    verb: string;
    targetKind: string;
    archetype: string | null;
    tier: string;
  }[];
  hypotheses: {
    id: string;
    verb: string;
    archetype: string | null;
    expect: 'works' | 'fails';
    supporting: number;
    contradicting: number;
    unrelated: number;
    canConfirm: boolean;
    confirmed: boolean;
  }[];
  manual: { id: string; category: string; seenCount: number }[];
  confirmAfter: number;
}

/** Recent notebook lines shown. */
const RECENT = 12;

export function buildKnowledgeView(s: WorldState, content: ContentBundle): KnowledgeView {
  const groups = new Map<string, KnowledgeView['notebook'][number]>();
  for (const e of s.info.notebook) {
    const key = `${e.verb}|${e.archetype ?? ''}`;
    const g = groups.get(key) ?? {
      verb: e.verb,
      archetype: e.archetype,
      tries: 0,
      works: 0,
      fails: 0,
      mixed: 0,
    };
    g.tries++;
    if (e.tier === 'success' || e.tier === 'critical_success') g.works++;
    else if (e.tier === 'failure' || e.tier === 'critical_failure') g.fails++;
    else g.mixed++;
    groups.set(key, g);
  }
  const notebook = [...groups.values()].sort(
    (a, b) =>
      b.tries - a.tries ||
      (a.verb < b.verb ? -1 : a.verb > b.verb ? 1 : 0) ||
      (a.archetype ?? '').localeCompare(b.archetype ?? ''),
  );
  const recent = [...s.info.notebook]
    .reverse()
    .slice(0, RECENT)
    .map((e) => ({
      tick: e.tick,
      verb: e.verb,
      targetKind: e.targetKind,
      archetype: e.archetype,
      tier: e.tier,
    }));
  const hypotheses = s.info.hypotheses.map((h) => ({
    id: h.id,
    verb: h.verb,
    archetype: h.archetype,
    expect: h.expect,
    ...evidenceFor(s, h),
    canConfirm: canConfirm(s, content, h),
    confirmed: h.confirmedTick !== null,
  }));
  const manual = Object.values(s.player.knowledge.entries)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((e) => ({ id: e.id, category: e.category, seenCount: e.seenCount }));
  return {
    notebook,
    recent,
    hypotheses,
    manual,
    confirmAfter: content.info.knowledge.confirmAfter,
  };
}
