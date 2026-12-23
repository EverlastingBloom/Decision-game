/**
 * How loud each layer of the music is (section 18, D-150). Pure, and it reads only what the
 * player can see: the spec lets the tension layer rise with the coup risk, but that number is
 * hidden, and music that knew it would warn of a coup nobody has heard of.
 */
import type { FoggedView } from '@mandate/core';

export const LAYERS = ['base', 'tension', 'crisis', 'heartbeat'] as const;
export type Layer = (typeof LAYERS)[number];
export type Mix = Record<Layer, number>;

export const SILENCE: Readonly<Mix> = { base: 0, tension: 0, crisis: 0, heartbeat: 0 };
/** Before a run: the theme alone. */
export const MENU_MIX: Readonly<Mix> = { ...SILENCE, base: 1 };

/** Shown unrest where the tension starts, and where it is full. */
const UNREST = { from: 30, to: 80 };
/** Shown stability under which the heart is heard, and where it is loudest. */
const STABILITY = { from: 40, to: 15 };
/** The rungs of the ladder with a neighbour, the worst one counts. */
const RUNG: Readonly<Record<string, number>> = {
  none: 0,
  showOfForce: 0.35,
  skirmish: 0.6,
  limitedWar: 0.85,
  fullWar: 1,
};
/** A printed warning, by how grave it is, for as long as it is news. */
const WARNING: Readonly<Record<string, number>> = { low: 0.15, medium: 0.35, high: 0.6 };
const WARNING_CYCLES = 2;

const ramp = (x: number, from: number, to: number): number =>
  Math.min(1, Math.max(0, (x - from) / (to - from)));

/** The part of the view the music may listen to. */
export type Heard = Pick<
  FoggedView,
  'tick' | 'phase' | 'nation' | 'crises' | 'military' | 'news' | 'pendingDecisions'
>;

export function mixFor(v: Heard): Mix {
  if (v.phase === 'GameOver') return MENU_MIX;
  const unrest = v.nation.telemetry['society.unrest']?.shown ?? null;
  const stability = v.nation.telemetry['society.stability']?.shown ?? null;
  const tension = Math.max(
    unrest === null ? 0 : ramp(unrest, UNREST.from, UNREST.to),
    (v.crises.uprising?.mobilization ?? 0) / 100,
    ...v.military.borders.map((b) => RUNG[b.escalation] ?? 0),
    ...v.news
      .filter((n) => n.warning && v.tick - n.tick < WARNING_CYCLES)
      .map((n) => WARNING[n.severity] ?? 0),
  );
  return {
    base: 1,
    tension: Math.min(1, tension),
    crisis: v.pendingDecisions.length > 0 ? 1 : 0,
    heartbeat: stability === null ? 0 : ramp(stability, STABILITY.from, STABILITY.to),
  };
}

/** A layer this loud is worth a caption; it has gone again under half of it. */
const NOTICED = 0.2;

/** Which layers came in and which went, for the captions. The base is always there. */
export function layerChanges(
  noticed: ReadonlySet<Layer>,
  mix: Mix,
): { now: Set<Layer>; came: Layer[]; went: Layer[] } {
  const now = new Set(
    LAYERS.filter((l) => l !== 'base' && mix[l] >= (noticed.has(l) ? NOTICED / 2 : NOTICED)),
  );
  return {
    now,
    came: [...now].filter((l) => !noticed.has(l)),
    went: [...noticed].filter((l) => !now.has(l)),
  };
}
