/**
 * Scenario packs (section 23 Y12; M11 slice 5, D-132): a run that starts under familiar pressures
 * with fictional names. A pack picks the nation and constitution at generation (see
 * `generateWorld`), then, after the tier's own start, sets its pressures: scenarios already
 * running, planted flags, and starting numbers moved within their ranges. During play it only
 * reweights the event generator. Everything else is the ordinary game.
 */
import type { ContentBundle, ScenarioPackDef } from '@mandate/content/schema';
import { plantFlag } from '../flags';
import { applyMetric } from '../flags/templates';
import type { WorldState } from '../state/types';
import { startScenario } from './index';

export function packOf(s: WorldState, content: ContentBundle): ScenarioPackDef | null {
  return s.packId === null ? null : (content.packs.find((p) => p.id === s.packId) ?? null);
}

/** At generation, after the tier's start: the pack's crises, flags and starting numbers. */
export function applyPackStart(s: WorldState, content: ContentBundle): void {
  const pack = packOf(s, content);
  if (!pack) return;
  for (const m of pack.start.metrics) applyMetric(s, content, m.path, m.delta);
  for (const f of pack.start.flags)
    plantFlag(
      s.flags,
      {
        key: f.key,
        subjects: [],
        strength: f.strength,
        visible: f.visible,
        ttl: null,
        halfLife: null,
        source: null,
      },
      s.tick,
      content.tunables.flags.replantGain,
    );
  for (const id of pack.start.scenarios) startScenario(s, content, null, null, id);
}

/** The pack's multiplier on an event template's weight (1 outside a pack). */
export function packEventFactor(s: WorldState, content: ContentBundle, eventId: string): number {
  return packOf(s, content)?.eventWeights[eventId] ?? 1;
}
