/**
 * The front of the game (D-119): the main menu, the prologue, How to Play, the save and load
 * dialogs, and the in-game pause menu. How to Play explains the interface and the turn, never the
 * hidden systems (section 1A); the Brief Guide is its first page.
 */
import { useEffect, useState } from 'preact/hooks';
import { GAME_TITLE } from '@mandate/core';
import logo from '../src-tauri/icons/128x128@2x.png';
import {
  canManualSave,
  deleteSave,
  isDamaged,
  latestSave,
  listSaves,
  MANUAL_SLOTS,
  type SaveMeta,
  type SavePolicy,
} from './saves';
import { BUILD_ID } from './build-id';
import { live } from './crash';
import { keyLabel } from './keys';
import { log } from './log';
import { t } from './session';
import { useKeys } from './settings';
import { device } from './storage';
import { closeWindow, isDesktop } from './tauri';
import { tf } from './ui';

/** Fill `{name}` placeholders in a string. */
export function fill(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** Where a save stands in its run, in words. */
function saveWhere(m: SaveMeta): string {
  return fill(t('ui.saves.where'), {
    nation: m.nation,
    term: m.term,
    cycle: m.cycle,
    phase: t(`phase.${m.phase}`),
  });
}

function saveWhen(m: SaveMeta): string {
  return fill(t('ui.saves.when'), {
    tier: t(`ui.newgame.tier.${m.tier}`),
    date: new Date(m.savedAt).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
  });
}

// ---------------------------------------------------------------------------------------------
// Quit (desktop only)
// ---------------------------------------------------------------------------------------------

/** How long closing waits for saves still being written (the shell waits as long, main.rs). */
const CLOSE_WAIT_MS = 2000;

/** Close the window, once everything asked for has been stored. */
export function quitGame(): void {
  const late = new Promise((done) => setTimeout(done, CLOSE_WAIT_MS));
  const stored = Promise.all([device().settled(), log.flush(), live.events?.flush()]);
  void Promise.race([stored, late]).then(closeWindow);
}

/** Shown in place of the game when another copy of it has the files. */
export function AlreadyRunning() {
  return (
    <div class="menu-screen" role="main">
      <div class="menu-sky" aria-hidden="true" />
      <ChamberBackdrop />
      <div class="menu-col">
        <div class="menu-brand">
          <img class="menu-logo" src={logo} alt="" />
          <h1>{GAME_TITLE}</h1>
          <p class="menu-tagline" role="alert">
            {t('ui.menu.alreadyRunning')}
          </p>
        </div>
        <nav class="menu-list" aria-label={GAME_TITLE}>
          <button class="menu-item primary" onClick={quitGame} autoFocus>
            <span class="mi-main">{t('ui.menu.quit')}</span>
          </button>
        </nav>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Main menu
// ---------------------------------------------------------------------------------------------

/** Seat colours for the backdrop: the HUD's mood tokens, in blocs (decorative only). */
const SEAT_TONES = [
  'var(--red)',
  'var(--amber)',
  'var(--line-2)',
  'var(--teal)',
  'var(--blue)',
  'var(--violet)',
];

/** A chamber of seats, the backdrop of the main menu (static, decorative, cheap to draw). */
function ChamberBackdrop() {
  const seats: { x: number; y: number; c: string }[] = [];
  for (let row = 0; row < 7; row++) {
    const r = 46 + row * 9;
    const n = Math.round((Math.PI * r) / 8.5);
    for (let i = 0; i < n; i++) {
      const a = Math.PI - (Math.PI * (i + 0.5)) / n;
      const share = (i + 0.5) / n;
      seats.push({
        x: Math.cos(a) * r,
        y: -Math.sin(a) * r,
        c: SEAT_TONES[Math.min(SEAT_TONES.length - 1, Math.floor(share * SEAT_TONES.length))] ?? '',
      });
    }
  }
  return (
    <svg class="menu-chamber" viewBox="-110 -112 220 122" aria-hidden="true">
      {seats.map((p, i) => (
        <rect key={i} x={p.x - 2.6} y={p.y - 2.6} width="5.2" height="5.2" fill={p.c} />
      ))}
      <rect x="-14" y="-6" width="28" height="8" fill="var(--panel-3)" />
      <rect x="-4" y="-14" width="8" height="8" fill="var(--amber)" />
    </svg>
  );
}

export function MainMenu({
  busy,
  onContinue,
  onNew,
  onLoad,
  onHowTo,
  onPrologue,
  onSettings,
}: {
  busy: boolean;
  onContinue: (m: SaveMeta) => void;
  onNew: () => void;
  onLoad: () => void;
  onHowTo: () => void;
  onPrologue: () => void;
  onSettings: () => void;
}) {
  const saves = listSaves();
  const last = latestSave();
  return (
    <div class="menu-screen" role="main">
      <div class="menu-sky" aria-hidden="true" />
      <ChamberBackdrop />
      <div class="menu-col">
        <div class="menu-brand">
          <img class="menu-logo" src={logo} alt="" />
          <h1>{GAME_TITLE}</h1>
          <p class="menu-tagline">{t('ui.menu.tagline')}</p>
        </div>
        <nav class="menu-list" aria-label={GAME_TITLE}>
          {last && (
            <button
              class="menu-item primary"
              onClick={() => onContinue(last)}
              disabled={busy}
              autoFocus
            >
              <span class="mi-main">{t('ui.menu.continue')}</span>
              <span class="mi-sub">
                {fill(t('ui.menu.continue.hint'), {
                  nation: last.nation,
                  term: last.term,
                  cycle: last.cycle,
                  phase: t(`phase.${last.phase}`),
                  tier: t(`ui.newgame.tier.${last.tier}`),
                })}
              </span>
            </button>
          )}
          <button
            class={`menu-item${last ? '' : ' primary'}`}
            onClick={onNew}
            disabled={busy}
            autoFocus={!last}
          >
            <span class="mi-main">{t('ui.menu.new')}</span>
          </button>
          <button class="menu-item" onClick={onLoad} disabled={busy || saves.length === 0}>
            <span class="mi-main">{t('ui.menu.load')}</span>
          </button>
          <button class="menu-item" onClick={onHowTo} disabled={busy}>
            <span class="mi-main">{t('ui.menu.howto')}</span>
          </button>
          <button class="menu-item" onClick={onPrologue} disabled={busy}>
            <span class="mi-main">{t('ui.menu.prologue')}</span>
          </button>
          <button class="menu-item" onClick={onSettings} disabled={busy}>
            <span class="mi-main">{t('ui.menu.settings')}</span>
          </button>
          {isDesktop() && (
            <button class="menu-item" onClick={quitGame}>
              <span class="mi-main">{t('ui.menu.quit')}</span>
            </button>
          )}
        </nav>
        {busy && <p class="menu-busy">{t('ui.menu.loading')}</p>}
        <p class="build-id">{fill(t('ui.build'), { id: BUILD_ID })}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Prologue
// ---------------------------------------------------------------------------------------------

const PROLOGUE_PAGES = 6;

export function Prologue({
  nation,
  tier,
  onDone,
  doneLabel,
}: {
  nation: string;
  tier: string;
  onDone: () => void;
  doneLabel?: string;
}) {
  const [page, setPage] = useState(1);
  const last = page >= PROLOGUE_PAGES;
  const next = (): void => (last ? onDone() : setPage((p) => p + 1));
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDone();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPage((p) => Math.max(1, p - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const key = `prologue.${page}`;
  const text = fill(tf(`${key}.${tier}`, t(key)), { nation });
  return (
    <div class="prologue" role="main" onClick={next}>
      <div class="prologue-frame" onClick={(e) => e.stopPropagation()}>
        <p class="prologue-head">{fill(t('ui.prologue.title'), { nation })}</p>
        <p class="prologue-text" key={page}>
          {text}
        </p>
        <div class="prologue-foot">
          <span class="prologue-dots" aria-hidden="true">
            {Array.from({ length: PROLOGUE_PAGES }, (_, i) => (
              <span key={i} class={i < page ? 'on' : ''} />
            ))}
          </span>
          {!last && (
            <button class="ghost" onClick={onDone}>
              {t('ui.prologue.skip')}
            </button>
          )}
          <button class="primary" onClick={next} autoFocus>
            {last ? (doneLabel ?? t('ui.prologue.begin')) : t('ui.prologue.next')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// How to play
// ---------------------------------------------------------------------------------------------

const HOWTO_PAGES = [
  'brief',
  'turn',
  'map',
  'hand',
  'res',
  'rooms',
  'info',
  'end',
  'saves',
  'keys',
];
const ROOM_KEYS = ['room1', 'room2', 'room3', 'room4', 'room5', 'room6'] as const;
const PHASES = ['Briefing', 'Agenda', 'Negotiation', 'Resolution', 'Aftermath'];

function HowToBody({ page }: { page: string }) {
  const keys = useKeys();
  switch (page) {
    case 'brief':
      return <p class="howto-lede">{t('guide.brief')}</p>;
    case 'turn':
      return (
        <>
          <p>{fill(t('howto.turn.body'), { key: keyLabel(keys.endPhase) })}</p>
          <ol class="howto-phases">
            {PHASES.map((ph) => (
              <li key={ph}>
                <b>{t(`phase.${ph}`)}</b>
                <span>{tf(`phase.${ph}.now`, '')}</span>
              </li>
            ))}
          </ol>
        </>
      );
    case 'keys':
      return (
        <dl class="howto-keys">
          {(
            [
              [keyLabel(keys.endPhase), 'howto.keys.space'],
              [ROOM_KEYS.map((a) => keyLabel(keys[a])).join(' '), 'howto.keys.rooms'],
              [keyLabel(keys.inbox), 'howto.keys.inbox'],
              [t('ui.key.esc'), 'howto.keys.esc'],
              [t('howto.keys.leftClick'), 'howto.keys.click'],
              [t('howto.keys.rightClick'), 'howto.keys.right'],
            ] as const
          ).map(([k, d]) => (
            <div key={d}>
              <dt>
                <kbd>{k}</kbd>
              </dt>
              <dd>{t(d)}</dd>
            </div>
          ))}
        </dl>
      );
    default:
      return <p>{t(`howto.${page}.body`)}</p>;
  }
}

export function HowToPlay({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const page = HOWTO_PAGES[i] ?? 'brief';
  const last = i === HOWTO_PAGES.length - 1;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      } else if (e.key === 'ArrowRight') setI((n) => Math.min(HOWTO_PAGES.length - 1, n + 1));
      else if (e.key === 'ArrowLeft') setI((n) => Math.max(0, n - 1));
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [onClose]);
  return (
    <div class="overlay menu-overlay" role="dialog" aria-modal="true" aria-labelledby="howto-h">
      <div class="overlay-card howto-card">
        <header class="howto-top">
          <h2 id="howto-h">{t('howto.title')}</h2>
          <button class="close" onClick={onClose} aria-label={t('ui.close')} title="Esc">
            ✕
          </button>
        </header>
        <div class="howto-layout">
          <nav class="howto-toc" aria-label={t('howto.title')}>
            {HOWTO_PAGES.map((p, n) => (
              <button key={p} aria-current={n === i ? 'page' : undefined} onClick={() => setI(n)}>
                {t(`howto.${p}.title`)}
              </button>
            ))}
          </nav>
          <article class="howto-page" key={page}>
            <h3>{t(`howto.${page}.title`)}</h3>
            <HowToBody page={page} />
          </article>
        </div>
        <footer class="howto-foot">
          <span class="note">{fill(t('howto.page'), { n: i + 1, total: HOWTO_PAGES.length })}</span>
          <button onClick={() => setI((n) => Math.max(0, n - 1))} disabled={i === 0}>
            {t('howto.prev')}
          </button>
          <button class="primary" onClick={() => (last ? onClose() : setI(i + 1))} autoFocus>
            {last ? t('howto.done') : t('howto.next')}
          </button>
        </footer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Save and load
// ---------------------------------------------------------------------------------------------

function SaveRow({
  meta,
  title,
  action,
  onAction,
  onDelete,
  disabled,
  confirmFirst,
}: {
  meta: SaveMeta | null;
  title: string;
  action: string;
  onAction: () => void;
  onDelete?: () => void;
  disabled?: boolean;
  /** Ask before acting (overwriting a slot). */
  confirmFirst?: boolean;
}) {
  const [confirm, setConfirm] = useState<'action' | 'delete' | null>(null);
  return (
    <li class={`save-row${meta ? '' : ' empty'}`}>
      <div class="save-info">
        <span class="save-title">{title}</span>
        {meta ? (
          <>
            <span class="save-where">{saveWhere(meta)}</span>
            <span class="save-when">{saveWhen(meta)}</span>
            {isDamaged(meta) && <span class="save-when">{t('ui.saves.damaged')}</span>}
          </>
        ) : (
          <span class="save-where">{t('ui.saves.empty')}</span>
        )}
      </div>
      {confirm ? (
        <div class="save-confirm">
          <span>
            {confirm === 'delete'
              ? t('ui.saves.delete.confirm')
              : fill(t('ui.saves.overwrite.confirm'), { n: meta?.slot ?? 0 })}
          </span>
          <button
            class="primary"
            onClick={() => {
              setConfirm(null);
              if (confirm === 'delete') onDelete?.();
              else onAction();
            }}
          >
            {confirm === 'delete' ? t('ui.saves.delete') : t('ui.saves.overwrite')}
          </button>
          <button onClick={() => setConfirm(null)}>{t('ui.pause.exit.no')}</button>
        </div>
      ) : (
        <div class="save-actions">
          <button
            class="primary"
            disabled={disabled}
            onClick={() => (confirmFirst ? setConfirm('action') : onAction())}
          >
            {action}
          </button>
          {meta && onDelete && (
            <button onClick={() => setConfirm('delete')} aria-label={t('ui.saves.delete')}>
              {t('ui.saves.delete')}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * The save list. In `save` mode it shows the manual slots (empty ones included); in `load` mode it
 * shows every save, manual first, then the autosaves.
 */
export function SavesDialog({
  mode,
  busy,
  onSave,
  onLoad,
  onClose,
}: {
  mode: 'save' | 'load';
  busy?: boolean;
  onSave?: (slot: number) => void;
  onLoad?: (m: SaveMeta) => void;
  onClose: () => void;
}) {
  const [saves, setSaves] = useState(() => listSaves());
  const refresh = (): void => setSaves(listSaves());
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [onClose]);
  const manual = new Map(saves.filter((m) => m.kind === 'manual').map((m) => [m.slot, m]));
  const autos = saves.filter((m) => m.kind === 'auto');
  const remove = (m: SaveMeta): void => {
    void deleteSave(m.id)
      .catch((e: unknown) => device().report(e))
      .finally(refresh);
  };
  return (
    <div class="overlay menu-overlay" role="dialog" aria-modal="true" aria-labelledby="saves-h">
      <div class="overlay-card saves-card">
        <header class="howto-top">
          <h2 id="saves-h">{t(`ui.saves.title.${mode}`)}</h2>
          <button class="close" onClick={onClose} aria-label={t('ui.close')} title="Esc">
            ✕
          </button>
        </header>
        {mode === 'load' && saves.length === 0 && <p class="note">{t('ui.saves.none')}</p>}
        {(mode === 'save' || manual.size > 0) && (
          <>
            <h3 class="saves-sub">{t('ui.saves.manual')}</h3>
            <ul class="save-list">
              {Array.from({ length: MANUAL_SLOTS }, (_, i) => i + 1)
                .filter((n) => mode === 'save' || manual.has(n))
                .map((n) => {
                  const m = manual.get(n) ?? null;
                  return mode === 'save' ? (
                    <SaveRow
                      key={`${n}:${m?.savedAt ?? 0}`}
                      meta={m}
                      title={fill(t('ui.saves.slot'), { n })}
                      action={m ? t('ui.saves.overwrite') : t('ui.saves.saveHere')}
                      disabled={busy}
                      confirmFirst={m !== null}
                      onAction={() => onSave?.(n)}
                      onDelete={() => m && remove(m)}
                    />
                  ) : (
                    m && (
                      <SaveRow
                        key={m.id}
                        meta={m}
                        title={fill(t('ui.saves.slot'), { n })}
                        action={t('ui.saves.loadThis')}
                        disabled={busy}
                        onAction={() => onLoad?.(m)}
                        onDelete={() => remove(m)}
                      />
                    )
                  );
                })}
            </ul>
          </>
        )}
        {mode === 'load' && autos.length > 0 && (
          <>
            <h3 class="saves-sub">{t('ui.saves.auto')}</h3>
            <ul class="save-list">
              {autos.map((m) => (
                <SaveRow
                  key={m.id}
                  meta={m}
                  title={t('ui.saves.autosaved')}
                  action={t('ui.saves.loadThis')}
                  disabled={busy}
                  onAction={() => onLoad?.(m)}
                  onDelete={() => remove(m)}
                />
              ))}
            </ul>
          </>
        )}
        {busy && <p class="note">{t('ui.menu.loading')}</p>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Pause menu (in game)
// ---------------------------------------------------------------------------------------------

export function PauseMenu({
  policy,
  onResume,
  onSave,
  onLoad,
  onHowTo,
  onSettings,
  onExit,
}: {
  policy: SavePolicy;
  onResume: () => void;
  onSave: () => void;
  onLoad: () => void;
  onHowTo: () => void;
  onSettings: () => void;
  onExit: () => void;
}) {
  const [confirmExit, setConfirmExit] = useState(false);
  const manual = canManualSave(policy);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (confirmExit) setConfirmExit(false);
        else onResume();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [confirmExit, onResume]);
  return (
    <div class="overlay menu-overlay" role="dialog" aria-modal="true" aria-labelledby="pause-h">
      <div class="overlay-card pause-card">
        <h2 id="pause-h">{t('ui.pause.title')}</h2>
        {confirmExit ? (
          <div class="pause-confirm">
            <p>{manual ? t('ui.pause.exit.confirm') : t('ui.pause.exit.confirmAuto')}</p>
            <div class="pause-row">
              <button class="primary" onClick={onExit}>
                {t('ui.pause.exit.yes')}
              </button>
              <button onClick={() => setConfirmExit(false)} autoFocus>
                {t('ui.pause.exit.no')}
              </button>
            </div>
          </div>
        ) : (
          <nav class="menu-list compact">
            <button class="menu-item primary" onClick={onResume} autoFocus>
              <span class="mi-main">{t('ui.pause.resume')}</span>
            </button>
            <button class="menu-item" onClick={onSave} disabled={!manual}>
              <span class="mi-main">{t('ui.pause.save')}</span>
              {!manual && <span class="mi-sub">{t('ui.pause.save.off')}</span>}
            </button>
            <button class="menu-item" onClick={onLoad} disabled={listSaves().length === 0}>
              <span class="mi-main">{t('ui.menu.load')}</span>
            </button>
            <button class="menu-item" onClick={onHowTo}>
              <span class="mi-main">{t('ui.menu.howto')}</span>
            </button>
            <button class="menu-item" onClick={onSettings}>
              <span class="mi-main">{t('ui.menu.settings')}</span>
            </button>
            <button class="menu-item" onClick={() => setConfirmExit(true)}>
              <span class="mi-main">{t('ui.pause.exit')}</span>
            </button>
          </nav>
        )}
        <p class="pause-policy note">{t(`ui.pause.policy.${policy}`)}</p>
      </div>
    </div>
  );
}
