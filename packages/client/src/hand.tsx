/**
 * The hand (D-106): every action you can take, as cards along the bottom of the screen. Pick a
 * kind of action with the tabs, then click a card to arm it: the Power Map lights up everyone
 * it can be aimed at, and clicking one of them queues it. Click the card again, press Escape,
 * or right-click to put it back. Each card shows what it costs as pips and coins, who it can be
 * aimed at, and the marks the engine gives it (irreversible, probe). Nothing is ranked or
 * coloured as a good or bad idea (section 1A); a card you cannot afford says so and still
 * plays, so the engine's answer is the one you see.
 */
import { Fragment, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { FoggedView, VerbCatalogEntry } from '@mandate/core';
import { CategoryGlyph } from './icons';
import { t } from './session';
import { humanize, tf } from './ui';
import { orderCategories } from './wheel-geom';

function CardGlyph({ cat }: { cat: string }) {
  return (
    <svg class="card-glyph" viewBox="0 0 24 24" aria-hidden="true">
      <CategoryGlyph name={cat} x={12} y={12} size={20} />
    </svg>
  );
}

function Card({
  c,
  v,
  armed,
  onArm,
}: {
  c: VerbCatalogEntry;
  v: FoggedView;
  armed: boolean;
  onArm: () => void;
}) {
  const p = v.player;
  const capital = c.cost.capital + Object.values(c.cost.capitals).reduce((a, b) => a + b, 0);
  const short =
    c.cost.attention > p.attention ||
    Object.entries(c.cost.capitals).some(
      ([k, n]) => n > (p.capitals[k as keyof typeof p.capitals] ?? 0),
    ) ||
    c.cost.capital > p.capital;
  const kinds = c.targets.filter((k) => k !== 'any');
  const queued = v.verbs.queued.filter((q) => q.verb === c.id).length;
  return (
    <button
      class={`card${armed ? ' armed' : ''}${short ? ' short' : ''}`}
      aria-pressed={armed}
      onClick={onArm}
      title={`${c.label} · ${kinds.map((k) => tf(`target.group.${k}`, humanize(k))).join(', ')}`}
      data-cat={c.category}
    >
      <span class="card-top">
        <CardGlyph cat={c.category} />
        <span class="card-cost">
          <span class="cc-att" title={t('ui.attention')}>
            {Array.from({ length: c.cost.attention }, (_, i) => (
              <i key={i} />
            ))}
          </span>
          {capital > 0 && (
            <span class="cc-cap mono" title={t('ui.capital')}>
              {capital}
            </span>
          )}
        </span>
      </span>
      <span class="card-name">{c.label}</span>
      <span class="card-for">
        {kinds.length === 0
          ? t('ui.hand.anyone')
          : kinds
              .slice(0, 2)
              .map((k) => tf(`target.group.${k}`, humanize(k)))
              .join(' · ')}
      </span>
      <span class="card-marks">
        {c.irreversible && <span class="mark">{t('verb.irreversible')}</span>}
        {c.probe && <span class="mark">{t('ui.hand.probe')}</span>}
        {short && <span class="mark">{t('ui.hand.short')}</span>}
        {queued > 0 && <span class="mark q">×{queued}</span>}
      </span>
    </button>
  );
}

/**
 * A row that scrolls sideways (the tabs, the cards). The mouse wheel scrolls it, and arrow
 * buttons appear at an end only while there is more to see that way, so nothing sits hidden
 * past the edge without a sign of it.
 */
function HScroll({
  cls,
  role,
  children,
}: {
  cls: string;
  role?: 'tablist';
  children: ComponentChildren;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ left: false, right: false });
  const update = (): void => {
    const el = row.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEnds((e) => (e.left === left && e.right === right ? e : { left, right }));
  };
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  });
  const step = (dir: number): void => {
    const el = row.current;
    if (el) el.scrollBy({ left: dir * Math.max(120, el.clientWidth * 0.8), behavior: 'smooth' });
  };
  return (
    <div class={`hscroll${ends.left ? ' more-left' : ''}${ends.right ? ' more-right' : ''}`}>
      <div
        ref={row}
        class={cls}
        role={role}
        onScroll={update}
        onWheel={(e) => {
          const el = row.current;
          if (!el || el.scrollWidth <= el.clientWidth) return;
          const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          if (d === 0) return;
          e.preventDefault();
          el.scrollLeft += d;
        }}
      >
        {children}
      </div>
      {ends.left && (
        <button class="hs-arrow left" tabIndex={-1} aria-hidden="true" onClick={() => step(-1)}>
          ‹
        </button>
      )}
      {ends.right && (
        <button class="hs-arrow right" tabIndex={-1} aria-hidden="true" onClick={() => step(1)}>
          ›
        </button>
      )}
    </div>
  );
}

export function Hand({
  v,
  armed,
  onArm,
}: {
  v: FoggedView;
  armed: string | null;
  onArm: (id: string | null) => void;
}) {
  const cats = useMemo(
    () => orderCategories(v.verbs.catalog.map((c) => c.category)),
    [v.verbs.catalog],
  );
  const [tab, setTab] = useState<string>('all');
  const cards = tab === 'all' ? v.verbs.catalog : v.verbs.catalog.filter((c) => c.category === tab);
  const sorted =
    tab === 'all'
      ? [...cards].sort((a, b) => cats.indexOf(a.category) - cats.indexOf(b.category))
      : cards;
  return (
    <div class="hand" aria-label={t('ui.hand')}>
      <HScroll cls="hand-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>
          {t('ui.hand.all')}
        </button>
        {cats.map((c) => (
          <button
            key={c}
            role="tab"
            aria-selected={tab === c}
            onClick={() => setTab(c)}
            title={tf(`category.${c}`, humanize(c))}
          >
            <CardGlyph cat={c} />
            <span>{tf(`category.${c}`, humanize(c))}</span>
          </button>
        ))}
      </HScroll>
      <HScroll cls="hand-cards">
        {sorted.map((c, i) => {
          const prev = sorted[i - 1];
          const sep = tab === 'all' && prev && prev.category !== c.category;
          return (
            <Fragment key={c.id}>
              {sep && <span class="hand-sep" aria-hidden="true" />}
              <Card
                c={c}
                v={v}
                armed={armed === c.id}
                onArm={() => onArm(armed === c.id ? null : c.id)}
              />
            </Fragment>
          );
        })}
      </HScroll>
    </div>
  );
}
