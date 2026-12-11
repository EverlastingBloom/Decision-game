/**
 * The civil coup: the mass uprising model (section 15, M10 slice 3b).
 *
 * The `mass_uprising` scenario runs this hook in every state. Each cycle:
 *
 * - **Mobilization** (0..100) moves by `gain x (UP - pivot) x organizers - decay`. Organizers are
 *   the unions, students, and church: each adds `weight x tension / 100` to a multiplier of 1. A
 *   price shock and police violence add to it.
 * - **Tipping points.** Elite defections: the strength-weighted share of elite factions (and, at a
 *   lower weight, coalition partners) that have turned on the government. Economic paralysis: a
 *   general strike that grows above a mobilization floor (faster when the unions organize) and
 *   costs growth every cycle. Army refusal: troops sent against the crowds refuse. Each point is
 *   announced once, as a warning.
 * - **The player's answers.** Dialogue (negotiate or persuade with the public or an organizer)
 *   and a called election lower mobilization. Repression is a political mission into a region:
 *   while the uprising runs it always means firing on civilians, so it takes the orders-refused
 *   check (`noteRepression`): obeyed, it cuts mobilization and leaves police violence behind;
 *   refused, it feeds the crowds and sets the army tipping point.
 * - **The end.** The leader must go when `mobilization / 100 x eliteSplit x paralysis` reaches the
 *   threshold *and* the order to clear the streets fails the refusal check. In Tipping, one cycle
 *   after the warning, the order goes out: every branch takes the check, and the refusing share
 *   of branch Power decides between a crackdown, a civil war, and the fall of the government.
 *
 * Pure and deterministic: draws come from forks of the `scenarios` stream.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { emitTemplate } from '../flags/templates';
import { plantFlag, getFlag } from '../flags';
import { clamp } from '../math';
import {
  branchPower,
  playerDid,
  refusalChance,
  type HookCtx,
  type HookStep,
} from '../military/coup';
import { repressionWillingness } from '../military/institution';
import { rngStream } from '../rng';
import type { BranchId, FactionId, PartyId } from '../state/ids';
import type { ScenarioInstance, UprisingRecord, WorldState } from '../state/types';

const round2 = (x: number): number => Math.round(x * 100) / 100 + 0;
const round3 = (x: number): number => Math.round(x * 1000) / 1000 + 0;

/** Is an uprising running (a live record)? */
export function uprisingLive(s: WorldState): boolean {
  const u = s.politics.uprising;
  return (
    u !== null &&
    u.result === null &&
    s.butterfly.scenarios.some((i) => i.id === u.scenario && i.outcome === null)
  );
}

/** The record for this instance (a fresh one replaces a finished uprising's). */
export function uprisingRecord(
  s: WorldState,
  content: ContentBundle,
  inst: ScenarioInstance,
): UprisingRecord {
  const u = s.politics.uprising;
  if (u && u.scenario === inst.id) return u;
  s.politics.uprising = {
    scenario: inst.id,
    mobilization: content.politics.uprising.mobilization.start,
    eliteSplit: 0,
    paralysis: 0,
    index: 0,
    ripe: false,
    marks: [],
    repressions: 0,
    armyRefused: false,
    refusedShare: null,
    result: null,
  };
  return s.politics.uprising;
}

/** The organizer multiplier: 1 + the sum over organizer kinds of weight x tension / 100. */
export function organizerMultiplier(s: WorldState, content: ContentBundle): number {
  const W = content.politics.uprising.organizers;
  let m = 1;
  for (const id of (Object.keys(s.factions) as FactionId[]).sort()) {
    const f = s.factions[id];
    const w = f ? W[f.kind] : undefined;
    if (f && w !== undefined) m += (w * (s.tension[id]?.value ?? 0)) / 100;
  }
  return m;
}

/** Elite defections, 0..1. */
export function eliteSplitOf(s: WorldState, content: ContentBundle): number {
  const E = content.politics.uprising.elite;
  let all = 0;
  let turned = 0;
  for (const id of (Object.keys(s.factions) as FactionId[]).sort()) {
    const f = s.factions[id];
    if (!f || !E.kinds.includes(f.kind)) continue;
    all += f.strength;
    if (f.loyaltyToPlayer < E.below) turned += f.strength;
  }
  const c = s.coalition;
  if (c && all > 0) {
    let seats = 0;
    for (const p of c.members) seats += s.parties[p]?.seats ?? 0;
    for (const p of [...c.members].sort() as PartyId[]) {
      if (p === c.formateur || seats <= 0) continue;
      const w = E.partnerWeight * ((s.parties[p]?.seats ?? 0) / seats) * all;
      all += w;
      if ((c.trust[p] ?? 50) < E.partnerTrustBelow) turned += w;
    }
  }
  return all > 0 ? round3(turned / all) : 0;
}

/** Is this target key the public or an organizer faction (dialogue partners)? */
function dialoguePartner(s: WorldState, content: ContentBundle, key: string): boolean {
  if (key === 'public:public') return true;
  if (!key.startsWith('faction:')) return false;
  const f = s.factions[key.slice('faction:'.length) as FactionId];
  return f !== undefined && content.politics.uprising.organizers[f.kind] !== undefined;
}

/** Plant police violence (read by the uprising trigger: the next one comes sooner). */
function policeViolence(s: WorldState, content: ContentBundle): void {
  const P = content.politics.uprising.repression.policeViolence;
  plantFlag(
    s.flags,
    {
      key: 'police_violence',
      subjects: [s.nation.id],
      strength: P.strength,
      visible: true,
      ttl: null,
      halfLife: P.halfLife,
      source: null,
    },
    s.tick,
    content.tunables.flags.replantGain,
  );
}

/**
 * Troops were sent against the crowds while an uprising runs (a political mission into a
 * region). Obeyed: mobilization falls and police violence is left behind. Refused: the crowds
 * grow and the army tipping point is set.
 */
export function noteRepression(s: WorldState, content: ContentBundle, refused: boolean): void {
  const u = s.politics.uprising;
  if (!u || !uprisingLive(s)) return;
  const R = content.politics.uprising.repression;
  u.repressions += 1;
  if (refused) {
    u.armyRefused = true;
    u.mobilization = round2(clamp(u.mobilization + R.refused, 0, 100));
  } else {
    u.mobilization = round2(u.mobilization * (1 - R.obeyed));
    policeViolence(s, content);
  }
}

/** Announce a tipping point once, as a warning on the scenario. */
function mark(x: HookCtx, rec: UprisingRecord, point: string, template: string | null): void {
  if (rec.marks.includes(point)) return;
  rec.marks.push(point);
  if (template !== null) {
    emitTemplate(x.s, x.content, x.emitter, x.cause, template, null, `scenario:${x.inst.def}`, {});
    x.inst.warnings += 1;
    x.inst.lastWarningTick = x.s.tick;
  }
  if (x.emitter && x.cause)
    x.emitter.emitFollowUp(x.cause, 'UprisingTipped', {
      point,
      mobilization: rec.mobilization,
    });
}

/** The order to clear the streets: each branch takes the orders-refused check. */
function clearStreets(x: HookCtx, rec: UprisingRecord): HookStep {
  const { s, content, inst } = x;
  const C = content.politics.uprising.clearing;
  const mil = s.nation.military;
  const r = rngStream(s.rng, 'scenarios').fork(`clear:${s.tick}|${inst.id}`);
  const legit = s.derived.legitimacy - (rec.armyRefused ? C.precedentLegitimacy : 0);
  const repression = repressionWillingness(s, content);
  let all = 0;
  let refusing = 0;
  const refusers: BranchId[] = [];
  for (const id of (Object.keys(mil.branches) as BranchId[]).sort()) {
    const b = mil.branches[id];
    if (!b) continue;
    const pw = branchPower(content, b, 50);
    all += pw;
    const p = refusalChance(content, {
      loyalty: b.loyalty['player'] ?? 50,
      morale: b.morale,
      legitimacy: legit,
      repression,
    });
    if (r.next() < p) {
      refusing += pw;
      refusers.push(id);
    }
  }
  const share = all > 0 ? round3(refusing / all) : 1;
  rec.refusedShare = share;
  let to: string;
  if (share >= C.regimeChange) [to, rec.result] = ['RegimeChange', 'regimeChange'];
  else if (share <= C.crackdown) [to, rec.result] = ['Crackdown', 'crackdown'];
  else [to, rec.result] = ['CivilWar', 'civilWar'];
  if (rec.result === 'crackdown') {
    rec.mobilization = 0;
    policeViolence(s, content);
  }
  if (refusers.length > 0) rec.armyRefused = true;
  if (x.emitter && x.cause)
    x.emitter.emitFollowUp(x.cause, 'StreetsCleared', {
      refusedShare: share,
      refusers: refusers.map(String),
      result: rec.result,
    });
  return {
    to,
    p: 1,
    breakdown: [
      { source: 'refusing share of the army', value: share },
      { source: 'mobilization x elite split x paralysis', value: rec.index },
      { source: 'legitimacy the soldiers saw', value: round2(legit) },
    ],
  };
}

/** `uprising`: the mass uprising model, every state of the mass_uprising scenario. */
export function uprisingHook(x: HookCtx): HookStep | null {
  const { s, content, inst } = x;
  const U = content.politics.uprising;
  const rec = uprisingRecord(s, content, inst);

  // The player's answers this cycle (repression is noted when the mission resolves).
  let m = rec.mobilization;
  if (playerDid(s, ['negotiate', 'persuade'], (k) => dialoguePartner(s, content, k)))
    m -= U.dialogue;
  if (s.politics.snapPending && !rec.marks.includes('election')) {
    m *= 1 - U.election;
    mark(x, rec, 'election', null);
  }

  // Mobilization from unrest pressure, with the organizers as multipliers.
  const M = U.mobilization;
  m += M.gain * (s.derived.up - M.pivot) * organizerMultiplier(s, content) - M.decay;
  if (s.nation.econ.inflation > U.priceShock.inflationAbove) m += U.priceShock.add;
  m += U.policeViolence * (getFlag(s.flags, 'police_violence')?.strength ?? 0);
  rec.mobilization = round2(clamp(m, 0, M.max));

  // Elite defections.
  rec.eliteSplit = eliteSplitOf(s, content);
  if (rec.eliteSplit >= U.tipping.elite) mark(x, rec, 'elite', 'elites_defect');

  // Economic paralysis: the general strike, and what it costs.
  const P = U.paralysis;
  let unions = 0;
  for (const id of (Object.keys(s.factions) as FactionId[]).sort())
    if (s.factions[id]?.kind === 'unions') unions = Math.max(unions, s.tension[id]?.value ?? 0);
  if (rec.mobilization >= P.from)
    rec.paralysis += (rec.mobilization / 100) * P.rate * (1 + (P.unionBoost * unions) / 100);
  else rec.paralysis -= P.recovery;
  rec.paralysis = round3(clamp(rec.paralysis, 0, 1));
  if (rec.paralysis > 0)
    s.nation.econ.gdpGrowth = round2(s.nation.econ.gdpGrowth - rec.paralysis * P.gdpPerCycle);
  if (rec.paralysis >= U.tipping.paralysis) mark(x, rec, 'paralysis', 'economy_paralysed');
  if (rec.armyRefused) mark(x, rec, 'army', null);

  rec.index = round3((rec.mobilization / 100) * rec.eliteSplit * rec.paralysis);
  rec.ripe = rec.index >= U.resignAt;

  // Tipping, a cycle after its warning: the order to clear the streets goes out.
  if (inst.state === 'Tipping' && rec.ripe && s.tick > inst.stateSince) return clearStreets(x, rec);
  return null;
}
