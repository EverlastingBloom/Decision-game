/**
 * The desktop feel (D-088): action-wheel geometry and grouping, game scrollbar thumb maths, and
 * which keys count as browser shortcuts. Pure functions only; the DOM side is checked by hand in
 * the .exe and in Edge.
 */
import { describe, expect, it } from 'vitest';
import { isBrowserKey } from '../src/desktop';
import { thumbGeometry } from '../src/scrollbars';
import {
  CATEGORY_ORDER,
  clampCentre,
  listSide,
  orderCategories,
  polar,
  sectorPath,
  sectors,
  verbsForKind,
} from '../src/wheel-geom';

const key = (k: string, mods: Partial<Record<'ctrl' | 'shift' | 'alt', boolean>> = {}) => ({
  key: k,
  ctrlKey: !!mods.ctrl,
  metaKey: false,
  shiftKey: !!mods.shift,
  altKey: !!mods.alt,
});

describe('action wheel geometry', () => {
  it('splits the ring into equal sectors, the first centred at the top', () => {
    const s = sectors(4);
    expect(s).toHaveLength(4);
    expect(s[0]?.mid).toBe(0);
    expect(s[1]?.mid).toBeCloseTo(Math.PI / 2);
    for (const x of s) expect(x.a1 - x.a0).toBeCloseTo(Math.PI / 2);
    expect(sectors(0)).toEqual([]);
  });

  it('measures angles clockwise from the top', () => {
    const up = polar(10, 0);
    const right = polar(10, Math.PI / 2);
    expect(up.x).toBeCloseTo(0);
    expect(up.y).toBeCloseTo(-10);
    expect(right.x).toBeCloseTo(10);
    expect(right.y).toBeCloseTo(0);
  });

  it('draws a closed path for each sector and a full ring for one category', () => {
    for (const s of sectors(11)) expect(sectorPath(s, 56, 122)).toMatch(/^M .* Z$/);
    const one = sectors(1)[0];
    expect(one).toBeDefined();
    if (one) expect(sectorPath(one, 56, 122).match(/A /g)).toHaveLength(4);
  });

  it('opens the action list on the side of its category', () => {
    expect(listSide(0)).toBe('top');
    expect(listSide(Math.PI / 2)).toBe('right');
    expect(listSide(Math.PI)).toBe('bottom');
    expect(listSide((3 * Math.PI) / 2)).toBe('left');
  });

  it('keeps the wheel inside the window and centres it when the window is small', () => {
    expect(clampCentre(10, 10, 1280, 800)).toEqual({ x: 250, y: 200 });
    expect(clampCentre(1270, 790, 1280, 800)).toEqual({ x: 1030, y: 600 });
    expect(clampCentre(600, 400, 1280, 800)).toEqual({ x: 600, y: 400 });
    expect(clampCentre(10, 10, 300, 300)).toEqual({ x: 150, y: 150 });
  });

  it('orders categories the same way for every target, unknown ones last', () => {
    expect(orderCategories(['probe', 'influence', 'zeta', 'coercion', 'alpha', 'probe'])).toEqual([
      'influence',
      'coercion',
      'probe',
      'alpha',
      'zeta',
    ]);
    expect(new Set(CATEGORY_ORDER).size).toBe(CATEGORY_ORDER.length);
  });

  it('offers the verbs written for the kind, for any kind, or for every target', () => {
    const cat = [
      { id: 'a', targets: ['actor'] },
      { id: 'b', targets: ['party'] },
      { id: 'c', targets: ['any'] },
      { id: 'd', targets: [] as string[] },
    ];
    expect(verbsForKind(cat, 'actor').map((v) => v.id)).toEqual(['a', 'c', 'd']);
    expect(verbsForKind(cat, 'party').map((v) => v.id)).toEqual(['b', 'c', 'd']);
  });
});

describe('game scrollbars', () => {
  it('hides the thumb when nothing scrolls', () => {
    expect(thumbGeometry(500, 500, 0, 492)).toBeNull();
    expect(thumbGeometry(500, 501, 0, 492)).toBeNull();
  });

  it('sizes the thumb by the visible share and moves it with the scroll', () => {
    const top = thumbGeometry(500, 1000, 0, 500);
    const mid = thumbGeometry(500, 1000, 250, 500);
    const end = thumbGeometry(500, 1000, 500, 500);
    expect(top).toEqual({ size: 250, offset: 0 });
    expect(mid?.offset).toBeCloseTo(125);
    expect(end?.offset).toBeCloseTo(250);
  });

  it('keeps a long page thumb big enough to grab and inside the track', () => {
    const g = thumbGeometry(400, 100_000, 1e9, 392);
    expect(g?.size).toBe(28);
    expect(g?.offset).toBeCloseTo(392 - 28);
  });
});

describe('browser shortcuts', () => {
  it('blocks reload, find, print, zoom, history and developer tools', () => {
    for (const k of [
      key('F5'),
      key('r', { ctrl: true }),
      key('f', { ctrl: true }),
      key('p', { ctrl: true }),
      key('=', { ctrl: true }),
      key('I', { ctrl: true, shift: true }),
      key('ArrowLeft', { alt: true }),
      key('F12'),
    ])
      expect(isBrowserKey(k)).toBe(true);
  });

  it('leaves the game keys alone', () => {
    for (const k of [key(' '), key('Enter'), key('Escape'), key('1'), key('0'), key('ArrowLeft')])
      expect(isBrowserKey(k)).toBe(false);
  });
});
