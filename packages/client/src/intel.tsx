/**
 * Intel scene (section 14) as a corkboard (D-094): each claim your sources made is an index card
 * pinned to the board, with how sure you can be from everything filed (a pencil-shaded bar,
 * never a verdict) and the reports behind it as typed slips you can cross-check. Rumors are
 * sticky notes with your responses, the secrets you know are folders, and your sources are ID
 * badges with your estimate of each. Reads the FoggedView, sends Commands.
 */
import { useContext } from 'preact/hooks';
import type { Command, FoggedView } from '@mandate/core';
import { UiCtx } from './context';
import { t, type SessionSnapshot } from './session';
import { humanize, refFor, targetKeyName, tf } from './ui';

/** A subject id as a name: a person, a party, or the country. */
function subjectName(v: FoggedView, subject: string): string {
  if (subject.includes(':') && !subject.startsWith('act:') && !subject.startsWith('party:'))
    return targetKeyName(v, subject);
  return (
    v.actors.find((a) => a.id === subject)?.name ??
    v.parties.find((p) => p.id === subject)?.name ??
    (subject === v.nation.id ? v.nation.name : humanize(subject))
  );
}

function claimText(v: FoggedView, labelKey: string, asserts: boolean, subject: string): string {
  return t(`${labelKey}.${asserts ? 'yes' : 'no'}`).replace('{subject}', subjectName(v, subject));
}

function sourceLabel(v: FoggedView, id: string): string {
  const src = v.intel.sources.find((x) => x.id === id);
  return src ? t(src.labelKey) : humanize(id);
}

/** A label strip of masking tape across the top of a board section. */
function Tape({ children }: { children: string }) {
  return <h3 class="tape">{children}</h3>;
}

export function IntelScene({ snap, send }: { snap: SessionSnapshot; send: (c: Command) => void }) {
  const ui = useContext(UiCtx);
  const v = snap.view;
  const I = v.intel;
  return (
    <>
      <div class="scene-head">
        <h2>{t('ui.scene.intel')}</h2>
        <p>{t('ui.intel.hint')}</p>
      </div>

      <div class="corkboard">
        <section class="cork-claims" aria-label={t('ui.intel.claims')}>
          <Tape>{t('ui.intel.claims')}</Tape>
          {I.claims.length === 0 ? (
            <p class="cork-empty">{t('ui.intel.none')}</p>
          ) : (
            <div class="pinned">
              {I.claims.map((c, i) => {
                const reports = I.reports.filter(
                  (r) => r.topic === c.topic && r.subject === c.subject,
                );
                const pct = Math.round(c.belief * 100);
                return (
                  <article class={`index-card tilt-${i % 3}`} key={`${c.topic}|${c.subject}`}>
                    <span class="pin" aria-hidden="true" />
                    <h4>{claimText(v, c.labelKey, true, c.subject)}</h4>
                    {c.sharedOrigin && <span class="thread">{t('ui.intel.sharedOrigin')}</span>}
                    <div class="pencil-bar" aria-label={`${t('ui.intel.belief')} ${pct}%`}>
                      <span class="pencil-fill" style={{ width: `${pct}%` }} />
                      <span class="pencil-label">
                        {t('ui.intel.belief')} ~{pct}%
                      </span>
                    </div>
                    <ul class="slips">
                      {reports.map((r) => (
                        <li key={r.id} class="slip">
                          <span class="slip-text">
                            <span class="slip-src">{sourceLabel(v, r.sourceId)}</span>
                            {r.checkOf !== null && (
                              <span class="slip-mark">{t('ui.intel.crossCheck')}</span>
                            )}
                            <span>{claimText(v, c.labelKey, r.asserts, r.subject)}</span>
                            <span class="slip-meta">
                              {t('ui.cycle')} {r.tick} · {t('ui.intel.stated')}{' '}
                              {Math.round(r.stated * 100)}%
                            </span>
                          </span>
                          {r.checkOf === null &&
                            (r.verified ? (
                              <span class="checked-stamp">{t('ui.intel.checked')}</span>
                            ) : (
                              <button
                                class="stamp-btn"
                                onClick={() => send({ t: 'VerifyReport', reportId: r.id })}
                                title={`${I.verifyCost} ${t('ui.attention')}`}
                              >
                                {t('ui.intel.verify')}
                              </button>
                            ))}
                        </li>
                      ))}
                    </ul>
                    {v.actors.some((a) => a.id === c.subject) && (
                      <button class="link" onClick={() => ui.select(refFor(v, 'actor', c.subject))}>
                        {t('ui.intel.openSubject')}
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <div class="cork-side">
          <section class="cork-rumors" aria-label={t('rumors.title')}>
            <Tape>{t('rumors.title')}</Tape>
            {v.rumors.length === 0 ? (
              <p class="cork-empty">{t('ui.rumors.none')}</p>
            ) : (
              <div class="notes">
                {[...v.rumors].reverse().map((r, i) => (
                  <article class={`sticky tilt-${(i + 1) % 3} spread-${r.spread}`} key={r.id}>
                    <p class="sticky-spread">{t(`ui.rumor.spread.${r.spread}`)}</p>
                    <p class="sticky-text">
                      {t(`rumor.${r.topic}`)
                        .replace('{target}', subjectName(v, r.subject))
                        .replace(/\{[a-z]+\}/g, t('ui.someone'))}
                    </p>
                    <p class="sticky-meta">
                      {r.originKnown
                        ? `${t('ui.rumor.origin')}: ${r.origin ? subjectName(v, r.origin) : '?'}`
                        : t('ui.rumor.originUnknown')}
                      {r.mutated ? ` · ${t('ui.rumor.mutated')}` : ''}
                    </p>
                    <div class="sticky-actions">
                      {(['deny', 'counter', 'investigate', 'leakTruth'] as const).map((a) => (
                        <button
                          key={a}
                          onClick={() => send({ t: 'RespondRumor', rumorId: r.id, action: a })}
                        >
                          {t(`ui.rumor.${a}`)}
                        </button>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section class="cork-secrets" aria-label={t('ui.intel.secrets')}>
            <Tape>{t('ui.intel.secrets')}</Tape>
            {I.secrets.length === 0 ? (
              <p class="cork-empty">{t('ui.intel.noSecrets')}</p>
            ) : (
              <div class="folders">
                {I.secrets.map((x) => (
                  <article class="folder" key={x.id}>
                    <span class="folder-tab">
                      {tf(`secret.topic.${x.topic}`, humanize(x.topic))}
                    </span>
                    <p class="folder-subject">
                      {x.aboutYou ? t('ui.secret.aboutYou') : subjectName(v, x.subject)}
                    </p>
                    <p class="folder-meta">
                      {t(`ui.secret.evidence.${x.evidence}`)} ·{' '}
                      {t('ui.secret.age').replace('{n}', String(x.age))} ·{' '}
                      {x.holders === null
                        ? t('ui.secret.holdersUnknown')
                        : t('ui.secret.holders').replace('{n}', String(x.holders))}
                    </p>
                    {(x.out || x.buried || x.inTheNews) && (
                      <p class="folder-stamps">
                        {x.out && <span class="checked-stamp">{t('ui.secret.out')}</span>}
                        {x.buried && <span class="checked-stamp">{t('ui.secret.buried')}</span>}
                        {x.inTheNews && (
                          <span class="checked-stamp">{t('ui.secret.inTheNews')}</span>
                        )}
                      </p>
                    )}
                    <div class="folder-actions">
                      {!x.out && (
                        <>
                          <button
                            onClick={() =>
                              send({ t: 'HandleSecret', secretId: x.id, action: 'preempt' })
                            }
                          >
                            {t('ui.secret.preempt')}
                          </button>
                          <button
                            onClick={() =>
                              send({ t: 'HandleSecret', secretId: x.id, action: 'bury' })
                            }
                          >
                            {t('ui.secret.bury')}
                          </button>
                        </>
                      )}
                      {x.inTheNews && (
                        <button
                          onClick={() =>
                            send({ t: 'HandleSecret', secretId: x.id, action: 'discredit' })
                          }
                        >
                          {t('ui.secret.discredit')}
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        <section class="cork-sources" aria-label={t('ui.intel.sources')}>
          <Tape>{t('ui.intel.sources')}</Tape>
          <div class="badges">
            {I.sources.map((src) => (
              <article class="badge-card" key={src.id}>
                <span class="badge-clip" aria-hidden="true" />
                <span class="badge-photo" aria-hidden="true" />
                <span class="badge-text">
                  <strong>{t(src.labelKey)}</strong>
                  <span>{tf(`source.kind.${src.kind}`, humanize(src.kind))}</span>
                  <span class="mono">
                    {t('ui.intel.yourEstimate')} ~{Math.round(src.estimate * 100)}%
                  </span>
                  {src.checks.agree + src.checks.disagree > 0 && (
                    <span>
                      {t('ui.intel.checks')
                        .replace('{agree}', String(src.checks.agree))
                        .replace('{disagree}', String(src.checks.disagree))}
                    </span>
                  )}
                </span>
              </article>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
