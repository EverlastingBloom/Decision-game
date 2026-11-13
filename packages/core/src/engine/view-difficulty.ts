/**
 * The M9 difficulty part of the fogged view (section 17): the tier's rules the player lives by
 * (saves, curiosity prompts), this term's quotas and strikes (quotas are visible; their
 * consequences are not spelled out), and the Habit Meter once it is visible by tier.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { termNumber } from '../difficulty/quotas';
import { habitMeterVisible, tierOf } from '../difficulty/tiers';
import type { AxisId, Prediction, WorldState } from '../state/types';

export interface DifficultyView {
  tier: WorldState['difficulty']['tier'];
  adaptation: WorldState['difficulty']['adaptation'];
  savePolicy: 'free' | 'termCheckpoint' | 'autosavePhase' | 'singleAutosave';
  curiosityPrompts: 'on' | 'optional' | 'off';
  quota: {
    /** The quota term (Day 50 starts deeper than the calendar term). */
    term: number;
    calendarTerm: number;
    targets: Record<string, number>;
    strikes: number;
    history: { term: number; missed: string[]; strikes: number }[];
  };
  /** Your own habits as the world could learn them (null until visible by tier). */
  habitMeter: {
    axes: Record<AxisId, number>;
    /** -100 erratic .. 100 repeats. */
    predictability: number;
    playbook: Prediction[];
  } | null;
}

export function buildDifficultyView(s: WorldState, content: ContentBundle): DifficultyView {
  const T = tierOf(s, content);
  const Q = s.pressure.quota;
  return {
    tier: s.difficulty.tier,
    adaptation: s.difficulty.adaptation,
    savePolicy: T.savePolicy,
    curiosityPrompts: T.curiosityPrompts,
    quota: {
      term: Q.term,
      calendarTerm: termNumber(s, content),
      targets: { ...Q.targets },
      strikes: Q.strikes,
      history: Q.history.map((h) => ({ term: h.term, missed: [...h.missed], strikes: h.strikes })),
    },
    habitMeter: habitMeterVisible(s, content)
      ? {
          axes: { ...s.dossier.truth.axes },
          predictability: s.dossier.truth.axes.predictability,
          playbook: truthPlaybook(s),
        }
      : null,
  };
}

/** The player's own most repeated moves by situation (from the true pattern memory). */
function truthPlaybook(s: WorldState): Prediction[] {
  const out: Prediction[] = [];
  for (const sit of Object.keys(s.dossier.truthSequences.counts).sort()) {
    const row = s.dossier.truthSequences.counts[sit] ?? {};
    const total = Object.values(row).reduce((n, x) => n + x, 0);
    const best = Object.keys(row)
      .sort()
      .reduce<string | null>((b, a) => (b === null || (row[a] ?? 0) > (row[b] ?? 0) ? a : b), null);
    if (best !== null && total > 0)
      out.push({
        situation: sit,
        action: best,
        p: Math.round(((row[best] ?? 0) / total) * 1000) / 1000,
      });
  }
  return out.sort((a, b) => b.p - a.p || (a.situation < b.situation ? -1 : 1)).slice(0, PLAYBOOK);
}
const PLAYBOOK = 3;
