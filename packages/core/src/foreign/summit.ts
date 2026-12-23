/**
 * Summits and crisis diplomacy (section 13 mini-game), M10 slice 6a (D-117).
 *
 * A summit is a negotiation with one nation. It mirrors the coalition `NegotiationSession`
 * (issues, positions, rounds, leverage, pressure, a log, a status) and its moves (Offer, Package,
 * Concede, Threat, Bluff, Accept, WalkAway), but the nation's side is its own AI: the coalition
 * party AI rests on Banzhaf power, red lines, and portfolios, none of which a nation has.
 *
 * The nation wants each issue near its ideal (content, moved by its goals) and accepts when the
 * table's weighted closeness to its ideals reaches its reservation, which your leverage lowers:
 * the military balance, its trade dependence on you, a defense pact with a stronger nation, and
 * your majority at home (a thin one counts against you, and with it you cannot concede at all).
 * Believed threats and bluffs lower it further; in a crisis, so does the clock.
 *
 * Crisis diplomacy: when your escalation with a nation reaches a rung, a time-limited summit
 * opens by itself. Threats come on the table only from a later round; each failed round raises
 * border tension and their hostility, and a crisis that fails or is left unanswered hardens.
 * Every summit ends within its rounds, or lapses at its deadline.
 */
import type { ContentBundle, SummitIssueDef } from '@mandate/content/schema';
import { checkIdFor, resolveCheck, type CheckResult } from '../checks';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { checkAdaptation, noteCheckFirings } from '../dossier/counters';
import { actionClassOf } from '../dossier';
import { clamp } from '../math';
import { forcePower, type Force } from '../military/operations';
import type { NationId } from '../state/ids';
import type {
  EscalationState,
  ForeignNation,
  Summit,
  SummitMove,
  WorldState,
} from '../state/types';
import { observationOf } from '../verbs/targets';
import { liftSanction } from './ai';
import { hasTreaty, signTreaty } from './treaties';
import { nationIds, sanctionersOf } from './world';
import { label } from '../text';

const round3 = (x: number): number => Math.round(x * 1000) / 1000 + 0;
const round2 = (x: number): number => Math.round(x * 100) / 100 + 0;
const EPS = 1e-9;

const LADDER: readonly EscalationState[] = [
  'none',
  'showOfForce',
  'skirmish',
  'limitedWar',
  'fullWar',
];

/** A player move at a summit (the `SummitMove` command). */
export type SummitOffer =
  | { t: 'Offer'; issue: string; position: number }
  | { t: 'Package'; items: { issue: string; position: number }[] }
  | { t: 'Concede'; issue: string }
  | { t: 'Threat' }
  | { t: 'Bluff' }
  | { t: 'Accept' }
  | { t: 'WalkAway' };

function issueDef(content: ContentBundle, id: string): SummitIssueDef | undefined {
  return content.diplomacy.summits.issues.find((x) => x.id === id);
}

function idealOf(n: ForeignNation, d: SummitIssueDef): number {
  const g = n.goals.reduce((x, k) => x + k.weight * (d.goals[k.kind] ?? 0), 0);
  const v = clamp(d.ideal + g, 0, 1);
  return round3(d.binary ? (v >= 0.5 ? 1 : 0) : v);
}

/** Open summits with a nation (at most one at a time). */
export function openSummitWith(s: WorldState, nation: NationId): Summit | undefined {
  return s.world.summits.find((x) => x.nation === nation && x.status === 'open');
}

// ---------------------------------------------------------------------------------------------
// Leverage and the nation's side
// ---------------------------------------------------------------------------------------------

function nationForce(content: ContentBundle, n: ForeignNation): Force {
  const O = content.military.opposition.nation;
  return {
    size: n.military.strength * O.sizePerStrength,
    quality: O.qualityBase + n.military.strength * O.qualityPerStrength,
    readiness: n.military.readiness,
    equipment: O.equipment,
    morale: O.morale,
    logistics: 1,
    intelAdv: 0,
    terrain: 1,
    cmdSkill: 50,
  };
}

function playerPower(s: WorldState, content: ContentBundle): number {
  let p = 0;
  for (const id of Object.keys(s.nation.military.branches).sort()) {
    const b = s.nation.military.branches[id as keyof typeof s.nation.military.branches];
    if (!b) continue;
    p += forcePower(content, {
      size: b.size,
      quality: b.quality,
      readiness: b.readiness,
      equipment: b.equipment,
      morale: b.morale,
      logistics: 1,
      intelAdv: 0,
      terrain: 1,
      cmdSkill: 50,
    });
  }
  return p;
}

/** Your majority margin at home: government seats over the majority line, as a share of seats. */
export function majorityMargin(s: WorldState): number {
  const size = s.institutions.legislature.chambers[0]?.size ?? 1;
  const gov = Object.values(s.parties)
    .filter((p) => p.inGovernment)
    .reduce((x, p) => x + p.seats, 0);
  return (gov - s.institutions.legislature.majority) / Math.max(1, size);
}

/** Your leverage over a nation, -1..1, with its labelled terms. */
export function summitLeverage(
  s: WorldState,
  content: ContentBundle,
  n: ForeignNation,
): { value: number; terms: { source: string; value: number }[] } {
  const L = content.diplomacy.summits.leverage;
  const us = playerPower(s, content);
  const them = forcePower(content, nationForce(content, n));
  const military = us + them > 0 ? (us - them) / (us + them) : 0;
  const dependence = clamp((n.relationToPlayer.tradeDependence - 50) / 50, -1, 1);
  const allies = Object.values(s.world.treaties).filter(
    (t) => t.player && t.status === 'inForce' && t.kind === 'defense' && !t.parties.includes(n.id),
  );
  const alliance = allies.some((t) =>
    t.parties.some((p) => (s.world.nations[p]?.military.strength ?? 0) > n.military.strength),
  )
    ? 1
    : 0;
  const W = content.diplomacy.summits.weakMargin;
  const domestic = clamp((majorityMargin(s) - W) / Math.max(W, EPS) / 4, -1, 1);
  const terms = [
    { source: 'military', value: round3(L.military * military) },
    { source: 'dependence', value: round3(L.dependence * dependence) },
    { source: 'alliance', value: round3(L.alliance * alliance) },
    { source: 'domestic', value: round3(L.domestic * domestic) },
  ];
  return {
    value: round3(
      clamp(
        terms.reduce((x, t) => x + t.value, 0),
        -1,
        1,
      ),
    ),
    terms,
  };
}

/** The nation's utility of a table, 0..1. */
export function summitUtility(sum: Summit, positions: Readonly<Record<string, number>>): number {
  let u = 0;
  let w = 0;
  for (const i of sum.issues) {
    u += i.weight * (1 - Math.abs((positions[i.id] ?? 0) - i.ideal));
    w += i.weight;
  }
  return w > 0 ? round3(u / w) : 0;
}

/** The nation's reservation, with its labelled terms. */
export function summitReservation(
  s: WorldState,
  content: ContentBundle,
  sum: Summit,
): { value: number; terms: { source: string; value: number }[] } {
  const R = content.diplomacy.summits.reservation;
  const n = s.world.nations[sum.nation];
  const trust = n?.relationToPlayer.trust ?? 50;
  const hostility = n?.beliefs.hostility ?? 50;
  const terms = [
    { source: 'base', value: R.base },
    { source: 'trust', value: round3(R.perTrust * (trust - 50)) },
    { source: 'hostility', value: round3(R.perHostility * (hostility - 50)) },
    { source: 'leverage', value: round3(-R.leverage * sum.leverage) },
    { source: 'threats', value: -sum.pressure.threats },
    { source: 'bluffs', value: -sum.pressure.bluffs },
    { source: 'clock', value: -sum.pressure.clock },
  ];
  return {
    value: round3(
      clamp(
        terms.reduce((x, t) => x + t.value, 0),
        0,
        1,
      ),
    ),
    terms,
  };
}

// ---------------------------------------------------------------------------------------------
// Opening and closing
// ---------------------------------------------------------------------------------------------

function emitS(
  emitter: Emitter | null,
  cause: GameEvent | null,
  kind: 'SummitOpened' | 'SummitRound' | 'SummitConcluded',
  data: Record<string, unknown>,
  s: WorldState,
): void {
  if (!emitter) return;
  if (cause) emitter.emitFollowUp(cause, kind, data as never);
  else emitter.emit(kind, data as never, { actors: [s.player.actorId] });
}

/** The issues an ordinary summit puts on the table with this nation. */
export function summitIssues(s: WorldState, content: ContentBundle, n: ForeignNation): string[] {
  return content.diplomacy.summits.issues
    .map((i) => i.id)
    .filter((id) => {
      if (id === 'sanctions') return sanctionersOf(s, 'player').includes(n.id);
      if (id === 'basing') return !hasTreaty(s, 'basing_agreement', n.id);
      return true;
    });
}

/** Open a summit (or a crisis summit). Returns it, or why not. */
export function openSummit(
  s: WorldState,
  content: ContentBundle,
  nation: NationId,
  crisis: boolean,
  emitter: Emitter | null,
  cause: GameEvent | null,
): Summit | string {
  const S = content.diplomacy.summits;
  const n = s.world.nations[nation];
  if (!n) return `no nation ${nation}`;
  if (openSummitWith(s, nation)) return `a summit with ${n.name} is already open`;
  const ids = crisis ? S.crisis.issues : summitIssues(s, content, n);
  const issues = ids
    .map((id) => issueDef(content, id))
    .filter((d): d is SummitIssueDef => !!d)
    .map((d) => ({ id: d.id, binary: d.binary, ideal: idealOf(n, d), weight: d.weight }));
  if (issues.length === 0) return 'nothing to talk about';
  const sum: Summit = {
    id: `summit:${nation.replace('nation:', '')}:${s.tick}`,
    nation,
    crisis,
    issues,
    // An empty table: shares at the middle, yes / no issues at no.
    positions: Object.fromEntries(issues.map((i) => [i.id, i.binary ? 0 : 0.5])),
    counter: null,
    round: 0,
    maxRounds: crisis ? S.crisis.rounds : S.maxRounds,
    leverage: summitLeverage(s, content, n).value,
    pressure: { threats: 0, bluffs: 0, clock: 0 },
    stale: 0,
    best: 0,
    log: [],
    status: 'open',
    openedTick: s.tick,
    deadlineTick: s.tick + (crisis ? S.crisis.deadline : S.lapse),
    closedTick: null,
  };
  sum.best = summitUtility(sum, sum.positions);
  s.world.summits = [...s.world.summits, sum];
  emitS(emitter, cause, 'SummitOpened', { summit: sum.id, nation, crisis, issues: ids }, s);
  return sum;
}

function bumpRel(n: ForeignNation, trust: number, tension: number): void {
  const r = n.relationToPlayer;
  if (trust) r.trust = round2(clamp(r.trust + trust, 0, 100));
  if (tension) r.tension = round2(clamp(r.tension + tension, 0, 100));
}

function bumpBorder(s: WorldState, n: NationId, by: number): void {
  const bt = s.nation.security.borderTension;
  bt[n] = round2(clamp((bt[n] ?? 0) + by, 0, 100));
}

function close(
  s: WorldState,
  content: ContentBundle,
  sum: Summit,
  status: 'agreed' | 'failed' | 'lapsed',
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const S = content.diplomacy.summits;
  const n = s.world.nations[sum.nation];
  sum.status = status;
  sum.closedTick = s.tick;
  sum.counter = null;
  const soc = s.nation.society;
  if (n && status === 'agreed') {
    soc.approval = round2(clamp(soc.approval + S.photoOp.approval, 0, 100));
    for (const i of sum.issues) {
      const d = issueDef(content, i.id);
      const p = sum.positions[i.id] ?? 0;
      if (!d || p <= 0) continue;
      const A = d.onAgree;
      bumpRel(n, (A.trust ?? 0) * p, (A.tension ?? 0) * p);
      if (A.border) bumpBorder(s, n.id, A.border * p);
      if (A.approval) soc.approval = round2(clamp(soc.approval + A.approval * p, 0, 100));
      if (A.demand)
        s.world.drags = [
          ...s.world.drags,
          { amount: round2(-A.demand * p), untilTick: s.tick + (A.cycles ?? 1), source: sum.id },
        ];
      if (A.lift && p >= 0.5) liftSanction(s, n.id, 'player');
      if (A.treaty && p >= 0.5 && !hasTreaty(s, A.treaty, n.id))
        signTreaty(s, content, {
          template: A.treaty,
          parties: [n.id],
          player: true,
          annex: null,
          key: `${sum.id.replace('summit:', '')}`,
        });
    }
  } else if (n) {
    bumpRel(n, S.fail.trust, S.fail.tension);
    if (sum.crisis) bumpBorder(s, n.id, S.crisis.lapseBorder);
  }
  emitS(
    emitter,
    cause,
    'SummitConcluded',
    { summit: sum.id, nation: sum.nation, crisis: sum.crisis, status, rounds: sum.round },
    s,
  );
}

// ---------------------------------------------------------------------------------------------
// Moves
// ---------------------------------------------------------------------------------------------

function check(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  kind: 'bluff' | 'threat',
  sum: Summit,
): CheckResult {
  const S = content.diplomacy.summits;
  const ref = { kind: 'nation' as const, id: sum.nation };
  const adapt = checkAdaptation(
    s,
    content,
    `summit.${kind}`,
    [kind, 'diplomacy'],
    actionClassOf(content, 'diplomacy', 'nation'),
  );
  const n = s.world.nations[sum.nation];
  const r = resolveCheck(
    s,
    content,
    {
      id: checkIdFor(`summit.${kind}`, s.player.actorId, sum.nation, s.tick * 100 + sum.round),
      kind: `summit.${kind}`,
      actor: s.player.actorId,
      target: ref,
      base: kind === 'bluff' ? S.bluff.base : S.threat.base,
      difficultyClass: 'HE',
      tags: [kind, 'diplomacy'],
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
          source: 'resolve',
          label: label('mod.resolve'),
          value: ((n?.beliefs.resolve ?? 50) - 50) * 0.2,
          visibleToPlayer: false,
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
      target: `nation:${sum.nation}`,
      difficultyClass: r.spec.difficultyClass,
      base: r.spec.base,
      P: r.P,
      p: r.p,
      r: r.r,
      tier: r.tier,
      forkKey: r.forkKey,
      modifiers: r.modifiers.map((m) => ({ ...m })),
    },
    { actors: [s.player.actorId] },
  );
  noteCheckFirings(s, content, r.spec.id, r.modifiers);
  return r;
}

const good = (r: CheckResult): boolean =>
  r.tier === 'critical_success' || r.tier === 'success' || r.tier === 'partial';

function setPosition(sum: Summit, issue: string, v: number): string | null {
  const i = sum.issues.find((x) => x.id === issue);
  if (!i) return `issue ${issue} is not on the table`;
  if (!Number.isFinite(v) || v < 0 || v > 1) return 'a position is between 0 and 1';
  if (i.binary && v !== 0 && v !== 1) return `${issue} is yes (1) or no (0)`;
  sum.positions = { ...sum.positions, [issue]: round3(v) };
  return null;
}

function log(sum: Summit, m: Omit<SummitMove, 'round'>): void {
  sum.log = [...sum.log, { round: sum.round, ...m }];
}

/** They answer the table: accept, counter, or (out of time or patience) walk away. */
function respond(
  s: WorldState,
  content: ContentBundle,
  sum: Summit,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const S = content.diplomacy.summits;
  if (sum.crisis) sum.pressure.clock = round3(S.crisis.clock * sum.round);
  const u = summitUtility(sum, sum.positions);
  const r = summitReservation(s, content, sum).value;
  let answer: string;
  if (u + EPS >= r) {
    answer = 'Accept';
    log(sum, { by: 'nation', move: 'Accept', issue: null, outcome: null });
  } else if (sum.round >= sum.maxRounds) answer = 'WalkAway';
  else {
    if (u > sum.best + EPS) {
      sum.best = u;
      sum.stale = 0;
    } else sum.stale += 1;
    if (sum.stale >= S.patience) answer = 'WalkAway';
    else {
      // Counter on the issue that matters most to them: move it toward their ideal.
      let worst = sum.issues[0];
      let gap = -1;
      for (const i of sum.issues) {
        const g = i.weight * Math.abs((sum.positions[i.id] ?? 0) - i.ideal);
        if (g > gap + EPS) {
          gap = g;
          worst = i;
        }
      }
      if (worst) {
        const p = sum.positions[worst.id] ?? 0;
        const v = worst.binary ? worst.ideal : round3(p + S.counter * (worst.ideal - p));
        sum.counter = { ...sum.positions, [worst.id]: v };
        log(sum, { by: 'nation', move: 'Counter', issue: worst.id, outcome: null });
      }
      answer = 'Counter';
    }
  }
  // A crisis round that does not settle it hardens both sides.
  if (sum.crisis && answer !== 'Accept') {
    const n = s.world.nations[sum.nation];
    bumpBorder(s, sum.nation, S.crisis.failBorder);
    if (n) bumpRel(n, 0, S.crisis.failTension);
  }
  emitS(
    emitter,
    cause,
    'SummitRound',
    { summit: sum.id, round: sum.round, answer, utility: u, reservation: r },
    s,
  );
  if (answer === 'Accept') close(s, content, sum, 'agreed', emitter, cause);
  else if (answer === 'WalkAway') {
    log(sum, { by: 'nation', move: 'WalkAway', issue: null, outcome: null });
    close(s, content, sum, 'failed', emitter, cause);
  }
}

/** Apply one player move to an open summit. Returns an error message, or null. */
export function summitMove(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  summitId: string,
  offer: SummitOffer,
): { code: 'InvalidPayload' | 'InsufficientAttention'; message: string } | null {
  const S = content.diplomacy.summits;
  const sum = s.world.summits.find((x) => x.id === summitId);
  const bad = (message: string) => ({ code: 'InvalidPayload' as const, message });
  if (!sum) return bad(`unknown summit ${summitId}`);
  if (sum.status !== 'open') return bad(`summit ${summitId} is closed`);
  if (offer.t === 'WalkAway') {
    log(sum, { by: 'player', move: 'WalkAway', issue: null, outcome: null });
    close(s, content, sum, 'failed', emitter, null);
    return null;
  }
  if (s.player.attention < S.move.attention)
    return {
      code: 'InsufficientAttention',
      message: `a round costs ${S.move.attention} attention`,
    };
  const before = { ...sum.positions };
  let issue: string | null = null;
  let outcome: string | null = null;
  switch (offer.t) {
    case 'Offer': {
      const e = setPosition(sum, offer.issue, offer.position);
      if (e) return bad(e);
      issue = offer.issue;
      break;
    }
    case 'Package': {
      if (offer.items.length === 0) return bad('an empty package');
      for (const it of offer.items) {
        const e = setPosition(sum, it.issue, it.position);
        if (e) {
          sum.positions = before;
          return bad(e);
        }
      }
      break;
    }
    case 'Concede': {
      // A leader with a weak coalition cannot concede (section 13).
      if (majorityMargin(s) < S.weakMargin)
        return bad('your majority at home is too thin to concede anything');
      const i = sum.issues.find((x) => x.id === offer.issue);
      if (!i) return bad(`issue ${offer.issue} is not on the table`);
      const p = sum.positions[i.id] ?? 0;
      const v = i.binary ? i.ideal : round3(p + S.concede * (i.ideal - p));
      sum.positions = { ...sum.positions, [i.id]: v };
      issue = i.id;
      break;
    }
    case 'Accept': {
      if (!sum.counter) return bad('they have no counter on the table');
      sum.positions = { ...sum.counter };
      break;
    }
    case 'Threat': {
      if (sum.crisis && sum.round + 1 < S.crisis.threatsFrom)
        return bad('threats are not on the table yet');
      const r = check(s, content, emitter, 'threat', sum);
      outcome = r.tier;
      const n = s.world.nations[sum.nation];
      if (good(r)) sum.pressure.threats = round3(sum.pressure.threats + S.threat.value);
      else if (n) {
        bumpRel(n, S.threat.failTrust, S.threat.failTension);
        n.beliefs.hostility = round2(
          clamp(n.beliefs.hostility + content.foreign.beliefs.hostilePerAct, 0, 100),
        );
      }
      break;
    }
    case 'Bluff': {
      const r = check(s, content, emitter, 'bluff', sum);
      outcome = r.tier;
      if (good(r)) sum.pressure.bluffs = round3(sum.pressure.bluffs + S.bluff.value);
      else
        for (const id of nationIds(s)) {
          const o = s.world.nations[id];
          if (o)
            o.beliefs.resolve = round2(clamp(o.beliefs.resolve + S.bluff.calledResolve, 0, 100));
        }
      break;
    }
  }
  s.player.attention -= S.move.attention;
  sum.round += 1;
  sum.counter = null;
  log(sum, { by: 'player', move: offer.t, issue, outcome });
  respond(s, content, sum, emitter, null);
  return null;
}

// ---------------------------------------------------------------------------------------------
// Aftermath
// ---------------------------------------------------------------------------------------------

/** Aftermath: crises open summits by themselves; unanswered summits lapse at their deadline. */
export function summitUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const C = content.diplomacy.summits.crisis;
  const line = LADDER.indexOf(C.opensAt);
  for (const id of nationIds(s)) {
    const level = LADDER.indexOf(s.nation.security.escalation[id] ?? 'none');
    const latched = s.world.crisisLatch.includes(id);
    if (level < line) {
      if (latched) s.world.crisisLatch = s.world.crisisLatch.filter((x) => x !== id);
      continue;
    }
    if (latched || openSummitWith(s, id)) continue;
    const r = openSummit(s, content, id, true, emitter, cause);
    if (typeof r !== 'string') s.world.crisisLatch = [...s.world.crisisLatch, id].sort();
  }
  for (const sum of s.world.summits)
    if (sum.status === 'open' && s.tick > sum.deadlineTick)
      close(s, content, sum, 'lapsed', emitter, cause);
  const open = s.world.summits.filter((x) => x.status === 'open');
  const done = s.world.summits.filter((x) => x.status !== 'open').slice(-8);
  s.world.summits = [...open, ...done].sort((a, b) =>
    a.openedTick !== b.openedTick ? a.openedTick - b.openedTick : a.id < b.id ? -1 : 1,
  );
}
