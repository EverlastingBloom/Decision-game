/**
 * Verb Panel (placeholder, M4): pick any verb and any target; nothing is greyed out for being
 * a "bad idea" and nothing is labelled good or bad (section 1A). The catalog comes from the
 * FoggedView, which reads content, so a verb file removed from content disappears here.
 * Also lists the queue, outcomes the player saw, probe readings, advice as claimed, and rumors.
 */
import { useState } from 'preact/hooks';
import {
  parseTargetKey,
  type Command,
  type FoggedView,
  type TargetRef,
  type VerbId,
} from '@mandate/core';
import { t, type SessionSnapshot } from './session';

function targetName(view: FoggedView, tg: TargetRef | null): string {
  if (tg === null) return '?';
  const id = String(tg.id);
  switch (tg.kind) {
    case 'actor':
      return view.actors.find((a) => a.id === id)?.name ?? id;
    case 'party':
      return view.parties.find((p) => p.id === id)?.name ?? id;
    case 'faction':
      return view.factions.find((f) => f.id === id)?.name ?? id;
    case 'public':
      return 'The public';
    default:
      return `${tg.kind}: ${id.replace(/^[a-z]+:/, '')}`;
  }
}

const keyOf = (tg: TargetRef): string => `${tg.kind}|${String(tg.id)}`;

export function VerbPanel({ snap, send }: { snap: SessionSnapshot; send: (c: Command) => void }) {
  const v = snap.view;
  const [verb, setVerb] = useState(v.verbs.catalog[0]?.id ?? '');
  const [target, setTarget] = useState(v.verbs.targets[0] ? keyOf(v.verbs.targets[0]) : '');
  const def = v.verbs.catalog.find((x) => x.id === verb);
  const tg = v.verbs.targets.find((x) => keyOf(x) === target) ?? null;
  const apply = (): void => {
    if (!def || !tg) return;
    send({
      t: 'ApplyVerb',
      verb: def.id as VerbId,
      actor: { kind: 'player' },
      target: tg,
      params: {},
    });
  };
  const costText = def
    ? [
        def.cost.attention > 0 ? `${def.cost.attention} Attention` : null,
        def.cost.capital > 0 ? `${def.cost.capital} Capital` : null,
        ...Object.entries(def.cost.capitals).map(([k, n]) => `${n} ${k}`),
      ]
        .filter(Boolean)
        .join(', ') || 'no cost'
    : '';
  return (
    <section class="panel" aria-label={t('verb.panel')}>
      <h3>{t('verb.panel')}</h3>
      {v.verbs.honeymoon && <p class="note">{t('status.honeymoon')}</p>}
      <label>
        {t('verb.verb')}{' '}
        <select value={verb} onChange={(e) => setVerb((e.target as HTMLSelectElement).value)}>
          {v.verbs.catalog.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </label>{' '}
      <label>
        {t('verb.target')}{' '}
        <select value={target} onChange={(e) => setTarget((e.target as HTMLSelectElement).value)}>
          {v.verbs.targets.map((x) => (
            <option key={keyOf(x)} value={keyOf(x)}>
              {targetName(v, x)}
            </option>
          ))}
        </select>
      </label>
      <p>
        {costText}
        {def?.irreversible ? ` · ${t('verb.irreversible')}` : ''}
      </p>
      <button onClick={apply} disabled={!def || !tg || v.phase === 'GameOver'}>
        {t('verb.apply')}
      </button>
      {v.verbs.queued.length > 0 && (
        <>
          <h4>{t('verb.queued')}</h4>
          <ul>
            {v.verbs.queued.map((q) => (
              <li key={q.seq}>
                {v.verbs.catalog.find((c) => c.id === q.verb)?.label ?? q.verb} →{' '}
                {targetName(v, q.target)}
              </li>
            ))}
          </ul>
        </>
      )}
      {v.verbs.recent.length > 0 && (
        <>
          <h4>{t('verb.recent')}</h4>
          <ul>
            {[...v.verbs.recent].reverse().map((r) => (
              <li key={r.seq}>
                {r.tick}: {v.verbs.catalog.find((c) => c.id === r.verb)?.label ?? r.verb} →{' '}
                {targetName(v, r.target)}: {t(`tier.${r.tier}`)}
              </li>
            ))}
          </ul>
        </>
      )}
      {v.verbs.probes.length > 0 && (
        <>
          <h4>{t('verb.probes')}</h4>
          <ul>
            {[...v.verbs.probes]
              .reverse()
              .slice(0, 5)
              .map((p, i) => (
                <li key={i}>
                  {p.tick}: {t(`probe.${p.measure}`)} {targetName(v, parseTargetKey(p.targetKey))}:{' '}
                  {p.lo} to {p.hi}
                </li>
              ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function Advice({ snap }: { snap: SessionSnapshot }) {
  const v = snap.view;
  const name = (id: string): string => v.actors.find((a) => a.id === id)?.name ?? id;
  return (
    <section class="panel" aria-label={t('advice.title')}>
      <h3>{t('advice.title')}</h3>
      <ul>
        {v.advice.map((a) => (
          <li key={a.id}>
            <strong>{name(a.advisor)}</strong>:{' '}
            {t('advice.claim')
              .replace('{metric}', a.topic)
              .replace('{value}', String(Math.round(a.claim * 10) / 10))}{' '}
            {a.recommended
              ? t('advice.recommend')
                  .replace('{verb}', a.recommended.verb)
                  .replace('{target}', targetName(v, a.recommended.target))
              : t('advice.none')}
            {a.tell && <em> {t(a.tell)}</em>}
          </li>
        ))}
      </ul>
      <h3>{t('rumors.title')}</h3>
      <ul>
        {[...v.rumors]
          .reverse()
          .slice(0, 6)
          .map((r) => (
            <li key={r.id}>
              {t(`rumor.${r.topic}`)
                .replace('{target}', r.subject.replace(/^[a-z]+:/, ''))
                .replace(/\{[a-z]+\}/g, 'someone')}
            </li>
          ))}
      </ul>
    </section>
  );
}
