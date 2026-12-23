/**
 * "What They Think of You" (section 16 fairness rule 1), M9 slice 6: per observer, the habits it
 * believes you have and how sure it is, gated by what you know.
 *
 * - Counterintelligence reports are always shown (you paid for them): the band and accuracy as
 *   reported then, with their age.
 * - Where the tier makes the screen readable (the Habit Meter is visible), observers you can
 *   watch are shown live: the public, the markets, and every outlet (they print what they think);
 *   parties and factions through their leader, and people, once you observe them at level 2 or
 *   more. The band narrows as you observe them better. Exact values are never shown.
 * - Out of Character tags: the verb and target kinds that break your own established habit
 *   right now (only when the Habit Meter is visible: you need to see your profile to know).
 */
import type { ContentBundle } from '@mandate/content/schema';
import { habitMeterVisible } from '../difficulty/tiers';
import { AXIS_IDS } from '../dossier/axes';
import { PUBLIC_KEY } from '../dossier';
import { characterTest } from '../dossier/rivals';
import { factionName } from '../verbs/targets';
import type { ActorId, FactionId, PartyId } from '../state/ids';
import type { AxisId, DossierView, WorldState } from '../state/types';
import { label } from '../text';

export interface ReputationEntry {
  /** The dossier key (`public`, `market`, `party:<id>`, `actor:<id>`, an outlet id, ...). */
  observer: string;
  kind: 'public' | 'market' | 'outlet' | 'party' | 'faction' | 'nation' | 'actor';
  name: string;
  /** Live (watched now) or from a counterintelligence report (as of `asOf`). */
  source: 'watched' | 'intel';
  asOf: number;
  /** Counterintelligence's accuracy estimate (null when watched). */
  accuracy: number | null;
  axes: { axis: AxisId; low: number; high: number; confidence: number }[];
}

export interface ReputationView {
  /** The tier lets you read the world's views of you (and your own Habit Meter). */
  readable: boolean;
  entries: ReputationEntry[];
  /** `verb:targetKind` pairs that would break your own established habit right now. */
  outOfCharacter: string[];
}

/** A faction with no leader speaks through its press: readable as a group (level 2). */
const FACTION_WITHOUT_LEADER = 2;

function kindOf(s: WorldState, key: string): ReputationEntry['kind'] {
  if (key === PUBLIC_KEY) return 'public';
  if (key === 'market') return 'market';
  if (s.info.outlets[key as keyof typeof s.info.outlets]) return 'outlet';
  const k = key.split(':')[0];
  return k === 'party' || k === 'faction' || k === 'nation' || k === 'actor' ? k : 'public';
}

function rest(key: string): string {
  return key.slice(key.indexOf(':') + 1);
}

function nameOf(s: WorldState, content: ContentBundle, key: string): string {
  switch (kindOf(s, key)) {
    case 'public':
      return label('ui.reputation.public');
    case 'market':
      return label('ui.reputation.market');
    case 'outlet': {
      const o = s.info.outlets[key as keyof typeof s.info.outlets];
      return o ? (o.name in (content.strings['en'] ?? {}) ? label(o.name) : o.name) : key;
    }
    case 'party':
      return s.parties[rest(key) as PartyId]?.name ?? key;
    case 'faction':
      return s.factions[rest(key) as FactionId]
        ? factionName(s, content, rest(key) as FactionId)
        : key;
    case 'nation':
      return s.world.nations[rest(key) as keyof typeof s.world.nations]?.name ?? key;
    case 'actor':
      return s.actors[rest(key) as ActorId]?.name ?? key;
  }
}

/** How well you observe an observer (null: you cannot read it at all). */
function observationOfObserver(s: WorldState, key: string): number | null {
  switch (kindOf(s, key)) {
    case 'public':
    case 'market':
    case 'outlet':
      return null; // they publish: the public band applies
    case 'actor':
      return s.actors[rest(key) as ActorId]?.observation ?? 0;
    case 'party': {
      const leader = s.parties[rest(key) as PartyId]?.leader;
      return leader ? (s.actors[leader]?.observation ?? 0) : 0;
    }
    case 'faction': {
      const leader = s.factions[rest(key) as keyof typeof s.factions]?.leader;
      return leader ? (s.actors[leader]?.observation ?? 0) : FACTION_WITHOUT_LEADER;
    }
    case 'nation':
      return 0;
  }
}

function bands(v: DossierView, half: number, minConfidence: number): ReputationEntry['axes'] {
  const r1 = (x: number): number => Math.round(x);
  return AXIS_IDS.filter((a) => v.axes[a].confidence >= minConfidence).map((a) => ({
    axis: a,
    low: r1(Math.max(-100, v.axes[a].value - half)),
    high: r1(Math.min(100, v.axes[a].value + half)),
    confidence: Math.round(v.axes[a].confidence * 10) / 10,
  }));
}

export function buildReputation(s: WorldState, content: ContentBundle): ReputationView {
  const R = content.dossier.reputation;
  const readable = habitMeterVisible(s, content);
  const entries: ReputationEntry[] = [];
  // Counterintelligence: the latest report per observer.
  const latest = new Map<string, (typeof s.dossier.intel)[number]>();
  for (const r of s.dossier.intel) latest.set(r.observer, r);
  for (const [key, r] of [...latest.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
    entries.push({
      observer: key,
      kind: kindOf(s, key),
      name: nameOf(s, content, key),
      source: 'intel',
      asOf: r.tick,
      accuracy: r.accuracy,
      axes: r.axes.map((a) => ({ ...a })),
    });
  if (readable) {
    const keys = [PUBLIC_KEY, ...Object.keys(s.dossier.views).sort()].filter((k) => !latest.has(k));
    for (const key of keys) {
      const v = key === PUBLIC_KEY ? s.dossier.public : s.dossier.views[key];
      if (!v) continue;
      const obs = observationOfObserver(s, key);
      if (obs !== null && obs < R.readFrom) continue;
      const half = obs === null ? R.publicBand : (R.bands[obs] ?? R.publicBand);
      const axes = bands(v, half, R.minConfidence);
      if (axes.length === 0) continue;
      entries.push({
        observer: key,
        kind: kindOf(s, key),
        name: nameOf(s, content, key),
        source: 'watched',
        asOf: s.tick,
        accuracy: null,
        axes,
      });
    }
  }
  const ooc: string[] = [];
  const breaksHabit = readable ? characterTest(s, content) : null;
  if (breaksHabit)
    for (const v of content.verbs)
      for (const kind of v.targets)
        if (kind !== 'any' && breaksHabit(v.id, kind)) ooc.push(`${v.id}:${kind}`);
  return { readable, entries, outOfCharacter: ooc.sort() };
}
