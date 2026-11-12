/**
 * Bait-and-switch events (section 16), M9 slice 3.
 *
 * - At Briefing, at most once per `caps.baitEvery` cycles (none on Naive), a bait whose observer
 *   believes the matching habit firmly (`when`, with its confidence threshold) opens its interrupt
 *   decision, with a visible tell. Its first option is the non-habitual alternative, which is
 *   also what an unanswered decision takes.
 * - Taking the habit option arms the trap: after `trap.delay` cycles its story runs and its
 *   effects land, scaled by the adaptation setting's `baitSeverity` (fixed when taken).
 * - Every bait is logged with whether it was taken, for the post-mortem.
 */
import type { BaitDef, ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { openInterrupt } from '../flags/generator';
import { applyEffects, emitTemplate, templateDef } from '../flags/templates';
import { roundTo } from '../math';
import type { DossierView, WorldState } from '../state/types';
import { observerKeys, viewQualifies } from './counters';
import { PUBLIC_KEY } from './index';

function viewAt(s: WorldState, key: string): DossierView | undefined {
  return key === PUBLIC_KEY ? s.dossier.public : s.dossier.views[key];
}

function capsOf(s: WorldState, content: ContentBundle) {
  const c = content.dossier.caps[s.difficulty.adaptation];
  if (!c) throw new Error(`no caps for ${s.difficulty.adaptation}`);
  return c;
}

/** Baits an observer would set right now, firmest belief first. */
export function eligibleBaits(s: WorldState, content: ContentBundle): BaitDef[] {
  const scored: { b: BaitDef; conf: number }[] = [];
  for (const b of content.baits) {
    let conf = 0;
    for (const key of observerKeys(s, b.observer)) {
      const v = viewAt(s, key);
      if (viewQualifies(v, b.when)) conf = Math.max(conf, v?.axes[b.when.axis].confidence ?? 0);
    }
    if (conf > 0) scored.push({ b, conf });
  }
  return scored.sort((x, y) => y.conf - x.conf || (x.b.id < y.b.id ? -1 : 1)).map((x) => x.b);
}

/** Is a bait allowed this cycle (setting and cooldown)? */
export function baitReady(s: WorldState, content: ContentBundle): boolean {
  const every = capsOf(s, content).baitEvery;
  if (every === null) return false;
  const last = s.dossier.baits.lastTick;
  if (last !== null && s.tick - last < every) return false;
  return !s.pendingDecisions.some((d) => s.dossier.baits.log.some((r) => r.decisionId === d.id));
}

/** Briefing: spring due traps, then perhaps set one bait. Returns the bait set, if any. */
export function baitUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): string | null {
  const B = s.dossier.baits;
  const due = B.pending.filter((p) => p.dueTick <= s.tick);
  B.pending = B.pending.filter((p) => p.dueTick > s.tick);
  for (const p of due) {
    const b = content.baits.find((x) => x.id === p.bait);
    if (!b) continue;
    const ev = emitTemplate(s, content, emitter, cause, b.trap.template, null, `bait:${b.id}`);
    const scaled = b.trap.effects.map((e) => ({
      metric: { path: e.metric.path, delta: roundTo(e.metric.delta * p.scale, 3) },
    }));
    applyEffects(s, content, scaled, {}, [], ev?.id ?? null);
  }
  if (!baitReady(s, content)) return null;
  const b = eligibleBaits(s, content)[0];
  if (!b) return null;
  const t = templateDef(content, b.template);
  if (!t) return null;
  const ev = emitTemplate(s, content, emitter, cause, t.id, null, `bait:${b.id}`);
  const d = openInterrupt(s, t, ev?.id ?? null, b.tellKey);
  if (!d) return null;
  B.lastTick = s.tick;
  B.log.push({ tick: s.tick, bait: b.id, decisionId: d.id, taken: null });
  return b.id;
}

/** A bait's decision was answered: the habit option arms the trap. */
export function baitChoice(
  s: WorldState,
  content: ContentBundle,
  decisionId: string,
  optionId: string,
): void {
  const rec = s.dossier.baits.log.find((r) => r.decisionId === decisionId && r.taken === null);
  if (!rec) return;
  const b = content.baits.find((x) => x.id === rec.bait);
  if (!b) return;
  rec.taken = optionId === b.habitOption;
  if (rec.taken)
    s.dossier.baits.pending.push({
      bait: b.id,
      dueTick: s.tick + b.trap.delay,
      scale: capsOf(s, content).baitSeverity,
    });
}
