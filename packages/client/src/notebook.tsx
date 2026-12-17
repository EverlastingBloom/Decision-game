/**
 * Notebook scene (section 1A, section 17): the Lab Notebook (raw tallies of what you tried and
 * what you saw), the Hypothesis Board (pin a belief, evidence attaches as counts, confirm only
 * when enough consistent cases exist), and the Field Manual (notes from what you witnessed).
 * Nothing here says what is true; the counts are yours to read.
 */
import { ReputationPanel } from './reputation';
import { useState } from 'preact/hooks';
import type { Command, FoggedView } from '@mandate/core';
import { content, t, type SessionSnapshot } from './session';
import { Empty, humanize, tf } from './ui';
import { FlagsInPlay } from './ledger';

function verbLabel(v: FoggedView, id: string): string {
  return v.verbs.catalog.find((c) => c.id === id)?.label ?? humanize(id);
}
function typeLabel(id: string | null): string {
  return id === null ? t('ui.notebook.unknownType') : tf(`archetype.${id}`, humanize(id));
}

/** A Field Manual note's text, from what the note is about. */
function noteText(v: FoggedView, id: string): string {
  const [category, ...rest] = id.split(':');
  const key = rest.join(':');
  switch (category) {
    case 'sprout': {
      const def = content.sprouts.find((x) => x.id === key);
      const first = def?.emit.find((e) => 'event' in e);
      const ev =
        first && 'event' in first ? content.events.find((x) => x.id === first.event) : null;
      return t('manual.sprout').replace('{event}', ev ? t(ev.labelKey) : humanize(key));
    }
    case 'hyp': {
      const [verb, who, expect] = key.split(':');
      return t(`manual.hypothesis.${expect === 'fails' ? 'fails' : 'works'}`)
        .replace('{verb}', verbLabel(v, verb ?? ''))
        .replace('{who}', who === 'any' ? t('manual.hypothesis.anyone') : typeLabel(who ?? null));
    }
    default:
      return tf(`manual.${category}.${key}`, humanize(key));
  }
}

export function NotebookScene({
  snap,
  send,
}: {
  snap: SessionSnapshot;
  send: (c: Command) => void;
}) {
  const v = snap.view;
  const K = v.knowledge;
  const [verb, setVerb] = useState(v.verbs.catalog[0]?.id ?? '');
  const [type, setType] = useState('');
  const [expect, setExpect] = useState<'works' | 'fails'>('fails');
  const categories = [...new Set(K.manual.map((m) => m.category))];
  return (
    <>
      <div class="scene-head">
        <h2>{t('ui.scene.notebook')}</h2>
        <p>{t('ui.notebook.hint')}</p>
      </div>
      <div class="two-col">
        <section class="block" aria-label={t('ui.notebook.title')}>
          <h3>{t('ui.notebook.title')}</h3>
          {K.notebook.length === 0 ? (
            <Empty>{t('ui.notebook.empty')}</Empty>
          ) : (
            <table class="grid-table">
              <thead>
                <tr>
                  <th>{t('ui.notebook.action')}</th>
                  <th>{t('ui.notebook.on')}</th>
                  <th>{t('ui.notebook.worked')}</th>
                  <th>{t('ui.notebook.failed')}</th>
                  <th>{t('ui.notebook.mixed')}</th>
                </tr>
              </thead>
              <tbody>
                {K.notebook.map((row) => (
                  <tr key={`${row.verb}|${row.archetype ?? ''}`}>
                    <td>{verbLabel(v, row.verb)}</td>
                    <td>{typeLabel(row.archetype)}</td>
                    <td class="mono">
                      {row.works} / {row.tries}
                    </td>
                    <td class="mono">{row.fails}</td>
                    <td class="mono">{row.mixed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section class="block" aria-label={t('ui.hypo.title')}>
          <h3>{t('ui.hypo.title')}</h3>
          <div class="form-grid">
            <label class="field">
              <span>{t('ui.notebook.action')}</span>
              <select value={verb} onChange={(e) => setVerb((e.target as HTMLSelectElement).value)}>
                {v.verbs.catalog.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label class="field">
              <span>{t('ui.notebook.on')}</span>
              <select value={type} onChange={(e) => setType((e.target as HTMLSelectElement).value)}>
                <option value="">{t('manual.hypothesis.anyone')}</option>
                {content.archetypes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {t(a.labelKey)}
                  </option>
                ))}
              </select>
            </label>
            <label class="field">
              <span>{t('ui.hypo.expect')}</span>
              <select
                value={expect}
                onChange={(e) =>
                  setExpect((e.target as HTMLSelectElement).value as 'works' | 'fails')
                }
              >
                <option value="works">{t('ui.hypo.works')}</option>
                <option value="fails">{t('ui.hypo.fails')}</option>
              </select>
            </label>
          </div>
          <div class="actions-row">
            <button
              class="primary"
              onClick={() =>
                send({ t: 'PinHypothesis', verb, archetype: type === '' ? null : type, expect })
              }
            >
              {t('ui.hypo.pin')}
            </button>
          </div>
          {K.hypotheses.length === 0 ? (
            <Empty>{t('ui.hypo.none')}</Empty>
          ) : (
            <ul class="plain">
              {K.hypotheses.map((h) => (
                <li key={h.id}>
                  <p>
                    <strong>
                      {verbLabel(v, h.verb)}{' '}
                      {t(h.expect === 'works' ? 'ui.hypo.works' : 'ui.hypo.fails')}{' '}
                      {t('ui.hypo.on')}{' '}
                      {h.archetype === null
                        ? t('manual.hypothesis.anyone')
                        : typeLabel(h.archetype)}
                    </strong>
                    {h.confirmed && <span class="tag gov"> {t('ui.hypo.confirmed')}</span>}
                  </p>
                  <p class="note">
                    {t('ui.hypo.tally')
                      .replace('{s}', String(h.supporting))
                      .replace('{c}', String(h.contradicting))
                      .replace('{u}', String(h.unrelated))}
                  </p>
                  {!h.confirmed && (
                    <div class="actions-row tight-row">
                      <button
                        disabled={!h.canConfirm}
                        title={t('ui.hypo.confirmHint').replace('{n}', String(K.confirmAfter))}
                        onClick={() => send({ t: 'ConfirmHypothesis', id: h.id })}
                      >
                        {t('ui.hypo.confirm')}
                      </button>
                      <button onClick={() => send({ t: 'DropHypothesis', id: h.id })}>
                        {t('ui.hypo.drop')}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section class="block" aria-label={t('ui.manual.title')}>
        <h3>{t('ui.manual.title')}</h3>
        {K.manual.length === 0 ? (
          <Empty>{t('ui.manual.empty')}</Empty>
        ) : (
          categories.map((cat) => (
            <div key={cat}>
              <h4 class="sub">{tf(`ui.manual.category.${cat}`, humanize(cat))}</h4>
              <ul class="plain">
                {K.manual
                  .filter((m) => m.category === cat)
                  .map((m) => (
                    <li key={m.id} class="row">
                      <span class="grow">{noteText(v, m.id)}</span>
                      <span class="note mono">×{m.seenCount}</span>
                    </li>
                  ))}
              </ul>
            </div>
          ))
        )}
      </section>
      {/* M9: your Habit Meter and what the world thinks of you (section 16). */}
      <ReputationPanel snap={snap} />
      {/* D-123: the flags you can see. */}
      <FlagsInPlay v={v} />
    </>
  );
}
