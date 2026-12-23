/**
 * Which sound follows what happened (section 18, D-150). A fixed list: every cue comes from a
 * difference between two views, so nothing is heard that is not also on screen, and what is not
 * on the list is silent.
 */
import type { FoggedView } from '@mandate/core';

export const CUES = [
  'phone',
  'stamp',
  'gavel',
  'camera',
  'door',
  'paper',
  'typewriter',
  'murmur',
  'chant',
  'siren',
  'gunfire',
] as const;
export type CueId = (typeof CUES)[number];
export interface Cue {
  id: CueId;
  /** 0 to 1. */
  level: number;
}

/** Never more than this at once: the gravest win. */
const MOST = 3;
/** Shown unrest from which a crowd is heard at the start of a cycle. */
const CROWD_FROM = 45;
/** Crowds this large (as everyone can see) chant. */
const CHANT_FROM = 40;
/** News with shots in it (`event.<id>`). */
const SHOTS: ReadonlySet<string> = new Set([
  'event.coup_under_way',
  'event.civil_war_breaks_out',
  'event.limited_war_begins',
  'event.wider_war_breaks_out',
  'event.regional_conflict',
]);
/** Actions that put you in front of the cameras. */
const PUBLIC_VERBS: ReadonlySet<string> = new Set(['declare', 'distract', 'trial_balloon']);
/** Actions after which somebody leaves the room. */
const LEAVING_VERBS: ReadonlySet<string> = new Set(['dismiss', 'purge', 'arrest']);

/** The gravest first; what is left out when too much happens at once is at the end. */
const ORDER: readonly CueId[] = [
  'gunfire',
  'siren',
  'phone',
  'gavel',
  'chant',
  'door',
  'stamp',
  'camera',
  'murmur',
  'typewriter',
  'paper',
];

const newsKey = (n: FoggedView['news'][number]): string => `${n.tick}|${n.labelKey}`;

export function cuesFor(before: FoggedView, after: FoggedView): Cue[] {
  const out = new Map<CueId, number>();
  const add = (id: CueId, level = 1): void => {
    out.set(id, Math.max(out.get(id) ?? 0, Math.min(1, level)));
  };

  const asked = new Set(before.pendingDecisions.map((d) => d.id));
  if (after.pendingDecisions.some((d) => !asked.has(d.id))) add('phone');

  const vote = after.legislature.lastVote;
  const was = before.legislature.lastVote;
  if (vote && (was?.tick !== vote.tick || was.yes !== vote.yes || was.no !== vote.no)) add('gavel');
  if (after.laws.enacted.length > before.laws.enacted.length) add('stamp');

  if ((after.coalition?.members.length ?? 0) < (before.coalition?.members.length ?? 0)) add('door');
  const last = Math.max(-1, ...before.verbs.recent.map((r) => r.seq));
  for (const r of after.verbs.recent)
    if (r.seq > last) {
      if (PUBLIC_VERBS.has(r.verb)) add('camera');
      if (LEAVING_VERBS.has(r.verb) && r.tier.endsWith('success')) add('door');
    }

  const read = new Set(before.news.map(newsKey));
  for (const n of after.news) {
    if (read.has(newsKey(n))) continue;
    if (SHOTS.has(n.labelKey)) add('gunfire');
    else if (n.domain === 'security' && n.severity !== 'low')
      add('siren', n.severity === 'high' ? 1 : 0.6);
    if (n.domain === 'society' && n.severity === 'high') add('chant', 0.8);
  }

  if (after.tick !== before.tick) {
    add('paper', 0.8);
    const filed = new Set(before.intel.reports.map((r) => r.id));
    if (after.intel.reports.some((r) => !filed.has(r.id))) add('typewriter', 0.7);
    const crowd = after.crises.uprising?.mobilization ?? 0;
    const unrest = after.nation.telemetry['society.unrest']?.shown ?? 0;
    if (crowd >= CHANT_FROM) add('chant', crowd / 100);
    else if (crowd > 0 || unrest >= CROWD_FROM) add('murmur', Math.max(crowd, unrest) / 100);
  }
  // A chant is a crowd already.
  if (out.has('chant')) out.delete('murmur');

  return ORDER.filter((id) => out.has(id))
    .slice(0, MOST)
    .map((id) => ({ id, level: out.get(id) ?? 1 }));
}
