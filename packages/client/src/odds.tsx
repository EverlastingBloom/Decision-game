/**
 * Odds as a picture (D-106): one bar from 0 to 100 for every way the engine shows odds. A word
 * becomes the range that word covers, a band its shaded range, an estimate a point with its
 * margin, an exact figure a solid fill. The bar is one neutral ink: it shows a chance, never
 * whether taking it is wise (section 1A).
 */
import type { OddsPreview } from '@mandate/core';
import { oddsLabel } from './drawer';
import { content, t } from './session';

/** The range a chance covers on the bar, in points. */
export function oddsRange(p: OddsPreview): { lo: number; hi: number } {
  const o = p.odds;
  if (o.kind === 'word') {
    const words = content.checks.odds.words;
    const i = words.findIndex((w) => w.key === o.wordKey);
    const lo = Math.round((words[i]?.min ?? 0) * 100);
    const hi = i > 0 ? Math.round((words[i - 1]?.min ?? 1) * 100) : 100;
    return { lo, hi };
  }
  if (o.kind === 'band') return { lo: o.lo, hi: o.hi };
  const m = o.kind === 'point' ? content.checks.odds.pointError : 0;
  return { lo: Math.max(0, o.value - m), hi: Math.min(100, o.value + m) };
}

export function OddsBar({ p, showWhy = false }: { p: OddsPreview; showWhy?: boolean }) {
  const { lo, hi } = oddsRange(p);
  const exact = p.odds.kind === 'exact';
  // Factors you have not uncovered yet are counted on one line instead of listed as "?".
  const seen = p.modifiers.filter((m) => m.value !== null && m.label !== '?');
  const hidden = p.modifiers.length - seen.length;
  return (
    <div class="oddsbar">
      <div class="ob-head">
        <span class="ob-k">{t('ui.odds')}</span>
        <span class="ob-v mono">{oddsLabel(p)}</span>
      </div>
      <div class="ob-track" role="img" aria-label={`${t('ui.odds')} ${oddsLabel(p)}`}>
        {exact ? (
          <span class="ob-fill" style={{ width: `${hi}%` }} />
        ) : (
          <>
            <span class="ob-fill" style={{ width: `${lo}%` }} />
            <span class="ob-range" style={{ left: `${lo}%`, width: `${Math.max(1, hi - lo)}%` }} />
          </>
        )}
        <span class="ob-tick" style={{ left: '50%' }} />
      </div>
      {showWhy && p.modifiers.length > 0 && (
        <ul class="ob-why">
          {seen.slice(0, 5).map((m, i) => (
            <li key={i}>
              <span>{m.label}</span>
              <span class="mono">
                {m.value === null ? '?' : `${m.value > 0 ? '+' : ''}${m.value}`}
              </span>
            </li>
          ))}
          {hidden > 0 && (
            <li class="ob-hidden">{t('ui.odds.hidden').replace('{n}', String(hidden))}</li>
          )}
        </ul>
      )}
    </div>
  );
}
