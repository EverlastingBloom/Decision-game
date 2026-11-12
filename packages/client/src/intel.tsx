/**
 * Intel scene (section 14): what your sources claim, how sure the game is from everything filed
 * (a belief bar, never a verdict), cross-checks, your estimate of each source, the rumor board
 * with your responses, and the secrets you know. Reads the FoggedView, sends Commands.
 */
import { useContext } from 'preact/hooks';
import type { Command, FoggedView } from '@mandate/core';
import { UiCtx } from './context';
import { t, type SessionSnapshot } from './session';
import { Empty, humanize, refFor, targetKeyName, tf } from './ui';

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

      <section class="block" aria-label={t('ui.intel.claims')}>
        <h3>{t('ui.intel.claims')}</h3>
        {I.claims.length === 0 ? (
          <Empty>{t('ui.intel.none')}</Empty>
        ) : (
          <div class="claims">
            {I.claims.map((c) => {
              const reports = I.reports.filter(
                (r) => r.topic === c.topic && r.subject === c.subject,
              );
              const pct = Math.round(c.belief * 100);
              return (
                <article class="claim" key={`${c.topic}|${c.subject}`}>
                  <header>
                    <h4>{claimText(v, c.labelKey, true, c.subject)}</h4>
                    {c.sharedOrigin && <span class="tag">{t('ui.intel.sharedOrigin')}</span>}
                  </header>
                  <div class="belief" aria-label={`${t('ui.intel.belief')} ${pct}%`}>
                    <span class="belief-fill" style={{ width: `${pct}%` }} />
                    <span class="belief-label mono">
                      {t('ui.intel.belief')} ~{pct}%
                    </span>
                  </div>
                  <ul class="plain">
                    {reports.map((r) => (
                      <li key={r.id} class="row">
                        <span class="note mono">{r.tick}</span>
                        <span class="grow">
                          <strong>{sourceLabel(v, r.sourceId)}</strong>
                          {r.checkOf !== null && (
                            <span class="tag">{t('ui.intel.crossCheck')}</span>
                          )}
                          : {claimText(v, c.labelKey, r.asserts, r.subject)}
                          <span class="note">
                            {' '}
                            · {t('ui.intel.stated')} {Math.round(r.stated * 100)}%
                          </span>
                        </span>
                        {r.checkOf === null &&
                          (r.verified ? (
                            <span class="tag">{t('ui.intel.checked')}</span>
                          ) : (
                            <button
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

      <div class="two-col">
        <section class="block" aria-label={t('rumors.title')}>
          <h3>{t('rumors.title')}</h3>
          {v.rumors.length === 0 ? (
            <Empty>{t('ui.rumors.none')}</Empty>
          ) : (
            <ul class="plain">
              {[...v.rumors].reverse().map((r) => (
                <li key={r.id} class="rumor-row">
                  <p>
                    <span class={`tag spread-${r.spread}`}>{t(`ui.rumor.spread.${r.spread}`)}</span>
                    {t(`rumor.${r.topic}`)
                      .replace('{target}', subjectName(v, r.subject))
                      .replace(/\{[a-z]+\}/g, t('ui.someone'))}
                  </p>
                  <p class="note">
                    {r.originKnown
                      ? `${t('ui.rumor.origin')}: ${r.origin ? subjectName(v, r.origin) : '?'}`
                      : t('ui.rumor.originUnknown')}
                    {r.mutated ? ` · ${t('ui.rumor.mutated')}` : ''}
                  </p>
                  <div class="actions-row tight-row">
                    {(['deny', 'counter', 'investigate', 'leakTruth'] as const).map((a) => (
                      <button
                        key={a}
                        onClick={() => send({ t: 'RespondRumor', rumorId: r.id, action: a })}
                      >
                        {t(`ui.rumor.${a}`)}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div class="stack">
          <section class="block" aria-label={t('ui.intel.secrets')}>
            <h3>{t('ui.intel.secrets')}</h3>
            {I.secrets.length === 0 ? (
              <Empty>{t('ui.intel.noSecrets')}</Empty>
            ) : (
              <ul class="plain">
                {I.secrets.map((x) => (
                  <li key={x.id}>
                    <p>
                      <strong>{tf(`secret.topic.${x.topic}`, humanize(x.topic))}</strong>
                      {' · '}
                      {x.aboutYou ? t('ui.secret.aboutYou') : subjectName(v, x.subject)}
                    </p>
                    <p class="note">
                      {t(`ui.secret.evidence.${x.evidence}`)} ·{' '}
                      {t('ui.secret.age').replace('{n}', String(x.age))} ·{' '}
                      {x.holders === null
                        ? t('ui.secret.holdersUnknown')
                        : t('ui.secret.holders').replace('{n}', String(x.holders))}
                      {x.out ? ` · ${t('ui.secret.out')}` : ''}
                      {x.buried ? ` · ${t('ui.secret.buried')}` : ''}
                      {x.inTheNews ? ` · ${t('ui.secret.inTheNews')}` : ''}
                    </p>
                    <div class="actions-row tight-row">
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
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section class="block" aria-label={t('ui.intel.sources')}>
            <h3>{t('ui.intel.sources')}</h3>
            <ul class="plain">
              {I.sources.map((src) => (
                <li key={src.id} class="row">
                  <span class="grow">
                    <strong>{t(src.labelKey)}</strong>
                    <span class="note"> · {tf(`source.kind.${src.kind}`, humanize(src.kind))}</span>
                  </span>
                  <span class="note">
                    {t('ui.intel.yourEstimate')} ~{Math.round(src.estimate * 100)}%
                    {src.checks.agree + src.checks.disagree > 0 &&
                      ` · ${t('ui.intel.checks')
                        .replace('{agree}', String(src.checks.agree))
                        .replace('{disagree}', String(src.checks.disagree))}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}
