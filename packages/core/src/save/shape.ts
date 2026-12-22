/**
 * Is a loaded value a world state at all? A save is outside data: release builds run without
 * per-dispatch validation, so a run missing a part would load and then break some turns later.
 *
 * Only structure is checked. A state that breaks an invariant (a rank out of range, seats that do
 * not add up) still loads: the run plays on in release as it did before it was saved, and refusing
 * it would cost the player the run (D-121).
 */
import type { WorldState } from '../state/types';
import { validateState } from '../state/validate';

type Kind = 'object' | 'array' | 'string' | 'number';

const PHASES: Record<WorldState['phase'], true> = {
  Briefing: true,
  Agenda: true,
  Negotiation: true,
  Resolution: true,
  Aftermath: true,
  Election: true,
  GameOver: true,
};

/** Every part of the root state and its JSON kind ('?' allows null). A new part must be listed. */
const ROOT: Record<keyof WorldState, Kind | `${Kind}?`> = {
  version: 'number',
  seed: 'number',
  rng: 'object',
  tick: 'number',
  phase: 'string',
  difficulty: 'object',
  player: 'object',
  nation: 'object',
  world: 'object',
  actors: 'object',
  factions: 'object',
  parties: 'object',
  institutions: 'object',
  laws: 'object',
  coalition: 'object?',
  flags: 'object',
  pendingDecisions: 'array',
  scheduled: 'array',
  info: 'object',
  dossier: 'object',
  tension: 'object',
  log: 'object',
  gameOver: 'object?',
  constitutionId: 'string',
  templateId: 'string',
  packId: 'string?',
  derived: 'object',
  constitution: 'object',
  legislators: 'object',
  politics: 'object',
  verbs: 'object',
  plans: 'object',
  actorSys: 'object',
  coalitionSys: 'object',
  butterfly: 'object',
  pressure: 'object',
};

const kindOf = (v: unknown): string =>
  v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;

/** What makes a value unusable as a world state, or null when its structure is sound. */
export function structuralFault(value: unknown): string | null {
  if (kindOf(value) !== 'object') return 'the run is missing';
  const rec = value as Record<string, unknown>;
  for (const [key, want] of Object.entries(ROOT)) {
    const got = kindOf(rec[key]);
    if (got !== want.replace('?', '') && !(got === 'null' && want.endsWith('?')))
      return `"${key}" is damaged`;
  }
  const s = value as WorldState;
  if (!Object.hasOwn(PHASES, s.phase)) return '"phase" is damaged';
  if (!s.actors[s.player.actorId]) return 'the leader is missing';
  try {
    validateState(s); // walks the run; its findings are not faults, being unable to walk it is
  } catch {
    return 'part of the run is missing';
  }
  return null;
}
