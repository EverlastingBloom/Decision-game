/**
 * The world AI (section 13, M10 slice 4). `foreignUpkeep` is the world update loop, run in
 * Aftermath before the escalation ladder:
 *
 * 1. every nation's coarse economy and domestic status, and world-level shocks (`world.ts`);
 * 2. every nation's goal engine picks an action, sorted by NationId (`ai.ts`);
 * 3. diplomatic events follow from the actions (sanction packages bloc members may join);
 * 4. relations, grudges, and beliefs drift (`world.ts`);
 * 5. world events go out with fog: covert acts only when the fog roll sees them.
 *
 * Contagion (a neighbour's civil war, crisis, or coup) and the demand you lose to sanctions and
 * tariffs come between steps 1 and 2.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { nationsAct } from './ai';
import { contagion, relationsUpkeep, updateDemandDrag, worldEconomy } from './world';

export {
  chooseAction,
  foreignAfterVerb,
  liftSanction,
  recentDefection,
  scoreActions,
  type ScoredAction,
} from './ai';
export {
  FOREIGN_LEADER_ROLE,
  emptyWorldAI,
  nationIdeologyGap,
  makeForeignLeader,
  seedWorldAI,
} from './setup';
export { addGrudge, grudgeOf, nationIds, regionalAlly, sanctionersOf } from './world';

import type { WorldState } from '../state/types';

export function foreignUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const coups = worldEconomy(s, content, emitter, cause);
  updateDemandDrag(s, content, contagion(s, content, coups));
  nationsAct(s, content, emitter, cause);
  relationsUpkeep(s, content);
}
