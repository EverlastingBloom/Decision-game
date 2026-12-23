/**
 * M7 vertical slice panels: inbox headlines, decision interrupts, the plan board, and the text
 * post-mortem. Reads the FoggedView, sends Commands, no rules here.
 */
import { useState } from 'preact/hooks';
import type { Command, DecisionId, PlanStep, TargetRef, VerbId } from '@mandate/core';
import { decisionPicture, newsPicture, Picture } from './picture';
import { t, type SessionSnapshot } from './session';
import { Empty, humanize, targetName, tf } from './ui';
import { keyOf, targetsFor, TargetChooser, VerbChooser } from './verbs';

/** Compact headlines for the inbox. */
export function NewsPanel({ snap, limit }: { snap: SessionSnapshot; limit?: number }) {
  const news = limit ? snap.view.news.slice(0, limit) : snap.view.news;
  return (
    <section class="block" aria-label={t('news.panel')}>
      <h3>{t('news.panel')}</h3>
      {news.length === 0 ? (
        <Empty>{t('news.empty')}</Empty>
      ) : (
        <ul class="headlines">
          {news.map((n, i) => (
            <li key={`${n.tick}:${i}`}>
              {i === 0 && <Picture id={newsPicture(n, n.tick)} class="feed-photo" />}
              <p>
                {n.warning && <span class="tag unconfirmed">{t('news.warning')}</span>}
                {t(n.labelKey)}
              </p>
              <span class="note">
                {tf(`domain.${n.domain}`, n.domain)} · {t('ui.cycle')} {n.tick}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * One thing a careful reader may notice. A bait's tell is its detail (section 16), and every other
 * decision has one too, in the same place: a line that only baits had would give them away.
 */
export const decisionDetail = (d: { promptKey: string; tellKey?: string }): string =>
  t(d.tellKey ?? `${d.promptKey}.detail`);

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
    <section class="block crisis" aria-label={t('decisions.panel')}>
      <h3>{t('decisions.panel')}</h3>
      {decisions.map((d) => (
        <div key={d.id} class="decision">
          <Picture id={decisionPicture(d.promptKey)} class="feed-photo" />
          <p class="decision-prompt">{t(d.promptKey)}</p>
          <p class="decision-detail">{decisionDetail(d)}</p>
          <div class="choice-list">
            {d.options.map((o) => (
              <button
                key={o.id}
                class="choice"
                onClick={() =>
                  send({ t: 'ResolveDecision', decisionId: d.id as DecisionId, optionId: o.id })
                }
              >
                {t(o.labelKey)}
              </button>
            ))}
          </div>
          <p class="note">{t('ui.decision.default')}</p>
        </div>
      ))}
    </section>
  );
}

/** The plan board: steps run in order (each after the last); commit them as one plan. */
export function PlanBoard({ snap, send }: { snap: SessionSnapshot; send: (c: Command) => void }) {
  const v = snap.view;
  const [steps, setSteps] = useState<{ verb: string; target: TargetRef }[]>([]);
  const [verb, setVerb] = useState(v.verbs.catalog[0]?.id ?? '');
  const def = v.verbs.catalog.find((c) => c.id === verb);
  const options = targetsFor(v, def);
  const [target, setTarget] = useState('');
  const tg = options.find((x) => keyOf(x) === target) ?? null;
  const [open, setOpen] = useState(false);
  const label = (id: string): string => v.verbs.catalog.find((c) => c.id === id)?.label ?? id;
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
        name: steps.map((s) => label(s.verb)).join(' → '),
        steps: planSteps,
        contingencies: [],
        abort: [],
        budget: { attention: steps.length, capital: steps.length * 4 },
      },
    });
    setSteps([]);
  };
  return (
    <section class="block" aria-label={t('plans.panel')}>
      <header class="block-head">
        <h3>{t('plans.panel')}</h3>
        <button onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? t('ui.close') : t('ui.plan.new')}
        </button>
      </header>
      {v.plans.length === 0 ? (
        <Empty>{t('plans.empty')}</Empty>
      ) : (
        <ul class="plain">
          {v.plans.map((p) => (
            <li key={p.id} class="plan">
              <p>
                <strong>{p.name}</strong>{' '}
                <span class="tag">{tf(`plan.status.${p.status}`, humanize(p.status))}</span>
              </p>
              <ol class="plan-steps">
                {p.steps.map((s) => (
                  <li key={s.id}>
                    {label(s.verb)}{' '}
                    <span class="tag">{tf(`plan.status.${s.status}`, humanize(s.status))}</span>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div class="plan-builder">
          <div class="two-col tight">
            <div>
              <p class="step-label">{t('ui.act.what')}</p>
              <VerbChooser v={v} value={verb} onPick={setVerb} />
            </div>
            <div>
              <p class="step-label">{t('ui.act.who')}</p>
              <TargetChooser v={v} options={options} value={target} onPick={setTarget} />
            </div>
          </div>
          {steps.length > 0 && (
            <ol class="plan-steps draft">
              {steps.map((s, i) => (
                <li key={i}>
                  <strong>{label(s.verb)}</strong> → {targetName(v, s.target)}
                </li>
              ))}
            </ol>
          )}
          <div class="actions-row">
            <button
              disabled={!def || !tg}
              onClick={() => def && tg && setSteps([...steps, { verb: def.id, target: tg }])}
            >
              {t('plans.add')}
            </button>
            <button class="primary" disabled={steps.length === 0} onClick={commit}>
              {t('plans.commit')}
            </button>
            <button disabled={steps.length === 0} onClick={() => setSteps([])}>
              {t('plans.clear')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function PostMortemPanel({ snap }: { snap: SessionSnapshot }) {
  const pm = snap.view.postMortem;
  if (!pm) return null;
  return (
    <section class="postmortem" aria-label={t('postmortem.panel')}>
      <p class="lede">
        {t('postmortem.ended')}: <strong>{t(`gameover.${pm.cause ?? 'other'}`)}</strong> ·{' '}
        {t('ui.cycle')} {pm.tick}
      </p>
      <h3>{t('postmortem.pivotal')}</h3>
      <ol class="pivotal">
        {pm.pivotal.map((c) => (
          <li key={c.ref}>
            <p>
              <strong>{c.label}</strong>{' '}
              <span class="note">
                · {t('ui.cycle')} {c.tick}
              </span>
            </p>
            <div
              class="bar"
              aria-label={`${t('postmortem.contribution')} ${c.contribution.toFixed(2)}`}
            >
              <span style={{ width: `${Math.min(100, Math.round(c.contribution * 100))}%` }} />
            </div>
            {c.via.length > 0 && (
              <p class="note">
                {t('postmortem.via')} {c.via.join('; ')}
              </p>
            )}
            <p class="note">
              {t('postmortem.instead')} {c.alternatives.join(', ')}
            </p>
          </li>
        ))}
      </ol>
      {pm.scenarios.length > 0 && (
        <>
          <h3>{t('postmortem.scenarios')}</h3>
          <ul class="plain">
            {pm.scenarios.map((sc, i) => (
              <li key={`${sc.def}:${i}`}>
                <strong>{t(`scenario.${sc.def}`)}</strong>: {sc.path.join(' → ')}
                {sc.outcome ? ` (${sc.outcome})` : ''}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
