import type { GameEvent } from '@mandate/core';

/**
 * The chance of success of every check the player's own acts rolled in one dispatch. Matched by
 * check id, not by actor: an adviser often carries the act out, and the check is then theirs.
 */
export function playerOdds(events: readonly GameEvent[]): number[] {
  const mine = new Set<string>();
  for (const e of events)
    if (e.kind === 'VerbApplied' && e.data.side === 'player') mine.add(e.data.checkId);
  const odds: number[] = [];
  for (const e of events)
    if (e.kind === 'CheckResolved' && mine.has(e.data.checkId)) odds.push(e.data.p);
  return odds;
}
