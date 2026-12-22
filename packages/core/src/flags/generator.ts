/**
 * The systemic event generator (section 15). At Briefing it builds the candidate list from the
 * state (templates with a `generator` block whose `requires` holds; weight = base x every
 * multiplier whose condition holds) and draws N events without replacement, N = clamp(min +
 * floor(volatility / perVolatility), min, max), with a diversity penalty on a drawn domain and
 * a pileup limit on high-severity events still open. Interrupt events open a decision; an
 * unanswered one takes its first option when Resolution begins. Draws come from the 'events'
 * stream forked by tick, so they never depend on anything else that happened this cycle.
 * Adaptive bias (M9, section 16): active counters multiply their templates' weights, capped by
 * the adaptation setting; each candidate lists the counters behind its weight, and a drawn
 * template logs them as firings.
 */
import type { ContentBundle, EventTemplateDef } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { baitChoice } from '../dossier/baits';
import { eventWeightFactor, noteFired, type CounterTerm } from '../dossier/counters';
import { clamp } from '../math';
import { evaluate, parseConditionCached } from '../plans/condition';
import { rngStream } from '../rng';
import type { DecisionId } from '../state/ids';
import { packEventFactor } from '../scenarios/packs';
import { brand } from '../state/ids';
import type { Decision, WorldState } from '../state/types';
import { applyEffects, emitTemplate, templateDef } from './templates';

function holds(s: WorldState, text: string): boolean {
  return evaluate(parseConditionCached(text), { state: s, events: [], plan: null });
}

export interface Candidate {
  template: EventTemplateDef;
  weight: number;
  /** The capped adaptive multiplier already in `weight` (1 when no counter is behind it). */
  adaptive: number;
  /** The counters behind `adaptive`, with their labels (section 16 breakdown rule). */
  counters: CounterTerm[];
}

/** Candidates with their weights for this state (labelled by template id, for tests and UI). */
export function eventCandidates(s: WorldState, content: ContentBundle): Candidate[] {
  const out: Candidate[] = [];
  for (const t of [...content.events].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const g = t.generator;
    if (!g || t.deprecated) continue;
    if (g.requires && !holds(s, g.requires)) continue;
    let w = g.weight;
    for (const m of g.multipliers) if (holds(s, m.when)) w *= m.factor;
    const { factor, terms } = eventWeightFactor(s, content, t.id);
    w *= factor;
    // M11 slice 5 (D-132): a scenario pack's weighting (part of the run, not adaptive).
    w *= packEventFactor(s, content, t.id);
    if (w > 0) out.push({ template: t, weight: w, adaptive: factor, counters: terms });
  }
  return out;
}

export function eventCount(s: WorldState, content: ContentBundle): number {
  const G = content.butterfly.generator;
  return clamp(
    G.minEvents + Math.floor(s.world.volatility / G.perVolatility),
    G.minEvents,
    G.maxEvents,
  );
}

/** Briefing: close old events, then draw this cycle's. Returns the templates drawn. */
export function generatorUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): string[] {
  const G = content.butterfly.generator;
  const ev = s.butterfly.events;
  ev.open = ev.open.filter((o) => s.tick - o.tick < G.openCycles);
  let pool = eventCandidates(s, content);
  const n = eventCount(s, content);
  const r = rngStream(s.rng, 'events').fork(`${s.tick}`);
  const drawn: string[] = [];
  while (drawn.length < n && pool.length > 0) {
    const total = pool.reduce((a, c) => a + c.weight, 0);
    if (total <= 0) break;
    let x = r.next() * total;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      x -= pool[i]?.weight ?? 0;
      if (x < 0) {
        idx = i;
        break;
      }
    }
    const pick = pool[idx];
    if (!pick) break;
    pool = pool.filter((_, i) => i !== idx);
    const t = pick.template;
    if (
      t.severity === 'high' &&
      ev.open.filter((o) => o.severity === 'high').length >= G.maxOpenHigh
    )
      continue; // pileup limit: skip, and the slot stays free for a lesser event
    pool = pool.map((c) =>
      c.template.domain === t.domain ? { ...c, weight: c.weight * G.diversityPenalty } : c,
    );
    const e = emitTemplate(s, content, emitter, cause, t.id, null, 'generator');
    for (const c of pick.counters)
      noteFired(s, content, {
        tick: s.tick,
        counter: c.counter,
        channel: 'eventWeight',
        detail: t.id,
        value: c.value,
      });
    ev.open.push({
      id: `ev:sys:${s.butterfly.nextSeq++}`,
      template: t.id,
      domain: t.domain,
      severity: t.severity,
      tick: s.tick,
      subject: null,
    });
    openInterrupt(s, t, e?.id ?? null);
    drawn.push(t.id);
  }
  return drawn;
}

/** Open the decision of an interrupt template (section 3). Returns it, or null for none. */
export function openInterrupt(
  s: WorldState,
  t: EventTemplateDef,
  causedBy: Decision['causedBy'],
  tellKey?: string,
): Decision | null {
  const intr = t.generator?.interrupt;
  if (!intr) return null;
  const d: Decision = {
    id: brand<DecisionId>(`dec:event:${s.butterfly.nextSeq++}`),
    kind: `event:${t.id}`,
    promptKey: intr.promptKey,
    options: intr.options.map((o) => ({
      id: o.id,
      labelKey: o.labelKey,
      irreversible: o.irreversible,
    })),
    actionsRemaining: 0,
    createdTick: s.tick,
    causedBy,
    ...(tellKey !== undefined ? { tellKey } : {}),
  };
  s.pendingDecisions.push(d);
  return d;
}

/** Apply the chosen option of an event decision (player choice or the default). */
export function resolveEventDecision(
  s: WorldState,
  content: ContentBundle,
  d: Decision,
  optionId: string,
): boolean {
  if (!d.kind.startsWith('event:')) return false;
  const t = templateDef(content, d.kind.slice('event:'.length));
  const opt = t?.generator?.interrupt?.options.find((o) => o.id === optionId);
  if (!opt) return false;
  applyEffects(s, content, opt.effects, {}, [], d.causedBy);
  // M9: a bait's habit option arms its trap (section 16).
  baitChoice(s, content, d.id, optionId);
  return true;
}

/** Entering Resolution: unanswered event decisions take their first option. */
export function defaultEventDecisions(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const keep: Decision[] = [];
  for (const d of s.pendingDecisions) {
    if (!d.kind.startsWith('event:')) {
      keep.push(d);
      continue;
    }
    const first = d.options[0];
    if (first) {
      resolveEventDecision(s, content, d, first.id);
      if (emitter && cause)
        emitter.emitFollowUp(
          cause,
          'DecisionResolved',
          { decisionId: d.id, optionId: first.id },
          {
            actors: [s.player.actorId],
          },
        );
    }
  }
  s.pendingDecisions = keep;
}
