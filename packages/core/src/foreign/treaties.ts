/**
 * Treaties as data (section 13), M10 slice 5 (D-116).
 *
 * A treaty is signed from a content template: its clauses (the coalition clause's test and
 * deadline, plus the acts that breach it and the defense trigger), an expiry, a ratification
 * rule, and an optional secret annex. When the player is a party and the template needs it,
 * ratification is a bill that goes through the legislature like any other, under the treaty's
 * own threshold: a good deal can die at home, and the vote's tally is logged. A secret annex is
 * a secret about you and the partner (section 14): it leaks through the ordinary leak engine,
 * and rivals with spies in your country can learn it and hold it too.
 *
 * Each Aftermath, a treaty in force: expires on time; applies its effects (trust, trade,
 * export demand, border cooling); tests the clauses that oblige you; spreads annexes to rivals;
 * and, for a defense pact, watches for attacks on its parties. A trigger fires once per
 * incident and obliges every other party: nations honour or abandon at once; you have a few
 * cycles to act against the aggressor, or the obligation is broken.
 */
import type { ContentBundle, InForceDef, TreatyTemplateDef } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { EventDataMap, GameEvent } from '../engine/events';
import { clamp } from '../math';
import { parseCondition, evaluate } from '../plans/condition';
import { rngStream } from '../rng';
import { brand, type BillId, type NationId, type SecretId, type TreatyId } from '../state/ids';
import type {
  Bill,
  EscalationState,
  ForeignNation,
  Obligation,
  QueuedVerb,
  ThresholdRule,
  Treaty,
  TreatyClause,
  VoteRecord,
  WorldState,
} from '../state/types';
import { addGrudge, nationIds } from './world';

const round2 = (x: number): number => Math.round(x * 100) / 100 + 0;

const LADDER: readonly EscalationState[] = [
  'none',
  'showOfForce',
  'skirmish',
  'limitedWar',
  'fullWar',
];

type TreatyEventKind =
  | 'TreatySigned'
  | 'TreatyInForce'
  | 'TreatyExpired'
  | 'TreatyBreached'
  | 'TreatyBroken'
  | 'PactTriggered'
  | 'PactHonoured'
  | 'PactAbandoned'
  | 'ObligationIncurred'
  | 'ObligationHonoured'
  | 'ObligationBroken';

function emit<K extends TreatyEventKind>(
  emitter: Emitter | null,
  cause: GameEvent | null,
  kind: K,
  data: EventDataMap[K],
): void {
  if (emitter && cause) emitter.emitFollowUp(cause, kind, data);
}

export function treatyTemplate(content: ContentBundle, id: string): TreatyTemplateDef | undefined {
  return content.diplomacy.treaties.find((t) => t.id === id);
}

/** The vote a treaty's ratification needs, from the template and the constitution. */
export function ratificationRule(s: WorldState, tpl: TreatyTemplateDef): ThresholdRule {
  const t = tpl.ratification.threshold;
  if (t === 'passage') return { ...s.constitution.procedure.passage };
  if (t === 'amendment') return { ...s.constitution.amendment.threshold };
  return { ...t };
}

/** The treaties the player is party to, in force or awaiting ratification, sorted by id. */
export function playerTreaties(s: WorldState, live: readonly Treaty['status'][]): Treaty[] {
  return Object.values(s.world.treaties)
    .filter((t) => t.player && live.includes(t.status))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Does the player have a live treaty of this template with this nation? */
export function hasTreaty(s: WorldState, template: string, nation: NationId): boolean {
  return Object.values(s.world.treaties).some(
    (t) =>
      t.player &&
      t.template === template &&
      t.parties.includes(nation) &&
      (t.status === 'signed' || t.status === 'inForce'),
  );
}

function clausesOf(tpl: TreatyTemplateDef): TreatyClause[] {
  return tpl.clauses.map((c) => ({
    id: c.id,
    text: c.labelKey,
    obliges: c.obliges,
    test: c.test === null ? null : parseCondition(c.test),
    deadline: null,
    breaksOn: [...c.breaksOn],
    trigger: c.trigger,
    status: 'active' as const,
    breaches: 0,
  }));
}

/** Recompute the defense-pact flags between nations from the treaties in force. */
function refreshPacts(s: WorldState): void {
  const pacts = Object.values(s.world.treaties).filter(
    (t) => t.status === 'inForce' && t.kind === 'defense',
  );
  for (const id of nationIds(s)) {
    const n = s.world.nations[id];
    if (!n) continue;
    for (const o of Object.keys(n.relations).sort() as NationId[]) {
      const rel = n.relations[o];
      if (rel) rel.defensePact = pacts.some((t) => t.parties.includes(id) && t.parties.includes(o));
    }
  }
}

function enterForce(s: WorldState, content: ContentBundle, t: Treaty): void {
  const tpl = treatyTemplate(content, t.template);
  t.status = 'inForce';
  t.inForceTick = s.tick;
  t.expiryTick = tpl?.expiry != null ? s.tick + tpl.expiry : null;
  t.billId = null;
  refreshPacts(s);
}

/** A ratification bill: through the ordinary stages, under the treaty's own threshold. */
function treatyBill(
  s: WorldState,
  content: ContentBundle,
  t: Treaty,
  tpl: TreatyTemplateDef,
): Bill {
  const id = brand<BillId>(`bill:${s.politics.nextSeq}`);
  s.politics.nextSeq += 1;
  const partner = t.parties[0] ? (s.world.nations[t.parties[0]]?.name ?? t.parties[0]) : '';
  const bill: Bill = {
    id,
    title: content.diplomacy.billTitle.replace('{treaty}', tpl.title).replace('{partner}', partner),
    sponsor: s.player.actorId,
    ministry: s.institutions.executive.headOfGovernment,
    clauses: [],
    amendments: [],
    status: 'Introduced',
    stageHistory: [
      { status: 'Draft', tick: s.tick, event: null },
      { status: 'Introduced', tick: s.tick, event: null },
    ],
    constitutionalRisk: 0,
    publicSalience: 0,
    tags: ['treaty', tpl.kind],
    riders: [],
    sunsetTick: null,
    position: { ...tpl.position },
    publicSupport: tpl.publicSupport,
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
    treaty: t.id,
  };
  s.laws.pipeline.push(bill);
  return bill;
}

export interface SignArgs {
  template: string;
  parties: NationId[];
  player: boolean;
  annex: string | null;
  /** Makes the id unique (a verb's seq, or 'start'). */
  key: string;
  /** Already in force (a treaty the world starts with). */
  inForce?: boolean;
}

/** Sign a treaty. Returns it, or a reason it cannot be signed. */
export function signTreaty(s: WorldState, content: ContentBundle, a: SignArgs): Treaty | string {
  const tpl = treatyTemplate(content, a.template);
  if (!tpl) return `unknown treaty ${a.template}`;
  const id = brand<TreatyId>(`treaty:${tpl.id}:${a.key}`);
  if (s.world.treaties[id]) return `treaty ${id} exists`;
  const annexDef = a.annex ? content.diplomacy.annexes.find((x) => x.id === a.annex) : undefined;
  const t: Treaty = {
    id,
    kind: tpl.kind,
    parties: [...a.parties].sort(),
    clauses: clausesOf(tpl),
    expiryTick: null,
    ratification: { required: tpl.ratification.required, threshold: ratificationRule(s, tpl) },
    secretAnnexes: annexDef
      ? [
          {
            id: annexDef.id,
            text: annexDef.labelKey,
            obliges: 'all',
            test: null,
            deadline: null,
            breaksOn: [],
            trigger: null,
            status: 'active',
            breaches: 0,
          },
        ]
      : [],
    template: tpl.id,
    player: a.player,
    status: 'signed',
    signedTick: s.tick,
    inForceTick: null,
    billId: null,
    vote: null,
    annex: annexDef?.id ?? null,
    secretId: null,
    incidents: [],
    breaches: 0,
  };
  s.world.treaties = { ...s.world.treaties, [id]: t };
  if (annexDef && a.player) {
    const r = rngStream(s.rng, 'world').fork(`annex|${id}`);
    const [lo, hi] = annexDef.evidence;
    const secretId = brand<SecretId>(`secret:annex:${id}`);
    const holders = t.parties
      .map((p) => s.world.nations[p]?.leader)
      .filter((x): x is NonNullable<typeof x> => !!x && !!s.actors[x]);
    s.info.secrets.push({
      id: secretId,
      fact: { topic: 'secret_annex', subject: id, value: annexDef.id },
      about: [s.player.actorId, ...t.parties],
      holders: [s.player.actorId, ...holders].sort(),
      evidence: Math.round(lo + (hi - lo) * r.next()),
      damage: { ...annexDef.damage },
      leakPressure: 0,
      expiresTick: null,
      revealedTick: null,
      heldSince: s.tick,
      buriedUntil: null,
      buried: false,
      storyId: null,
    });
    t.secretId = secretId;
  }
  if (a.inForce || !a.player || !tpl.ratification.required) enterForce(s, content, t);
  else t.billId = treatyBill(s, content, t, tpl).id;
  return t;
}

// ---------------------------------------------------------------------------------------------
// Ratification (called from the legislative procedure)
// ---------------------------------------------------------------------------------------------

/** The vote rule for a bill: a treaty's own, else the constitution's passage rule. */
export function billThreshold(s: WorldState, b: Bill): ThresholdRule {
  const t = b.treaty ? s.world.treaties[b.treaty] : undefined;
  return t ? t.ratification.threshold : s.constitution.procedure.passage;
}

/** Record a ratification vote on the treaty (the tally stays with it). */
export function noteRatificationVote(s: WorldState, b: Bill, record: VoteRecord): void {
  const t = b.treaty ? s.world.treaties[b.treaty] : undefined;
  if (t) t.vote = { tally: { ...record.tally }, passed: record.passed };
}

/** Record a vote from the second chamber (its tally replaces the first's when it fails). */
export function noteRatificationTally(
  s: WorldState,
  b: Bill,
  tally: { yes: number; no: number; abstain: number },
  passed: boolean,
): void {
  const t = b.treaty ? s.world.treaties[b.treaty] : undefined;
  if (t && (!passed || !t.vote)) t.vote = { tally: { ...tally }, passed };
}

export interface RatificationOutcome {
  kind: 'TreatyRatified' | 'TreatyRejected';
  data: EventDataMap['TreatyRatified'];
}

/**
 * Settle treaty bills at the end of the Resolution phase: enacted ones bring the treaty into
 * force, killed ones reject it (the partner remembers). Both leave the pipeline.
 */
export function settleRatifications(
  s: WorldState,
  content: ContentBundle,
  enacted: readonly Bill[],
): RatificationOutcome[] {
  const out: RatificationOutcome[] = [];
  const settle = (b: Bill, ok: boolean): void => {
    const t = b.treaty ? s.world.treaties[b.treaty] : undefined;
    if (!t || t.status !== 'signed') return;
    const tally = t.vote?.tally ?? { yes: 0, no: 0, abstain: 0 };
    if (ok) enterForce(s, content, t);
    else {
      t.status = 'rejected';
      t.billId = null;
      for (const p of t.parties) {
        const n = s.world.nations[p];
        if (n)
          n.relationToPlayer.trust = round2(
            clamp(n.relationToPlayer.trust + content.diplomacy.rejection.trust, 0, 100),
          );
      }
    }
    out.push({
      kind: ok ? 'TreatyRatified' : 'TreatyRejected',
      data: {
        treaty: t.id,
        template: t.template,
        parties: [...t.parties],
        tally: { ...tally },
        threshold: { ...t.ratification.threshold },
      },
    });
  };
  for (const b of enacted) if (b.treaty) settle(b, true);
  const killed = s.laws.pipeline.filter((b) => b.treaty && b.status === 'Killed');
  for (const b of killed) settle(b, false);
  if (killed.length > 0) s.laws.pipeline = s.laws.pipeline.filter((b) => !killed.includes(b));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Aftermath upkeep
// ---------------------------------------------------------------------------------------------

function inForceOf(content: ContentBundle, t: Treaty): InForceDef[] {
  const tpl = treatyTemplate(content, t.template);
  const annex = t.annex ? content.diplomacy.annexes.find((x) => x.id === t.annex) : undefined;
  return [tpl?.inForce, annex?.inForce].filter((x): x is InForceDef => !!x);
}

/** Apply the treaty's per-cycle effects; returns the export demand it adds. */
function applyInForce(s: WorldState, content: ContentBundle, t: Treaty): number {
  if (!t.player) return 0;
  let demand = 0;
  const soc = s.nation.society;
  for (const e of inForceOf(content, t)) {
    demand += e.demand ?? 0;
    for (const p of t.parties) {
      const n = s.world.nations[p];
      if (!n) continue;
      const rel = n.relationToPlayer;
      if (e.trust) rel.trust = round2(clamp(rel.trust + e.trust, 0, 100));
      if (e.tension) rel.tension = round2(clamp(rel.tension + e.tension, 0, 100));
      if (e.tradeDependence)
        rel.tradeDependence = round2(clamp(rel.tradeDependence + e.tradeDependence, 0, 100));
      if (e.partnerGrowth) n.econ.growth = round2(n.econ.growth + e.partnerGrowth);
    }
    if (e.borderCooling) {
      const bt = s.nation.security.borderTension;
      for (const id of nationIds(s))
        if (!t.parties.includes(id) && bt[id] !== undefined)
          bt[id] = round2(clamp((bt[id] ?? 0) - e.borderCooling, 0, 100));
    }
    if (e.approval) soc.approval = round2(clamp(soc.approval + e.approval, 0, 100));
  }
  return demand;
}

/** You broke a clause: the partners' trust and a grudge; too many and the treaty breaks. */
function breach(
  s: WorldState,
  content: ContentBundle,
  t: Treaty,
  c: TreatyClause,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const B = content.diplomacy.breach;
  c.breaches += 1;
  t.breaches += 1;
  for (const p of t.parties) {
    const n = s.world.nations[p];
    if (!n) continue;
    n.relationToPlayer.trust = round2(clamp(n.relationToPlayer.trust + B.trust, 0, 100));
    addGrudge(s, content, n, 'player', `treaty:${c.id}`);
  }
  emit(emitter, cause, 'TreatyBreached', { treaty: t.id, clause: c.id, breaches: t.breaches });
  if (t.breaches >= B.maxBreaches && t.status === 'inForce') {
    t.status = 'broken';
    for (const x of [...t.clauses, ...t.secretAnnexes]) x.status = 'breached';
    refreshPacts(s);
    emit(emitter, cause, 'TreatyBroken', { treaty: t.id, by: 'player' });
  }
}

/** Clauses that oblige the player and carry a test: a failing test is a breach (once per fall). */
function testClauses(
  s: WorldState,
  content: ContentBundle,
  t: Treaty,
  events: readonly GameEvent[],
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const env = { state: s, events, plan: null };
  for (const c of t.clauses) {
    if (!c.test || c.obliges === 'partners' || t.status !== 'inForce') continue;
    const ok = evaluate(c.test, env);
    if (!ok && c.status === 'active') {
      c.status = 'breached';
      breach(s, content, t, c, emitter, cause);
    } else if (ok && c.status === 'breached' && t.status === 'inForce') c.status = 'active';
  }
}

/** Rivals with spies in your country may learn a secret annex (and then hold it). */
function spreadAnnex(s: WorldState, content: ContentBundle, t: Treaty): void {
  const sec = t.secretId ? s.info.secrets.find((x) => x.id === t.secretId) : undefined;
  if (!sec || sec.revealedTick !== null) return;
  const X = content.diplomacy.exposure;
  for (const id of nationIds(s)) {
    if (t.parties.includes(id)) continue;
    const n = s.world.nations[id];
    if (!n || !s.actors[n.leader] || sec.holders.includes(n.leader)) continue;
    const hostile =
      n.beliefs.hostility >= X.hostilityFrom || n.archetype === 'rival' || n.archetype === 'pariah';
    if (!hostile) continue;
    const p = X.learnBase + n.intel.penetrationOfPlayer * X.perPenetration;
    if (rngStream(s.rng, 'world').fork(`annex|${s.tick}|${t.id}|${id}`).next() < p)
      sec.holders = [...sec.holders, n.leader].sort();
  }
}

function trustOf(n: ForeignNation, other: string): number {
  if (other === 'player') return n.relationToPlayer.trust;
  return n.relations[other as NationId]?.trust ?? 50;
}

function tensionBetween(s: WorldState, a: NationId, b: NationId): number {
  return Math.max(
    s.world.nations[a]?.relations[b]?.tension ?? 0,
    s.world.nations[b]?.relations[a]?.tension ?? 0,
  );
}

/** Is `victim` under attack by `aggressor`, and has an earlier attack ended? */
function attackState(
  s: WorldState,
  content: ContentBundle,
  aggressor: NationId,
  victim: string,
): { attacked: boolean; ended: boolean } {
  const P = content.diplomacy.pacts;
  if (victim === 'player') {
    const level = LADDER.indexOf(s.nation.security.escalation[aggressor] ?? 'none');
    const line = LADDER.indexOf(P.playerEscalation);
    return { attacked: level >= line, ended: level < line };
  }
  const t = tensionBetween(s, aggressor, victim as NationId);
  return { attacked: t >= P.nationTension, ended: t < P.nationTension - P.rearmGap };
}

/** A defense trigger fires: every other party owes the victim. */
function firePact(
  s: WorldState,
  content: ContentBundle,
  t: Treaty,
  aggressor: NationId,
  victim: string,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const P = content.diplomacy.pacts;
  emit(emitter, cause, 'PactTriggered', { treaty: t.id, aggressor, victim });
  const owers: string[] = [...t.parties, ...(t.player ? ['player'] : [])].filter(
    (p) => p !== victim,
  );
  for (const p of owers) {
    const ob: Obligation = {
      id: `obl:${t.id}:${s.tick}:${p}`,
      treaty: t.id,
      party: p,
      aggressor,
      victim,
      sinceTick: s.tick,
      dueTick: s.tick + P.playerDue,
      status: 'open',
    };
    if (p === 'player') {
      s.world.obligations = [...s.world.obligations, ob];
      emit(emitter, cause, 'ObligationIncurred', {
        treaty: t.id,
        aggressor,
        victim,
        dueTick: ob.dueTick,
      });
      continue;
    }
    const n = s.world.nations[p as NationId];
    if (!n) continue;
    const H = P.honour;
    const chance =
      H.base +
      (trustOf(n, victim) - 50) * H.perTrust +
      (victim === 'player' ? (n.beliefs.reliability - 50) * H.perReliability : 0);
    const roll = rngStream(s.rng, 'world').fork(`pact|${s.tick}|${t.id}|${p}`).next();
    if (roll < clamp(chance, 0, 1)) {
      ob.status = 'honoured';
      const S = P.support;
      const rel = n.relations[aggressor];
      if (rel) rel.tension = round2(clamp(rel.tension + S.tension, 0, 100));
      const back = s.world.nations[aggressor]?.relations[n.id];
      if (back) back.tension = round2(clamp(back.tension + S.tension, 0, 100));
      if (victim === 'player') {
        const bt = s.nation.security.borderTension;
        bt[aggressor] = round2(clamp((bt[aggressor] ?? 0) + S.border, 0, 100));
        const soc = s.nation.society;
        soc.approval = round2(clamp(soc.approval + S.approval, 0, 100));
        n.relationToPlayer.trust = round2(clamp(n.relationToPlayer.trust + S.trust, 0, 100));
      } else {
        const vr = n.relations[victim as NationId];
        if (vr) vr.trust = round2(clamp(vr.trust + S.trust, 0, 100));
      }
      s.world.log = [
        ...s.world.log,
        {
          tick: s.tick,
          nation: n.id,
          action: 'pact_support',
          target: aggressor,
          success: true,
          seen: true,
          utility: 0,
        },
      ].slice(-content.foreign.engine.logKeep);
      emit(emitter, cause, 'PactHonoured', { treaty: t.id, nation: n.id, aggressor, victim });
    } else {
      ob.status = 'broken';
      if (victim === 'player') {
        const A = P.abandoned;
        const soc = s.nation.society;
        soc.approval = round2(clamp(soc.approval + A.approval, 0, 100));
        for (const id of nationIds(s)) {
          const o = s.world.nations[id];
          if (o) o.beliefs.resolve = round2(clamp(o.beliefs.resolve + A.resolve, 0, 100));
        }
      }
      emit(emitter, cause, 'PactAbandoned', { treaty: t.id, nation: n.id, aggressor, victim });
    }
    s.world.obligations = [...s.world.obligations, ob];
  }
}

function watchPact(
  s: WorldState,
  content: ContentBundle,
  t: Treaty,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  if (!t.clauses.some((c) => c.trigger === 'attack')) return;
  const victims: string[] = [...t.parties, ...(t.player ? ['player'] : [])];
  for (const victim of victims)
    for (const aggressor of nationIds(s)) {
      if (t.parties.includes(aggressor)) continue;
      const st = attackState(s, content, aggressor, victim);
      const inc = t.incidents.find(
        (i) => i.active && i.aggressor === aggressor && i.victim === victim,
      );
      if (st.attacked && !inc) {
        t.incidents = [...t.incidents, { aggressor, victim, tick: s.tick, active: true }];
        firePact(s, content, t, aggressor, victim, emitter, cause);
      } else if (inc && st.ended) inc.active = false;
    }
  const live = t.incidents.filter((i) => i.active);
  const done = t.incidents.filter((i) => !i.active).slice(-6);
  t.incidents = [...live, ...done].sort((a, b) => a.tick - b.tick);
}

/** Your obligations past due are broken. */
function settleObligations(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const K = content.diplomacy.pacts.broken;
  for (const ob of s.world.obligations) {
    if (ob.party !== 'player' || ob.status !== 'open' || s.tick <= ob.dueTick) continue;
    ob.status = 'broken';
    const soc = s.nation.society;
    soc.approval = round2(clamp(soc.approval + K.approval, 0, 100));
    const victim = s.world.nations[ob.victim as NationId];
    if (victim) {
      victim.relationToPlayer.trust = round2(
        clamp(victim.relationToPlayer.trust + K.trust, 0, 100),
      );
      addGrudge(s, content, victim, 'player', 'pact');
    }
    for (const id of nationIds(s)) {
      const n = s.world.nations[id];
      if (n) n.beliefs.reliability = round2(clamp(n.beliefs.reliability + K.reliability, 0, 100));
    }
    emit(emitter, cause, 'ObligationBroken', {
      treaty: ob.treaty,
      aggressor: ob.aggressor,
      victim: ob.victim,
    });
    const t = s.world.treaties[ob.treaty];
    const c = t?.clauses.find((x) => x.trigger === 'attack');
    if (t && c && t.status === 'inForce') breach(s, content, t, c, emitter, cause);
  }
  const open = s.world.obligations.filter((o) => o.status === 'open');
  const done = s.world.obligations.filter((o) => o.status !== 'open').slice(-12);
  s.world.obligations = [...open, ...done].sort((a, b) =>
    a.sinceTick !== b.sinceTick ? a.sinceTick - b.sinceTick : a.id < b.id ? -1 : 1,
  );
}

/** Aftermath: every treaty in force, by id. Returns the export demand treaties add. */
export function treatyUpkeep(
  s: WorldState,
  content: ContentBundle,
  events: readonly GameEvent[],
  emitter: Emitter | null,
  cause: GameEvent | null,
): number {
  let demand = 0;
  const ids = (Object.keys(s.world.treaties) as TreatyId[]).sort();
  for (const id of ids) {
    const t = s.world.treaties[id];
    // A ratification bill withdrawn from the legislature: the treaty dies unratified.
    if (t && t.status === 'signed' && t.billId && !s.laws.pipeline.some((b) => b.id === t.billId)) {
      t.status = 'rejected';
      t.billId = null;
    }
    if (!t || t.status !== 'inForce') continue;
    if (t.expiryTick !== null && s.tick >= t.expiryTick) {
      t.status = 'expired';
      for (const c of [...t.clauses, ...t.secretAnnexes])
        if (c.status === 'active') c.status = 'expired';
      refreshPacts(s);
      emit(emitter, cause, 'TreatyExpired', { treaty: t.id });
      continue;
    }
    demand += applyInForce(s, content, t);
    if (t.player) {
      testClauses(s, content, t, events, emitter, cause);
      spreadAnnex(s, content, t);
    }
    if (t.status === 'inForce') watchPact(s, content, t, emitter, cause);
  }
  settleObligations(s, content, emitter, cause);
  return round2(demand);
}

// ---------------------------------------------------------------------------------------------
// Your acts against treaty partners and aggressors
// ---------------------------------------------------------------------------------------------

/** The key a verb is known by in clauses: the verb id, or `diplomacy:<act>`. */
export function actKey(item: QueuedVerb): string {
  const act = item.params['act'];
  return item.verb === 'diplomacy' && typeof act === 'string' ? `diplomacy:${act}` : item.verb;
}

/** After a player verb on a nation: clauses it breaches, obligations it honours. */
export function treatyAfterVerb(
  s: WorldState,
  content: ContentBundle,
  item: QueuedVerb,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  if (item.side !== 'player' || item.target.kind !== 'nation') return;
  const target = item.target.id as NationId;
  const key = actKey(item);
  for (const t of playerTreaties(s, ['inForce'])) {
    if (!t.parties.includes(target)) continue;
    for (const c of t.clauses)
      if (c.obliges !== 'partners' && c.breaksOn.includes(key) && t.status === 'inForce')
        breach(s, content, t, c, emitter, cause);
  }
  if (!content.diplomacy.pacts.honouredBy.includes(key)) return;
  for (const ob of s.world.obligations) {
    if (ob.party !== 'player' || ob.status !== 'open' || ob.aggressor !== target) continue;
    ob.status = 'honoured';
    const victim = s.world.nations[ob.victim as NationId];
    if (victim)
      victim.relationToPlayer.trust = round2(
        clamp(victim.relationToPlayer.trust + content.diplomacy.pacts.support.trust, 0, 100),
      );
    emit(emitter, cause, 'ObligationHonoured', {
      treaty: ob.treaty,
      aggressor: ob.aggressor,
      victim: ob.victim,
    });
  }
}

/** World generation and the v14 -> v15 migration: the template's treaties, already in force. */
export function seedTreaties(s: WorldState, content: ContentBundle): void {
  const template = content.nations.find((t) => t.id === s.templateId);
  if (!template) return;
  template.treaties.forEach((x, i) => {
    const parties = x.parties
      .map((p) => brand<NationId>(`nation:${p}`))
      .filter((p) => s.world.nations[p]);
    if (parties.length === 0) return;
    signTreaty(s, content, {
      template: x.template,
      parties,
      player: x.player,
      annex: null,
      key: `start:${i}`,
      inForce: true,
    });
  });
}
