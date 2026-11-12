/**
 * Actions scene (M4, section 6): choose an action, choose who it is aimed at, see the cost, do
 * it. Nothing is greyed out for being a "bad idea" and nothing is labelled good or bad
 * (section 1A). The catalog comes from the FoggedView, which reads content. Below: what is
 * queued for Resolution, what happened, and readings from probes.
 */
import { useState } from 'preact/hooks';
import {
  parseTargetKey,
  type Command,
  type FoggedView,
  type TargetRef,
  type VerbCatalogEntry,
  type VerbId,
} from '@mandate/core';
import { t, type SessionSnapshot } from './session';
import { Empty, humanize, targetKind, targetName, tf } from './ui';

export const keyOf = (tg: TargetRef): string => `${tg.kind}|${String(tg.id)}`;

export function costText(def: VerbCatalogEntry): string {
  const parts = [
    def.cost.attention > 0 ? `${def.cost.attention} ${t('ui.attention')}` : null,
    def.cost.capital > 0 ? `${def.cost.capital} ${t('ui.capital')}` : null,
    ...Object.entries(def.cost.capitals).map(([k, n]) => `${n} ${tf(`ui.capital.${k}`, k)}`),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : t('ui.noCost');
}

/** Targets this verb can be aimed at (all targets if the verb names no kinds). */
export function targetsFor(v: FoggedView, def: VerbCatalogEntry | undefined): TargetRef[] {
  if (!def || def.targets.length === 0) return v.verbs.targets;
  const ok = v.verbs.targets.filter((x) => def.targets.includes(x.kind));
  return ok.length > 0 ? ok : v.verbs.targets;
}

export function VerbChooser({
  v,
  value,
  onPick,
}: {
  v: FoggedView;
  value: string;
  onPick: (id: string) => void;
}) {
  const cats = [...new Set(v.verbs.catalog.map((c) => c.category))];
  return (
    <div class="verb-groups">
      {cats.map((cat) => (
        <div key={cat} class="verb-group">
          <h4 class="sub">{tf(`category.${cat}`, humanize(cat))}</h4>
          <div class="pick-grid small">
            {v.verbs.catalog
              .filter((c) => c.category === cat)
              .map((c) => (
                <button
                  key={c.id}
                  class="pick"
                  aria-pressed={value === c.id}
                  onClick={() => onPick(c.id)}
                >
                  <span class="pick-title">{c.label}</span>
                  <span class="pick-sub">
                    {costText(c)}
                    {c.irreversible ? ` · ${t('verb.irreversible')}` : ''}
                  </span>
                </button>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function TargetChooser({
  v,
  options,
  value,
  onPick,
}: {
  v: FoggedView;
  options: TargetRef[];
  value: string;
  onPick: (key: string) => void;
}) {
  const [q, setQ] = useState('');
  const kinds = [...new Set(options.map((o) => o.kind))];
  const match = (o: TargetRef): boolean =>
    q === '' || targetName(v, o).toLowerCase().includes(q.toLowerCase());
  return (
    <div class="target-chooser">
      <input
        type="search"
        class="search"
        placeholder={t('ui.search')}
        aria-label={t('ui.search')}
        value={q}
        onInput={(e) => setQ((e.target as HTMLInputElement).value)}
      />
      <div class="target-list">
        {kinds.map((k) => {
          const list = options.filter((o) => o.kind === k && match(o));
          if (list.length === 0) return null;
          return (
            <div key={k}>
              <h4 class="sub">{tf(`target.group.${k}`, humanize(k))}</h4>
              {list.map((o) => (
                <button
                  key={keyOf(o)}
                  class="target-item"
                  aria-pressed={value === keyOf(o)}
                  onClick={() => onPick(keyOf(o))}
                >
                  <span>{targetName(v, o)}</span>
                  <span class="note">{targetKind(v, o)}</span>
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function VerbPanel({ snap, send }: { snap: SessionSnapshot; send: (c: Command) => void }) {
  const v = snap.view;
  const [verb, setVerb] = useState(v.verbs.catalog[0]?.id ?? '');
  const def = v.verbs.catalog.find((x) => x.id === verb);
  const options = targetsFor(v, def);
  const [target, setTarget] = useState('');
  const tg = options.find((x) => keyOf(x) === target) ?? null;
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
  return (
    <section class="block" aria-label={t('verb.panel')}>
      <h3>{t('ui.act.title')}</h3>
      {v.verbs.honeymoon && <p class="lede">{t('status.honeymoon')}</p>}
      <div class="two-col tight">
        <div>
          <p class="step-label">1 · {t('ui.act.what')}</p>
          <VerbChooser v={v} value={verb} onPick={setVerb} />
        </div>
        <div>
          <p class="step-label">2 · {t('ui.act.who')}</p>
          <TargetChooser v={v} options={options} value={target} onPick={setTarget} />
        </div>
      </div>
      <div class="confirm-bar">
        <p>
          <strong>{def?.label ?? '–'}</strong> → <strong>{tg ? targetName(v, tg) : '…'}</strong>
          {def && <span class="note"> · {costText(def)}</span>}
          {def?.irreversible && <span class="tag">{t('verb.irreversible')}</span>}
        </p>
        <button class="primary" onClick={apply} disabled={!def || !tg || v.phase === 'GameOver'}>
          {t('verb.apply')}
        </button>
      </div>
    </section>
  );
}

export function VerbLog({ snap }: { snap: SessionSnapshot }) {
  const v = snap.view;
  const label = (id: string): string => v.verbs.catalog.find((c) => c.id === id)?.label ?? id;
  return (
    <>
      <section class="block" aria-label={t('verb.queued')}>
        <h3>{t('verb.queued')}</h3>
        {v.verbs.queued.length === 0 ? (
          <Empty>{t('ui.act.nothingQueued')}</Empty>
        ) : (
          <ul class="plain">
            {v.verbs.queued.map((q) => (
              <li key={q.seq} class="row">
                <strong>{label(q.verb)}</strong> → {targetName(v, q.target)}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section class="block" aria-label={t('verb.recent')}>
        <h3>{t('verb.recent')}</h3>
        {v.verbs.recent.length === 0 ? (
          <Empty>{t('ui.act.nothingYet')}</Empty>
        ) : (
          <ul class="plain">
            {[...v.verbs.recent].reverse().map((r) => (
              <li key={r.seq} class="row">
                <span class="note mono">{r.tick}</span>
                <span class="grow">
                  <strong>{label(r.verb)}</strong> → {targetName(v, r.target)}
                </span>
                <span class={`tag tier-${r.tier}`}>{t(`tier.${r.tier}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {v.verbs.probes.length > 0 && (
        <section class="block" aria-label={t('verb.probes')}>
          <h3>{t('verb.probes')}</h3>
          <ul class="plain">
            {[...v.verbs.probes]
              .reverse()
              .slice(0, 5)
              .map((p, i) => (
                <li key={i} class="row">
                  <span class="note mono">{p.tick}</span>
                  <span class="grow">
                    {t(`probe.${p.measure}`)}: {targetName(v, parseTargetKey(p.targetKey))}
                  </span>
                  <span class="mono">
                    {p.lo} – {p.hi}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}
    </>
  );
}
