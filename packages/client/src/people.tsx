/**
 * People (section 18): procedural pixel portraits whose sharpness follows how well you know the
 * person (level 0 a silhouette, level 1 blurred, level 2 soft, level 3 and up crisp), the Cabinet
 * room (who holds which office, and everyone else by party), and faction moods (a glyph plus a
 * word, never colour alone). Portraits are seeded from the name, so a face never changes.
 */
import { useContext, useState } from 'preact/hooks';
import type { FoggedActor, FoggedMetric, FoggedView } from '@mandate/core';
import { UiCtx } from './context';
import { hexOf, portraitFrames, SIZE, TELL_PEAK, tellOf } from './portrait';
import { t, type SessionSnapshot } from './session';
import { Empty, humanize, officeName, refFor, tf } from './ui';
import { PartyDot, partyStyles } from './party';
import { FavorLedger } from './ledger';

/** The sharpness every portrait is drawn at, at the least (D-106: no hidden faces). */
export const FACE_FLOOR = 3;

/** Frame sheets as data URLs, cached: a portrait only changes when what you know about them does. */
const sheets = new Map<string, string>();
export function sheetUrl(
  name: string,
  archetype: string | null,
  level: number,
  tell: boolean,
): string {
  const key = `${name}|${level >= 3 ? archetype : ''}|${level}|${tell ? 1 : 0}`;
  const hit = sheets.get(key);
  if (hit !== undefined) return hit;
  const frames = portraitFrames(name, archetype, level, tell);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE * frames.length;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(canvas.width, SIZE);
  frames.forEach((px, f) =>
    px.forEach((id, i) => {
      if (!id) return;
      const hex = hexOf(id);
      const o = (((i / SIZE) | 0) * canvas.width + (i % SIZE) + f * SIZE) * 4;
      img.data[o] = parseInt(hex.slice(1, 3), 16);
      img.data[o + 1] = parseInt(hex.slice(3, 5), 16);
      img.data[o + 2] = parseInt(hex.slice(5, 7), 16);
      img.data[o + 3] = 255;
    }),
  );
  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL();
  sheets.set(key, url);
  return url;
}

/** What `Avatar` draws for someone you know this well. */
const faceOf = (level: number, archetype: string | null): [string | null, number] => [
  level >= 3 ? archetype : null,
  Math.max(FACE_FLOOR, Math.min(4, level)),
];

/**
 * Draw everyone's face while nothing else happens, so the People room opens at once the first
 * time too (D-149). Returns how to stop.
 */
export function warmFaces(actors: readonly FoggedActor[]): () => void {
  const left = [...actors];
  let id = 0;
  const next = (deadline: IdleDeadline): void => {
    while (left.length > 0 && deadline.timeRemaining() > 4) {
      const a = left.shift();
      if (a) sheetUrl(a.name, ...faceOf(a.observation, a.archetype), false);
    }
    if (left.length > 0) id = requestIdleCallback(next);
  };
  id = requestIdleCallback(next);
  return () => cancelIdleCallback(id);
}

/**
 * A person's portrait: a 64 x 64 bust (portrait.ts) shown at 1:1 and cropped to the head, so the
 * pixels stay crisp. Sharpness follows observation; a surfaced tell plays that person's own tell
 * (six frames), or holds its peak frame when motion is off.
 */
export function Avatar({
  name,
  level,
  archetype = null,
  colour,
  size = 44,
  tell = false,
}: {
  name: string;
  level: number;
  /** Shown only from observation 3; below that the portrait wears a plain suit. */
  archetype?: string | null | undefined;
  colour?: string | undefined;
  size?: number;
  /** A tell surfaced: the portrait plays a tell (evidence, not proof). */
  tell?: boolean;
}) {
  // Clear faces (D-106): everyone's face is drawn crisp; what you know of them shows in their
  // knowledge pips and their file, not as a blurred or hidden portrait.
  const [known, lvl] = faceOf(level, archetype ?? null);
  const url = sheetUrl(name, known, lvl, tell);
  // the box inside its 2 px border; the crop has room for tall hair, and a frame larger than the
  // bust stands it on the lower edge
  const inner = Math.max(16, size - 4);
  const from = (centre: number): number =>
    Math.max(Math.min(0, SIZE - inner), Math.round(centre - inner / 2));
  const px = -from(31);
  const py = -from(25);
  const style = {
    width: `${size}px`,
    height: `${size}px`,
    borderColor: colour ?? 'var(--line-2)',
  };
  const pt = {
    backgroundImage: url ? `url(${url})` : 'none',
    '--px': `${px}px`,
    '--py': `${py}px`,
    '--peak': `${TELL_PEAK[tellOf(name)] * SIZE}px`,
  };
  return (
    <span class={`avatar px lvl-${lvl}${tell ? ' tell' : ''}`} style={style} aria-hidden="true">
      <span class="pt" style={pt} />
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
  const looks = partyStyles(v);
  const party = v.parties.find((p) => p.id === a.partyId);
  return (
    <button class="person" onClick={() => ui.select(refFor(v, 'actor', a.id))}>
      <Avatar
        name={a.name}
        level={a.observation}
        archetype={a.archetype}
        colour={a.partyId ? looks[a.partyId]?.colour : undefined}
      />
      <span class="person-text">
        <strong>{a.name}</strong>
        <span class="note">
          {a.office ? officeName(a.office) : tf(`role.${a.role}`, humanize(a.role))}
        </span>
        <span class="person-meta">
          {party && (
            <span class="inline-party">
              <PartyDot party={looks[party.id]} /> {party.short}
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
      {/* D-123: the favor ledger. */}
      <FavorLedger v={v} />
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
