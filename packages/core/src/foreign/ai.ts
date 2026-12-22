/**
 * The world update loop's steps 2, 3, and 5 (section 13, M10 slice 4): each nation's goal engine
 * picks at most one action a cycle from the content table, scored by
 * `utility = expectedGain x successChance - cost - exposure x penalty` plus terms read from its
 * beliefs about the player (built from visible behaviour only) and its grudges. Diplomatic events
 * follow from the actions (a sanction package that bloc members may join). Covert acts are
 * fogged: the player learns of them only through the fog roll.
 *
 * `foreignAfterVerb` is the other half: the player's visible acts toward nations (folding under
 * sanctions, hostility, breaking with the bloc) shape those beliefs.
 *
 * Deterministic: forks of the `world` stream keyed by tick and nation.
 */
import type { ContentBundle, ForeignActionDef } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { plantFlag } from '../flags';
import { emitTemplate } from '../flags/templates';
import { clamp } from '../math';
import { foreignMoneyFlag } from '../politics/elections';
import { rngStream, type RngStream } from '../rng';
import type { NationId, PartyId } from '../state/ids';
import type { ForeignNation, NationGoal, QueuedVerb, WorldState } from '../state/types';
import { nationIdeologyGap } from './setup';
import { treatyAfterVerb } from './treaties';
import { addGrudge, grudgeOf, nationIds, sanctionersOf } from './world';

/** Math.round without -0 (saves have no -0). */
const r0 = (x: number): number => Math.round(x) + 0;

const round2 = (x: number): number => Math.round(x * 100) / 100 + 0;
const round3 = (x: number): number => Math.round(x * 1000) / 1000 + 0;

// ---------------------------------------------------------------------------------------------
// Reading the world from one nation's seat
// ---------------------------------------------------------------------------------------------

function trustIn(n: ForeignNation, t: string): number {
  return t === 'player' ? n.relationToPlayer.trust : (n.relations[t as NationId]?.trust ?? 50);
}

function tensionWith(s: WorldState, n: ForeignNation, t: string): number {
  return t === 'player'
    ? Math.max(n.relationToPlayer.tension, s.nation.security.borderTension[n.id] ?? 0)
    : (n.relations[t as NationId]?.tension ?? 0);
}

function gdpOf(s: WorldState, t: string): number {
  return t === 'player' ? s.nation.econ.gdp : (s.world.nations[t as NationId]?.econ.gdp ?? 0);
}

function stabilityOf(s: WorldState, t: string): number {
  return t === 'player'
    ? s.nation.society.stability
    : (s.world.nations[t as NationId]?.domesticStability ?? 50);
}

/** The bloc this nation leads, if any. */
function ledBloc(s: WorldState, n: ForeignNation) {
  return s.world.blocs.find((b) => b.leader === n.id) ?? null;
}

function sameBloc(s: WorldState, n: ForeignNation, t: string): boolean {
  return s.world.blocs.some((b) => {
    const has = (x: string): boolean =>
      x === 'player' ? b.player : b.leader === x || b.members.includes(x as NationId);
    return has(n.id) && has(t);
  });
}

function isAlly(s: WorldState, content: ContentBundle, n: ForeignNation, t: string): boolean {
  return sameBloc(s, n, t) || trustIn(n, t) >= content.foreign.targeting.allyTrustFrom;
}

/** A defection from the bloc this nation leads, recent enough to answer. */
export function recentDefection(s: WorldState, content: ContentBundle, n: ForeignNation): boolean {
  const bloc = ledBloc(s, n);
  if (!bloc || !bloc.player) return false;
  return s.world.defections.some(
    (d) => d.bloc === bloc.id && s.tick - d.tick < content.foreign.bloc.window,
  );
}

/** How well a target fits a goal: 1 if it is what the goal is about, else `near`. */
function goalFit(
  s: WorldState,
  content: ContentBundle,
  n: ForeignNation,
  g: NationGoal,
  t: string,
): number {
  const T = content.foreign.targeting;
  let fits = false;
  switch (g.kind) {
    case 'blocCohesion':
      fits = t === 'player' && recentDefection(s, content, n);
      break;
    case 'containRival':
      fits = trustIn(n, t) < T.rivalTrustBelow;
      break;
    case 'defendAllies':
      fits = isAlly(s, content, n, t);
      break;
    case 'probeWeakness':
      fits = t === 'player' || stabilityOf(s, t) < T.weakStabilityBelow;
      break;
    case 'securePorts':
    case 'extractResources':
      fits = gdpOf(s, t) >= T.tradeGdpShare * n.econ.gdp || n.archetype !== 'hegemon';
      break;
    case 'spreadModel': {
      const ideo = t === 'player' ? null : (s.world.nations[t as NationId]?.ideology ?? null);
      fits = ideo === null ? trustIn(n, t) >= 40 : nationIdeologyGap(n.ideology, ideo) < 40;
      break;
    }
    case 'hedge':
      fits = trustIn(n, t) < 55 && gdpOf(s, t) >= T.tradeGdpShare * n.econ.gdp;
      break;
    case 'domesticDistraction':
      fits = trustIn(n, t) < T.rivalTrustBelow;
      break;
    case 'capture':
      fits = t === 'player' || stabilityOf(s, t) < T.weakStabilityBelow;
      break;
  }
  if (!fits) return T.near;
  if (g.kind === 'domesticDistraction')
    return clamp((T.distractionPivot - n.domesticStability) / T.distractionPivot, 0, 1);
  return 1;
}

/** Does the action's `needs` hold for this target? */
function needsHold(
  s: WorldState,
  content: ContentBundle,
  n: ForeignNation,
  a: ForeignActionDef,
  t: string,
): boolean {
  const N = a.needs;
  if (N.stronger && !(n.archetype === 'hegemon' || n.econ.gdp >= 2 * gdpOf(s, t))) return false;
  const sanctioning = sanctionersOf(s, t).includes(n.id);
  if (N.sanctioning && !sanctioning) return false;
  if (N.notSanctioning && sanctioning) return false;
  if (N.neighbour) {
    const other = t === 'player' ? null : s.world.nations[t as NationId];
    if (n.distance !== 1 || (other && other.distance !== 1)) return false;
  }
  if (N.ally && !isAlly(s, content, n, t)) return false;
  if (N.tensionFrom !== undefined && tensionWith(s, n, t) < N.tensionFrom) return false;
  if (N.tensionBelow !== undefined && tensionWith(s, n, t) >= N.tensionBelow) return false;
  if (N.grudgeBelow !== undefined && grudgeOf(n, t) >= N.grudgeBelow) return false;
  if (N.criFrom !== undefined && s.derived.cri < N.criFrom) return false;
  return true;
}

export interface ScoredAction {
  action: string;
  target: string;
  utility: number;
}

/** Every action this nation could take this cycle, with its utility (before noise). */
export function scoreActions(
  s: WorldState,
  content: ContentBundle,
  n: ForeignNation,
): ScoredAction[] {
  const F = content.foreign;
  const out: ScoredAction[] = [];
  const others = nationIds(s).filter((id) => id !== n.id && s.world.nations[id]);
  // Variety: the same action again soon is worth less (nations do not repeat themselves forever).
  const recent = new Map<string, number>();
  for (const x of s.world.log)
    if (x.nation === n.id && s.tick - x.tick < F.engine.repeatWindow)
      recent.set(x.action, (recent.get(x.action) ?? 0) + 1);
  for (const a of F.actions) {
    const targets: string[] = [
      ...(a.target.includes('player') ? ['player'] : []),
      ...(a.target.includes('nation') ? others.map(String) : []),
    ];
    for (const t of targets) {
      if (!needsHold(s, content, n, a, t)) continue;
      let gain = 0;
      for (const g of n.goals)
        gain += g.weight * (a.serves[g.kind] ?? 0) * goalFit(s, content, n, g, t);
      let u = gain * a.success - a.cost - a.covert * F.engine.exposurePenalty;
      if (t === 'player') {
        const b = n.beliefs;
        u += (a.belief.lowResolve ?? 0) * ((50 - b.resolve) / 50);
        u += (a.belief.hostility ?? 0) * ((b.hostility - 50) / 50);
      }
      if (a.hostile) {
        const W = F.engine.warAversion;
        u += F.engine.perGrudge * grudgeOf(n, t);
        u -= W.weight * Math.max(0, (tensionWith(s, n, t) - W.from) / W.span);
      }
      u -= F.engine.repeatPenalty * (recent.get(a.id) ?? 0);
      out.push({ action: a.id, target: t, utility: round3(u) });
    }
  }
  return out;
}

/** Pick: the best option once each gets noise; null below the threshold. */
export function chooseAction(
  s: WorldState,
  content: ContentBundle,
  n: ForeignNation,
  r: RngStream,
): ScoredAction | null {
  const E = content.foreign.engine;
  let best: ScoredAction | null = null;
  let bestU = -Infinity;
  for (const o of scoreActions(s, content, n)) {
    const u = o.utility + E.noise * r.next();
    if (u > bestU) {
      bestU = u;
      best = o;
    }
  }
  return best && bestU >= E.threshold ? best : null;
}

// ---------------------------------------------------------------------------------------------
// Resolving an action
// ---------------------------------------------------------------------------------------------

/** A nation (or the player) joins sanctions on a target, opening a regime if none runs. */
export function sanctionOn(s: WorldState, by: NationId | 'player', target: string): boolean {
  let reg = s.world.sanctions.find((x) => x.target === target && x.liftedTick === null);
  if (!reg) {
    reg = {
      id: `sanctions:${target}:${s.tick}`,
      target,
      by: [],
      sinceTick: s.tick,
      liftedTick: null,
      player: false,
    };
    s.world.sanctions = [...s.world.sanctions, reg];
  }
  if (by === 'player') {
    if (reg.player) return false;
    reg.player = true;
    return true;
  }
  if (reg.by.includes(by)) return false;
  reg.by = [...reg.by, by].sort();
  return true;
}

/** A nation (or the player) stops sanctioning a target; the regime ends when no one is left. */
export function liftSanction(s: WorldState, by: NationId | 'player', target: string): boolean {
  const reg = s.world.sanctions.find((x) => x.target === target && x.liftedTick === null);
  if (!reg) return false;
  if (by === 'player') {
    if (!reg.player) return false;
    reg.player = false;
  } else {
    if (!reg.by.includes(by)) return false;
    reg.by = reg.by.filter((x) => x !== by);
  }
  if (reg.by.length === 0 && !reg.player) reg.liftedTick = s.tick;
  // Keep only the regimes still running and the last few lifted ones.
  const live = s.world.sanctions.filter((x) => x.liftedTick === null);
  const done = s.world.sanctions.filter((x) => x.liftedTick !== null).slice(-6);
  s.world.sanctions = [...live, ...done].sort((a, b) => (a.id < b.id ? -1 : 1));
  return true;
}

/** Step 3: a bloc leader's sanctions call its members to join. */
function sanctionPackage(
  s: WorldState,
  content: ContentBundle,
  leader: ForeignNation,
  target: string,
  r: RngStream,
): NationId[] {
  const J = content.foreign.bloc.joinSanctions;
  const bloc = ledBloc(s, leader);
  if (!bloc) return [];
  const joined: NationId[] = [];
  for (const m of bloc.members) {
    if (m === target) continue;
    const mem = s.world.nations[m];
    if (!mem) continue;
    const p = J.base + (trustIn(mem, leader.id) - 50) * J.perTrust;
    if (r.next() < clamp(p, 0, 1) && sanctionOn(s, m, target)) joined.push(m);
  }
  return joined;
}

function bump(
  rel: { trust: number; tension: number; tradeDependence: number },
  e: ForeignActionDef['effect'],
): void {
  if (e.trust !== undefined) rel.trust = round2(clamp(rel.trust + e.trust, 0, 100));
  if (e.tension !== undefined) rel.tension = round2(clamp(rel.tension + e.tension, 0, 100));
  if (e.tradeDependence !== undefined)
    rel.tradeDependence = round2(clamp(rel.tradeDependence + e.tradeDependence, 0, 100));
}

/** The opposition party closest to a nation's ideology (who it would fund). */
function closestOpposition(s: WorldState, n: ForeignNation): PartyId | null {
  const opp = (Object.keys(s.parties) as PartyId[])
    .sort()
    .filter((p) => s.parties[p] && !s.parties[p]?.inGovernment);
  let best: PartyId | null = null;
  let bestD = Infinity;
  for (const p of opp) {
    const party = s.parties[p];
    if (!party) continue;
    const d = nationIdeologyGap(n.ideology, party.ideology);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** Apply a successful action's effects. */
function applyEffect(
  s: WorldState,
  content: ContentBundle,
  n: ForeignNation,
  a: ForeignActionDef,
  t: string,
  r: RngStream,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const e = a.effect;
  if (t === 'player') {
    bump(n.relationToPlayer, { ...e, tension: undefined });
    if (e.tension !== undefined) {
      const bt = s.nation.security.borderTension;
      bt[n.id] = round2(clamp((bt[n.id] ?? 0) + e.tension, 0, 100));
    }
    if (e.demandDrag !== undefined)
      s.world.drags = [
        ...s.world.drags,
        { amount: e.demandDrag, untilTick: s.tick + 3, source: `${n.id}:${a.id}` },
      ];
    const soc = s.nation.society;
    if (e.stability !== undefined)
      soc.stability = round2(clamp(soc.stability + e.stability, 0, 100));
    if (e.unrest !== undefined) soc.unrest = round2(clamp(soc.unrest + e.unrest, 0, 100));
    if (e.penetration !== undefined) {
      n.intel.penetrationOfPlayer = round2(
        clamp(n.intel.penetrationOfPlayer + e.penetration, 0, 100),
      );
      const id = `net:${n.id}`;
      const net = n.intel.networks.find((x) => x.id === id);
      if (net) net.strength = round2(clamp(net.strength + e.penetration, 0, 100));
      else
        n.intel.networks = [
          ...n.intel.networks,
          { id, strength: e.penetration, sinceTick: s.tick, exposed: false },
        ];
    }
    if (e.partyFunding !== undefined) {
      // Foreign money wins votes while it flows (D-137). It used to raise the party's appeal for
      // good, so a patron next door made the opposition a little stronger for ever.
      const p = closestOpposition(s, n);
      if (p)
        plantFlag(
          s.flags,
          {
            key: foreignMoneyFlag(p),
            subjects: [p, n.id],
            strength: e.partyFunding.strength,
            visible: false,
            ttl: null,
            halfLife: e.partyFunding.halfLife,
            source: null,
          },
          s.tick,
          content.tunables.flags.replantGain,
        );
    }
    if (e.backing !== undefined)
      s.world.foreignBacking = round2(clamp(s.world.foreignBacking + e.backing, 0, 100));
    if (e.event !== undefined)
      emitTemplate(s, content, emitter, cause, e.event, null, `nation:${n.id}`, {});
  } else {
    const o = s.world.nations[t as NationId];
    const there = n.relations[t as NationId];
    const back = o?.relations[n.id];
    if (there) bump(there, e);
    if (back) bump(back, { trust: e.trust, tension: e.tension });
    if (o) {
      if (e.growth !== undefined) o.econ.growth = round2(o.econ.growth + e.growth);
      if (e.stability !== undefined)
        o.domesticStability = r0(clamp(o.domesticStability + e.stability, 0, 100));
      if (e.unrest !== undefined)
        o.domesticStability = r0(clamp(o.domesticStability - e.unrest, 0, 100));
      if (a.hostile) addGrudge(s, content, o, n.id, a.id);
    }
  }
  if (e.blowback !== undefined) n.econ.growth = round2(n.econ.growth - e.blowback);
  if (e.readiness !== undefined)
    n.military.readiness = r0(clamp(n.military.readiness + e.readiness, 0, 100));
  if (e.sanction) {
    if (sanctionOn(s, n.id, t)) {
      const joined = sanctionPackage(s, content, n, t, r);
      if (emitter && cause)
        emitter.emitFollowUp(cause, 'SanctionsImposed', {
          by: n.id,
          target: t,
          joined: joined.map(String),
        });
    }
  }
  if (e.lift && liftSanction(s, n.id, t) && emitter && cause)
    emitter.emitFollowUp(cause, 'SanctionsLifted', { by: n.id, target: t });
}

/** Is a covert act seen? Public acts always are. */
function seen(
  s: WorldState,
  content: ContentBundle,
  n: ForeignNation,
  a: ForeignActionDef,
  r: RngStream,
): boolean {
  if (a.covert <= 0) return true;
  const F = content.foreign.fog;
  const obs = s.info.observation[`nation:${n.id}`]?.level ?? 0;
  const p =
    F.base +
    obs * F.perObservation +
    s.nation.military.coupProofing.counterintel * F.perCounterintel;
  return r.next() < clamp(p, 0, 1);
}

/** Steps 2, 3, 5: every nation acts (at most once), sorted by id. */
export function nationsAct(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const F = content.foreign;
  for (const id of nationIds(s)) {
    const n = s.world.nations[id];
    if (!n) continue;
    const r = rngStream(s.rng, 'world').fork(`act|${s.tick}|${id}`);
    const pick = chooseAction(s, content, n, r);
    if (!pick) continue;
    const a = F.actions.find((x) => x.id === pick.action);
    if (!a) continue;
    const success = r.next() < a.success;
    const saw = seen(s, content, n, a, r);
    if (success) applyEffect(s, content, n, a, pick.target, r, emitter, cause);
    // A covert act against you that was caught costs trust and exposes the network.
    if (saw && a.covert > 0 && pick.target === 'player') {
      n.relationToPlayer.trust = round2(
        clamp(n.relationToPlayer.trust + F.fog.caughtTrust, 0, 100),
      );
      for (const net of n.intel.networks) net.exposed = true;
    }
    s.world.log = [
      ...s.world.log,
      {
        tick: s.tick,
        nation: id,
        action: a.id,
        target: pick.target,
        success,
        seen: saw,
        utility: pick.utility,
      },
    ].slice(-F.engine.logKeep);
    if (saw && emitter && cause)
      emitter.emitFollowUp(cause, 'NationActed', {
        nation: id,
        action: a.id,
        target: pick.target,
        success,
        covert: a.covert > 0,
      });
  }
}

// ---------------------------------------------------------------------------------------------
// The player's visible acts toward nations
// ---------------------------------------------------------------------------------------------

const SUCCESS = new Set(['critical_success', 'success']);

/**
 * After a player verb on a nation resolves: folding under sanctions (a concession to a
 * sanctioning nation lifts its sanctions, and every nation sees weaker resolve), hostility (the
 * target's grudge and view of you), and breaking with your bloc (courting the bloc leader's rivals,
 * or acting against the bloc).
 */
export function foreignAfterVerb(
  s: WorldState,
  content: ContentBundle,
  item: QueuedVerb,
  tier: string,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  if (item.side !== 'player' || item.target.kind !== 'nation') return;
  const F = content.foreign;
  const x = s.world.nations[item.target.id as NationId];
  if (!x) return;
  const verb = String(item.verb);
  const ok = SUCCESS.has(tier);
  // M10 slice 5: a diplomacy act is hostile or courting by its content flags.
  const act =
    verb === 'diplomacy'
      ? content.diplomacy.acts.find((a) => a.id === item.params['act'])
      : undefined;
  const hostile = F.bloc.hostileVerbs.includes(verb) || (act?.hostile ?? false);
  const court = F.bloc.courtVerbs.includes(verb) || (act?.court ?? false);
  // Folding under sanctions.
  if (ok && F.sanctions.foldVerbs.includes(verb) && sanctionersOf(s, 'player').includes(x.id)) {
    liftSanction(s, x.id, 'player');
    s.world.folds = [...s.world.folds, { tick: s.tick, to: x.id }].slice(-12);
    for (const id of nationIds(s)) {
      const n = s.world.nations[id];
      if (n) n.beliefs.resolve = round2(clamp(n.beliefs.resolve + F.beliefs.foldResolve, 0, 100));
    }
    if (emitter && cause) emitter.emitFollowUp(cause, 'PlayerFolded', { to: x.id });
  }
  // Hostility.
  if (hostile) {
    x.beliefs.hostility = round2(clamp(x.beliefs.hostility + F.beliefs.hostilePerAct, 0, 100));
    addGrudge(s, content, x, 'player', verb);
    for (const id of nationIds(s)) {
      const n = s.world.nations[id];
      if (n) n.beliefs.resolve = round2(clamp(n.beliefs.resolve + F.beliefs.forceResolve, 0, 100));
    }
  }
  // Breaking with the bloc.
  for (const b of s.world.blocs) {
    if (!b.player) continue;
    const leader = s.world.nations[b.leader];
    if (!leader) continue;
    const inBloc = b.leader === x.id || b.members.includes(x.id);
    const courting = ok && court && !inBloc && trustIn(leader, x.id) < F.targeting.rivalTrustBelow;
    const against = inBloc && hostile;
    if (!courting && !against) continue;
    s.world.defections = [
      ...s.world.defections,
      { tick: s.tick, bloc: b.id, verb, target: x.id },
    ].slice(-12);
    leader.beliefs.reliability = round2(
      clamp(leader.beliefs.reliability + F.beliefs.defectReliability, 0, 100),
    );
    if (emitter && cause)
      emitter.emitFollowUp(cause, 'BlocDefection', { bloc: b.id, verb, target: x.id });
  }
  // M10 slice 5: treaty clauses this act breaches, pact obligations it honours.
  treatyAfterVerb(s, content, item, emitter, cause);
}
