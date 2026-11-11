/**
 * Advisors who disagree and sometimes lie (section 7). Each Briefing, office holders listed in
 * content give advice items: they read the real situation, then distort it by their interest
 * and honesty (omit, exaggerate, understate, redirect blame, recommend what helps them). Every
 * distortion carries a tell the player can learn to read; observation raises the chance it
 * surfaces. A captured advisor may run the long con: good advice for a few cycles, then one
 * fatal item. Truth stays in state; the view shows only claims and surfaced tells.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { hashToUnit } from '../hash';
import { clamp } from '../math';
import { rngStream } from '../rng';
import type { ActorId, FactionId, OfficeId } from '../state/ids';
import type { Actor, AdviceItem, Spin, TargetRef, WorldState } from '../state/types';
import type { GameEvent } from '../engine/events';
import { resolvePath } from '../plans/condition';
import { neighbors } from './graph';
import { addMemoryNote } from './notes';
import { adjustRelation } from './memory';
import { emitAt, type VerbCtx } from '../verbs/pipeline';
import { targetKey } from '../verbs/targets';

/** Metrics where a higher value is worse news (understating them means lowering them). */
const HIGHER_IS_WORSE = /unrest|inflation|unemployment|deficit|debtToGdp|cri|corruption|bondYield/;

function truthOf(s: WorldState, topic: string): number {
  const v = resolvePath({ state: s, events: [], plan: null }, topic);
  return typeof v === 'number' ? v : 0;
}

/** The advisor's honest recommendation for a topic. */
function honestAdvice(s: WorldState, topic: string): { verb: string; target: TargetRef } {
  if (/unrest|stability/.test(topic)) {
    let worst: FactionId | null = null;
    for (const f of Object.keys(s.tension).sort() as FactionId[])
      if (worst === null || (s.tension[f]?.value ?? 0) > (s.tension[worst]?.value ?? 0)) worst = f;
    if (worst !== null) return { verb: 'concede', target: { kind: 'faction', id: worst } };
  }
  if (/cri/.test(topic)) {
    const chief = s.institutions.military.chiefOffice;
    const holder = chief ? s.institutions.offices[chief]?.holder : null;
    if (holder) return { verb: 'summon', target: { kind: 'actor', id: holder } };
  }
  if (/corruption|institutionalTrust/.test(topic))
    return { verb: 'audit', target: { kind: 'institution', id: 'bureaucracy' } };
  return { verb: 'declare', target: { kind: 'public', id: 'public' } };
}

function rivalOf(s: WorldState, a: Actor): ActorId | null {
  return (
    neighbors(s, a.id, ['rival']).find(
      (n) => s.actors[n.id]?.status === 'active' && n.id !== s.player.actorId,
    )?.id ?? null
  );
}

/** Probability this advisor distorts an item (section 7 acceptance 3 targets). */
export function distortChance(a: Actor, content: ContentBundle): number {
  const V = content.actorEngine.advisors;
  const base = clamp((V.honestyPivot - a.traits.honesty) / V.honestyPivot, 0, 1) * V.maxRate;
  const interested = a.goals.some(
    (g) => g.hidden || g.kind === 'gainOffice' || g.kind === 'removeRival',
  );
  return clamp(base + (interested ? V.interestBump : 0), 0, 1);
}

function pickSpin(s: WorldState, a: Actor, topic: string, ownPortfolio: boolean, u: number): Spin {
  if (a.goals.some((g) => g.kind === 'enrichSelf') && u < SELF_SERVING_SHARE) return 'selfServing';
  if (
    a.goals.some((g) => g.kind === 'removeRival' || g.kind === 'gainOffice') &&
    rivalOf(s, a) !== null &&
    u < BLAME_SHARE
  )
    return 'redirectBlame';
  if (ownPortfolio) return u < OMIT_SHARE ? 'omit' : 'understate';
  return 'exaggerate';
  void topic;
}
const SELF_SERVING_SHARE = 0.5;
const BLAME_SHARE = 0.6;
const OMIT_SHARE = 0.3;

const TELL_FOR: Record<Exclude<Spin, 'none'>, NonNullable<AdviceItem['tell']>['kind']> = {
  omit: 'contradiction',
  exaggerate: 'crossCheck',
  understate: 'crossCheck',
  redirectBlame: 'contradiction',
  selfServing: 'portrait',
};

/** Generate this Briefing's advice (replaces last cycle's items). */
export function issueAdvice(ctx: VerbCtx, parent: GameEvent): void {
  const { state: s, content } = ctx;
  const V = content.actorEngine.advisors;
  const items: AdviceItem[] = [];
  const gatekeeper = (Object.keys(s.actors).sort() as ActorId[])
    .map((id) => s.actors[id])
    .find((a) => a?.gatekeeper && a.status === 'active');
  for (const officeRaw of Object.keys(V.offices).sort()) {
    const office = s.institutions.offices[`office:${officeRaw}` as OfficeId];
    const a = office?.holder ? s.actors[office.holder] : undefined;
    if (!a || a.status !== 'active' || a.id === s.player.actorId) continue;
    const topics = V.offices[officeRaw] ?? [];
    const f = rngStream(s.rng, 'advice').fork(`t${s.tick}|${a.id}`);
    const topic = topics[Math.floor(f.next() * topics.length)] ?? topics[0];
    if (topic === undefined) continue;
    const truth = truthOf(s, topic);
    const honest = honestAdvice(s, topic);
    let spin: Spin = 'none';
    let claim = truth;
    let rec: AdviceItem['recommended'] = honest;
    let blame: ActorId | null = null;
    const worseUp = HIGHER_IS_WORSE.test(topic);
    const shift = Math.max(Math.abs(truth) * V.exaggerate, MIN_SHIFT);
    if (a.mode.kind === 'longCon') {
      if (s.tick >= a.mode.strikeTick) {
        // The strike: one fatal piece of advice, delivered with total confidence.
        spin = 'exaggerate';
        claim = truth + (worseUp ? 3 : -3) * shift;
        const loyal =
          neighbors(s, s.player.actorId).find((n) => s.actors[n.id]?.status === 'active')?.id ??
          null;
        rec = loyal
          ? { verb: 'isolate', target: { kind: 'actor', id: loyal } }
          : { verb: 'deploy', target: { kind: 'public', id: 'public' } };
        a.mode = { kind: 'normal' };
        ctx.emitter.emitFollowUp(
          parent,
          'ModeChanged',
          { actor: a.id, mode: 'normal' },
          { actors: [a.id] },
        );
      }
    } else if (f.next() < distortChance(a, content)) {
      spin = pickSpin(s, a, topic, true, f.next());
      switch (spin) {
        case 'understate':
          claim = truth + (worseUp ? -shift : shift);
          break;
        case 'exaggerate':
          claim = truth + (worseUp ? shift : -shift);
          break;
        case 'redirectBlame':
          blame = rivalOf(s, a);
          claim = truth + (worseUp ? shift : -shift);
          if (blame) rec = { verb: 'investigate', target: { kind: 'actor', id: blame } };
          break;
        case 'selfServing':
          rec = { verb: 'reward', target: { kind: 'actor', id: a.id } };
          break;
        default:
          break;
      }
    }
    const level = a.observation;
    const tell =
      spin === 'none'
        ? null
        : {
            kind: TELL_FOR[spin],
            surfaced: hashToUnit('tell', s.tick, a.id, topic) < (V.tellChanceByLevel[level] ?? 0),
          };
    let omitted = spin === 'omit';
    if (gatekeeper && gatekeeper.id !== a.id) {
      const pOmit =
        ((100 - gatekeeper.traits.honesty + gatekeeper.traits.ambition) / 2) *
        V.gatekeeperOmitPerPoint;
      if (hashToUnit('gate', s.tick, a.id) < pOmit) omitted = true;
    }
    items.push({
      id: `advice:${s.tick}:${a.id}`,
      tick: s.tick,
      advisor: a.id,
      topic,
      trueValue: round2(truth),
      claimValue: round2(claim),
      recommended: rec,
      confidence: round2(
        spin === 'none'
          ? clamp(0.5 + a.traits.competence / 200, 0, 1)
          : clamp(0.8 + a.traits.vanity / 500, 0, 1),
      ),
      spin,
      blame,
      tell,
      omitted,
      followed: null,
    });
  }
  s.actorSys.advice = items;
  emitAt(
    ctx,
    parent,
    'AdviceIssued',
    { items: items.length, omitted: items.filter((i) => i.omitted).length },
    [s.player.actorId],
  );
}

const MIN_SHIFT = 1;
const round2 = (x: number): number => Math.round(x * 100) / 100;

/**
 * Aftermath: did the player follow the advice? Following builds the advisor's trust;
 * ignoring them repeatedly builds resentment (section 7).
 */
export function reviewAdvice(ctx: VerbCtx, parent: GameEvent): void {
  const { state: s, content } = ctx;
  const V = content.actorEngine.advisors;
  for (const item of s.actorSys.advice) {
    if (item.omitted || item.recommended === null || item.followed !== null) continue;
    const a = s.actors[item.advisor];
    if (!a) continue;
    const key = targetKey(item.recommended.target);
    const followed = s.verbs.history.some(
      (r) =>
        r.tick === s.tick &&
        r.side === 'player' &&
        r.verb === item.recommended?.verb &&
        r.targetKey === key,
    );
    item.followed = followed;
    if (followed) {
      a.ignoredAdvice = 0;
      adjustRelation(s, a.id, s.player.actorId, 'trust', V.followTrust, content);
    } else {
      a.ignoredAdvice += 1;
      if (a.ignoredAdvice >= V.ignoreAfter) {
        a.ignoredAdvice = 0;
        addMemoryNote(ctx.emitter, parent, {
          observer: a.id,
          other: s.player.actorId,
          kind: 'snub',
          magnitude: V.ignoreMagnitude,
          known: true,
          act: -1,
        });
      }
    }
    ctx.emitter.emitFollowUp(
      parent,
      'AdviceReviewed',
      { advisor: a.id, followed },
      { actors: [a.id] },
    );
  }
}

/** Captured advisors may enter the long con (a scripted behavior mode, section 7). */
export function maybeStartLongCon(ctx: VerbCtx, parent: GameEvent): void {
  const { state: s, content } = ctx;
  const L = content.actorEngine.advisors.longCon;
  for (const officeRaw of Object.keys(content.actorEngine.advisors.offices).sort()) {
    const holder = s.institutions.offices[`office:${officeRaw}` as OfficeId]?.holder;
    const a = holder ? s.actors[holder] : undefined;
    if (!a || a.mode.kind !== 'normal' || a.status !== 'active') continue;
    const captured =
      a.traits.foreignInfluence >= L.foreignInfluenceAbove ||
      s.flags.byKey[`blackmailed:${a.id}`] !== undefined;
    if (!captured) continue;
    const f = rngStream(s.rng, 'advice').fork(`t${s.tick}|con|${a.id}`);
    if (f.next() >= L.enterChance) continue;
    const span = L.buildCycles[1] - L.buildCycles[0] + 1;
    a.mode = {
      kind: 'longCon',
      sinceTick: s.tick,
      strikeTick: s.tick + L.buildCycles[0] + Math.floor(f.next() * span),
    };
    ctx.emitter.emitFollowUp(
      parent,
      'ModeChanged',
      { actor: a.id, mode: 'longCon' },
      { actors: [a.id] },
    );
  }
}
