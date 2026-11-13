/**
 * Debug truth overlay (section 14, "Deterministic fog rendering"): what the player is shown next
 * to what is true. Dev builds only; the release client never calls it.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { readMetric } from '../telemetry';
import { dialOf } from '../dossier';
import { eventWeightFactor } from '../dossier/counters';
import type { DossierView, WorldState } from '../state/types';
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

/**
 * Dev Dossier Inspector (section 16 "Debug and tuning tools"): the true profile against every
 * observer's view, active counters with their effective multipliers, bait cooldowns, armed
 * traps, and faction tension. Dev builds only.
 */
export interface DossierInspector {
  dial: number;
  truth: Record<string, number>;
  views: { observer: string; axes: Record<string, { value: number; confidence: number }> }[];
  counters: {
    id: string;
    observers: string[];
    since: number;
    eventWeights: { template: string; factor: number }[];
  }[];
  fired: { tick: number; counter: string; channel: string; detail: string; value: number }[];
  baits: { lastTick: number | null; every: number | null; nextFrom: number | null };
  traps: { bait: string; dueTick: number; scale: number }[];
  tension: { faction: string; value: number; level: number; demands: string[] }[];
}

export function dossierInspector(s: WorldState, content: ContentBundle): DossierInspector {
  const caps = content.dossier.caps[s.difficulty.adaptation];
  const every = caps?.baitEvery ?? null;
  const last = s.dossier.baits.lastTick;
  const viewOf = (v: DossierView) =>
    Object.fromEntries(
      Object.entries(v.axes).map(([a, c]) => [a, { value: c.value, confidence: c.confidence }]),
    );
  return {
    dial: dialOf(s, content),
    truth: { ...s.dossier.truth.axes },
    views: [
      { observer: 'public', axes: viewOf(s.dossier.public) },
      ...Object.keys(s.dossier.views)
        .sort()
        .map((k) => ({ observer: k, axes: viewOf(s.dossier.views[k] as DossierView) })),
    ],
    counters: Object.keys(s.dossier.counters.active)
      .sort()
      .map((id) => {
        const on = s.dossier.counters.active[id] ?? { since: 0, observers: [] };
        const def = content.counters.find((c) => c.id === id);
        const templates = (def?.channels ?? []).flatMap((ch) =>
          ch.type === 'eventWeight' ? [ch.template] : [],
        );
        return {
          id,
          observers: [...on.observers],
          since: on.since,
          eventWeights: templates.map((tpl) => ({
            template: tpl,
            factor: eventWeightFactor(s, content, tpl).factor,
          })),
        };
      }),
    fired: s.dossier.counters.fired.map((f) => ({ ...f })),
    baits: {
      lastTick: last,
      every,
      nextFrom: every === null ? null : last === null ? s.tick : last + every,
    },
    traps: s.dossier.baits.pending.map((p) => ({ ...p })),
    tension: Object.keys(s.tension)
      .sort()
      .map((fid) => {
        const m = s.tension[fid as keyof typeof s.tension];
        return {
          faction: fid,
          value: m?.value ?? 0,
          level: m?.level ?? 0,
          demands: (m?.demands ?? []).map((d) => d.id),
        };
      }),
  };
}
