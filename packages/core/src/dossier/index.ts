/**
 * The Shadow Dossier (section 16), M9 slice 1: per-observer views of how the player plays.
 *
 * - The truth profile and pattern memory update on every player act (for the Habit Meter and
 *   the post-mortem). Observer views update only from what each observer witnessed: attributed
 *   acts (or acts traced to the player) at full clarity, rumors at low clarity, unseen ones not
 *   at all. Dirty work done by a proxy and not traced teaches nobody about the player.
 * - value <- (1 - a) * value + a * signal, a = alpha * dial * wits * clarity * (1 - damp * conf);
 *   confidence <- min(1, confidence + c0 * clarity).
 * - Decay: values drift toward 0 and confidence fades with a half-life (a reformed leader can
 *   shed a reputation); sequence counts decay by 0.9 a cycle.
 * - Pattern memory: counts N[situation][action], Laplace-smoothed predictions, a predictability
 *   score 1 - H(P)/log K that feeds the `predictability` axis, and a top-3 playbook.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { clamp, detLn, detPow, roundTo } from '../math';
import { evaluate, parseConditionCached } from '../plans/condition';
import type { ActorId } from '../state/ids';
import type {
  AxisId,
  DossierView,
  Prediction,
  OutcomeTier,
  QueuedVerb,
  SequenceModel,
  WorldState,
} from '../state/types';
import { counterUpkeep, noteCheckFirings } from './counters';
import { decoyAs, pokerClarity, pokerFaceUpkeep } from './deception';
import { misreadAfterCheck } from './rivals';
import { applyLegend } from './legend';

export { AXIS_IDS } from './axes';
import { AXIS_IDS } from './axes';

export const PUBLIC_KEY = 'public';
export const MARKET_KEY = 'market';

export function emptyDossierView(): DossierView {
  const axes = {} as DossierView['axes'];
  for (const a of AXIS_IDS) axes[a] = { value: 0, confidence: 0, lastSeenTick: 0 };
  return { axes, sequences: { counts: {} }, predictedPlaybook: [], legend: 0 };
}

/** The adaptation dial for this run (section 16): scales learning and counters. */
export function dialOf(s: WorldState, content: ContentBundle): number {
  return content.dossier.dial[s.difficulty.adaptation];
}

/** The situation the player is deciding in right now (first content rule that holds). */
export function situationOf(s: WorldState, content: ContentBundle): string {
  const Q = content.dossier.sequence;
  for (const sit of Q.situations)
    if (evaluate(parseConditionCached(sit.when), { state: s, events: [], plan: null }))
      return sit.id;
  return Q.calm;
}

/** The action class of a verb on a target: its category and a coarse target group. */
export function actionClassOf(content: ContentBundle, verb: string, targetKind: string): string {
  const def = content.verbs.find((v) => v.id === verb);
  const group = content.dossier.sequence.targetGroups[targetKind] ?? 'state';
  return `${def?.category ?? 'other'}:${group}`;
}

/** A pure memo: the count depends only on the content, which never changes once compiled. */
const classCounts = new WeakMap<ContentBundle, number>();

/** Number of distinct action classes (K in the smoothing and the entropy bound). */
export function actionClassCount(content: ContentBundle): number {
  let n = classCounts.get(content);
  if (n === undefined) {
    const cats = new Set(content.verbs.map((v) => v.category));
    const groups = new Set(Object.values(content.dossier.sequence.targetGroups));
    n = Math.max(2, cats.size * groups.size);
    classCounts.set(content, n);
  }
  return n;
}

/** P(a | c) with Laplace smoothing (section 16). */
export function predict(
  content: ContentBundle,
  seq: SequenceModel,
  situation: string,
  action: string,
): number {
  const { lambda } = content.dossier.sequence;
  const K = actionClassCount(content);
  const row = seq.counts[situation] ?? {};
  const total = Object.values(row).reduce((n, x) => n + x, 0);
  return ((row[action] ?? 0) + lambda) / (total + lambda * K);
}

/** Predictability 0..1: 1 - H(P)/log K, averaged over situations with data (weighted by count). */
export function predictability(content: ContentBundle, seq: SequenceModel): number {
  const { lambda } = content.dossier.sequence;
  const K = actionClassCount(content);
  const logK = detLn(K);
  let weighted = 0;
  let weight = 0;
  for (const sit of Object.keys(seq.counts).sort()) {
    const row = seq.counts[sit] ?? {};
    const seen = Object.values(row);
    const total = seen.reduce((n, x) => n + x, 0);
    if (total <= 0) continue;
    const denom = total + lambda * K;
    let H = 0;
    for (const n of seen) {
      const p = (n + lambda) / denom;
      H -= p * detLn(p);
    }
    // The unseen classes share the rest of the probability mass equally.
    const unseen = K - seen.length;
    if (unseen > 0) {
      const p = lambda / denom;
      H -= unseen * p * detLn(p);
    }
    weighted += total * (1 - H / logK);
    weight += total;
  }
  return weight > 0 ? clamp(weighted / weight, 0, 1) : 0;
}

/** The top predictions across situations, most confident first. */
export function playbook(content: ContentBundle, seq: SequenceModel): Prediction[] {
  const out: Prediction[] = [];
  for (const sit of Object.keys(seq.counts).sort()) {
    const row = seq.counts[sit] ?? {};
    const best = Object.keys(row)
      .sort()
      .reduce<string | null>((b, a) => (b === null || (row[a] ?? 0) > (row[b] ?? 0) ? a : b), null);
    if (best !== null)
      out.push({ situation: sit, action: best, p: roundTo(predict(content, seq, sit, best), 3) });
  }
  return out
    .sort((a, b) => b.p - a.p || (a.situation < b.situation ? -1 : 1))
    .slice(0, content.dossier.sequence.playbookSize);
}

function count(seq: SequenceModel, situation: string, action: string, w: number): void {
  const row = (seq.counts[situation] ??= {});
  row[action] = roundTo((row[action] ?? 0) + w, 4);
}

function viewOf(s: WorldState, content: ContentBundle, key: string): DossierView {
  if (key === PUBLIC_KEY) return s.dossier.public;
  const v = s.dossier.views[key];
  if (v) return v;
  const fresh = emptyDossierView();
  // M9: a new observer starts from the legend a previous run left (section 16).
  applyLegend(s, content, fresh);
  s.dossier.views[key] = fresh;
  return fresh;
}

/** How quickly an observer reads you: archetype and competence for people, 1 otherwise. */
function wits(s: WorldState, content: ContentBundle, key: string): number {
  if (!key.startsWith('actor:')) return 1;
  const a = s.actors[key.slice('actor:'.length) as ActorId];
  if (!a) return 1;
  const L = content.dossier.learning;
  const arch = a.archetype ? (L.archetype[a.archetype] ?? 1) : 1;
  return arch * (1 + L.competence * (a.traits.competence / 100 - 0.5));
}

/** Apply one act's signals to a view at a clarity (0..1). */
export function learn(
  s: WorldState,
  content: ContentBundle,
  key: string,
  signals: Readonly<Record<string, number>>,
  clarity: number,
  situation: string | null,
  action: string | null,
): void {
  if (clarity <= 0) return;
  const L = content.dossier.learning;
  const dial = dialOf(s, content);
  const v = viewOf(s, content, key);
  const base = L.alpha * dial * wits(s, content, key) * clarity;
  for (const [axis, sig] of Object.entries(signals)) {
    if (!(AXIS_IDS as readonly string[]).includes(axis)) continue;
    const cell = v.axes[axis as AxisId];
    const target = clamp(sig * content.dossier.signalScale, -100, 100);
    const a = clamp(base * (1 - L.confidenceDamp * cell.confidence), 0, 1);
    cell.value = roundTo(clamp((1 - a) * cell.value + a * target, -100, 100), 3) + 0;
    if (dial > 0)
      cell.confidence = roundTo(Math.min(1, cell.confidence + L.confidenceGain * clarity), 4);
    cell.lastSeenTick = s.tick;
  }
  if (situation !== null && action !== null && dial > 0)
    count(v.sequences, situation, action, clarity);
}

/** Who witnessed a player act, and how clearly (from this act's WitnessReport events). */
function witnessesOf(
  s: WorldState,
  content: ContentBundle,
  item: QueuedVerb,
  events: readonly GameEvent[],
): Map<string, number> {
  const C = content.dossier.clarity;
  const inst = content.dossier.learning.institutional;
  const out = new Map<string, number>();
  const see = (key: string, clarity: number): void => {
    if (clarity > (out.get(key) ?? 0)) out.set(key, clarity);
  };
  // Some acts are carried out by an institution, so it always knows (the army sends the troops).
  const def = content.verbs.find((v) => v.id === item.verb);
  for (const w of content.dossier.institutionalWitness)
    if (def && w.tags.some((t) => def.tags.includes(t)))
      for (const f of Object.keys(s.factions).sort())
        if (s.factions[f as keyof typeof s.factions]?.kind === w.factionKind)
          see(`faction:${f}`, C.attributed);
  // A practised poker face blurs what witnesses take in (section 16 deception).
  const poker = pokerClarity(s, content);
  for (const e of events) {
    if (e.kind !== 'WitnessReport' || e.data.seq !== item.seq) continue;
    const d = e.data;
    let clarity: number;
    if (d.outcome === 'unseen') clarity = C.unseen;
    else if (d.outcome === 'rumor') clarity = C.rumor;
    // Attributed to someone else and not traced: the proxy absorbs it (section 16).
    else clarity = d.attributedTo === s.player.actorId || d.tracedToPlayer ? C.attributed : 0;
    clarity *= poker;
    if (clarity <= 0) continue;
    if (d.observer === null) {
      // The press as a whole: every outlet, the public, and the markets read it.
      for (const o of Object.keys(s.info.outlets).sort()) see(o, clarity);
      see(PUBLIC_KEY, clarity);
      see(MARKET_KEY, clarity);
      for (const n of Object.keys(s.world.nations).sort()) see(`nation:${n}`, clarity * inst);
      continue;
    }
    const a = s.actors[d.observer as ActorId];
    see(`actor:${d.observer}`, clarity);
    if (a?.partyId) see(`party:${a.partyId}`, clarity * inst);
    if (a?.factionId) see(`faction:${a.factionId}`, clarity * inst);
  }
  return out;
}

/**
 * After a player verb resolves: the truth learns everything; each witness learns what it saw.
 * `events` are this dispatch's events so far (the act's witness reports are among them).
 */
export function dossierAfterVerb(
  s: WorldState,
  content: ContentBundle,
  item: QueuedVerb,
  events: readonly GameEvent[],
  tier: OutcomeTier | null = null,
): void {
  if (item.side !== 'player') return;
  const def = content.verbs.find((v) => v.id === item.verb);
  if (!def) return;
  const signals = def.dossierSignals;
  const situation = situationOf(s, content);
  const action = actionClassOf(content, item.verb, item.target.kind);
  // Counters that misfired on this act's check leave their observers misreading you (slice 3);
  // this comes first, so the act itself is learned against the shaken view.
  const checkId = `verb:${item.seq}`;
  for (const e of events)
    if (e.kind === 'CheckResolved' && e.data.checkId === checkId) {
      noteCheckFirings(s, content, checkId, e.data.modifiers);
      misreadAfterCheck(s, content, checkId, e.data.modifiers);
    }
  // Ground truth.
  const T = s.dossier.truth;
  for (const [axis, sig] of Object.entries(signals)) {
    if (!(AXIS_IDS as readonly string[]).includes(axis)) continue;
    const k = axis as AxisId;
    const n = T.samples[k] + 1;
    const target = clamp(sig * content.dossier.signalScale, -100, 100);
    T.axes[k] = roundTo(T.axes[k] + (target - T.axes[k]) / n, 3) + 0;
    T.samples[k] = n;
  }
  count(s.dossier.truthSequences, situation, action, 1);
  // A believed decoy: witnesses read the act as the verb it pretends to be (section 16).
  let seen = { signals, action, scale: 1 };
  const believed =
    tier === null
      ? 0
      : def.outcomes[tier].reduce((b, e) => (e.effect === 'decoy' ? e.believed : b), 0);
  if (believed > 0) {
    const as = decoyAs(content, item);
    const asDef = content.verbs.find((v) => v.id === as);
    if (asDef)
      seen = {
        signals: asDef.dossierSignals,
        action: actionClassOf(content, as, item.target.kind),
        scale: believed,
      };
  }
  for (const [key, clarity] of witnessesOf(s, content, item, events))
    learn(s, content, key, seen.signals, clarity * seen.scale, situation, seen.action);
}

/**
 * Aftermath: views fade, pattern memory decays, predictability and playbooks refresh, then
 * counters switch on and off (telegraphs go out through `emitter` when one is given).
 */
export function dossierUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null = null,
  cause: GameEvent | null = null,
): void {
  const D = content.dossier;
  const keep = detPow(0.5, 1 / D.decayHalfLife);
  const all: DossierView[] = [
    s.dossier.public,
    ...Object.keys(s.dossier.views)
      .sort()
      .map((k) => s.dossier.views[k] as DossierView),
  ];
  for (const v of all) {
    for (const axis of AXIS_IDS) {
      if (axis === 'predictability') continue;
      const c = v.axes[axis];
      c.value = roundTo(c.value * keep, 3) + 0;
      c.confidence = roundTo(c.confidence * keep, 4);
    }
    decaySequences(v.sequences, D.sequence.decay);
    const pr = predictability(content, v.sequences);
    const samples = Object.values(v.sequences.counts).reduce(
      (n, row) => n + Object.values(row).reduce((m, x) => m + x, 0),
      0,
    );
    const cell = v.axes.predictability;
    // No acts seen yet: neutral, not "erratic" (the score is 0 only for lack of data).
    cell.value = samples > 0 ? roundTo(pr * 200 - 100, 3) + 0 : 0;
    cell.confidence = roundTo(Math.min(1, samples * D.learning.confidenceGain), 4);
    v.predictedPlaybook = playbook(content, v.sequences);
  }
  decaySequences(s.dossier.truthSequences, D.sequence.decay);
  const truthSamples = Object.values(s.dossier.truthSequences.counts).reduce(
    (n, row) => n + Object.values(row).reduce((m, x) => m + x, 0),
    0,
  );
  s.dossier.truth.axes.predictability =
    truthSamples > 0
      ? roundTo(predictability(content, s.dossier.truthSequences) * 200 - 100, 3) + 0
      : 0;
  pokerFaceUpkeep(s, content);
  counterUpkeep(s, content, emitter, cause);
}

function decaySequences(seq: SequenceModel, factor: number): void {
  const next: SequenceModel['counts'] = {};
  for (const sit of Object.keys(seq.counts).sort()) {
    const row = seq.counts[sit] ?? {};
    const kept: Record<string, number> = {};
    for (const a of Object.keys(row).sort()) {
      const n = roundTo((row[a] ?? 0) * factor, 4);
      if (n >= 0.01) kept[a] = n;
    }
    if (Object.keys(kept).length > 0) next[sit] = kept;
  }
  seq.counts = next;
}
