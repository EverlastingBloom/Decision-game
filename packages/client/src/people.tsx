/**
 * People (section 18): procedural pixel portraits whose sharpness follows how well you know the
 * person (level 0 a silhouette, level 1 blurred, level 2 soft, level 3 and up crisp), the Cabinet
 * room (who holds which office, and everyone else by party), and faction moods (a glyph plus a
 * word, never colour alone). Portraits are seeded from the name, so a face never changes.
 */
import { useContext, useState } from 'preact/hooks';
import type { FoggedActor, FoggedMetric, FoggedView } from '@mandate/core';
import { UiCtx } from './context';
import { t, type SessionSnapshot } from './session';
import { Empty, humanize, officeName, PartyDot, partyColours, refFor, tf } from './ui';

const SKIN = ['#f1c9a5', '#d9a77e', '#b9805a', '#8d5a3b', '#6a4129'];
const HAIR = ['#2a1f1a', '#5a3a22', '#8a6a3a', '#c9b06a', '#9a9a9a', '#e6e0d4'];
/** Hair shapes over a 10 x 10 face: H hair, S skin, E eyes, M mouth, C collar, . empty. */
const STYLES: string[][] = [
  [
    '..HHHHHH..',
    '.HHHHHHHH.',
    '.HSSSSSSH.',
    '.SSSSSSSS.',
    '.SSSSSSSS.',
    '.SEESSEES.',
    '.SSSSSSSS.',
    '..SSMMSS..',
    '...SSSS...',
    '.CCCCCCCC.',
  ],
  [
    '..........',
    '...SSSS...',
    '..SSSSSS..',
    '.SSSSSSSS.',
    '.SSSSSSSS.',
    '.SEESSEES.',
    '.SSSSSSSS.',
    '..SSMMSS..',
    '...SSSS...',
    '.CCCCCCCC.',
  ],
  [
    '..HHHHHH..',
    '.HHHHHHHH.',
    'HHSSSSSSHH',
    'HSSSSSSSSH',
    'HSSSSSSSSH',
    'HSEESSEESH',
    'HSSSSSSSSH',
    'H.SSMMSS.H',
    '...SSSS...',
    '.CCCCCCCC.',
  ],
  [
    '.HHHHHHHH.',
    'HHHHHHHHHH',
    '.SHSSSSHS.',
    '.SSSSSSSS.',
    '.SSSSSSSS.',
    '.SEESSEES.',
    '.SSSSSSSS.',
    '..SMMMMS..',
    '...SSSS...',
    '.CCCCCCCC.',
  ],
];

/** A small string hash for picking portrait parts (display only, never game state). */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function Avatar({
  name,
  level,
  colour,
  size = 44,
  tell = false,
}: {
  name: string;
  level: number;
  colour?: string | undefined;
  size?: number;
  /** A tell surfaced: the portrait twitches (evidence, not proof). */
  tell?: boolean;
}) {
  const h = hash(name);
  const rows = STYLES[h % STYLES.length] ?? STYLES[0] ?? [];
  const skin = SKIN[(h >>> 3) % SKIN.length] ?? '#ccc';
  const hair = HAIR[(h >>> 7) % HAIR.length] ?? '#333';
  const silhouette = level <= 0;
  const fill = (ch: string): string | null => {
    if (ch === '.') return null;
    if (silhouette) return 'var(--panel-3)';
    if (ch === 'H') return hair;
    if (ch === 'S') return skin;
    if (ch === 'E') return '#1a1612';
    if (ch === 'M') return '#7a3b32';
    if (ch === 'C') return colour ?? 'var(--line-2)';
    return null;
  };
  return (
    <span
      class={`avatar px lvl-${Math.max(0, Math.min(4, level))}${tell ? ' tell' : ''}`}
      style={{ width: `${size}px`, height: `${size}px`, borderColor: colour ?? 'var(--line-2)' }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 10 10" shape-rendering="crispEdges">
        {rows.flatMap((row, y) =>
          [...row].map((ch, x) => {
            const f = fill(ch);
            return f ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={f} /> : null;
          }),
        )}
      </svg>
      {silhouette && <span class="avatar-q">?</span>}
    </span>
  );
}

/** How well you know someone: four pips and a word. */
export function KnownPips({ level }: { level: number }) {
  return (
    <span class="known" title={t(`ui.known.${Math.max(0, Math.min(4, level))}`)}>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} class={`kp${i <= level ? ' on' : ''}`} />
      ))}
      <span class="note">{t(`ui.known.${Math.max(0, Math.min(4, level))}`)}</span>
    </span>
  );
}

const MOOD_GLYPH = ['○', '◔', '◑', '●'] as const;

/** A mood glyph and word from a tension reading; "?" when you cannot read it. */
export function Mood({ m }: { m: FoggedMetric }) {
  if (m.shown === null) return <span class="mood unknown">? {t('ui.unknown')}</span>;
  const band = Math.max(0, Math.min(3, Math.floor(m.shown / 25)));
  return (
    <span class="mood" title={m.band > 0 ? `${Math.round(m.shown)} ± ${Math.round(m.band)}` : ''}>
      <span class="glyph" aria-hidden="true">
        {MOOD_GLYPH[band]}
      </span>{' '}
      {t(`ui.mood.${band}`)}
    </span>
  );
}

export function FactionMoods({ snap }: { snap: SessionSnapshot }) {
  const ui = useContext(UiCtx);
  const v = snap.view;
  return (
    <section class="block" aria-label={t('ui.factions')}>
      <h3>{t('ui.factions')}</h3>
      {v.factions.length === 0 ? (
        <Empty>{t('ui.none')}</Empty>
      ) : (
        <div class="faction-grid">
          {v.factions.map((f) => (
            <button
              key={f.id}
              class="faction"
              onClick={() => ui.select(refFor(v, 'faction', f.id))}
            >
              <span class="faction-name">{tf(`faction.${f.kind}`, f.name)}</span>
              <Mood m={f.tension} />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function PersonCard({ v, a }: { v: FoggedView; a: FoggedActor }) {
  const ui = useContext(UiCtx);
  const colours = partyColours(v);
  const party = v.parties.find((p) => p.id === a.partyId);
  return (
    <button class="person" onClick={() => ui.select(refFor(v, 'actor', a.id))}>
      <Avatar
        name={a.name}
        level={a.observation}
        colour={a.partyId ? colours[a.partyId] : undefined}
      />
      <span class="person-text">
        <strong>{a.name}</strong>
        <span class="note">
          {a.office ? officeName(a.office) : tf(`role.${a.role}`, humanize(a.role))}
        </span>
        <span class="person-meta">
          {party && (
            <span class="inline-party">
              <PartyDot colour={colours[party.id] ?? '#999'} /> {party.short}
            </span>
          )}
          {a.status !== 'active' && (
            <span class="tag">{tf(`status.actor.${a.status}`, humanize(a.status))}</span>
          )}
          {a.id === v.player.actorId && <span class="tag gov">{t('ui.you')}</span>}
        </span>
      </span>
      <KnownPips level={a.observation} />
    </button>
  );
}

const CABINET = /^(office:)?(prime_minister|president|minister_)/;

export function CabinetScene({ snap }: { snap: SessionSnapshot }) {
  const v = snap.view;
  const [q, setQ] = useState('');
  const match = (a: FoggedActor): boolean =>
    q === '' || a.name.toLowerCase().includes(q.toLowerCase());
  const cabinet = v.actors.filter((a) => a.office && CABINET.test(a.office) && match(a));
  const offices = v.actors.filter((a) => a.office && !CABINET.test(a.office) && match(a));
  const others = v.actors.filter((a) => !a.office && match(a));
  const byParty = new Map<string, FoggedActor[]>();
  for (const a of others) {
    const k = a.partyId ?? '';
    byParty.set(k, [...(byParty.get(k) ?? []), a]);
  }
  const groups = [...byParty.entries()].sort(
    (x, y) =>
      (v.parties.find((p) => p.id === y[0])?.seats ?? -1) -
      (v.parties.find((p) => p.id === x[0])?.seats ?? -1),
  );
  return (
    <>
      <div class="scene-head">
        <h2>{t('ui.scene.cabinet')}</h2>
        <p>{t('ui.cabinet.hint')}</p>
      </div>
      <input
        type="search"
        class="search"
        placeholder={t('ui.search')}
        aria-label={t('ui.search')}
        value={q}
        onInput={(e) => setQ((e.target as HTMLInputElement).value)}
      />
      <section class="block" aria-label={t('ui.cabinet.table')}>
        <h3>{t('ui.cabinet.table')}</h3>
        {cabinet.length === 0 ? (
          <Empty>{t('ui.none')}</Empty>
        ) : (
          <div class="people-grid">
            {cabinet.map((a) => (
              <PersonCard key={a.id} v={v} a={a} />
            ))}
          </div>
        )}
      </section>
      <section class="block" aria-label={t('ui.cabinet.offices')}>
        <h3>{t('ui.cabinet.offices')}</h3>
        <div class="people-grid">
          {offices.map((a) => (
            <PersonCard key={a.id} v={v} a={a} />
          ))}
        </div>
      </section>
      <FactionMoods snap={snap} />
      {groups.map(([pid, list]) => (
        <section class="block" key={pid || 'none'} aria-label={pid}>
          <h3>{v.parties.find((p) => p.id === pid)?.name ?? t('ui.cabinet.independents')}</h3>
          <div class="people-grid">
            {list.map((a) => (
              <PersonCard key={a.id} v={v} a={a} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
