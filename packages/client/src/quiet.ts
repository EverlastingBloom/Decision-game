/**
 * Skip quiet phases (D-109, on by default): after End Phase, keep advancing while the new phase
 * holds nothing the player can act on. Decided only from the fogged view, phase by phase, and only
 * for what the player can actually do in that phase:
 * - Briefing, Agenda and Election always stop. Agenda is the guaranteed window to act.
 * - Negotiation stops for a pending decision, an open negotiation, a bill in debate (the speech
 *   window), an amendment awaiting the player (Speech and Negotiate work only here), or an open
 *   summit (summit moves are played only here; M10 slice 7, D-122).
 * - Resolution and Aftermath stop only for a pending decision (ultimatums are decisions too).
 * - A government in formation or the end of the run always stops.
 */
import type { FoggedView } from '@mandate/core';

/** At most this many phases advance on one press (a full cycle is five). */
export const QUIET_SKIP_CAP = 6;

const ALWAYS_STOP = new Set(['Briefing', 'Agenda', 'Election', 'GameOver']);

export function isQuiet(v: FoggedView): boolean {
  if (ALWAYS_STOP.has(v.phase)) return false;
  if (v.gameOver !== null || v.formation !== null) return false;
  if (v.pendingDecisions.length > 0) return false;
  if (v.phase === 'Negotiation') {
    if (v.negotiations.some((n) => n.status === 'open')) return false;
    if (v.world.summits.some((s) => s.status === 'open')) return false;
    for (const b of v.legislature.bills) {
      if (b.status === 'Debate') return false;
      if (b.amendments.some((a) => a.status === 'proposed')) return false;
    }
  }
  return true;
}
