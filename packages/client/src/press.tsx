/**
 * Press room (section 14, Y5) as a newsstand (D-094): each paper's front page hangs on the rack
 * as printed (same story, different headline), with its owner, readership, and your access on a
 * tag beneath and what you can do with that paper. A podium holds the press conference and
 * regulation, with how crowded the news is and how long you have kept quiet; the voter blocs sit
 * as an audience, each with the way its mood is moving. Tone is a word, never a number; spin is
 * flagged only when you have earned the hint.
 */
import type { Command, FoggedView } from '@mandate/core';
import { newsPicture, paperMark, Picture } from './picture';
import { t, type SessionSnapshot } from './session';
import { humanize, tf } from './ui';

const TONE: Record<string, string> = { '-1': 'hostile', '0': 'straight', '1': 'friendly' };
const MOOD: Record<string, string> = { '-1': 'souring', '0': 'steady', '1': 'warming' };
/** Direction glyphs for a mood (a direction, not a verdict). */
const MOOD_GLYPH: Record<string, string> = { souring: '↘', steady: '→', warming: '↗' };
/** Crowding levels the meter shows (0 to 3). */
const CROWD_MAX = 3;

function ownerLabel(v: FoggedView, owner: string): string {
  if (owner === 'independent' || owner === 'state') return t(`ui.press.owner.${owner}`);
  const f = v.factions.find((x) => x.id === owner);
  return t('ui.press.owner.faction').replace(
    '{owner}',
    f ? tf(`faction.${f.kind}`, f.name) : humanize(owner),
  );
}

const kickerKey = (tone: string): string =>
  `headline.kicker.${tone === 'straight' ? 'neutral' : tone}`;

export function PressRoom({ snap, send }: { snap: SessionSnapshot; send: (c: Command) => void }) {
  const v = snap.view;
  const P = v.press;
  const fp = P.frontPage;
  const crowd = Math.max(0, Math.min(CROWD_MAX, fp?.crowding ?? 0));
  return (
    <>
      <div class="scene-head">
        <h2>{t('ui.scene.press')}</h2>
        <p>{t('ui.press.hint')}</p>
      </div>

      <section class="newsstand" aria-label={t('ui.press.outlets')}>
        <div class="stand-sign">
          <span class="stand-title">{t('ui.press.outlets')}</span>
          <span class="stand-date mono">
            {t('ui.cycle')} {fp?.tick ?? v.tick}
          </span>
        </div>
        <div class="stand-rack">
          {P.outlets.map((o, i) => {
            const page = fp?.pages.find((p) => p.outlet === o.id);
            const lead = page?.stories[0];
            const rest = page?.stories.slice(1, 3) ?? [];
            const leadTone = lead ? (TONE[String(lead.tone)] ?? 'straight') : 'straight';
            return (
              <figure class="rack-slot" key={o.id}>
                <article class={`sheet tilt-${i % 3}`} aria-label={t(o.labelKey)}>
                  <header class="sheet-mast">
                    <Picture id={paperMark(o.id)} class="sheet-mark" />
                    <span class="sheet-name">{t(o.labelKey)}</span>
                    <span class="sheet-rule" aria-hidden="true" />
                  </header>
                  {!lead ? (
                    <p class="sheet-empty">{fp ? t('news.empty') : t('ui.press.noPaper')}</p>
                  ) : (
                    <>
                      <Picture id={newsPicture(lead.domain, i)} class="sheet-photo" />
                      <h4 class="sheet-headline">{t(lead.labelKey)}</h4>
                      <p class="sheet-kicker">{t(kickerKey(leadTone))}</p>
                      <span class={`stamp tone-${leadTone}`}>{t(`ui.press.tone.${leadTone}`)}</span>
                      {lead.spinHint && <span class="pencil">{t('ui.press.spinHint')}</span>}
                      {rest.map((st, k) => {
                        const tone = TONE[String(st.tone)] ?? 'straight';
                        return (
                          <p class="sheet-story" key={k}>
                            {t(st.labelKey)}{' '}
                            <span class="sheet-tone">· {t(`ui.press.tone.${tone}`)}</span>
                            {st.spinHint && (
                              <span class="pencil small">{t('ui.press.spinHint')}</span>
                            )}
                          </p>
                        );
                      })}
                    </>
                  )}
                </article>
                <figcaption class="price-tag">
                  <span>{ownerLabel(v, o.owner)}</span>
                  <span class="mono">
                    {Math.round(o.circulation * 100)}% {t('ui.press.readers')}
                  </span>
                  <span>
                    {t('ui.press.accessLabel')}: <strong>{t(`ui.press.access.${o.access}`)}</strong>
                  </span>
                </figcaption>
                <div class="slot-actions">
                  {(['grantAccess', 'denyAccess', 'exclusive', 'threaten'] as const).map((a) => (
                    <button
                      key={a}
                      onClick={() => send({ t: 'PressAction', outletId: o.id, action: a })}
                    >
                      {t(`ui.press.${a}`)}
                    </button>
                  ))}
                </div>
              </figure>
            );
          })}
        </div>
        <div class="stand-shelf" aria-hidden="true" />
      </section>

      <div class="press-floor">
        <section class="podium" aria-label={t('ui.press.pressConference')}>
          <div class="lectern" aria-hidden="true">
            <span class="mic" />
          </div>
          <div class="podium-body">
            <div class="noise" aria-label={t(`ui.press.crowding.${crowd}`)}>
              <div class="noise-bars" aria-hidden="true">
                {Array.from({ length: CROWD_MAX + 1 }, (_, k) => (
                  <span key={k} class={k <= crowd ? 'lit' : ''} />
                ))}
              </div>
              <span>{t(`ui.press.crowding.${crowd}`)}</span>
            </div>
            <p class="note">
              {t('ui.press.silence')}: <strong class="mono">{P.silence}</strong>
            </p>
            <div class="actions-row">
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
        </section>

        <section class="audience" aria-label={t('ui.press.moods')}>
          <h3>{t('ui.press.moods')}</h3>
          <ul class="audience-row">
            {Object.entries(P.moods).map(([bloc, m]) => {
              const mood = MOOD[String(m)] ?? 'steady';
              return (
                <li key={bloc} class={`viewer mood-${mood}`}>
                  <span class="viewer-figure" aria-hidden="true">
                    <span class="head" />
                    <span class="body" />
                  </span>
                  <span class="viewer-name">{tf(`bloc.${bloc}`, humanize(bloc))}</span>
                  <span class="viewer-mood">
                    <span aria-hidden="true">{MOOD_GLYPH[mood]}</span> {t(`ui.press.mood.${mood}`)}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </>
  );
}
