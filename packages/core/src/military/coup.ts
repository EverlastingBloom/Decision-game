/**
 * The coup state machine's code hooks (section 12, M10 slice 3).
 *
 * The scenario framework (section 15) runs the military_coup scenario: its states, heralds,
 * tripwires, outs, and the telegraph rule. Two states hand over to code here:
 *
 * - **coupPlot** (PlotForming, Recruiting, DecisionPoint): each cycle the plot may be found
 *   (chance by the counterintelligence level), a successful investigation adds evidence, and in
 *   Recruiting the plotter tries to turn each branch (discontent, ambition, the branch's
 *   loyalty, commissars; the presidential guard is hard to turn). A plotter who no longer serves
 *   ends the plot.
 * - **coupExecution**: three sub-rounds, each contesting the palace, the broadcast station, the
 *   airport, and parliament. Each site is a check on R = rebel Power / loyal Power there (the
 *   section 12 Power model and war odds). The crowd backs the side legitimacy favours, and the
 *   other side must fire on civilians (the orders-refused check). Foreign recognition, the
 *   player's last-minute moves, and the plotters' surprise modify the sides. The sites held at
 *   the end decide: Success, Failure, Civil War, or a Negotiated exit.
 *
 * `refusalChance` is the orders-refused check: loyalty, morale, and legitimacy decide whether
 * units obey an order to fire on a crowd. It also applies to politically driven missions into
 * restless regions. Pure and deterministic: draws come from forks of the `military` stream.
 */
import type { ContentBundle, CoupSite } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { getFlag, plantFlag } from '../flags';
import { fileReport } from '../info';
import { clamp, detExp } from '../math';
import { rngStream, type RngStream } from '../rng';
import type { ActorId, BranchId, NationId, OfficeId, SourceId } from '../state/ids';
import type {
  Branch,
  CoupRecord,
  CoupRound,
  ProbabilityTerm,
  ScenarioInstance,
  WorldState,
} from '../state/types';
import { GUARD_BRANCH, repressionWillingness } from './institution';
import { forcePower, warOdds } from './operations';

export const COUP_SITE_IDS: readonly CoupSite[] = ['palace', 'broadcast', 'airport', 'parliament'];

/** Two decimals, no -0 (saves have no -0). */
const round2 = (x: number): number => Math.round(x * 100) / 100 + 0;
const round3 = (x: number): number => Math.round(x * 1000) / 1000 + 0;

/** What a hook needs: the world, the scenario instance, and where events go. */
export interface HookCtx {
  s: WorldState;
  content: ContentBundle;
  emitter: Emitter | null;
  cause: GameEvent | null;
  inst: ScenarioInstance;
}

/** A hook's verdict: move the scenario (null: stay and let the content transitions try). */
export interface HookStep {
  to: string;
  p: number;
  breakdown: ProbabilityTerm[];
}

// ---------------------------------------------------------------------------------------------
// The orders-refused check
// ---------------------------------------------------------------------------------------------

export interface RefusalInputs {
  /** The unit's loyalty to whoever gives the order, 0..100. */
  loyalty: number;
  morale: number;
  /** The order-giver's legitimacy, 0..100. */
  legitimacy: number;
  /** The doctrine's willingness to repress, 0..1. */
  repression: number;
}

/**
 * The chance a unit refuses to fire on civilians: a logistic in loyalty, morale, legitimacy,
 * and doctrine. Lower legitimacy or lower morale always means more refusals (section 12 test 4).
 */
export function refusalChance(content: ContentBundle, x: RefusalInputs): number {
  const R = content.military.coup.ordersRefused;
  const z =
    R.base -
    (clamp(x.loyalty, 0, 100) - 50) * R.perLoyalty -
    (clamp(x.morale, 0, 100) - 50) * R.perMorale -
    (clamp(x.legitimacy, 0, 100) - 50) * R.perLegitimacy -
    clamp(x.repression, 0, 1) * R.perRepression;
  return 1 / (1 + detExp(-z));
}

/** The largest branch of a set (by size; ties by id), the one whose men face the crowd. */
function frontBranch(s: WorldState, ids: readonly BranchId[]): Branch | null {
  let best: Branch | null = null;
  for (const id of [...ids].sort()) {
    const b = s.nation.military.branches[id];
    if (b && (!best || b.size > best.size)) best = b;
  }
  return best;
}

/**
 * A politically driven mission into a region whose unrest means firing on civilians: does the
 * branch refuse? Null when the check does not apply.
 */
export function missionRefusal(
  s: WorldState,
  content: ContentBundle,
  branch: BranchId,
  political: boolean,
  regionUnrest: number | null,
  seq: number,
): { p: number; refused: boolean } | null {
  const R = content.military.coup.ordersRefused;
  if (!political || regionUnrest === null || regionUnrest < R.civilianUnrest) return null;
  const b = s.nation.military.branches[branch];
  if (!b) return null;
  const p = refusalChance(content, {
    loyalty: b.loyalty['player'] ?? 50,
    morale: b.morale,
    legitimacy: s.derived.legitimacy,
    repression: repressionWillingness(s, content),
  });
  const refused = rngStream(s.rng, 'military').fork(`refuse:${seq}`).next() < p;
  return { p: round3(p), refused };
}

/** A refusal humiliates the command: plant `military_humiliation` (read by the coup and drivers). */
export function noteRefusal(s: WorldState, content: ContentBundle): void {
  plantFlag(
    s.flags,
    {
      key: 'military_humiliation',
      subjects: [s.nation.id],
      strength: content.military.coup.ordersRefused.humiliation,
      visible: true,
      ttl: 10,
      halfLife: null,
      source: null,
    },
    s.tick,
    content.tunables.flags.replantGain,
  );
}

// ---------------------------------------------------------------------------------------------
// The record, power, and the plot
// ---------------------------------------------------------------------------------------------

/** The record for this instance (a fresh one replaces a finished coup's). */
export function coupRecord(s: WorldState, inst: ScenarioInstance): CoupRecord {
  const mil = s.nation.military;
  if (mil.coup && mil.coup.scenario === inst.id) return mil.coup;
  mil.coup = {
    scenario: inst.id,
    plotter: (inst.roles['plotter'] ?? '') as ActorId,
    recruited: [],
    rebelShare: 0,
    detectedTick: null,
    evidence: 0,
    rounds: [],
    result: null,
  };
  return mil.coup;
}

/** A branch's Power at home under a commander of the given skill (section 12). */
export function branchPower(
  content: ContentBundle,
  b: Branch | undefined,
  cmdSkill: number,
): number {
  if (!b) return 0;
  return forcePower(content, {
    size: b.size,
    quality: b.quality,
    readiness: b.readiness,
    equipment: b.equipment,
    morale: b.morale,
    logistics: content.military.power.logistics.home,
    intelAdv: 0,
    terrain: 1,
    cmdSkill,
  });
}

/** Share of all branch Power on the plotter's side (commanders' skill left out). */
export function rebelShareOf(s: WorldState, content: ContentBundle, recruited: BranchId[]): number {
  const mil = s.nation.military;
  let all = 0;
  let theirs = 0;
  for (const id of (Object.keys(mil.branches) as BranchId[]).sort()) {
    const p = branchPower(content, mil.branches[id], 50);
    all += p;
    if (recruited.includes(id)) theirs += p;
  }
  return all > 0 ? round3(theirs / all) : 0;
}

function serves(s: WorldState, id: ActorId): boolean {
  const a = s.actors[id];
  return (
    a !== undefined && a.alive && a.status === 'active' && s.nation.military.commanders.includes(id)
  );
}

const SUCCESS = new Set(['critical_success', 'success']);

/** Did the player land one of these verbs on this target this cycle? */
function playerDid(
  s: WorldState,
  verbs: readonly string[],
  target: (key: string) => boolean,
): boolean {
  return s.verbs.history.some(
    (v) =>
      v.tick === s.tick &&
      v.side === 'player' &&
      SUCCESS.has(v.tier) &&
      verbs.includes(v.verb) &&
      target(v.targetKey),
  );
}

/** The plot is found: evidence, a true report to the player, and lawful grounds to arrest. */
function detect(x: HookCtx, rec: CoupRecord, amount: number, r: RngStream, how: string): void {
  const { s, content } = x;
  const first = rec.detectedTick === null;
  rec.detectedTick ??= s.tick;
  rec.evidence = round2(clamp(rec.evidence + amount, 0, 100));
  const key = `coup_evidence:${rec.plotter}`;
  plantFlag(
    s.flags,
    {
      key,
      subjects: [rec.plotter],
      strength: rec.evidence / 100,
      visible: true,
      ttl: null,
      halfLife: null,
      source: null,
    },
    s.tick,
    content.tunables.flags.replantGain,
  );
  const f = getFlag(s.flags, key);
  if (f) f.strength = round2(rec.evidence / 100);
  const srcId = `source:${content.military.institution.coupProofing.reports.source}` as SourceId;
  const src = s.info.sources[srcId];
  const topic = content.info.topics.find((t) => t.id === 'plot');
  if (src && topic) {
    const rep = fileReport(s, content, src, topic, rec.plotter, true, false, null, r);
    if (x.emitter && x.cause)
      x.emitter.emitFollowUp(x.cause, 'IntelReported', {
        reportId: rep.id,
        topic: rep.claim.topic,
        subject: String(rep.claim.subject),
      });
  }
  if (x.emitter && x.cause)
    x.emitter.emitFollowUp(x.cause, 'CoupPlotDetected', {
      plotter: rec.plotter,
      state: x.inst.state,
      evidence: rec.evidence,
      first,
      how,
    });
}

/** The recruitment chance for one branch (section 12: units loyal to the plotter). */
export function recruitChance(
  s: WorldState,
  content: ContentBundle,
  plotter: ActorId,
  branch: Branch,
): number {
  const R = content.military.coup.recruitment;
  const mil = s.nation.military;
  const amb = s.actors[plotter]?.traits.ambition ?? 50;
  const p =
    R.base +
    (mil.officerCorps.discontent - 50) * R.perDiscontent +
    (amb - 50) * R.perAmbition -
    ((branch.loyalty['player'] ?? 50) - 50) * R.perLoyalty -
    mil.coupProofing.politicalCommissars * R.perCommissar;
  return clamp(p * (branch.id === GUARD_BRANCH ? R.guardFactor : 1), 0, 0.95);
}

/**
 * `coupPlot`: detection, investigation, and (in Recruiting) recruitment. Ends the plot when the
 * plotter no longer serves (purged, jailed, exiled).
 */
export function coupPlotHook(x: HookCtx): HookStep | null {
  const { s, content, inst } = x;
  const rec = coupRecord(s, inst);
  if (!serves(s, rec.plotter))
    return {
      to: 'Suppressed',
      p: 1,
      breakdown: [{ source: 'plotter no longer serves', value: 1 }],
    };
  const C = content.military.coup;
  const r = rngStream(s.rng, 'military').fork(`coup:${s.tick}|${inst.id}`);
  // An investigation of the plotter this cycle turns up evidence.
  if (playerDid(s, ['investigate'], (k) => k === `actor:${rec.plotter}`))
    detect(x, rec, C.investigateEvidence, r, 'investigate');
  // Counterintelligence may find it on its own.
  const pd = clamp(
    C.detection.base + s.nation.military.coupProofing.counterintel * C.detection.perCounterintel,
    0,
    1,
  );
  if (r.next() < pd) detect(x, rec, C.detection.evidence, r, 'counterintel');
  const mil = s.nation.military;
  if (inst.state === 'PlotForming') {
    // Back to plotting (a counter-recruitment worked): the turned units fall away.
    for (const id of rec.recruited) {
      const b = mil.branches[id];
      if (b) b.loyalty = without(b.loyalty, rec.plotter);
    }
    rec.recruited = [];
  }
  if (inst.state === 'Recruiting') {
    for (const id of (Object.keys(mil.branches) as BranchId[]).sort()) {
      const b = mil.branches[id];
      if (!b || rec.recruited.includes(id)) continue;
      if (r.next() < recruitChance(s, content, rec.plotter, b)) {
        rec.recruited.push(id);
        b.loyalty = {
          ...b.loyalty,
          [rec.plotter]: Math.max(b.loyalty[rec.plotter] ?? 0, C.recruitment.loyaltyGain),
        };
      }
    }
  }
  rec.recruited = rec.recruited.filter((id) => mil.branches[id] !== undefined);
  rec.rebelShare = rebelShareOf(s, content, rec.recruited);
  return null;
}

/** A copy of a record without one key (no dynamic delete). */
function without<V>(r: Record<string, V>, key: string): Record<string, V> {
  return Object.fromEntries(Object.entries(r).filter(([k]) => k !== key));
}

// ---------------------------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------------------------

/** The best serving commander's military skill other than the plotter (50 if none). */
function loyalCommandSkill(s: WorldState, plotter: ActorId): number {
  let best = -1;
  for (const id of [...s.nation.military.commanders].sort()) {
    if (id === plotter || !serves(s, id)) continue;
    best = Math.max(best, s.actors[id]?.skills.military ?? 0);
  }
  return best < 0 ? 50 : best;
}

function hegemonTrust(s: WorldState): number {
  for (const id of (Object.keys(s.world.nations) as NationId[]).sort()) {
    const n = s.world.nations[id];
    if (n?.archetype === 'hegemon') return n.relationToPlayer.trust;
  }
  return 50;
}

/** The plotter leaves the army for good (jailed or exiled), and the office they held. */
function removePlotter(s: WorldState, id: ActorId, status: 'jailed' | 'exiled'): OfficeId | null {
  const mil = s.nation.military;
  mil.commanders = mil.commanders.filter((c) => c !== id);
  const a = s.actors[id];
  if (!a) return null;
  let office: OfficeId | null = null;
  if (a.office !== null) {
    office = a.office;
    const o = s.institutions.offices[a.office];
    if (o && o.holder === id) o.holder = null;
    a.office = null;
  }
  a.status = status;
  if (!a.scars.includes(status)) a.scars.push(status);
  a.comeback = { defeatedTick: s.tick, method: status, stage: 'defeated', returnClock: null };
  return office;
}

/**
 * `coupExecution`: three sub-rounds at the key sites. Returns the outcome state and applies
 * what the result does to the army and the plotter.
 */
export function coupExecutionHook(x: HookCtx): HookStep {
  const { s, content, inst } = x;
  const rec = coupRecord(s, inst);
  const X = content.military.coup.execution;
  const mil = s.nation.military;
  if (!serves(s, rec.plotter))
    return {
      to: 'Suppressed',
      p: 1,
      breakdown: [{ source: 'plotter no longer serves', value: 1 }],
    };
  const r = rngStream(s.rng, 'military').fork(`exec:${s.tick}|${inst.id}`);
  const ids = (Object.keys(mil.branches) as BranchId[]).sort();
  const rebels = ids.filter((id) => rec.recruited.includes(id));
  const loyal = ids.filter((id) => !rec.recruited.includes(id));
  const plotSkill = s.actors[rec.plotter]?.skills.military ?? 50;
  const loyalSkill = loyalCommandSkill(s, rec.plotter);

  // The sides' standing multipliers: the crowd, foreign recognition, the player's last moves.
  const legit = s.derived.legitimacy;
  let lean = (legit - X.crowd.pivot) * X.crowd.perPoint;
  const calledOut = playerDid(s, ['declare'], (k) => k === 'public:public');
  if (calledOut) lean += X.callPublic;
  const talks = playerDid(s, ['negotiate', 'persuade'], (k) => k.startsWith('nation:'));
  const rallied = playerDid(s, ['mission'], (k) => k.startsWith('region:'));
  const foreign = clamp(
    1 + (hegemonTrust(s) - 50) * X.foreign.perPoint + (talks ? X.foreignHelp : 0),
    0.5,
    2,
  );
  const loyalMult = (lean > 0 ? 1 + lean : 1) * foreign * (rallied ? X.rally : 1);
  const rebelMult = lean < 0 ? 1 - lean : 1;
  // The side the crowd is against must fire on it.
  const firing: 'rebel' | 'loyal' | null = lean > 0 ? 'rebel' : lean < 0 ? 'loyal' : null;
  const repression = repressionWillingness(s, content);

  const holders: Record<CoupSite, 'rebel' | 'loyal'> = {
    palace: 'loyal',
    broadcast: 'loyal',
    airport: 'loyal',
    parliament: 'loyal',
  };
  const rounds: CoupRound[] = [];
  let lastR = 1;
  for (let round = 1; round <= X.rounds; round++) {
    let refused: 'rebel' | 'loyal' | null = null;
    if (firing) {
      const side = firing === 'rebel' ? rebels : loyal;
      const b = frontBranch(s, side);
      if (b) {
        const p = refusalChance(content, {
          loyalty:
            firing === 'rebel' ? (b.loyalty[rec.plotter] ?? 50) : (b.loyalty['player'] ?? 50),
          morale: b.morale,
          legitimacy: firing === 'rebel' ? 100 - legit : legit,
          repression,
        });
        if (r.next() < p) refused = firing;
      }
    }
    const rs =
      rebelMult * (round === 1 ? X.surprise : 1) * (refused === 'rebel' ? X.refusedStrength : 1);
    const ls = loyalMult * (refused === 'loyal' ? X.refusedStrength : 1);
    let rebTotal = 0;
    let loyTotal = 0;
    for (const site of COUP_SITE_IDS) {
      const w = X.sites[site];
      const weight = (id: BranchId, side: number): number => (id === GUARD_BRANCH ? w.guard : side);
      let reb = 0;
      for (const id of rebels)
        reb += branchPower(content, mil.branches[id], plotSkill) * weight(id, w.rebel);
      let loy = 0;
      for (const id of loyal)
        loy += branchPower(content, mil.branches[id], loyalSkill) * weight(id, w.loyal);
      reb *= rs;
      loy *= ls;
      rebTotal += reb;
      loyTotal += loy;
      const R = loy > 0 ? reb / loy : reb > 0 ? 1e6 : 1;
      const p = reb > 0 ? warOdds(content, R) : 0;
      const winner = r.next() < p ? 'rebel' : 'loyal';
      holders[site] = winner;
      rounds.push({
        round,
        site,
        rebel: round2(reb),
        loyal: round2(loy),
        p: round3(p),
        winner,
        refused,
      });
    }
    lastR = loyTotal > 0 ? rebTotal / loyTotal : 1e6;
  }
  rec.rounds = rounds;
  if (x.emitter && x.cause)
    for (const rd of rounds)
      x.emitter.emitFollowUp(x.cause, 'CoupRoundResolved', {
        round: rd.round,
        site: rd.site,
        p: rd.p,
        winner: rd.winner,
        refused: rd.refused,
      });

  const held = COUP_SITE_IDS.filter((k) => holders[k] === 'rebel').length;
  const [lo, hi] = X.civilWarBand;
  let to: string;
  let result: CoupRecord['result'];
  if (held >= 3 && holders.palace === 'rebel') [to, result] = ['SeizedPower', 'success'];
  else if (held <= 1) [to, result] = ['Suppressed', 'failure'];
  else if (lastR >= lo && lastR <= hi) [to, result] = ['CivilWar', 'civilWar'];
  else [to, result] = ['Negotiated', 'negotiated'];
  rec.result = result;

  // What the result does beyond the scenario's own onEnter effects.
  if (result === 'failure') {
    for (const id of rebels) {
      const b = mil.branches[id];
      if (!b) continue;
      b.morale = round2(clamp(b.morale + X.failure.morale, 0, 100));
      b.loyalty = without(b.loyalty, rec.plotter);
    }
    mil.officerCorps.cohesion = round2(
      clamp(mil.officerCorps.cohesion + X.failure.cohesion, 0, 100),
    );
    removePlotter(s, rec.plotter, 'jailed');
  } else if (result === 'negotiated') {
    const N = X.negotiated;
    const oc = mil.officerCorps;
    oc.politicization = round2(clamp(oc.politicization + N.politicization, 0, 100));
    mil.institution.perksExpected = round2(clamp(mil.institution.perksExpected + N.perks, 0, 100));
    s.player.capitals.military = round2(s.player.capitals.military * (1 - N.militaryCapital));
  } else if (result === 'civilWar') {
    // The rebel units leave with the plotter (half their strength stays out of the state's
    // forces); the plotter leads them from outside the law.
    for (const id of rebels) {
      const b = mil.branches[id];
      if (!b) continue;
      b.size = Math.round(b.size / 2);
      b.loyalty = without(b.loyalty, rec.plotter);
    }
    removePlotter(s, rec.plotter, 'exiled');
  }
  return {
    to,
    p: 1,
    breakdown: [
      { source: 'sites held by the rebels', value: held },
      { source: 'rebel to loyal Power, last round', value: round3(Math.min(lastR, 1e3)) },
      { source: 'crowd lean (+ backs the government)', value: round3(lean) },
    ],
  };
}

/** The scenario framework's hook table. */
export const SCENARIO_HOOKS: Record<'coupPlot' | 'coupExecution', (x: HookCtx) => HookStep | null> =
  {
    coupPlot: coupPlotHook,
    coupExecution: coupExecutionHook,
  };
