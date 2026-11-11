/**
 * Law Workshop (M5, section 10). Placeholder UI: draft from clauses, answer amendments, speak,
 * set the budget, decree, read the statute book as the ministers report it, repeal.
 */
import { useState } from 'preact/hooks';
import type { BillId, Command } from '@mandate/core';
import { t, type SessionSnapshot } from './session';

const TONES = ['technical', 'emotional', 'partisan', 'conciliatory'] as const;
const LEVELS = ['lenient', 'standard', 'strict'] as const;

export function LawPanel({ snap, send }: { snap: SessionSnapshot; send: (c: Command) => void }) {
  const v = snap.view;
  const catalog = v.laws.catalog;
  const [clauseId, setClause] = useState(catalog[0]?.id ?? '');
  const def = catalog.find((c) => c.id === clauseId);
  const [params, setParams] = useState<Record<string, number>>({});
  const [level, setLevel] = useState<(typeof LEVELS)[number]>('standard');
  const clause = {
    def: clauseId,
    params: Object.fromEntries(
      (def?.params ?? []).map((p) => [p.name, params[p.name] ?? p.default]),
    ),
    enforcementLevel: level,
  };
  return (
    <section class="panel" aria-label={t('law.panel')}>
      <h3>{t('law.panel')}</h3>
      <label>
        {t('law.clause')}{' '}
        <select
          value={clauseId}
          onChange={(e) => {
            setClause((e.target as HTMLSelectElement).value);
            setParams({});
          }}
        >
          {catalog.map((c) => (
            <option key={c.id} value={c.id}>
              {c.area}: {c.label}
            </option>
          ))}
        </select>
      </label>
      {(def?.params ?? []).map((p) => (
        <label key={p.name}>
          {' '}
          {p.name}{' '}
          <input
            type="number"
            min={p.min}
            max={p.max}
            step={p.step}
            value={params[p.name] ?? p.default}
            onInput={(e) =>
              setParams({ ...params, [p.name]: Number((e.target as HTMLInputElement).value) })
            }
          />
        </label>
      ))}{' '}
      <label>
        {t('law.enforcement')}{' '}
        <select
          value={level}
          onChange={(e) =>
            setLevel((e.target as HTMLSelectElement).value as (typeof LEVELS)[number])
          }
        >
          {LEVELS.map((l) => (
            <option key={l} value={l}>
              {t(`enforcement.${l}`)}
            </option>
          ))}
        </select>
      </label>{' '}
      <button onClick={() => send({ t: 'DraftBill', clauses: [clause] })}>{t('law.draft')}</button>{' '}
      <button onClick={() => send({ t: 'Decree', clauses: [clause] })}>{t('law.decree')}</button>
      <h4>{t('law.pipeline')}</h4>
      <ul>
        {v.legislature.bills.map((b) => {
          const id = b.id as BillId;
          return (
            <li key={b.id}>
              {b.title} ({t(`stage.${b.status}`)}){' '}
              {(b.status === 'Draft' || b.status === 'Killed') && (
                <button onClick={() => send({ t: 'Propose', billId: id, action: 'introduce' })}>
                  {t('law.introduce')}
                </button>
              )}
              {b.status === 'Debate' &&
                TONES.map((tone) => (
                  <button key={tone} onClick={() => send({ t: 'Speech', billId: id, tone })}>
                    {t('law.speech')}: {t(`tone.${tone}`)}
                  </button>
                ))}
              {b.budget && (
                <span>
                  {' '}
                  {t('law.budget.spending')} {b.budget.spendingPct.toFixed(1)} ·{' '}
                  {t('law.budget.transfers')} {b.budget.transfersPct.toFixed(1)} ·{' '}
                  {t('law.budget.tax')} {b.budget.taxAdjust.toFixed(1)} · {t('law.budget.forecast')}{' '}
                  {b.budget.forecastRevenue.toFixed(0)}{' '}
                  <button
                    onClick={() =>
                      send({
                        t: 'SetBudget',
                        billId: id,
                        lines: { spendingPct: (b.budget?.spendingPct ?? 0) + 1 },
                      })
                    }
                  >
                    {t('law.budget.more')}
                  </button>
                  <button
                    onClick={() =>
                      send({
                        t: 'SetBudget',
                        billId: id,
                        lines: { spendingPct: (b.budget?.spendingPct ?? 0) - 1 },
                      })
                    }
                  >
                    {t('law.budget.less')}
                  </button>
                </span>
              )}
              <ul>
                {b.amendments.map((a) => (
                  <li key={a.id}>
                    {t(`amendment.${a.kind}`)} ({t(`amendment.status.${a.status}`)}){' '}
                    {a.status === 'proposed' && (
                      <>
                        <button
                          onClick={() =>
                            send({ t: 'Amend', billId: id, amendmentId: a.id, accept: true })
                          }
                        >
                          {t('law.amendment.accept')}
                        </button>
                        <button
                          onClick={() =>
                            send({ t: 'Amend', billId: id, amendmentId: a.id, accept: false })
                          }
                        >
                          {t('law.amendment.reject')}
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
      <h4>{t('law.enacted')}</h4>
      <ul>
        {v.laws.enacted.map((b) => (
          <li key={b.id}>
            {b.title} ({t(`stage.${b.status}`)})
            {b.reportedFidelity.length > 0 &&
              ` · ${t('law.reported')} ${b.reportedFidelity.map((f) => `${Math.round(f * 100)}%`).join(', ')}`}{' '}
            {(b.status === 'Implementation' || b.status === 'LongTail') && (
              <button onClick={() => send({ t: 'Repeal', billId: b.id as BillId })}>
                {t('law.repeal')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
