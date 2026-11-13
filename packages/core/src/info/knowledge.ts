/**
 * FAFO knowledge (section 1A rules 6 and 7, section 17), M8 slice 5.
 *
 * - Lab Notebook: every player action and the outcome the player saw, with what they knew of
 *   the target at the time. Browsable as raw tallies ("Bribe on zealot: 0 of 3"), never rules.
 * - Hypothesis Board: the player pins a belief (a verb, optionally a target type, works or
 *   fails). Notebook lines attach as supporting, contradicting, or unrelated. Tallies only; at
 *   `confirmAfter` consistent observations the player may confirm it into the Field Manual.
 * - Field Manual v1 (`knowledge`): notes written only after the player witnessed something: a
 *   known type acting, a scenario that ran its course after warnings, a chain that completed, a
 *   tell read correctly. Notes change what the UI shows, never numbers.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import type { ActorId } from '../state/ids';
import type {
  Hypothesis,
  KnowledgeEntry,
  NotebookEntry,
  QueuedVerb,
  WorldState,
} from '../state/types';

const WORKS = new Set(['success', 'critical_success']);
const FAILS = new Set(['failure', 'critical_failure']);

/** Record a Field Manual note (once per sighting; the count grows). */
export function note(s: WorldState, id: string, category: KnowledgeEntry['category']): boolean {
  const e = s.player.knowledge.entries[id];
  if (e) {
    e.seenCount += 1;
    e.lastRun = s.player.knowledge.runsCompleted;
    return false;
  }
  const run = s.player.knowledge.runsCompleted;
  s.player.knowledge.entries[id] = { id, category, seenCount: 1, lastRun: run, firstRun: run };
  return true;
}

/** After a player verb resolves: write the notebook line (and an archetype note if known). */
export function recordNotebook(
  s: WorldState,
  content: ContentBundle,
  item: QueuedVerb,
  tier: string,
): void {
  if (item.side !== 'player') return;
  const K = content.info.knowledge;
  let archetype: string | null = null;
  let level = 0;
  if (item.target.kind === 'actor') {
    const a = s.actors[item.target.id as ActorId];
    level = a?.observation ?? 0;
    if (a && level >= K.archetypeLevel) archetype = a.archetype;
  } else level = s.info.observation[`${item.target.kind}:${String(item.target.id)}`]?.level ?? 0;
  const entry: NotebookEntry = {
    seq: s.info.nextSeq++,
    tick: s.tick,
    verb: item.verb,
    targetKind: item.target.kind,
    archetype,
    level,
    tier,
  };
  s.info.notebook.push(entry);
  if (s.info.notebook.length > K.notebookKeep)
    s.info.notebook.splice(0, s.info.notebook.length - K.notebookKeep);
  if (archetype !== null) note(s, `archetype:${archetype}`, 'archetype');
}

/** Evidence for a hypothesis, as tallies (never a verdict). */
export function evidenceFor(
  s: WorldState,
  h: Hypothesis,
): { supporting: number; contradicting: number; unrelated: number } {
  let supporting = 0;
  let contradicting = 0;
  let unrelated = 0;
  for (const e of s.info.notebook) {
    if (e.verb !== h.verb) continue;
    if (h.archetype !== null && e.archetype !== h.archetype) {
      // Same action, but on a target whose type was unknown or different.
      if (e.archetype === null) unrelated++;
      continue;
    }
    const works = WORKS.has(e.tier);
    const fails = FAILS.has(e.tier);
    if (!works && !fails) unrelated++;
    else if ((h.expect === 'works') === works) supporting++;
    else contradicting++;
  }
  return { supporting, contradicting, unrelated };
}

export function canConfirm(s: WorldState, content: ContentBundle, h: Hypothesis): boolean {
  const ev = evidenceFor(s, h);
  return (
    h.confirmedTick === null &&
    ev.contradicting === 0 &&
    ev.supporting >= content.info.knowledge.confirmAfter
  );
}

/** Pin a belief. Returns an error message, or null. */
export function pinHypothesis(
  s: WorldState,
  content: ContentBundle,
  verb: string,
  archetype: string | null,
  expect: 'works' | 'fails',
): string | null {
  if (!content.verbs.some((v) => v.id === verb)) return `unknown verb ${verb}`;
  if (archetype !== null && !content.archetypes.some((a) => a.id === archetype))
    return `unknown type ${archetype}`;
  const open = s.info.hypotheses.filter((h) => h.confirmedTick === null);
  if (open.length >= content.info.knowledge.maxPinned) return 'the board is full';
  const id = `hyp:${verb}:${archetype ?? 'any'}:${expect}`;
  if (s.info.hypotheses.some((h) => h.id === id)) return 'already pinned';
  s.info.hypotheses.push({ id, verb, archetype, expect, pinnedTick: s.tick, confirmedTick: null });
  return null;
}

export function dropHypothesis(s: WorldState, id: string): string | null {
  const before = s.info.hypotheses.length;
  s.info.hypotheses = s.info.hypotheses.filter((h) => h.id !== id || h.confirmedTick !== null);
  return s.info.hypotheses.length === before ? `no open hypothesis ${id}` : null;
}

/** Confirm a hypothesis the evidence allows: it becomes a Field Manual note. */
export function confirmHypothesis(
  s: WorldState,
  content: ContentBundle,
  id: string,
  emitter: Emitter,
): string | null {
  const h = s.info.hypotheses.find((x) => x.id === id);
  if (!h) return `no hypothesis ${id}`;
  if (!canConfirm(s, content, h)) return 'not enough consistent evidence yet';
  h.confirmedTick = s.tick;
  note(s, id, 'hypothesis');
  emitter.emit('HypothesisConfirmed', { id }, { actors: [s.player.actorId] });
  return null;
}

/** Aftermath: notes for what the player witnessed this cycle. */
export function manualUpkeep(
  s: WorldState,
  _content: ContentBundle,
  emitter: Emitter,
  cause: GameEvent,
): void {
  const fresh: string[] = [];
  // A scenario that ran its course after you saw its warnings.
  for (const inst of s.butterfly.scenarios)
    if (inst.outcome !== null && inst.warnings > 0 && inst.history.at(-1)?.tick === s.tick)
      if (note(s, `scenario:${inst.def}`, 'scenario')) fresh.push(`scenario:${inst.def}`);
  // A chain that completed in front of you.
  for (const r of s.butterfly.sprouts.history)
    if (r.emitted && r.event !== null && r.dueTick === s.tick)
      if (note(s, `sprout:${r.sprout}`, 'sprout')) fresh.push(`sprout:${r.sprout}`);
  // A lie you saw through: a tell surfaced and you did not take the advice.
  for (const a of s.actorSys.advice)
    if (a.tick === s.tick && a.followed === false && a.spin !== 'none' && a.tell?.surfaced)
      if (note(s, `tell:${a.tell.kind}`, 'tell')) fresh.push(`tell:${a.tell.kind}`);
  for (const id of fresh) emitter.emitFollowUp(cause, 'ManualNoteAdded', { id });
}
