/**
 * The Power Map (D-106): the home screen. You sit in the middle; your cabinet sits around you,
 * the parties line the top arc (sized by seats, the government's joined by a band), and the
 * factions line the bottom arc with a ring for how tense they are. Lines run from you to
 * everyone. It is one SVG with no running animation, so it costs nothing while you think.
 *
 * - Hover anyone for their card. Click to open the action wheel there; right-click for the file.
 * - Lenses change what the board stresses: who is with whom, how much pressure is building, or
 *   where your own moves have landed.
 * - When an action card is armed (hand.tsx), everyone it can be aimed at lights up, hovering
 *   shows your odds and why, and a click queues it. Targets that are not on the board (the
 *   public, regions, other people) appear in a strip above it.
 */
import { useContext, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type {
  Command,
  FoggedActor,
  FoggedFaction,
  FoggedParty,
  FoggedView,
  OddsPreview,
  TargetRef,
  VerbCatalogEntry,
  VerbId,
} from '@mandate/core';
import { UiCtx } from './context';
import { CategoryGlyph } from './icons';
import { OddsBar } from './odds';
import { FACE_FLOOR, KnownPips, sheetUrl } from './people';
import { SIZE } from './portrait';
import { t, tn, type SessionSnapshot } from './session';
import { useAsText } from './settings';
import { MapText } from './textview';
import { humanize, officeName, refFor, targetKind, targetName, tf } from './ui';
import { NO_PARTY, PartyDot, PartyPatterns, partyStyles, patternVar } from './party';
import { keyOf, targetsFor } from './verbs';

export type Lens = 'ties' | 'pressure' | 'moves';
export const LENSES: Lens[] = ['ties', 'pressure', 'moves'];

/** One tile of a party pattern, in map units. */
const TILE = 9;
const W = 1000;
const H = 640;
const CX = 500;
const CY = 322;
const CABINET = /^(office:)?(prime_minister|president|minister_)/;
/** A pixel glyph per faction kind (borrowed from the action categories). */
const FACTION_GLYPH: Record<string, string> = {
  military: 'force',
  unions: 'accommodation',
  oligarchs: 'transaction',
  church: 'procedure',
  press: 'communication',
  students: 'influence',
};
/** Kinds drawn on the board; everything else is offered in the strip when a card is armed. */
const ON_BOARD = new Set(['actor', 'party', 'faction']);

interface Tok {
  ref: TargetRef;
  key: string;
  kind: 'you' | 'actor' | 'party' | 'faction';
  x: number;
  y: number;
  r: number;
}

const arcPos = (t0: number, a0: number, a1: number, rx: number, ry: number) => {
  const a = a0 + (a1 - a0) * t0;
  return { x: CX + rx * Math.cos(a), y: CY + ry * Math.sin(a) };
};
const spread = (i: number, n: number): number => (n <= 1 ? 0.5 : i / (n - 1));

function layout(v: FoggedView): {
  you: FoggedActor | undefined;
  cabinet: FoggedActor[];
  parties: FoggedParty[];
  factions: FoggedFaction[];
  toks: Tok[];
} {
  const you = v.actors.find((a) => a.id === v.player.actorId);
  const cabinet = v.actors
    .filter((a) => a.id !== v.player.actorId && a.office && CABINET.test(a.office))
    .slice(0, 12);
  const parties = [...v.parties].sort(
    (a, b) => Number(b.inGovernment) - Number(a.inGovernment) || b.seats - a.seats,
  );
  const factions = v.factions;
  const maxSeats = Math.max(1, ...parties.map((p) => p.seats));
  const toks: Tok[] = [];
  if (you)
    toks.push({ ref: refFor(v, 'actor', you.id), key: 'you', kind: 'you', x: CX, y: CY, r: 42 });
  cabinet.forEach((a, i) => {
    const ang = -Math.PI / 2 + ((i + 0.5) / cabinet.length) * Math.PI * 2;
    toks.push({
      ref: refFor(v, 'actor', a.id),
      key: `actor|${a.id}`,
      kind: 'actor',
      x: CX + 205 * Math.cos(ang),
      y: CY + 128 * Math.sin(ang),
      r: 23,
    });
  });
  parties.forEach((p, i) => {
    const pos = arcPos(spread(i, parties.length), Math.PI * 1.13, Math.PI * 1.87, 420, 236);
    toks.push({
      ref: refFor(v, 'party', p.id),
      key: `party|${p.id}`,
      kind: 'party',
      ...pos,
      r: 18 + 24 * Math.sqrt(p.seats / maxSeats),
    });
  });
  factions.forEach((f, i) => {
    const pos = arcPos(spread(i, factions.length), Math.PI * 0.87, Math.PI * 0.13, 430, 238);
    toks.push({
      ref: refFor(v, 'faction', f.id),
      key: `faction|${f.id}`,
      kind: 'faction',
      ...pos,
      r: 25,
    });
  });
  return { you, cabinet, parties, factions, toks };
}

/** A face drawn inside the SVG: the bust's head, cropped and scaled with crisp pixels. */
function Face({ a, x, y, r }: { a: FoggedActor; x: number; y: number; r: number }) {
  const lvl = Math.max(FACE_FLOOR, Math.min(4, a.observation));
  const url = sheetUrl(a.name, a.observation >= 3 ? a.archetype : null, lvl, false);
  const id = `clip-${a.id}`;
  return (
    <>
      <clipPath id={id}>
        <circle cx={x} cy={y} r={r - 2} />
      </clipPath>
      <circle class="tok-bg" cx={x} cy={y} r={r - 2} />
      <g clip-path={`url(#${id})`}>
        <svg x={x - r} y={y - r} width={r * 2} height={r * 2} viewBox="10 4 42 42">
          <image href={url} width={SIZE} height={SIZE} class="px-img" />
        </svg>
      </g>
    </>
  );
}

/** A ring arc for a share (0..1) around a token. */
function Ring({ x, y, r, f, cls }: { x: number; y: number; r: number; f: number; cls: string }) {
  const c = 2 * Math.PI * r;
  return (
    <circle
      class={cls}
      cx={x}
      cy={y}
      r={r}
      transform={`rotate(-90 ${x} ${y})`}
      stroke-dasharray={`${Math.max(0, Math.min(1, f)) * c} ${c}`}
    />
  );
}

const sameRef = (a: TargetRef, b: TargetRef): boolean =>
  a.kind === b.kind && String(a.id) === String(b.id);

export function PowerMap({
  snap,
  lens,
  onLens,
  armed,
  onDisarm,
  send,
  onQueued,
  onFile,
}: {
  snap: SessionSnapshot;
  lens: Lens;
  onLens: (l: Lens) => void;
  armed: VerbCatalogEntry | null;
  onDisarm: () => void;
  send: (c: Command) => void;
  onQueued: (label: string, x: number, y: number) => void;
  onFile: (tg: TargetRef) => void;
}) {
  const ui = useContext(UiCtx);
  const v = snap.view;
  const asText = useAsText();
  const looks = useMemo(() => partyStyles(v), [v]);
  const { you, cabinet, parties, factions, toks } = useMemo(() => layout(v), [v]);
  /** The hovered token's body, in the map's own layout pixels (UI scale undone). */
  const [hover, setHover] = useState<{
    key: string;
    left: number;
    right: number;
    top: number;
    bottom: number;
  } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  // The session caches odds per state (D-109), so every caller shares one preview per target.
  const oddsFor = (verb: string, tg: TargetRef): OddsPreview | null => ui.odds(verb, tg);

  const valid = useMemo(() => {
    if (!armed) return null;
    return new Set(targetsFor(v, armed).map(keyOf));
  }, [armed, v]);
  const offBoard = useMemo(() => {
    if (!armed) return [];
    const onMap = new Set(toks.map((x) => keyOf(x.ref)));
    return targetsFor(v, armed).filter((x) => !onMap.has(keyOf(x)) || !ON_BOARD.has(x.kind));
  }, [armed, v, toks]);

  const queuedOn = (tg: TargetRef): string[] =>
    v.verbs.queued
      .filter((x) => sameRef(x.target, tg))
      .map((x) => v.verbs.catalog.find((c) => c.id === x.verb)?.label ?? humanize(x.verb));
  const lastOn = (tg: TargetRef): string | null => {
    const r = [...v.verbs.recent].reverse().find((x) => x.target && sameRef(x.target, tg));
    return r
      ? `${v.verbs.catalog.find((c) => c.id === r.verb)?.label ?? humanize(r.verb)}: ${tf(`tier.${r.tier}`, humanize(r.tier))}`
      : null;
  };

  const play = (tg: TargetRef, at: { x: number; y: number }): void => {
    if (!armed) return;
    send({
      t: 'ApplyVerb',
      verb: armed.id as VerbId,
      actor: { kind: 'player' },
      target: tg,
      params: {},
    });
    onQueued(armed.label, at.x, at.y);
    onDisarm();
  };

  const tokEvents = (tok: Tok) => ({
    // Lower case: SVG elements ignore `tabIndex`, and then no key can reach them (D-146).
    tabindex: 0,
    role: 'button' as const,
    'aria-label': tok.kind === 'you' ? t('ui.you') : targetName(v, tok.ref),
    onMouseEnter: (e: MouseEvent) => {
      const el = box.current;
      if (!el) return;
      const g = e.currentTarget as SVGGElement;
      const body = g.querySelector('.party-disc, .faction-disc, .face-ring, .you-ring') ?? g;
      const b = el.getBoundingClientRect();
      const r = body.getBoundingClientRect();
      // getBoundingClientRect is in screen pixels; the card is placed in layout pixels, which
      // differ when the interface-size setting zooms the page.
      const k = b.width / Math.max(1, el.offsetWidth);
      setHover({
        key: tok.key,
        left: (r.left - b.left) / k,
        right: (r.right - b.left) / k,
        top: (r.top - b.top) / k,
        bottom: (r.bottom - b.top) / k,
      });
    },
    onMouseLeave: () => setHover((h) => (h?.key === tok.key ? null : h)),
    onClick: (e: MouseEvent) => {
      if (armed) {
        if (valid?.has(keyOf(tok.ref))) play(tok.ref, { x: e.clientX, y: e.clientY });
        return;
      }
      if (tok.kind === 'you') onFile(tok.ref);
      else ui.select(tok.ref);
    },
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      if (armed) onDisarm();
      else onFile(tok.ref);
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      e.stopPropagation();
      if (armed) {
        if (valid?.has(keyOf(tok.ref))) {
          const g = (e.currentTarget as SVGGElement).getBoundingClientRect();
          play(tok.ref, { x: g.left + g.width / 2, y: g.top });
        }
      } else onFile(tok.ref);
    },
  });

  const state = (tok: Tok): string => {
    const k = keyOf(tok.ref);
    const cls = [`tok tok-${tok.kind}`];
    if (hover?.key === tok.key) cls.push('hot');
    if (valid) cls.push(valid.has(k) ? 'can' : 'cannot');
    if (lens === 'moves' && queuedOn(tok.ref).length === 0 && !lastOn(tok.ref)) cls.push('quiet');
    return cls.join(' ');
  };

  const tokOf = (key: string): Tok | undefined => toks.find((x) => x.key === key);
  const youTok = tokOf('you');
  const govParties = parties.filter((p) => p.inGovernment);
  const power = v.coalitionDetail.power;
  const partner = (pid: string) => v.coalitionDetail.partners.find((x) => x.party === pid);

  // Place the card where it covers nothing it describes: above the token, else below, else
  // beside it; always inside the map. Runs before paint, so the card never shows misplaced.
  useLayoutEffect(() => {
    const c = cardRef.current;
    const el = box.current;
    if (!c || !el || !hover) return;
    const W = el.clientWidth;
    const H = el.clientHeight;
    const cw = c.offsetWidth;
    const ch = c.offsetHeight;
    const gap = 10;
    const m = 4;
    const cx = (hover.left + hover.right) / 2;
    const cy = (hover.top + hover.bottom) / 2;
    const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
    let left = clamp(cx - cw / 2, m, W - cw - m);
    let top: number;
    if (hover.top - gap - ch >= m) top = hover.top - gap - ch;
    else if (hover.bottom + gap + ch <= H - m) top = hover.bottom + gap;
    else {
      top = clamp(cy - ch / 2, m, H - ch - m);
      left =
        hover.right + gap + cw <= W - m ? hover.right + gap : clamp(hover.left - gap - cw, m, W);
    }
    c.style.left = `${Math.round(left)}px`;
    c.style.top = `${Math.round(top)}px`;
    c.style.visibility = 'visible';
  });

  // ------------------------------------------------------------------ the hover card
  const card = (() => {
    if (!hover) return null;
    const tok = tokOf(hover.key);
    if (!tok) return null;
    const odds = armed && valid?.has(keyOf(tok.ref)) ? oddsFor(armed.id, tok.ref) : null;
    const queued = queuedOn(tok.ref);
    const last = lastOn(tok.ref);
    let body;
    if (tok.kind === 'you' || tok.kind === 'actor') {
      const a = v.actors.find((x) => x.id === String(tok.ref.id));
      const party = v.parties.find((p) => p.id === a?.partyId);
      body = a && (
        <>
          <strong class="hc-name">{a.name}</strong>
          <span class="hc-sub">
            {a.office ? officeName(a.office) : tf(`role.${a.role}`, humanize(a.role))}
          </span>
          <span class="hc-row">
            {party && (
              <span>
                <PartyDot party={looks[party.id]} /> {party.name}
              </span>
            )}
          </span>
          {tok.kind === 'you' ? (
            <span class="hc-tag">{t('ui.you')}</span>
          ) : (
            <KnownPips level={a.observation} />
          )}
        </>
      );
    } else if (tok.kind === 'party') {
      const p = v.parties.find((x) => x.id === String(tok.ref.id));
      const pr = p && partner(p.id);
      body = p && (
        <>
          <strong class="hc-name">
            <PartyDot party={looks[p.id]} /> {p.name}
          </strong>
          <span class="hc-sub">
            {p.inGovernment ? t('ui.map.gov') : t('ui.map.opp')} · {tn('ui.seatCount', p.seats)}
          </span>
          <div class="hc-stats">
            <span>
              <em>{t('ui.map.power')}</em>
              {Math.round((power[p.id] ?? 0) * 100)}%
            </span>
            <span>
              <em>{t('ui.map.cohesion')}</em>
              {p.cohesion.shown === null ? '?' : Math.round(p.cohesion.shown)}
            </span>
            {pr && (
              <span>
                <em>{t('ui.map.trust')}</em>
                {t(`trust.band.${pr.trustBand}`)}
              </span>
            )}
          </div>
        </>
      );
    } else {
      const f = v.factions.find((x) => x.id === String(tok.ref.id));
      body = f && (
        <>
          <strong class="hc-name">{tf(`faction.${f.kind}`, f.name)}</strong>
          <span class="hc-sub">{tf(`faction.kind.${f.kind}`, humanize(f.kind))}</span>
          <div class="hc-stats">
            <span>
              <em>{t('ui.map.tension')}</em>
              {f.tension.shown === null
                ? '?'
                : `${Math.round(f.tension.shown)}${f.tension.band > 0 ? ` ± ${Math.round(f.tension.band)}` : ''}`}
            </span>
            {f.tension.shown !== null && (
              <span>
                <em>{t('ui.mood')}</em>
                {t(`ui.mood.${Math.max(0, Math.min(3, Math.floor(f.tension.shown / 25)))}`)}
              </span>
            )}
          </div>
        </>
      );
    }
    return (
      <div class="hovercard" ref={cardRef} role="status">
        {body}
        {queued.length > 0 && (
          <span class="hc-queued">
            {t('ui.map.queuedHere')} {queued.join(', ')}
          </span>
        )}
        {last && (
          <span class="hc-last">
            {t('ui.map.last')} {last}
          </span>
        )}
        {odds && <OddsBar p={odds} showWhy />}
        <span class="hc-hint">
          {armed
            ? valid?.has(keyOf(tok.ref))
              ? t('ui.map.hint.play').replace('{verb}', armed.label)
              : t('ui.map.hint.cannot')
            : tok.kind === 'you'
              ? t('ui.map.hint.you')
              : t('ui.map.hint.idle')}
        </span>
      </div>
    );
  })();

  // ------------------------------------------------------------------ links
  const links = toks
    .filter((x) => x.kind !== 'you' && youTok)
    .map((x) => {
      let cls = 'link';
      let w = 1.5;
      let col: string | undefined;
      if (x.kind === 'actor') {
        const a = v.actors.find((y) => y.id === String(x.ref.id));
        col = a?.partyId ? looks[a.partyId]?.colour : undefined;
        cls += ' link-cab';
      } else if (x.kind === 'party') {
        const p = v.parties.find((y) => y.id === String(x.ref.id));
        col = p ? looks[p.id]?.colour : undefined;
        w = lens === 'pressure' ? 1.5 : 1 + (p?.seats ?? 0) / 18;
        cls += p?.inGovernment ? ' link-gov' : ' link-opp';
      } else {
        const f = v.factions.find((y) => y.id === String(x.ref.id));
        const ten = f?.tension.shown ?? null;
        w = lens === 'pressure' && ten !== null ? 1 + ten / 12 : 1.5;
        cls += ' link-fac';
      }
      if (hover?.key === x.key) cls += ' hot';
      if (valid?.has(keyOf(x.ref))) cls += ' can';
      if (lens === 'moves' && queuedOn(x.ref).length > 0) cls += ' moved';
      return (
        <line
          key={`l-${x.key}`}
          class={cls}
          x1={CX}
          y1={CY}
          x2={x.x}
          y2={x.y}
          stroke={col}
          stroke-width={w}
        />
      );
    });

  // a band joining the government's parties
  const govToks = govParties.map((p) => tokOf(`party|${p.id}`)).filter((x): x is Tok => !!x);
  const govPath =
    govToks.length > 1
      ? govToks.map((g, i) => `${i === 0 ? 'M' : 'L'}${g.x.toFixed(1)} ${g.y.toFixed(1)}`).join(' ')
      : null;

  const badge = (tok: Tok) => {
    const n = queuedOn(tok.ref).length;
    if (n === 0) return null;
    const bx = tok.x + tok.r * 0.72;
    const by = tok.y - tok.r * 0.72;
    return (
      <g class="tok-badge" aria-hidden="true">
        <circle cx={bx} cy={by} r="9" />
        <text x={bx} y={by + 3.5} text-anchor="middle">
          {n}
        </text>
      </g>
    );
  };

  const filtered = offBoard.filter(
    (x) => q === '' || targetName(v, x).toLowerCase().includes(q.toLowerCase()),
  );

  return (
    <section
      class={`powermap lens-${lens}${armed ? ' armed' : ''}`}
      aria-label={t('ui.map.title')}
      ref={box}
      onContextMenu={(e) => {
        if (armed) {
          e.preventDefault();
          onDisarm();
        }
      }}
    >
      <div class="map-head">
        {!armed && !asText && (
          <div class="map-lenses" role="radiogroup" aria-label={t('ui.map.lens')}>
            <span class="ml-k">{t('ui.map.lens')}</span>
            {LENSES.map((l) => (
              <button
                key={l}
                role="radio"
                aria-checked={lens === l}
                class={lens === l ? 'on' : ''}
                onClick={() => onLens(l)}
                title={t(`ui.map.lens.${l}.hint`)}
              >
                {t(`ui.map.lens.${l}`)}
              </button>
            ))}
          </div>
        )}

        {lens === 'moves' &&
          !armed &&
          v.verbs.queued.length === 0 &&
          v.verbs.recent.length === 0 && (
            <p class="map-note" role="status">
              {t('ui.map.lens.moves.empty')}
            </p>
          )}
        {armed && (
          <div class="map-armed" role="status">
            <span class="ma-verb">{armed.label}</span>
            <span class="ma-text">{t('ui.map.armed')}</span>
            {offBoard.length > 0 && (
              <div class="ma-more">
                <span class="ml-k">{t('ui.map.alsoAt')}</span>
                {offBoard.length > 8 && (
                  <input
                    type="search"
                    class="search mini"
                    placeholder={t('ui.search')}
                    aria-label={t('ui.search')}
                    value={q}
                    onInput={(e) => setQ((e.target as HTMLInputElement).value)}
                  />
                )}
                <div class="ma-chips">
                  {filtered.slice(0, 40).map((x) => (
                    <button
                      key={keyOf(x)}
                      class="chip"
                      title={targetKind(v, x)}
                      onClick={(e) => play(x, { x: e.clientX, y: e.clientY })}
                      onMouseEnter={() => undefined}
                    >
                      {targetName(v, x)}
                      <span class="note"> · {targetKind(v, x)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button class="ma-cancel" onClick={onDisarm}>
              {t('ui.map.cancel')}
            </button>
          </div>
        )}
      </div>
      {asText ? (
        <MapText
          v={v}
          can={valid ? (tg) => valid.has(keyOf(tg)) : null}
          onPick={(tg, el) => {
            const r = el.getBoundingClientRect();
            if (armed) play(tg, { x: r.left + r.width / 2, y: r.top });
            else onFile(tg);
          }}
        />
      ) : (
        <>
          <svg class="map-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet">
            <defs>
              <radialGradient id="map-glow" cx="50%" cy="50%" r="50%">
                <stop offset="0" stop-color="var(--mood)" stop-opacity="0.16" />
                <stop offset="1" stop-color="var(--mood)" stop-opacity="0" />
              </radialGradient>
            </defs>
            <PartyPatterns styles={looks} size={TILE} />
            {/* the table */}
            <ellipse class="map-table" cx={CX} cy={CY} rx={455} ry={292} />
            <ellipse class="map-ring" cx={CX} cy={CY} rx={205} ry={128} />
            <ellipse cx={CX} cy={CY} rx={260} ry={170} fill="url(#map-glow)" />
            <text class="map-zone" x={CX} y={16} text-anchor="middle">
              {t('ui.map.zone.parties')}
            </text>
            <text class="map-zone" x={CX} y={H - 8} text-anchor="middle">
              {t('ui.map.zone.factions')}
            </text>
            {govPath && <path class="gov-band" d={govPath} />}
            <g class="links">{links}</g>

            {/* parties */}
            {parties.map((p) => {
              const tok = tokOf(`party|${p.id}`);
              if (!tok) return null;
              const look = looks[p.id] ?? NO_PARTY;
              const coh = p.cohesion.shown;
              return (
                <g key={tok.key} class={state(tok)} {...tokEvents(tok)}>
                  <circle class="tok-halo" cx={tok.x} cy={tok.y} r={tok.r + 7} />
                  <circle
                    class="party-disc patterned"
                    cx={tok.x}
                    cy={tok.y}
                    r={tok.r}
                    fill={look.colour}
                    style={patternVar(look, TILE)}
                  />
                  {lens === 'pressure' && coh !== null && (
                    <Ring x={tok.x} y={tok.y} r={tok.r + 4} f={coh / 100} cls="ring-val" />
                  )}
                  <text class="party-short" x={tok.x} y={tok.y + 2} text-anchor="middle">
                    {p.short}
                  </text>
                  <text class="party-seats" x={tok.x} y={tok.y + 15} text-anchor="middle">
                    {p.seats}
                  </text>
                  <text class="tok-label" x={tok.x} y={tok.y + tok.r + 16} text-anchor="middle">
                    {p.name}
                  </text>
                  {p.inGovernment && (
                    <text class="tok-tag" x={tok.x} y={tok.y + tok.r + 29} text-anchor="middle">
                      {t('ui.map.govShort')}
                    </text>
                  )}
                  {badge(tok)}
                </g>
              );
            })}

            {/* factions */}
            {factions.map((f) => {
              const tok = tokOf(`faction|${f.id}`);
              if (!tok) return null;
              const ten = f.tension.shown;
              const big = lens === 'pressure';
              return (
                <g key={tok.key} class={state(tok)} {...tokEvents(tok)}>
                  <circle class="tok-halo" cx={tok.x} cy={tok.y} r={tok.r + 9} />
                  <circle class="faction-disc" cx={tok.x} cy={tok.y} r={tok.r} />
                  <circle class="ring-track" cx={tok.x} cy={tok.y} r={tok.r + 4} />
                  {ten !== null && (
                    <Ring
                      x={tok.x}
                      y={tok.y}
                      r={tok.r + 4}
                      f={ten / 100}
                      cls={`ring-val${big ? ' big' : ''}`}
                    />
                  )}
                  {big ? (
                    <text class="faction-mark" x={tok.x} y={tok.y + 5} text-anchor="middle">
                      {ten === null ? '?' : Math.round(ten)}
                    </text>
                  ) : (
                    <CategoryGlyph
                      name={FACTION_GLYPH[f.kind] ?? 'influence'}
                      x={tok.x}
                      y={tok.y}
                      size={24}
                    />
                  )}
                  <text class="tok-label" x={tok.x} y={tok.y + tok.r + 20} text-anchor="middle">
                    {tf(`faction.${f.kind}`, f.name)}
                  </text>
                  {badge(tok)}
                </g>
              );
            })}

            {/* the cabinet */}
            {cabinet.map((a) => {
              const tok = tokOf(`actor|${a.id}`);
              if (!tok) return null;
              const look = a.partyId ? looks[a.partyId] : undefined;
              return (
                <g key={tok.key} class={state(tok)} {...tokEvents(tok)}>
                  <circle class="tok-halo" cx={tok.x} cy={tok.y} r={tok.r + 7} />
                  <Face a={a} x={tok.x} y={tok.y} r={tok.r} />
                  <circle
                    class={`face-ring${look ? ' patterned-ring' : ''}`}
                    cx={tok.x}
                    cy={tok.y}
                    r={tok.r - 1}
                    stroke={look?.colour}
                    style={look ? patternVar(look, TILE) : undefined}
                  />
                  <text
                    class="tok-label small"
                    x={tok.x}
                    y={tok.y + tok.r + 13}
                    text-anchor="middle"
                  >
                    {a.office
                      ? officeName(a.office).replace(/^Minister (of|for) (the )?/i, '')
                      : a.name}
                  </text>
                  {badge(tok)}
                </g>
              );
            })}

            {/* you */}
            {you && youTok && (
              <g class={state(youTok)} {...tokEvents(youTok)}>
                <circle class="tok-halo" cx={CX} cy={CY} r={youTok.r + 10} />
                <circle class="you-ring" cx={CX} cy={CY} r={youTok.r + 4} />
                <Face a={you} x={CX} y={CY} r={youTok.r} />
                <text class="you-label" x={CX} y={CY + youTok.r + 22} text-anchor="middle">
                  {t('ui.you')}
                </text>
              </g>
            )}
          </svg>
          {card}
        </>
      )}
    </section>
  );
}
