/**
 * Cross-run reputation and persistent knowledge (sections 16 and 17), M9 slice 5.
 *
 * - When a run ends, the KnowledgeBase records it: the final true profile becomes the legend,
 *   every counter that fired and every bait that was set becomes a note, and the run count
 *   grows. Knowledge persists; power does not.
 * - A new run that is handed a KnowledgeBase starts its observers from the legend prior:
 *   value = weight x old profile, at low confidence, so a leader who plays differently this time
 *   overwrites the legend within a few acts (low confidence means fast learning).
 * The client keeps the KnowledgeBase between runs through its StorageAdapter.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { note } from '../info/knowledge';
import { clamp, roundTo } from '../math';
import { cloneJson } from '../save/canonical';
import type { DossierView, KnowledgeBase, WorldState } from '../state/types';
import { AXIS_IDS } from './axes';

export function emptyKnowledge(): KnowledgeBase {
  return { entries: {}, runsCompleted: 0, legendProfile: null };
}

/** Seed a fresh view from the legend (no-op without one). */
export function applyLegend(s: WorldState, content: ContentBundle, v: DossierView): void {
  const L = s.dossier.legend;
  if (!L) return;
  for (const a of AXIS_IDS) {
    if (a === 'predictability') continue;
    v.axes[a] = {
      value: roundTo(clamp(L.weight * L.profile.axes[a], -100, 100), 3) + 0,
      confidence: L.profile.samples[a] > 0 ? content.dossier.legend.confidence : 0,
      lastSeenTick: 0,
    };
  }
  v.legend = L.weight;
}

/** At generation: take the KnowledgeBase handed in, and set the legend from it. */
export function startFromKnowledge(
  s: WorldState,
  content: ContentBundle,
  kb: KnowledgeBase | undefined,
): void {
  s.player.knowledge = kb ? cloneJson(kb) : emptyKnowledge();
  const profile = s.player.knowledge.legendProfile;
  s.dossier.legend = profile
    ? { profile: cloneJson(profile), weight: content.dossier.legend.weight }
    : null;
  applyLegend(s, content, s.dossier.public);
}

/**
 * Game over: write the run into the KnowledgeBase (once). Returns the KnowledgeBase the client
 * should keep for the next run.
 */
export function closeRun(s: WorldState): KnowledgeBase {
  const K = s.player.knowledge;
  if (s.dossier.runClosed) return K;
  // Once per counter and bait this run (the note's count is runs seen, not firings).
  for (const id of new Set(s.dossier.counters.fired.map((f) => f.counter)))
    note(s, `counter:${id}`, 'counter');
  for (const id of new Set(s.dossier.baits.log.map((b) => b.bait)))
    note(s, `bait:${id}`, 'counter');
  K.legendProfile = cloneJson(s.dossier.truth);
  K.runsCompleted += 1;
  s.dossier.runClosed = true;
  return K;
}
