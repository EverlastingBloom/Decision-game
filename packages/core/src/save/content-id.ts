/**
 * What identifies a content build (D-121), and what a run needs from it.
 *
 * Two hashes: the rules hash covers everything the simulation reads and is the identity of saves
 * and replays; the strings hash covers the text and is a diagnostic. Editing a sentence must
 * never cost a player a save or stale a replay.
 */
import type { ContentBundle, ContentData } from '@mandate/content/schema';
import type { WorldState } from '../state/types';
import { hashJson } from './canonical';

export interface ContentHashes {
  /** Everything, strings included (which exact build this is). */
  contentHash: string;
  /** Everything but the strings: the identity saves and replays check. */
  rulesHash: string;
  stringsHash: string;
}

/** The part of a bundle a save or replay is stamped with. */
export type ContentId = Pick<ContentHashes, 'contentHash' | 'rulesHash'>;

export function contentHashes(data: ContentData): ContentHashes {
  const { strings, ...rules } = data;
  return {
    contentHash: hashJson(data),
    rulesHash: hashJson(rules),
    stringsHash: hashJson(strings),
  };
}

/**
 * Ids a live part of the run names that this content no longer has, as `kind "id"`, sorted.
 * Only what the coming cycles read: a finished scenario or an old headline whose definition is
 * gone costs a label in the post-mortem, not the run.
 */
export function missingContentIds(s: WorldState, content: ContentBundle): string[] {
  const have = {
    nation: new Set(content.nations.map((x) => x.id)),
    archetype: new Set(content.archetypes.map((x) => x.id)),
    verb: new Set(content.verbs.map((x) => x.id)),
    clause: new Set(content.clauses.map((x) => x.id)),
    scenario: new Set(content.scenarios.map((x) => x.id)),
    sprout: new Set(content.sprouts.map((x) => x.id)),
    event: new Set(content.events.map((x) => x.id)),
    pack: new Set(content.packs.map((x) => x.id)),
  };
  const out = new Set<string>();
  const need = (kind: keyof typeof have, id: unknown): void => {
    if (typeof id === 'string' && !have[kind].has(id)) out.add(`${kind} "${id}"`);
  };
  need('nation', s.templateId);
  if (s.packId !== null) need('pack', s.packId);
  for (const a of Object.values(s.actors)) need('archetype', a.archetype);
  for (const q of s.verbs.queue) need('verb', q.verb);
  for (const p of s.plans.active)
    for (const step of [...p.steps, ...p.contingencies.flatMap((c) => c.then)])
      need('verb', step.verb);
  for (const b of [...s.laws.pipeline, ...s.laws.enacted])
    for (const c of [...b.clauses, ...b.riders]) need('clause', c.def);
  for (const x of s.butterfly.scenarios) if (x.outcome === null) need('scenario', x.def);
  for (const e of s.butterfly.events.open) need('event', e.template);
  for (const x of s.scheduled) if (x.kind === 'sprout') need('sprout', x.data['sprout']);
  return [...out].sort();
}
