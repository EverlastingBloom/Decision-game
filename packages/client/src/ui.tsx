/**
 * Shared presentation pieces for the game screen: party identity colours, the hemicycle (one
 * dot per member), sparklines, change markers, and readable names for targets and metrics.
 * Pure display: reads the FoggedView, never game rules. Colours mark identity only, never
 * whether something is good or bad (section 1A).
 */
import type { ComponentChildren } from 'preact';
import { parseTargetKey, type FoggedView, type TargetRef } from '@mandate/core';
import { t } from './session';

/** Identity colours for parties, assigned by party id so they never shuffle mid-run. */
const PARTY_PALETTE = [
  '#e8a54b',
  '#5fa8d3',
  '#8fbf6a',
  '#c77dba',
  '#e0735e',
  '#4fbfae',
  '#c9b27f',
  '#8a8fe0',
] as const;

export function partyColours(v: FoggedView): Record<string, string> {
  const ids = v.parties.map((p) => p.id as string).sort();
  const out: Record<string, string> = {};
  ids.forEach((id, i) => (out[id] = PARTY_PALETTE[i % PARTY_PALETTE.length] ?? '#999'));
  return out;
}

/** A string with a fallback when the key is missing (keeps raw ids off the screen). */
export function tf(key: string, fallback: string): string {
  const s = t(key);
  return s === key ? fallback : s;
}

/** "cutPct" -> "Cut pct"; "office:finance" -> "Finance". */
export function humanize(raw: string): string {
  const last = raw.split(/[:.]/).pop() ?? raw;
  const words = last
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A metric label from a telemetry key or a state path such as `economy.unemployment`. */
export function metricLabel(v: FoggedView, path: string): string {
  const direct = t(`metric.${path}`);
  if (direct !== `metric.${path}`) return direct;
  const last = path.split('.').pop() ?? path;
  const key = Object.keys(v.nation.telemetry).find((k) => k.split('.').pop() === last);
  return key ? tf(`metric.${key}`, humanize(last)) : humanize(last);
}

/** An office title from an office id (with or without the `office:` prefix). */
export function officeName(office: string): string {
  const id = office.replace(/^office:/, '');
  const region = /^governor_(.+)$/.exec(id)?.[1];
  if (region !== undefined)
    return `${t('office.governor')} · ${region
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')}`;
  return tf(`office.${id}`, humanize(id));
}

/** The target as the verb engine knows it, or a display-only stand-in when it is not a target. */
export function refFor(v: FoggedView, kind: string, id: string): TargetRef {
  return (
    v.verbs.targets.find((x) => x.kind === kind && String(x.id) === id) ??
    ({ kind, id } as unknown as TargetRef)
  );
}

export function targetName(view: FoggedView, tg: TargetRef | null): string {
  if (tg === null) return '?';
  const id = String(tg.id);
  switch (tg.kind) {
    case 'actor':
      return view.actors.find((a) => a.id === id)?.name ?? humanize(id);
    case 'party':
      return view.parties.find((p) => p.id === id)?.name ?? humanize(id);
    case 'faction':
      return view.factions.find((f) => f.id === id)?.name ?? humanize(id);
    case 'public':
      return t('target.public');
    case 'nation':
      return view.nation.name;
    case 'region':
      return view.nation.regions.find((r) => r.id === id)?.name ?? humanize(id);
    default:
      return humanize(id);
  }
}

export function targetKeyName(view: FoggedView, key: string): string {
  return targetName(view, parseTargetKey(key));
}

/** Who a target is, in a few words (role, office, or kind). */
export function targetKind(view: FoggedView, tg: TargetRef): string {
  if (tg.kind === 'actor') {
    const a = view.actors.find((x) => x.id === String(tg.id));
    if (a?.office) return officeName(a.office);
    if (a) return tf(`role.${a.role}`, humanize(a.role));
  }
  return tf(`target.kind.${tg.kind}`, humanize(tg.kind));
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
}

// ---------------------------------------------------------------------------------------------
// Hemicycle: one dot per seat, parties in wedges, a line at the majority.
// ---------------------------------------------------------------------------------------------

export interface SeatGroup {
  id: string;
  label: string;
  seats: number;
  colour: string;
  government: boolean;
}

const INNER = 0.36;

function seatPositions(n: number): { x: number; y: number; r: number }[] {
  if (n <= 0) return [];
  // Rows so that dots are about as far apart along a row as rows are from each other.
  const spacing = Math.sqrt((Math.PI * (1 - INNER * INNER)) / (2 * n));
  const rows = Math.max(1, Math.round((1 - INNER) / spacing) + 1);
  const radii = Array.from({ length: rows }, (_, i) =>
    rows === 1 ? 1 : INNER + ((1 - INNER) * i) / (rows - 1),
  );
  const total = radii.reduce((a, b) => a + b, 0);
  const perRow = radii.map((r) => Math.max(1, Math.round((n * r) / total)));
  let diff = n - perRow.reduce((a, b) => a + b, 0);
  for (let i = rows - 1; diff !== 0; i = i === 0 ? rows - 1 : i - 1) {
    const step = diff > 0 ? 1 : -1;
    if ((perRow[i] ?? 0) + step >= 1) {
      perRow[i] = (perRow[i] ?? 0) + step;
      diff -= step;
    }
  }
  const pts: { x: number; y: number; r: number; a: number }[] = [];
  radii.forEach((r, i) => {
    const k = perRow[i] ?? 1;
    for (let j = 0; j < k; j++) {
      const a = k === 1 ? Math.PI / 2 : Math.PI * (1 - j / (k - 1));
      pts.push({ x: r * Math.cos(a), y: -r * Math.sin(a), r, a });
    }
  });
  pts.sort((p, q) => q.a - p.a || p.r - q.r);
  const dot = Math.min(spacing, (1 - INNER) / Math.max(1, rows - 1)) * 0.4;
  return pts.map((p) => ({ x: p.x, y: p.y, r: dot }));
}

/** Opposition from the left, the government bloc ending on the right. */
export function seatGroups(v: FoggedView, colours: Record<string, string>): SeatGroup[] {
  const groups = v.parties
    .filter((p) => p.seats > 0)
    .map((p) => ({
      id: p.id as string,
      label: p.short,
      seats: p.seats,
      colour: colours[p.id] ?? '#999',
      government: p.inGovernment,
    }));
  const opp = groups.filter((g) => !g.government).sort((a, b) => b.seats - a.seats);
  const gov = groups.filter((g) => g.government).sort((a, b) => a.seats - b.seats);
  return [...opp, ...gov];
}

export function Hemicycle({
  groups,
  size,
  majority,
  focus,
  onFocus,
  onPick,
  caption,
}: {
  groups: SeatGroup[];
  size: number;
  majority: number;
  focus?: string | null;
  onFocus?: (id: string | null) => void;
  onPick?: (id: string) => void;
  caption?: string;
}) {
  const pts = seatPositions(size);
  const seats: { x: number; y: number; r: number; g: SeatGroup | null }[] = [];
  let i = 0;
  for (const g of groups)
    for (let s = 0; s < g.seats && i < pts.length; s++, i++) {
      const p = pts[i];
      if (p) seats.push({ ...p, g });
    }
  for (; i < pts.length; i++) {
    const p = pts[i];
    if (p) seats.push({ ...p, g: null });
  }
  const govSeats = groups.filter((g) => g.government).reduce((n, g) => n + g.seats, 0);
  return (
    <figure class="hemicycle">
      <svg
        viewBox="-104 -106 208 112"
        role="img"
        aria-label={caption ?? `${govSeats} / ${size}`}
        onMouseLeave={() => onFocus?.(null)}
      >
        <line class="majority-line" x1="0" y1={-INNER * 100 + 6} x2="0" y2="-105" />
        {seats.map((s, k) => (
          <circle
            key={k}
            cx={s.x * 100}
            cy={s.y * 100}
            r={s.r * 100}
            fill={s.g ? s.g.colour : 'transparent'}
            stroke={s.g ? 'none' : 'var(--line-2)'}
            stroke-width={s.g ? 0 : 0.6}
            opacity={focus && s.g?.id !== focus ? 0.22 : 1}
            onMouseEnter={() => s.g && onFocus?.(s.g.id)}
            onClick={() => s.g && onPick?.(s.g.id)}
            style={s.g && onPick ? { cursor: 'pointer' } : undefined}
          />
        ))}
        <text class="hemi-big" x="0" y="-6" text-anchor="middle">
          {govSeats}
        </text>
        <text class="hemi-small" x="0" y="4" text-anchor="middle">
          {t('ui.hemi.of')} {size} · {majority} {t('ui.hemi.toPass')}
        </text>
      </svg>
    </figure>
  );
}

// ---------------------------------------------------------------------------------------------
// Small charts and markers
// ---------------------------------------------------------------------------------------------

export function Sparkline({ series, label }: { series: readonly number[]; label?: string }) {
  if (series.length < 2) return <svg class="spark" viewBox="0 0 100 30" aria-hidden="true" />;
  const lo = Math.min(...series);
  const hi = Math.max(...series);
  const span = hi - lo || 1;
  const xy = series.map((v, i) => [
    (i / (series.length - 1)) * 96 + 2,
    26 - ((v - lo) / span) * 22,
  ]);
  const d = xy
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x?.toFixed(1)} ${y?.toFixed(1)}`)
    .join(' ');
  const last = xy[xy.length - 1] ?? [0, 0];
  return (
    <svg
      class="spark"
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <path class="spark-area" d={`${d} L98 30 L2 30 Z`} />
      <path class="spark-line" d={d} vector-effect="non-scaling-stroke" />
      <circle class="spark-dot" cx={last[0]} cy={last[1]} r="2.2" />
    </svg>
  );
}

/** Change since the previous reading: an arrow and the amount, in a neutral colour. */
export function Delta({ series, digits = 1 }: { series: readonly number[]; digits?: number }) {
  if (series.length < 2) return null;
  const d = (series[series.length - 1] ?? 0) - (series[series.length - 2] ?? 0);
  const r = Math.round(d * 10 ** digits) / 10 ** digits;
  const arrow = r > 0 ? '▲' : r < 0 ? '▼' : '■';
  return (
    <span class="delta" title={t('ui.sinceLast')}>
      {arrow} {r === 0 ? t('ui.flat') : `${r > 0 ? '+' : ''}${r.toFixed(digits)}`}
    </span>
  );
}

export function Empty({ children }: { children: ComponentChildren }) {
  return <p class="empty">{children}</p>;
}

export function PartyDot({ colour }: { colour: string }) {
  return <span class="pdot" style={{ background: colour }} aria-hidden="true" />;
}
