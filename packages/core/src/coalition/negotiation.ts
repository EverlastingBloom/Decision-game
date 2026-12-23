/**
 * Negotiation sessions (section 9): a mini-loop inside the Negotiation phase.
 *
 *   U_party     = sum_k w_k * sat_k(offer_k) * issueScale + O_office + L_ego - E_risk
 *                 + sweeteners                         (a crossed red line makes U = -inf)
 *   reservation = outsideBase + outsidePower * Banzhaf + riskBase * (1 - trust / 100)
 *                 + riskParanoia * paranoia / 100 -/+ pressure * clock - believed bluffs/threats
 *
 * Every costed player move (offer, package, threat, sweetener, bluff) is one round and costs
 * Attention; then every party still at the table answers: Accept, Counter (the issue with the
 * largest w_k * shortfall, logrolling a low-weight issue when it can), Stall, or WalkAway.
 * In the last round a party accepts if U >= reservation and walks away otherwise, and no party
 * sits through more than `patienceRounds`, so every session ends (section 9 test 5).
 * Pure and deterministic: parties answer in sorted order; bluffs and threats are seeded checks.
 */
import { canCourtPartners, concludeFormation } from './government';
import { clausesFromAgreement } from './compliance';
import type { ContentBundle } from '@mandate/content/schema';
import { checkIdFor, resolveCheck, type CheckResult } from '../checks';
import type { Emitter } from '../engine/bus';
import type { OpenNegotiationArgs, Offer } from '../engine/commands';
import { checkAdaptation, noteCheckFirings } from '../dossier/counters';
import { misreadAfterCheck } from '../dossier/rivals';
import { actionClassOf } from '../dossier';
import { plantFlag } from '../flags';
import { clamp } from '../math';
import { playerParty } from '../politics/procedure';
import type { ActorId, IssueId, NegotiationId, OfficeId, PartyId } from '../state/ids';
import { brand } from '../state/ids';
import type {
  Ideology,
  Issue,
  IssueKind,
  NegotiationMove,
  NegotiationSession,
  Position,
  WorldState,
} from '../state/types';
import { observationOf } from '../verbs/targets';
import { crossesRedLine, parsePolicyRedLine } from './formation';
import { banzhafIndex } from './power';
import { label } from '../text';

type Axis = keyof Ideology;
const AXES: readonly Axis[] = ['economic', 'social', 'national', 'authority'];
const EPS = 1e-9;

export interface NegotiationError {
  code: 'InvalidPayload' | 'InsufficientAttention' | 'InsufficientCapital' | 'WrongPhase';
  message: string;
}

/** A labelled term of a party's utility or reservation (for the "why" tooltip and post-mortem). */
export interface Term {
  source: string;
  value: number;
}

export interface RedLineHit {
  redLine: string;
  kind: 'policy' | 'partner';
  hidden: boolean;
  /** The issue and the nearest acceptable position (policy red lines only). */
  issue: IssueId | null;
  limit: number | null;
}

export interface Evaluation {
  u: number;
  r: number;
  uTerms: Term[];
  rTerms: Term[];
  redLine: RedLineHit | null;
}

// ---------------------------------------------------------------------------------------------
// Issues and positions
// ---------------------------------------------------------------------------------------------

const issueId = (kind: IssueKind, subject: string): IssueId =>
  brand<IssueId>(`issue:${kind}:${subject}`);

function executivePortfolios(s: WorldState): OfficeId[] {
  const hog = s.institutions.executive.headOfGovernment;
  return (Object.keys(s.institutions.offices) as OfficeId[])
    .sort()
    .filter((o) => o !== hog && s.institutions.offices[o]?.institution === 'executive');
}

/** The four policy axes, plus the cabinet portfolios when forming a government. */
export function defaultIssues(s: WorldState, purpose: 'formation' | 'deal'): Issue[] {
  const out: Issue[] = AXES.map((a) => ({ id: issueId('policy', a), kind: 'policy', subject: a }));
  if (purpose === 'formation')
    for (const o of executivePortfolios(s))
      out.push({ id: issueId('portfolio', o), kind: 'portfolio', subject: o });
  return out;
}

/** Where the player's own party stands on an issue (the opening offer). */
export function playerIdeal(s: WorldState, content: ContentBundle, issue: Issue): Position {
  const own = playerParty(s);
  const party = own ? s.parties[own] : undefined;
  switch (issue.kind) {
    case 'policy':
      return party ? party.ideology[issue.subject as Axis] : 0;
    case 'budget':
      return party
        ? Math.round(content.coalition.utility.budget.idealPerEconomic * party.ideology.economic)
        : 0;
    case 'portfolio':
      return own ?? '';
    case 'appointment':
      return s.institutions.offices[issue.subject as OfficeId]?.holder ?? '';
    case 'pardon':
      return 0;
  }
}

function partyIdeal(s: WorldState, content: ContentBundle, p: PartyId, issue: Issue): number {
  const party = s.parties[p];
  if (!party) return 0;
  if (issue.kind === 'policy') return party.ideology[issue.subject as Axis];
  if (issue.kind === 'budget')
    return content.coalition.utility.budget.idealPerEconomic * party.ideology.economic;
  return 0;
}

/** Salience w_k of an issue for a party (policy: the axis; budget: the economic axis). */
function weightOf(s: WorldState, content: ContentBundle, p: PartyId, issue: Issue): number {
  const party = s.parties[p];
  if (!party) return 0;
  const U = content.coalition.utility;
  switch (issue.kind) {
    case 'policy':
      return party.salience[issue.subject as Axis];
    case 'budget':
      return party.salience.economic;
    case 'appointment':
      return U.appointment.weight;
    case 'pardon':
      return U.pardon.weight;
    case 'portfolio':
      return 0;
  }
}

function numeric(v: Position | undefined): number {
  return typeof v === 'number' ? v : 0;
}

/** Satisfaction -1..1 of party p with a position on a (non-portfolio) issue. */
function satisfaction(
  s: WorldState,
  content: ContentBundle,
  p: PartyId,
  issue: Issue,
  pos: Position | undefined,
): number {
  const U = content.coalition.utility;
  const party = s.parties[p];
  if (!party) return 0;
  switch (issue.kind) {
    case 'policy':
      return clamp(
        1 - Math.abs(numeric(pos) - partyIdeal(s, content, p, issue)) / U.satSpan,
        -1,
        1,
      );
    case 'budget':
      return clamp(
        1 - Math.abs(numeric(pos) - partyIdeal(s, content, p, issue)) / U.budget.span,
        -1,
        1,
      );
    case 'appointment': {
      const actor = typeof pos === 'string' ? s.actors[pos as ActorId] : undefined;
      if (!actor?.partyId) return 0;
      if (actor.partyId === p) return U.appointment.own;
      const other = s.parties[actor.partyId];
      if (!other) return 0;
      const far =
        AXES.reduce((n, a) => n + Math.abs(other.ideology[a] - party.ideology[a]), 0) / 4 >=
        content.coalition.redLines.partnerDistance;
      return far ? U.appointment.rival : 0;
    }
    case 'pardon': {
      if (numeric(pos) !== 1) return 0;
      if (s.actors[issue.subject as ActorId]?.partyId === p) return U.pardon.own;
      return -U.pardon.aversion * clamp((100 - party.ideology.authority) / 200, 0, 1);
    }
    case 'portfolio':
      return 0;
  }
}

// ---------------------------------------------------------------------------------------------
// Utility and reservation
// ---------------------------------------------------------------------------------------------

function roundsOf(ses: NegotiationSession, content: ContentBundle): number {
  return Math.min(ses.maxRounds, content.coalition.negotiation.patienceRounds);
}

/**
 * First red line of `p` the table breaks (partner, checked first: it is absolute) or the
 * current offer to `p` crosses (policy).
 */
export function redLineHit(s: WorldState, ses: NegotiationSession, p: PartyId): RedLineHit | null {
  const party = s.parties[p];
  if (!party) return null;
  const ordered = [
    ...party.redLines.filter((l) => l.kind === 'partner'),
    ...party.redLines.filter((l) => l.kind === 'policy'),
  ];
  for (const line of ordered) {
    if (line.kind === 'partner') {
      if (ses.purpose !== 'formation') continue;
      const own = playerParty(s);
      const table = [...ses.parties.filter((x) => x !== p), ...(own ? [own] : [])];
      const other = table.find((x) => s.parties[x] && crossesRedLine(line, s.parties[x]));
      if (other)
        return { redLine: line.id, kind: 'partner', hidden: line.hidden, issue: null, limit: null };
      continue;
    }
    const pl = parsePolicyRedLine(line.target);
    if (!pl) continue;
    const issue = ses.issues.find((i) => i.kind === 'policy' && i.subject === pl.axis);
    if (!issue) continue;
    const v = numeric(ses.positions[p]?.[issue.id]);
    if (pl.cmp === '<' ? v < pl.value : v > pl.value)
      return {
        redLine: line.id,
        kind: 'policy',
        hidden: line.hidden,
        issue: issue.id,
        limit: pl.value,
      };
  }
  return null;
}

function moveValue(m: NegotiationMove, full: number): number {
  if (m.outcome === 'success') return full;
  if (m.outcome === 'partial') return full / 2;
  return 0;
}

/** U and reservation for party p under the current offer to p, with labelled terms. */
export function evaluateParty(
  s: WorldState,
  content: ContentBundle,
  ses: NegotiationSession,
  p: PartyId,
): Evaluation {
  const C = content.coalition;
  const party = s.parties[p];
  const leader = party ? s.actors[party.leader] : undefined;
  const offer = ses.positions[p] ?? {};
  const uTerms: Term[] = [];
  const rTerms: Term[] = [];

  // sum w_k sat_k
  for (const issue of ses.issues) {
    if (issue.kind === 'portfolio') continue;
    const w = weightOf(s, content, p, issue);
    const v = w * satisfaction(s, content, p, issue, offer[issue.id]) * C.utility.issueScale;
    uTerms.push({ source: `issue:${issue.id}`, value: v });
  }

  // O_office: portfolio share against the Gamson share, scaled by leader greed.
  const portfolios = ses.issues.filter((i) => i.kind === 'portfolio');
  if (portfolios.length > 0) {
    const own = playerParty(s);
    const tableSeats =
      ses.parties.reduce((n, x) => n + (s.parties[x]?.seats ?? 0), 0) +
      (own && !ses.parties.includes(own) ? (s.parties[own]?.seats ?? 0) : 0);
    const gamson = tableSeats > 0 ? (party?.seats ?? 0) / tableSeats : 0;
    const held = portfolios.filter((i) => offer[i.id] === p);
    const share = held.length / portfolios.length;
    const greed = 1 + (C.utility.office.greed * (leader?.traits.corruption ?? 0)) / 100;
    uTerms.push({ source: 'office', value: C.utility.office.weight * (share - gamson) * greed });

    // L_ego: an ambitious leader wants a prestige post.
    const prestige = portfolios.filter((i) =>
      C.utility.ego.prestige.includes(i.subject.replace(/^office:/, '')),
    );
    if (prestige.length > 0 && leader) {
      const ego = (leader.traits.vanity + leader.traits.ambition) / 200;
      const holds = prestige.some((i) => offer[i.id] === p);
      uTerms.push({
        source: 'ego',
        value: C.utility.ego.weight * ego * (holds ? 1 : -C.utility.ego.snub),
      });
    }
  }

  // E_risk: association with an unpopular or promise-breaking leader, under media heat.
  const E = C.utility.electoral;
  const approval = s.nation.society.approval;
  const risk =
    (E.approvalWeight * Math.max(0, E.approvalPivot - approval)) / E.approvalPivot +
    E.perBreach * s.coalitionSys.playerBreaches +
    E.heatWeight * ses.pressure.mediaHeat;
  uTerms.push({ source: 'electoralRisk', value: -risk });

  // Sweeteners aimed at p.
  let sweet = 0;
  for (const m of ses.log)
    if (m.t === 'Sweetener' && m.to === p) sweet += C.sweetener[m.kind] * m.value;
  if (sweet !== 0) uTerms.push({ source: 'sweeteners', value: sweet });

  // Reservation.
  const R = C.reservation;
  const power = ses.leverage[p] ?? 0;
  rTerms.push({ source: 'outside', value: R.outsideBase + R.outsidePower * power });
  const trust = s.coalition?.trust[p] ?? s.coalitionSys.credibility[p] ?? 50;
  rTerms.push({ source: 'riskTrust', value: R.riskBase * (1 - trust / 100) });
  rTerms.push({
    source: 'riskParanoia',
    value: (R.riskParanoia * (leader?.traits.paranoia ?? 0)) / 100,
  });
  const clock = clamp(ses.round / roundsOf(ses, content), 0, 1);
  const totalSeats = Object.values(s.parties).reduce((n, x) => n + x.seats, 0);
  const seatShare = totalSeats > 0 ? (party?.seats ?? 0) / totalSeats : 0;
  const pressure = power < seatShare ? -R.pressureWeak * clock : R.pressureStrong * clock;
  if (pressure !== 0) rTerms.push({ source: 'timePressure', value: pressure });
  let softened = 0;
  for (const m of ses.log) {
    if (m.t === 'Bluff' && m.to === p) softened += moveValue(m, C.bluff.effect);
    if (m.t === 'Threat' && m.target === p) softened += moveValue(m, C.threat.effect);
  }
  if (softened !== 0) rTerms.push({ source: 'bluffsAndThreats', value: -softened });
  // Adaptation hook (section 9 / 16): after repeated breaches, partners want payment up front.
  if (s.coalitionSys.playerBreaches >= C.adaptation.breaches)
    rTerms.push({ source: 'upfront', value: C.adaptation.upfrontPremium });

  const u = uTerms.reduce((n, t) => n + t.value, 0);
  const r = rTerms.reduce((n, t) => n + t.value, 0);
  return { u, r, uTerms, rTerms, redLine: redLineHit(s, ses, p) };
}

// ---------------------------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------------------------

function findSession(s: WorldState, id: NegotiationId): NegotiationSession | undefined {
  return s.coalitionSys.sessions.find((x) => x.id === id);
}

function pruneClosed(s: WorldState, content: ContentBundle): void {
  const keep = content.coalition.negotiation.keepClosed;
  const closed = s.coalitionSys.sessions.filter((x) => x.status !== 'open');
  const drop = new Set(closed.slice(0, Math.max(0, closed.length - keep)).map((x) => x.id));
  if (drop.size > 0)
    s.coalitionSys.sessions = s.coalitionSys.sessions.filter((x) => !drop.has(x.id));
}

export type OpenResult =
  | { ok: true; session: NegotiationSession }
  | { ok: false; error: NegotiationError };

const bad = (message: string): { ok: false; error: NegotiationError } => ({
  ok: false,
  error: { code: 'InvalidPayload', message },
});

export function openSession(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  args: OpenNegotiationArgs,
): OpenResult {
  const own = playerParty(s);
  const parties = [...new Set(args.parties)].sort();
  if (parties.length === 0) return bad('a negotiation needs at least one party');
  for (const p of parties) {
    if (!s.parties[p]) return bad(`unknown party ${p}`);
    if (p === own) return bad('you do not negotiate with your own party');
    if (s.coalitionSys.sessions.some((x) => x.status === 'open' && x.parties.includes(p)))
      return bad(`${p} is already at another table`);
  }
  if (args.purpose === 'formation') {
    const f = s.coalitionSys.formation;
    if ((!f || f.formateur !== own) && !canCourtPartners(s))
      return bad(
        'formation talks need a formation led by your party, or a government that lost its majority',
      );
  }
  const maxRounds = args.maxRounds ?? content.coalition.negotiation.maxRounds;
  if (!Number.isInteger(maxRounds) || maxRounds < 1) return bad('maxRounds must be >= 1');

  let issues: Issue[];
  if (args.issues && args.issues.length > 0) {
    issues = [];
    for (const i of args.issues) {
      const id = issueId(i.kind, i.subject);
      if (issues.some((x) => x.id === id)) continue;
      if (i.kind === 'policy' && !AXES.includes(i.subject as Axis))
        return bad(`unknown policy axis ${i.subject}`);
      if (
        (i.kind === 'portfolio' || i.kind === 'appointment') &&
        !s.institutions.offices[i.subject as OfficeId]
      )
        return bad(`unknown office ${i.subject}`);
      if (i.kind === 'pardon' && !s.actors[i.subject as ActorId])
        return bad(`unknown actor ${i.subject}`);
      issues.push({ id, kind: i.kind, subject: i.subject });
    }
  } else issues = defaultIssues(s, args.purpose);

  const seats: Record<PartyId, number> = {};
  for (const p of Object.keys(s.parties).sort() as PartyId[]) seats[p] = s.parties[p]?.seats ?? 0;
  const power = banzhafIndex(seats, s.institutions.legislature.majority);

  const positions: Record<PartyId, Record<IssueId, Position>> = {};
  const leverage: Record<PartyId, number> = {};
  for (const p of parties) {
    const row: Record<IssueId, Position> = {};
    for (const i of issues) row[i.id] = playerIdeal(s, content, i);
    positions[p] = row;
    leverage[p] = power.banzhaf[p] ?? 0;
  }

  const id = brand<NegotiationId>(`neg:${s.coalitionSys.nextSeq}`);
  s.coalitionSys.nextSeq += 1;
  const session: NegotiationSession = {
    id,
    parties,
    issues,
    round: 0,
    maxRounds,
    positions,
    leverage,
    pressure: { clock: 0, mediaHeat: 0 },
    log: [],
    purpose: args.purpose,
    status: 'open',
    accepted: [],
    revealed: [],
    openedTick: s.tick,
  };
  s.coalitionSys.sessions.push(session);
  s.coalitionSys.stats.sessions += 1;
  pruneClosed(s, content);
  emitter?.emit(
    'NegotiationOpened',
    { session: id, purpose: args.purpose, parties: [...parties], issues: issues.map((i) => i.id) },
    { actors: [s.player.actorId, ...parties] },
  );
  return { ok: true, session };
}

// ---------------------------------------------------------------------------------------------
// Party AI
// ---------------------------------------------------------------------------------------------

function log(
  s: WorldState,
  emitter: Emitter | null,
  ses: NegotiationSession,
  move: NegotiationMove,
): void {
  ses.log.push(move);
  emitter?.emit(
    'NegotiationMove',
    { session: ses.id, round: move.round, by: move.by, move: move.t, outcome: move.outcome },
    { actors: move.by === 'player' ? [s.player.actorId] : [move.by] },
  );
}

function reveal(
  s: WorldState,
  emitter: Emitter | null,
  ses: NegotiationSession,
  p: PartyId,
  hit: RedLineHit,
): void {
  const key = `${p}/${hit.redLine}`;
  if (ses.revealed.includes(key)) return;
  ses.revealed.push(key);
  const line = s.parties[p]?.redLines.find((l) => l.id === hit.redLine);
  if (line) line.hidden = false;
  emitter?.emit(
    'RedLineRevealed',
    { party: p, redLine: hit.redLine, kind: hit.kind, session: ses.id },
    { actors: [p] },
  );
}

/** One party's answer this round. Mutates the session (accepted, parties at the table). */
export function partyRespond(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  ses: NegotiationSession,
  p: PartyId,
  final: boolean,
): NegotiationMove {
  const C = content.coalition;
  const base = { round: ses.round, by: p, outcome: null };
  const ev = evaluateParty(s, content, ses, p);
  const walk = (): NegotiationMove => {
    ses.parties = ses.parties.filter((x) => x !== p);
    ses.accepted = ses.accepted.filter((x) => x !== p);
    return { t: 'WalkAway', ...base };
  };

  let move: NegotiationMove;
  if (ev.redLine?.kind === 'partner') {
    reveal(s, emitter, ses, p, ev.redLine);
    move = walk();
  } else if (ev.redLine && ev.redLine.issue !== null && ev.redLine.limit !== null) {
    // A hard refusal: the party names the line, and the closest position it can live with.
    reveal(s, emitter, ses, p, ev.redLine);
    move = final
      ? walk()
      : { t: 'Counter', from: p, issue: ev.redLine.issue, position: ev.redLine.limit, ...base };
  } else if (ev.u + EPS >= ev.r) {
    if (!ses.accepted.includes(p)) ses.accepted = [...ses.accepted, p].sort();
    move = { t: 'Accept', ...base };
  } else if (final) {
    move = walk();
  } else {
    const party = s.parties[p];
    const totalSeats = Object.values(s.parties).reduce((n, x) => n + x.seats, 0);
    const strong = (ses.leverage[p] ?? 0) > (totalSeats > 0 ? (party?.seats ?? 0) / totalSeats : 0);
    const rounds = roundsOf(ses, content);
    if (strong && ev.r - ev.u > C.ai.stallMargin && ses.round < rounds - 1) {
      move = { t: 'Stall', ...base };
    } else {
      move = counterFor(s, content, ses, p) ?? { t: 'Stall', ...base };
    }
  }
  log(s, emitter, ses, move);
  return move;
}

/** Counter on the issue with the largest w_k * shortfall; logroll a low-weight issue if one exists. */
function counterFor(
  s: WorldState,
  content: ContentBundle,
  ses: NegotiationSession,
  p: PartyId,
): NegotiationMove | null {
  const C = content.coalition;
  const base = { round: ses.round, by: p, outcome: null };
  const offer = ses.positions[p] ?? {};
  const clock = clamp(ses.round / roundsOf(ses, content), 0, 1);
  const scored = ses.issues
    .filter((i) => i.kind === 'policy' || i.kind === 'budget')
    .map((i) => {
      const w = weightOf(s, content, p, i);
      const shortfall = 1 - satisfaction(s, content, p, i, offer[i.id]);
      return { issue: i, w, need: w * shortfall };
    });
  const best = [...scored].sort((a, b) => b.need - a.need || (a.issue.id < b.issue.id ? -1 : 1))[0];
  if (best && best.need > 1e-6) {
    const ideal = partyIdeal(s, content, p, best.issue);
    const cur = numeric(offer[best.issue.id]);
    const position = Math.round(ideal + (cur - ideal) * C.ai.concession * clock) + 0; // no -0
    const trade = scored
      .filter((x) => x.issue.id !== best.issue.id && x.w <= best.w - C.ai.logrollGap)
      .sort((a, b) => a.w - b.w || (a.issue.id < b.issue.id ? -1 : 1))[0];
    if (trade)
      return {
        t: 'Package',
        items: [
          { issue: best.issue.id, position },
          { issue: trade.issue.id, position: playerIdeal(s, content, trade.issue) },
        ],
        to: null,
        secret: false,
        ...base,
      };
    return { t: 'Counter', from: p, issue: best.issue.id, position, ...base };
  }
  // Policy is fine: ask for a portfolio (a prestige post first).
  const prestige = C.utility.ego.prestige;
  const wanted = ses.issues
    .filter((i) => i.kind === 'portfolio' && offer[i.id] !== p)
    .sort((a, b) => {
      const pa = prestige.includes(a.subject.replace(/^office:/, '')) ? 0 : 1;
      const pb = prestige.includes(b.subject.replace(/^office:/, '')) ? 0 : 1;
      return pa - pb || (a.id < b.id ? -1 : 1);
    })[0];
  if (wanted) return { t: 'Counter', from: p, issue: wanted.id, position: p, ...base };
  return null;
}

// ---------------------------------------------------------------------------------------------
// Player moves
// ---------------------------------------------------------------------------------------------

function validPosition(
  s: WorldState,
  ses: NegotiationSession,
  issue: Issue,
  pos: unknown,
): string | null {
  switch (issue.kind) {
    case 'policy':
      return typeof pos === 'number' && Number.isFinite(pos) && pos >= -100 && pos <= 100
        ? null
        : 'a policy position is a number in -100..100';
    case 'budget':
      return typeof pos === 'number' && Number.isFinite(pos) && pos >= -50 && pos <= 50
        ? null
        : 'a budget change is a number in -50..50';
    case 'portfolio': {
      const own = playerParty(s);
      return typeof pos === 'string' && (pos === own || ses.parties.includes(pos as PartyId))
        ? null
        : 'a portfolio goes to your party or a party at the table';
    }
    case 'appointment':
      return typeof pos === 'string' && s.actors[pos as ActorId] ? null : 'unknown appointee';
    case 'pardon':
      return pos === 0 || pos === 1 ? null : 'a pardon is 0 or 1';
  }
}

function setPositions(
  s: WorldState,
  ses: NegotiationSession,
  items: { issue: string; position: Position }[],
  to: PartyId | null,
): string | null {
  const targets = to === null ? ses.parties : [to];
  if (to !== null && !ses.parties.includes(to)) return `${to} is not at the table`;
  for (const it of items) {
    const issue = ses.issues.find((i) => i.id === it.issue);
    if (!issue) return `unknown issue ${it.issue}`;
    const msg = validPosition(s, ses, issue, it.position);
    if (msg) return msg;
  }
  for (const p of targets) {
    const row = ses.positions[p];
    if (!row) continue;
    for (const it of items) row[it.issue as IssueId] = it.position;
  }
  // A changed offer reopens the question for whoever received it.
  ses.accepted = ses.accepted.filter((p) => !targets.includes(p));
  return null;
}

function check(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  kind: 'bluff' | 'threat',
  target: PartyId,
): CheckResult {
  const C = content.coalition;
  const ref = { kind: 'party' as const, id: target };
  const cred = s.coalitionSys.credibility[target] ?? 50;
  // M9: partners who think you break deals make you pay for it (section 16); the action class is
  // that of the negotiate verb aimed at a party (so a habit of negotiating is predictable).
  const adapt = checkAdaptation(
    s,
    content,
    `negotiation.${kind}`,
    [kind, 'negotiate'],
    actionClassOf(content, 'negotiate', 'party'),
  );
  const r = resolveCheck(
    s,
    content,
    {
      id: checkIdFor(`negotiation.${kind}`, s.player.actorId, target, s.tick),
      kind: `negotiation.${kind}`,
      actor: s.player.actorId,
      target: ref,
      base: kind === 'bluff' ? C.bluff.base : C.threat.base,
      difficultyClass: 'HE',
      tags: [kind, 'negotiate'],
      stakes: 1,
    },
    {
      curves: [],
      skill: 'negotiation',
      capitalSpent: 0,
      observation: observationOf(s, ref),
      extraResistance: [],
      adapt: 0,
      adaptTerms: adapt.terms,
      extra: [
        ...adapt.surprise.map((t) => ({ term: 'A' as const, ...t, visibleToPlayer: false })),
        {
          term: 'R',
          source: 'credibility',
          label: label('mod.credibility'),
          value: (cred - 50) * C.bluff.credibilityScale,
          visibleToPlayer: true,
        },
      ],
    },
  );
  emitter?.emit(
    'CheckResolved',
    {
      checkId: r.spec.id,
      kind: r.spec.kind,
      actor: r.spec.actor,
      target: `party:${target}`,
      difficultyClass: r.spec.difficultyClass,
      base: r.spec.base,
      P: r.P,
      p: r.p,
      r: r.r,
      tier: r.tier,
      forkKey: r.forkKey,
      modifiers: r.modifiers.map((m) => ({ ...m })),
    },
    { actors: [s.player.actorId, target] },
  );
  noteCheckFirings(s, content, r.spec.id, r.modifiers);
  misreadAfterCheck(s, content, r.spec.id, r.modifiers);
  return r;
}

function outcomeOf(r: CheckResult): 'success' | 'partial' | 'failure' {
  if (r.tier === 'critical_success' || r.tier === 'success') return 'success';
  if (r.tier === 'partial') return 'partial';
  return 'failure';
}

const lower = (v: number | undefined, by: number): number => clamp((v ?? 50) - by, 0, 100);

function close(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  ses: NegotiationSession,
  status: 'agreed' | 'failed',
): void {
  ses.status = status;
  emitter?.emit(
    'NegotiationConcluded',
    { session: ses.id, status, accepted: [...ses.accepted], rounds: ses.round },
    { actors: [s.player.actorId, ...ses.accepted] },
  );
  // M5 slice 4: what partners agreed to becomes clauses, tested every cycle; a formation deal
  // forms the government first (slice 6).
  if (status === 'agreed') {
    if (ses.purpose === 'formation') concludeFormation(s, content, emitter, ses);
    else clausesFromAgreement(s, content, emitter, ses);
  }
}

/** After a round: everyone left has accepted, or nobody is left, or time is up. */
function settle(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  ses: NegotiationSession,
): void {
  if (ses.status !== 'open') return;
  const left = ses.parties;
  if (left.length === 0) return close(s, content, emitter, ses, 'failed');
  if (left.every((p) => ses.accepted.includes(p))) return close(s, content, emitter, ses, 'agreed');
  if (ses.round >= roundsOf(ses, content))
    close(s, content, emitter, ses, ses.accepted.length > 0 ? 'agreed' : 'failed');
}

/** Apply one player move to an open session. Returns an error, or null on success. */
export function playerNegotiate(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  sessionId: NegotiationId,
  offer: Offer,
): NegotiationError | null {
  const C = content.coalition;
  const ses = findSession(s, sessionId);
  if (!ses) return { code: 'InvalidPayload', message: `unknown session ${sessionId}` };
  if (ses.status !== 'open')
    return { code: 'InvalidPayload', message: `session ${sessionId} is closed` };
  const nextRound = ses.round + 1;
  const base = { round: nextRound, by: 'player' as const, outcome: null };

  // Free moves: walking away, and adopting a party's last counter.
  if ('t' in offer && offer.t === 'WalkAway') {
    log(s, emitter, ses, { t: 'WalkAway', ...base, round: ses.round });
    close(s, content, emitter, ses, 'failed');
    return null;
  }
  if ('t' in offer && offer.t === 'Accept') {
    const from = offer.from;
    if (!ses.parties.includes(from))
      return { code: 'InvalidPayload', message: `${from} is not at the table` };
    const last = [...ses.log].reverse().find((m) => m.by === from);
    let items: { issue: string; position: Position }[];
    if (last?.t === 'Counter') items = [{ issue: last.issue, position: last.position }];
    else if (last?.t === 'Package') items = last.items;
    else return { code: 'InvalidPayload', message: `${from} has no counter on the table` };
    const msg = setPositions(s, ses, items, from);
    if (msg) return { code: 'InvalidPayload', message: msg };
    log(s, emitter, ses, { t: 'Accept', ...base, round: ses.round });
    partyRespond(s, content, emitter, ses, from, false);
    settle(s, content, emitter, ses);
    return null;
  }

  // Costed moves: validate, pay, apply, then every party answers.
  const cost = C.negotiation.attentionPerRound;
  if (s.player.attention < cost)
    return { code: 'InsufficientAttention', message: `a round costs ${cost} attention` };

  let move: NegotiationMove;
  if (!('t' in offer)) {
    const to = offer.to ?? null;
    const secret = offer.secret === true;
    if (secret && to === null)
      return { code: 'InvalidPayload', message: 'a secret offer goes to one party' };
    const msg = setPositions(s, ses, [{ issue: offer.issue, position: offer.position }], to);
    if (msg) return { code: 'InvalidPayload', message: msg };
    move =
      to === null
        ? {
            t: 'Package',
            items: [{ issue: offer.issue as IssueId, position: offer.position }],
            to: null,
            secret: false,
            ...base,
          }
        : {
            t: 'Offer',
            to,
            issue: offer.issue as IssueId,
            position: offer.position,
            secret,
            ...base,
          };
  } else if (offer.t === 'Package') {
    if (offer.items.length === 0) return { code: 'InvalidPayload', message: 'an empty package' };
    const to = offer.to ?? null;
    const secret = offer.secret === true;
    if (secret && to === null)
      return { code: 'InvalidPayload', message: 'a secret package goes to one party' };
    const msg = setPositions(s, ses, offer.items, to);
    if (msg) return { code: 'InvalidPayload', message: msg };
    move = {
      t: 'Package',
      items: offer.items.map((i) => ({ issue: i.issue as IssueId, position: i.position })),
      to,
      secret,
      ...base,
    };
  } else if (offer.t === 'Sweetener') {
    if (!ses.parties.includes(offer.to))
      return { code: 'InvalidPayload', message: `${offer.to} is not at the table` };
    if (!Number.isInteger(offer.value) || offer.value < 1 || offer.value > 10)
      return { code: 'InvalidPayload', message: 'a sweetener is worth 1..10' };
    if (offer.kind === 'money') {
      const p = s.player;
      if (p.capitals.public + p.capitals.elite < offer.value - 1e-9)
        return { code: 'InsufficientCapital', message: `the money costs ${offer.value} capital` };
      const fromElite = Math.min(p.capitals.elite, offer.value);
      p.capitals.elite -= fromElite;
      p.capitals.public -= offer.value - fromElite;
      p.capital = p.capitals.public + p.capitals.elite;
    } else {
      const leader = s.parties[offer.to]?.leader;
      if (leader)
        s.player.favors.push({
          id: `favor:neg:${ses.id}:${nextRound}`,
          owedBy: s.player.actorId,
          owedTo: leader,
          weight: offer.value,
          createdTick: s.tick,
          dueTick: s.tick + content.actorEngine.favors.dueCycles,
          sourceEvent: null,
        });
    }
    ses.accepted = ses.accepted.filter((p) => p !== offer.to);
    move = { t: 'Sweetener', kind: offer.kind, value: offer.value, to: offer.to, ...base };
  } else if (offer.t === 'Bluff') {
    if (!ses.parties.includes(offer.to))
      return { code: 'InvalidPayload', message: `${offer.to} is not at the table` };
    const outcome = outcomeOf(check(s, content, emitter, 'bluff', offer.to));
    if (outcome === 'failure') {
      const cr = s.coalitionSys.credibility;
      cr[offer.to] = lower(cr[offer.to], C.bluff.calledCredibility);
      for (const p of ses.parties) if (p !== offer.to) cr[p] = lower(cr[p], C.bluff.calledSpread);
      plantFlag(
        s.flags,
        {
          key: `bluff_called:${s.player.actorId}`,
          subjects: [s.player.actorId, offer.to],
          strength: 0.4,
          visible: false,
          ttl: null,
          halfLife: null,
          source: null,
        },
        s.tick,
        content.tunables.flags.replantGain,
      );
    }
    ses.accepted = ses.accepted.filter((p) => p !== offer.to);
    move = { t: 'Bluff', claim: offer.claim.slice(0, 120), to: offer.to, ...base, outcome };
  } else {
    // Threat
    if (!ses.parties.includes(offer.target))
      return { code: 'InvalidPayload', message: `${offer.target} is not at the table` };
    if (!content.verbs.some((v) => v.id === offer.verb))
      return { code: 'InvalidPayload', message: `unknown verb ${offer.verb}` };
    const outcome = outcomeOf(check(s, content, emitter, 'threat', offer.target));
    const c = s.coalition;
    if (c && c.trust[offer.target] !== undefined)
      c.trust[offer.target] = lower(c.trust[offer.target], C.threat.trustCost);
    if (outcome === 'failure') {
      const cr = s.coalitionSys.credibility;
      cr[offer.target] = lower(cr[offer.target], C.threat.failedCredibility);
    }
    ses.accepted = ses.accepted.filter((p) => p !== offer.target);
    move = { t: 'Threat', verb: offer.verb, target: offer.target, ...base, outcome };
  }

  s.player.attention -= cost;
  ses.round = nextRound;
  const rounds = roundsOf(ses, content);
  ses.pressure = {
    clock: clamp(ses.round / rounds, 0, 1),
    mediaHeat: ses.pressure.mediaHeat + C.negotiation.heatPerRound,
  };
  log(s, emitter, ses, move);
  const final = ses.round >= rounds;
  // Parties that already accepted this offer keep their word; the rest answer in order.
  for (const p of [...ses.parties])
    if (!ses.accepted.includes(p)) partyRespond(s, content, emitter, ses, p, final);
  settle(s, content, emitter, ses);
  return null;
}
