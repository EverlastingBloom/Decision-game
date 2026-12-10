/**
 * The army as an institution (section 12, M10 slice 2).
 *
 * - **Procurement:** an order joins a branch's queue and arrives some cycles later, worth more or
 *   less by how the order went. Every order is a chance for an officer to take a cut: the
 *   kickback skims the value, becomes a secret the officer holds, plants a hidden flag, and
 *   raises perceived corruption.
 * - **Conscription and doctrine:** conscription trades quality and the drafted blocs' approval
 *   for size; doctrine gives missions a bonus and pulls the officers toward (or away from)
 *   politics, and sets how willing the army is to repress (the orders-refused check, slice 3).
 * - **Officers' discontent** drifts toward a resting level plus a weighted sum of labelled
 *   drivers (budget cuts, pay arrears, humiliation, interference, corruption, casualties of an
 *   unpopular war, purges, and perks and their withdrawal). It moves slowly both ways.
 * - **Coup-proofing:** counterbalancing, political commissars, rotation, patronage, and
 *   counterintelligence are levels (0..100) with a cost each; the purge is a verb on one officer.
 *   Purge scars and counterintelligence breed paranoia, and paranoia names innocent officers.
 *
 * Pure and deterministic: the only draws are on the named `military` stream.
 */
import type {
  ContentBundle,
  CoupProofingMeasure,
  DiscontentDriverId,
  ProcurementDef,
} from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { getFlag, plantFlag } from '../flags';
import { clamp } from '../math';
import { rngStream } from '../rng';
import { brand, type ActorId, type BranchId, type SecretId, type SourceId } from '../state/ids';
import type {
  Branch,
  MilitaryInstitution,
  MilitaryState,
  OutcomeTier,
  WorldState,
} from '../state/types';
import { fileReport } from '../info';
import { recentCasualties } from './operations';

/** The discontent drivers in a stable order (mirrors the content schema). */
export const DISCONTENT_DRIVER_IDS: readonly DiscontentDriverId[] = [
  'budgetCuts',
  'payArrears',
  'humiliation',
  'interference',
  'corruption',
  'casualties',
  'purges',
  'perks',
  'withdrawal',
];

/** The five coup-proofing levels (the purge is its own verb). Mirrors the content schema. */
export const COUP_MEASURE_IDS: readonly CoupProofingMeasure[] = [
  'counterbalance',
  'politicalCommissars',
  'rotation',
  'patronage',
  'counterintel',
];

export const CONSCRIPTION_LEVELS = ['volunteer', 'selective', 'universal'] as const;
export type ConscriptionLevel = (typeof CONSCRIPTION_LEVELS)[number];
export const DOCTRINES = [
  'territorialDefense',
  'expeditionary',
  'counterInsurgency',
  'deterrence',
  'internalSecurity',
] as const;
export type Doctrine = (typeof DOCTRINES)[number];

/** The guard that counterbalancing builds (section 12: a parallel guard or gendarmerie). */
export const GUARD_BRANCH = brand<BranchId>('branch:presidential_guard');

/** Two decimals, no -0 (saves have no -0). */
const round2 = (x: number): number => Math.round(x * 100) / 100 + 0;

function zeroDrivers(): Record<DiscontentDriverId, number> {
  return Object.fromEntries(DISCONTENT_DRIVER_IDS.map((d) => [d, 0])) as Record<
    DiscontentDriverId,
    number
  >;
}

/** A fresh institution block (the founding share and the officers' temperament come later). */
export function emptyInstitution(budget: number, share: number): MilitaryInstitution {
  return {
    drivers: zeroDrivers(),
    pulses: { interference: 0, purges: 0 },
    restingDiscontent: 0,
    budgetExpectation: budget,
    baseBudgetShare: share,
    perksExpected: 0,
    paranoia: 0,
  };
}

/** Military spending (or savings) goes on the debt stock; debt/GDP moves with it. */
function addDebt(s: WorldState, billions: number): void {
  if (billions === 0) return;
  const e = s.nation.econ;
  e.debt = Math.max(0, e.debt + billions);
  e.debtToGdp = (e.debt / e.gdp) * 100;
}

function flagStrength(s: WorldState, key: string): number {
  return getFlag(s.flags, key)?.strength ?? 0;
}

// ---------------------------------------------------------------------------------------------
// Discontent and its drivers
// ---------------------------------------------------------------------------------------------

/** Each driver's pressure right now (0..100), labelled by id. */
export function computeDrivers(
  s: WorldState,
  content: ContentBundle,
): Record<DiscontentDriverId, number> {
  const D = content.military.institution.drivers;
  const mil = s.nation.military;
  const inst = mil.institution;
  const cp = mil.coupProofing;
  const soc = s.nation.society;
  const exp = inst.budgetExpectation;
  const cut = exp > 0 ? Math.max(0, exp - mil.budget) / exp : 0;
  let arrears = 0;
  for (const key of Object.keys(D.arrearsFlags).sort())
    arrears += flagStrength(s, key) * (D.arrearsFlags[key] ?? 0);
  const unpopular = clamp(1 - soc.approval / 100, 0, 1) * 2;
  const d: Record<DiscontentDriverId, number> = {
    budgetCuts: 100 * cut * D.budgetCutScale,
    payArrears: arrears,
    humiliation: flagStrength(s, D.humiliationFlag) * D.humiliationPoints,
    interference:
      inst.pulses.interference +
      cp.politicalCommissars * D.commissarInterference +
      cp.rotation * D.rotationInterference,
    corruption:
      Math.max(0, soc.corruption - D.corruptionFloor) * D.corruptionScale +
      flagStrength(s, D.kickbackFlag) * D.kickbackPoints,
    casualties: (recentCasualties(s, content) / 1000) * D.casualtiesPerThousand * unpopular,
    purges: inst.pulses.purges,
    perks: cp.patronage,
    withdrawal: Math.max(0, inst.perksExpected - cp.patronage),
  };
  for (const k of DISCONTENT_DRIVER_IDS) d[k] = round2(clamp(d[k], 0, 100));
  return d;
}

/** The weighted sum of the drivers (no resting level). */
export function driverPressure(
  content: ContentBundle,
  drivers: Record<DiscontentDriverId, number>,
): number {
  const W = content.military.institution.discontent.weights;
  let sum = 0;
  for (const k of DISCONTENT_DRIVER_IDS) sum += (W[k] ?? 0) * drivers[k];
  return sum;
}

/** Where discontent is heading: the resting level plus the weighted drivers. */
export function discontentTarget(s: WorldState, content: ContentBundle): number {
  const inst = s.nation.military.institution;
  return clamp(inst.restingDiscontent + driverPressure(content, inst.drivers), 0, 100);
}

/**
 * A new world: the founding discontent is an equilibrium (the resting level absorbs whatever
 * the drivers already say), so nothing drifts until something changes.
 */
export function seedInstitution(s: WorldState, content: ContentBundle): void {
  const mil = s.nation.military;
  const inst = mil.institution;
  inst.drivers = computeDrivers(s, content);
  inst.restingDiscontent = round2(
    clamp(mil.officerCorps.discontent - driverPressure(content, inst.drivers), -100, 100),
  );
}

// ---------------------------------------------------------------------------------------------
// Coup-proofing, paranoia, doctrine
// ---------------------------------------------------------------------------------------------

/** The CRI's coup-proofing aggregate, 0..100 (section 12: counterbalance, commissars, rotation). */
export function coupProofingScore(s: WorldState, content: ContentBundle): number {
  const A = content.military.institution.coupProofing.aggregate;
  const cp = s.nation.military.coupProofing;
  const total = A.counterbalance + A.politicalCommissars + A.rotation;
  if (total <= 0) return 0;
  return clamp(
    (A.counterbalance * cp.counterbalance +
      A.politicalCommissars * cp.politicalCommissars +
      A.rotation * cp.rotation) /
      total,
    0,
    100,
  );
}

/** Paranoia from purge scars beyond the free ones and the counterintelligence level. */
export function paranoiaOf(s: WorldState, content: ContentBundle): number {
  const P = content.military.institution.coupProofing.paranoia;
  const cp = s.nation.military.coupProofing;
  return round2(
    clamp(
      P.perScar * Math.max(0, cp.purgeScars - P.freeScars) + P.perCounterintel * cp.counterintel,
      0,
      100,
    ),
  );
}

/** Chance a Briefing's counterintelligence names an innocent officer. */
export function falsePositiveChance(s: WorldState, content: ContentBundle): number {
  const R = content.military.institution.coupProofing.reports;
  return clamp(paranoiaOf(s, content) * R.falsePositive, 0, 1);
}

/** Chance a Briefing's counterintelligence finds a real plotter. */
export function detectionChance(s: WorldState, content: ContentBundle): number {
  const R = content.military.institution.coupProofing.reports;
  return clamp(s.nation.military.coupProofing.counterintel * R.detect, 0, 1);
}

/** Doctrine's multiplier on our side of a mission (1 for missions it says nothing about). */
export function doctrineBonus(s: WorldState, content: ContentBundle, mission: string): number {
  const row = content.military.institution.doctrine.kinds[s.nation.military.doctrine];
  return row?.missions[mission] ?? 1;
}

/** How willing the army is to repress protests, 0..1 (doctrine; read by slice 3's check). */
export function repressionWillingness(s: WorldState, content: ContentBundle): number {
  return content.military.institution.doctrine.kinds[s.nation.military.doctrine]?.repression ?? 0;
}

/** Commissars slow decisions: the share taken off a mission's commander term. */
export function commandPenalty(s: WorldState, content: ContentBundle): number {
  const M = content.military.institution.coupProofing.measures.politicalCommissars;
  return clamp(s.nation.military.coupProofing.politicalCommissars * M.commandPenalty, 0, 0.9);
}

// ---------------------------------------------------------------------------------------------
// Aftermath upkeep
// ---------------------------------------------------------------------------------------------

function capStat(x: number, cap: number): number {
  return round2(clamp(x, 0, cap));
}

/** Deliver what is due. Returns the delivered orders. */
function deliver(
  s: WorldState,
  content: ContentBundle,
): { branch: BranchId; item: string; value: number; kickback: boolean }[] {
  const P = content.military.institution.procurement;
  const out: { branch: BranchId; item: string; value: number; kickback: boolean }[] = [];
  const mil = s.nation.military;
  for (const bid of (Object.keys(mil.branches) as BranchId[]).sort()) {
    const b = mil.branches[bid];
    if (!b) continue;
    const due = b.procurementQueue.filter((q) => q.deliveryTick <= s.tick);
    if (due.length === 0) continue;
    b.procurementQueue = b.procurementQueue.filter((q) => q.deliveryTick > s.tick);
    for (const q of due) {
      const def = P.items.find((i) => i.id === q.item);
      if (!def) continue;
      b.equipment = capStat(b.equipment + def.equipment * q.value, P.cap);
      b.quality = capStat(b.quality + def.quality * q.value, P.cap);
      b.readiness = capStat(b.readiness + def.readiness * q.value, 100);
      out.push({ branch: bid, item: q.item, value: q.value, kickback: q.kickback !== null });
    }
  }
  return out;
}

/**
 * Aftermath: deliveries, what the forces cost this cycle, the officers' expectations, the
 * drivers and the drift of discontent, politicization, and paranoia.
 */
export function institutionUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const I = content.military.institution;
  const mil = s.nation.military;
  const inst = mil.institution;
  const cp = mil.coupProofing;
  const oc = mil.officerCorps;

  for (const d of deliver(s, content))
    if (emitter && cause)
      emitter.emitFollowUp(cause, 'ProcurementDelivered', {
        branch: d.branch,
        item: d.item,
        value: d.value,
      });

  // The bill: the defence share above (or below) the founding one, conscription, and every
  // coup-proofing measure in place.
  const gdp = s.nation.econ.gdp;
  mil.budget = round2((gdp * mil.budgetShare) / 100);
  const M = I.coupProofing.measures;
  const bill =
    (gdp * (mil.budgetShare - inst.baseBudgetShare)) / 100 / I.budget.cyclesPerYear +
    (I.conscription.levels[mil.conscription]?.cost ?? 0) +
    cp.counterbalance * M.counterbalance.upkeep +
    cp.politicalCommissars * M.politicalCommissars.upkeep +
    cp.rotation * M.rotation.upkeep +
    cp.patronage * M.patronage.upkeep +
    cp.counterintel * M.counterintel.upkeep;
  addDebt(s, round2(bill));

  // Expectations: the budget they expect rises at once and comes down slowly; so do perks.
  inst.budgetExpectation =
    mil.budget >= inst.budgetExpectation
      ? mil.budget
      : round2(
          inst.budgetExpectation -
            I.drivers.expectationDown * (inst.budgetExpectation - mil.budget),
        );
  inst.perksExpected =
    cp.patronage >= inst.perksExpected
      ? cp.patronage
      : round2(inst.perksExpected - I.coupProofing.perksFade * (inst.perksExpected - cp.patronage));

  // Drivers and the slow drift of discontent.
  inst.drivers = computeDrivers(s, content);
  const target = discontentTarget(s, content);
  oc.discontent = round2(
    clamp(oc.discontent + I.discontent.rate * (target - oc.discontent), 0, 100),
  );
  inst.pulses.interference = round2(inst.pulses.interference * I.drivers.pulseDecay.interference);
  inst.pulses.purges = round2(inst.pulses.purges * I.drivers.pulseDecay.purges);

  // Doctrine pulls the officers toward (or away from) politics.
  const pol = I.doctrine.kinds[mil.doctrine]?.politicization ?? oc.politicization;
  oc.politicization = round2(
    clamp(oc.politicization + I.doctrine.politicizationRate * (pol - oc.politicization), 0, 100),
  );

  // Scars fade very slowly; paranoia follows scars and counterintelligence.
  cp.purgeScars = round2(cp.purgeScars * (1 - I.coupProofing.paranoia.scarFade));
  inst.paranoia = paranoiaOf(s, content);
}

// ---------------------------------------------------------------------------------------------
// Briefing: what counterintelligence reports
// ---------------------------------------------------------------------------------------------

/** Commanders still serving, in stable order. */
function serving(s: WorldState): ActorId[] {
  return [...s.nation.military.commanders].sort().filter((id) => {
    const a = s.actors[id];
    return a !== undefined && a.alive && a.status === 'active';
  });
}

/**
 * Briefing: counterintelligence finds real plotters (chance by its level) and, through
 * paranoia, names innocent officers. Both come in as `plot` claims from the content's source.
 * Returns the number of reports filed.
 */
export function counterintelReports(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): number {
  const R = content.military.institution.coupProofing.reports;
  const src = s.info.sources[`source:${R.source}` as SourceId];
  const topic = content.info.topics.find((t) => t.id === 'plot');
  if (!src || !topic) return 0;
  const officers = serving(s);
  if (officers.length === 0) return 0;
  const r = rngStream(s.rng, 'military').fork(`ci:${s.tick}`);
  const plotters = officers.filter((id) => s.actorSys.plots.some((p) => p.actor === id));
  const innocents = officers.filter((id) => !plotters.includes(id));
  let filed = 0;
  const file = (subject: ActorId): void => {
    const rep = fileReport(s, content, src, topic, subject, true, false, null, r);
    filed++;
    if (emitter && cause)
      emitter.emitFollowUp(cause, 'IntelReported', {
        reportId: rep.id,
        topic: rep.claim.topic,
        subject: String(rep.claim.subject),
      });
  };
  const detect = detectionChance(s, content);
  for (const id of plotters) if (r.next() < detect) file(id);
  const fp = falsePositiveChance(s, content);
  if (innocents.length > 0 && r.next() < fp) {
    const who = innocents[Math.floor(r.next() * innocents.length)];
    if (who) file(who);
  }
  return filed;
}

// ---------------------------------------------------------------------------------------------
// Verb effects (the player's government only)
// ---------------------------------------------------------------------------------------------

type Params = Readonly<Record<string, number | string | boolean>>;

const branchId = (raw: string): BranchId =>
  brand<BranchId>(raw.startsWith('branch:') ? raw : `branch:${raw}`);

/** The item asked for, or the one for the fielded branch with the worst equipment. */
export function procurementItem(
  s: WorldState,
  content: ContentBundle,
  params: Params,
): ProcurementDef | null {
  const items = content.military.institution.procurement.items;
  const mil = s.nation.military;
  const fields = (d: ProcurementDef): boolean => mil.branches[branchId(d.branch)] !== undefined;
  const want = params['item'];
  if (typeof want === 'string') {
    const d = items.find((i) => i.id === want);
    return d && fields(d) ? d : null;
  }
  let best: ProcurementDef | null = null;
  let worst = Infinity;
  for (const d of items) {
    const b = mil.branches[branchId(d.branch)];
    if (b && b.equipment < worst) {
      best = d;
      worst = b.equipment;
    }
  }
  return best;
}

/** The serving officer most likely to take a cut (highest corruption trait; ties by id). */
function greediest(s: WorldState): ActorId | null {
  let best: ActorId | null = null;
  let top = -1;
  for (const id of serving(s)) {
    const c = s.actors[id]?.traits.corruption ?? 0;
    if (c > top) {
      best = id;
      top = c;
    }
  }
  return best;
}

export interface ProcureResult {
  detail: string;
  item: string | null;
  deliveryTick: number | null;
  kickback: ActorId | null;
}

/** Place an order. The cost goes on the debt now; the goods arrive at `deliveryTick`. */
export function applyProcure(
  s: WorldState,
  content: ContentBundle,
  params: Params,
  tier: OutcomeTier,
  seq: number,
): ProcureResult {
  const P = content.military.institution.procurement;
  const def = procurementItem(s, content, params);
  if (!def)
    return { detail: 'no order: nothing to buy', item: null, deliveryTick: null, kickback: null };
  const b = s.nation.military.branches[branchId(def.branch)] as Branch;
  const row = P.tiers[tier];
  const K = P.kickback;
  const r = rngStream(s.rng, 'military');
  const chance = clamp(
    K.base + s.nation.society.corruption * K.perCorruption + (K.tierBonus[tier] ?? 0),
    0,
    1,
  );
  const taker = r.next() < chance ? greediest(s) : null;
  const value = round2(row.value * (taker ? 1 - K.skim : 1));
  const deliveryTick = s.tick + Math.max(1, def.cycles + row.delay);
  b.procurementQueue.push({
    id: `order:${seq}`,
    label: def.id,
    cost: def.cost,
    deliveryTick,
    item: def.id,
    value,
    kickback: taker,
  });
  addDebt(s, def.cost);
  if (taker) {
    const soc = s.nation.society;
    soc.corruption = round2(clamp(soc.corruption + K.corruption, 0, 100));
    const [lo, hi] = K.evidence;
    const evidence = Math.round(lo + (hi - lo) * r.next());
    s.info.secrets.push({
      id: brand<SecretId>(`secret:kickback:${seq}`),
      fact: { topic: 'kickback', subject: taker, value: true },
      about: [taker],
      holders: [taker],
      evidence,
      damage: { ...K.damage },
      leakPressure: 0,
      expiresTick: null,
      revealedTick: null,
      heldSince: s.tick,
      buriedUntil: null,
      buried: false,
      storyId: null,
    });
    plantFlag(
      s.flags,
      {
        key: content.military.institution.drivers.kickbackFlag,
        subjects: [taker],
        strength: K.flagStrength,
        visible: false,
        ttl: null,
        halfLife: 8,
        source: null,
      },
      s.tick,
      content.tunables.flags.replantGain,
    );
  }
  return {
    detail: `order ${def.id} for ${b.id}, value ${value}, due ${deliveryTick}${taker ? ', a cut taken' : ''}`,
    item: def.id,
    deliveryTick,
    kickback: taker,
  };
}

/** Scale a step by the verb's tier (a botched reform still lands, smaller). */
function tierShare(content: ContentBundle, tier: OutcomeTier): number {
  const st = content.military.institution.coupProofing.step;
  return st.success > 0 ? st[tier] / st.success : 1;
}

function setConscription(
  s: WorldState,
  content: ContentBundle,
  next: ConscriptionLevel,
  harmScale: number,
): string {
  const C = content.military.institution.conscription;
  const mil = s.nation.military;
  const from = C.levels[mil.conscription];
  const to = C.levels[next];
  if (mil.conscription === next) return `conscription stays ${next}`;
  for (const raw of C.branches) {
    const b = mil.branches[branchId(raw)];
    if (!b) continue;
    b.size = Math.round((b.size * to.size) / from.size);
    b.quality = round2(clamp((b.quality * to.quality) / from.quality, 0, 100));
  }
  const soc = s.nation.society;
  const harm = (x: number): number => (x < 0 ? x * harmScale : x);
  soc.approval = round2(clamp(soc.approval + harm(to.approval - from.approval), 0, 100));
  const du = to.unrest - from.unrest;
  soc.unrest = round2(clamp(soc.unrest + (du > 0 ? du * harmScale : du), 0, 100));
  const oc = mil.officerCorps;
  oc.cohesion = round2(clamp(oc.cohesion + to.cohesion - from.cohesion, 0, 100));
  const before = mil.conscription;
  mil.conscription = next;
  return `conscription ${before} -> ${next}`;
}

function setDoctrine(s: WorldState, content: ContentBundle, next: Doctrine): string {
  const D = content.military.institution.doctrine;
  const mil = s.nation.military;
  if (mil.doctrine === next) return `doctrine stays ${next}`;
  for (const b of Object.values(mil.branches))
    b.readiness = round2(clamp(b.readiness + D.change.readiness, 0, 100));
  mil.institution.pulses.interference = round2(
    clamp(mil.institution.pulses.interference + D.change.interference, 0, 100),
  );
  const before = mil.doctrine;
  mil.doctrine = next;
  return `doctrine ${before} -> ${next}`;
}

function moveBudget(s: WorldState, content: ContentBundle, dir: 1 | -1, share: number): string {
  const B = content.military.institution.budget;
  const mil = s.nation.military;
  const before = mil.budgetShare;
  mil.budgetShare = round2(clamp(before + dir * B.step * share, B.shareRange[0], B.shareRange[1]));
  mil.budget = round2((s.nation.econ.gdp * mil.budgetShare) / 100);
  return `defence share ${before} -> ${mil.budgetShare}`;
}

/**
 * `military_reform`: one of conscription, doctrine, or budget (up / down). No param raises the
 * budget one step. An unknown value is read as no change (it still resolved, section 1A).
 */
export function applyReform(
  s: WorldState,
  content: ContentBundle,
  params: Params,
  tier: OutcomeTier,
  harmScale: number,
): string {
  const c = params['conscription'];
  if (typeof c === 'string')
    return (CONSCRIPTION_LEVELS as readonly string[]).includes(c)
      ? setConscription(s, content, c as ConscriptionLevel, harmScale)
      : `conscription stays ${s.nation.military.conscription}`;
  const d = params['doctrine'];
  if (typeof d === 'string')
    return (DOCTRINES as readonly string[]).includes(d)
      ? setDoctrine(s, content, d as Doctrine)
      : `doctrine stays ${s.nation.military.doctrine}`;
  const share = tierShare(content, tier);
  const b = params['budget'];
  return moveBudget(s, content, b === 'down' || b === false ? -1 : 1, share);
}

/** The lowest measure in place (ties: content order), the default for `coup_proof`. */
function lowestMeasure(cp: MilitaryState['coupProofing']): CoupProofingMeasure {
  let best: CoupProofingMeasure = COUP_MEASURE_IDS[0] as CoupProofingMeasure;
  for (const m of COUP_MEASURE_IDS) if (cp[m] < cp[best]) best = m;
  return best;
}

/** Counterbalancing builds a parallel guard; it grows with the level. */
function growGuard(s: WorldState, content: ContentBundle): void {
  const M = content.military.institution.coupProofing.measures.counterbalance;
  const mil = s.nation.military;
  const size = Math.round(mil.coupProofing.counterbalance * M.guardPerPoint);
  const g = mil.branches[GUARD_BRANCH];
  if (g) {
    g.size = Math.max(g.size, size);
    return;
  }
  if (size <= 0) return;
  mil.branches[GUARD_BRANCH] = {
    id: GUARD_BRANCH,
    size,
    quality: M.guardQuality,
    readiness: 70,
    equipment: 60,
    morale: 70,
    loyalty: { player: 70, state: 40 },
    procurementQueue: [],
    stationedRegion: null,
  };
}

/** `coup_proof`: move one measure by the tier's step, paying its one-off costs. */
export function applyCoupProof(
  s: WorldState,
  content: ContentBundle,
  params: Params,
  tier: OutcomeTier,
  harmScale: number,
): string {
  const C = content.military.institution.coupProofing;
  const mil = s.nation.military;
  const cp = mil.coupProofing;
  const want = params['measure'];
  const measure =
    typeof want === 'string' && (COUP_MEASURE_IDS as readonly string[]).includes(want)
      ? (want as CoupProofingMeasure)
      : lowestMeasure(cp);
  const lower = params['lower'] === true || params['lower'] === 'true';
  const step = C.step[tier];
  const before = cp[measure];
  cp[measure] = round2(clamp(before + (lower ? -step : step), 0, 100));
  const moved = Math.max(0, cp[measure] - before);
  const soc = s.nation.society;
  const oc = mil.officerCorps;
  const M = C.measures;
  // One-off costs scale with how far the measure rose (lowering costs nothing up front; it
  // leaves expectations behind instead).
  switch (measure) {
    case 'counterbalance':
      oc.cohesion = round2(clamp(oc.cohesion + M.counterbalance.cohesion * moved, 0, 100));
      for (const b of Object.values(mil.branches))
        if (b.id !== GUARD_BRANCH)
          b.morale = round2(clamp(b.morale + M.counterbalance.morale * moved * harmScale, 0, 100));
      growGuard(s, content);
      break;
    case 'rotation':
      for (const b of Object.values(mil.branches))
        b.readiness = round2(clamp(b.readiness + M.rotation.readiness * moved, 0, 100));
      break;
    case 'patronage':
      soc.corruption = round2(clamp(soc.corruption + M.patronage.corruption * moved, 0, 100));
      break;
    case 'counterintel':
      soc.mediaFreedom = round2(
        clamp(soc.mediaFreedom + M.counterintel.mediaFreedom * moved, 0, 100),
      );
      soc.approval = round2(
        clamp(soc.approval + M.counterintel.approval * moved * harmScale, 0, 100),
      );
      break;
    case 'politicalCommissars':
      // Its costs run every cycle: interference (the drivers) and slower command (operations).
      break;
  }
  mil.institution.paranoia = paranoiaOf(s, content);
  return `${measure} ${before} -> ${cp[measure]}`;
}

export interface PurgeResult {
  detail: string;
  /** The officer was in the army (false: a civilian, purged from office instead). */
  officer: boolean;
  martyr: boolean;
}

/**
 * `purge`: the officer leaves the army (and any office). Their ambition no longer counts toward
 * the CRI; the ranks lose competence and morale; the officers fear (a pulse); a scar is left.
 */
export function applyPurge(
  s: WorldState,
  content: ContentBundle,
  who: ActorId,
  harmScale: number,
): PurgeResult {
  const P = content.military.institution.coupProofing.purge;
  const mil = s.nation.military;
  const a = s.actors[who];
  if (!a || !mil.commanders.includes(who))
    return { detail: `${who} commands nothing to purge`, officer: false, martyr: false };
  mil.commanders = mil.commanders.filter((id) => id !== who);
  if (!a.scars.includes('purged')) a.scars.push('purged');
  a.comeback ??= { defeatedTick: s.tick, method: 'purged', stage: 'defeated', returnClock: null };
  for (const b of Object.values(mil.branches)) {
    b.quality = round2(clamp(b.quality + P.quality, 0, 100));
    b.morale = round2(clamp(b.morale + P.morale * harmScale, 0, 100));
    for (const k of Object.keys(b.loyalty).filter((k) => k === who))
      b.loyalty = Object.fromEntries(Object.entries(b.loyalty).filter(([x]) => x !== k));
  }
  const oc = mil.officerCorps;
  oc.cohesion = round2(clamp(oc.cohesion + P.cohesion, 0, 100));
  mil.institution.pulses.purges = round2(clamp(mil.institution.pulses.purges + P.pulse, 0, 100));
  mil.coupProofing.purgeScars = round2(mil.coupProofing.purgeScars + P.scar);
  mil.institution.paranoia = paranoiaOf(s, content);
  const martyr = a.skills.military >= P.martyrSkill;
  return {
    detail: `${who} purged (scars ${mil.coupProofing.purgeScars})`,
    officer: true,
    martyr,
  };
}
