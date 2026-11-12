/**
 * App-wide UI actions (section 18's target-first pattern): any name, seat, or card can open the
 * target drawer or jump to a scene without passing callbacks through every panel.
 */
import { createContext } from 'preact';
import type { OddsPreview, TargetRef } from '@mandate/core';

export interface UiActions {
  /** Open the target drawer on this target (who they are, and every action aimed at them). */
  select: (tg: TargetRef) => void;
  /** Switch scene by id (`desk`, `briefing`, ...). */
  go: (scene: string) => void;
  /** Fogged odds for a verb on a target (words, bands, or points by what you know). */
  odds: (verb: string, target: TargetRef) => OddsPreview | null;
}

export const UiCtx = createContext<UiActions>({
  select: () => undefined,
  go: () => undefined,
  odds: () => null,
});
