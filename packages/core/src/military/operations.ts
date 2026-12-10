/**
 * The operations layer (section 12, M10 slice 1).
 *
 * A mission sends one branch under a commander to do one job against a nation or in a region.
 * Each side's strength is the section 12 Power product; `R = Power_us / Power_them` gives
 * `P = 1 / (1 + e^(-kWar ln R))`, which becomes the check's base B by inverting the section 5
 * logistic, so an unmodified check succeeds with probability P and every other modifier (skill,
 * capital, adaptation, volatility) still applies on top. The outcome tier then maps to the
 * objective, casualties, cost, escalation, and political fallout (content: military/military.yaml).
 *
 * The escalation ladder (none, show of force, skirmish, limited war, full war) is kept per nation
 * and moves with border tension, with a gap before it steps down. War weariness turns casualties
 * and time at war into unrest and lost approval. Pure and deterministic: no rolls here (the check
 * engine rolls).
 */
import type { ContentBundle, MissionDef } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { clamp, detExp, detLn } from '../math';
import type { ActorId, BranchId, NationId, RegionId } from '../state/ids';
import type { Branch, EscalationState, TargetRef, WorldState } from '../state/types';
import { observationOf } from '../verbs/targets';
import { commandPenalty, doctrineBonus } from './institution';

type Tier = 'critical_success' | 'success' | 'partial' | 'failure' | 'critical_failure';

/** Two decimals, no -0 (saves have no -0). */
const round2 = (x: number): number => Math.round(x * 100) / 100 + 0;

/** The inputs of the section 12 Power product for one side. */
export interface Force {
  /** Personnel (divided by `power.sizeUnit`). */
  size: number;
  quality: number;
  readiness: number;
  equipment: number;
  morale: number;
  logistics: number;
  intelAdv: number;
  terrain: number;
  cmdSkill: number;
}

/**
 * Power = size * quality * readiness/100 * equipment/100 * logistics * moraleFactor
 *         * (1 + intelAdv) * terrainMod * (0.8 + 0.4 * cmdSkill/100)        (section 12)
 */
export function forcePower(content: ContentBundle, f: Force): number {
  const P = content.military.power;
  const moraleFactor = P.morale.base + (clamp(f.morale, 0, 100) / 100) * P.morale.span;
  const command = P.commander.base + (clamp(f.cmdSkill, 0, 100) / 100) * P.commander.span;
  return (
    (Math.max(0, f.size) / P.sizeUnit) *
    Math.max(0, f.quality) *
    (clamp(f.readiness, 0, 100) / 100) *
    (clamp(f.equipment, 0, 100) / 100) *
    Math.max(0, f.logistics) *
    moraleFactor *
    (1 + Math.max(0, f.intelAdv)) *
    Math.max(0, f.terrain) *
    command
  );
}

/** P = 1 / (1 + e^(-kWar ln R)) = R^k / (1 + R^k), clamped to the content band. */
export function warOdds(content: ContentBundle, R: number): number {
  const P = content.military.power;
  const [lo, hi] = P.pClamp;
  if (!(R > 0)) return lo;
  const p = 1 / (1 + detExp(-P.kWar * detLn(R)));
  return clamp(p, lo, hi);
}

/**
 * The check base B that makes an unmodified section 5 check succeed with probability `p`:
 * p = pMin + (pMax - pMin) * logistic(B / k), so B = k * logit((p - pMin) / (pMax - pMin)).
 */
export function operationBase(content: ContentBundle, p: number): number {
  const C = content.checks;
  const q = clamp((p - C.pMin) / (C.pMax - C.pMin), 1e-4, 1 - 1e-4);
  return round2(C.k * detLn(q / (1 - q)));
}

/** A mission resolved into who goes, under whom, against what. */
export interface MissionPlan {
  def: MissionDef;
  branch: BranchId;
  commander: ActorId | null;
  target: TargetRef;
}

export function missionDef(content: ContentBundle, id: string): MissionDef | undefined {
  return content.military.missions.find((m) => m.id === id);
}

/** The best living commander by military skill (ties: id), or null. */
function bestCommander(s: WorldState): ActorId | null {
  let best: ActorId | null = null;
  let bestSkill = -1;
  for (const id of [...s.nation.military.commanders].sort()) {
    const a = s.actors[id];
    if (!a || !a.alive) continue;
    if (a.skills.military > bestSkill) {
      best = id;
      bestSkill = a.skills.military;
    }
  }
  return best;
}

/**
 * Read a queued mission's params. A missing mission picks the first one that fits the target; a
 * missing branch the mission's first branch the nation fields; a missing commander the best one.
 * Returns an error string for an unknown mission or one that cannot reach this target.
 */
export function planMission(
  s: WorldState,
  content: ContentBundle,
  target: TargetRef,
  params: Readonly<Record<string, number | string | boolean>>,
): MissionPlan | string {
  if (target.kind !== 'nation' && target.kind !== 'region')
    return `a mission needs a nation or a region, not ${target.kind}`;
  if (target.kind === 'nation' && target.id === s.nation.id)
    return 'a mission abroad needs a foreign nation';
  const raw = params['mission'];
  const def =
    typeof raw === 'string'
      ? missionDef(content, raw)
      : content.military.missions.find((m) => m.targets.includes(target.kind as 'nation'));
  if (!def) return `unknown mission "${String(raw)}"`;
  if (!def.targets.includes(target.kind as 'nation' | 'region'))
    return `${def.id} cannot target a ${target.kind}`;
  const fielded = Object.keys(s.nation.military.branches).sort();
  const want = params['branch'];
  let branch: string | undefined;
  if (typeof want === 'string') {
    const id = want.startsWith('branch:') ? want : `branch:${want}`;
    if (!fielded.includes(id)) return `no branch "${want}"`;
    branch = id;
  } else
    branch = def.branches.map((b) => `branch:${b}`).find((b) => fielded.includes(b)) ?? fielded[0];
  if (!branch) return 'no branch can fly this mission';
  const cmd = params['commander'];
  let commander: ActorId | null;
  if (typeof cmd === 'string') {
    const a = s.actors[cmd as ActorId];
    if (!a || !a.alive) return `no commander "${cmd}"`;
    commander = cmd as ActorId;
  } else commander = bestCommander(s);
  return { def, branch: branch as BranchId, commander, target };
}

/** Our side: the branch, its commander, logistics by distance, intel from observation. */
export function ownForce(s: WorldState, content: ContentBundle, plan: MissionPlan): Force {
  const P = content.military.power;
  const b = s.nation.military.branches[plan.branch] as Branch | undefined;
  let logistics = P.logistics.home;
  if (plan.target.kind === 'nation') {
    const n = s.world.nations[plan.target.id as NationId];
    const d = n?.distance ?? 1;
    logistics = (P.logistics.home * P.logistics.abroad) / (1 + P.logistics.perDistance * (d - 1));
  }
  const cmd = plan.commander ? s.actors[plan.commander] : undefined;
  return {
    size: b?.size ?? 0,
    quality: b?.quality ?? 0,
    readiness: b?.readiness ?? 0,
    equipment: b?.equipment ?? 0,
    morale: b?.morale ?? 0,
    logistics,
    intelAdv: observationOf(s, plan.target) * P.intelPerLevel,
    // M10 slice 2: doctrine favours some missions; commissars slow the command.
    terrain: plan.def.terrain * doctrineBonus(s, content, plan.def.id),
    cmdSkill: (cmd?.skills.military ?? 50) * (1 - commandPenalty(s, content)),
  };
}

/** The other side: a foreign army, insurgents that grow with regional unrest, or a disaster. */
export function opposingForce(s: WorldState, content: ContentBundle, plan: MissionPlan): Force {
  const O = content.military.opposition;
  const neutral = { logistics: 1, intelAdv: 0, terrain: 1, cmdSkill: 50 };
  if (plan.def.opposition === 'nation' && plan.target.kind === 'nation') {
    const n = s.world.nations[plan.target.id as NationId];
    const strength = n?.military.strength ?? 50;
    return {
      size: strength * O.nation.sizePerStrength,
      quality: O.nation.qualityBase + strength * O.nation.qualityPerStrength,
      readiness: n?.military.readiness ?? 50,
      equipment: O.nation.equipment,
      morale: O.nation.morale,
      ...neutral,
    };
  }
  const f = plan.def.opposition === 'disaster' ? O.disaster : O.insurgents;
  const unrest =
    plan.target.kind === 'region'
      ? (s.nation.society.regions[plan.target.id as RegionId]?.unrest ?? 0)
      : (s.world.nations[plan.target.id as NationId]?.domesticStability ?? 50);
  return {
    size: f.size + f.sizePerUnrest * unrest,
    quality: f.quality,
    readiness: f.readiness,
    equipment: f.equipment,
    morale: f.morale,
    ...neutral,
  };
}

export interface MissionOdds {
  us: number;
  them: number;
  R: number;
  p: number;
  base: number;
}

export function missionOdds(s: WorldState, content: ContentBundle, plan: MissionPlan): MissionOdds {
  const us = forcePower(content, ownForce(s, content, plan));
  const them = forcePower(content, opposingForce(s, content, plan));
  const R = them > 0 ? us / them : us > 0 ? 1e6 : 1;
  const p = warOdds(content, R);
  return { us: round2(us), them: round2(them), R: round2(R), p, base: operationBase(content, p) };
}

// ---------------------------------------------------------------------------------------------
// The escalation ladder
// ---------------------------------------------------------------------------------------------

/** The ladder in order (mirrors the content schema's ESCALATION_STATES). */
export const ESCALATION_STATES: readonly EscalationState[] = [
  'none',
  'showOfForce',
  'skirmish',
  'limitedWar',
  'fullWar',
];

const RANK: Record<EscalationState, number> = {
  none: 0,
  showOfForce: 1,
  skirmish: 2,
  limitedWar: 3,
  fullWar: 4,
};

export function escalationOf(s: WorldState, nation: NationId): EscalationState {
  return s.nation.security.escalation[nation] ?? 'none';
}

/**
 * The next ladder state: up at once to the highest state whose threshold tension has reached;
 * down one step only when tension sits `downGap` below the current state's threshold; never
 * below `floor`.
 */
export function stepLadder(
  content: ContentBundle,
  current: EscalationState,
  tension: number,
  floor: EscalationState = 'none',
): EscalationState {
  const E = content.military.escalation;
  let reached: EscalationState = 'none';
  for (const st of ESCALATION_STATES) if (st !== 'none' && tension >= E.up[st]) reached = st;
  let next = current;
  if (RANK[reached] > RANK[current]) next = reached;
  else if (current !== 'none' && tension < E.up[current] - E.downGap)
    next = ESCALATION_STATES[RANK[current] - 1] as EscalationState;
  return RANK[floor] > RANK[next] ? floor : next;
}

function setEscalation(
  s: WorldState,
  nation: NationId,
  next: EscalationState,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const from = escalationOf(s, nation);
  if (from === next) return;
  // 'none' is stored as absence, so a quiet border leaves no record behind.
  const rest = withoutKey(s.nation.security.escalation, nation);
  s.nation.security.escalation = next === 'none' ? rest : { ...rest, [nation]: next };
  if (emitter && cause)
    emitter.emitFollowUp(cause, 'EscalationChanged', { nation, from, to: next });
}

/** A copy of a record without one key (no dynamic delete). */
function withoutKey<K extends string, V>(r: Record<K, V>, key: K): Record<K, V> {
  return Object.fromEntries(Object.entries(r).filter(([k]) => k !== key)) as Record<K, V>;
}

function addTension(s: WorldState, nation: NationId, delta: number): void {
  const t = s.nation.security.borderTension;
  t[nation] = round2(clamp((t[nation] ?? 0) + delta, 0, 100));
}

function addCasualties(s: WorldState, count: number): void {
  if (count <= 0) return;
  const list = s.nation.military.casualties;
  const last = list[list.length - 1];
  if (last && last.tick === s.tick) last.count += count;
  else list.push({ tick: s.tick, count });
}

/** Military spending goes on the debt stock; debt/GDP moves with it (the debt identity). */
function addDebt(s: WorldState, billions: number): void {
  if (billions <= 0) return;
  const e = s.nation.econ;
  e.debt += billions;
  e.debtToGdp = (e.debt / e.gdp) * 100;
}

// ---------------------------------------------------------------------------------------------
// Applying a mission's outcome
// ---------------------------------------------------------------------------------------------

export interface OperationResult {
  detail: string;
  objective: 'achieved' | 'partial' | 'failed';
  casualties: number;
  escalation: { nation: NationId; from: EscalationState; to: EscalationState } | null;
}

/** Keep this many finished deployments (the newest). */
const DEPLOYMENT_HISTORY = 24;

/**
 * Apply a mission's outcome tier. `harmScale` is the learning budget (section 1A rule 4): the
 * harms that land on the player are scaled by it.
 */
export function applyOperation(
  s: WorldState,
  content: ContentBundle,
  plan: MissionPlan,
  tier: Tier,
  harmScale: number,
  seq: number,
): OperationResult {
  const M = content.military;
  const row = M.outcomes[tier];
  const def = plan.def;
  const harm = (x: number): number => (x < 0 ? x * harmScale : x);
  const b = s.nation.military.branches[plan.branch];
  let casualties = 0;
  if (b) {
    casualties = Math.round(b.size * row.casualties * def.casualties * harmScale);
    b.size = Math.max(0, b.size - casualties);
    b.morale = round2(clamp(b.morale + harm(row.morale), 0, 100));
  }
  addCasualties(s, casualties);
  const soc = s.nation.society;
  soc.approval = round2(clamp(soc.approval + harm(row.approval * def.approval), 0, 100));
  const oc = s.nation.military.officerCorps;
  const disc =
    row.discontent * (def.political && row.discontent > 0 ? M.warWeariness.politicalDiscontent : 1);
  oc.discontent = round2(clamp(oc.discontent + (disc > 0 ? disc * harmScale : disc), 0, 100));
  addDebt(s, def.cost * row.cost);

  let escalation: OperationResult['escalation'] = null;
  const parts = [`${def.id} ${row.objective}`, `casualties ${casualties}`];
  if (plan.target.kind === 'nation') {
    const nid = plan.target.id as NationId;
    const n = s.world.nations[nid];
    const dt = def.tension + row.tension;
    addTension(s, nid, dt);
    if (n) {
      const r = n.relationToPlayer;
      r.trust = round2(clamp(r.trust + def.trust + row.trust, 0, 100));
      r.tension = round2(clamp(r.tension + dt / 2, 0, 100));
    }
    const from = escalationOf(s, nid);
    const to = stepLadder(content, from, s.nation.security.borderTension[nid] ?? 0, def.floor);
    setEscalation(s, nid, to, null, null);
    if (to !== from) escalation = { nation: nid, from, to };
    parts.push(`tension ${nid} ${dt >= 0 ? '+' : ''}${round2(dt)}`);
  } else {
    const reg = s.nation.society.regions[plan.target.id as RegionId];
    if (reg && def.opposition !== 'disaster') {
      const du = row.unrest > 0 ? row.unrest * harmScale : row.unrest;
      reg.unrest = round2(clamp(reg.unrest + du, 0, 100));
      parts.push(`region ${plan.target.id} unrest ${row.unrest >= 0 ? '+' : ''}${row.unrest}`);
    }
  }

  const list = s.nation.military.deployments;
  list.push({
    id: `mission:${seq}`,
    branch: plan.branch,
    mission: def.id,
    region: plan.target.kind === 'region' ? (plan.target.id as RegionId) : null,
    nation: plan.target.kind === 'nation' ? (plan.target.id as NationId) : null,
    sinceTick: s.tick,
    commander: plan.commander,
    objective: row.objective,
    casualties,
  });
  if (list.length > DEPLOYMENT_HISTORY) list.splice(0, list.length - DEPLOYMENT_HISTORY);
  return { detail: parts.join(', '), objective: row.objective, casualties, escalation };
}

// ---------------------------------------------------------------------------------------------
// Aftermath: the ladder, its costs, war casualties, war weariness
// ---------------------------------------------------------------------------------------------

/** Casualties inside the war-weariness window. */
export function recentCasualties(s: WorldState, content: ContentBundle): number {
  const from = s.tick - content.military.warWeariness.windowCycles;
  return s.nation.military.casualties.filter((c) => c.tick > from).reduce((n, c) => n + c.count, 0);
}

export function militaryUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const M = content.military;
  const E = M.escalation;
  const W = M.warWeariness;
  const soc = s.nation.society;
  const mil = s.nation.military;
  const army = Object.keys(mil.branches).sort()[0] as BranchId | undefined;
  for (const nid of (Object.keys(s.world.nations) as NationId[]).sort()) {
    const n = s.world.nations[nid];
    if (!n) continue;
    const st0 = escalationOf(s, nid);
    const atWar = st0 === 'limitedWar' || st0 === 'fullWar';
    const cycles = atWar ? (mil.warCycles[nid] ?? 0) + 1 : 0;
    mil.warCycles =
      cycles > 0 ? { ...mil.warCycles, [nid]: cycles } : withoutKey(mil.warCycles, nid);
    const dur = Math.min(W.durationCap, 1 + (mil.warCycles[nid] ?? 0) * W.durationGrowth);
    const c = E.perCycle[st0];
    const scale = atWar ? dur : 1;
    soc.approval = round2(clamp(soc.approval + c.approval * scale, 0, 100));
    soc.unrest = round2(clamp(soc.unrest + c.unrest * scale, 0, 100));
    addDebt(s, c.cost);
    if (atWar && army) {
      const share = st0 === 'fullWar' ? E.warCasualties.fullWar : E.warCasualties.limitedWar;
      const b = mil.branches[army];
      if (b) {
        const k = Math.round(b.size * share);
        b.size = Math.max(0, b.size - k);
        addCasualties(s, k);
      }
    }
    // Tension: wars feed themselves; otherwise it cools toward the relation's baseline.
    const t = s.nation.security.borderTension[nid] ?? 0;
    if (c.tension > 0) addTension(s, nid, c.tension);
    else if (RANK[st0] <= RANK.showOfForce) {
      const base = n.relationToPlayer.tension;
      if (t > base) addTension(s, nid, -Math.min(E.cooling, t - base));
    }
    setEscalation(
      s,
      nid,
      stepLadder(content, st0, s.nation.security.borderTension[nid] ?? 0),
      emitter,
      cause,
    );
  }
  // War weariness: recent casualties weigh on the street and the polls.
  const k = recentCasualties(s, content) / 1000;
  if (k > 0) {
    soc.unrest = round2(clamp(soc.unrest + k * W.unrestPerThousand, 0, 100));
    soc.approval = round2(clamp(soc.approval + k * W.approvalPerThousand, 0, 100));
  }
  const from = s.tick - W.windowCycles;
  mil.casualties = mil.casualties.filter((c) => c.tick > from);
}
