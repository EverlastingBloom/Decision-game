/**
 * Debug truth overlay (section 14, "Deterministic fog rendering"): what the player is shown next
 * to what is true. Dev builds only; the release client never calls it.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { readMetric } from '../telemetry';
import type { WorldState } from '../state/types';
import { buildView } from './view';

export interface TruthOverlay {
  telemetry: Record<string, { shown: number | null; truth: number | null }>;
  reports: { id: string; isTrue: boolean | null; planted: boolean; source: string }[];
  sources: { id: string; reliability: number; estimate: number; compromisedBy: string | null }[];
  rumors: { id: string; topic: string; truth: string; strength: number }[];
  stories: { id: string; template: string; heat: number; valence: number; coverUp: boolean }[];
  secrets: { id: string; holders: string[]; evidence: number; revealed: boolean }[];
}

export function truthOverlay(s: WorldState, content: ContentBundle): TruthOverlay {
  const view = buildView(s, content);
  const telemetry: TruthOverlay['telemetry'] = {};
  for (const [k, m] of Object.entries(view.nation.telemetry)) {
    const t = readMetric(s, k);
    telemetry[k] = { shown: m.shown, truth: typeof t === 'number' ? t : null };
  }
  return {
    telemetry,
    reports: s.info.reports.map((r) => ({
      id: r.id,
      isTrue: r.isTrue,
      planted: r.planted,
      source: r.sourceId,
    })),
    sources: Object.values(s.info.sources).map((x) => ({
      id: x.id,
      reliability: x.reliability,
      estimate: x.estimate,
      compromisedBy: x.compromisedBy,
    })),
    rumors: s.info.rumors.map((r) => ({
      id: r.id,
      topic: r.claim.topic,
      truth: r.truth,
      strength: r.strength,
    })),
    stories: s.info.attention.map((x) => ({
      id: x.id,
      template: x.template,
      heat: x.heat,
      valence: x.valence,
      coverUp: x.coverUp,
    })),
    secrets: s.info.secrets.map((x) => ({
      id: x.id,
      holders: [...x.holders],
      evidence: x.evidence,
      revealed: x.revealedTick !== null,
    })),
  };
}
