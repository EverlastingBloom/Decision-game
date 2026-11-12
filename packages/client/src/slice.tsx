/**
 * M7 vertical slice panels: the morning papers, decision interrupts, a basic plan board, and
 * the text post-mortem. Placeholder UI: reads the FoggedView, sends Commands, no rules here.
 */
import { useState } from 'preact/hooks';
import type { Command, DecisionId, PlanStep, TargetRef, VerbId } from '@mandate/core';
import { t, type SessionSnapshot } from './session';

export function NewsPanel({ snap, limit }: { snap: SessionSnapshot; limit?: number }) {
  const news = limit ? snap.view.news.slice(0, limit) : snap.view.news;
  return (
    <section class="panel" aria-label={t('news.panel')}>
      <h3>{t('news.panel')}</h3>
      {news.length === 0 ? (
        <p class="note">{t('news.empty')}</p>
      ) : (
        <ul class="newslist">
          {news.map((n, i) => (
            <li key={`${n.tick}:${i}`}>
              <span class="chip">{n.tick}</span>
              {n.warning && <span class="chip rumor">{t('news.warning')}</span>}
              {t(n.labelKey)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function DecisionsPanel({
  snap,
  send,
}: {
  snap: SessionSnapshot;
  send: (c: Command) => void;
}) {
  const decisions = snap.view.pendingDecisions;
  if (decisions.length === 0) return null;
  return (
    <section class="panel crisis" aria-label={t('decisions.panel')}>
      <h3>{t('decisions.panel')}</h3>
      {decisions.map((d) => (
        <div key={d.id}>
          <p>{t(d.promptKey)}</p>
          {d.options.map((o) => (
            <button
              key={o.id}
              onClick={() =>
                send({ t: 'ResolveDecision', decisionId: d.id as DecisionId, optionId: o.id })
              }
            >
              {t(o.labelKey)}
            </button>
          ))}
        </div>
      ))}
    </section>
  );
}

/** A basic plan board: steps queue in order (each after the last), then commit. */
const keyOf = (x: TargetRef): string => `${x.kind}:${String(x.id)}`;

export function PlanBoard({ snap, send }: { snap: SessionSnapshot; send: (c: Command) => void }) {
  const v = snap.view;
  const [steps, setSteps] = useState<{ verb: string; target: TargetRef }[]>([]);
  const [verb, setVerb] = useState(v.verbs.catalog[0]?.id ?? '');
  const [target, setTarget] = useState(v.verbs.targets[0] ? keyOf(v.verbs.targets[0]) : '');
  const tg = v.verbs.targets.find((x) => keyOf(x) === target) ?? null;
  const pick = verb && tg ? { verb, target: tg } : null;
  const commit = (): void => {
    const planSteps: PlanStep[] = steps.map((st, i) => ({
      id: `s${i + 1}`,
      verb: st.verb as VerbId,
      actor: { kind: 'player' },
      target: st.target,
      ...(i > 0 ? { after: [`s${i}`] } : {}),
    }));
    send({
      t: 'CommitPlan',
      plan: {
        id: `plan:${v.tick}:${v.plans.length}`,
        name: steps.map((s) => s.verb).join(' then '),
        steps: planSteps,
        contingencies: [],
        abort: [],
        budget: { attention: steps.length, capital: steps.length * 4 },
      },
    });
    setSteps([]);
  };
  return (
    <section class="panel" aria-label={t('plans.panel')}>
      <h3>{t('plans.panel')}</h3>
      {v.plans.length === 0 ? (
        <p class="note">{t('plans.empty')}</p>
      ) : (
        <ul>
          {v.plans.map((p) => (
            <li key={p.id}>
              {p.name} ({p.status}): {p.steps.map((s) => `${s.verb} ${s.status}`).join(', ')}
            </li>
          ))}
        </ul>
      )}
      {steps.length > 0 && (
        <ol>
          {steps.map((s, i) => (
            <li key={i}>
              {s.verb} → {`${s.target.kind}:${String(s.target.id)}`}
            </li>
          ))}
        </ol>
      )}
      <select value={verb} onChange={(e) => setVerb((e.target as HTMLSelectElement).value)}>
        {v.verbs.catalog.map((x) => (
          <option key={x.id} value={x.id}>
            {x.label}
          </option>
        ))}
      </select>{' '}
      <select value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}>
        {v.verbs.targets.map((x) => (
          <option key={keyOf(x)} value={keyOf(x)}>
            {keyOf(x)}
          </option>
        ))}
      </select>{' '}
      <button disabled={!pick} onClick={() => pick && setSteps([...steps, pick])}>
        {t('plans.add')}
      </button>{' '}
      <button disabled={steps.length === 0} onClick={commit}>
        {t('plans.commit')}
      </button>{' '}
      <button disabled={steps.length === 0} onClick={() => setSteps([])}>
        {t('plans.clear')}
      </button>
    </section>
  );
}

export function PostMortemPanel({ snap }: { snap: SessionSnapshot }) {
  const pm = snap.view.postMortem;
  if (!pm) return null;
  return (
    <section class="panel postmortem" aria-label={t('postmortem.panel')}>
      <h3>{t('postmortem.panel')}</h3>
      <p>
        {t('postmortem.ended')}: {t(`gameover.${pm.cause ?? 'other'}`)} ({pm.tick})
      </p>
      <h4>{t('postmortem.pivotal')}</h4>
      <ol>
        {pm.pivotal.map((c) => (
          <li key={c.ref}>
            {c.tick}: {c.label} ({t('postmortem.contribution')} {c.contribution.toFixed(2)})
            {c.via.length > 0 && ` · ${t('postmortem.via')} ${c.via.join('; ')}`}
            {` · ${t('postmortem.instead')} ${c.alternatives.join(', ')}`}
          </li>
        ))}
      </ol>
      {pm.scenarios.length > 0 && (
        <>
          <h4>{t('postmortem.scenarios')}</h4>
          <ul>
            {pm.scenarios.map((sc, i) => (
              <li key={`${sc.def}:${i}`}>
                {t(`scenario.${sc.def}`)}: {sc.path.join(' → ')}
                {sc.outcome ? ` (${sc.outcome})` : ''}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
