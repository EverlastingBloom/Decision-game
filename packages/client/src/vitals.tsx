/**
 * The country's vitals as ring gauges (D-106): six dials beside the Power Map. Each ring fills to
 * the reading on a fixed display scale, a faint arc shows the reading's uncertainty, and an arrow
 * shows the change since last cycle. Clicking a dial opens the full Briefing. Rings are neutral
 * (one ink colour): the game never says whether a number is good or bad (section 1A).
 */
import type { FoggedMetric, FoggedView } from '@mandate/core';
import { t } from './session';
import { tf } from './ui';

/** Display scale per dial (only where the ring starts and ends; not a game rule). */
const DIALS: { key: string; lo: number; hi: number }[] = [
  { key: 'society.approval', lo: 0, hi: 100 },
  { key: 'society.stability', lo: 0, hi: 100 },
  { key: 'econ.gdpGrowth', lo: -6, hi: 8 },
  { key: 'econ.unemployment', lo: 0, hi: 25 },
  { key: 'econ.inflation', lo: -2, hi: 15 },
  { key: 'society.unrest', lo: 0, hi: 100 },
];

const R = 25;
const C = 2 * Math.PI * R;
/** The ring covers 3/4 of a turn, open at the bottom, like a gauge. */
const SWEEP = 0.75;

const frac = (x: number, lo: number, hi: number): number =>
  Math.max(0, Math.min(1, (x - lo) / (hi - lo || 1)));

function Dial({ k, m, lo, hi }: { k: string; m: FoggedMetric; lo: number; hi: number }) {
  const shown = m.shown;
  const f = shown === null ? 0 : frac(shown, lo, hi);
  const fLo = shown === null ? 0 : frac(shown - m.band, lo, hi);
  const fHi = shown === null ? 0 : frac(shown + m.band, lo, hi);
  const s = m.series;
  const d = s.length >= 2 ? (s[s.length - 1] ?? 0) - (s[s.length - 2] ?? 0) : 0;
  const dr = Math.round(d * 10) / 10;
  const arrow = dr > 0 ? '▲' : dr < 0 ? '▼' : '•';
  const unit = tf(`metric.${k}.unit`, '');
  const label = t(`metric.${k}`);
  const value = shown === null ? '?' : String(Math.round(shown * 10) / 10);
  // rotate so the open gap is at the bottom: start at 135 degrees
  const rot = 90 + (360 * (1 - SWEEP)) / 2;
  const arc = (a: number, b: number): { dasharray: string; dashoffset: string } => ({
    dasharray: `${Math.max(0, (b - a) * SWEEP * C)} ${C}`,
    dashoffset: String(-a * SWEEP * C),
  });
  const band = arc(fLo, fHi);
  const fill = arc(0, f);
  const track = arc(0, 1);
  const lagNote = m.lag > 0 ? ` · ${t('ui.vitals.late').replace('{n}', String(m.lag))}` : '';
  return (
    <div
      class="dial"
      title={`${label}: ${value}${unit}${m.band > 0 ? ` ± ${m.band}` : ''}${lagNote}`}
    >
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <g transform={`rotate(${rot} 32 32)`}>
          <circle class="dial-track" cx="32" cy="32" r={R} stroke-dasharray={track.dasharray} />
          {m.band > 0 && shown !== null && (
            <circle
              class="dial-band"
              cx="32"
              cy="32"
              r={R}
              stroke-dasharray={band.dasharray}
              stroke-dashoffset={band.dashoffset}
            />
          )}
          <circle class="dial-fill" cx="32" cy="32" r={R} stroke-dasharray={fill.dasharray} />
        </g>
        <text class="dial-val" x="32" y="35" text-anchor="middle">
          {value}
        </text>
        <text class="dial-unit" x="32" y="47" text-anchor="middle">
          {unit.trim()}
        </text>
      </svg>
      <span class="dial-name">{label}</span>
      <span class="dial-delta">
        {arrow} {dr === 0 ? t('ui.flat') : `${dr > 0 ? '+' : ''}${dr.toFixed(1)}`}
      </span>
    </div>
  );
}

export function Vitals({ v, onOpen }: { v: FoggedView; onOpen: () => void }) {
  const tele = v.nation.telemetry;
  const untilElection = v.legislature.nextElectionTick - v.tick;
  return (
    <aside class="vitals" aria-label={t('ui.desk.glance')}>
      <button class="vitals-grid" onClick={onOpen} title={t('ui.vitals.open')}>
        {DIALS.map(({ key, lo, hi }) => {
          const m = tele[key];
          return m ? <Dial key={key} k={key} m={m} lo={lo} hi={hi} /> : null;
        })}
      </button>
      <div class="vitals-election" title={t('ui.desk.election')}>
        <span class="ve-k">{t('ui.desk.election')}</span>
        <span class="ve-track" aria-hidden="true">
          {Array.from({ length: Math.min(20, Math.max(0, untilElection)) }, (_, i) => (
            <span key={i} class="ve-pip" />
          ))}
        </span>
        <span class="ve-v">
          {untilElection > 0
            ? t('ui.inCycles').replace('{n}', String(untilElection))
            : t('ui.vote.now')}
        </span>
      </div>
      {v.nation.shocks.length > 0 && (
        <ul class="vitals-shocks">
          {v.nation.shocks.map((s) => (
            <li key={s.labelKey}>{tf(s.labelKey, s.labelKey)}</li>
          ))}
        </ul>
      )}
    </aside>
  );
}
