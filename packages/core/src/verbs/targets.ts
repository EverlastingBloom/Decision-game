/**
 * Verb targets (section 6): stable keys, existence checks, and the related bodies an effect may
 * touch (the target's faction, party, or that body's leader). Every target kind is legal for
 * every verb (section 1A); what a verb authors for a kind is content's business.
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { ActorId, FactionId, PartyId, SecretId } from '../state/ids';
import type { ObservationLevel, TargetKind, TargetRef, WorldState } from '../state/types';
import { label } from '../text';

export const TARGET_KIND_LIST: readonly TargetKind[] = [
  'actor',
  'party',
  'faction',
  'nation',
  'bill',
  'region',
  'institution',
  'public',
  'secret',
];

/** Institutions a verb can name (section 4 InstitutionSet, plus the statistics office). */
export const INSTITUTION_IDS = [
  'legislature',
  'executive',
  'courts',
  'centralBank',
  'bureaucracy',
  'press',
  'military',
  'statistics',
] as const;

/** Stable key for a target, e.g. `actor:act:ilsa_varenko` (matches `info.observation` keys). */
export function targetKey(t: TargetRef): string {
  return `${t.kind}:${String(t.id)}`;
}

/** Inverse of `targetKey` (no existence check). */
export function parseTargetKey(key: string): TargetRef | null {
  const i = key.indexOf(':');
  if (i <= 0) return null;
  const kind = key.slice(0, i) as TargetKind;
  const id = key.slice(i + 1);
  if (!TARGET_KIND_LIST.includes(kind) || id === '') return null;
  return { kind, id } as TargetRef;
}

export function targetExists(s: WorldState, t: TargetRef): boolean {
  switch (t.kind) {
    case 'actor':
      return s.actors[t.id] !== undefined;
    case 'party':
      return s.parties[t.id] !== undefined;
    case 'faction':
      return s.factions[t.id] !== undefined;
    case 'nation':
      return t.id === s.nation.id || s.world.nations[t.id] !== undefined;
    case 'bill':
      return (
        s.laws.pipeline.some((b) => b.id === t.id) || s.laws.enacted.some((b) => b.id === t.id)
      );
    case 'region':
      return s.nation.society.regions[t.id] !== undefined;
    case 'institution':
      return (INSTITUTION_IDS as readonly string[]).includes(t.id);
    case 'public':
      return t.id === 'public';
    case 'secret':
      return s.info.secrets.some((x) => x.id === t.id);
  }
}

/**
 * A faction's name in words. The state holds its string key (runs begun before D-135 hold the
 * words themselves, which pass through).
 */
export function factionName(s: WorldState, content: ContentBundle, id: FactionId): string {
  const name = s.factions[id]?.name;
  return name === undefined
    ? String(id)
    : name in (content.strings['en'] ?? {})
      ? label(name)
      : name;
}

/** Human-readable name for logs and flavor text (no judgement, just a name). */
export function targetLabel(s: WorldState, content: ContentBundle, t: TargetRef): string {
  switch (t.kind) {
    case 'actor':
      return s.actors[t.id]?.name ?? String(t.id);
    case 'party':
      return s.parties[t.id]?.name ?? String(t.id);
    case 'faction':
      return factionName(s, content, t.id);
    case 'nation':
      return t.id === s.nation.id ? s.nation.name : (s.world.nations[t.id]?.name ?? String(t.id));
    case 'region':
      return s.nation.society.regions[t.id]?.name ?? String(t.id);
    case 'bill': {
      const b =
        s.laws.pipeline.find((x) => x.id === t.id) ?? s.laws.enacted.find((x) => x.id === t.id);
      return b?.title ?? String(t.id);
    }
    default:
      return String(t.id);
  }
}

/** The faction an effect on `targetFaction` touches, if any. */
export function factionOf(s: WorldState, t: TargetRef): FactionId | null {
  if (t.kind === 'faction') return t.id;
  if (t.kind === 'actor') return s.actors[t.id]?.factionId ?? null;
  return null;
}

/** The party an effect on `targetParty` touches, if any. */
export function partyOf(s: WorldState, t: TargetRef): PartyId | null {
  if (t.kind === 'party') return t.id;
  if (t.kind === 'actor') return s.actors[t.id]?.partyId ?? null;
  return null;
}

/** The person who answers for a target: the actor itself, or a party or faction leader. */
export function leaderOf(s: WorldState, t: TargetRef): ActorId | null {
  switch (t.kind) {
    case 'actor':
      return s.actors[t.id] ? t.id : null;
    case 'party':
      return s.parties[t.id]?.leader ?? null;
    case 'faction':
      return s.factions[t.id]?.leader ?? null;
    case 'region':
      return s.nation.society.regions[t.id]?.governor ?? null;
    case 'bill': {
      const b =
        s.laws.pipeline.find((x) => x.id === t.id) ?? s.laws.enacted.find((x) => x.id === t.id);
      return b?.sponsor ?? null;
    }
    case 'institution': {
      const office =
        t.id === 'courts'
          ? 'office:chief_justice'
          : t.id === 'centralBank'
            ? 'office:central_bank_governor'
            : t.id === 'military'
              ? s.institutions.military.chiefOffice
              : t.id === 'legislature'
                ? 'office:speaker'
                : t.id === 'statistics'
                  ? 'office:minister_finance'
                  : null;
      if (office === null) return null;
      return s.institutions.offices[office as keyof typeof s.institutions.offices]?.holder ?? null;
    }
    case 'secret': {
      const sec = s.info.secrets.find((x) => x.id === (t.id as SecretId));
      const about = sec?.about.find((a) => s.actors[a as ActorId] !== undefined);
      return (about as ActorId | undefined) ?? null;
    }
    default:
      return null;
  }
}

/** The player's observation level on a target (section 14 shape; actors store it inline). */
export function observationOf(s: WorldState, t: TargetRef): ObservationLevel {
  if (t.kind === 'actor') return s.actors[t.id]?.observation ?? 0;
  return s.info.observation[targetKey(t)]?.level ?? 0;
}

export function setObservationOf(s: WorldState, t: TargetRef, level: number): ObservationLevel {
  const lv = Math.max(0, Math.min(4, Math.round(level))) as ObservationLevel;
  if (t.kind === 'actor') {
    const a = s.actors[t.id];
    if (a) a.observation = lv;
    const rec = s.info.observation[`actor:${t.id}`];
    if (rec) {
      rec.level = lv;
      rec.staleness = 0;
      rec.lastRefreshTick = s.tick;
    }
    return lv;
  }
  const key = targetKey(t);
  const rec = s.info.observation[key];
  if (rec) {
    rec.level = lv;
    rec.lastRefreshTick = s.tick;
    rec.staleness = 0;
  } else s.info.observation[key] = { level: lv, staleness: 0, lastRefreshTick: s.tick, floor: 0 };
  return lv;
}

/** Every target the player could name this cycle (for the view and bots), in stable order. */
export function allTargets(s: WorldState): TargetRef[] {
  const out: TargetRef[] = [];
  for (const id of Object.keys(s.actors).sort() as ActorId[]) {
    const a = s.actors[id];
    if (a && a.alive && id !== s.player.actorId) out.push({ kind: 'actor', id });
  }
  for (const id of Object.keys(s.parties).sort() as PartyId[]) out.push({ kind: 'party', id });
  for (const id of Object.keys(s.factions).sort() as FactionId[]) out.push({ kind: 'faction', id });
  out.push({ kind: 'nation', id: s.nation.id });
  for (const id of Object.keys(s.world.nations).sort())
    out.push({ kind: 'nation', id: id as TargetRef['id'] } as TargetRef);
  for (const b of s.laws.pipeline) out.push({ kind: 'bill', id: b.id });
  for (const id of Object.keys(s.nation.society.regions).sort())
    out.push({ kind: 'region', id } as TargetRef);
  for (const id of INSTITUTION_IDS) out.push({ kind: 'institution', id });
  out.push({ kind: 'public', id: 'public' });
  for (const sec of s.info.secrets)
    if (sec.revealedTick === null && sec.holders.includes(s.player.actorId))
      out.push({ kind: 'secret', id: sec.id });
  return out;
}
