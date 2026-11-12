/**
 * App-wide UI actions (section 18's target-first pattern): any name, seat, or card can open the
 * target drawer or jump to a scene without passing callbacks through every panel.
 */
import { createContext } from 'preact';
import type { TargetRef } from '@mandate/core';

export interface UiActions {
  /** Open the target drawer on this target (who they are, and every action aimed at them). */
  select: (tg: TargetRef) => void;
  /** Switch scene by id (`desk`, `briefing`, ...). */
  go: (scene: string) => void;
}

export const UiCtx = createContext<UiActions>({
  select: () => undefined,
  go: () => undefined,
});
