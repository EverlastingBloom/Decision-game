/**
 * Term Cycle state machine (section 3):
 * Briefing -> Agenda -> Negotiation -> Resolution -> Aftermath -> (Election ->) Briefing,
 * with GameOver reachable on hard fail or end of run.
 *
 * Entering a phase runs that phase's engine work. M1 implements resource refill, agenda,
 * flag decay and purge, term boundaries, and a placeholder election; systems from later
 * milestones plug into the marked hooks.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { economyCycle } from '../economy';
import { decayFlags, plantFlag, purgeFlags } from '../flags';
import type { GameOverRecord, Phase, WorldState } from '../state/types';
import type { Emitter } from './bus';
import type { GameEvent } from './events';

export const PHASE_ORDER: readonly Phase[] = [
  'Briefing',
  'Agenda',
  'Negotiation',
  'Resolution',
  'Aftermath',
];

export interface PhaseContext {
  state: WorldState;
  content: ContentBundle;
  emitter: Emitter;
  /** Draw economic shocks at Briefing (engine option; tests disable it for steady-state runs). */
  shocks: boolean;
}

/** 1-based term number for a tick. */
export function termOf(tick: number, cyclesPerTerm: number): number {
  return Math.floor((tick - 1) / cyclesPerTerm) + 1;
}

/** 1-based cycle within its term. */
export function cycleInTerm(tick: number, cyclesPerTerm: number): number {
  return ((tick - 1) % cyclesPerTerm) + 1;
}

function syncDerivedCapital(s: WorldState): void {
  s.player.capital = s.player.capitals.public + s.player.capitals.elite;
  s.player.capitalCap = s.player.capitalCaps.public + s.player.capitalCaps.elite;
}

/** Briefing: advance the cycle, refill Attention and capital income, issue reports. */
function enterBriefing(ctx: PhaseContext, cause: GameEvent): void {
  const { state: s, content, emitter } = ctx;
  const tun = content.tunables;
  const perTerm = tun.engine.cyclesPerTerm;
  if (cycleInTerm(s.tick, perTerm) === 1) s.player.planBTokens = tun.player.planBTokensPerTerm;
  emitter.emitFollowUp(cause, 'CycleStarted', {
    term: termOf(s.tick, perTerm),
    cycleInTerm: cycleInTerm(s.tick, perTerm),
  });

  s.player.attention = s.player.attentionMax;
  s.player.agenda = [];
  const gained: Record<string, number> = {};
  for (const k of ['public', 'elite', 'donor', 'military', 'foreign'] as const) {
    const before = s.player.capitals[k];
    const after = Math.min(s.player.capitalCaps[k], before + tun.player.incomePerCycle[k]);
    s.player.capitals[k] = after;
    gained[k] = after - before;
  }
  syncDerivedCapital(s);
  emitter.emitFollowUp(cause, 'ResourcesRefilled', {
    attention: s.player.attention,
    capitalsGained: gained,
  });
  // Economy v1 (M2): monthly sub-steps, central bank, bonds, shocks, derived indices.
  const econEvents = economyCycle(s, content, { shocks: ctx.shocks });
  const econRoot = emitter.emitFollowUp(cause, 'EconomyAdvanced', {
    substeps: tun.engine.economySubsteps,
  });
  for (const ev of econEvents) {
    const e = emitter.emitFollowUp(econRoot, ev.kind, ev.data as never, { actors: [s.nation.id] });
    if (ev.kind === 'RolloverShortfall') {
      // A failed auction is public; the Bank Run and Debt Spiral scenario (M6) reads this flag.
      plantFlag(
        s.flags,
        {
          key: 'rollover:shortfall',
          subjects: [s.nation.id],
          strength: 1,
          visible: true,
          ttl: null,
          halfLife: 8,
          source: e.id,
        },
        s.tick,
        tun.flags.replantGain,
      );
    }
  }
  // Hooks: systemic events (M6), intel reports (M8).
  emitter.emitFollowUp(cause, 'BriefingIssued', { reports: 0 });
}

/** Aftermath: long-tail effects, flag decay and purge, actor memory, world AI (later milestones). */
function enterAftermath(ctx: PhaseContext, cause: GameEvent): void {
  const { state: s, content, emitter } = ctx;
  const decaying = Object.keys(s.flags.byId).length;
  decayFlags(s.flags);
  for (const f of purgeFlags(s.flags, s.tick, content.tunables.flags.purgeBelowStrength)) {
    emitter.emitFollowUp(cause, 'FlagExpired', { flagId: f.id, key: f.key });
  }
  // Tension neglect bookkeeping (full model in M9): unattended factions accrue neglect.
  const attended = new Set(
    s.player.agenda.filter((a) => a.target.kind === 'faction').map((a) => a.target.id as string),
  );
  for (const fid of Object.keys(s.tension).sort()) {
    const t = s.tension[fid as keyof typeof s.tension];
    if (!t) continue;
    if (attended.has(fid)) {
      t.neglectCycles = 0;
      t.lastAttendedTick = s.tick;
    } else t.neglectCycles += 1;
  }
  emitter.emitFollowUp(cause, 'AftermathApplied', { flagsDecayed: decaying });
}

/** Hard-fail check (removal, coup, assassination, no-confidence). Real triggers land in M3/M6/M10. */
export function checkHardFail(_s: WorldState): GameOverRecord['cause'] | null {
  return null;
}

/** Transition into GameOver. */
export function enterGameOver(
  ctx: PhaseContext,
  cause: GameOverRecord['cause'],
  parent: GameEvent | null,
): void {
  const { state: s, emitter } = ctx;
  s.phase = 'GameOver';
  const ev = parent
    ? emitter.emitFollowUp(parent, 'GameOver', { cause })
    : emitter.emit('GameOver', { cause }, { actors: [s.player.actorId] });
  s.gameOver = { tick: s.tick, cause, terminalEvent: ev.id };
}

/** Compute the next phase from the current one (pure). */
export function nextPhase(s: WorldState, content: ContentBundle): Phase {
  switch (s.phase) {
    case 'Briefing':
      return 'Agenda';
    case 'Agenda':
      return 'Negotiation';
    case 'Negotiation':
      return 'Resolution';
    case 'Resolution':
      return 'Aftermath';
    case 'Aftermath':
      return s.tick % content.tunables.engine.cyclesPerTerm === 0 ? 'Election' : 'Briefing';
    case 'Election':
      return 'Briefing';
    case 'GameOver':
      return 'GameOver';
  }
}

/** Apply one AdvancePhase. Caller has validated that advancing is legal. */
export function advancePhase(ctx: PhaseContext): void {
  const { state: s, content, emitter } = ctx;
  const from = s.phase;
  const to = nextPhase(s, content);
  const perTerm = content.tunables.engine.cyclesPerTerm;

  if (from === 'Aftermath' && to === 'Election') {
    const term = termOf(s.tick, perTerm);
    const ended = emitter.emit('TermEnded', { term }, { actors: [s.player.actorId] });
    if (term >= content.tunables.run.terms) {
      enterGameOver(ctx, 'termLimit', ended);
      return;
    }
  }

  const leavingCycle = to === 'Briefing';
  if (leavingCycle) s.tick += 1;
  s.phase = to;
  const ev = emitter.emit('PhaseAdvanced', { from, to }, { actors: [s.player.actorId] });

  switch (to) {
    case 'Briefing':
      enterBriefing(ctx, ev);
      break;
    case 'Resolution':
      // Hooks: verb queue, plans, votes, checks (M2-M5).
      emitter.emitFollowUp(ev, 'ResolutionStarted', { queued: 0 });
      break;
    case 'Aftermath':
      enterAftermath(ctx, ev);
      break;
    case 'Election':
      // Placeholder until the voter-bloc election model in M3: seats unchanged.
      emitter.emitFollowUp(ev, 'ElectionHeld', {
        term: termOf(s.tick, perTerm),
        placeholder: true,
      });
      break;
    default:
      break;
  }

  const fail = checkHardFail(s);
  if (fail !== null) enterGameOver(ctx, fail, ev);
}
