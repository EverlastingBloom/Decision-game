/**
 * Setting up the world AI (section 13, M10 slice 4): leaders, goals, relations between nations,
 * intel networks, beliefs, and blocs. Used by the generator and by the v13 -> v14 migration, so a
 * nation from an older save gains the same fields. Deterministic: the `world.ai` stream.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { clamp } from '../math';
import { rngStream, type RngStream } from '../rng';
import { brand, type ActorId, type NationId, type RoleId } from '../state/ids';
import { deriveFears, sampleTraits, slug, weightedPick } from '../state/generate';
import type {
  Actor,
  ForeignNation,
  Ideology,
  NationGoal,
  NationGoalKind,
  NationRelation,
  WorldNations,
  WorldState,
} from '../state/types';

/** Math.round without -0 (saves have no -0). */
const r0 = (x: number): number => Math.round(x) + 0;

/** The role of foreign leaders: no domestic verbs (the actor loop skips roles it has no table for). */
export const FOREIGN_LEADER_ROLE = 'foreign_leader';

const AXES: readonly (keyof Ideology)[] = ['economic', 'social', 'national', 'authority'];

/** Mean absolute ideology distance, 0..200. */
export function nationIdeologyGap(a: Ideology, b: Ideology): number {
  return AXES.reduce((n, k) => n + Math.abs(a[k] - b[k]), 0) / AXES.length;
}

/** The world-level fields a fresh world (or an old save) starts with. */
export function emptyWorldAI(): Omit<
  WorldNations,
  'nations' | 'worldRate' | 'globalDemand' | 'volatility' | 'treaties'
> {
  return {
    demandCycle: 0,
    demandDrag: 0,
    drags: [],
    blocs: [],
    sanctions: [],
    shocks: [],
    shockCooldowns: {},
    log: [],
    defections: [],
    folds: [],
    foreignBacking: 0,
    obligations: [],
    summits: [],
    crisisLatch: [],
  };
}

/** A leader actor for a nation, named from the shared pool, never reusing a name in the cast. */
export function makeForeignLeader(
  s: WorldState,
  content: ContentBundle,
  n: ForeignNation,
  weights: Record<string, number>,
  r: RngStream,
): Actor {
  const used = new Set(Object.values(s.actors).map((a) => a.name));
  let name = '';
  for (let attempt = 0; attempt < 400; attempt++) {
    const x = `${r.pick(content.names.given)} ${r.pick(content.names.family)}`;
    if (!used.has(x) && !s.actors[brand<ActorId>(`act:${slug(x)}`)]) {
      name = x;
      break;
    }
  }
  if (name === '') throw new Error('name pool exhausted for a foreign leader');
  const archetypeId = weightedPick(r, weights);
  const archetype = content.archetypes.find((a) => a.id === archetypeId);
  if (!archetype) throw new Error(`unknown archetype "${archetypeId}"`);
  const traits = sampleTraits(r, archetype);
  const sk = archetype.skills;
  const int = ([lo, hi]: readonly [number, number]): number => r0(lo + r.next() * (hi - lo));
  const jitter = (c: number): number =>
    r0(clamp(c + (r.next() * 2 - 1) * archetype.ideologySpread, -100, 100));
  const obs = s.info.observation[`nation:${n.id}`]?.level ?? 0;
  return {
    id: brand<ActorId>(`act:${slug(name)}`),
    name,
    role: brand<RoleId>(FOREIGN_LEADER_ROLE),
    partyId: null,
    factionId: null,
    alive: true,
    status: 'active',
    traits,
    skills: {
      negotiation: int(sk.negotiation),
      intrigue: int(sk.intrigue),
      administration: int(sk.administration),
      military: int(sk.military),
      oratory: int(sk.oratory),
    },
    ideology: {
      economic: jitter(n.ideology.economic),
      social: jitter(n.ideology.social),
      national: jitter(n.ideology.national),
      authority: jitter(n.ideology.authority),
    },
    goals: [],
    fears: deriveFears(traits),
    price: {
      money: r0(traits.corruption * 2),
      office: [],
      policy: [],
      safety: traits.paranoia >= 60,
      legacy: traits.vanity >= 60,
      revenge: [],
    },
    memory: [],
    relations: {},
    secrets: [],
    powerBase: r0(60 + traits.ambition * 0.3),
    observation: obs as Actor['observation'],
    archetype: archetypeId,
    office: null,
    beliefs: { playerStrength: 50, playerHonesty: 50, playerHostility: 50 },
    mode: { kind: 'normal' },
    scars: [],
    comeback: null,
    informalInfluence: 0,
    gatekeeper: false,
    ignoredAdvice: 0,
  };
}

/** Archetype default goals with the template's additions on top, heaviest first. */
function goalsFor(
  content: ContentBundle,
  archetype: string,
  extra: Record<string, number>,
): NationGoal[] {
  const base = { ...(content.foreign.goals[archetype] ?? {}), ...extra } as Record<
    NationGoalKind,
    number
  >;
  return (Object.keys(base) as NationGoalKind[])
    .map((kind) => ({ kind, weight: base[kind] ?? 0 }))
    .filter((g) => g.weight > 0)
    .sort((a, b) => b.weight - a.weight || (a.kind < b.kind ? -1 : 1));
}

const LEADS = new Set(['hegemon', 'bloc']);
const OUTSIDERS = new Set(['rival', 'pariah']);

/** A fresh relation between two nations, from their ideologies, bloc ties, and rivalries. */
function relationBetween(
  content: ContentBundle,
  a: ForeignNation,
  b: ForeignNation,
  sameBloc: boolean,
): NationRelation {
  const S = content.foreign.setup;
  const d = nationIdeologyGap(a.ideology, b.ideology);
  const neighbours = a.distance === 1 && b.distance === 1;
  const rivalry =
    (LEADS.has(a.archetype) && OUTSIDERS.has(b.archetype)) ||
    (LEADS.has(b.archetype) && OUTSIDERS.has(a.archetype));
  return {
    trust: r0(
      clamp(
        S.trustBase -
          d * S.trustPerDistance +
          (sameBloc ? S.bloc.trust : 0) +
          (rivalry ? S.rivalry.trust : 0),
        5,
        90,
      ),
    ),
    tension: r0(
      clamp(
        d * S.tensionPerDistance +
          (neighbours ? S.neighbourTension : 0) +
          (sameBloc ? S.bloc.tension : 0) +
          (rivalry ? S.rivalry.tension : 0),
        0,
        70,
      ),
    ),
    tradeDependence: r0(clamp(S.tradeBase - d * S.tradePerDistance, 0, 60)),
    defensePact: sameBloc,
    grievances: 0,
  };
}

/**
 * Fill every world-AI field the world does not have yet: leaders, goals, relations, intel,
 * beliefs, statuses, and the template's blocs. Idempotent on a world that has them.
 */
export function seedWorldAI(s: WorldState, content: ContentBundle): void {
  const template = content.nations.find((t) => t.id === s.templateId);
  const r = rngStream(s.rng, 'world.ai');
  const w = s.world as WorldNations & Partial<ReturnType<typeof emptyWorldAI>>;
  const empty = emptyWorldAI();
  for (const k of Object.keys(empty) as (keyof typeof empty)[])
    if (w[k] === undefined) (w as unknown as Record<string, unknown>)[k] = empty[k];
  const ids = (Object.keys(s.world.nations) as NationId[]).sort();
  const blocOf = (id: string): string | null =>
    s.world.blocs.find((b) => b.leader === id || b.members.includes(id as NationId))?.id ?? null;

  // Blocs from the template, the first time.
  if (s.world.blocs.length === 0 && template)
    for (const b of template.blocs) {
      const leader = brand<NationId>(`nation:${b.leader}`);
      if (!s.world.nations[leader]) continue;
      s.world.blocs.push({
        id: `bloc:${b.leader}`,
        leader,
        members: b.members
          .map((m) => brand<NationId>(`nation:${m}`))
          .filter((m) => s.world.nations[m] !== undefined)
          .sort(),
        player: b.player,
      });
    }

  for (const id of ids) {
    const n = s.world.nations[id] as ForeignNation & Partial<ForeignNation>;
    const entry = template?.neighbors.find((x) => `nation:${x.id}` === id);
    n.econ.trend ??= n.econ.growth;
    n.status ??= 'stable';
    n.statusSince ??= s.tick;
    n.beliefs ??= { resolve: 50, hostility: 50, reliability: 50 };
    n.grudges ??= [];
    n.intel ??= { penetrationOfPlayer: 0, networks: [] };
    if (!n.goals || n.goals.length === 0)
      n.goals = goalsFor(content, n.archetype, entry?.goals ?? {});
    if (!n.relations || Object.keys(n.relations).length === 0) {
      n.relations = {};
      for (const o of ids) {
        const other = s.world.nations[o];
        if (o === id || !other) continue;
        const same = blocOf(id) !== null && blocOf(id) === blocOf(o);
        n.relations[o] = relationBetween(content, n, other, same);
      }
    }
    if (!n.leader || !s.actors[n.leader]) {
      const leader = makeForeignLeader(s, content, n, entry?.leader ?? { survivor: 1 }, r);
      s.actors[leader.id] = leader;
      n.leader = leader.id;
    }
  }
}
