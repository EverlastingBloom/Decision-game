/**
 * Press room (section 14, Y5): each paper's front page as printed (same story, different
 * headline), how crowded the news is, how each bloc's mood is moving, and what you can do with
 * each paper. Tone is shown as a word, never a number; spin is flagged only when you have earned
 * the hint.
 */
import type { Command, FoggedView } from '@mandate/core';
import { t, type SessionSnapshot } from './session';
import { Empty, humanize, tf } from './ui';

const TONE: Record<string, string> = { '-1': 'hostile', '0': 'straight', '1': 'friendly' };
const MOOD: Record<string, string> = { '-1': 'souring', '0': 'steady', '1': 'warming' };

function ownerLabel(v: FoggedView, owner: string): string {
  if (owner === 'independent' || owner === 'state') return t(`ui.press.owner.${owner}`);
  const f = v.factions.find((x) => x.id === owner);
  return t('ui.press.owner.faction').replace(
    '{owner}',
    f ? tf(`faction.${f.kind}`, f.name) : humanize(owner),
  );
}

export function PressRoom({ snap, send }: { snap: SessionSnapshot; send: (c: Command) => void }) {
  const v = snap.view;
  const P = v.press;
  const fp = P.frontPage;
  return (
    <>
      <div class="scene-head">
        <h2>{t('ui.scene.press')}</h2>
        <p>{t('ui.press.hint')}</p>
      </div>
      <div class="press-bar">
        <span class={`crowding c${fp?.crowding ?? 0}`}>
          {t(`ui.press.crowding.${fp?.crowding ?? 0}`)}
        </span>
        <span class="note">
          {t('ui.press.silence')}: <strong class="mono">{P.silence}</strong>
        </span>
        <div class="actions-row tight-row">
          <button
            class="primary"
            onClick={() => send({ t: 'PressAction', outletId: '', action: 'pressConference' })}
          >
            {t('ui.press.pressConference')}
          </button>
          <button onClick={() => send({ t: 'PressAction', outletId: '', action: 'regulate' })}>
            {t('ui.press.regulate')}
          </button>
        </div>
      </div>

      {!fp ? (
        <Empty>{t('ui.press.noPaper')}</Empty>
      ) : (
        <div class="papers">
          {fp.pages.map((page) => {
            const o = P.outlets.find((x) => x.id === page.outlet);
            return (
              <article class="paper mini" key={page.outlet}>
                <header class="masthead">
                  <span class="paper-name">{o ? t(o.labelKey) : page.outlet}</span>
                  <span class="paper-date">
                    {t('ui.cycle')} {fp.tick}
                  </span>
                </header>
                {page.stories.length === 0 ? (
                  <Empty>{t('news.empty')}</Empty>
                ) : (
                  page.stories.map((st, i) => (
                    <div key={i} class={i === 0 ? 'lead' : 'sub'}>
                      <p class={i === 0 ? 'headline' : 'story'}>
                        {t(st.labelKey)}{' '}
                        <span class="kicker">
                          {t(
                            `headline.kicker.${TONE[String(st.tone)] === 'straight' ? 'neutral' : TONE[String(st.tone)]}`,
                          )}
                        </span>
                      </p>
                      <p class="byline">
                        <span class={`tag tone-${TONE[String(st.tone)]}`}>
                          {t(`ui.press.tone.${TONE[String(st.tone)]}`)}
                        </span>
                        {st.spinHint && (
                          <span class="tag unconfirmed">{t('ui.press.spinHint')}</span>
                        )}
                      </p>
                    </div>
                  ))
                )}
              </article>
            );
          })}
        </div>
      )}

      <div class="two-col">
        <section class="block" aria-label={t('ui.press.outlets')}>
          <h3>{t('ui.press.outlets')}</h3>
          <div class="outlets">
            {P.outlets.map((o) => (
              <article class="outlet" key={o.id}>
                <header>
                  <strong>{t(o.labelKey)}</strong>
                  <span class="note">
                    {' '}
                    · {ownerLabel(v, o.owner)} · {Math.round(o.circulation * 100)}%{' '}
                    {t('ui.press.readers')}
                  </span>
                </header>
                <p class="note">
                  {t('ui.press.accessLabel')}: <strong>{t(`ui.press.access.${o.access}`)}</strong>
                </p>
                <div class="actions-row tight-row">
                  {(['grantAccess', 'denyAccess', 'exclusive', 'threaten'] as const).map((a) => (
                    <button
                      key={a}
                      onClick={() => send({ t: 'PressAction', outletId: o.id, action: a })}
                    >
                      {t(`ui.press.${a}`)}
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>
        <section class="block" aria-label={t('ui.press.moods')}>
          <h3>{t('ui.press.moods')}</h3>
          <ul class="plain">
            {Object.entries(P.moods).map(([bloc, m]) => (
              <li key={bloc} class="row">
                <span class="grow">{tf(`bloc.${bloc}`, humanize(bloc))}</span>
                <span class={`tag mood-${MOOD[String(m)]}`}>
                  {t(`ui.press.mood.${MOOD[String(m)]}`)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
