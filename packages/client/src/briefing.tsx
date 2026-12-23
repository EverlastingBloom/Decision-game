/**
 * Briefing scene (section 18): the numbers as metric cards (value, unit, uncertainty, change,
 * trend, what the figure means), the morning papers as a front page, advisors as memos, and
 * rumors heard. Shows only what the FoggedView carries; nothing is marked good or bad.
 */
import { useContext } from 'preact/hooks';
import type { FoggedMetric, FoggedView } from '@mandate/core';
import { UiCtx } from './context';
import { Avatar } from './people';
import { newsPicture, Picture } from './picture';
import { t, type SessionSnapshot } from './session';
import {
  Delta,
  Empty,
  metricLabel,
  officeName,
  refFor,
  Sparkline,
  targetKeyName,
  targetName,
  tf,
} from './ui';

function fmt(n: number): string {
  return Math.abs(n) >= 100 ? n.toFixed(0) : n.toFixed(1);
}

function MetricCard({ k, m }: { k: string; m: FoggedMetric }) {
  const label = tf(`metric.${k}`, k);
  const unit = tf(`metric.${k}.unit`, '');
  const desc = tf(`metric.${k}.desc`, '');
  const scale100 = k.startsWith('society.');
  return (
    <article class="metric">
      <header>
        <h4>{label}</h4>
        {m.lag > 0 && (
          <span class="tag" title={t('ui.lag.hint')}>
            {t('ui.lag')}
          </span>
        )}
      </header>
      <div class="metric-row">
        <div class="metric-value">
          {m.shown === null ? (
            <span class="unknown">{t('ui.unknown')}</span>
          ) : (
            <>
              <span class="big">{fmt(m.shown)}</span>
              {unit && <span class="unit">{unit}</span>}
            </>
          )}
          {m.shown !== null && m.band > 0 && (
            <span class="band" title={t('ui.band.hint')}>
              ± {fmt(m.band)}
            </span>
          )}
        </div>
        <Sparkline series={m.series} label={label} />
      </div>
      {scale100 && m.shown !== null && (
        <div class="scale" aria-hidden="true">
          <span
            class="scale-band"
            style={{
              left: `${Math.max(0, m.shown - m.band)}%`,
              width: `${Math.min(100, 2 * m.band)}%`,
            }}
          />
          <span class="scale-mark" style={{ left: `${Math.min(100, Math.max(0, m.shown))}%` }} />
        </div>
      )}
      <footer>
        <Delta series={m.series} />
        {desc && <p class="desc">{desc}</p>}
      </footer>
    </article>
  );
}

export function MetricGrid({ v, group }: { v: FoggedView; group: 'econ' | 'society' }) {
  const rows = Object.entries(v.nation.telemetry).filter(([k]) => k.startsWith(`${group}.`));
  return (
    <section class="block" aria-label={t(group === 'econ' ? 'ui.economy' : 'ui.society')}>
      <h3>{t(group === 'econ' ? 'ui.economy' : 'ui.society')}</h3>
      <div class="metric-grid">
        {rows.map(([k, m]) => (
          <MetricCard key={k} k={k} m={m} />
        ))}
      </div>
    </section>
  );
}

/** The morning papers as a front page: the lead story large, the rest in columns. */
export function FrontPage({ snap, compact }: { snap: SessionSnapshot; compact?: boolean }) {
  const v = snap.view;
  const news = compact ? v.news.slice(0, 5) : v.news;
  const [lead, ...rest] = news;
  return (
    <section class="paper" aria-label={t('news.panel')}>
      <header class="masthead">
        <span class="paper-name">{t('ui.paper.name').replace('{nation}', v.nation.name)}</span>
        <span class="paper-date">
          {t('ui.cycle')} {v.tick}
        </span>
      </header>
      {!lead ? (
        <Empty>{t('news.empty')}</Empty>
      ) : (
        <>
          <article class="lead">
            {lead.warning && <span class="tag unconfirmed">{t('news.warning')}</span>}
            <Picture id={newsPicture(lead.domain, lead.tick)} class="lead-photo" />
            <h4 class="headline">{t(lead.labelKey)}</h4>
            <p class="byline">
              {tf(`domain.${lead.domain}`, lead.domain)} · {t('ui.cycle')} {lead.tick}
            </p>
          </article>
          {rest.length > 0 && (
            <ul class="stories">
              {rest.map((n, i) => (
                <li key={`${n.tick}:${i}`}>
                  <p class="story">
                    {n.warning && <span class="tag unconfirmed">{t('news.warning')}</span>}
                    {t(n.labelKey)}
                  </p>
                  <p class="byline">
                    {tf(`domain.${n.domain}`, n.domain)} · {t('ui.cycle')} {n.tick}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {!compact && v.nation.shocks.length > 0 && (
        <p class="shocks" aria-live="polite">
          {v.nation.shocks.map((sh) => t(sh.labelKey)).join(' · ')}
        </p>
      )}
    </section>
  );
}

/** Advisors as memos: who says it, what they claim, what they suggest, any tell you noticed. */
export function AdviceMemos({ snap }: { snap: SessionSnapshot }) {
  const ui = useContext(UiCtx);
  const v = snap.view;
  return (
    <section class="block" aria-label={t('advice.title')}>
      <h3>{t('advice.title')}</h3>
      {v.advice.length === 0 ? (
        <Empty>{t('ui.advice.none')}</Empty>
      ) : (
        <div class="memos">
          {v.advice.map((a) => {
            const who = v.actors.find((x) => x.id === a.advisor);
            const name = who?.name ?? a.advisor;
            const verb =
              v.verbs.catalog.find((c) => c.id === a.recommended?.verb)?.label ??
              a.recommended?.verb;
            return (
              <article class="memo" key={a.id}>
                <Avatar
                  name={name}
                  level={who?.observation ?? 0}
                  archetype={who?.archetype}
                  size={40}
                  tell={a.tell === 'tell.portrait'}
                />
                <div>
                  <p class="memo-from">
                    <button class="link" onClick={() => ui.select(refFor(v, 'actor', a.advisor))}>
                      <strong>{name}</strong>
                    </button>
                    {who?.office && <span class="note"> · {officeName(who.office)}</span>}
                  </p>
                  <p class="memo-claim">
                    “
                    {t('advice.claim')
                      .replace('{metric}', metricLabel(v, a.topic))
                      .replace('{value}', String(Math.round(a.claim * 10) / 10))}
                    ”
                  </p>
                  <p class="memo-rec">
                    {a.recommended
                      ? t('advice.recommend')
                          .replace('{verb}', verb ?? '')
                          .replace('{target}', targetName(v, a.recommended.target))
                      : t('advice.none')}
                  </p>
                  {a.tell && <p class="memo-tell">{t(a.tell)}</p>}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function Rumors({ snap }: { snap: SessionSnapshot }) {
  const v = snap.view;
  const list = [...v.rumors].reverse().slice(0, 6);
  return (
    <section class="block" aria-label={t('rumors.title')}>
      <h3>{t('rumors.title')}</h3>
      {list.length === 0 ? (
        <Empty>{t('ui.rumors.none')}</Empty>
      ) : (
        <ul class="rumors">
          {list.map((r) => (
            <li key={r.id}>
              <span class="tag">{t('ui.heard')}</span>
              {t(`rumor.${r.topic}`)
                .replace(
                  '{target}',
                  r.subject.includes(':') ? targetKeyName(v, r.subject) : r.subject,
                )
                .replace(/\{[a-z]+\}/g, t('ui.someone'))}
              <span class="note">
                {' '}
                · {t('ui.cycle')} {r.tick}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
