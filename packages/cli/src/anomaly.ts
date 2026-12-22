/**
 * Stuck metrics (section 20, MUST): a metric that sits at its clamp for more than 10 cycles in a
 * row in more than 5% of runs is an anomaly. The model has run out of room there, so nothing the
 * player does to that number shows.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { WorldState } from '@mandate/core';

/** More than this many cycles in a row at a clamp counts as stuck. */
export const STUCK_CYCLES = 10;
/** More than this share of runs makes it an anomaly. */
export const STUCK_SHARE = 0.05;

export interface ClampedMetric {
  id: string;
  lo: number;
  hi: number;
  read(s: WorldState): number;
}

const SOCIETY = ['mediaFreedom', 'institutionalTrust', 'corruption'] as const;
const SECURITY = ['crime', 'terrorThreat'] as const;
const DERIVED = ['ehi', 'up', 'cri', 'cred', 'gov', 'legitimacy', 'coalitionCohesion'] as const;
const OFFICERS = ['cohesion', 'politicization', 'discontent'] as const;

/** Every world metric with a clamp: the economy file's ranges, then the 0..100 ones. */
export function clampedMetrics(content: ContentBundle): ClampedMetric[] {
  const out: ClampedMetric[] = [];
  for (const [path, range] of Object.entries(content.economy.ranges)) {
    const [group, key] = path.split('.') as ['econ' | 'society', string];
    out.push({
      id: path,
      lo: range[0],
      hi: range[1],
      read: (s) => (s.nation[group] as unknown as Record<string, number>)[key] as number,
    });
  }
  const pct = (id: string, read: (s: WorldState) => number): void => {
    if (!out.some((m) => m.id === id)) out.push({ id, lo: 0, hi: 100, read });
  };
  for (const k of SOCIETY) pct(`society.${k}`, (s) => s.nation.society[k]);
  for (const k of SECURITY) pct(`security.${k}`, (s) => s.nation.security[k]);
  for (const k of DERIVED) pct(`derived.${k}`, (s) => s.derived[k]);
  for (const k of OFFICERS) pct(`officers.${k}`, (s) => s.nation.military.officerCorps[k]);
  return out.sort((a, b) => (a.id < b.id ? -1 : 1));
}

/** Follows one run: how long each metric has sat at a clamp, and its longest such stretch. */
export class StuckTracker {
  private readonly now = new Map<string, number>();
  readonly longest = new Map<string, number>();

  constructor(private readonly metrics: readonly ClampedMetric[]) {}

  /** Call once per cycle. */
  observe(s: WorldState): void {
    for (const m of this.metrics) {
      const v = m.read(s);
      for (const [side, at] of [
        ['min', v <= m.lo],
        ['max', v >= m.hi],
      ] as const) {
        const key = `${m.id} ${side}`;
        const n = at ? (this.now.get(key) ?? 0) + 1 : 0;
        this.now.set(key, n);
        if (n > (this.longest.get(key) ?? 0)) this.longest.set(key, n);
      }
    }
  }

  /** `<metric> <min|max>` for each clamp this run was stuck at, sorted. */
  stuck(): string[] {
    return [...this.longest]
      .filter(([, n]) => n > STUCK_CYCLES)
      .map(([k]) => k)
      .sort();
  }
}

export interface Anomaly {
  metric: string;
  runs: number;
  share: number;
  /** Why this one is expected (from the allowlist), or null when it needs a fix. */
  expected: string | null;
}

/** Clamps stuck in more than `STUCK_SHARE` of the runs, most common first. */
export function anomaliesOf(
  stuckPerRun: readonly (readonly string[])[],
  allow: Readonly<Record<string, string>> = {},
): Anomaly[] {
  const count = new Map<string, number>();
  for (const run of stuckPerRun) for (const k of run) count.set(k, (count.get(k) ?? 0) + 1);
  const n = stuckPerRun.length;
  return [...count]
    .map(([metric, runs]) => ({
      metric,
      runs,
      share: n > 0 ? runs / n : 0,
      expected: allow[metric] ?? null,
    }))
    .filter((a) => a.share > STUCK_SHARE)
    .sort((a, b) => b.runs - a.runs || (a.metric < b.metric ? -1 : 1));
}
