/**
 * The action wheel (D-088): a left click on anyone or anything you can act on opens a radial menu
 * where you clicked. The inner ring holds the kinds of action written for that target; hovering
 * one fans out its actions with their cost and your fogged odds; clicking an action queues it.
 * The centre opens the full file (the target drawer). Keyboard: arrows turn the ring, Enter
 * opens a category, Escape closes. Nothing is ranked or coloured as good or bad (section 1A).
 */
import type { ComponentChildren } from 'preact';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Command, FoggedView, TargetRef, VerbId } from '@mandate/core';
import { UiCtx } from './context';
import { oddsLabel } from './drawer';
import { CategoryGlyph } from './icons';
import { t, type SessionSnapshot } from './session';
import { humanize, targetKind, targetName, tf } from './ui';
import { costText } from './verbs';
import {
  listSide,
  type ListSide,
  orderCategories,
  polar,
  sectorPath,
  sectors,
  verbsForKind,
  WHEEL,
} from './wheel-geom';

const sameTarget = (a: TargetRef, b: TargetRef): boolean =>
  a.kind === b.kind && String(a.id) === String(b.id);

/** True when the wheel has something to offer for this target (otherwise open the file). */
export function wheelHasActions(v: FoggedView, target: TargetRef): boolean {
  return (
    v.verbs.targets.some((x) => sameTarget(x, target)) &&
    verbsForKind(v.verbs.catalog, target.kind).length > 0
  );
}

const SVG_R = WHEEL.ringOut + 6;
const GLYPH = 22;

export function ActionWheel({
  snap,
  target,
  at,
  send,
  onClose,
  onDossier,
  onQueued,
}: {
  snap: SessionSnapshot;
  target: TargetRef;
  /** Centre of the wheel, in page CSS pixels (already clamped to the window). */
  at: { x: number; y: number };
  send: (c: Command) => void;
  onClose: () => void;
  onDossier: () => void;
  onQueued: (label: string) => void;
}) {
  const ui = useContext(UiCtx);
  const v = snap.view;
  const verbs = useMemo(() => verbsForKind(v.verbs.catalog, target.kind), [v, target]);
  const cats = useMemo(() => orderCategories(verbs.map((c) => c.category)), [verbs]);
  const ring = useMemo(() => sectors(cats.length), [cats.length]);
  const [active, setActive] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const queued = v.verbs.queued.filter((q) => sameTarget(q.target, target));
  const name = targetName(v, target);

  useEffect(() => {
    root.current?.querySelector<SVGGElement>('.wheel-sector')?.focus();
  }, []);

  const focusSector = (i: number): void => {
    const all = root.current?.querySelectorAll<SVGGElement>('.wheel-sector');
    if (!all || all.length === 0) return;
    const k = ((i % all.length) + all.length) % all.length;
    all[k]?.focus();
    const c = cats[k];
    if (c) setActive(c);
  };
  const focusVerb = (i: number): void => {
    const all = root.current?.querySelectorAll<HTMLButtonElement>('.wheel-verb');
    if (!all || all.length === 0) return;
    all[((i % all.length) + all.length) % all.length]?.focus();
  };

  const onKey = (e: KeyboardEvent): void => {
    const el = e.target as Element;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (el.classList.contains('wheel-sector')) {
      const i = cats.indexOf(el.getAttribute('data-cat') ?? '');
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') focusSector(i + 1);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') focusSector(i - 1);
      else if (e.key === 'Enter' || e.key === ' ') {
        setActive(cats[i] ?? null);
        requestAnimationFrame(() => focusVerb(0));
      } else return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (el.classList.contains('wheel-verb')) {
      const all = [...(root.current?.querySelectorAll('.wheel-verb') ?? [])];
      const i = all.indexOf(el);
      if (e.key === 'ArrowDown') focusVerb(i + 1);
      else if (e.key === 'ArrowUp') focusVerb(i - 1);
      else if (e.key === 'ArrowLeft' || e.key === 'Backspace')
        focusSector(cats.indexOf(active ?? ''));
      else if (e.key === 'Enter' || e.key === ' ')
        return; // the button's own click
      else return;
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const activeIdx = active ? cats.indexOf(active) : -1;
  const activeSector = activeIdx >= 0 ? ring[activeIdx] : undefined;
  const side = activeSector ? listSide(activeSector.mid) : 'right';
  const anchor = activeSector
    ? polar(WHEEL.ringOut + WHEEL.listGap, activeSector.mid)
    : { x: 0, y: 0 };
  const shown = hover ?? active;
  const catLabel = (c: string): string => tf(`category.${c}`, humanize(c));

  return (
    <>
      <div
        class="wheel-scrim"
        onPointerDown={(e) => {
          e.preventDefault();
          onClose();
        }}
        onContextMenu={(e) => e.preventDefault()}
        aria-hidden="true"
      />
      <div
        class="wheel"
        ref={root}
        style={{ left: `${at.x}px`, top: `${at.y}px` }}
        role="menu"
        aria-label={name}
        onKeyDown={onKey}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      >
        <svg
          class="wheel-ring"
          role="none"
          width={SVG_R * 2}
          height={SVG_R * 2}
          viewBox={`${-SVG_R} ${-SVG_R} ${SVG_R * 2} ${SVG_R * 2}`}
          style={{ left: `${-SVG_R}px`, top: `${-SVG_R}px` }}
        >
          <circle class="wheel-back" r={WHEEL.ringOut + 4} />
          {ring.map((s, i) => {
            const c = cats[i] ?? '';
            const g = polar((WHEEL.ringIn + WHEEL.ringOut) / 2, s.mid);
            const has = queued.some(
              (q) => v.verbs.catalog.find((x) => x.id === q.verb)?.category === c,
            );
            return (
              <g
                key={c}
                class={`wheel-sector${active === c ? ' on' : ''}`}
                data-cat={c}
                role="menuitem"
                aria-haspopup="true"
                aria-expanded={active === c}
                aria-label={catLabel(c)}
                tabindex={-1}
                onPointerEnter={() => {
                  setActive(c);
                  setHover(c);
                }}
                onPointerLeave={() => setHover(null)}
                onClick={() => setActive(c)}
              >
                <path d={sectorPath(s, WHEEL.ringIn, WHEEL.ringOut)} fill-rule="evenodd" />
                <CategoryGlyph name={c} x={g.x} y={g.y} size={GLYPH} />
                {has && (
                  <circle
                    class="wheel-pip"
                    cx={g.x + GLYPH / 2 + 2}
                    cy={g.y - GLYPH / 2 - 2}
                    r="3.5"
                  />
                )}
              </g>
            );
          })}
        </svg>

        <button
          class="wheel-core"
          role="menuitem"
          style={{
            width: `${WHEEL.core * 2}px`,
            height: `${WHEEL.core * 2}px`,
            left: `${-WHEEL.core}px`,
            top: `${-WHEEL.core}px`,
          }}
          onClick={onDossier}
          title={t('ui.wheel.file')}
        >
          <span class="wc-name" title={name}>
            {name}
          </span>
          <span class="wc-sub">{shown ? catLabel(shown) : targetKind(v, target)}</span>
          <span class="wc-file">{t('ui.wheel.file')}</span>
        </button>

        {activeSector && active && (
          <FitList key={active} side={side} x={anchor.x} y={anchor.y} label={catLabel(active)}>
            {verbs
              .filter((c) => c.category === active)
              .map((c) => {
                const p = ui.odds(c.id, target);
                const isQueued = queued.some((q) => q.verb === c.id);
                return (
                  <button
                    key={c.id}
                    class={`wheel-verb${isQueued ? ' is-queued' : ''}`}
                    role="menuitem"
                    disabled={v.phase === 'GameOver'}
                    title={isQueued ? t('ui.drawer.queued') : undefined}
                    onClick={() => {
                      send({
                        t: 'ApplyVerb',
                        verb: c.id as VerbId,
                        actor: { kind: 'player' },
                        target,
                        params: {},
                      });
                      onQueued(c.label);
                    }}
                  >
                    <span class="wv-label">
                      {c.label}
                      {c.irreversible && <span class="wv-mark"> · {t('verb.irreversible')}</span>}
                      {v.reputation.outOfCharacter.includes(`${c.id}:${target.kind}`) && (
                        <span class="wv-mark ooc" title={t('ui.ooc.hint')}>
                          {' '}
                          · {t('ui.ooc')}
                        </span>
                      )}
                    </span>
                    <span class="wv-meta">{costText(c)}</span>
                    {p && (
                      <span class="wv-meta">
                        {t('ui.odds')} {oddsLabel(p)}
                      </span>
                    )}
                  </button>
                );
              })}
          </FitList>
        )}
      </div>
    </>
  );
}

/** Keep this far from the window edge, in screen pixels. */
const EDGE = 8;

/**
 * The action list beside the active category. After it renders it measures itself: if it would
 * leave the window it first flips to the other side of the wheel. A list too tall for above and
 * below goes beside the wheel, so it never covers the ring. Then it slides back inside.
 */
function FitList({
  side,
  x,
  y,
  label,
  children,
}: {
  side: ListSide;
  x: number;
  y: number;
  label: string;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [p, setP] = useState({ side, x, y, dx: 0, dy: 0, pass: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || p.pass >= 3) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (p.pass === 0) {
      let { side: sd, x: nx, y: ny } = p;
      if (sd === 'left' && r.left < EDGE) [sd, nx] = ['right', -nx];
      else if (sd === 'right' && r.right > vw - EDGE) [sd, nx] = ['left', -nx];
      else if (sd === 'top' && r.top < EDGE) [sd, ny] = ['bottom', -ny];
      else if (sd === 'bottom' && r.bottom > vh - EDGE) [sd, ny] = ['top', -ny];
      setP({ ...p, side: sd, x: nx, y: ny, pass: 1 });
      return;
    }
    const upright = p.side === 'top' || p.side === 'bottom';
    if (p.pass === 1 && upright && (r.top < EDGE || r.bottom > vh - EDGE)) {
      const right = (el.parentElement?.getBoundingClientRect().left ?? 0) < vw / 2;
      const reach = WHEEL.ringOut + WHEEL.listGap;
      setP({ ...p, side: right ? 'right' : 'left', x: right ? reach : -reach, y: 0, pass: 2 });
      return;
    }
    const z = r.width > 0 && el.offsetWidth > 0 ? r.width / el.offsetWidth : 1;
    const dx = r.left < EDGE ? EDGE - r.left : r.right > vw - EDGE ? vw - EDGE - r.right : 0;
    const dy = r.top < EDGE ? EDGE - r.top : r.bottom > vh - EDGE ? vh - EDGE - r.bottom : 0;
    setP({ ...p, dx: dx / z, dy: dy / z, pass: 3 });
  }, [p]);
  return (
    <div
      ref={ref}
      class={`wheel-list side-${p.side}`}
      style={{ left: `${p.x + p.dx}px`, top: `${p.y + p.dy}px` }}
      role="group"
      aria-label={label}
    >
      {children}
    </div>
  );
}
