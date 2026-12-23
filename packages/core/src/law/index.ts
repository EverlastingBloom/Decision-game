/**
 * Lawmaking (section 10): bills drafted from clauses, judicial review, implementation fidelity,
 * the minister's report, and time-phased long-tail effects.
 *
 *   p_strike = clamp(0.01 constRisk (0.3 + 0.7 independence/100) + gap_court,bill * 0.002
 *                    - packedBonus, 0, 0.95)
 *   f = clamp(compliance' capacity' (1 - corruptionLeak) competence' clauseCompliance
 *             + enforcementBoost - lobbyDrag, 0, 1)
 *
 * Effective effect = nominal x f. Hidden effects are simulated but never previewed. Effects at
 * cycle 0 apply on enactment; later ones at the Briefing `at` cycles after. Persistent levers
 * (policy.*, sector.*, and the spending side of econ.deficit) are recorded on the bill so a
 * sunset or repeal can take them back. Deterministic: forks of the 'law' stream per bill.
 */
import type { ClauseDef, ContentBundle, EffectCurveDef } from '@mandate/content/schema';
import { plantFlag, retargetSubject } from '../flags';
import { clamp } from '../math';
import { evaluate, parseConditionCached } from '../plans/condition';
import { ideologyDistance } from '../politics/elections';
import { rngStream } from '../rng';
import type { BillId, OfficeId, SectorId } from '../state/ids';
import { brand } from '../state/ids';
import type { Bill, ClauseInstance, WorldState } from '../state/types';
import { readMetric, writeMetric } from '../telemetry';
import { evalExpr, parseExpr } from './expr';
import { billPosition, billRisk, clauseDef } from './clauses';
import { label } from '../text';

export * from './expr';
export * from './clauses';
export * from './amendments';

/** A law event, in the shape procedure and the engine emit (PolEvent-compatible). */
export type LawEvent =
  | { kind: 'JudicialRuling'; data: { billId: string; ruling: string; p: number } }
  | { kind: 'LawEnacted'; data: { billId: string; fidelity: number[]; reported: number[] } }
  | {
      kind: 'LawEffect';
      data: { billId: string; clause: string; metric: string; delta: number; hidden: boolean };
    };

function paramsOf(def: ClauseDef, inst: ClauseInstance): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of def.params) {
    const v = inst.params[p.name];
    out[p.name] = typeof v === 'number' ? v : p.default;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Drafting
// ---------------------------------------------------------------------------------------------

export interface DraftClause {
  def: string;
  params?: Record<string, number>;
  enforcementLevel?: ClauseInstance['enforcementLevel'];
  exemptions?: string[];
}

/** Validate and draft a bill from clauses (section 10 Draft). Returns the bill or an error. */
export function draftFromClauses(
  s: WorldState,
  content: ContentBundle,
  args: { clauses: DraftClause[]; title?: string; sunsetCycles?: number },
): Bill | string {
  if (args.clauses.length === 0) return 'a bill needs at least one clause';
  if (args.clauses.length > content.law.maxClauses)
    return `a bill carries at most ${content.law.maxClauses} clauses`;
  const insts: ClauseInstance[] = [];
  const tags = new Set<string>();
  for (const dc of args.clauses) {
    const def = clauseDef(content, dc.def);
    if (!def) return `unknown clause ${dc.def}`;
    const params: Record<string, number> = {};
    for (const p of def.params) {
      const v = dc.params?.[p.name] ?? p.default;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < p.min - 1e-9 || v > p.max + 1e-9)
        return `${def.id}.${p.name} must be in ${p.min}..${p.max}`;
      params[p.name] = Math.round(v / p.step) * p.step;
    }
    for (const k of Object.keys(dc.params ?? {}))
      if (!def.params.some((p) => p.name === k)) return `${def.id} has no parameter ${k}`;
    insts.push({
      def: def.id,
      params,
      exemptions: [...(dc.exemptions ?? [])].sort(),
      enforcementLevel: dc.enforcementLevel ?? 'standard',
    });
    for (const t of def.tags) tags.add(t);
  }
  const id = brand<BillId>(`bill:${s.politics.nextSeq}`);
  s.politics.nextSeq += 1;
  const first = clauseDef(content, insts[0]?.def ?? '');
  const bill: Bill = {
    id,
    title: args.title ?? (first ? label(`clause.${first.id}.title`) : id),
    sponsor: s.player.actorId,
    ministry: s.institutions.executive.headOfGovernment,
    clauses: insts,
    amendments: [],
    status: 'Draft',
    stageHistory: [{ status: 'Draft', tick: s.tick, event: null }],
    constitutionalRisk: billRisk(content, insts),
    publicSalience: clamp(10 * insts.length, 0, 100),
    tags: [...tags].sort(),
    riders: [],
    sunsetTick:
      args.sunsetCycles !== undefined && args.sunsetCycles > 0 ? s.tick + args.sunsetCycles : null,
    position: billPosition(content, insts),
    publicSupport: 0,
    tiedToConfidence: false,
    stageEnteredTick: s.tick,
    delayUntil: null,
    enactedTick: null,
    fidelity: [],
    reportedFidelity: [],
    appliedEffects: [],
    levers: {},
    ruling: null,
    budget: null,
    repeals: null,
    treaty: null,
  };
  s.laws.pipeline.push(bill);
  return bill;
}

// ---------------------------------------------------------------------------------------------
// Judicial review
// ---------------------------------------------------------------------------------------------

export function strikeProbability(s: WorldState, content: ContentBundle, b: Bill): number {
  const R = content.law.review;
  const courts = s.institutions.courts;
  const gap = b.position ? ideologyDistance(R.courtIdeology, b.position) : 0;
  const p =
    0.01 * b.constitutionalRisk * (0.3 + (0.7 * courts.independence) / 100) +
    gap * R.gapWeight -
    (courts.packed ? R.packedBonus : 0);
  return clamp(p, 0, 0.95);
}

/** Does this bill go to the court at all? */
export function reviewable(s: WorldState, content: ContentBundle, b: Bill): boolean {
  const kind = s.institutions.courts.judicialReview;
  if (kind === 'none') return false;
  return b.constitutionalRisk >= content.law.review.minRisk[kind];
}

/** Rule on a bill: upheld, narrowed (riskiest clause removed), or struck. Seeded per bill. */
export function reviewBill(
  s: WorldState,
  content: ContentBundle,
  b: Bill,
): { ruling: 'upheld' | 'narrowed' | 'struck'; p: number } {
  const p = strikeProbability(s, content, b);
  const fork = rngStream(s.rng, 'law').fork(`review|${b.id}|${s.tick}`);
  const r = fork.next();
  if (r >= p) return { ruling: 'upheld', p };
  if (b.clauses.length > 1 && fork.next() < content.law.review.narrowShare) {
    const riskiest = [...b.clauses.keys()].sort(
      (i, j) =>
        (clauseDef(content, b.clauses[j]?.def ?? '')?.constitutionalRisk ?? 0) -
          (clauseDef(content, b.clauses[i]?.def ?? '')?.constitutionalRisk ?? 0) || i - j,
    )[0];
    if (riskiest !== undefined) b.clauses = b.clauses.filter((_, i) => i !== riskiest);
    b.constitutionalRisk = billRisk(content, b.clauses);
    return { ruling: 'narrowed', p };
  }
  // M10 slice 6c: a struck law is a public clash with the court (constitutional_crisis reads it).
  const F = content.law.review.struckFlag;
  plantFlag(
    s.flags,
    {
      key: 'court_struck',
      subjects: [],
      strength: F.strength,
      visible: true,
      ttl: null,
      halfLife: F.halfLife,
      source: null,
    },
    s.tick,
    content.tunables.flags.replantGain,
  );
  return { ruling: 'struck', p };
}

// ---------------------------------------------------------------------------------------------
// Implementation fidelity
// ---------------------------------------------------------------------------------------------

export interface FidelityBreakdown {
  f: number;
  reported: number;
  terms: { source: string; value: number }[];
}

const SECTORS: readonly string[] = [
  'agriculture',
  'industry',
  'energy',
  'tech',
  'finance',
  'services',
  'public',
];

export function clauseFidelity(
  s: WorldState,
  content: ContentBundle,
  b: Bill,
  inst: ClauseInstance,
): FidelityBreakdown {
  const F = content.law.fidelity;
  const def = clauseDef(content, inst.def);
  const bur = s.institutions.bureaucracy;
  const office = s.institutions.offices[b.ministry as OfficeId];
  const minister = office?.holder ? s.actors[office.holder] : s.actors[s.player.actorId];
  const compliance = Math.min(1.2, bur.compliance / F.referenceCompliance);
  const capacity = Math.min(1.2, bur.capacity / F.referenceCapacity);
  const competence = Math.min(1.2, (minister?.traits.competence ?? 50) / F.referenceCompetence);
  const leak = (s.nation.society.corruption / 100) * F.corruptionWeight;
  const losers = (def?.losers ?? []).filter((l) => SECTORS.includes(l));
  const drag =
    losers.length === 0
      ? 0
      : (losers.reduce((n, l) => n + (s.nation.econ.sectors[l as SectorId]?.lobbyPower ?? 0), 0) /
          losers.length /
          100) *
        F.lobbyWeight;
  const boost = F.enforcementBoost[inst.enforcementLevel];
  const base = compliance * capacity * (1 - leak) * competence * (def?.enforcement.compliance ?? 1);
  const carve = inst.exemptions.length * content.law.amendments.carveFidelity;
  const f = Math.round(clamp(base + boost - drag - carve, 0, 1) * 1000) / 1000;
  const honesty = minister?.traits.honesty ?? 50;
  const overstate =
    honesty < F.honestyBelow ? (F.maxOverstate * (F.honestyBelow - honesty)) / F.honestyBelow : 0;
  const reported = Math.round(clamp(f + overstate, 0, 1) * 100) / 100;
  return {
    f,
    reported,
    terms: [
      { source: 'compliance', value: compliance },
      { source: 'capacity', value: capacity },
      { source: 'corruptionLeak', value: -leak },
      { source: 'ministerCompetence', value: competence },
      { source: 'enforcement', value: boost },
      { source: 'lobbyDrag', value: -drag },
      { source: 'exemptions', value: -carve },
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------------------------

function blocShare(s: WorldState, bloc: 'rural' | 'urban'): number {
  const total = s.politics.blocs.reduce((n, b) => n + b.size, 0);
  if (total <= 0) return 0.5;
  const rural = s.politics.blocs.reduce((n, b) => n + b.size * b.rural, 0) / total;
  return bloc === 'rural' ? rural : 1 - rural;
}

function clampMetric(content: ContentBundle, path: string, v: number): number {
  const r = content.economy.ranges[path];
  return r ? clamp(v, r[0], r[1]) : v;
}

function bumpLever(
  s: WorldState,
  content: ContentBundle,
  b: Bill,
  lever: string,
  delta: number,
): number {
  const P = s.nation.econ.policy as unknown as Record<string, number>;
  const ranges = content.economy.policyRanges as Record<string, readonly [number, number]>;
  const range = ranges[lever] ?? null;
  const cur = P[lever];
  if (typeof cur !== 'number') throw new Error(`unknown policy lever ${lever}`);
  const next = range ? clamp(cur + delta, range[0], range[1]) : cur + delta;
  const applied = next - cur;
  P[lever] = next;
  const key = `policy.${lever}`;
  b.levers[key] = Math.round(((b.levers[key] ?? 0) + applied) * 1e6) / 1e6;
  return applied;
}

/**
 * Apply one effect's metric delta (already scaled by fidelity). Returns the change actually
 * made (after clamps). Unknown metrics throw: the content linter keeps them out.
 */
export function applyMetricDelta(
  s: WorldState,
  content: ContentBundle,
  b: Bill,
  e: EffectCurveDef,
  delta: number,
): number {
  const metric = e.metric ?? '';
  const parts = metric.split('.');
  if (parts[0] === 'policy') return bumpLever(s, content, b, parts[1] ?? '', delta);
  if (parts[0] === 'sector') {
    const sec = s.nation.econ.sectors[(parts[1] ?? '') as SectorId] as
      | (Record<string, number> & object)
      | undefined;
    const field = parts[2] ?? '';
    if (!sec || typeof sec[field] !== 'number') throw new Error(`unknown sector metric ${metric}`);
    const range: readonly [number, number] =
      field === 'subsidy' ? content.economy.policyRanges.subsidy : [0, 80];
    const cur = sec[field] as number;
    const next = clamp(cur + delta, range[0], range[1]);
    sec[field] = next;
    b.levers[metric] = Math.round(((b.levers[metric] ?? 0) + (next - cur)) * 1e6) / 1e6;
    return next - cur;
  }
  if (parts[0] === 'society' && parts[1] === 'regions') {
    const which = parts[2];
    const field = parts[3] as 'unrest' | 'separatism';
    let total = 0;
    for (const rid of Object.keys(s.nation.society.regions).sort()) {
      const r = s.nation.society.regions[rid as keyof typeof s.nation.society.regions];
      if (!r) continue;
      if (which === 'rural' && !r.rural) continue;
      if (which === 'urban' && r.rural) continue;
      const before = r[field];
      r[field] = clamp(before + delta, 0, 100);
      total += r[field] - before;
    }
    return total;
  }
  const scaled = e.bloc ? delta * blocShare(s, e.bloc) : delta;
  const before = readMetric(s, metric);
  writeMetric(s, metric, clampMetric(content, metric, before + scaled));
  const applied = readMetric(s, metric) - before;
  // A deficit change lasts: the spending lever moves with it.
  if (metric === 'econ.deficit') bumpLever(s, content, b, 'spendingPct', scaled);
  return applied;
}

function conditionsHold(s: WorldState, e: EffectCurveDef): boolean {
  const env = { state: s, events: [], plan: null };
  if (e.requires && !evaluate(parseConditionCached(e.requires), env)) return false;
  if (e.if && !evaluate(parseConditionCached(e.if), env)) return false;
  return true;
}

/** Apply every effect of an enacted law that falls due this tick. */
export function applyDueEffects(s: WorldState, content: ContentBundle, b: Bill): LawEvent[] {
  const events: LawEvent[] = [];
  if (b.enactedTick === null) return events;
  const age = s.tick - b.enactedTick;
  b.clauses.forEach((inst, ci) => {
    const def = clauseDef(content, inst.def);
    if (!def) return;
    const vars = paramsOf(def, inst);
    const f = b.fidelity[ci] ?? 1;
    def.effects.forEach((e, ei) => {
      const key = `${ci}:${ei}`;
      if (e.at > age || b.appliedEffects.includes(key)) return;
      b.appliedEffects.push(key);
      if (!conditionsHold(s, e)) return;
      if (e.chance !== undefined) {
        const r = rngStream(s.rng, 'law').fork(`effect|${b.id}|${key}`).next();
        if (r >= e.chance) return;
      }
      if (e.metric && e.delta) {
        const nominal = evalExpr(parseExpr(e.delta), vars);
        const applied = applyMetricDelta(s, content, b, e, nominal * f);
        events.push({
          kind: 'LawEffect',
          data: {
            billId: b.id,
            clause: def.id,
            metric: e.metric,
            delta: applied,
            hidden: e.hidden,
          },
        });
      }
      if (e.plantFlag)
        plantFlag(
          s.flags,
          {
            key: e.plantFlag.key,
            subjects: [b.id],
            strength: e.plantFlag.strength,
            visible: e.plantFlag.visible,
            ttl: null,
            halfLife: null,
            source: null,
          },
          s.tick,
          content.tunables.flags.replantGain,
        );
      if (e.startScenario) {
        // Scenarios arrive in M6; the request is recorded as a flag the framework will read.
        plantFlag(
          s.flags,
          {
            key: `scenario_request:${e.startScenario}`,
            subjects: [b.id],
            strength: 1,
            visible: false,
            ttl: null,
            halfLife: null,
            source: null,
          },
          s.tick,
          content.tunables.flags.replantGain,
        );
        events.push({
          kind: 'LawEffect',
          data: {
            billId: b.id,
            clause: def.id,
            metric: `scenario:${e.startScenario}`,
            delta: 0,
            hidden: true,
          },
        });
      }
    });
  });
  const total = b.clauses.reduce(
    (n, inst) => n + (clauseDef(content, inst.def)?.effects.length ?? 0),
    0,
  );
  if (b.status === 'Implementation' && b.appliedEffects.length >= total) b.status = 'LongTail';
  return events;
}

/** A bill passed review: fidelity is set, enforcement is funded, and cycle-0 effects apply. */
export function enactLaw(s: WorldState, content: ContentBundle, b: Bill): LawEvent[] {
  b.enactedTick = s.tick;
  const fid = b.clauses.map((inst) => clauseFidelity(s, content, b, inst));
  b.fidelity = fid.map((x) => x.f);
  b.reportedFidelity = fid.map((x) => x.reported);
  // Enforcement costs money.
  const cost = b.clauses.reduce((n, inst) => {
    const def = clauseDef(content, inst.def);
    return (
      n +
      (def ? def.enforcement.cost * content.law.fidelity.enforcementCost[inst.enforcementLevel] : 0)
    );
  }, 0);
  if (cost > 0) bumpLever(s, content, b, 'spendingPct', cost);
  // Pork riders bought votes; now they cost money.
  const pork = b.amendments.filter((a) => a.kind === 'pork' && a.status === 'accepted').length;
  if (pork > 0) bumpLever(s, content, b, 'spendingPct', pork * content.law.amendments.porkSpending);
  b.status = 'Implementation';
  b.stageHistory.push({ status: 'Implementation', tick: s.tick, event: null });
  const events: LawEvent[] = [
    {
      kind: 'LawEnacted',
      data: { billId: b.id, fidelity: [...b.fidelity], reported: [...b.reportedFidelity] },
    },
  ];
  return [...events, ...applyDueEffects(s, content, b)];
}

/** Briefing: refresh fidelity and reports, apply due effects, prune old killed bills. */
export function lawUpkeep(s: WorldState, content: ContentBundle): LawEvent[] {
  const events: LawEvent[] = [];
  for (const b of s.laws.enacted) {
    if (b.status !== 'Implementation' && b.status !== 'LongTail') continue;
    const fid = b.clauses.map((inst) => clauseFidelity(s, content, b, inst));
    b.fidelity = fid.map((x) => x.f);
    b.reportedFidelity = fid.map((x) => x.reported);
    events.push(...applyDueEffects(s, content, b));
  }
  const keep = (b: Bill): boolean =>
    b.status !== 'Killed' || s.tick - b.stageEnteredTick < content.law.killedRetention;
  for (const b of s.laws.pipeline) if (!keep(b)) retargetSubject(s.flags, b.id, null);
  s.laws.pipeline = s.laws.pipeline.filter(keep);
  return events;
}
