/**
 * Permanent losses (section 17). Actors who are dead, jailed, exiled, or defected do not come back
 * within the run. Their offices are refilled, after `successors.delay` cycles, by a generated
 * successor from the same party and faction, with a different archetype where the cast allows one.
 * A successor is a new face: you start with no observation of them.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { clamp } from '../math';
import { rngStream } from '../rng';
import {
  deriveFears,
  deriveGoals,
  sampleInt,
  sampleTraits,
  slug,
  weightedPick,
} from '../state/generate';
import { brand, type ActorId, type OfficeId, type RoleId } from '../state/ids';
import type { Actor, WorldState } from '../state/types';
import { vacate } from '../verbs/effects';

/** Record an office lost to a permanent loss (called where the loss happens, and at upkeep). */
export function noteVacancy(s: WorldState, office: OfficeId, predecessor: ActorId): void {
  if (s.pressure.vacancies.some((v) => v.office === office)) return;
  s.pressure.vacancies.push({ office, predecessor, sinceTick: s.tick });
}

function gone(s: WorldState, content: ContentBundle, id: ActorId): boolean {
  const a = s.actors[id];
  return !a || !a.alive || content.difficulty.successors.statuses.includes(a.status as never);
}

/** Aftermath: clear offices held by the permanently gone, then refill the ones that are due. */
export function successorUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): ActorId[] {
  for (const oid of Object.keys(s.institutions.offices).sort() as OfficeId[]) {
    const holder = s.institutions.offices[oid]?.holder ?? null;
    if (holder === null || holder === s.player.actorId || !gone(s, content, holder)) continue;
    vacate(s, holder);
    noteVacancy(s, oid, holder);
  }
  const D = content.difficulty.successors;
  const made: ActorId[] = [];
  const keep: typeof s.pressure.vacancies = [];
  for (const v of s.pressure.vacancies) {
    const o = s.institutions.offices[v.office];
    if (!o || o.holder !== null) continue; // filled meanwhile (an appointment): nothing to do
    if (s.tick - v.sinceTick < D.delay) {
      keep.push(v);
      continue;
    }
    const id = spawnSuccessor(s, content, v.office, v.predecessor);
    if (id === null) {
      keep.push(v);
      continue;
    }
    made.push(id);
    if (emitter && cause)
      emitter.emitFollowUp(
        cause,
        'SuccessorTookOffice',
        { office: v.office, actor: id, predecessor: v.predecessor },
        { actors: [id] },
      );
  }
  s.pressure.vacancies = keep;
  return made;
}

function uniqueName(
  s: WorldState,
  content: ContentBundle,
  r: ReturnType<typeof rngStream>,
): string | null {
  const taken = new Set(Object.values(s.actors).map((a) => a.name));
  for (let i = 0; i < NAME_ATTEMPTS; i++) {
    const n = `${r.pick(content.names.given)} ${r.pick(content.names.family)}`;
    if (!taken.has(n)) return n;
  }
  return null;
}
const NAME_ATTEMPTS = 200;

/** Generate the successor for an office and seat them. Returns their id, or null. */
export function spawnSuccessor(
  s: WorldState,
  content: ContentBundle,
  office: OfficeId,
  predecessor: ActorId,
): ActorId | null {
  const pred = s.actors[predecessor];
  const template = content.nations.find((n) => n.id === s.templateId);
  const raw = String(office).replace(/^office:/, '');
  const entry =
    template?.cast.find((c) => c.office === raw) ??
    template?.cast.find((c) => pred !== undefined && c.role === String(pred.role));
  if (!entry) return null;
  const r = rngStream(s.rng, 'successors').fork(`${office}|${s.tick}`);
  // A different archetype where the cast offers one.
  const all = Object.entries(entry.archetypes);
  const others = all.filter(([k]) => k !== pred?.archetype);
  const weights: Record<string, number> = Object.fromEntries(others.length > 0 ? others : all);
  const archetypeId = weightedPick(r, weights);
  const archetype = content.archetypes.find((a) => a.id === archetypeId);
  const name = uniqueName(s, content, r);
  if (!archetype || name === null) return null;
  let id = brand<ActorId>(`act:${slug(name)}`);
  for (let k = 2; s.actors[id]; k++) id = brand<ActorId>(`act:${slug(name)}_${k}`);
  const traits = sampleTraits(r, archetype);
  const sk = archetype.skills;
  const partyId = pred?.partyId ?? null;
  const base = partyId ? s.parties[partyId]?.ideology : undefined;
  const spread = archetype.ideologySpread * (base ? 1 : 1.5);
  const jitter = (c: number): number =>
    // + 0: Math.round can return -0, and saves have no -0.
    Math.round(clamp(c + (r.next() * 2 - 1) * spread, -100, 100)) + 0;
  const actor: Actor = {
    id,
    name,
    role: pred?.role ?? brand<RoleId>(entry.role),
    partyId,
    factionId: pred?.factionId ?? null,
    alive: true,
    status: 'active',
    traits,
    skills: {
      negotiation: sampleInt(r, sk.negotiation),
      intrigue: sampleInt(r, sk.intrigue),
      administration: sampleInt(r, sk.administration),
      military: sampleInt(r, sk.military),
      oratory: sampleInt(r, sk.oratory),
    },
    ideology: {
      economic: jitter(base?.economic ?? 0),
      social: jitter(base?.social ?? 0),
      national: jitter(base?.national ?? 0),
      authority: jitter(base?.authority ?? 0),
    },
    goals: deriveGoals(traits, archetypeId, office),
    fears: deriveFears(traits),
    price: {
      money: Math.round(traits.corruption * 2),
      office: [],
      policy: [],
      safety: traits.paranoia >= 60,
      legacy: traits.vanity >= 60,
      revenge: [],
    },
    memory: [],
    relations: {},
    secrets: [],
    powerBase: Math.round(SUCCESSOR_POWER + traits.ambition * 0.3),
    observation: 0,
    archetype: archetypeId,
    office,
    beliefs: {
      playerStrength: 50,
      playerHonesty: 50,
      playerHostility: pred?.beliefs.playerHostility ?? 50,
    },
    mode: { kind: 'normal' },
    scars: [],
    comeback: null,
    informalInfluence: 0,
    gatekeeper: false,
    ignoredAdvice: 0,
  };
  s.actors[id] = actor;
  const o = s.institutions.offices[office];
  if (o) o.holder = id;
  return id;
}

/** A newcomer's power base before ambition (lower than a veteran's). */
const SUCCESSOR_POWER = 15;
