/**
 * The world update loop's steps 1 and 4 (section 13, M10 slice 4): each nation's coarse economy
 * and domestic status, world-level shocks, contagion into the player's country, the demand the
 * player loses to sanctions and tariffs, and relations, grudges, and beliefs drifting back.
 * Deterministic: forks of the `world` stream keyed by tick and nation.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { startWorldShock } from '../economy';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { plantFlag } from '../flags';
import { clamp } from '../math';
import { rngStream } from '../rng';
import type { NationId } from '../state/ids';
import type { ForeignNation, NationStatus, WorldState } from '../state/types';
import { makeForeignLeader } from './setup';

/** Math.round without -0 (saves have no -0). */
const r0 = (x: number): number => Math.round(x) + 0;

const round2 = (x: number): number => Math.round(x * 100) / 100 + 0;

function emit<K extends 'NationStatusChanged' | 'WorldShock'>(
  emitter: Emitter | null,
  cause: GameEvent | null,
  kind: K,
  data: K extends 'WorldShock'
    ? { kind: string; shock: string; cause: string }
    : { nation: string; from: string; to: string },
): void {
  if (emitter && cause) emitter.emitFollowUp(cause, kind, data as never);
}

export function nationIds(s: WorldState): NationId[] {
  return (Object.keys(s.world.nations) as NationId[]).sort();
}

/** The nations sanctioning a target (a NationId or 'player'). */
export function sanctionersOf(s: WorldState, target: string): NationId[] {
  const reg = s.world.sanctions.find((x) => x.target === target && x.liftedTick === null);
  return reg ? [...reg.by] : [];
}

/** The player sanctions this nation. */
export function playerSanctions(s: WorldState, target: string): boolean {
  return s.world.sanctions.some((x) => x.target === target && x.liftedTick === null && x.player);
}

/** Is this nation a regional ally of the player (a neighbour ally, or a bloc partner)? */
export function regionalAlly(s: WorldState, n: ForeignNation): boolean {
  if (n.distance !== 1) return false;
  if (n.archetype === 'smallAlly' || n.archetype === 'regionalPower') return true;
  return s.world.blocs.some((b) => b.player && (b.leader === n.id || b.members.includes(n.id)));
}

// ---------------------------------------------------------------------------------------------
// Step 1: economies, statuses, world shocks, contagion
// ---------------------------------------------------------------------------------------------

/** Global demand's business cycle, every nation's economy and status. Returns coups this cycle. */
export function worldEconomy(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): NationId[] {
  const F = content.foreign;
  const E = F.economy;
  const S = F.status;
  const w = s.world;
  const r = rngStream(s.rng, 'world').fork(`econ|${s.tick}`);
  w.demandCycle = round2(
    clamp(
      E.demand.rho * w.demandCycle + E.demand.noise * (2 * r.next() - 1),
      E.demand.min,
      E.demand.max,
    ),
  );
  w.globalDemand = round2(100 + w.demandCycle);
  const coups: NationId[] = [];
  const template = content.nations.find((t) => t.id === s.templateId);
  for (const id of nationIds(s)) {
    const n = s.world.nations[id];
    if (!n) continue;
    const f = rngStream(s.rng, 'world').fork(`econ|${s.tick}|${id}`);
    const sanctioned = sanctionersOf(s, id).length + (playerSanctions(s, id) ? 1 : 0);
    const sanctioning = s.world.sanctions.filter(
      (x) => x.liftedTick === null && x.by.includes(id),
    ).length;
    const target =
      n.econ.trend +
      (E.growth.beta * w.demandCycle) / 10 -
      (E.statusHit[n.status] ?? 0) -
      sanctioned -
      sanctioning * F.sanctions.blowback;
    n.econ.growth = round2(
      clamp(
        n.econ.growth +
          E.growth.pull * (target - n.econ.growth) +
          E.growth.noise * (2 * f.next() - 1),
        E.growth.min,
        E.growth.max,
      ),
    );
    n.econ.gdp = round2(Math.max(1, n.econ.gdp * (1 + n.econ.growth / 400)));
    const pi =
      E.inflation.target + n.econ.commodityExposure * w.demandCycle * E.inflation.perDemand;
    n.econ.inflation = round2(
      clamp(
        n.econ.inflation + E.inflation.pull * (pi - n.econ.inflation),
        E.inflation.min,
        E.inflation.max,
      ),
    );
    const entry = template?.neighbors.find((x) => `nation:${x.id}` === id);
    const base = entry ? (entry.stability[0] + entry.stability[1]) / 2 : E.stability.base;
    const st = base + n.econ.growth * E.stability.perGrowth - sanctioned * E.stability.perSanction;
    n.domesticStability = r0(
      clamp(
        n.domesticStability +
          E.stability.pull * (st - n.domesticStability) +
          E.stability.noise * (2 * f.next() - 1),
        0,
        100,
      ),
    );
    if (f.next() < E.stability.upset.chance) {
      const [lo, hi] = E.stability.upset.hit;
      n.domesticStability = r0(clamp(n.domesticStability - (lo + f.next() * (hi - lo)), 0, 100));
    }
    // Status.
    const from = n.status;
    let to: NationStatus = from;
    if (from === 'coup' || from === 'civilWar') {
      if (s.tick - n.statusSince >= S.settle.cycles) {
        n.domesticStability = Math.max(n.domesticStability, S.settle.stability);
        to = n.domesticStability >= S.recoverAbove ? 'stable' : 'unrest';
      }
    } else if (n.domesticStability < S.civilWar.below && f.next() < S.civilWar.chance)
      to = 'civilWar';
    else if (n.domesticStability < S.coup.below && f.next() < S.coup.chance) to = 'coup';
    else if (n.econ.growth < S.crisisGrowthBelow) to = 'crisis';
    else if (n.domesticStability < S.unrestBelow) to = 'unrest';
    else if (from === 'stable' || n.domesticStability >= S.recoverAbove) to = 'stable';
    if (to !== from) {
      n.status = to;
      n.statusSince = s.tick;
      emit(emitter, cause, 'NationStatusChanged', { nation: id, from, to });
      if (to === 'coup') {
        coups.push(id);
        // The old leader goes into exile; the army's choice takes over.
        const old = s.actors[n.leader];
        if (old) old.status = 'exiled';
        const leader = makeForeignLeader(s, content, n, { soldier: 2, survivor: 1 }, f);
        s.actors[leader.id] = leader;
        n.leader = leader.id;
      }
      worldShockOnStatus(s, content, n, from, to, emitter, cause);
    }
  }
  recession(s, content, emitter, cause);
  return coups;
}

function cooled(s: WorldState, kind: string): boolean {
  return (s.world.shockCooldowns[kind] ?? -1) <= s.tick;
}

function noteShock(
  s: WorldState,
  content: ContentBundle,
  kind: string,
  shock: string,
  why: string,
  cooldown: number,
  sign: 1 | -1,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const r = rngStream(s.rng, 'world').fork(`shock|${s.tick}|${kind}`);
  startWorldShock(s, content, shock, sign, r);
  s.world.shocks = [...s.world.shocks, { tick: s.tick, kind, cause: why }].slice(
    -content.foreign.shocks.keep,
  );
  s.world.shockCooldowns = { ...s.world.shockCooldowns, [kind]: s.tick + cooldown };
  emit(emitter, cause, 'WorldShock', { kind, shock, cause: why });
}

/** A commodity producer going unstable swings commodity prices. */
function worldShockOnStatus(
  s: WorldState,
  content: ContentBundle,
  n: ForeignNation,
  from: NationStatus,
  to: NationStatus,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const C = content.foreign.shocks.commodity;
  if (n.econ.commodityExposure < C.exposureAbove) return;
  if (!C.statuses.includes(to) || C.statuses.includes(from)) return;
  if (!cooled(s, 'commodity')) return;
  noteShock(s, content, 'commodity', C.shock, `${n.id}:${to}`, C.cooldown, 1, emitter, cause);
}

/** A global recession when the largest economies (yours included) all contract. */
function recession(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const R = content.foreign.shocks.recession;
  if (!cooled(s, 'recession')) return;
  const all = [
    { id: 'player', gdp: s.nation.econ.gdp, growth: s.nation.econ.gdpGrowth },
    ...nationIds(s).map((id) => {
      const n = s.world.nations[id] as ForeignNation;
      return { id: String(id), gdp: n.econ.gdp, growth: n.econ.growth };
    }),
  ].sort((a, b) => b.gdp - a.gdp || (a.id < b.id ? -1 : 1));
  const top = all.slice(0, R.largest);
  if (top.length < R.largest || !top.every((x) => x.growth < 0)) return;
  noteShock(
    s,
    content,
    'recession',
    R.shock,
    top.map((x) => x.id).join('+'),
    R.cooldown,
    1,
    emitter,
    cause,
  );
}

/** What neighbours' troubles do to you: refugees, lost exports, a coup precedent. */
export function contagion(
  s: WorldState,
  content: ContentBundle,
  coups: readonly NationId[],
): number {
  const C = content.foreign.contagion;
  const rg = content.tunables.flags.replantGain;
  let drag = 0;
  for (const id of nationIds(s)) {
    const n = s.world.nations[id];
    if (!n || n.distance !== 1) continue;
    if (n.status === 'civilWar') {
      const t = s.nation.security.borderTension;
      t[id] = round2(clamp((t[id] ?? 0) + C.civilWar.tension, 0, 100));
      const soc = s.nation.society;
      soc.unrest = round2(clamp(soc.unrest + C.civilWar.unrest, 0, 100));
      plantFlag(
        s.flags,
        {
          key: 'refugee_flow',
          subjects: [id],
          strength: C.civilWar.refugees.strength,
          visible: true,
          ttl: null,
          halfLife: C.civilWar.refugees.halfLife,
          source: null,
        },
        s.tick,
        rg,
      );
    }
    if (n.status === 'crisis') drag += C.crisisDrag;
    if (coups.includes(id) && regionalAlly(s, n))
      plantFlag(
        s.flags,
        {
          key: 'regional_coup_precedent',
          subjects: [id],
          strength: C.coupPrecedent.strength,
          visible: true,
          ttl: null,
          halfLife: C.coupPrecedent.halfLife,
          source: null,
        },
        s.tick,
        rg,
      );
  }
  return drag;
}

/** Demand lost for your exports: sanctions on you, tariffs still in force, crises next door. */
export function updateDemandDrag(s: WorldState, content: ContentBundle, crisisDrag: number): void {
  const S = content.foreign.sanctions;
  const w = s.world;
  w.drags = w.drags.filter((d) => d.untilTick >= s.tick);
  let sanction = 0;
  for (const id of sanctionersOf(s, 'player')) {
    const n = w.nations[id];
    if (!n) continue;
    const size = Math.min(2, n.econ.gdp / Math.max(1, s.nation.econ.gdp));
    sanction += S.perNation * (1 + S.gdpWeight * (size - 1));
  }
  const temp = w.drags.reduce((x, d) => x + d.amount, 0);
  w.demandDrag = round2(
    clamp(Math.min(sanction, S.maxDrag) + temp + crisisDrag, -S.maxDrag, S.maxDrag * 2),
  );
}

// ---------------------------------------------------------------------------------------------
// Step 4: relations, grudges, beliefs
// ---------------------------------------------------------------------------------------------

/** The weight of the grudges a nation holds against someone (a NationId or 'player'). */
export function grudgeOf(n: ForeignNation, against: string): number {
  return n.grudges.reduce((x, g) => (g.against === against ? x + g.weight : x), 0);
}

/** Add to a nation's grudge against someone. */
export function addGrudge(
  s: WorldState,
  content: ContentBundle,
  n: ForeignNation,
  against: string,
  reason: string,
): void {
  const G = content.foreign.grudges;
  const g = n.grudges.find((x) => x.against === against);
  if (g) {
    g.weight = round2(Math.min(G.max, g.weight + G.perAct));
    g.reason = reason;
  } else
    n.grudges = [...n.grudges, { against, weight: G.perAct, sinceTick: s.tick, reason }].sort(
      (a, b) => (a.against < b.against ? -1 : a.against > b.against ? 1 : 0),
    );
}

export function relationsUpkeep(s: WorldState, content: ContentBundle): void {
  const F = content.foreign;
  const G = F.grudges;
  const ids = nationIds(s);
  for (const id of ids) {
    const n = s.world.nations[id];
    if (!n) continue;
    n.grudges = n.grudges
      .map((g) => ({ ...g, weight: round2(g.weight * G.decay) }))
      .filter((g) => g.weight >= G.dropBelow);
    for (const o of ids) {
      const rel = n.relations[o];
      if (!rel || o === id) continue;
      rel.grievances = round2(grudgeOf(n, o));
      rel.trust = round2(
        clamp(
          rel.trust + F.relations.pull * (50 - rel.grievances * G.trustPer - rel.trust),
          0,
          100,
        ),
      );
      rel.tension = round2(
        clamp(rel.tension + F.relations.pull * (rel.grievances * 5 - rel.tension), 0, 100),
      );
      // A common enemy: both hold grudges against the same third party (or you).
      const other = s.world.nations[o];
      if (other && n.grudges.some((g) => g.against !== o && grudgeOf(other, g.against) > 0))
        rel.trust = round2(clamp(rel.trust + F.relations.commonEnemyTrust, 0, 100));
    }
    const pg = grudgeOf(n, 'player');
    const rp = n.relationToPlayer;
    rp.trust = round2(
      clamp(rp.trust + F.relations.pull * (50 - pg * G.trustPer - rp.trust), 0, 100),
    );
    const b = n.beliefs;
    const d = F.beliefs.drift;
    b.resolve = round2(clamp(b.resolve + d * (50 - b.resolve), 0, 100));
    b.hostility = round2(clamp(b.hostility + d * (50 - b.hostility), 0, 100));
    b.reliability = round2(clamp(b.reliability + d * (50 - b.reliability), 0, 100));
    n.intel.penetrationOfPlayer = round2(clamp(n.intel.penetrationOfPlayer, 0, 100));
  }
  s.world.foreignBacking = round2(s.world.foreignBacking * (1 - F.backing.decay));
}
