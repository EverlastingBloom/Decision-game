/** The art loader (section 18, D-151): a missing image is null, never an error. */
import { describe, expect, it } from 'vitest';
import manifest from '@mandate/content/art/manifest.json';
import { EVENT_DOMAINS } from '@mandate/content/schema';
import bundle from '@mandate/content/bundle.json';
import { art, find } from '../src/art';
import { newsPicture, paperMark } from '../src/picture';

const entry = { id: 'press.demo', file: 'press/demo.png', w: 32, h: 16 };

describe('art', () => {
  it('is null for an unknown id, and for an entry whose file is not there', () => {
    expect(art('no.such.picture')).toBeNull();
    expect(find('press.demo', [entry], {})).toBeNull();
  });

  it('gives the address and the size of one frame', () => {
    const files = { '../../content/art/press/demo.png': '/demo.png' };
    expect(find('press.demo', [entry], files)).toEqual({
      src: '/demo.png',
      w: 32,
      h: 16,
      frames: 1,
    });
    expect(find('press.demo', [{ ...entry, frames: 4 }], files)?.frames).toBe(4);
  });

  it('finds every image in the manifest', () => {
    for (const a of manifest.assets as { id: string }[]) expect(art(a.id), a.id).not.toBeNull();
  });

  it('has two pictures for every subject a story can have, and an emblem for every paper', () => {
    for (const d of EVENT_DOMAINS) {
      const story = { domain: d, labelKey: 'event.something_else' };
      expect(newsPicture(story, 0)).not.toBe(newsPicture(story, 1));
      for (const n of [0, 1, 2, 7]) expect(art(newsPicture(story, n)), d).not.toBeNull();
    }
    for (const o of bundle.press.outlets)
      expect(art(paperMark(`outlet:${o.id}`)), o.id).not.toBeNull();
  });

  it('prefers an event’s own picture, and every such picture belongs to a real event or demand', () => {
    const flood = { domain: 'society', labelKey: 'event.natural_disaster' };
    expect(newsPicture(flood, 0)).toBe('press.event.natural_disaster');
    const events = new Set(bundle.events.map((e) => e.id));
    const kinds = Object.keys(bundle.difficulty.tension.byKind).map((k) => `ultimatum.${k}`);
    for (const a of manifest.assets as { id: string }[]) {
      const own = /^press\.event\.(.+)$/.exec(a.id)?.[1];
      if (own) expect(events.has(own) || kinds.includes(own), own).toBe(true);
    }
  });
});
