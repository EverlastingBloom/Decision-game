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
 * Contagion (a neighbour's civil war, crisis, or coup) comes between steps 1 and 2. M10 slice 5:
 * treaties in force (effects, clause tests, annexes, defense triggers, obligations) follow the
 * nations' actions, and then the demand you lose to sanctions and tariffs, less what trade
 * treaties add (treaties.ts).
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { nationsAct } from './ai';
import { summitUpkeep } from './summit';
import { treatyUpkeep } from './treaties';
import { contagion, relationsUpkeep, updateDemandDrag, worldEconomy } from './world';

export {
  chooseAction,
  foreignAfterVerb,
  liftSanction,
  recentDefection,
  sanctionOn,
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
export {
  addGrudge,
  grudgeOf,
  nationIds,
  playerSanctions,
  regionalAlly,
  sanctionersOf,
} from './world';
export {
  actKey,
  billThreshold,
  hasTreaty,
  noteRatificationVote,
  playerTreaties,
  ratificationRule,
  seedTreaties,
  settleRatifications,
  signTreaty,
  treatyAfterVerb,
  treatyTemplate,
  treatyUpkeep,
  type RatificationOutcome,
  type SignArgs,
} from './treaties';
export {
  majorityMargin,
  openSummit,
  openSummitWith,
  summitIssues,
  summitLeverage,
  summitMove,
  summitReservation,
  summitUpkeep,
  summitUtility,
  type SummitOffer,
} from './summit';
export {
  applyDiplomacy,
  diplomacyOdds,
  planDiplomacy,
  type DiplomacyPlan,
  type DiplomacyResult,
} from './diplomacy';

import type { WorldState } from '../state/types';

export function foreignUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const coups = worldEconomy(s, content, emitter, cause);
  const crisis = contagion(s, content, coups);
  nationsAct(s, content, emitter, cause);
  const trade = treatyUpkeep(s, content, emitter ? emitter.all() : [], emitter, cause);
  updateDemandDrag(s, content, crisis - trade);
  relationsUpkeep(s, content);
  // M10 slice 6a: crises open summits; unanswered summits lapse.
  summitUpkeep(s, content, emitter, cause);
}
