/**
 * Coalition contracts in motion (section 9): clauses from agreements, the compliance engine,
 * trust, the reaction ladder, secret side-deals and leaks, exit triggers, and partner exits.
 *
 * Runs in Aftermath (`coalitionUpkeep`). Every clause's test is a condition over state
 * (`coalition.policy.<axis>`, `coalition.holder.<office>`, ...). A failed test is a breach:
 * the beneficiary loses severity x 3 trust and gains grievance, which moves it up the ladder
 * (private complaint, public warning, ultimatum, boycott, resignation, exit). Proud leaders
 * skip a rung, timid ones stall at a warning. Calming verbs and time bring grievance down.
 * Pure and deterministic: partners and clauses in sorted order, leaks drawn from forks of the
 * 'coalition' stream keyed by tick and clause id.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { EventDataMap, GameEvent } from '../engine/events';
import { plantFlag } from '../flags';
import { clamp } from '../math';
import { evaluate } from '../plans/condition';
import { rngStream } from '../rng';
import type { ActorId, OfficeId, PartyId } from '../state/ids';
import type {
  Clause,
  ConditionAst,
  Ideology,
  LadderStep,
  NegotiationSession,
  Position,
  WorldState,
} from '../state/types';
import { LADDER_STEPS } from './state';

type Out = <K extends keyof EventDataMap>(
  kind: K,
  data: EventDataMap[K],
  actors: (ActorId | PartyId)[],
) => void;

function outFor(emitter: Emitter | null, cause: GameEvent | null): Out {
  return (kind, data, actors) => {
    if (!emitter) return;
    if (cause) emitter.emitFollowUp(cause, kind, data, { actors });
    else emitter.emit(kind, data, { actors });
  };
}

const AXES: readonly (keyof Ideology)[] = ['economic', 'social', 'national', 'authority'];

function cmp(
  path: string,
  op: '<' | '<=' | '>' | '>=' | '==',
  value: number | string,
): ConditionAst {
  return { op: 'cmp', path, cmp: op, value };
}

/** A copy of a record without one key (no dynamic delete). */
function without<K extends string, V>(rec: Record<K, V>, key: K): Record<K, V> {
  const out = {} as Record<K, V>;
  for (const k of Object.keys(rec) as K[]) if (k !== key) out[k] = rec[k];
  return out;
}

function partners(s: WorldState): PartyId[] {
  const c = s.coalition;
  return c ? c.members.filter((m) => m !== c.formateur).sort() : [];
}

// ---------------------------------------------------------------------------------------------
// Clauses from agreements
// ---------------------------------------------------------------------------------------------

/** Issues the player actually put to party p (offers, packages, adopted counters). */
function touched(ses: NegotiationSession, p: PartyId): Map<string, { secret: boolean }> {
  const out = new Map<string, { secret: boolean }>();
  const mark = (issue: string, secret: boolean): void => {
    const prev = out.get(issue);
    out.set(issue, { secret: (prev?.secret ?? false) || secret });
  };
  for (const m of ses.log) {
    if (m.by !== 'player') continue;
    if (m.t === 'Offer' && m.to === p) mark(m.issue, m.secret);
    if (m.t === 'Package' && (m.to === p || m.to === null))
      for (const i of m.items) mark(i.issue, m.secret && m.to === p);
  }
  // Adopted counters: the party's own position became the offer.
  const row = ses.positions[p] ?? {};
  for (const m of ses.log) {
    if (m.by !== p) continue;
    const items =
      m.t === 'Counter'
        ? [{ issue: m.issue, position: m.position }]
        : m.t === 'Package'
          ? m.items
          : [];
    for (const i of items) if (row[i.issue] === i.position) mark(i.issue, false);
  }
  return out;
}

function clauseTest(
  s: WorldState,
  content: ContentBundle,
  kind: string,
  subject: string,
  position: Position,
  p: PartyId,
): { test: ConditionAst; severity: number; text: string } | null {
  const C = content.coalition.clauses;
  switch (kind) {
    case 'policy': {
      if (typeof position !== 'number' || !AXES.includes(subject as keyof Ideology)) return null;
      const w = s.parties[p]?.salience[subject as keyof Ideology] ?? 0.5;
      return {
        test: {
          op: 'and',
          args: [
            cmp(`coalition.policy.${subject}`, '>=', position - C.tolerance),
            cmp(`coalition.policy.${subject}`, '<=', position + C.tolerance),
          ],
        },
        severity: clamp(Math.round(C.severityMin + w * (C.severityMax - C.severityMin)), 1, 10),
        text: `clause.policy.${subject}`,
      };
    }
    case 'portfolio':
      if (position !== p) return null;
      return {
        test: cmp(`coalition.holder.${subject.replace(/^office:/, '')}`, '==', p),
        severity: C.portfolioSeverity,
        text: 'clause.portfolio',
      };
    case 'appointment':
      if (typeof position !== 'string' || position === '') return null;
      return {
        test: cmp(`actor.${position}.office`, '==', subject),
        severity: C.portfolioSeverity,
        text: 'clause.appointment',
      };
    default:
      // Budget lines and pardons become clauses with the budget bill and pardons (M5 slice 7).
      return null;
  }
}

/** Turn what coalition partners agreed to in a session into clauses (non-partners: none). */
export function clausesFromAgreement(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  ses: NegotiationSession,
): Clause[] {
  const c = s.coalition;
  if (!c) return [];
  const out = outFor(emitter, null);
  const made: Clause[] = [];
  for (const p of [...ses.accepted].sort()) {
    if (!partners(s).includes(p)) continue;
    const issues = touched(ses, p);
    for (const issueId of [...issues.keys()].sort()) {
      const issue = ses.issues.find((i) => i.id === issueId);
      const pos = ses.positions[p]?.[issueId as never];
      if (!issue || pos === undefined) continue;
      const t = clauseTest(s, content, issue.kind, issue.subject, pos, p);
      if (!t) continue;
      const secret = issues.get(issueId)?.secret ?? false;
      const clause: Clause = {
        id: `cl:${s.coalitionSys.nextSeq++}`,
        kind: issue.kind === 'portfolio' ? 'portfolio' : secret ? 'secret' : 'policy',
        owner: p,
        text: t.text,
        test: t.test,
        deadline: s.tick + content.coalition.clauses.deadlineCycles,
        severity: t.severity,
        visible: !secret,
        parties: secret ? [c.formateur, p].sort() : [...c.members],
        createdTick: s.tick,
        status: 'active',
        breaches: 0,
      };
      c.clauses.push(clause);
      made.push(clause);
      out(
        'ClauseAgreed',
        {
          clause: clause.id,
          kind: clause.kind,
          owner: p,
          visible: clause.visible,
          deadline: clause.deadline,
        },
        secret ? [s.player.actorId] : [s.player.actorId, p],
      );
    }
    // Adaptation hook: once burned twice, a partner writes itself an exit clause.
    const A = content.coalition.adaptation;
    if (s.coalitionSys.playerBreaches >= A.breaches && !c.exitTriggers.some((x) => x.party === p))
      c.exitTriggers.push({
        party: p,
        when: cmp(`coalition.trust.${p}`, '<', A.exitTrust),
        reason: 'clause.exit',
      });
  }
  return made;
}

// ---------------------------------------------------------------------------------------------
// The reaction ladder
// ---------------------------------------------------------------------------------------------

function threshold(content: ContentBundle, step: LadderStep): number {
  return step === 'none' ? 0 : content.coalition.ladder.thresholds[step];
}

function leaderTraits(s: WorldState, p: PartyId): { ego: number; courage: number } {
  const leader = s.actors[s.parties[p]?.leader ?? ('' as ActorId)];
  return {
    ego: leader ? (leader.traits.vanity + leader.traits.ambition) / 2 : 0,
    courage: leader?.traits.courage ?? 50,
  };
}

/** The highest rung a partner's grievance reaches, after pride and timidity. */
function targetRung(s: WorldState, content: ContentBundle, p: PartyId, grievance: number): number {
  const L = content.coalition.ladder;
  let idx = 0;
  for (let i = 1; i < LADDER_STEPS.length; i++)
    if (grievance >= threshold(content, LADDER_STEPS[i] as LadderStep)) idx = i;
  const { ego, courage } = leaderTraits(s, p);
  if (idx > 0 && ego >= L.egoSkip) idx = Math.min(idx + 1, LADDER_STEPS.length - 1);
  if (courage < L.timidCourage) idx = Math.min(idx, LADDER_STEPS.indexOf('publicWarning'));
  return idx;
}

interface Ctx {
  s: WorldState;
  content: ContentBundle;
  out: Out;
}

function moveRung(x: Ctx, p: PartyId, to: number): void {
  const c = x.s.coalition;
  const l = c?.ladder[p];
  if (!c || !l) return;
  const from = LADDER_STEPS.indexOf(l.step);
  if (to === from) return;
  const step = LADDER_STEPS[to] as LadderStep;
  l.step = step;
  l.since = x.s.tick;
  l.deadline = step === 'ultimatum' ? x.s.tick + x.content.coalition.ladder.ultimatumCycles : null;
  x.out(
    'LadderMoved',
    { party: p, from: LADDER_STEPS[from] ?? 'none', to: step, grievance: l.grievance },
    [p],
  );
  if (to > from && step === 'resignation') resignMinisters(x, p);
  if (step === 'exit') partnerExit(x, p, 'ladder');
}

/** Add grievance (a breach or a leak) and jump straight to the rung it reaches. */
function aggrieve(x: Ctx, p: PartyId, amount: number): void {
  const l = x.s.coalition?.ladder[p];
  if (!l) return;
  l.grievance = clamp(l.grievance + amount, 0, 100);
  const to = targetRung(x.s, x.content, p, l.grievance);
  if (to > LADDER_STEPS.indexOf(l.step)) moveRung(x, p, to);
}

function lowerTrust(s: WorldState, p: PartyId, by: number): void {
  const c = s.coalition;
  if (c && c.trust[p] !== undefined)
    c.trust[p] = Math.round(clamp(c.trust[p] - by, 0, 100) * 100) / 100;
}

function resignMinisters(x: Ctx, p: PartyId): string[] {
  const s = x.s;
  const offices: string[] = [];
  for (const oid of (Object.keys(s.institutions.offices) as OfficeId[]).sort()) {
    const o = s.institutions.offices[oid];
    if (!o || o.institution !== 'executive' || o.holder === null) continue;
    if (oid === s.institutions.executive.headOfGovernment) continue;
    const holder = s.actors[o.holder];
    if (holder?.partyId !== p) continue;
    holder.office = null;
    o.holder = null;
    offices.push(oid);
    if (s.coalition) s.coalition.portfolios = without(s.coalition.portfolios, oid);
  }
  if (offices.length > 0) x.out('MinistersResigned', { party: p, offices }, [p]);
  return offices;
}

/** A partner leaves the government (verbs, scenarios, and tests call this). */
export function exitPartner(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
  p: PartyId,
  reason: string,
): void {
  partnerExit({ s, content, out: outFor(emitter, cause) }, p, reason);
}

/** Record a deliberate or forced breach of a clause now (tests, the Breach verb later). */
export function breachClause(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
  clauseId: string,
): boolean {
  const clause = s.coalition?.clauses.find((cl) => cl.id === clauseId);
  if (!clause || clause.status === 'breached' || clause.status === 'expired') return false;
  breach({ s, content, out: outFor(emitter, cause) }, clause);
  return true;
}

/** A partner leaves the government: seats, trust, ladder, clauses, and its ministers go with it. */
function partnerExit(x: Ctx, p: PartyId, reason: string): void {
  const s = x.s;
  const c = s.coalition;
  if (!c || !c.members.includes(p) || p === c.formateur) return;
  resignMinisters(x, p);
  c.members = c.members.filter((m) => m !== p);
  const party = s.parties[p];
  if (party) party.inGovernment = false;
  c.seats = c.members.reduce((n, m) => n + (s.parties[m]?.seats ?? 0), 0);
  c.trust = without(c.trust, p);
  c.ladder = without(c.ladder, p);
  c.clauses = c.clauses.filter((cl) => cl.owner !== p);
  for (const cl of c.clauses)
    if (cl.parties.includes(p)) cl.parties = cl.parties.filter((q) => q !== p);
  c.clauses = c.clauses.filter((cl) => cl.parties.length > 0);
  c.exitTriggers = c.exitTriggers.filter((t) => t.party !== p);
  c.history = [...c.history, { tick: s.tick, kind: 'left' as const, party: p, event: null }].slice(
    -20,
  );
  s.coalitionSys.stats.exits += 1;
  const majority = c.seats >= s.institutions.legislature.majority;
  x.out('CoalitionPartnerLeft', { party: p, reason, seatsLeft: c.seats, majority }, [p]);
  if (c.members.length <= 1) s.coalition = null;
}

// ---------------------------------------------------------------------------------------------
// Compliance
// ---------------------------------------------------------------------------------------------

function breach(x: Ctx, clause: Clause): void {
  const { s, content } = x;
  const C = content.coalition;
  clause.status = 'breached';
  clause.breaches += 1;
  const owner = clause.owner;
  if (owner === 'all') return;
  const before = s.coalition?.trust[owner] ?? 0;
  lowerTrust(s, owner, clause.severity * C.trust.breachPerSeverity);
  const after = s.coalition?.trust[owner] ?? 0;
  s.coalitionSys.playerBreaches += 1;
  s.coalitionSys.stats.breaches += 1;
  if (s.coalition)
    s.coalition.history = [
      ...s.coalition.history,
      { tick: s.tick, kind: 'breach' as const, party: owner, event: null },
    ].slice(-20);
  plantFlag(
    s.flags,
    {
      key: `broke_promise:${owner}`,
      subjects: [owner],
      strength: clamp(clause.severity / 10, 0.1, 1),
      visible: clause.visible,
      ttl: null,
      halfLife: null,
      source: null,
    },
    s.tick,
    content.tunables.flags.replantGain,
  );
  x.out(
    'ClauseBreached',
    {
      clause: clause.id,
      owner,
      responsible: s.coalition?.formateur ?? 'government',
      severity: clause.severity,
      trustBefore: before,
      trustAfter: after,
    },
    [s.player.actorId, owner],
  );
  aggrieve(x, owner, clause.severity * C.ladder.grievancePerSeverity);
}

/** Make a secret clause public: every partner left out of it loses trust (section 9 test 4). */
export function leakClause(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
  clauseId: string,
): string[] {
  const c = s.coalition;
  const clause = c?.clauses.find((cl) => cl.id === clauseId);
  if (!c || !clause || clause.visible) return [];
  const x: Ctx = { s, content, out: outFor(emitter, cause) };
  clause.visible = true;
  const excluded = partners(s).filter((p) => !clause.parties.includes(p));
  for (const p of excluded) lowerTrust(s, p, content.coalition.trust.leakExcluded);
  s.coalitionSys.stats.leaks += 1;
  c.history = [
    ...c.history,
    { tick: s.tick, kind: 'leak' as const, party: null, event: null },
  ].slice(-20);
  plantFlag(
    s.flags,
    {
      key: 'ScandalLeak',
      subjects: [s.player.actorId, ...clause.parties].sort(),
      strength: 0.7,
      visible: true,
      ttl: null,
      halfLife: null,
      source: null,
    },
    s.tick,
    content.tunables.flags.replantGain,
  );
  x.out('SecretClauseLeaked', { clause: clauseId, excluded }, [s.player.actorId, ...excluded]);
  for (const p of excluded) aggrieve(x, p, content.coalition.ladder.leakGrievance);
  return excluded;
}

const CALM_TIERS = new Set(['critical_success', 'success', 'partial']);

/** Aftermath: test clauses, leak secrets, move the ladder, honour exit clauses. */
export function coalitionUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const c0 = s.coalition;
  if (!c0) return;
  const C = content.coalition;
  const x: Ctx = { s, content, out: outFor(emitter, cause) };
  const env = { state: s, events: [], plan: null };

  // Retire old kept clauses.
  c0.clauses = c0.clauses.filter(
    (cl) => !(cl.status !== 'active' && s.tick - cl.createdTick > C.clauses.lifetimeCycles),
  );

  // 1. Compliance.
  for (const clause of [...c0.clauses].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (!s.coalition) return;
    if (clause.status === 'breached' || clause.status === 'expired') continue;
    if (clause.deadline !== null && s.tick < clause.deadline) continue;
    if (evaluate(clause.test, env)) {
      if (clause.status === 'active') {
        clause.status = 'kept';
        const owner = clause.owner;
        const t = owner === 'all' ? undefined : s.coalition.trust[owner];
        if (owner !== 'all' && t !== undefined) {
          const trust = clamp(t + C.trust.kept, 0, 100);
          s.coalition.trust[owner] = trust;
          x.out('ClauseKept', { clause: clause.id, owner, trust }, [owner]);
        }
      }
    } else breach(x, clause);
  }

  // 2. Secret clauses leak.
  const freedom = s.nation.society.mediaFreedom;
  for (const clause of [...(s.coalition?.clauses ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (!s.coalition || clause.visible || clause.status === 'expired') continue;
    const chance =
      C.secrets.leakBase +
      C.secrets.leakPerParty * clause.parties.length +
      C.secrets.leakPerPressPoint * freedom;
    const r = rngStream(s.rng, 'coalition').fork(`leak|${s.tick}|${clause.id}`).next();
    if (r < chance) leakClause(s, content, emitter, cause, clause.id);
  }

  // 3. The ladder: calming verbs and time lower grievance; rungs follow it.
  for (const p of partners(s)) {
    const c = s.coalition;
    const l = c?.ladder[p];
    if (!c || !l) continue;
    const leader = s.parties[p]?.leader;
    const keys = new Set([`party:${p}`, ...(leader ? [`actor:${leader}`] : [])]);
    const calm = s.verbs.history.filter(
      (v) =>
        v.tick === s.tick &&
        v.side === 'player' &&
        keys.has(v.targetKey) &&
        CALM_TIERS.has(v.tier) &&
        v.tags.some((t) => C.ladder.calmTags.includes(t)),
    ).length;
    l.grievance = clamp(l.grievance - calm * C.ladder.calmPerVerb - C.ladder.decayPerCycle, 0, 100);
    const cur = LADDER_STEPS.indexOf(l.step);
    const target = targetRung(s, content, p, l.grievance);
    if (l.step === 'ultimatum') {
      if (l.deadline !== null && s.tick >= l.deadline && target >= cur) moveRung(x, p, cur + 1);
      else if (l.grievance < threshold(content, 'ultimatum') - C.ladder.hysteresis)
        moveRung(x, p, cur - 1);
    } else if (target > cur) {
      // One rung a cycle; a proud leader takes two.
      const stride = leaderTraits(s, p).ego >= C.ladder.egoSkip ? 2 : 1;
      moveRung(x, p, Math.min(target, cur + stride));
    } else if (
      cur > 0 &&
      l.step !== 'exit' &&
      l.grievance < threshold(content, l.step) - C.ladder.hysteresis
    ) {
      moveRung(x, p, cur - 1);
    }
  }

  // 4. Exit clauses.
  for (const t of [...(s.coalition?.exitTriggers ?? [])]) {
    if (!s.coalition) break;
    if (evaluate(t.when, env)) partnerExit(x, t.party, 'exitClause');
  }
}
