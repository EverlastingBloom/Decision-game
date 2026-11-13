/**
 * The StorageAdapter (M9 slice 6): the KnowledgeBase survives between runs, an unreadable or
 * foreign record is ignored, and a clean slate forgets it. Pure: an in-memory adapter stands in
 * for the desktop store.
 */
import { describe, expect, it } from 'vitest';
import type { KnowledgeBase } from '@mandate/core';
import { forgetKnowledge, loadKnowledge, saveKnowledge, type StorageAdapter } from '../src/storage';

function memory(): StorageAdapter & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    load: (k) => data.get(k) ?? null,
    save: (k, v) => void data.set(k, v),
    remove: (k) => void data.delete(k),
  };
}

const kb: KnowledgeBase = {
  entries: {
    'counter:price_in_the_army': {
      id: 'counter:price_in_the_army',
      category: 'counter',
      seenCount: 1,
      lastRun: 0,
      firstRun: 0,
    },
  },
  runsCompleted: 1,
  legendProfile: null,
};

describe('the KnowledgeBase through the StorageAdapter', () => {
  it('round-trips', () => {
    const m = memory();
    expect(loadKnowledge(m)).toBeNull();
    saveKnowledge(kb, m);
    expect(loadKnowledge(m)).toEqual(kb);
  });

  it('ignores an unreadable or foreign record', () => {
    const m = memory();
    m.data.set('mandate.knowledge.v1', '{not json');
    expect(loadKnowledge(m)).toBeNull();
    m.data.set('mandate.knowledge.v1', JSON.stringify({ hello: 'world' }));
    expect(loadKnowledge(m)).toBeNull();
  });

  it('a clean slate forgets every run', () => {
    const m = memory();
    saveKnowledge(kb, m);
    forgetKnowledge(m);
    expect(loadKnowledge(m)).toBeNull();
  });
});
