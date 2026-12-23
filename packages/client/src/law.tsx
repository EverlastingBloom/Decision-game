/**
 * Law Workshop scene (M5, section 10): start from a bill template or an empty bill (M11, D-128),
 * pick a clause from the catalog, set its parameters and enforcement, draft a bill or decree it; follow bills through the stages (introduce, answer
 * amendments, speak, set the budget); read the statute book as the ministers report it, repeal.
 */
import { useState } from 'preact/hooks';
import { label, type BillId, type Command, type FoggedView } from '@mandate/core';
import { content, t, tn, type SessionSnapshot } from './session';
import { Empty, humanize, tf } from './ui';

const TONES = ['technical', 'emotional', 'partisan', 'conciliatory'] as const;
const LEVELS = ['lenient', 'standard', 'strict'] as const;
/** Bill stages folded into the steps a player tracks. */
const STEPS: { key: string; stages: string[] }[] = [
  { key: 'Draft', stages: ['Draft', 'Killed'] },
  { key: 'Introduced', stages: ['CabinetClearance', 'Introduced'] },
  { key: 'Committee', stages: ['Committee'] },
  { key: 'Debate', stages: ['Debate'] },
  {
    key: 'VoteChamber1',
    stages: [
      'VoteChamber1',
      'VoteChamber2',
      'Reconciliation',
      'ExecutiveAction',
      'Override',
      'JudicialReview',
    ],
  },
  { key: 'Enacted', stages: ['Enacted', 'Implementation', 'LongTail'] },
];

function StageTrack({ status }: { status: string }) {
  const at = STEPS.findIndex((s) => s.stages.includes(status));
  return (
    <ol class="track" aria-label={tf(`stage.${status}`, humanize(status))}>
      {STEPS.map((s, i) => (
        <li key={s.key} class={i === at ? 'now' : i < at ? 'done' : ''}>
          {tf(`stage.${s.key}`, humanize(s.key))}
        </li>
      ))}
    </ol>
  );
}

type ClauseEntry = FoggedView['laws']['catalog'][number];

/** One clause's parameters as sliders (the single clause and each clause of a template). */
function ParamSliders({
  def,
  value,
  onChange,
}: {
  def: ClauseEntry;
  value: (name: string) => number;
  onChange: (name: string, v: number) => void;
}) {
  return (
    <>
      {def.params.map((p) => {
        const val = value(p.name);
        return (
          <label key={p.name} class="field slider">
            <span>
              {tf(`param.${p.name}`, humanize(p.name))} <strong class="mono">{val}</strong>
            </span>
            <input
              type="range"
              min={p.min}
              max={p.max}
              step={p.step}
              value={val}
              onInput={(e) => onChange(p.name, Number((e.target as HTMLInputElement).value))}
            />
            <span class="range-ends note">
              <span>{p.min}</span>
              <span>{p.max}</span>
            </span>
          </label>
        );
      })}
    </>
  );
}

/** A bill template, ready to change and draft (section 9: "pick a template or start empty"). */
function TemplateDraft({
  snap,
  id,
  send,
}: {
  snap: SessionSnapshot;
  id: string;
  send: (c: Command) => void;
}) {
  const catalog = snap.view.laws.catalog;
  const tpl = content.billTemplates.find((b) => b.id === id);
  const [vals, setVals] = useState<Record<string, number>>({});
  if (!tpl) return null;
  const rows = tpl.clauses.flatMap((c, i) => {
    const def = catalog.find((x) => x.id === c.def);
    return def ? [{ c, i, def }] : [];
  });
  const value = (i: number, c: (typeof tpl.clauses)[number], def: ClauseEntry, name: string) =>
    vals[`${i}.${name}`] ?? c.params[name] ?? def.params.find((p) => p.name === name)?.default ?? 0;
  const clauses = rows.map(({ c, i, def }) => ({
    def: c.def,
    params: Object.fromEntries(def.params.map((p) => [p.name, value(i, c, def, p.name)])),
    enforcementLevel: c.enforcementLevel,
  }));
  return (
    <div class="template-draft">
      {rows.map(({ c, i, def }) => (
        <div class="clause-detail" key={`${i}`}>
          <h4 class="title">
            {def.label} <span class="tag">{t(`enforcement.${c.enforcementLevel}`)}</span>
          </h4>
          <ParamSliders
            def={def}
            value={(name) => value(i, c, def, name)}
            onChange={(name, v) => setVals({ ...vals, [`${i}.${name}`]: v })}
          />
        </div>
      ))}
      {tpl.sunsetCycles !== undefined && (
        <p class="note">{tn('ui.law.sunset', tpl.sunsetCycles)}</p>
      )}
      <div class="actions-row">
        <button
          class="primary"
          onClick={() =>
            send({
              t: 'DraftBill',
              clauses,
              title: label(tpl.labelKey),
              ...(tpl.sunsetCycles !== undefined ? { sunsetCycles: tpl.sunsetCycles } : {}),
            })
          }
        >
          {t('law.draft')}
        </button>
      </div>
    </div>
  );
}

export function LawPanel({ snap, send }: { snap: SessionSnapshot; send: (c: Command) => void }) {
  const v = snap.view;
  const catalog = v.laws.catalog;
  const areas = [...new Set(catalog.map((c) => c.area))].sort();
  const [area, setArea] = useState('');
  const [clauseId, setClause] = useState(catalog[0]?.id ?? '');
  const def = catalog.find((c) => c.id === clauseId);
  const [params, setParams] = useState<Record<string, number>>({});
  const [level, setLevel] = useState<(typeof LEVELS)[number]>('standard');
  const [template, setTemplate] = useState('');
  const shown = area ? catalog.filter((c) => c.area === area) : catalog;
  const clause = {
    def: clauseId,
    params: Object.fromEntries(
      (def?.params ?? []).map((p) => [p.name, params[p.name] ?? p.default]),
    ),
    enforcementLevel: level,
  };
  const bills = v.legislature.bills;
  return (
    <div class="two-col">
      <section class="block" aria-label={t('law.panel')}>
        <h3>{t('ui.law.draftTitle')}</h3>
        <label class="field">
          <span>{t('ui.law.startFrom')}</span>
          <select value={template} onChange={(e) => setTemplate(e.currentTarget.value)}>
            <option value="">{t('ui.law.startEmpty')}</option>
            {content.billTemplates.map((b) => (
              <option key={b.id} value={b.id}>
                {t(b.labelKey)}
              </option>
            ))}
          </select>
        </label>
        {template ? (
          <TemplateDraft key={template} snap={snap} id={template} send={send} />
        ) : (
          <>
            <div class="filters" role="group" aria-label={t('ui.law.area')}>
              <button class="chip-btn" aria-pressed={area === ''} onClick={() => setArea('')}>
                {t('ui.all')}
              </button>
              {areas.map((a) => (
                <button
                  key={a}
                  class="chip-btn"
                  aria-pressed={area === a}
                  onClick={() => setArea(a)}
                >
                  {tf(`area.${a}`, humanize(a))}
                </button>
              ))}
            </div>
            <div class="clause-list" role="listbox" aria-label={t('law.clause')}>
              {shown.map((c) => (
                <button
                  key={c.id}
                  role="option"
                  aria-selected={c.id === clauseId}
                  class="clause-item"
                  onClick={() => {
                    setClause(c.id);
                    setParams({});
                  }}
                >
                  <span>{c.label}</span>
                  <span class="note">{tf(`area.${c.area}`, humanize(c.area))}</span>
                </button>
              ))}
            </div>
            {def && (
              <div class="clause-detail">
                <h4 class="title">{def.label}</h4>
                <ParamSliders
                  def={def}
                  value={(name) =>
                    params[name] ?? def.params.find((p) => p.name === name)?.default ?? 0
                  }
                  onChange={(name, v) => setParams({ ...params, [name]: v })}
                />
                <div class="field">
                  <span>{t('law.enforcement')}</span>
                  <div class="segmented" role="group" aria-label={t('law.enforcement')}>
                    {LEVELS.map((l) => (
                      <button key={l} aria-pressed={level === l} onClick={() => setLevel(l)}>
                        {t(`enforcement.${l}`)}
                      </button>
                    ))}
                  </div>
                </div>
                <div class="actions-row">
                  <button
                    class="primary"
                    onClick={() => send({ t: 'DraftBill', clauses: [clause] })}
                  >
                    {t('law.draft')}
                  </button>
                  <button onClick={() => send({ t: 'Decree', clauses: [clause] })}>
                    {t('law.decree')}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <div class="stack">
        <section class="block" aria-label={t('law.pipeline')}>
          <h3>{t('law.pipeline')}</h3>
          {bills.length === 0 ? (
            <Empty>{t('ui.law.noBills')}</Empty>
          ) : (
            bills.map((b) => {
              const id = b.id as BillId;
              return (
                <article class="bill" key={b.id}>
                  <header>
                    <h4>{b.title}</h4>
                    <span class="tag">{tf(`stage.${b.status}`, humanize(b.status))}</span>
                    {b.tiedToConfidence && <span class="tag">{t('ui.law.confidence')}</span>}
                  </header>
                  <StageTrack status={b.status} />
                  {(b.status === 'Draft' || b.status === 'Killed') && (
                    <div class="actions-row">
                      <button
                        class="primary"
                        onClick={() => send({ t: 'Propose', billId: id, action: 'introduce' })}
                      >
                        {t('law.introduce')}
                      </button>
                    </div>
                  )}
                  {b.status === 'Debate' && (
                    <div class="field">
                      <span>{t('ui.law.speak')}</span>
                      <div class="actions-row">
                        {TONES.map((tone) => (
                          <button
                            key={tone}
                            onClick={() => send({ t: 'Speech', billId: id, tone })}
                          >
                            {t(`tone.${tone}`)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {b.budget && (
                    <div class="budget">
                      <dl class="facts">
                        <div>
                          <dt>{t('law.budget.spending')}</dt>
                          <dd class="mono">{b.budget.spendingPct.toFixed(1)}%</dd>
                        </div>
                        <div>
                          <dt>{t('law.budget.transfers')}</dt>
                          <dd class="mono">{b.budget.transfersPct.toFixed(1)}%</dd>
                        </div>
                        <div>
                          <dt>{t('law.budget.tax')}</dt>
                          <dd class="mono">{b.budget.taxAdjust.toFixed(1)}</dd>
                        </div>
                        <div>
                          <dt>{t('law.budget.forecast')}</dt>
                          <dd class="mono">{b.budget.forecastRevenue.toFixed(0)}</dd>
                        </div>
                      </dl>
                      <div class="actions-row">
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
                      </div>
                    </div>
                  )}
                  {b.amendments.length > 0 && (
                    <ul class="plain amendments">
                      {b.amendments.map((a) => (
                        <li key={a.id} class="row">
                          <span class="grow">
                            {t('ui.law.amendBy')
                              .replace(
                                '{who}',
                                v.parties.find((p) => p.id === a.by)?.short ??
                                  v.actors.find((x) => x.id === a.by)?.name ??
                                  humanize(a.by),
                              )
                              .replace('{what}', t(`amendment.${a.kind}`))}
                          </span>
                          {a.status === 'proposed' ? (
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
                          ) : (
                            <span class="tag">{t(`amendment.status.${a.status}`)}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })
          )}
        </section>

        <section class="block" aria-label={t('law.enacted')}>
          <h3>{t('law.enacted')}</h3>
          {v.laws.enacted.length === 0 ? (
            <Empty>{t('ui.law.noLaws')}</Empty>
          ) : (
            v.laws.enacted.map((b) => {
              const last = b.reportedFidelity[b.reportedFidelity.length - 1];
              return (
                <article class="bill" key={b.id}>
                  <header>
                    <h4>{b.title}</h4>
                    <span class="tag">{tf(`stage.${b.status}`, humanize(b.status))}</span>
                  </header>
                  {last !== undefined && (
                    <div class="field">
                      <span>
                        {t('law.reported')} <strong class="mono">{Math.round(last * 100)}%</strong>
                      </span>
                      <div class="bar" aria-hidden="true">
                        <span style={{ width: `${Math.round(last * 100)}%` }} />
                      </div>
                    </div>
                  )}
                  {b.enactedTick !== null && (
                    <p class="note">
                      {t('ui.law.since')} {b.enactedTick}
                    </p>
                  )}
                  {(b.status === 'Implementation' || b.status === 'LongTail') && (
                    <div class="actions-row">
                      <button onClick={() => send({ t: 'Repeal', billId: b.id as BillId })}>
                        {t('law.repeal')}
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>
      </div>
    </div>
  );
}
