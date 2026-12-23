/**
 * Special bills (section 10): the annual budget, emergency decrees, sunsets, and repeal.
 *
 * Budget: every `everyCycles` cycles a budget bill with line items (spending, transfers, the tax
 * adjustment) is introduced automatically at the current levels. The finance minister's
 * revenue forecast is optimistic in proportion to their dishonesty (a hidden flag remembers
 * it). The player may change the lines before the debate. Enacted, it sets the levers; killed
 * or left to lapse, the content fallback applies (rollover by default, or shutdown, or a fall).
 * Decrees: with emergency powers in the constitution, clauses become law at once for
 * `duration` cycles, at a price in slide and institutional trust; courts still review them
 * when the constitution lists the court as a check. Sunset: a law past its sunset expires and
 * its persistent levers are taken back. Repeal is a bill; repealing a popular law is noticed.
 */
import { cohabitation } from '../politics/presidency';
import type { ContentBundle } from '@mandate/content/schema';
import { plantFlag } from '../flags';
import { clamp } from '../math';
import type { BillId, OfficeId, SectorId } from '../state/ids';
import { brand } from '../state/ids';
import type { Bill, Ideology, WorldState } from '../state/types';
import {
  draftFromClauses,
  enactLaw,
  reviewable,
  reviewBill,
  type DraftClause,
  type LawEvent,
} from './index';
import { label } from '../text';

const AXES: readonly (keyof Ideology)[] = ['economic', 'social', 'national', 'authority'];

export interface BudgetLines {
  spendingPct: number;
  transfersPct: number;
  taxAdjust: number;
}

function plant(
  s: WorldState,
  content: ContentBundle,
  key: string,
  subjects: string[],
  strength: number,
  visible: boolean,
): void {
  plantFlag(
    s.flags,
    {
      key,
      subjects: subjects as never,
      strength,
      visible,
      ttl: null,
      halfLife: null,
      source: null,
    },
    s.tick,
    content.tunables.flags.replantGain,
  );
}

function blankBill(s: WorldState, title: string, tags: string[], position: Ideology | null): Bill {
  const id = brand<BillId>(`bill:${s.politics.nextSeq}`);
  s.politics.nextSeq += 1;
  return {
    id,
    title,
    sponsor: s.player.actorId,
    ministry: s.institutions.executive.headOfGovernment,
    clauses: [],
    amendments: [],
    status: 'Draft',
    stageHistory: [{ status: 'Draft', tick: s.tick, event: null }],
    constitutionalRisk: 0,
    publicSalience: 0,
    tags,
    riders: [],
    sunsetTick: null,
    position,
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
}

// ---------------------------------------------------------------------------------------------
// Levers
// ---------------------------------------------------------------------------------------------

/** Take back a law's persistent lever changes (sunset, repeal). */
export function revertLevers(s: WorldState, content: ContentBundle, b: Bill): void {
  const P = s.nation.econ.policy as unknown as Record<string, number>;
  const ranges = content.economy.policyRanges as Record<string, readonly [number, number]>;
  for (const key of Object.keys(b.levers).sort()) {
    const v = b.levers[key] ?? 0;
    const parts = key.split('.');
    if (parts[0] === 'policy') {
      const lever = parts[1] ?? '';
      const cur = P[lever];
      const r = ranges[lever];
      if (typeof cur === 'number') P[lever] = r ? clamp(cur - v, r[0], r[1]) : cur - v;
    } else if (parts[0] === 'sector') {
      const sec = s.nation.econ.sectors[(parts[1] ?? '') as SectorId] as unknown as
        | Record<string, number>
        | undefined;
      const field = parts[2] ?? '';
      const cur = sec?.[field];
      if (sec && typeof cur === 'number') {
        const r = field === 'subsidy' ? content.economy.policyRanges.subsidy : ([0, 80] as const);
        sec[field] = clamp(cur - v, r[0], r[1]);
      }
    }
  }
  b.levers = {};
}

// ---------------------------------------------------------------------------------------------
// Budget
// ---------------------------------------------------------------------------------------------

function currentLines(s: WorldState): BudgetLines {
  const P = s.nation.econ.policy;
  return { spendingPct: P.spendingPct, transfersPct: P.transfersPct, taxAdjust: P.taxAdjust };
}

/** The bill's position: the government's policy, leaning left with more spending and taxes. */
function budgetPosition(s: WorldState, content: ContentBundle, lines: BudgetLines): Ideology {
  const base = currentLines(s);
  const lean =
    content.law.budget.lean *
    (lines.spendingPct -
      base.spendingPct +
      (lines.transfersPct - base.transfersPct) +
      (lines.taxAdjust - base.taxAdjust));
  const out = { ...s.coalitionSys.policy };
  out.economic = clamp(out.economic - lean, -100, 100);
  for (const a of AXES) out[a] = Math.round(out[a] * 10) / 10 + 0; // no -0
  return out;
}

/** Introduce this year's budget at current levels, with the finance minister's forecast. */
export function introduceBudget(s: WorldState, content: ContentBundle): Bill {
  const B = content.law.budget;
  const lines = currentLines(s);
  const fin = s.institutions.offices[brand<OfficeId>(`office:${B.financeOffice}`)];
  const minister = fin?.holder ? s.actors[fin.holder] : undefined;
  const honesty = minister?.traits.honesty ?? 60;
  const optimism =
    honesty < B.honestyBelow ? (B.maxOptimism * (B.honestyBelow - honesty)) / B.honestyBelow : 0;
  const b = blankBill(s, label('bill.budget'), ['budget'], budgetPosition(s, content, lines));
  b.ministry = fin ? brand<OfficeId>(`office:${B.financeOffice}`) : b.ministry;
  b.budget = {
    ...lines,
    trueRevenue: Math.round(s.nation.econ.revenue * 100) / 100,
    forecastRevenue: Math.round(s.nation.econ.revenue * (1 + optimism) * 100) / 100,
    settled: false,
  };
  b.status = 'Introduced';
  b.stageHistory.push({ status: 'Introduced', tick: s.tick, event: null });
  s.laws.pipeline.push(b);
  if (optimism > 0)
    plant(s, content, 'optimistic_forecast', [b.id], clamp(optimism * 5, 0.1, 1), false);
  return b;
}

/** The player rewrites budget lines before the debate. Returns an error message or null. */
export function setBudgetLines(
  s: WorldState,
  content: ContentBundle,
  billId: BillId,
  lines: Partial<BudgetLines>,
): string | null {
  const b = s.laws.pipeline.find((x) => x.id === billId);
  if (!b?.budget) return `no budget bill ${billId}`;
  if (!['Draft', 'Introduced', 'Committee'].includes(b.status))
    return 'the budget is already in debate';
  const R = content.economy.policyRanges;
  const next = { ...b.budget };
  for (const k of ['spendingPct', 'transfersPct', 'taxAdjust'] as const) {
    const v = lines[k];
    if (v === undefined) continue;
    if (!Number.isFinite(v)) return `${k} must be a number`;
    next[k] = clamp(v, R[k][0], R[k][1]);
  }
  b.budget = next;
  b.position = budgetPosition(s, content, next);
  return null;
}

function budgetFallback(s: WorldState, content: ContentBundle, b: Bill): LawEvent[] {
  const B = content.law.budget;
  if (!b.budget || b.budget.settled) return [];
  b.budget.settled = true;
  plant(s, content, 'budget_failed', [s.player.actorId], 0.7, true);
  s.nation.society.approval = clamp(s.nation.society.approval + B.failedApproval, 0, 100);
  if (B.fallback === 'shutdown') {
    const P = s.nation.econ.policy;
    P.spendingPct = clamp(
      P.spendingPct - B.shutdownCut,
      ...content.economy.policyRanges.spendingPct,
    );
    s.nation.society.approval = clamp(s.nation.society.approval + B.shutdownApproval, 0, 100);
  } else if (B.fallback === 'fall') {
    s.politics.snapPending = true;
  }
  return [
    {
      kind: 'LawEffect',
      data: {
        billId: b.id,
        clause: 'budget',
        metric: `fallback:${B.fallback}`,
        delta: 0,
        hidden: false,
      },
    },
  ];
}

/** Briefing: a new budget every year; a failed or lapsed one falls back. */
export function budgetUpkeep(s: WorldState, content: ContentBundle): LawEvent[] {
  const B = content.law.budget;
  const events: LawEvent[] = [];
  for (const b of s.laws.pipeline) {
    if (!b.budget || b.budget.settled) continue;
    const born = b.stageHistory[0]?.tick ?? s.tick;
    const lapsed = b.status !== 'Killed' && s.tick - born >= B.everyCycles;
    if (lapsed) {
      b.status = 'Killed';
      b.stageEnteredTick = s.tick;
      b.stageHistory.push({ status: 'Killed', tick: s.tick, event: null });
    }
    if (b.status === 'Killed') events.push(...budgetFallback(s, content, b));
  }
  if (
    s.tick > 1 &&
    s.tick % B.everyCycles === 0 &&
    !s.laws.pipeline.some((b) => b.budget && !b.budget.settled)
  )
    introduceBudget(s, content);
  return events;
}

/** On enactment: the budget sets the levers (not taken back later: it is next year's baseline). */
export function enactBudget(s: WorldState, b: Bill): void {
  if (!b.budget) return;
  const P = s.nation.econ.policy;
  P.spendingPct = b.budget.spendingPct;
  P.transfersPct = b.budget.transfersPct;
  P.taxAdjust = b.budget.taxAdjust;
  b.budget.settled = true;
}

// ---------------------------------------------------------------------------------------------
// Emergency decrees
// ---------------------------------------------------------------------------------------------

/** Rule by decree: law now, for the constitution's duration, at a price. */
export function decree(
  s: WorldState,
  content: ContentBundle,
  args: { clauses: DraftClause[]; title?: string },
): { bill: Bill; events: LawEvent[] } | string {
  const E = s.constitution.emergencyPowers;
  // M10 slice 6b: a presidential executive rules by executive order instead (shorter, cheaper);
  // a dual executive's decree is the president's, refused to you in cohabitation.
  const order =
    !E.enabled &&
    s.constitution.regime === 'presidential' &&
    s.constitution.headOfState.powers.includes('decree');
  if (!E.enabled && !order) return 'the constitution grants no emergency powers';
  if (cohabitation(s)) return 'the president, in cohabitation, will not sign your decree';
  const X = content.law.executiveOrders;
  const D = order
    ? { ...content.law.decrees, slide: X.slide, trustCost: X.trustCost }
    : content.law.decrees;
  const b = draftFromClauses(s, content, {
    clauses: args.clauses,
    ...(args.title !== undefined ? { title: args.title } : {}),
    sunsetCycles: Math.max(1, order ? X.duration : E.duration),
  });
  if (typeof b === 'string') return b;
  b.tags = [...new Set([...b.tags, 'decree'])].sort();
  s.player.slide = clamp(s.player.slide + D.slide, 0, 100);
  s.nation.society.institutionalTrust = clamp(
    s.nation.society.institutionalTrust - D.trustCost,
    0,
    100,
  );
  plant(s, content, 'emergency_powers', [s.player.actorId], D.flagStrength, true);
  const events: LawEvent[] = [];
  if (E.checks.includes('court') && reviewable(s, content, b)) {
    const { ruling, p } = reviewBill(s, content, b);
    b.ruling = ruling;
    events.push({ kind: 'JudicialRuling', data: { billId: b.id, ruling, p } });
    if (ruling === 'struck') {
      b.status = 'Killed';
      b.stageEnteredTick = s.tick;
      b.stageHistory.push({ status: 'Killed', tick: s.tick, event: null });
      return { bill: b, events };
    }
  }
  s.laws.pipeline = s.laws.pipeline.filter((x) => x.id !== b.id);
  b.status = 'Enacted';
  b.stageHistory.push({ status: 'Enacted', tick: s.tick, event: null });
  s.laws.enacted.push(b);
  events.push(...enactLaw(s, content, b));
  return { bill: b, events };
}

// ---------------------------------------------------------------------------------------------
// Sunset and repeal
// ---------------------------------------------------------------------------------------------

/** Briefing: laws past their sunset expire and their levers come back. */
export function sunsetUpkeep(s: WorldState, content: ContentBundle): LawEvent[] {
  const events: LawEvent[] = [];
  for (const b of s.laws.enacted) {
    if (b.sunsetTick === null || s.tick < b.sunsetTick) continue;
    if (b.status !== 'Implementation' && b.status !== 'LongTail') continue;
    revertLevers(s, content, b);
    b.status = 'Sunset';
    b.stageHistory.push({ status: 'Sunset', tick: s.tick, event: null });
    events.push({
      kind: 'LawEffect',
      data: { billId: b.id, clause: 'sunset', metric: 'status:Sunset', delta: 0, hidden: false },
    });
  }
  return events;
}

/** Draft a bill that repeals an enacted law. Returns the bill or an error message. */
export function draftRepeal(s: WorldState, target: BillId): Bill | string {
  const law = s.laws.enacted.find((b) => b.id === target);
  if (!law) return `no law ${target} on the books`;
  if (law.status !== 'Implementation' && law.status !== 'LongTail')
    return `${target} is no longer in force`;
  if (s.laws.pipeline.some((b) => b.repeals === target))
    return `a repeal of ${target} is already drafted`;
  const pos = law.position;
  const position = pos
    ? {
        // '+ 0': mirroring a zero must not give -0 (saves have no -0).
        economic: -pos.economic + 0,
        social: -pos.social + 0,
        national: -pos.national + 0,
        authority: -pos.authority + 0,
      }
    : null;
  const b = blankBill(
    s,
    label('bill.repeal', { law: law.title }),
    ['repeal', ...law.tags],
    position,
  );
  b.repeals = target;
  s.laws.pipeline.push(b);
  return b;
}

/** On enactment of a repeal: the target is struck from the books and its levers come back. */
export function enactRepeal(s: WorldState, content: ContentBundle, b: Bill): void {
  if (!b.repeals) return;
  const law = s.laws.enacted.find((x) => x.id === b.repeals);
  if (!law) return;
  revertLevers(s, content, law);
  law.status = 'Repealed';
  law.stageHistory.push({ status: 'Repealed', tick: s.tick, event: null });
  if (law.publicSupport >= content.law.repealPopular)
    plant(s, content, 'repealed_popular_law', [s.player.actorId], 0.6, true);
}
