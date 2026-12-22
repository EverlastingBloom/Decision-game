/**
 * Telemetry (section 5): metric paths, piecewise-linear curves, and derived indices
 * (EHI, UP, CRI, CRED, GOV, legitimacy). All weights come from content `telemetry`.
 */
import type { ContentBundle, CurveDef } from '@mandate/content/schema';
import { clamp } from '../math';
import { coupProofingScore } from '../military/institution';
import type { ActorId, PartyId } from '../state/ids';
import type { DerivedIndices, WorldState } from '../state/types';

/** Metric groups addressable by `group.key` paths in content (curves, shocks, ranges). */
function groupOf(s: WorldState, group: string): Record<string, unknown> | null {
  switch (group) {
    case 'econ':
      return s.nation.econ as unknown as Record<string, unknown>;
    case 'society':
      return s.nation.society as unknown as Record<string, unknown>;
    case 'security':
      return s.nation.security as unknown as Record<string, unknown>;
    case 'derived':
      return s.derived as unknown as Record<string, unknown>;
    case 'player':
      return s.player as unknown as Record<string, unknown>;
    default:
      return null;
  }
}

/** Read a numeric metric such as `society.approval` or `derived.ehi`. Throws on unknown paths. */
export function readMetric(s: WorldState, path: string): number {
  const [group, key] = path.split('.');
  const g = group === undefined ? null : groupOf(s, group);
  const v = g && key !== undefined ? g[key] : undefined;
  if (typeof v !== 'number') throw new Error(`unknown numeric metric "${path}"`);
  return v;
}

/** Write a numeric metric (used by shocks and debug tools). Throws on unknown paths. */
export function writeMetric(s: WorldState, path: string, value: number): void {
  const [group, key] = path.split('.');
  const g = group === undefined ? null : groupOf(s, group);
  if (!g || key === undefined || typeof g[key] !== 'number')
    throw new Error(`unknown numeric metric "${path}"`);
  g[key] = value;
}

/** Evaluate a piecewise-linear curve; clamped to the end values outside its x range. */
export function curveValue(curve: Pick<CurveDef, 'points'>, x: number): number {
  const pts = curve.points;
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (!first || !last) return 0;
  if (x <= first[0]) return first[1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a && b && x <= b[0]) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  }
  return last[1];
}

export function findCurve(content: ContentBundle, id: string): CurveDef {
  const c = content.telemetry.curves.find((x) => x.id === id);
  if (!c) throw new Error(`unknown telemetry curve "${id}"`);
  return c;
}

/** Economic Health Index (section 5). */
export function computeEhi(s: WorldState, content: ContentBundle): number {
  const w = content.telemetry.indices.ehi;
  const e = s.nation.econ;
  const target = s.institutions.centralBank.inflationTarget;
  const growthScore = clamp(w.growthScoreBase + w.growthScorePerPoint * e.gdpGrowth, 0, 100);
  const inflationDev = clamp(w.inflationDevPerPoint * Math.abs(e.inflation - target), 0, 100);
  const unemployment = clamp(100 - w.unemploymentFactor * e.unemployment, 0, 100);
  const debtStress = clamp(
    w.debtStressPerPoint * Math.max(0, e.debtToGdp - w.debtStressThreshold) +
      w.debtStressPerYieldPoint * Math.max(0, e.bondYield - w.debtStressYieldThreshold),
    0,
    100,
  );
  const currencyScore = clamp(100 - w.currencyDevPerPoint * Math.abs(e.currency - 100), 0, 100);
  return clamp(
    w.growth * growthScore +
      w.inflation * (100 - inflationDev) +
      w.unemployment * unemployment +
      w.debt * (100 - debtStress) +
      w.currency * currencyScore,
    0,
    100,
  );
}

function regionalUnrestMax(s: WorldState): number {
  let m = 0;
  for (const r of Object.keys(s.nation.society.regions).sort()) {
    const v = s.nation.society.regions[r as keyof typeof s.nation.society.regions]?.unrest ?? 0;
    if (v > m) m = v;
  }
  return m;
}

/** Unrest Pressure (section 5). */
export function computeUp(s: WorldState, content: ContentBundle, ehi: number): number {
  const w = content.telemetry.indices.up;
  const soc = s.nation.society;
  return clamp(
    w.ehi * (100 - ehi) +
      w.gini * soc.gini +
      w.approval * (100 - soc.approval) +
      w.regional * regionalUnrestMax(s),
    0,
    100,
  );
}

/** Seat-weighted cohesion of governing parties, discounted by partner trust. */
export function computeCoalitionCohesion(s: WorldState): number {
  const gov = (Object.keys(s.parties) as PartyId[])
    .sort()
    .filter((p) => s.parties[p]?.inGovernment);
  let seats = 0;
  let acc = 0;
  for (const p of gov) {
    const party = s.parties[p];
    if (!party) continue;
    seats += party.seats;
    acc += party.seats * party.cohesion;
  }
  const base = seats > 0 ? acc / seats : 0;
  if (!s.coalition) return base;
  const trusts = (Object.keys(s.coalition.trust) as PartyId[])
    .sort()
    .map((p) => s.coalition?.trust[p] ?? 0);
  const avgTrust = trusts.length > 0 ? trusts.reduce((a, b) => a + b, 0) / trusts.length : 100;
  /** Partner distrust discounts cohesion by up to half. */
  const TRUST_WEIGHT = 0.5;
  return base * (1 - TRUST_WEIGHT + (TRUST_WEIGHT * avgTrust) / 100);
}

export function computeLegitimacy(s: WorldState, content: ContentBundle): number {
  const w = content.telemetry.indices.legitimacy;
  const soc = s.nation.society;
  return clamp(
    w.trust * soc.institutionalTrust +
      w.approval * soc.approval +
      w.corruption * (100 - soc.corruption),
    0,
    100,
  );
}

export function credTarget(s: WorldState, content: ContentBundle): number {
  const w = content.telemetry.indices.cred;
  const i = s.derived.credInputs;
  const total = w.promise + w.honesty;
  return total > 0
    ? clamp((w.promise * i.promiseKeeping + w.honesty * i.statHonesty) / total, 0, 100)
    : 50;
}

/** Coup Risk Index (section 12, plus the Y6 military-respect term). */
export function computeCri(
  s: WorldState,
  content: ContentBundle,
  up: number,
  legitimacy: number,
): { cri: number; opportunity: number } {
  const w = content.telemetry.indices.cri;
  const mil = s.nation.military;
  let maxAmbition = 0;
  for (const id of [...mil.commanders].sort()) {
    const a = s.actors[id as ActorId];
    if (a && a.alive && a.status === 'active' && a.traits.ambition > maxAmbition)
      maxAmbition = a.traits.ambition;
  }
  const govSeats = (Object.keys(s.parties) as PartyId[]).reduce(
    (n, p) => n + (s.parties[p]?.inGovernment ? (s.parties[p]?.seats ?? 0) : 0),
    0,
  );
  const divided = govSeats < s.institutions.legislature.majority;
  const leaderIll = s.player.health < content.checks.personal.healthThreshold;
  const opportunity = clamp(
    w.opportunityPerUp * up +
      (divided ? w.opportunityDividedGovernment : 0) +
      (leaderIll ? w.opportunityDividedGovernment : 0),
    0,
    100,
  );
  // M10 slice 2: the section 12 aggregate (weights in content) and the counterintel level.
  const coupProofing = coupProofingScore(s, content);
  const counterintel = clamp(mil.coupProofing.counterintel, 0, 100);
  // M10 slice 4: patrons backing plots (the world AI), and a regional ally's coup as precedent.
  const foreignBacking = clamp(s.world.foreignBacking ?? 0, 0, 100);
  const precedent = s.flags.byKey['regional_coup_precedent']
    ? (s.flags.byId[s.flags.byKey['regional_coup_precedent']]?.strength ?? 0)
    : 0;
  const politicization = Math.max(
    0,
    mil.officerCorps.politicization - content.military.institution.doctrine.politicizationNeutral,
  );
  const caps = s.player.capitalCaps.military;
  const militaryRespect =
    caps > 0 ? Math.min(w.militaryRespectMax, (s.player.capitals.military / caps) * 100) : 0;
  const cri = clamp(
    w.discontent * mil.officerCorps.discontent +
      w.legitimacy * (100 - legitimacy) +
      w.ambition * maxAmbition +
      w.opportunity * opportunity +
      w.foreign * foreignBacking +
      w.precedent * precedent -
      w.coupProofing * coupProofing -
      w.counterintel * counterintel -
      w.militaryRespect * militaryRespect +
      w.politicization * politicization,
    0,
    100,
  );
  return { cri, opportunity };
}

export function computeGov(s: WorldState, content: ContentBundle, cohesion: number): number {
  const w = content.telemetry.indices.gov;
  return clamp(
    w.cohesion * cohesion +
      w.trust * s.nation.society.institutionalTrust +
      w.compliance * s.institutions.bureaucracy.compliance,
    0,
    100,
  );
}

/**
 * Recompute every derived index on `s.derived` (mutates). CRED's rolling average advances only
 * when `advanceCred` is set (once per cycle, at Briefing).
 */
export function computeDerived(
  s: WorldState,
  content: ContentBundle,
  advanceCred: boolean,
): DerivedIndices {
  const d = s.derived;
  const ehi = computeEhi(s, content);
  const up = computeUp(s, content, ehi);
  const legitimacy = computeLegitimacy(s, content);
  const cohesion = computeCoalitionCohesion(s);
  const { cri, opportunity } = computeCri(s, content, up, legitimacy);
  d.ehi = ehi;
  d.up = up;
  d.legitimacy = legitimacy;
  d.coalitionCohesion = cohesion;
  d.cri = cri;
  d.opportunity = opportunity;
  d.gov = computeGov(s, content, cohesion);
  if (advanceCred) {
    const alpha = content.telemetry.indices.cred.alpha;
    d.cred = clamp(d.cred + alpha * (credTarget(s, content) - d.cred), 0, 100);
    d.computedTick = s.tick;
  }
  return d;
}

/** Fresh derived block for a new world (CRED starts at its target). */
export function initialDerived(content: ContentBundle): DerivedIndices {
  const c = content.telemetry.indices.cred;
  const credInputs = { promiseKeeping: c.startPromise, statHonesty: c.startHonesty };
  const total = c.promise + c.honesty;
  const cred = total > 0 ? (c.promise * c.startPromise + c.honesty * c.startHonesty) / total : 50;
  return {
    ehi: 50,
    up: 50,
    cri: 0,
    cred,
    gov: 50,
    legitimacy: 50,
    coalitionCohesion: 50,
    opportunity: 0,
    credInputs,
    computedTick: 1,
  };
}
