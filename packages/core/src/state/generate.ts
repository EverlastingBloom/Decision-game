/**
 * Procedural nation generator (M1): one template + one constitution placeholder -> WorldState.
 * Fully determined by the seed. Structure draws use the 'worldgen' stream; each actor's
 * traits use its own 'npc.<id>' stream so adding an actor never reshuffles the others.
 */
import { bestGovernment, largestParty } from '../coalition/government';
import { seatUpper, seedPresidency } from '../politics/presidency';
import type { ArchetypeDef, CastEntryDef, ContentBundle, Range } from '@mandate/content/schema';
import { calibrateEconomy } from '../economy';
import {
  applyGovernment,
  calibrateAppeal,
  generateBlocs,
  majorityOf,
  runElection,
  seatLegislators,
} from '../politics/elections';
import { createFlagStore } from '../flags';
import { issueAdvice } from '../actors/advisors';
import { applyTierStart } from '../difficulty/tiers';
import { applyPackStart } from '../scenarios/packs';
import { startFromKnowledge } from '../dossier/legend';
import { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { emptyActorSys, emptyPlanState, emptyVerbState, seedActors } from '../actors/seed';
import { zeroFields } from '../actors/memory';
import { seedRedLines } from '../coalition/redlines';
import { emptyCoalitionSys, seedSalience } from '../coalition/state';
import { emptyButterfly } from '../flags/sprouts';
import { seedInfo } from '../info';
import { emptyInstitution, seedInstitution } from '../military/institution';
import { emptyWorldAI, seedWorldAI } from '../foreign/setup';
import { seedTreaties } from '../foreign/treaties';
import { computeDerived, initialDerived } from '../telemetry';
import { clamp } from '../math';
import { createRngState, rngStream, type RngStream } from '../rng';
import {
  brand,
  type ActorId,
  type BranchId,
  type ChamberId,
  type FactionId,
  type NationId,
  type OfficeId,
  type PartyId,
  type RegionId,
  type RoleId,
  type SectorId,
} from './ids';
import type {
  Actor,
  AxisId,
  Branch,
  CoalitionState,
  Constitution,
  DifficultyConfig,
  DossierView,
  EdgeKind,
  Faction,
  FactionKind,
  Fear,
  Goal,
  OfficeState,
  Party,
  Region,
  Sector,
  TensionMeter,
  KnowledgeBase,
  Traits,
  WorldState,
} from './types';

/** Save schema version for WorldState (bump + migration on every shape change, section 19). */
/** Two decimals, no -0 (saves have no -0). */
const round2g = (x: number): number => Math.round(x * 100) / 100 + 0;

export const STATE_VERSION = 18;

export interface NewGameSetup {
  seed: number;
  templateId: string;
  difficulty: DifficultyConfig;
  /** Override the template's constitution (null = template default). */
  constitutionId: string | null;
  /** M9: what previous runs taught (and the legend they left); omitted for a first run. */
  knowledge?: KnowledgeBase;
  /**
   * M11 slice 5 (D-132): a scenario pack. It picks the nation and constitution (the two fields
   * above are then ignored) and sets the starting pressures.
   */
  packId?: string | null;
}

export const AXIS_IDS: readonly AxisId[] = [
  'dirty',
  'promise',
  'risk',
  'spending',
  'force',
  'delegation',
  'speed',
  'allyLoyalty',
  'centralization',
  'predictability',
];

/** Roles that count as "key actors" for starting observation. */
const KEY_ROLES = new Set([
  'minister',
  'party_leader',
  'general',
  'head_of_state',
  'speaker',
  'central_banker',
]);
/** Placeholder sector parameters until economy v1 (M2) moves them into content. */
const SECTOR_TAX_RANGE: Range = [15, 30];
const SECTOR_LOBBY_RANGE: Range = [20, 60];
/** Sparse relationship graph sizing (fractions of cast size). */
const RIVAL_PAIR_FRACTION = 1 / 6;
const KIN_PAIR_FRACTION = 1 / 10;

function sample(r: RngStream, [lo, hi]: Range): number {
  return lo + (hi - lo) * r.next();
}
export function sampleInt(r: RngStream, [lo, hi]: Range): number {
  return Math.floor(lo) + r.int(Math.floor(hi) - Math.floor(lo) + 1);
}
function round1(x: number): number {
  return Math.round(x * 10) / 10;
}
export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
export function weightedPick(r: RngStream, weights: Record<string, number>): string {
  const keys = Object.keys(weights).sort();
  const total = keys.reduce((s, k) => s + (weights[k] ?? 0), 0);
  let x = r.next() * total;
  for (const k of keys) {
    x -= weights[k] ?? 0;
    if (x < 0) return k;
  }
  return keys[keys.length - 1] ?? '';
}

export function emptyView(): DossierView {
  const axes = {} as DossierView['axes'];
  for (const a of AXIS_IDS) axes[a] = { value: 0, confidence: 0, lastSeenTick: 0 };
  return { axes, sequences: { counts: {} }, predictedPlaybook: [], legend: 0 };
}

export function sampleTraits(r: RngStream, a: ArchetypeDef): Traits {
  const t = a.traits;
  return {
    corruption: sampleInt(r, t.corruption),
    ideologyRigidity: sampleInt(r, t.ideologyRigidity),
    ambition: sampleInt(r, t.ambition),
    courage: sampleInt(r, t.courage),
    loyalty: sampleInt(r, t.loyalty),
    vanity: sampleInt(r, t.vanity),
    paranoia: sampleInt(r, t.paranoia),
    competence: sampleInt(r, t.competence),
    foreignInfluence: sampleInt(r, t.foreignInfluence),
    honesty: sampleInt(r, t.honesty),
  };
}

/** Goals are derived from traits and circumstance (section 7); capped at 4. */
export function deriveGoals(traits: Traits, archetype: string, office: OfficeId | null): Goal[] {
  const goals: Goal[] = [];
  const add = (kind: Goal['kind'], weight: number, hidden: boolean): void => {
    goals.push({
      kind,
      target: null,
      weight: Math.round(clamp(weight, 0, 1) * 100) / 100,
      hidden,
      deadline: null,
    });
  };
  if (office !== null) add('keepOffice', 0.4 + traits.ambition / 250, false);
  if (traits.ambition >= 60) add('gainOffice', traits.ambition / 100, traits.ambition >= 80);
  if (traits.corruption >= 55) add('enrichSelf', traits.corruption / 100, true);
  if (traits.foreignInfluence >= 30) add('serveForeignPatron', traits.foreignInfluence / 100, true);
  if (archetype === 'zealot' || archetype === 'reformer')
    add('passPolicy', traits.ideologyRigidity / 100, false);
  if (goals.length === 0) add('survive', 0.5, false);
  return goals.sort((a, b) => b.weight - a.weight || (a.kind < b.kind ? -1 : 1)).slice(0, 4);
}

export function deriveFears(traits: Traits): Fear[] {
  const fears: Fear[] = [];
  if (traits.corruption >= 50)
    fears.push({ kind: 'exposure', severity: traits.corruption, linkedSecret: null });
  if (traits.corruption >= 70)
    fears.push({ kind: 'prison', severity: traits.corruption - 20, linkedSecret: null });
  if (traits.ambition >= 60)
    fears.push({ kind: 'irrelevance', severity: traits.ambition, linkedSecret: null });
  if (traits.foreignInfluence >= 30)
    fears.push({
      kind: 'foreignRetaliation',
      severity: traits.foreignInfluence,
      linkedSecret: null,
    });
  if (traits.courage <= 30)
    fears.push({ kind: 'violence', severity: 100 - traits.courage, linkedSecret: null });
  return fears;
}

/** Build a new world from content and setup. Pure and deterministic. */
export function generateWorld(content: ContentBundle, setup: NewGameSetup): WorldState {
  const pack = setup.packId ? content.packs.find((p) => p.id === setup.packId) : undefined;
  if (setup.packId && !pack) throw new Error(`unknown scenario pack "${setup.packId}"`);
  const templateId = pack ? pack.nation : setup.templateId;
  const template = content.nations.find((n) => n.id === templateId);
  if (!template) throw new Error(`unknown nation template "${templateId}"`);
  const constitutionId = (pack ? pack.constitution : setup.constitutionId) ?? template.constitution;
  const constitution = content.constitutions.find((c) => c.id === constitutionId);
  if (!constitution) throw new Error(`unknown constitution "${constitutionId}"`);
  const archetypes = new Map(content.archetypes.map((a) => [a.id, a]));
  const tun = content.tunables;

  const rng = createRngState(setup.seed);
  const wg = rngStream(rng, 'worldgen');
  const nationId = brand<NationId>(`nation:${template.id}`);

  // --- regions -------------------------------------------------------------------------------
  const population = Math.round(sample(wg, template.population));
  const regionCount = sampleInt(wg, template.regions.count);
  const regionNames = wg.shuffle(content.names.regions).slice(0, regionCount);
  const regionWeights = regionNames.map(() => 0.5 + wg.next());
  const weightSum = regionWeights.reduce((s, w) => s + w, 0);
  const regions: Record<RegionId, Region> = {};
  let popLeft = population;
  regionNames.forEach((name, i) => {
    const id = brand<RegionId>(`region:${slug(name)}`);
    const pop =
      i === regionNames.length - 1
        ? popLeft
        : Math.round((population * (regionWeights[i] ?? 1)) / weightSum);
    popLeft -= pop;
    regions[id] = {
      id,
      name,
      population: pop,
      unrest: round1(sample(wg, template.regions.unrest)),
      separatism: round1(sample(wg, template.regions.separatism)),
      governor: null,
      governorAmbition: 0,
      rural: i < Math.round(regionCount * template.regions.ruralShare),
    };
  });

  // --- economy -------------------------------------------------------------------------------
  const e = template.econ;
  const gdp = round1(sample(wg, e.gdp));
  const debtToGdpTarget = sample(wg, e.debtToGdp);
  const debt = round1((gdp * debtToGdpTarget) / 100);
  const gdpGrowth = round1(sample(wg, e.gdpGrowth));
  const shares: Record<string, number> = {};
  for (const sid of Object.keys(e.sectorShares).sort()) {
    shares[sid] = sample(wg, e.sectorShares[sid as keyof typeof e.sectorShares]);
  }
  const shareTotal = Object.values(shares).reduce((s, v) => s + v, 0);
  const sectors: Record<SectorId, Sector> = {};
  for (const sid of Object.keys(shares).sort()) {
    const id = brand<SectorId>(sid);
    const share = (shares[sid] ?? 0) / shareTotal;
    sectors[id] = {
      id,
      output: gdp * share, // unrounded so sector outputs sum to GDP exactly (invariant)
      employment: round1(share * 100),
      growth: round1(gdpGrowth + (wg.next() - 0.5)),
      subsidy: 0,
      tax: round1(sample(wg, SECTOR_TAX_RANGE)),
      lobbyPower: round1(sample(wg, SECTOR_LOBBY_RANGE)),
    };
  }

  // --- constitution, parties, voter blocs, and the founding election ------------------------
  const courtsIndependence = Math.round(sample(wg, constitution.courts.independence));
  const cbIndependence = Math.round(sample(wg, constitution.centralBankIndependence) * 100) / 100;
  const constitutionState: Constitution = {
    ...(JSON.parse(JSON.stringify(constitution)) as Omit<
      Constitution,
      'courts' | 'centralBankIndependence'
    >),
    courts: { ...constitution.courts, independence: courtsIndependence },
    centralBankIndependence: cbIndependence,
  };
  const chambers = constitution.chambers.map((c) => ({
    id: brand<ChamberId>(`chamber:${c.id}`),
    nameKey: c.nameKey,
    size: c.size,
  }));
  // M10 slice 6b: a fragmenting constitution seats more of the pool (up to all of it).
  const chosen = wg
    .shuffle(template.parties.pool)
    .slice(0, template.parties.count + constitution.fragmentation.extraParties);
  const parties: Record<PartyId, Party> = {};
  chosen.forEach((p, i) => {
    const id = brand<PartyId>(`party:${slug(p.short)}`);
    parties[id] = {
      id,
      name: p.name,
      leader: brand<ActorId>(''),
      ideology: { ...p.ideology },
      seats: 0,
      voteShare: 0,
      funding: {},
      cohesion: Math.round(sample(wg, p.cohesion)),
      redLines: [],
      demands: [],
      inGovernment: false,
      short: p.short,
      color: i,
      appeal: sample(wg, p.popularity),
      salience: { economic: 0, social: 0, national: 0, authority: 0 },
      origin: { kind: 'founding', from: [], tick: 1 },
    };
  });
  const partyIds = (Object.keys(parties) as PartyId[]).sort();
  const coalitionRng = rngStream(rng, 'coalition');
  seedRedLines(parties, chosen, content, coalitionRng);
  seedSalience(parties, content, coalitionRng);
  const blocs = generateBlocs(content, wg);
  const volatility = Math.round(sample(wg, template.volatility));
  // The founding election runs the real model on a scaffold holding only the fields it reads.
  const scaffold = {
    seed: setup.seed >>> 0,
    parties,
    actors: {},
    nation: { society: { regions, approval: 50 } },
    politics: { blocs },
    world: { volatility },
    constitution: constitutionState,
    institutions: { legislature: { chambers } },
    derived: { ehi: 60 },
  } as unknown as WorldState;
  // Template popularity sets each party's national strength; the bloc model decides where it lives.
  const appealTotal = partyIds.reduce((n, p) => n + (parties[p]?.appeal ?? 0), 0);
  const targets: Record<PartyId, number> = {};
  for (const p of partyIds) targets[p] = ((parties[p]?.appeal ?? 0) / appealTotal) * 100;
  // The player leads the largest party, which forms on default terms, red lines respected (M5).
  const found = (): {
    founding: ReturnType<typeof runElection>;
    majority: number;
    founded: ReturnType<typeof bestGovernment>;
  } => {
    calibrateAppeal(scaffold, content, targets);
    const founding = runElection(scaffold, content, wg, false);
    const chamber0 = chambers[0];
    if (chamber0) chamber0.size = founding.totalSeats;
    const majority = majorityOf(founding.totalSeats);
    for (const id of partyIds) {
      const p = parties[id];
      if (!p) continue;
      p.seats = founding.seats[id] ?? 0;
      p.voteShare = round1(founding.votesPct[id] ?? 0);
    }
    const formateur = largestParty(parties);
    if (formateur === null) throw new Error('no parties to form a government');
    // M10 slice 6b: a presidential executive governs alone, whatever the chambers hold.
    const founded =
      constitution.regime === 'presidential'
        ? { formateur, members: [formateur], seats: parties[formateur]?.seats ?? 0 }
        : bestGovernment(parties, content, majority, formateur);
    return { founding, majority, founded };
  };
  let { founding, majority, founded } = found();
  // D-102: the tier's founding swing moves vote share from that government to the opposition
  // and the founding vote runs again (skipped at 0, so a Statesman world is unchanged).
  const swing = content.difficulty.tiers[setup.difficulty.tier].start.foundingSwing;
  const govShare = founded.members.reduce((n, p) => n + (targets[p] ?? 0), 0);
  if (swing !== 0 && govShare > 0 && govShare < 100) {
    for (const p of partyIds) {
      const t = targets[p] ?? 0;
      targets[p] = founded.members.includes(p)
        ? t * (1 - swing / govShare)
        : t * (1 + swing / (100 - govShare));
    }
    ({ founding, majority, founded } = found());
  }
  const playerParty = founded.formateur;
  const government = founded.members;
  for (const id of government) {
    const p = parties[id];
    if (p) p.inGovernment = true;
  }
  const opposition = partyIds.filter((id) => !government.includes(id));

  // --- factions ------------------------------------------------------------------------------
  const factions: Record<FactionId, Faction> = {};
  const tension: Record<FactionId, TensionMeter> = {};
  for (const f of template.factions) {
    const id = brand<FactionId>(`faction:${f.id}`);
    factions[id] = {
      id,
      kind: f.kind as FactionKind,
      name: f.nameKey, // a string key, looked up when shown: text stays out of the state (D-121)
      leader: null,
      strength: Math.round(sample(wg, f.strength)),
      loyaltyToPlayer: Math.round(sample(wg, f.loyaltyToPlayer)),
      grievances: [],
      resources: Math.round(sample(wg, f.strength) / 2),
    };
    tension[id] = {
      value: Math.round(sample(wg, f.tension)),
      neglectCycles: 0,
      lastAttendedTick: null,
      level: 0,
      demands: [],
      provocation: 0,
      relief: 0,
      breakpointTick: null,
    };
  }

  // --- offices -------------------------------------------------------------------------------
  const offices: Record<OfficeId, OfficeState> = {};
  const regionIds = (Object.keys(regions) as RegionId[]).sort();
  for (const o of template.offices) {
    const ids = o.perRegion
      ? regionIds.map((r) => o.id.replace('{region}', r.slice('region:'.length)))
      : [o.id];
    for (const raw of ids) {
      const id = brand<OfficeId>(`office:${raw}`);
      offices[id] = { id, labelKey: o.labelKey, holder: null, institution: o.institution };
    }
  }

  // --- cast ----------------------------------------------------------------------------------
  const actors: Record<ActorId, Actor> = {};
  const usedNames = new Set<string>();
  const startObs = content.difficulty.tiers[setup.difficulty.tier].startingObservation;
  let playerActorId: ActorId | null = null;
  const generals: ActorId[] = [];

  const newName = (): string => {
    for (let attempt = 0; attempt < 200; attempt++) {
      const n = `${wg.pick(content.names.given)} ${wg.pick(content.names.family)}`;
      if (!usedNames.has(n)) {
        usedNames.add(n);
        return n;
      }
    }
    throw new Error('name pool exhausted');
  };
  const pickWeighted = (pool: PartyId[]): PartyId | null => {
    if (pool.length === 0) return null;
    const w: Record<string, number> = {};
    for (const id of pool) w[id] = Math.max(1, parties[id]?.seats ?? 1);
    return weightedPick(wg, w) as PartyId;
  };

  const makeActor = (
    entry: CastEntryDef,
    partyId: PartyId | null,
    officeRaw: string | null,
    factionRaw: string | null,
  ): Actor => {
    const name = newName();
    const id = brand<ActorId>(`act:${slug(name)}`);
    const npc = rngStream(rng, `npc.${id}`);
    const archetypeId = weightedPick(npc, entry.archetypes);
    const archetype = archetypes.get(archetypeId);
    if (!archetype) throw new Error(`unknown archetype "${archetypeId}"`);
    const traits = sampleTraits(npc, archetype);
    const sk = archetype.skills;
    const base = partyId !== null ? parties[partyId]?.ideology : null;
    const spread = archetype.ideologySpread * (base ? 1 : 1.5);
    const jitter = (c: number): number =>
      Math.round(clamp(c + (npc.next() * 2 - 1) * spread, -100, 100)) + 0;
    const office = officeRaw === null ? null : brand<OfficeId>(`office:${officeRaw}`);
    const actor: Actor = {
      id,
      name,
      role: brand<RoleId>(entry.role),
      partyId,
      factionId: factionRaw === null ? null : brand<FactionId>(`faction:${factionRaw}`),
      alive: true,
      status: 'active',
      traits,
      skills: {
        negotiation: sampleInt(npc, sk.negotiation),
        intrigue: sampleInt(npc, sk.intrigue),
        administration: sampleInt(npc, sk.administration),
        military: sampleInt(npc, sk.military),
        oratory: sampleInt(npc, sk.oratory),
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
      powerBase: Math.round(
        10 + traits.ambition * 0.3 + (office !== null ? 20 : 0) + npc.next() * 10,
      ),
      observation: KEY_ROLES.has(entry.role) ? (startObs as Actor['observation']) : 0,
      archetype: archetypeId,
      office,
      beliefs: {
        playerStrength: 50,
        playerHonesty: 50,
        playerHostility: partyId !== null && opposition.includes(partyId) ? 60 : 30,
      },
      mode: { kind: 'normal' },
      scars: [],
      comeback: null,
      informalInfluence: 0,
      gatekeeper: false,
      ignoredAdvice: 0,
    };
    actors[id] = actor;
    if (office !== null) {
      const o = offices[office];
      if (!o) throw new Error(`unknown office ${office}`);
      o.holder = id;
    }
    return actor;
  };

  const resolveParty = (entry: CastEntryDef): PartyId | null => {
    switch (entry.party) {
      case 'player':
        return playerParty;
      case 'government':
        return pickWeighted(government);
      case 'opposition':
        return pickWeighted(opposition);
      case 'any':
        return pickWeighted(partyIds);
      default:
        return null;
    }
  };

  for (const entry of template.cast) {
    if (entry.party === 'eachOtherLeader') {
      for (const pid of partyIds.filter((p) => p !== playerParty)) {
        for (let i = 0; i < entry.count; i++) {
          const a = makeActor(entry, pid, entry.office, entry.faction);
          const p = parties[pid];
          if (p && i === 0) p.leader = a.id;
        }
      }
      continue;
    }
    const officeSlots = entry.perRegion
      ? regionIds.map((r) => entry.office?.replace('{region}', r.slice('region:'.length)) ?? null)
      : [entry.office];
    for (const officeRaw of officeSlots) {
      for (let i = 0; i < entry.count; i++) {
        const a = makeActor(entry, resolveParty(entry), officeRaw, entry.faction);
        if (entry.party === 'player') {
          playerActorId = a.id;
          a.observation = 4;
          const p = parties[playerParty];
          if (p) p.leader = a.id;
        }
        if (entry.role === 'general') generals.push(a.id);
        if (entry.perRegion && officeRaw !== null) {
          const regionId = regionIds[officeSlots.indexOf(officeRaw)];
          const reg = regionId ? regions[regionId] : undefined;
          if (reg) {
            reg.governor = a.id;
            reg.governorAmbition = a.traits.ambition;
          }
        }
      }
    }
  }
  while (Object.keys(actors).length < template.castSize)
    makeActor(template.filler, resolveParty(template.filler), null, null);
  if (playerActorId === null) throw new Error('template produced no player actor');

  // Any party still without a leader (e.g. only the player party exists) gets its first member.
  for (const pid of partyIds) {
    const p = parties[pid];
    if (p && p.leader === '') {
      const member = (Object.keys(actors) as ActorId[])
        .sort()
        .find((a) => actors[a]?.partyId === pid);
      if (member) p.leader = member;
      else p.leader = makeActor(template.filler, pid, null, null).id;
    }
  }

  // Faction leaders: first member by id.
  const actorIds = (Object.keys(actors) as ActorId[]).sort();
  for (const fid of (Object.keys(factions) as FactionId[]).sort()) {
    const f = factions[fid];
    const leader = actorIds.find((a) => actors[a]?.factionId === fid);
    if (f && leader) f.leader = leader;
  }

  // --- relationship graph (sparse, typed edges) ----------------------------------------------
  const link = (a: ActorId, b: ActorId, kind: EdgeKind, hidden: boolean, both: boolean): void => {
    const add = (from: ActorId, to: ActorId): void => {
      const actor = actors[from];
      if (!actor || from === to) return;
      const rel = (actor.relations[to] ??= {
        edges: [],
        trust: 50,
        respect: 50,
        fear: 10,
        resentment: 0,
        debt: 0,
        offsets: zeroFields(),
      });
      // Derived fields (trust, resentment, ...) are recomputed from the edge table (M4).
      if (!rel.edges.some((e2) => e2.kind === kind)) rel.edges.push({ kind, hidden });
    };
    add(a, b);
    if (both) add(b, a);
  };
  for (const pid of partyIds) {
    const members = actorIds.filter((a) => actors[a]?.partyId === pid);
    for (let i = 1; i < members.length; i++) {
      const prev = members[i - 1];
      const cur = members[i];
      if (prev && cur) link(prev, cur, 'colleague', false, true);
    }
  }
  const rivals = Math.max(1, Math.round(actorIds.length * RIVAL_PAIR_FRACTION));
  for (let i = 0; i < rivals; i++) {
    const a = wg.pick(actorIds);
    const b = wg.pick(actorIds);
    if (a !== b) link(a, b, 'rival', false, true);
  }
  const kin = Math.max(1, Math.round(actorIds.length * KIN_PAIR_FRACTION));
  for (let i = 0; i < kin; i++) {
    const a = wg.pick(actorIds);
    const b = wg.pick(actorIds);
    if (a !== b) link(a, b, 'kin', false, true);
  }
  const loverA = wg.pick(actorIds);
  const loverB = wg.pick(actorIds);
  if (loverA !== loverB) link(loverA, loverB, 'lover', true, true);
  const ministers = actorIds.filter((a) => actors[a]?.role === 'minister');
  const backbench = actorIds.filter((a) => actors[a]?.role === 'backbencher');
  backbench.forEach((b, i) => {
    const patron = ministers[i % Math.max(1, ministers.length)];
    if (patron) {
      link(patron, b, 'patron', false, false);
      link(b, patron, 'client', false, false);
    }
  });

  // Coalition record and portfolios are applied once the state exists (applyGovernment).
  const coalition: CoalitionState | null = null;

  // --- military (lite placeholder until M10) --------------------------------------------------
  const chiefOffice =
    template.militaryChiefOffice === null
      ? null
      : brand<OfficeId>(`office:${template.militaryChiefOffice}`);
  const chief = chiefOffice ? (offices[chiefOffice]?.holder ?? null) : null;
  const branches: Record<BranchId, Branch> = {};
  for (const b of template.military.branches) {
    const id = brand<BranchId>(`branch:${b.id}`);
    const loyalty: Record<string, number> = { player: 50, state: 70 };
    if (chief) loyalty[chief] = 55;
    branches[id] = {
      id,
      size: Math.round(sample(wg, b.size)),
      quality: Math.round(sample(wg, b.quality)),
      readiness: Math.round(sample(wg, b.readiness)),
      equipment: Math.round(sample(wg, b.equipment)),
      morale: Math.round(sample(wg, b.morale)),
      loyalty,
      procurementQueue: [],
      stationedRegion: null,
    };
  }
  const budgetShare = round1(sample(wg, template.military.budgetShare));

  // --- observation of non-actor targets -----------------------------------------------------
  const observation: WorldState['info']['observation'] = {};
  for (const fid of (Object.keys(factions) as FactionId[]).sort()) {
    observation[`faction:${fid}`] = {
      level: Math.max(0, startObs - 1) as Actor['observation'],
      staleness: 0,
      lastRefreshTick: 1,
      floor: Math.max(0, startObs - 1) as Actor['observation'],
    };
  }
  for (const pid of partyIds) {
    observation[`party:${pid}`] = {
      level: startObs as Actor['observation'],
      staleness: 0,
      lastRefreshTick: 1,
      floor: startObs as Actor['observation'],
    };
  }

  // --- foreign nations (section 13; lite until M10 slice 4) --------------------------------
  // Their own stream, so adding a neighbour never reshuffles the rest of the world.
  const wr = rngStream(rng, 'world');
  const nations: WorldState['world']['nations'] = {};
  const borderTension: Record<NationId, number> = {};
  for (const nb of template.neighbors) {
    const id = brand<NationId>(`nation:${nb.id}`);
    const tension = round1(sample(wr, nb.tension));
    nations[id] = {
      id,
      name: nb.name,
      archetype: nb.archetype,
      domesticStability: Math.round(sample(wr, nb.stability)),
      econ: {
        gdp: round1(sample(wr, nb.gdp)),
        growth: round1(sample(wr, nb.growth)),
        inflation: round1(sample(wr, nb.inflation)),
        commodityExposure: round2g(sample(wr, nb.commodityExposure)),
        trend: 0,
      },
      military: {
        strength: Math.round(sample(wr, nb.strength)),
        readiness: Math.round(sample(wr, nb.readiness)),
        nuclear: false,
      },
      ideology: { ...nb.ideology },
      relationToPlayer: {
        trust: Math.round(sample(wr, nb.trust)),
        tension,
        tradeDependence: Math.round(sample(wr, nb.tradeDependence)),
      },
      distance: nb.distance,
      // M10 slice 4: filled by seedWorldAI once the world exists.
      leader: brand<ActorId>(''),
      // M10 slice 5: embassies everywhere at the start.
      embassy: true,
      goals: [],
      relations: {},
      intel: { penetrationOfPlayer: 0, networks: [] },
      status: 'stable',
      statusSince: 1,
      beliefs: { resolve: 50, hostility: 50, reliability: 50 },
      grudges: [],
    };
    const made = nations[id];
    if (made) made.econ.trend = made.econ.growth;
    borderTension[id] = tension;
    observation[`nation:${id}`] = {
      level: Math.max(0, startObs - 1) as Actor['observation'],
      staleness: 0,
      lastRefreshTick: 1,
      floor: Math.max(0, startObs - 1) as Actor['observation'],
    };
  }

  const caps = { ...tun.player.capitalCaps };
  const capitals = { ...tun.player.startingCapitals };
  const s = template.society;
  const dossierTruth = {
    axes: {} as Record<AxisId, number>,
    samples: {} as Record<AxisId, number>,
  };
  for (const a of AXIS_IDS) {
    dossierTruth.axes[a] = 0;
    dossierTruth.samples[a] = 0;
  }

  const state: WorldState = {
    version: STATE_VERSION,
    seed: setup.seed >>> 0,
    rng,
    tick: 1,
    phase: 'Briefing',
    difficulty: { ...setup.difficulty },
    player: {
      actorId: playerActorId,
      capital: capitals.public + capitals.elite,
      capitalCap: caps.public + caps.elite,
      attention: tun.player.attentionMax,
      attentionMax: tun.player.attentionMax,
      favors: [],
      health: tun.player.startingHealth,
      burnout: 0,
      principles: [],
      slide: 0,
      knowledge: { entries: {}, runsCompleted: 0, legendProfile: null },
      capitals,
      capitalCaps: caps,
      agenda: [],
      commandSeq: 0,
      planBTokens: tun.player.planBTokensPerTerm,
    },
    nation: {
      id: nationId,
      name: template.name,
      population,
      econ: {
        gdp,
        gdpGrowth,
        inflation: round1(sample(wg, e.inflation)),
        unemployment: round1(sample(wg, e.unemployment)),
        debt,
        debtToGdp: (debt / gdp) * 100,
        deficit: round1(sample(wg, e.deficit)),
        tradeBalance: round1(sample(wg, e.tradeBalance)),
        currency: round1(sample(wg, e.currency)),
        bondYield: round1(sample(wg, e.bondYield)),
        sectors,
        centralBankRate: round1(sample(wg, e.centralBankRate)),
        // Model fields are filled by calibrateEconomy below.
        realGdp: gdp,
        potentialGdp: gdp,
        potentialGrowth: gdpGrowth,
        naturalUnemployment: 0,
        bankFragility: 0,
        effectiveRate: 0,
        revenue: 0,
        spending: 0,
        rateLag: 0,
        realRateLag: 0,
        lastDepreciation: 0,
        energyShock: 0,
        policy: {
          playerRate: 0,
          spendingPct: 0,
          transfersPct: 0,
          taxAdjust: 0,
          regulation: 0,
          devaluePending: 0,
        },
        anchors: {
          spendingPct0: 0,
          transfersPct0: 0,
          sectorTax0: {},
          riskPremiumBase: 0,
          currencyBase: 0,
          currencyAnchor: 0,
          rateDiff0: 0,
          tradeBalance0: 0,
          cred0: 0,
          approval0: 0,
          unrest0: 0,
          stability0: 0,
          gini0: 0,
          ehi0: 0,
          up0: 0,
          bankFragility0: 0,
          regionUnrestOffset: {},
        },
        shocks: [],
        spiral: { substeps: 0, lastWarningTick: null },
        history: [],
      },
      society: {
        stability: round1(sample(wg, s.stability)),
        approval: round1(sample(wg, s.approval)),
        unrest: round1(sample(wg, s.unrest)),
        gini: round1(sample(wg, s.gini)),
        mediaFreedom: round1(sample(wg, s.mediaFreedom)),
        institutionalTrust: round1(sample(wg, s.institutionalTrust)),
        corruption: round1(sample(wg, s.corruption)),
        regions,
      },
      security: {
        crime: round1(sample(wg, template.security.crime)),
        terrorThreat: round1(sample(wg, template.security.terrorThreat)),
        borderTension,
        escalation: {},
      },
      military: {
        branches,
        budget: Math.round(gdp * budgetShare) / 100,
        budgetShare,
        conscription: 'volunteer',
        doctrine: 'territorialDefense',
        nuclear: null,
        officerCorps: {
          factions: [],
          cohesion: Math.round(sample(wg, template.military.cohesion)),
          politicization: 20,
          discontent: Math.round(sample(wg, template.military.discontent)),
        },
        commanders: generals.sort(),
        coupProofing: {
          counterbalance: 0,
          purgeScars: 0,
          politicalCommissars: 0,
          rotation: 0,
          patronage: 0,
          counterintel: 0,
        },
        deployments: [],
        casualties: [],
        warCycles: {},
        institution: emptyInstitution(Math.round(gdp * budgetShare) / 100, budgetShare),
        coup: null,
      },
    },
    world: {
      nations,
      worldRate: round1(sample(wg, e.worldRate)),
      globalDemand: 100,
      treaties: {},
      volatility,
      ...emptyWorldAI(),
    },
    actors,
    factions,
    parties,
    institutions: {
      offices,
      legislature: {
        chambers,
        majority,
        upper: null,
      },
      executive: {
        headOfGovernment: brand<OfficeId>(`office:${template.headOfGovernmentOffice}`),
        headOfState:
          template.headOfStateOffice === null
            ? null
            : brand<OfficeId>(`office:${template.headOfStateOffice}`),
      },
      courts: {
        independence: courtsIndependence,
        packed: false,
        judicialReview: constitution.courts.judicialReview,
      },
      centralBank: {
        independence: cbIndependence,
        neutralRate: round1(sample(wg, e.neutralRealRate)),
        inflationTarget: round1(sample(wg, e.inflationTarget)),
      },
      bureaucracy: {
        compliance: Math.round(sample(wg, template.bureaucracy.compliance)),
        capacity: Math.round(sample(wg, template.bureaucracy.capacity)),
        statsQuality: Math.round(sample(wg, template.bureaucracy.statsQuality)),
      },
      press: { outletCount: 0 },
      military: { chiefOffice },
    },
    laws: { enacted: [], pipeline: [] },
    coalition,
    flags: createFlagStore(),
    pendingDecisions: [],
    scheduled: [],
    info: {
      sources: {},
      reports: [],
      rumors: [],
      secrets: [],
      outlets: {},
      observation,
      playerPokerFace: 50,
      nextSeq: 0,
      attention: [],
      frontPages: [],
      opinion: {},
      pressActionTick: 1,
      leakLog: [],
      notebook: [],
      hypotheses: [],
    },
    dossier: {
      truth: dossierTruth,
      views: {},
      public: emptyView(),
      truthSequences: { counts: {} },
      counters: { active: {}, fired: [] },
      intel: [],
      baits: { lastTick: null, log: [], pending: [] },
      legend: null,
    },
    tension,
    log: { nextSeq: 0, count: 0 },
    gameOver: null,
    constitutionId,
    templateId: template.id,
    packId: pack?.id ?? null,
    derived: initialDerived(content),
    constitution: constitutionState,
    legislators: {},
    politics: {
      term: 1,
      nextElectionTick:
        constitution.chambers.find((c) => c.role === 'lower')?.termTicks ??
        content.tunables.engine.cyclesPerTerm,
      lastElectionTick: null,
      snapCallableFromTick: 1 + constitution.snapElection.cooldownTicks,
      snapPending: false,
      uprising: null,
      spill: null,
      presidency: null,
      blocs,
      motions: [],
      lastVote: null,
      history: [
        {
          tick: 1,
          term: 1,
          snap: false,
          votes: { ...founding.votesPct },
          seats: { ...founding.seats },
          turnout: founding.turnout,
        },
      ],
      lastMotionTick: null,
      nextSeq: 0,
    },
    verbs: emptyVerbState(),
    plans: emptyPlanState(),
    actorSys: emptyActorSys(),
    coalitionSys: emptyCoalitionSys(parties, content),
    butterfly: emptyButterfly(),
    pressure: { quota: { term: 1, targets: {}, strikes: 0, history: [] }, vacancies: [] },
  };
  // M4: relations from the edge table, rivalry goals, secrets, informal influence.
  seedActors(state, content);
  // M8: intel sources and the observation records decay reads (section 14).
  seedInfo(state, content);
  seedInstitution(state, content);
  // M10 slice 4: the world AI: leaders, goals, relations between nations, blocs.
  seedWorldAI(state, content);
  // M10 slice 5: the treaties the world starts with (already in force).
  seedTreaties(state, content);
  applyGovernment(state, founded, 1, content);
  seatLegislators(state, content, founding);
  // M10 slice 6b: the second chamber and the elected presidency (where the constitution has them).
  seatUpper(state, founding.votesPct);
  state.politics.presidency = seedPresidency(state, content, founding.votesPct, playerParty);
  calibrateEconomy(state, content, Math.round(sample(wg, e.bankFragility)));
  computeDerived(state, content, false);
  // M9: the tier's start (advisor honesty, a captured advisor, Day 50 crises) and first quotas.
  applyTierStart(state, content);
  // M11 slice 5 (D-132): a scenario pack's crises, flags and starting numbers.
  applyPackStart(state, content);
  // M9: persistent knowledge and the legend prior from earlier runs (sections 16 and 17).
  startFromKnowledge(state, content, setup.knowledge);
  // M4: the first Briefing's advice (later Briefings issue it when they begin). Generation
  // returns no events, so the event counter is reset afterwards.
  const em = new Emitter(state, content.tunables.engine.eventBusMaxDepth);
  issueAdvice(
    { state, content, emitter: em },
    em.emit('BriefingIssued', { reports: 0 }) as GameEvent,
  );
  state.log = { nextSeq: 0, count: 0 };
  return state;
}
