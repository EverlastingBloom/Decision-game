/**
 * Your reputation (section 16 fairness rule 1), M9 slice 6: the Habit Meter (your own habits as
 * the world could learn them, with your most repeated moves) and "What They Think of You" (each
 * observer's belief in a band, as watched or as counterintelligence reported it). Rendered in
 * the Notebook scene: knowing yourself sits next to what you have learned about the world.
 * The tier decides when you can read either; nothing here is labelled good or bad.
 */
import type { ReputationEntry } from '@mandate/core';
import type { SessionSnapshot } from './session';
import { t } from './session';
import { Empty, humanize, tf } from './ui';

const AXES = [
  'dirty',
  'promise',
  'risk',
  'spending',
  'force',
  'delegation',
  'speed',
  'allyLoyalty',
  'centralization',
  'predictability',
] as const;

/** -100..100 to a percentage across the track. */
const pct = (x: number): number => Math.max(0, Math.min(100, (x + 100) / 2));

function AxisTrack({
  axis,
  value,
  low,
  high,
}: {
  axis: string;
  value?: number;
  low?: number;
  high?: number;
}) {
  return (
    <div class="habit-row">
      <span class="habit-end lo">{t(`habit.${axis}.low`)}</span>
      <div class="habit-track" role="img" aria-label={t(`habit.${axis}`)}>
        <span class="habit-mid" aria-hidden="true" />
        {low !== undefined && high !== undefined && (
          <span
            class="habit-band"
            style={{ left: `${pct(low)}%`, width: `${pct(high) - pct(low)}%` }}
          />
        )}
        {value !== undefined && <span class="habit-dot" style={{ left: `${pct(value)}%` }} />}
      </div>
      <span class="habit-end hi">{t(`habit.${axis}.high`)}</span>
    </div>
  );
}

/** "category:group" (an action class) as words. */
function actionWords(action: string): string {
  const [cat = '', group = ''] = action.split(':');
  return `${tf(`category.${cat}`, humanize(cat))} · ${t(`group.${group}`)}`;
}

export function HabitMeter({ snap }: { snap: SessionSnapshot }) {
  const hm = snap.view.difficulty.habitMeter;
  return (
    <section class="block habit-meter" aria-label={t('ui.habit.title')}>
      <h3>{t('ui.habit.title')}</h3>
      {!hm ? (
        <Empty>{t(`ui.habit.hidden.${snap.view.difficulty.tier}`)}</Empty>
      ) : (
        <>
          <p class="note">{t('ui.habit.hint')}</p>
          {AXES.filter((a) => a !== 'predictability').map((a) => (
            <AxisTrack key={a} axis={a} value={hm.axes[a]} />
          ))}
          <AxisTrack axis="predictability" value={hm.predictability} />
          {hm.playbook.length > 0 && (
            <>
              <h4>{t('ui.habit.playbook')}</h4>
              <ul class="plain">
                {hm.playbook.map((p) => (
                  <li key={`${p.situation}|${p.action}`}>
                    {t('ui.habit.when')} <strong>{t(`situation.${p.situation}`)}</strong>:{' '}
                    {actionWords(p.action)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}

function ObserverCard({ e, tick }: { e: ReputationEntry; tick: number }) {
  return (
    <li class="observer-card">
      <p>
        <strong>{e.name}</strong>{' '}
        <span class="note">
          · {t(`ui.reputation.kind.${e.kind}`)} ·{' '}
          {e.source === 'intel'
            ? `${t('ui.reputation.asOf')} ${tick - e.asOf === 0 ? t('ui.reputation.now') : `${tick - e.asOf} ${t('ui.reputation.cyclesAgo')}`}`
            : t('ui.reputation.watched')}
          {e.accuracy !== null &&
            ` · ${t('ui.reputation.accuracy')} ${Math.round(e.accuracy * 100)}%`}
        </span>
      </p>
      {e.axes.map((a) => (
        <div key={a.axis} class="observer-axis">
          <span class="observer-axis-name">{t(`habit.${a.axis}`)}</span>
          <AxisTrack axis={a.axis} low={a.low} high={a.high} />
          <span class="note mono">
            {t('ui.reputation.sure')} {Math.round(a.confidence * 100)}%
          </span>
        </div>
      ))}
    </li>
  );
}

export function WhatTheyThink({ snap }: { snap: SessionSnapshot }) {
  const r = snap.view.reputation;
  return (
    <section class="block what-they-think" aria-label={t('ui.reputation.title')}>
      <h3>{t('ui.reputation.title')}</h3>
      {r.entries.length === 0 ? (
        <Empty>{r.readable ? t('ui.reputation.nobody') : t('ui.reputation.unreadable')}</Empty>
      ) : (
        <ul class="plain observer-list">
          {r.entries.map((e) => (
            <ObserverCard key={`${e.source}:${e.observer}`} e={e} tick={snap.view.tick} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Both panels, side by side, for the Notebook scene. */
export function ReputationPanel({ snap }: { snap: SessionSnapshot }) {
  return (
    <div class="two-col reputation">
      <HabitMeter snap={snap} />
      <WhatTheyThink snap={snap} />
    </div>
  );
}
