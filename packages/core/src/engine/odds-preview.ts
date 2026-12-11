/**
 * Fogged odds for a verb the player is considering (sections 5, 14, 18): a word at level 0, a
 * band at 1 and 2, a point at 3, exact at 4, after the difficulty tier's shift and cap. Noise
 * is hashed, so the same question at the same tick gives the same answer. The state is never
 * changed (the preview works on a copy).
 */
import type { ContentBundle } from '@mandate/content/schema';
import {
  checkIdFor,
  displayModifiers,
  displayOdds,
  effectiveOddsLevel,
  type OddsDisplay,
  type ShownModifier,
} from '../checks';
import type { QueuedVerb, TargetRef, WorldState } from '../state/types';
import { prepareVerb, verbOdds } from '../verbs/pipeline';
import { observationOf, targetKey } from '../verbs/targets';

export interface OddsPreview {
  odds: OddsDisplay;
  modifiers: ShownModifier[];
}

export function previewOdds(
  state: WorldState,
  content: ContentBundle,
  verb: string,
  target: TargetRef,
): OddsPreview | null {
  // Read-only: prepareVerb and verbOdds are pure, so no copy of the world is needed (D-109;
  // odds-preview.test.ts checks every verb x target kind leaves the state byte-identical).
  const s = state;
  const item: QueuedVerb = {
    seq: -1,
    verb,
    actor: s.player.actorId,
    target,
    params: {},
    priority: 0,
    queuedTick: s.tick,
    source: 'player',
    side: 'player',
    planId: null,
    stepId: null,
    checkAdjust: [],
    capitalSpent: content.verbs.find((v) => v.id === verb)?.cost.capital ?? 0,
    causedBy: null,
  };
  const p = prepareVerb(s, content, item);
  if (!p) return null;
  const { p: chance, modifiers } = verbOdds(s, content, p);
  const level = effectiveOddsLevel(observationOf(s, target), s.difficulty.tier, content);
  const id = checkIdFor(`preview:${verb}`, s.player.actorId, targetKey(target), s.tick);
  return {
    odds: displayOdds(chance, id, s.tick, level, content),
    modifiers: displayModifiers(modifiers, level),
  };
}
