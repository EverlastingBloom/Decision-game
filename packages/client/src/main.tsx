/**
 * Mandate client: the game screen (section 18). A thin skin over core: reads FoggedView, sends
 * Commands. A top bar (where you are, the phase, your resources, advance), a rail of scenes
 * (Desk, Briefing, Parliament, Negotiation, Law workshop, Actions), the active scene, and an
 * inbox (decisions, the papers). The post-mortem takes over the screen when the run ends.
 */
import { render, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  computeDeterminismProbe,
  engineProbeHash,
  GAME_TITLE,
  type Command,
  type CommandError,
  type TargetRef,
} from '@mandate/core';
import { AdviceMemos, FrontPage, MetricGrid, Rumors } from './briefing';
import { Chamber, CoalitionStanding, LastVote, Motions, PartyRoster } from './chamber';
import { TalksPanel } from './coalition';
import { UiCtx, type UiActions } from './context';
import { ActionTray, TargetDrawer } from './drawer';
import { PixelIcon } from './icons';
import { LawPanel } from './law';
import { CabinetScene, FactionMoods } from './people';
import { IntelScene } from './intel';
import { NotebookScene } from './notebook';
import { PressRoom } from './press';
import { content, GameSession, t, type SessionSnapshot } from './session';
import { SettingsDialog, useSettings } from './settings';
import { DecisionsPanel, NewsPanel, PlanBoard } from './slice';
import { InspectorPanel } from './inspector';
import { NewGameScreen, type RunChoice } from './newgame';
import { PostMortemScreen } from './postmortem';
import { forgetKnowledge, loadKnowledge, saveKnowledge } from './storage';
import { Delta, Sparkline, tf } from './ui';
import { VerbLog, VerbPanel } from './verbs';
import { installDesktopFeel } from './desktop';
import { installGameScrollbars } from './scrollbars';
import { ActionWheel, wheelHasActions } from './wheel';
import { clampCentre } from './wheel-geom';
import './style.css';

const GUIDE_KEY = 'mandate.guideDismissed';
const PHASES = ['Briefing', 'Agenda', 'Negotiation', 'Resolution', 'Aftermath'] as const;
const SCENES = [
  'desk',
  'briefing',
  'intel',
  'press',
  'parliament',
  'cabinet',
  'negotiation',
  'laws',
  'actions',
  'notebook',
] as const;
/** Hotkey for a scene: 1 to 9, then 0 for the tenth. */
const hotkey = (i: number): string => String((i + 1) % 10);
type Scene = (typeof SCENES)[number];
/** Phases in which talks can open (a public rule of the chamber, shown so clicks never bounce). */
const TALK_PHASES = ['Agenda', 'Negotiation'];
/** How long an error note stays up, in milliseconds. */
const TOAST_MS = 6000;
/** How long the "queued" note floats up from the wheel, in milliseconds. */
const FLOAT_MS = 1100;

/**
 * Where the current mouse click happened (D-088). Set in the capture phase and cleared once the
 * click has been handled, so `select` can tell a mouse click (open the wheel there) from a key
 * press on the same button (open the file, as before).
 */
let lastClick: { x: number; y: number } | null = null;
window.addEventListener(
  'click',
  (e) => {
    lastClick = e.detail > 0 ? { x: e.clientX, y: e.clientY } : null;
    setTimeout(() => {
      lastClick = null;
    }, 0);
  },
  { capture: true },
);

/** Page CSS pixels per screen pixel under the interface-size setting (CSS zoom on the root). */
function pageZoom(): number {
  const z = parseFloat(getComputedStyle(document.documentElement).zoom || '1');
  return Number.isFinite(z) && z > 0 ? z : 1;
}

/** A readable sentence for a refused command; phase rules get one line per command. */
function errorText(cmd: Command, e: CommandError): string {
  if (e.code === 'WrongPhase')
    return tf(`error.WrongPhase.${cmd.t}`, tf('error.WrongPhase', e.message));
  return tf(`error.${e.code}`, e.message);
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
function writeFlag(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    /* storage unavailable: the setting lasts for this session only */
  }
}

// ---------------------------------------------------------------------------------------------
// The HUD shell (D-092): a stage that is always there (the chamber), a ribbon on top, a dock at
// the bottom, event cards on the right, and every other scene as a window over the stage.
// ---------------------------------------------------------------------------------------------

function HudTop({
  snap,
  feedCount,
  onFeed,
  onGuide,
  onSettings,
}: {
  snap: SessionSnapshot;
  feedCount: number;
  onFeed: () => void;
  onGuide: () => void;
  onSettings: () => void;
}) {
  const v = snap.view;
  const p = v.player;
  const at = PHASES.indexOf(v.phase as (typeof PHASES)[number]);
  return (
    <header class="hud-top" aria-label={t('ui.status')}>
      <div class="hud-brand">
        <h1>{GAME_TITLE}</h1>
        <span class="where">
          {v.nation.name} · {t('ui.term')} {v.term} · {t('ui.cycle')} {v.cycleInTerm} ·{' '}
          {t(`phase.${v.phase}`)}
        </span>
      </div>
      <ol class="phase-track" aria-label={t(`phase.${v.phase}`)}>
        {PHASES.map((ph, i) => (
          <li key={ph} class={i === at ? 'now' : i < at ? 'done' : ''}>
            <span class="node" aria-hidden="true" />
            <span class="ph">{t(`phase.${ph}`)}</span>
          </li>
        ))}
      </ol>
      <div class="hud-res">
        <div class="res" title={`${t('ui.attention')} ${p.attention}/${p.attentionMax}`}>
          <span class="lbl">{t('ui.attention')}</span>
          <div
            class="pips"
            aria-label={`${t('ui.attention')} ${p.attention} ${t('ui.of')} ${p.attentionMax}`}
          >
            {Array.from({ length: p.attentionMax }, (_, i) => (
              <span key={i} class={`pip${i < p.attention ? ' full' : ''}`} />
            ))}
          </div>
        </div>
        {(['public', 'elite'] as const).map((k) => (
          <div class="res" key={k}>
            <span class="lbl">{t(`ui.capital.${k}`)}</span>
            <div class={`meter ${k}`}>
              <span
                style={{ width: `${(100 * p.capitals[k]) / Math.max(1, p.capitalCaps[k])}%` }}
              />
            </div>
            <span class="val">
              {Math.round(p.capitals[k])}/{p.capitalCaps[k]}
            </span>
          </div>
        ))}
      </div>
      <div class="hud-actions">
        <ActionTray snap={snap} />
        <button class="feed-toggle" onClick={onFeed} aria-label={t('ui.inbox')}>
          {t('ui.inbox')}
          {feedCount > 0 && <span class="badge">{feedCount}</span>}
        </button>
        <button onClick={onGuide}>{t('ui.guide')}</button>
        <button onClick={onSettings} title={t('ui.settings')} aria-label={t('ui.settings')}>
          ⚙
        </button>
      </div>
    </header>
  );
}

function Dock({
  snap,
  scene,
  onScene,
  onAdvance,
}: {
  snap: SessionSnapshot;
  scene: Scene;
  onScene: (s: Scene) => void;
  onAdvance: () => void;
}) {
  const v = snap.view;
  const pending = v.pendingDecisions.length;
  const at = PHASES.indexOf(v.phase as (typeof PHASES)[number]);
  const next = at >= 0 ? PHASES[(at + 1) % PHASES.length] : undefined;
  return (
    <footer class="dock-bar">
      <nav class="dock" aria-label={t('ui.desk.where')}>
        {SCENES.map((s, i) => (
          <button
            key={s}
            class="dock-btn"
            aria-current={scene === s ? 'page' : undefined}
            onClick={() => onScene(scene === s && s !== 'desk' ? 'desk' : s)}
            title={`${t(`ui.scene.${s}`)} (${hotkey(i)})${s === 'desk' ? '' : ` · ${t(`ui.go.${s}`)}`}`}
            aria-keyshortcuts={hotkey(i)}
          >
            <PixelIcon name={s} />
            <span class="dock-lbl">{t(`ui.scene.${s}`)}</span>
            <span class="dock-key" aria-hidden="true">
              {hotkey(i)}
            </span>
            {s === 'desk' && pending > 0 && <span class="badge">{pending}</span>}
          </button>
        ))}
      </nav>
      <button
        class="end-phase"
        onClick={onAdvance}
        disabled={v.phase === 'GameOver'}
        title={`${t('ui.advance')} (${t('ui.advance.hint')})`}
      >
        <span class="ep-main">{t('ui.advance')}</span>
        {next && <span class="ep-next">{`→ ${t(`phase.${next}`)}`}</span>}
        <kbd>{t('ui.key.space')}</kbd>
      </button>
    </footer>
  );
}

// ---------------------------------------------------------------------------------------------
// The stage: the chamber, always in view, with a few readouts around it
// ---------------------------------------------------------------------------------------------

const GLANCE = ['society.approval', 'society.stability', 'econ.gdpGrowth', 'econ.unemployment'];

function Stage({ snap, dim }: { snap: SessionSnapshot; dim: boolean }) {
  const v = snap.view;
  const tele = v.nation.telemetry;
  const untilElection = v.legislature.nextElectionTick - v.tick;
  return (
    <div class={`stage${dim ? ' dim' : ''}`} aria-hidden={dim ? 'true' : undefined}>
      <div class="stage-sky" aria-hidden="true" />
      <div class="stage-floor" aria-hidden="true" />
      <section class="stage-chamber" aria-label={t('ui.chamber')}>
        <p class="stage-title">{t('ui.chamber')}</p>
        <Chamber snap={snap} />
      </section>
      <aside class="stage-gauges" aria-label={t('ui.desk.glance')}>
        {GLANCE.map((k) => {
          const m = tele[k];
          if (!m) return null;
          return (
            <div class="gauge" key={k}>
              <div class="k">{t(`metric.${k}`)}</div>
              <div class="v">
                {m.shown === null ? '?' : Math.round(m.shown * 10) / 10}
                <span class="unit">{tf(`metric.${k}.unit`, '')}</span>
                <Delta series={m.series} />
              </div>
              <Sparkline series={m.series} label={t(`metric.${k}`)} />
            </div>
          );
        })}
        <div class="gauge election">
          <div class="k">{t('ui.desk.election')}</div>
          <div class="v small">
            {untilElection > 0
              ? t('ui.inCycles').replace('{n}', String(untilElection))
              : t('ui.vote.now')}
          </div>
        </div>
      </aside>
    </div>
  );
}

/** A scene as a framed window over the stage. */
function SceneWindow({
  scene,
  onClose,
  children,
}: {
  scene: Scene;
  onClose: () => void;
  children: ComponentChildren;
}) {
  return (
    <section class="window" aria-label={t(`ui.scene.${scene}`)} key={scene}>
      <header class="window-head">
        <PixelIcon name={scene} />
        <h2>{t(`ui.scene.${scene}`)}</h2>
        <button
          class="close"
          onClick={onClose}
          aria-label={t('ui.close')}
          title={`${t('ui.close')} (Esc)`}
        >
          ✕
        </button>
      </header>
      <div class="window-body scene">{children}</div>
    </section>
  );
}

function SceneView({
  scene,
  snap,
  send,
}: {
  scene: Scene;
  snap: SessionSnapshot;
  send: (c: Command) => void;
}) {
  switch (scene) {
    case 'desk':
      return null;
    case 'briefing':
      return (
        <>
          <div class="scene-head">
            <h2>{t('ui.scene.briefing')}</h2>
            <p>{t('ui.brief.hint')}</p>
          </div>
          <MetricGrid v={snap.view} group="econ" />
          <MetricGrid v={snap.view} group="society" />
          <FactionMoods snap={snap} />
          <div class="two-col">
            <FrontPage snap={snap} />
            <div class="stack">
              <AdviceMemos snap={snap} />
              <Rumors snap={snap} />
            </div>
          </div>
        </>
      );
    case 'cabinet':
      return <CabinetScene snap={snap} />;
    case 'intel':
      return <IntelScene snap={snap} send={send} />;
    case 'press':
      return <PressRoom snap={snap} send={send} />;
    case 'notebook':
      return <NotebookScene snap={snap} send={send} />;
    case 'parliament':
      return (
        <>
          <div class="scene-head">
            <h2>{t('ui.scene.parliament')}</h2>
            <p>{t(`constitution.${snap.view.legislature.constitutionId}`)}</p>
          </div>
          <div class="two-col">
            <Motions snap={snap} />
            <LastVote snap={snap} />
          </div>
          <PartyRoster snap={snap} />
        </>
      );
    case 'negotiation':
      return (
        <>
          <div class="scene-head">
            <h2>{t('ui.scene.negotiation')}</h2>
            <p>{t('ui.talks.hint')}</p>
          </div>
          {!TALK_PHASES.includes(snap.view.phase) &&
            !snap.view.negotiations.some((n) => n.status === 'open') && (
              <p class="notice">
                {t('ui.talks.closedNow').replace('{phase}', t(`phase.${snap.view.phase}`))}
              </p>
            )}
          <div class="two-col wide-left">
            <div class="stack">
              <TalksPanel snap={snap} send={send} />
            </div>
            <CoalitionStanding snap={snap} />
          </div>
        </>
      );
    case 'laws':
      return (
        <>
          <div class="scene-head">
            <h2>{t('ui.scene.laws')}</h2>
            <p>{t('ui.law.hint')}</p>
          </div>
          <LawPanel snap={snap} send={send} />
        </>
      );
    case 'actions':
      return (
        <>
          <div class="scene-head">
            <h2>{t('ui.scene.actions')}</h2>
            <p>{t('ui.act.hint')}</p>
          </div>
          <VerbPanel snap={snap} send={send} />
          <div class="two-col">
            <div class="stack">
              <VerbLog snap={snap} />
            </div>
            <PlanBoard snap={snap} send={send} />
          </div>
        </>
      );
  }
}

// ---------------------------------------------------------------------------------------------
// Inbox, overlays, build info
// ---------------------------------------------------------------------------------------------

function Build() {
  const probe = useMemo(() => computeDeterminismProbe().probeHash, []);
  const engine = useMemo(() => engineProbeHash(content, 42, 10), []);
  return (
    <details class="build">
      <summary>{t('ui.about')}</summary>
      <p class="note">
        probe <code data-testid="probe-hash">{probe}</code>
        <br />
        engine <code data-testid="engine-hash">{engine}</code>
        <br />
        content <code data-testid="content-hash">{content.contentHash}</code>
      </p>
    </details>
  );
}

function BriefGuide({ onClose }: { onClose: () => void }) {
  return (
    <div class="guide" role="dialog" aria-modal="true" aria-labelledby="guide-title">
      <div class="guide-card">
        <h2 id="guide-title">{t('game.title')}</h2>
        <p>{t('guide.brief')}</p>
        <button class="primary" onClick={onClose} autoFocus>
          OK
        </button>
      </div>
    </div>
  );
}

function Game({ session, onNewRun }: { session: GameSession; onNewRun: () => void }) {
  const [snap, setSnap] = useState<SessionSnapshot>(() => session.snapshot());
  const [scene, setScene] = useState<Scene>('desk');
  const [guide, setGuide] = useState(() => !readFlag(GUIDE_KEY));
  const [settings, setSettings] = useSettings();
  const [showSettings, setShowSettings] = useState(false);
  const [target, setTarget] = useState<TargetRef | null>(null);
  const [feedOpen, setFeedOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  const [wheel, setWheel] = useState<{ target: TargetRef; at: { x: number; y: number } } | null>(
    null,
  );
  const [floater, setFloater] = useState<{ text: string; x: number; y: number; n: number } | null>(
    null,
  );
  // M9: the dev-only Dossier Inspector (F9).
  const [inspector, setInspector] = useState(false);
  const toastN = useRef(0);

  const take = (cmd: Command, next: SessionSnapshot): void => {
    setSnap(next);
    if (next.lastErrors.length > 0) {
      toastN.current += 1;
      setToast({
        text: next.lastErrors.map((e) => errorText(cmd, e)).join(' '),
        n: toastN.current,
      });
    } else setToast(null);
  };
  const send = (c: Command): void => take(c, session.send(c));
  const advance = (): void => take({ t: 'AdvancePhase' }, session.send({ t: 'AdvancePhase' }));

  useEffect(() => {
    if (!floater) return;
    const id = setTimeout(() => setFloater((cur) => (cur?.n === floater.n ? null : cur)), FLOAT_MS);
    return () => clearTimeout(id);
  }, [floater]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast((cur) => (cur?.n === toast.n ? null : cur)), TOAST_MS);
    return () => clearTimeout(id);
  }, [toast]);

  const ui: UiActions = {
    odds: (verb, tg) => session.odds(verb, tg),
    select: (tg) => {
      const at = lastClick;
      if (at && wheelHasActions(snap.view, tg)) {
        const z = pageZoom();
        setWheel({
          target: tg,
          at: clampCentre(at.x / z, at.y / z, window.innerWidth / z, window.innerHeight / z),
        });
      } else {
        setWheel(null);
        setTarget(tg);
      }
    },
    go: (s) => {
      if ((SCENES as readonly string[]).includes(s)) {
        setScene(s as Scene);
        setTarget(null);
        setWheel(null);
      }
    },
  };

  // Refs (not effect deps) so key presses right after closing a dialog are never dropped.
  const modal = useRef(false);
  modal.current = guide || showSettings;
  const drawerOpen = useRef(false);
  drawerOpen.current = target !== null;
  const wheelOpen = useRef(false);
  wheelOpen.current = wheel !== null;
  const settingsOpen = useRef(false);
  settingsOpen.current = showSettings;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        if (wheelOpen.current) setWheel(null);
        else if (drawerOpen.current) setTarget(null);
        else if (settingsOpen.current) setShowSettings(false);
        else if (!modal.current) {
          setScene('desk');
          setFeedOpen(false);
        }
        return;
      }
      if (import.meta.env.DEV && e.key === 'F9') {
        e.preventDefault();
        setInspector((o) => !o);
        return;
      }
      // Dev only: end the run now, to reach the Post-Mortem without playing it out.
      if (import.meta.env.DEV && e.key === 'F10') {
        e.preventDefault();
        send({ t: 'Debug', payload: { op: 'forceGameOver' } });
        return;
      }
      if (modal.current || wheelOpen.current) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const at = SCENES.findIndex((_, i) => hotkey(i) === e.key);
      if (at >= 0) {
        const s = SCENES[at];
        if (s) {
          e.preventDefault();
          setScene((cur) => (cur === s && s !== 'desk' ? 'desk' : s));
          setTarget(null);
        }
        return;
      }
      if (e.key !== ' ' && e.key !== 'Enter') return;
      if (tag === 'BUTTON' || tag === 'SUMMARY') return;
      e.preventDefault();
      advance();
    };
    window.addEventListener('keydown', onKey);
    // Close the wheel only when the window really changes size (WebView2 can fire spurious
    // resize events, for example on focus or DPI changes).
    let size = `${window.innerWidth}x${window.innerHeight}`;
    const closeWheel = (): void => {
      const now = `${window.innerWidth}x${window.innerHeight}`;
      if (now === size) return;
      size = now;
      setWheel(null);
    };
    window.addEventListener('resize', closeWheel);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', closeWheel);
    };
  }, []);

  const closeGuide = (): void => {
    writeFlag(GUIDE_KEY, true);
    modal.current = showSettings;
    setGuide(false);
  };

  const v = snap.view;
  return (
    <UiCtx.Provider value={ui}>
      <div
        class={`app hud${scene !== 'desk' ? ' has-window' : ''}${feedOpen ? ' feed-open' : ''}`}
        data-scene={scene}
      >
        <Stage snap={snap} dim={scene !== 'desk'} />
        {scene !== 'desk' && (
          <SceneWindow scene={scene} onClose={() => setScene('desk')}>
            <SceneView scene={scene} snap={snap} send={send} />
          </SceneWindow>
        )}
        <aside class="feed" aria-label={t('ui.inbox')}>
          {v.pendingDecisions.length > 0 ? (
            <DecisionsPanel snap={snap} send={send} />
          ) : (
            <section class="block quiet">
              <h3>{t('ui.inbox')}</h3>
              <p class="note">{t('ui.nothingWaiting')}</p>
            </section>
          )}
          <NewsPanel snap={snap} limit={5} />
          <Build />
        </aside>
        <HudTop
          snap={snap}
          feedCount={v.pendingDecisions.length}
          onFeed={() => setFeedOpen((o) => !o)}
          onGuide={() => setGuide(true)}
          onSettings={() => setShowSettings(true)}
        />
        <Dock snap={snap} scene={scene} onScene={setScene} onAdvance={advance} />
        {target && (
          <>
            <div class="scrim" onClick={() => setTarget(null)} aria-hidden="true" />
            <TargetDrawer snap={snap} target={target} send={send} onClose={() => setTarget(null)} />
          </>
        )}
        {wheel && (
          <ActionWheel
            key={`${wheel.target.kind}:${String(wheel.target.id)}`}
            snap={snap}
            target={wheel.target}
            at={wheel.at}
            send={send}
            onClose={() => setWheel(null)}
            onDossier={() => {
              setTarget(wheel.target);
              setWheel(null);
            }}
            onQueued={(label) => {
              setFloater((cur) => ({
                text: t('ui.wheel.queued').replace('{verb}', label),
                x: wheel.at.x,
                y: wheel.at.y,
                n: (cur?.n ?? 0) + 1,
              }));
              setWheel(null);
            }}
          />
        )}
        {floater && (
          <div
            key={floater.n}
            class="floater"
            style={{ left: `${floater.x}px`, top: `${floater.y}px` }}
            aria-live="polite"
          >
            {floater.text}
          </div>
        )}
        {toast && (
          <div class="toast" role="alert">
            <span>{toast.text}</span>
            <button class="close" onClick={() => setToast(null)} aria-label={t('ui.close')}>
              ✕
            </button>
          </div>
        )}
        {showSettings && (
          <SettingsDialog
            settings={settings}
            onChange={setSettings}
            onClose={() => setShowSettings(false)}
          />
        )}
        {v.postMortem && (
          <PostMortemScreen
            snap={snap}
            onNewRun={() => {
              // M9: knowledge persists across runs (section 17); power does not.
              if (v.carryOver) saveKnowledge(v.carryOver);
              onNewRun();
            }}
          />
        )}
        {inspector && import.meta.env.DEV && (
          <DevInspector session={session} onClose={() => setInspector(false)} />
        )}
        {guide && <BriefGuide onClose={closeGuide} />}
      </div>
    </UiCtx.Provider>
  );
}

/** The Dossier Inspector, when the session offers it (dev builds only). */
function DevInspector({ session, onClose }: { session: GameSession; onClose: () => void }) {
  const data = session.inspector();
  return data ? <InspectorPanel data={data} onClose={onClose} /> : null;
}

/**
 * The root: the new-game screen (choose a tier), then a run. When a run ends the Post-Mortem
 * keeps its knowledge (StorageAdapter) and the player is back at the new-game screen.
 */
function App() {
  const [run, setRun] = useState<{ session: GameSession; n: number } | null>(null);
  const [knowledge, setKnowledge] = useState(() => loadKnowledge());
  const start = (c: RunChoice): void => {
    if (c.cleanSlate) forgetKnowledge();
    const kb = c.cleanSlate ? null : knowledge;
    const session = new GameSession({
      seed: (Date.now() >>> 0) % 2147483647,
      tier: c.tier,
      adaptation: c.adaptation,
      knowledge: kb,
    });
    setRun((cur) => ({ session, n: (cur?.n ?? 0) + 1 }));
  };
  if (!run) return <NewGameScreen knowledge={knowledge} onStart={start} />;
  return (
    <Game
      key={run.n}
      session={run.session}
      onNewRun={() => {
        setKnowledge(loadKnowledge());
        setRun(null);
      }}
    />
  );
}

installDesktopFeel({ blockKeys: import.meta.env.PROD, dev: import.meta.env.DEV });
const root = document.getElementById('app');
if (root) {
  render(<App />, root);
  installGameScrollbars(root);
}
