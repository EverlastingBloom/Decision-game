/**
 * Deception tools (section 16), M9 slice 3: the counter-counter game.
 *
 * - Feint: fake signals into one observer's view (params `axis` and `lean`; by default it leans
 *   against your most pronounced habit). Better aimed at an observer counterintelligence mapped
 *   lately. Seen through, it teaches that observer you lie (the promise axis).
 * - Counterintelligence: who holds a view of you and how accurate it is, in a band by tier.
 * - Decoy: witnesses read the act as the verb it pretends to be (param `as`); handled where the
 *   dossier learns from witnesses (`dossierAfterVerb`), since only they are fooled.
 * - Poker face: composure training raises it; it fades back to its base without practice, and it
 *   blurs what witnesses take from your acts.
 * Proxies (dirty work by an executor, untraced) were slice 1: the proxy absorbs the signals.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { clamp, roundTo } from '../math';
import type { AxisId, CounterintelReport, QueuedVerb, TargetRef, WorldState } from '../state/types';
import { AXIS_IDS, FEINT_AXES } from './axes';
import { learn, PUBLIC_KEY } from './index';

/** The dossier view key an act aimed at `t` speaks to (FAFO: every target lands somewhere). */
export function observerKeyOf(t: TargetRef): string {
  switch (t.kind) {
    case 'actor':
      return `actor:${t.id}`;
    case 'party':
      return `party:${t.id}`;
    case 'faction':
      return `faction:${t.id}`;
    case 'nation':
      return `nation:${t.id}`;
    default:
      return PUBLIC_KEY;
  }
}

/** The feint's axis and lean: the params when valid, else against your strongest habit. */
export function feintPlan(s: WorldState, item: QueuedVerb): { axis: AxisId; sign: 1 | -1 } {
  const p = item.params;
  const T = s.dossier.truth.axes;
  let axis: AxisId = FEINT_AXES[0] as AxisId;
  const named = FEINT_AXES.find((a) => a === p['axis']);
  if (named) axis = named;
  else for (const a of FEINT_AXES) if (Math.abs(T[a]) > Math.abs(T[axis])) axis = a;
  const lean = p['lean'];
  const sign: 1 | -1 = lean === 'high' ? 1 : lean === 'low' ? -1 : T[axis] > 0 ? -1 : 1;
  return { axis, sign };
}

/** Did counterintelligence map this observer recently enough to aim a feint well? */
export function mappedRecently(s: WorldState, content: ContentBundle, key: string): boolean {
  const F = content.dossier.deception.feint;
  return s.dossier.intel.some((r) => r.observer === key && s.tick - r.tick < F.mappedFor);
}

/** Effect `feint`: returns a short detail for the event log. */
export function applyFeint(
  s: WorldState,
  content: ContentBundle,
  item: QueuedVerb,
  strength: number,
  exposed: boolean,
): string {
  const F = content.dossier.deception.feint;
  const key = observerKeyOf(item.target);
  if (exposed) {
    learn(s, content, key, { promise: F.liarSignal }, 1, null, null);
    return `feint seen through by ${key}`;
  }
  const { axis, sign } = feintPlan(s, item);
  if (strength <= 0) return `feint on ${key} not believed`;
  const clarity = mappedRecently(s, content, key) ? F.mapped : F.clarity;
  learn(s, content, key, { [axis]: sign * strength }, clarity, null, null);
  return `feint ${key} ${axis} ${sign > 0 ? 'high' : 'low'} x${clarity}`;
}

/** How close a view is to the truth, 0..1, weighted by its confidence (null: no beliefs yet). */
export function viewAccuracy(s: WorldState, key: string): number | null {
  const v = key === PUBLIC_KEY ? s.dossier.public : s.dossier.views[key];
  if (!v) return null;
  let err = 0;
  let w = 0;
  for (const a of AXIS_IDS) {
    const c = v.axes[a];
    err += c.confidence * Math.abs(c.value - s.dossier.truth.axes[a]);
    w += c.confidence;
  }
  return w > 0 ? roundTo(1 - err / (200 * w), 3) : null;
}

/** Effect `counterintel`: map up to `reach` observers (the target's own view first). */
export function applyCounterintel(
  s: WorldState,
  content: ContentBundle,
  item: QueuedVerb,
  reach: number,
  blur: number,
): string {
  if (reach <= 0) return 'counterintel found nothing';
  const own = observerKeyOf(item.target);
  const strongest = (key: string): number => {
    const v = key === PUBLIC_KEY ? s.dossier.public : s.dossier.views[key];
    return v ? Math.max(...AXIS_IDS.map((a) => v.axes[a].confidence)) : 0;
  };
  const keys = [PUBLIC_KEY, ...Object.keys(s.dossier.views)]
    .filter((k) => k !== own && strongest(k) > 0)
    .sort((a, b) => strongest(b) - strongest(a) || (a < b ? -1 : 1));
  const picked = (own === PUBLIC_KEY || strongest(own) > 0 ? [own] : []).concat(keys);
  const reports: CounterintelReport[] = [];
  for (const key of picked.slice(0, reach)) {
    const v = key === PUBLIC_KEY ? s.dossier.public : s.dossier.views[key];
    if (!v) continue;
    reports.push({
      tick: s.tick,
      observer: key,
      accuracy: viewAccuracy(s, key) ?? 0,
      axes: AXIS_IDS.filter((a) => v.axes[a].confidence >= INTEL_MIN_CONFIDENCE).map((a) => ({
        axis: a,
        low: roundTo(clamp(v.axes[a].value - blur, -100, 100), 1),
        high: roundTo(clamp(v.axes[a].value + blur, -100, 100), 1),
        confidence: roundTo(v.axes[a].confidence, 2),
      })),
      blur,
    });
  }
  const log = s.dossier.intel;
  log.push(...reports);
  const keep = content.dossier.deception.intelKeep;
  if (log.length > keep) log.splice(0, log.length - keep);
  return `counterintel mapped ${reports.map((r) => r.observer).join(', ') || 'nobody'}`;
}

/** Beliefs held with less confidence than this are noise, not a view worth reporting. */
const INTEL_MIN_CONFIDENCE = 0.1;

/** Effect `composure`: the poker face rises, up to its maximum. */
export function applyComposure(s: WorldState, content: ContentBundle, delta: number): string {
  const P = content.dossier.deception.pokerFace;
  s.info.playerPokerFace = roundTo(clamp(s.info.playerPokerFace + delta, 0, P.max), 2);
  return `poker face ${s.info.playerPokerFace}`;
}

/** Aftermath: a poker face above its base fades without practice. */
export function pokerFaceUpkeep(s: WorldState, content: ContentBundle): void {
  const P = content.dossier.deception.pokerFace;
  if (s.info.playerPokerFace > P.base)
    s.info.playerPokerFace = roundTo(Math.max(P.base, s.info.playerPokerFace - P.decay), 2);
}

/** How much of an act witnesses take in, given your poker face (1 at its base). */
export function pokerClarity(s: WorldState, content: ContentBundle): number {
  const P = content.dossier.deception.pokerFace;
  return clamp(1 - (P.clarityScale * (s.info.playerPokerFace - P.base)) / 100, P.minClarity, 1);
}

/** The verb a decoy pretends to be (param `as`; a deployment by default). */
export function decoyAs(content: ContentBundle, item: QueuedVerb): string {
  const as = item.params['as'];
  return typeof as === 'string' && as !== item.verb && content.verbs.some((v) => v.id === as)
    ? as
    : DEFAULT_DECOY;
}
const DEFAULT_DECOY = 'deploy';
