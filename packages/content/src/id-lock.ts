/**
 * The id lock (D-121): every content id a saved run can hold, in `ids.lock.json`. An id in the
 * lock may be retuned or deprecated but not removed or renamed, or the saves that hold it stop
 * loading. The lock only reports until the first outside playtest; then `enforced` becomes true
 * and a missing id is a lint error.
 *
 * The file is JSON, so it is not content: it changes no hash. `pnpm content:lint --lock-ids`
 * adds new ids to it. It never takes one out.
 */
import type { ContentData } from '../schema/index';
import type { LintIssue } from './lint';

export interface IdLock {
  enforced: boolean;
  ids: Record<string, string[]>;
}

const sorted = (xs: Iterable<string>): string[] => [...new Set(xs)].sort();

/** Every id a state can hold, by collection, sorted. */
export function saveableIds(data: ContentData): Record<string, string[]> {
  const of = (xs: readonly { id: string }[]): string[] => sorted(xs.map((x) => x.id));
  return {
    archetypes: of(data.archetypes),
    baits: of(data.baits),
    clauses: of(data.clauses),
    constitutions: of(data.constitutions),
    counters: of(data.counters),
    events: of(data.events),
    nations: of(data.nations),
    packs: of(data.packs),
    scenarios: of(data.scenarios),
    shocks: of(data.shocks),
    sprouts: of(data.sprouts),
    verbs: of(data.verbs),
  };
}

/** Locked ids the content no longer has: errors once enforced, warnings before. */
export function lintIdLock(data: ContentData, lock: IdLock): LintIssue[] {
  const now = saveableIds(data);
  return Object.entries(lock.ids).flatMap(([kind, ids]) =>
    ids
      .filter((id) => !(now[kind] ?? []).includes(id))
      .map((id) => ({
        rule: 'id-removed',
        file: 'ids.lock.json',
        path: `${kind}.${id}`,
        message: `"${id}" was removed, and saves may hold it`,
        suggestion: 'keep it with deprecated: true',
      })),
  );
}

/** Ids the content has that the lock lacks, as `kind.id`. */
export function unlockedIds(data: ContentData, lock: IdLock): string[] {
  return Object.entries(saveableIds(data)).flatMap(([kind, ids]) =>
    ids.filter((id) => !(lock.ids[kind] ?? []).includes(id)).map((id) => `${kind}.${id}`),
  );
}

/** The lock with every current id added and none removed. */
export function extendLock(data: ContentData, lock: IdLock): IdLock {
  const ids: Record<string, string[]> = {};
  const now = saveableIds(data);
  for (const kind of sorted([...Object.keys(lock.ids), ...Object.keys(now)]))
    ids[kind] = sorted([...(lock.ids[kind] ?? []), ...(now[kind] ?? [])]);
  return { enforced: lock.enforced, ids };
}
