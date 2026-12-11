/**
 * Counters (section 16), M9 slice 2: pre-authored reactions to a habit an observer believes in.
 *
 * - Each Aftermath, after views decay, a counter is active while at least one of its observer's
 *   views holds the belief (`when` axis bound) with enough confidence. A counter that just
 *   switched on sends its telegraph through the press (fairness rule 2).
 * - Counters act through three channels only (CLAUDE.md), each scaled by the adaptation dial
 *   and capped by the adaptation setting (fairness rule 3):
 *     1. event weights: systemic templates drawn more often (product of 1 + (m - 1) * dial,
 *        capped at `caps.eventWeight`);
 *     2. NPC utility: the observer's own people favor the counter's verb (sum of bonus * dial,
 *        capped at `caps.npcBonus`);
 *     3. check modifiers: labelled negative A_adapt terms on the player's matching checks (sum
 *        of |value| * dial, scaled down together to `caps.adapt`).
 * - Every effect carries the counter's label, and each one that lands is logged in
 *   `dossier.counters.fired` for the post-mortem ("they stall because you rush bills").
 */
import type { ContentBundle, CounterDef } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { emitTemplate } from '../flags/templates';
import { roundTo } from '../math';
import { evaluate, parseConditionCached } from '../plans/condition';
import type { ActorId, FactionId, PartyId } from '../state/ids';
import type { CounterFiring, DossierView, TargetRef, WorldState } from '../state/types';
import { dialOf, MARKET_KEY, PUBLIC_KEY, situationOf } from './index';
import { rivalAnswers, surprises } from './rivals';

type Observer = CounterDef['observer'];

/** A labelled share of A_adapt for one check (section 5 term A). */
export interface AdaptTerm {
  source: string;
  label: string;
  value: number;
}

/** One counter's part in an event weight, an NPC choice, or a check. */
export interface CounterTerm {
  counter: string;
  label: string;
  value: number;
}

export function counterLabel(content: ContentBundle, c: CounterDef): string {
  return content.strings['en']?.[c.labelKey] ?? c.labelKey;
}

function capsOf(s: WorldState, content: ContentBundle) {
  const caps = content.dossier.caps[s.difficulty.adaptation];
  if (!caps) throw new Error(`no counter caps for ${s.difficulty.adaptation}`);
  return caps;
}

function playerParty(s: WorldState): PartyId | null {
  return s.actors[s.player.actorId]?.partyId ?? null;
}

/** The dossier views a counter's observer reads (sorted; they may not exist yet). */
export function observerKeys(s: WorldState, observer: Observer): string[] {
  switch (observer.kind) {
    case 'faction':
      return (Object.keys(s.factions).sort() as FactionId[])
        .filter((f) => s.factions[f]?.kind === observer.factionKind)
        .map((f) => `faction:${f}`);
    case 'party': {
      const mine = playerParty(s);
      return (Object.keys(s.parties).sort() as PartyId[])
        .filter((p) => {
          if (p === mine) return false;
          const inGov = s.parties[p]?.inGovernment === true;
          return observer.role === 'any' || (observer.role === 'partner' ? inGov : !inGov);
        })
        .map((p) => `party:${p}`);
    }
    case 'outlet':
      return Object.keys(s.info.outlets).sort();
    case 'nation':
      return Object.keys(s.world.nations)
        .sort()
        .map((n) => `nation:${n}`);
    case 'market':
      return [MARKET_KEY];
    case 'public':
      return [PUBLIC_KEY];
  }
}

function viewAt(s: WorldState, key: string): DossierView | undefined {
  return key === PUBLIC_KEY ? s.dossier.public : s.dossier.views[key];
}

/** Does this view believe what the counter needs it to believe? */
export function viewQualifies(v: DossierView | undefined, when: CounterDef['when']): boolean {
  if (!v) return false;
  const cell = v.axes[when.axis];
  if (cell.confidence < when.minConfidence) return false;
  if (when.gte !== undefined && cell.value < when.gte) return false;
  if (when.lte !== undefined && cell.value > when.lte) return false;
  return true;
}

/**
 * Aftermath, after the views decay: switch counters on and off. A counter that just switched
 * on sends its telegraph (when an emitter is given). Naive worlds never adapt.
 */
export function counterUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): string[] {
  const C = s.dossier.counters;
  const next: typeof C.active = {};
  const switchedOn: string[] = [];
  if (dialOf(s, content) > 0)
    for (const c of [...content.counters].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const observers = observerKeys(s, c.observer).filter((k) =>
        viewQualifies(viewAt(s, k), c.when),
      );
      if (observers.length === 0) continue;
      const was = C.active[c.id];
      next[c.id] = { since: was?.since ?? s.tick, observers };
      if (!was) {
        switchedOn.push(c.id);
        if (c.telegraph && emitter)
          emitTemplate(s, content, emitter, cause, c.telegraph.template, null, `counter:${c.id}`);
      }
    }
  C.active = next;
  return switchedOn;
}

function activeDefs(s: WorldState, content: ContentBundle): CounterDef[] {
  const on = s.dossier.counters.active;
  return content.counters
    .filter((c) => on[c.id] !== undefined)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Channel 1: the adaptive multiplier on a systemic template's weight, capped. */
export function eventWeightFactor(
  s: WorldState,
  content: ContentBundle,
  template: string,
): { factor: number; terms: CounterTerm[] } {
  const dial = dialOf(s, content);
  const terms: CounterTerm[] = [];
  let factor = 1;
  for (const c of activeDefs(s, content))
    for (const ch of c.channels) {
      if (ch.type !== 'eventWeight' || ch.template !== template) continue;
      const m = 1 + (ch.multiplier - 1) * dial;
      if (m <= 1) continue;
      factor *= m;
      terms.push({ counter: c.id, label: counterLabel(content, c), value: roundTo(m, 4) });
    }
  return { factor: roundTo(Math.min(factor, capsOf(s, content).eventWeight), 4), terms };
}

function aimsAtPlayer(s: WorldState, target: TargetRef): boolean {
  if (target.kind === 'actor') return target.id === s.player.actorId;
  if (target.kind === 'party') return target.id === playerParty(s);
  return false;
}

/** Is this actor one of the people an active counter's observer can move? */
function memberOf(s: WorldState, actor: ActorId, observers: readonly string[]): boolean {
  const a = s.actors[actor];
  if (!a) return false;
  return (
    (a.partyId !== null && observers.includes(`party:${a.partyId}`)) ||
    (a.factionId !== null && observers.includes(`faction:${a.factionId}`))
  );
}

/** Verbs active counters want this actor to consider (channel 2), sorted. */
export function counterVerbsFor(s: WorldState, content: ContentBundle, actor: ActorId): string[] {
  const out = new Set<string>();
  for (const c of activeDefs(s, content)) {
    const on = s.dossier.counters.active[c.id];
    if (!on || !memberOf(s, actor, on.observers)) continue;
    for (const ch of c.channels) if (ch.type === 'npcAction') out.add(ch.verb);
  }
  // Slice 3: a key rival prepares for the move it expects of you.
  for (const a of rivalAnswers(s, content, actor)) out.add(a.verb);
  return [...out].sort();
}

/** Channel 2: the utility counters add to an NPC choosing `verb` on `target`, capped. */
/** The most `npcBonus` can add for any verb and target this cycle (an upper bound for pruning). */
export function npcBonusCap(s: WorldState, content: ContentBundle): number {
  return capsOf(s, content).npcBonus;
}

export function npcBonus(
  s: WorldState,
  content: ContentBundle,
  actor: ActorId,
  verb: string,
  target: TargetRef,
): { bonus: number; terms: CounterTerm[] } {
  const dial = dialOf(s, content);
  const terms: CounterTerm[] = [];
  let bonus = 0;
  for (const c of activeDefs(s, content)) {
    const on = s.dossier.counters.active[c.id];
    if (!on || !memberOf(s, actor, on.observers)) continue;
    for (const ch of c.channels) {
      if (ch.type !== 'npcAction' || ch.verb !== verb) continue;
      if (ch.target === 'player' && !aimsAtPlayer(s, target)) continue;
      if (
        ch.trigger !== undefined &&
        !evaluate(parseConditionCached(ch.trigger), { state: s, events: [], plan: null })
      )
        continue;
      const v = ch.utilityBonus * dial;
      if (v <= 0) continue;
      bonus += v;
      terms.push({ counter: c.id, label: counterLabel(content, c), value: roundTo(v, 4) });
    }
  }
  for (const a of rivalAnswers(s, content, actor)) {
    if (a.verb !== verb || (a.target === 'player' && !aimsAtPlayer(s, target))) continue;
    const v = content.dossier.rivals.answerBonus * dial;
    bonus += v;
    terms.push({
      counter: THEORY_OF_MIND,
      label: 'Expecting your next move',
      value: roundTo(v, 4),
    });
    break;
  }
  return { bonus: roundTo(Math.min(bonus, capsOf(s, content).npcBonus), 4), terms };
}

/** The firing-log id for a rival acting on its prediction of you (not a content counter). */
export const THEORY_OF_MIND = 'theory_of_mind';

/**
 * Channel 3: labelled A_adapt terms on one of the player's checks (negative values), scaled
 * down together so their total never exceeds the cap.
 */
export function adaptTerms(
  s: WorldState,
  content: ContentBundle,
  kind: string,
  tags: readonly string[],
  action: string | null = null,
): AdaptTerm[] {
  return checkAdaptation(s, content, kind, tags, action).terms;
}

/** Does every qualifying observer of an active counter fail to see this act coming? */
function misfires(
  s: WorldState,
  content: ContentBundle,
  c: CounterDef,
  action: string | null,
): boolean {
  if (action === null) return false;
  const on = s.dossier.counters.active[c.id];
  if (!on || on.observers.length === 0) return false;
  const situation = situationOf(s, content);
  return on.observers.every((k) => surprises(s, content, k, situation, action));
}

/**
 * Channel 3 for one of the player's checks: the capped A_adapt terms of counters that saw it
 * coming, and a surprise bonus (positive, split across them) for counters that misfired because
 * the act was Out of Character for every observer behind them (section 16 test 5).
 */
export function checkAdaptation(
  s: WorldState,
  content: ContentBundle,
  kind: string,
  tags: readonly string[],
  action: string | null,
): { terms: AdaptTerm[]; surprise: AdaptTerm[] } {
  const dial = dialOf(s, content);
  const raw: { c: CounterDef; v: number }[] = [];
  const misfired: CounterDef[] = [];
  for (const c of activeDefs(s, content))
    for (const ch of c.channels) {
      if (ch.type !== 'checkModifier') continue;
      const any = ch.tags.length === 0 && ch.verbs.length === 0;
      if (!any && !ch.verbs.includes(kind) && !ch.tags.some((t) => tags.includes(t))) continue;
      const v = Math.abs(ch.value) * dial;
      if (v <= 0) continue;
      if (misfires(s, content, c, action)) {
        if (!misfired.includes(c)) misfired.push(c);
      } else raw.push({ c, v });
    }
  const total = raw.reduce((n, x) => n + x.v, 0);
  const cap = capsOf(s, content).adapt;
  const k = total > cap ? cap / total : 1;
  const terms = raw.map(({ c, v }) => ({
    source: `counter:${c.id}`,
    label: counterLabel(content, c),
    // Rounded down in size so the capped total never creeps over the cap.
    value: -Math.floor(v * k * 1000) / 1000 + 0,
  }));
  const bonus = content.dossier.rivals.surpriseBonus * dial;
  const surprise = misfired.map((c) => ({
    source: `surprise:${c.id}`,
    label: 'They did not see this coming',
    value: roundTo(bonus / misfired.length, 3),
  }));
  return { terms, surprise };
}

/** Log a counter that changed something (kept to `firedKeep`, newest last). */
export function noteFired(s: WorldState, content: ContentBundle, f: CounterFiring): void {
  const log = s.dossier.counters.fired;
  log.push(f);
  const keep = content.dossier.firedKeep;
  if (log.length > keep) log.splice(0, log.length - keep);
}

/** After a check: log the counters whose A_adapt terms were in its breakdown. */
export function noteCheckFirings(
  s: WorldState,
  content: ContentBundle,
  checkId: string,
  modifiers: readonly { source: string; value: number }[],
): void {
  for (const m of modifiers)
    if (m.source.startsWith('counter:'))
      noteFired(s, content, {
        tick: s.tick,
        counter: m.source.slice('counter:'.length),
        channel: 'checkModifier',
        detail: checkId,
        value: m.value,
      });
}
