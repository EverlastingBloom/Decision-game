/**
 * Relationship graph queries (section 7): a directed weighted graph with typed edges.
 * All traversals visit neighbours in sorted id order, so results are deterministic.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { ActorId } from '../state/ids';
import type { EdgeKind, WorldState } from '../state/types';

/** Outgoing neighbours of `id`, optionally limited to some edge kinds, in sorted order. */
export function neighbors(
  s: WorldState,
  id: ActorId,
  kinds: readonly EdgeKind[] | null = null,
): { id: ActorId; kinds: EdgeKind[] }[] {
  const a = s.actors[id];
  if (!a) return [];
  const out: { id: ActorId; kinds: EdgeKind[] }[] = [];
  for (const other of Object.keys(a.relations).sort() as ActorId[]) {
    const r = a.relations[other];
    if (!r || s.actors[other] === undefined) continue;
    const ks = r.edges.map((e) => e.kind).filter((k) => kinds === null || kinds.includes(k));
    if (ks.length > 0) out.push({ id: other, kinds: ks.sort() });
  }
  return out;
}

/** Is there a structural edge of one of `kinds` from `a` to `b`? */
export function hasEdge(
  s: WorldState,
  a: ActorId,
  b: ActorId,
  kinds: readonly EdgeKind[],
): boolean {
  return (s.actors[a]?.relations[b]?.edges ?? []).some((e) => kinds.includes(e.kind));
}

/** Shortest path (fewest edges) from `a` to `b` over typed edges, or null. BFS, sorted order. */
export function shortestPath(
  s: WorldState,
  a: ActorId,
  b: ActorId,
  kinds: readonly EdgeKind[] | null = null,
): ActorId[] | null {
  if (a === b) return [a];
  const prev = new Map<ActorId, ActorId>();
  const seen = new Set<ActorId>([a]);
  let frontier: ActorId[] = [a];
  while (frontier.length > 0) {
    const next: ActorId[] = [];
    for (const cur of frontier) {
      for (const n of neighbors(s, cur, kinds)) {
        if (seen.has(n.id)) continue;
        seen.add(n.id);
        prev.set(n.id, cur);
        if (n.id === b) {
          const path: ActorId[] = [b];
          let p = prev.get(b);
          while (p !== undefined) {
            path.unshift(p);
            p = prev.get(p);
          }
          return path;
        }
        next.push(n.id);
      }
    }
    frontier = next;
  }
  return null;
}

export interface RippleHit {
  actor: ActorId;
  distance: number;
  magnitude: number;
  via: ActorId;
  edge: EdgeKind;
}

/**
 * Spread a reaction from `origin` to its neighbours with attenuation (section 7).
 * Breadth-first: each actor is reached once, at its shortest distance, through the strongest
 * edge at that distance; the origin is never revisited. Magnitude at distance d is
 * `magnitude * attenuation^d * product(edge weights)`, so it never grows with distance.
 */
export function ripple(
  s: WorldState,
  origin: ActorId,
  magnitude: number,
  content: ContentBundle,
  depth: number = content.actorEngine.ripple.depth,
): RippleHit[] {
  const R = content.actorEngine.ripple;
  const hits: RippleHit[] = [];
  const visited = new Set<ActorId>([origin]);
  let frontier: { id: ActorId; mag: number }[] = [{ id: origin, mag: magnitude }];
  for (let d = 1; d <= depth && frontier.length > 0; d++) {
    const best = new Map<ActorId, RippleHit>();
    for (const cur of frontier) {
      for (const n of neighbors(s, cur.id)) {
        if (visited.has(n.id)) continue;
        let w = 0;
        let edge: EdgeKind | null = null;
        for (const k of n.kinds) {
          const kw = R.edgeWeight[k] ?? 0;
          if (kw > w) {
            w = kw;
            edge = k;
          }
        }
        if (edge === null || w <= 0) continue;
        const mag = cur.mag * R.attenuation * w;
        if (Math.abs(mag) < R.minMagnitude) continue;
        const prior = best.get(n.id);
        if (!prior || Math.abs(mag) > Math.abs(prior.magnitude))
          best.set(n.id, { actor: n.id, distance: d, magnitude: mag, via: cur.id, edge });
      }
    }
    const level = [...best.values()].sort((x, y) => (x.actor < y.actor ? -1 : 1));
    for (const h of level) visited.add(h.actor);
    hits.push(...level);
    frontier = level.map((h) => ({ id: h.actor, mag: h.magnitude }));
  }
  return hits;
}
