/**
 * Dev-only debug operations (section 19 debug console). Enabled with `allowDebug`.
 *
 * - forceGameOver
 * - setPolicy { policy: Partial<EconPolicy> } : the stand-in for policy clauses until M4/M5
 * - set { path, value } : set a numeric metric (`econ.*`, `society.*`, `derived.*`, ...)
 * - setCredInputs { promiseKeeping?, statHonesty? }
 * - check { spec, inputs } : resolve a check through the real resolver (check inspector)
 * - draftBill { title, position, tags?, publicSupport? } : stand-in for the Law Workshop (M5)
 * - callSnapElection : stand-in for the Declare verb (M4)
 * - tableNoConfidence { voteTick? }, tableConfidence
 */
import type { ContentBundle } from '@mandate/content/schema';
import { resolveCheck, type CheckInputs, type CheckSpec } from '../checks';
import { clamp } from '../math';
import type { EconPolicy, Ideology, WorldState } from '../state/types';
import { writeMetric } from '../telemetry';
import {
  callSnapElection,
  draftBill,
  tableConfidenceVote,
  tableNoConfidence,
} from '../politics/procedure';
import type { CommandError } from './commands';
import { enterGameOver, type PhaseContext } from './phases';

const err = (code: CommandError['code'], message: string): CommandError[] => [{ code, message }];

const POLICY_KEYS: Record<keyof EconPolicy, keyof ContentBundle['economy']['policyRanges']> = {
  playerRate: 'playerRate',
  spendingPct: 'spendingPct',
  transfersPct: 'transfersPct',
  taxAdjust: 'taxAdjust',
  regulation: 'regulation',
  devaluePending: 'devalue',
};

function setPolicy(ctx: PhaseContext, policy: unknown): CommandError[] {
  if (policy === null || typeof policy !== 'object')
    return err('InvalidPayload', 'setPolicy needs a policy object');
  const s: WorldState = ctx.state;
  const ranges = ctx.content.economy.policyRanges;
  const changes: Record<string, number> = {};
  for (const [k, v] of Object.entries(policy as Record<string, unknown>).sort()) {
    const rangeKey = POLICY_KEYS[k as keyof EconPolicy];
    if (rangeKey === undefined) return err('InvalidPayload', `unknown policy lever "${k}"`);
    if (typeof v !== 'number' || !Number.isFinite(v))
      return err('InvalidPayload', `policy ${k} must be a finite number`);
    const [lo, hi] = ranges[rangeKey];
    if (v < lo || v > hi) return err('InvalidPayload', `policy ${k}=${v} outside [${lo}, ${hi}]`);
    changes[k] = v;
  }
  for (const [k, v] of Object.entries(changes)) s.nation.econ.policy[k as keyof EconPolicy] = v;
  ctx.emitter.emit('PolicySet', { changes }, { actors: [s.player.actorId] });
  return [];
}

export function handleDebug(ctx: PhaseContext, payload: unknown): CommandError[] {
  const p = payload as Record<string, unknown> | null;
  if (p === null || typeof p !== 'object' || typeof p['op'] !== 'string')
    return err('InvalidPayload', 'debug payload needs an op');
  const s = ctx.state;
  switch (p['op']) {
    case 'forceGameOver':
      if (s.phase === 'GameOver') return err('GameOver', 'already over');
      enterGameOver(ctx, 'other', null);
      return [];
    case 'setPolicy':
      return setPolicy(ctx, p['policy']);
    case 'set': {
      const path = p['path'];
      const value = p['value'];
      if (typeof path !== 'string' || typeof value !== 'number' || !Number.isFinite(value))
        return err('InvalidPayload', 'set needs a string path and a finite number');
      try {
        writeMetric(s, path, value);
      } catch (e) {
        return err('InvalidPayload', e instanceof Error ? e.message : String(e));
      }
      ctx.emitter.emit('DebugApplied', { op: `set ${path}` });
      return [];
    }
    case 'setCredInputs': {
      const ci = s.derived.credInputs;
      for (const k of ['promiseKeeping', 'statHonesty'] as const) {
        const v = p[k];
        if (typeof v === 'number' && Number.isFinite(v)) ci[k] = clamp(v, 0, 100);
      }
      ctx.emitter.emit('DebugApplied', { op: 'setCredInputs' });
      return [];
    }
    case 'draftBill': {
      const position = p['position'] as Ideology | undefined;
      if (!position || typeof p['title'] !== 'string')
        return err('InvalidPayload', 'draftBill needs a title and a position');
      const tags = Array.isArray(p['tags'])
        ? (p['tags'] as unknown[]).filter((t): t is string => typeof t === 'string')
        : [];
      const support = typeof p['publicSupport'] === 'number' ? clamp(p['publicSupport'], -1, 1) : 0;
      draftBill(s, { title: p['title'], position, tags, publicSupport: support });
      ctx.emitter.emit('DebugApplied', { op: 'draftBill' });
      return [];
    }
    case 'callSnapElection': {
      // Stand-in for the Declare verb (M4).
      const msg = callSnapElection(s);
      if (msg !== null) return err('InvalidPayload', msg);
      ctx.emitter.emit(
        'SnapElectionCalled',
        { electionTick: s.tick },
        { actors: [s.player.actorId] },
      );
      return [];
    }
    case 'tableNoConfidence': {
      const voteTick = typeof p['voteTick'] === 'number' ? p['voteTick'] : s.tick;
      const m = tableNoConfidence(s, ctx.content, voteTick);
      ctx.emitter.emit('MotionTabled', {
        motionId: m.id,
        motionKind: m.kind,
        tabledBy: m.tabledBy,
        voteTick: m.voteTick,
        successor: [...m.successor],
      });
      return [];
    }
    case 'tableConfidence': {
      const m = tableConfidenceVote(s);
      ctx.emitter.emit('MotionTabled', {
        motionId: m.id,
        motionKind: m.kind,
        tabledBy: m.tabledBy,
        voteTick: m.voteTick,
        successor: [],
      });
      return [];
    }
    case 'check': {
      const spec = p['spec'] as CheckSpec | undefined;
      const inputs = p['inputs'] as CheckInputs | undefined;
      if (!spec || !inputs || s.actors[spec.actor] === undefined)
        return err('InvalidPayload', 'check needs a spec with a known actor and inputs');
      const r = resolveCheck(s, ctx.content, spec, inputs);
      ctx.emitter.emit(
        'CheckResolved',
        {
          checkId: spec.id,
          kind: spec.kind,
          actor: spec.actor,
          target: spec.target === null ? null : String(spec.target.id),
          difficultyClass: spec.difficultyClass,
          base: spec.base,
          P: r.P,
          p: r.p,
          r: r.r,
          tier: r.tier,
          forkKey: r.forkKey,
          modifiers: r.modifiers.map((m) => ({ ...m })),
        },
        { actors: [spec.actor] },
      );
      return [];
    }
    default:
      return err('InvalidPayload', `unknown debug op ${String(p['op'])}`);
  }
}
