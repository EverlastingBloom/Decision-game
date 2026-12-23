/**
 * The M4 part of the fogged view: the verb catalog (straight from content, so removing a verb
 * file removes it from the UI), legal targets, the player's queue and recent outcomes, probe
 * results, advice as claimed (never the truth), rumors heard, plans, and the favor ledger.
 * Nothing here labels a choice good or bad (section 1A).
 */
import { intelCostScale } from '../difficulty/tiers';
import type { ContentBundle } from '@mandate/content/schema';
import type { ProbeReport, TargetRef, WorldState } from '../state/types';
import { allTargets, parseTargetKey } from '../verbs/targets';
import { label } from '../text';

export interface VerbCatalogEntry {
  id: string;
  label: string;
  category: string;
  /** Target kinds the verb was written for; every other kind still resolves (fallback). */
  targets: string[];
  cost: { attention: number; capital: number; capitals: Record<string, number> };
  irreversible: boolean;
  probe: boolean;
}

export interface VerbsView {
  catalog: VerbCatalogEntry[];
  targets: TargetRef[];
  queued: { seq: number; verb: string; target: TargetRef; source: string }[];
  recent: {
    seq: number;
    tick: number;
    verb: string;
    target: TargetRef | null;
    tier: string;
    fallback: boolean;
  }[];
  probes: ProbeReport[];
  /** In-world honeymoon (section 1A rule 4): tied to the tick only. */
  honeymoon: boolean;
}

export interface AdviceView {
  id: string;
  advisor: string;
  topic: string;
  claim: number;
  recommended: { verb: string; target: TargetRef } | null;
  confidence: number;
  /** A tell the player noticed (null when none surfaced). Never says whether it is a lie. */
  tell: string | null;
}

export interface PlanView {
  id: string;
  name: string;
  status: string;
  capitalLeft: number;
  attentionSpent: number;
  steps: { id: string; verb: string; status: string; outcome: string | null }[];
  contingencies: { id: string; when: string; firedTicks: number[] }[];
}

const RECENT = 12;

const roundCost = (x: number): number => Math.round(x * 100) / 100;

export function buildVerbsView(s: WorldState, content: ContentBundle): VerbsView {
  return {
    catalog: content.verbs
      .filter((v) => !v.deprecated)
      .map((v) => ({
        id: v.id,
        label: label(`verb.${v.id}.label`),
        category: v.category,
        targets: [...v.targets],
        // M9: intel verbs cost more on harder tiers (section 17); the panel shows the real price.
        cost: {
          attention: v.cost.attention,
          capital: roundCost(v.cost.capital * intelCostScale(s, content, v)),
          capitals: Object.fromEntries(
            Object.entries(v.cost.capitals)
              .filter(([, n]) => (n ?? 0) > 0)
              .map(([k, n]) => [k, roundCost((n ?? 0) * intelCostScale(s, content, v))]),
          ) as Record<string, number>,
        },
        irreversible: v.irreversible,
        probe: v.probe,
      }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
    targets: allTargets(s),
    queued: s.verbs.queue
      .filter((q) => q.side === 'player')
      .map((q) => ({
        seq: q.seq,
        verb: q.verb,
        target: { ...q.target } as TargetRef,
        source: q.source,
      })),
    recent: s.verbs.history
      .filter((r) => r.side === 'player')
      .slice(-RECENT)
      .map((r) => ({
        seq: r.seq,
        tick: r.tick,
        verb: r.verb,
        target: parseTargetKey(r.targetKey),
        tier: r.tier,
        fallback: r.fallback,
      })),
    probes: s.verbs.probes.map((p) => ({ ...p })),
    honeymoon: s.tick <= content.verbEngine.learningBudget.lastTick,
  };
}

export function buildAdviceView(s: WorldState): AdviceView[] {
  return s.actorSys.advice
    .filter((i) => !i.omitted)
    .map((i) => ({
      id: i.id,
      advisor: i.advisor,
      topic: i.topic,
      claim: i.claimValue,
      recommended: i.recommended
        ? { verb: i.recommended.verb, target: { ...i.recommended.target } as TargetRef }
        : null,
      confidence: i.confidence,
      tell: i.tell?.surfaced ? `tell.${i.tell.kind}` : null,
    }));
}

export function buildPlansView(s: WorldState): PlanView[] {
  return [...s.plans.active, ...s.plans.finished].map((p) => ({
    id: p.id,
    name: p.name,
    status: p.status,
    capitalLeft: p.capitalLeft,
    attentionSpent: p.attentionSpent,
    steps: p.steps.map((st) => ({
      id: st.id,
      verb: st.verb,
      status: st.status,
      outcome: st.outcome,
    })),
    contingencies: p.contingencies.map((c) => ({
      id: c.id,
      when: c.whenSrc,
      firedTicks: [...c.firedTicks],
    })),
  }));
}

/** How far a rumor has spread, in four words' worth of steps (never the number). */
const SPREAD_BANDS = [0.25, 0.45, 0.65] as const;

export interface RumorView {
  id: string;
  topic: string;
  subject: string;
  tick: number;
  /** 0 whispers, 1 spreading, 2 widespread, 3 everywhere. */
  spread: number;
  /** Where it started, once the player has found out (null otherwise). */
  origin: string | null;
  originKnown: boolean;
  mutated: boolean;
}

/** Rumors the player has heard: topic, subject, spread; never whether they are true. */
export function buildRumorsView(s: WorldState): RumorView[] {
  return s.info.rumors.map((r) => ({
    id: r.id,
    topic: r.claim.topic,
    subject: r.claim.subject,
    tick: r.bornTick,
    spread: SPREAD_BANDS.filter((b) => r.strength >= b).length,
    origin: r.originKnown ? (r.origin ?? null) : null,
    originKnown: r.originKnown,
    mutated: r.mutated,
  }));
}
