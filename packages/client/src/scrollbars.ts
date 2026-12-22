/**
 * Game scrollbars (D-088). Native scrollbars are hidden everywhere (style.css); this draws the
 * game's own: a slim track with a pixel thumb laid over the right edge of each scrolling panel,
 * bright while you scroll or hover, dim at rest, gone when there is nothing to scroll. Panels
 * also fade at an edge that has more content beyond it. The thumb can be dragged; clicking the
 * track pages. Mouse wheel, touch, and keys scroll exactly as before.
 *
 * Each track is an absolutely positioned sibling of its panel (so it shares the panel's stacking
 * order and dialogs still cover it). Panels are found by selector, and any other element that
 * scrolls is picked up the first time it does.
 */

/** Panels that scroll vertically in the game layout. */
const SELECTOR = [
  '.window-body',
  '.feed',
  '.drawer-body',
  '.overlay-card',
  '.guide-card',
  '.clause-list',
  '.verb-groups',
  '.target-chooser',
  '.target-list',
  '.stack',
].join(',');

const MIN_THUMB = 28;
const INSET = 4;
const ACTIVE_MS = 900;

/** Thumb length and offset for a panel; exported for tests. */
export function thumbGeometry(
  clientH: number,
  scrollH: number,
  scrollTop: number,
  trackH: number,
): { size: number; offset: number } | null {
  const max = scrollH - clientH;
  if (max <= 1 || trackH <= 0) return null;
  const size = Math.max(MIN_THUMB, Math.min(trackH, (trackH * clientH) / scrollH));
  const offset = ((trackH - size) * Math.min(Math.max(scrollTop, 0), max)) / max;
  return { size, offset };
}

interface Bar {
  el: HTMLElement;
  track: HTMLDivElement;
  thumb: HTMLDivElement;
  ro: ResizeObserver;
  timer: number;
}

function zoom(): number {
  const z = parseFloat(getComputedStyle(document.documentElement).zoom || '1');
  return Number.isFinite(z) && z > 0 ? z : 1;
}

function scrollsY(el: HTMLElement): boolean {
  const oy = getComputedStyle(el).overflowY;
  return oy === 'auto' || oy === 'scroll';
}

export function installGameScrollbars(root: HTMLElement = document.body): () => void {
  const bars = new Map<HTMLElement, Bar>();
  let frame = 0;

  const remove = (b: Bar): void => {
    b.ro.disconnect();
    b.track.remove();
    b.el.removeAttribute('data-fade');
    bars.delete(b.el);
  };

  const flash = (b: Bar): void => {
    b.track.classList.add('on');
    window.clearTimeout(b.timer);
    b.timer = window.setTimeout(() => b.track.classList.remove('on'), ACTIVE_MS);
  };

  const update = (b: Bar): void => {
    const { el, track, thumb } = b;
    if (!el.isConnected) {
      remove(b);
      return;
    }
    const parent = el.parentElement;
    const g =
      parent && scrollsY(el) && el.offsetParent === parent
        ? thumbGeometry(el.clientHeight, el.scrollHeight, el.scrollTop, el.clientHeight - INSET * 2)
        : null;
    if (!g || !parent) {
      track.hidden = true;
      el.removeAttribute('data-fade');
      return;
    }
    if (track.parentElement !== parent) parent.appendChild(track);
    track.hidden = false;
    track.style.top = `${el.offsetTop + el.clientTop + INSET}px`;
    track.style.left = `${el.offsetLeft + el.clientLeft + el.clientWidth - 10}px`;
    track.style.height = `${el.clientHeight - INSET * 2}px`;
    thumb.style.height = `${g.size}px`;
    thumb.style.transform = `translateY(${g.offset}px)`;
    const top = el.scrollTop > 2;
    const bottom = el.scrollTop < el.scrollHeight - el.clientHeight - 2;
    const fade = top && bottom ? 'both' : top ? 'top' : bottom ? 'bottom' : '';
    if (fade) el.setAttribute('data-fade', fade);
    else el.removeAttribute('data-fade');
  };

  const attach = (el: HTMLElement): Bar | undefined => {
    const have = bars.get(el);
    if (have) return have;
    const parent = el.parentElement;
    if (!parent || !scrollsY(el)) return undefined;
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    const track = document.createElement('div');
    track.className = 'gs-track';
    track.setAttribute('aria-hidden', 'true');
    track.hidden = true;
    const thumb = document.createElement('div');
    thumb.className = 'gs-thumb';
    track.appendChild(thumb);
    parent.appendChild(track);
    const b: Bar = { el, track, thumb, ro: new ResizeObserver(() => schedule()), timer: 0 };
    b.ro.observe(el);
    for (const c of Array.from(el.children)) b.ro.observe(c);
    bars.set(el, b);

    // Drag the thumb.
    thumb.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      thumb.setPointerCapture(e.pointerId);
      track.classList.add('drag');
      const z = zoom();
      const y0 = e.clientY;
      const s0 = el.scrollTop;
      const max = el.scrollHeight - el.clientHeight;
      const room = Math.max(1, track.clientHeight - thumb.offsetHeight);
      const move = (m: PointerEvent): void => {
        el.scrollTop = s0 + (((m.clientY - y0) / z) * max) / room;
      };
      const up = (): void => {
        track.classList.remove('drag');
        thumb.removeEventListener('pointermove', move);
        thumb.removeEventListener('pointerup', up);
        thumb.removeEventListener('pointercancel', up);
      };
      thumb.addEventListener('pointermove', move);
      thumb.addEventListener('pointerup', up);
      thumb.addEventListener('pointercancel', up);
    });
    // Click the track to page towards the click.
    track.addEventListener('pointerdown', (e) => {
      if (e.target !== track) return;
      e.preventDefault();
      const r = thumb.getBoundingClientRect();
      const dir = e.clientY < r.top ? -1 : 1;
      el.scrollBy({ top: dir * el.clientHeight * 0.85, behavior: 'smooth' });
    });
    return b;
  };

  const scan = (): void => {
    root.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => attach(el));
    for (const b of [...bars.values()]) {
      // Pick up children added since (their size changes move the thumb).
      for (const c of Array.from(b.el.children)) b.ro.observe(c);
      update(b);
    }
  };

  function schedule(): void {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      scan();
    });
  }

  const onScroll = (e: Event): void => {
    const el = e.target;
    if (!(el instanceof HTMLElement)) return;
    const b = attach(el);
    if (!b) return;
    update(b);
    flash(b);
  };

  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', schedule);
  // The tracks' own class changes (bright while scrolling) are not a reason to look at the page
  // again; without this, every scroll step would rescan it.
  const mo = new MutationObserver((changes) => {
    if (changes.some((m) => !(m.target as Element).classList.contains('gs-track'))) schedule();
  });
  mo.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'open'],
  });
  schedule();

  return () => {
    document.removeEventListener('scroll', onScroll, { capture: true });
    window.removeEventListener('resize', schedule);
    mo.disconnect();
    for (const b of [...bars.values()]) remove(b);
  };
}
