/**
 * The compiled-content disk cache (D-111) must hand back exactly what a fresh compile gives:
 * the same values, the same key order (JSON text compared, not deep equality) and the same hash.
 */
import { describe, expect, it } from 'vitest';
import { CONTENT_ROOT } from '@mandate/content/loader';
import { compileContentFresh, loadContent } from '../src';
import { contentSourceHash, readContentCache } from '../src/content-cache';

describe('content cache', () => {
  it('loadContent equals a fresh compile, key order included', () => {
    const fresh = compileContentFresh();
    const loaded = loadContent();
    expect(loaded.contentHash).toBe(fresh.contentHash);
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(fresh));
  });

  it('is keyed by the content sources: a different hash misses', () => {
    loadContent();
    const h = contentSourceHash(CONTENT_ROOT);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(contentSourceHash(CONTENT_ROOT)).toBe(h);
    expect(readContentCache(CONTENT_ROOT, `${h.slice(0, -1)}x`)).toBeNull();
  });
});
