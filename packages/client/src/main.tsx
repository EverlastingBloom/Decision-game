/**
 * Mandate client: the game screen (section 18). A thin skin over core: reads FoggedView, sends
 * Commands. A top bar (where you are, the phase, your resources, advance), a rail of scenes
 * (Desk, Briefing, Parliament, Negotiation, Law workshop, Actions), the active scene, and an
 * inbox (decisions, the papers). The post-mortem takes over the screen when the run ends.
 * Before a run: the main menu, the new-game screen, and the prologue (D-119).
 */
import { render, type ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  computeDeterminismProbe,
  engineProbeHash,
  GAME_TITLE,
  STATE_VERSION,
  type Command,
  type CommandError,
  type FoggedView,
  type RunReport,
  type TargetRef,
} from '@mandate/core';
import { AdviceMemos, FrontPage, MetricGrid, Rumors } from './briefing';
import { Chamber, CoalitionStanding, LastVote, Motions, PartyRoster, UpperHouse } from './chamber';
import { MilitaryScene, SituationScene, WarRoomScene } from './warroom';
import { Hand } from './hand';
import { PowerMap, type Lens } from './powermap';
import { Vitals } from './vitals';
import { TalksPanel } from './coalition';
import { UiCtx, type UiActions } from './context';
import { ActionTray, TargetDrawer } from './drawer';
import { PixelIcon } from './icons';
import { LawPanel } from './law';
import { CabinetScene, FactionMoods, warmFaces } from './people';
import { IntelScene } from './intel';
import { NotebookScene } from './notebook';
import { PressRoom } from './press';
import { content, GameSession, t, type LoadedRun, type SessionSnapshot } from './session';
import { SettingsCtx, SettingsDialog, useKeys, useSettings, type Settings } from './settings';
import { actionFor, keyLabel, type Action } from './keys';
import { DecisionsPanel, NewsPanel, PlanBoard } from './slice';
import { InspectorPanel } from './inspector';
import { NewGameScreen, type RunChoice } from './newgame';
import { PostMortemScreen } from './postmortem';
import { hydrate, legacyWebStore } from './hydrate';
import {
  device,
  forgetKnowledge,
  loadKnowledge,
  saveKnowledge,
  storageErrorOf,
  webBackend,
} from './storage';
import { SoundBoard } from './audio/board';
import { captionKeys, Captions } from './audio/captions';
import { cuesFor } from './audio/cues';
import { layerChanges, MENU_MIX, mixFor, type Layer } from './audio/mix';
import { player } from './audio/player';
import { BUILD_ID } from './build-id';
import { installCrashHandler, live, recovered, type Crash } from './crash';
import { CrashGuard, CrashScreen } from './crash-screen';
import { CrashKeys } from './crashtest';
import { keysTaken } from './dialog';
import { EventLog } from './event-log';
import { log } from './log';
import { Announcer, announcements } from './say';
import { tauriBackend } from './storage-tauri';
import { isDesktop, onClosing } from './tauri';
import {
  AlreadyRunning,
  fill,
  HowToPlay,
  MainMenu,
  PauseMenu,
  Prologue,
  quitGame,
  SavesDialog,
} from './menu';
import {
  canManualSave,
  deleteRun,
  isDamaged,
  newRunId,
  readRun,
  readSave,
  shouldAutosave,
  writeSave,
  type SaveMeta,
  type SaveSummary,
} from './saves';
import { tf } from './ui';
import { VerbLog, VerbPanel } from './verbs';
import { installDesktopFeel } from './desktop';
import { installGameScrollbars } from './scrollbars';
import { ActionWheel, wheelHasActions } from './wheel';
import { clampCentre } from './wheel-geom';
import './style.css';
// After style.css: the front-of-game screens override a few shared rules (D-119).
import './menu.css';
import './crash.css';
import './patterns.css';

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
  // M10 slice 7 (D-122): the World room.
  'warroom',
  'military',
  'situation',
] as const;
type Scene = (typeof SCENES)[number];
/**
 * Rooms (D-106): the ten scenes folded into five places. The Map is home; each other room opens
 * as a window with a tab per scene it holds. Keys 1 to 5 open the rooms.
 */
const ROOMS: { id: string; icon: Scene; scenes: Scene[] }[] = [
  { id: 'map', icon: 'desk', scenes: ['desk'] },
  { id: 'country', icon: 'briefing', scenes: ['briefing', 'press', 'intel'] },
  { id: 'people', icon: 'cabinet', scenes: ['cabinet'] },
  { id: 'parliament', icon: 'parliament', scenes: ['parliament', 'negotiation', 'laws'] },
  { id: 'notebook', icon: 'notebook', scenes: ['notebook', 'actions'] },
  { id: 'world', icon: 'warroom', scenes: ['warroom', 'military', 'situation'] },
];
const HOME = { id: 'map', icon: 'desk', scenes: ['desk'] } as (typeof ROOMS)[number];
const roomOf = (s: Scene) => ROOMS.find((r) => r.scenes.includes(s)) ?? HOME;
const firstScene = (r: (typeof ROOMS)[number]): Scene => r.scenes[0] ?? 'desk';
/** The action that opens a room (keys.ts). */
const roomAction = (i: number): Action => `room${i + 1}` as Action;
/** Phases in which talks can open (a public rule of the chamber, shown so clicks never bounce). */
const TALK_PHASES = ['Agenda', 'Negotiation'];
/** What Space and Enter press when it has the focus. */
const PRESSABLE = 'button, summary, a, [role="button"], [role="menuitem"]';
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

const REPORTS = 'reports/';
const REPORTS_KEPT = 20;
/** The newest Run Reports stay; run ids sort by time. */
async function keepReport(runId: string, report: RunReport): Promise<void> {
  const { backend } = device();
  await backend.write(`${REPORTS}${runId}.json`, JSON.stringify(report));
  const all = await backend.list(REPORTS);
  for (const f of all.slice(0, Math.max(0, all.length - REPORTS_KEPT))) await backend.remove(f);
}

/** What a save records about where the run stands (from the view; the state stays opaque). */
function summaryOf(snap: SessionSnapshot, runId: string): SaveSummary {
  const v = snap.view;
  return {
    runId,
    nation: v.nation.name,
    term: v.term,
    cycle: v.cycleInTerm,
    phase: v.phase,
    tier: v.difficulty.tier,
    policy: v.difficulty.savePolicy,
    version: STATE_VERSION,
    contentHash: content.contentHash,
    build: BUILD_ID,
  };
}

/** `vite build --mode crashtest`: keys that crash the game on purpose (crashtest.tsx). */
const CRASHTEST = import.meta.env.MODE === 'crashtest';

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** Why the device refused, as a sentence. */
const storageText = (e: unknown): string => t(`ui.storage.error.${storageErrorOf(e).code}`);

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
  onMenu,
}: {
  snap: SessionSnapshot;
  feedCount: number;
  onFeed: () => void;
  onGuide: () => void;
  onSettings: () => void;
  onMenu: () => void;
}) {
  const v = snap.view;
  const p = v.player;
  const at = PHASES.indexOf(v.phase as (typeof PHASES)[number]);
  const where = `${v.nation.name} · ${t('ui.term')} ${v.term} · ${t('ui.cycle')} ${v.cycleInTerm} · ${t(`phase.${v.phase}`)}`;
  return (
    <header class="hud-top" aria-label={t('ui.status')}>
      <div class="hud-brand">
        <h1>{GAME_TITLE}</h1>
        <span class="where" title={where}>
          {where}
        </span>
      </div>
      <div class="phase-box">
        <ol class="phase-track" aria-label={t(`phase.${v.phase}`)}>
          {PHASES.map((ph, i) => (
            <li
              key={ph}
              class={i === at ? 'now' : i < at ? 'done' : ''}
              title={tf(`phase.${ph}.now`, '')}
            >
              <span class="node" aria-hidden="true" />
              <span class="ph">{t(`phase.${ph}`)}</span>
            </li>
          ))}
        </ol>
        <p class="phase-now" title={tf(`phase.${v.phase}.now`, '')}>
          {tf(`phase.${v.phase}.now`, '')}
        </p>
      </div>
      <div class="hud-res">
        <div class="res" title={`${t('ui.attention')} ${p.attention}/${p.attentionMax}`}>
          <span class="lbl">{t('ui.attention')}</span>
          <div
            class="pips"
            role="img"
            aria-label={`${t('ui.attention')} ${p.attention} ${t('ui.of')} ${p.attentionMax}`}
          >
            {Array.from({ length: p.attentionMax }, (_, i) => (
              <span key={i} class={`pip${i < p.attention ? ' full' : ''}`} />
            ))}
          </div>
        </div>
        {(['public', 'elite'] as const).map((k) => (
          <div
            class="res"
            key={k}
            title={`${t(`ui.capital.${k}`)} ${Math.round(p.capitals[k])}/${p.capitalCaps[k]}`}
          >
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
        <button class="menu-btn" onClick={onMenu} title={`${t('ui.pause.open')} (Esc)`}>
          ☰ {t('ui.pause.open')}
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
  armed,
  onArm,
}: {
  snap: SessionSnapshot;
  scene: Scene;
  onScene: (s: Scene) => void;
  onAdvance: () => void;
  armed: string | null;
  onArm: (id: string | null) => void;
}) {
  const v = snap.view;
  const pending = v.pendingDecisions.length;
  const at = PHASES.indexOf(v.phase as (typeof PHASES)[number]);
  const next = at >= 0 ? PHASES[(at + 1) % PHASES.length] : undefined;
  const here = roomOf(scene);
  const keys = useKeys();
  const hotkey = (i: number): string => keyLabel(keys[roomAction(i)]);
  return (
    <footer class="dock-bar">
      <nav class="rooms" aria-label={t('ui.desk.where')}>
        {ROOMS.map((r, i) => (
          <button
            key={r.id}
            class="room-btn"
            aria-current={here.id === r.id ? 'page' : undefined}
            onClick={() => onScene(here.id === r.id && r.id !== 'map' ? 'desk' : firstScene(r))}
            title={`${t(`ui.room.${r.id}`)} (${hotkey(i)}) · ${t(`ui.room.${r.id}.hint`)}`}
            aria-keyshortcuts={hotkey(i)}
          >
            <PixelIcon name={r.icon} />
            <span class="dock-lbl">{t(`ui.room.${r.id}`)}</span>
            <span class="dock-key" aria-hidden="true">
              {hotkey(i)}
            </span>
            {r.id === 'map' && pending > 0 && <span class="badge">{pending}</span>}
          </button>
        ))}
      </nav>
      <Hand v={v} armed={armed} onArm={onArm} />
      <button
        class="end-phase"
        onClick={onAdvance}
        disabled={v.phase === 'GameOver'}
        title={`${t('ui.advance')} (${fill(t('ui.advance.hint'), { key: keyLabel(keys.endPhase) })})`}
      >
        <span class="ep-main">{t('ui.advance')}</span>
        {next && <span class="ep-next">{`→ ${t(`phase.${next}`)}`}</span>}
        <kbd>{keyLabel(keys.endPhase)}</kbd>
      </button>
    </footer>
  );
}

/** A scene as a framed window over the stage. */
function SceneWindow({
  scene,
  onScene,
  onClose,
  children,
}: {
  scene: Scene;
  onScene: (s: Scene) => void;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const room = roomOf(scene);
  return (
    <section class="window" aria-label={t(`ui.scene.${scene}`)} key={room.id}>
      <header class="window-head">
        <PixelIcon name={room.icon} />
        <h2>{t(`ui.room.${room.id}`)}</h2>
        {room.scenes.length > 1 && (
          <div class="room-tabs" role="tablist">
            {room.scenes.map((s) => (
              <button
                key={s}
                role="tab"
                aria-selected={s === scene}
                onClick={() => onScene(s)}
                title={t(`ui.go.${s}`)}
              >
                <PixelIcon name={s} />
                {t(`ui.scene.${s}`)}
              </button>
            ))}
          </div>
        )}
        <button
          class="close"
          onClick={onClose}
          aria-label={t('ui.close')}
          title={`${t('ui.close')} (Esc)`}
        >
          ✕
        </button>
      </header>
      {/* a body of its own for each tab, so a tab opens at its top and not where the last one was */}
      <div class="window-body scene" key={scene}>
        {children}
      </div>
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
    case 'warroom':
      return <WarRoomScene snap={snap} send={send} />;
    case 'military':
      return <MilitaryScene snap={snap} send={send} />;
    case 'situation':
      return <SituationScene snap={snap} send={send} />;
    case 'parliament':
      return (
        <>
          <div class="scene-head">
            <h2>{t('ui.scene.parliament')}</h2>
            <p>{t(`constitution.${snap.view.legislature.constitutionId}`)}</p>
          </div>
          <div class="room-chamber">
            <Chamber snap={snap} />
          </div>
          <div class="two-col">
            <Motions snap={snap} />
            <LastVote snap={snap} />
          </div>
          <PartyRoster snap={snap} />
          <UpperHouse snap={snap} />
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
  // The engine hash plays a ten-cycle run, so nothing is computed until the panel is opened.
  const [opened, setOpened] = useState(false);
  return (
    <details
      class="build"
      onToggle={(e) => {
        if (e.currentTarget.open) setOpened(true);
      }}
    >
      <summary>{t('ui.about')}</summary>
      {opened && <BuildHashes />}
    </details>
  );
}

function BuildHashes() {
  const probe = useMemo(() => computeDeterminismProbe().probeHash, []);
  const engine = useMemo(() => engineProbeHash(content, 42, 10), []);
  return (
    <p class="note">
      probe <code data-testid="probe-hash">{probe}</code>
      <br />
      engine <code data-testid="engine-hash">{engine}</code>
      <br />
      rules <code data-testid="rules-hash">{content.rulesHash}</code>
      <br />
      content <code data-testid="content-hash">{content.contentHash}</code>
    </p>
  );
}

interface GameProps {
  session: GameSession;
  runId: string;
  /** A run that has just begun (writes the opening checkpoint) rather than one loaded. */
  fresh: boolean;
  /** A note to show once on entry (for example a content-version warning on load). */
  notice: string | null;
  settings: Settings;
  setSettings: (s: Settings) => void;
  onNewRun: () => void;
  onExit: () => void;
  onLoad: (m: SaveMeta) => Promise<string | null>;
}

function Game({
  session,
  runId,
  fresh,
  notice,
  settings,
  setSettings,
  onNewRun,
  onExit,
  onLoad,
}: GameProps) {
  const [snap, setSnap] = useState<SessionSnapshot>(() => session.snapshot());
  const [scene, setScene] = useState<Scene>('desk');
  const [guide, setGuide] = useState(false);
  const [paused, setPaused] = useState(false);
  const [savesMode, setSavesMode] = useState<'save' | 'load' | null>(null);
  const [saving, setSaving] = useState(false);
  const [chip, setChip] = useState<{ text: string; n: number } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [target, setTarget] = useState<TargetRef | null>(null);
  const [feedOpen, setFeedOpen] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const [lens, setLens] = useState<Lens>('ties');
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  const [wheel, setWheel] = useState<{ target: TargetRef; at: { x: number; y: number } } | null>(
    null,
  );
  const [floater, setFloater] = useState<{ text: string; x: number; y: number; n: number } | null>(
    null,
  );
  // M9: the dev-only Dossier Inspector (F9).
  const [inspector, setInspector] = useState(false);
  // Dev only: the sound board (F8).
  const [board, setBoard] = useState(false);
  const toastN = useRef(0);

  const snapRef = useRef(snap);
  snapRef.current = snap;
  const chipN = useRef(0);
  const [said, setSaid] = useState<{ lines: string[]; n: number }>({ lines: [], n: 0 });
  const [heard, setHeard] = useState<{ keys: string[]; n: number }>({ keys: [], n: 0 });
  const layers = useRef<ReadonlySet<Layer>>(new Set());
  /** Let the sound follow the view; the captions say the same. */
  const listen = (before: FoggedView, after: FoggedView): void => {
    const mix = mixFor(after);
    const cues = cuesFor(before, after);
    const changes = layerChanges(layers.current, mix);
    layers.current = changes.now;
    player.setMix(mix);
    player.cues(cues);
    const keys = captionKeys(cues, changes);
    if (keys.length > 0) setHeard((h) => ({ keys, n: h.n + 1 }));
  };
  const showChip = (text: string): void => {
    chipN.current += 1;
    setChip({ text, n: chipN.current });
  };
  const showToast = (text: string): void => {
    toastN.current += 1;
    setToast({ text, n: toastN.current });
  };
  /** Write a save of the run as it stands now. */
  const persist = async (kind: 'manual' | 'auto', slot: number, at: SessionSnapshot) => {
    let meta: SaveMeta;
    try {
      meta = await writeSave(kind, slot, summaryOf(at, runId), session.save(), {
        run: session.record(),
      });
    } catch (e) {
      log.write('save.fail', { kind, code: storageErrorOf(e).code }, 'warn');
      throw e;
    }
    log.write('save.ok', { id: meta.id, bytes: meta.bytes });
    showChip(
      kind === 'manual' ? fill(t('ui.saves.saved'), { n: meta.slot }) : t('ui.saves.autosaved'),
    );
    return meta;
  };
  const autosave = (at: SessionSnapshot): void => {
    persist('auto', 0, at).catch((e: unknown) =>
      showToast(fill(t('ui.saves.error.write'), { reason: storageText(e) })),
    );
  };

  const take = (cmd: Command, next: SessionSnapshot): void => {
    // A ref, not the render's snap: the key handler holds the first render's closures.
    const before = snapRef.current.view;
    snapRef.current = next;
    setSnap(next);
    const after = next.view;
    const lines = announcements(before, after);
    if (lines.length > 0) setSaid((s) => ({ lines, n: s.n + 1 }));
    listen(before, after);
    log.tick = after.tick;
    if (
      shouldAutosave(
        after.difficulty.savePolicy,
        { term: before.term, phase: before.phase, tick: before.tick },
        { term: after.term, phase: after.phase, tick: after.tick },
      )
    )
      autosave(next);
    if (after.phase === 'GameOver' && before.phase !== 'GameOver') {
      log.write('run.end', { term: after.term, cycle: after.cycleInTerm });
      // The Run Report (section 19) stays on this computer, like the log.
      if (isDesktop())
        void keepReport(runId, session.report()).catch((e: unknown) =>
          log.write('storage', { runReport: storageErrorOf(e).code }, 'warn'),
        );
    }
    // Day 50: one life. A lost run's autosave goes with it.
    if (after.phase === 'GameOver' && after.difficulty.savePolicy === 'singleAutosave')
      void deleteRun(runId);
    if (next.lastErrors.length > 0) {
      log.write('cmd.refused', { cmd: cmd.t, codes: next.lastErrors.map((e) => e.code) });
      toastN.current += 1;
      setToast({
        text: next.lastErrors.map((e) => errorText(cmd, e)).join(' '),
        n: toastN.current,
      });
    } else setToast(null);
  };
  const send = (c: Command): void => take(c, session.send(c));
  const advance = (): void => take({ t: 'AdvancePhase' }, session.advance(settings.skipQuiet));
  // The key handler is made once; through this it sees the settings as they are now.
  const latest = useRef({ settings, advance });
  latest.current = { settings, advance };

  useEffect(() => warmFaces(snap.view.actors), []);
  useEffect(() => {
    listen(snap.view, snap.view);
    return () => player.setMix(MENU_MIX);
  }, []);
  useEffect(() => {
    if (fresh) autosave(snap);
    if (notice) showToast(notice);
  }, []);

  useEffect(() => {
    if (!chip) return;
    const id = setTimeout(() => setChip((cur) => (cur?.n === chip.n ? null : cur)), FLOAT_MS * 2);
    return () => clearTimeout(id);
  }, [chip]);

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
        setArmed(null);
        setTarget(null);
        setWheel(null);
      }
    },
  };

  // Refs (not effect deps) so key presses right after closing a dialog are never dropped.
  const bare = useRef(true);
  bare.current = scene === 'desk' && !feedOpen;
  const wheelOpen = useRef(false);
  wheelOpen.current = wheel !== null;
  const armedRef = useRef(false);
  armedRef.current = armed !== null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        if (armedRef.current) setArmed(null);
        else if (wheelOpen.current) setWheel(null);
        else if (!keysTaken()) {
          if (bare.current) setPaused(true);
          setScene('desk');
          setFeedOpen(false);
        }
        return;
      }
      if (import.meta.env.DEV && e.key === 'F8') {
        e.preventDefault();
        setBoard((o) => !o);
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
      if (keysTaken() || wheelOpen.current) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const action = actionFor(e, latest.current.settings.keys);
      const r = ROOMS.find((_, i) => roomAction(i) === action);
      if (r) {
        e.preventDefault();
        setScene((cur) => (roomOf(cur).id === r.id && r.id !== 'map' ? 'desk' : firstScene(r)));
        setTarget(null);
        setArmed(null);
        return;
      }
      if (action === 'inbox') {
        e.preventDefault();
        setFeedOpen((o) => !o);
        return;
      }
      if (action !== 'endPhase' && e.key !== 'Enter') return;
      // Space and Enter press the button that has the focus; any other key ends the phase.
      const onButton = (e.target as Element | null)?.closest?.(PRESSABLE);
      if ((e.key === ' ' || e.key === 'Enter') && onButton) return;
      e.preventDefault();
      latest.current.advance();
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

  const closeGuide = (): void => setGuide(false);

  const v = snap.view;
  return (
    <UiCtx.Provider value={ui}>
      <div
        class={`app hud${scene !== 'desk' ? ' has-window' : ''}${feedOpen ? ' feed-open' : ''}`}
        data-scene={scene}
      >
        <div class={`board${scene !== 'desk' ? ' dim' : ''}`} inert={scene !== 'desk'}>
          {!settings.asText && <Vitals v={v} onOpen={() => setScene('briefing')} />}
          <PowerMap
            snap={snap}
            lens={lens}
            onLens={setLens}
            armed={v.verbs.catalog.find((c) => c.id === armed) ?? null}
            onDisarm={() => setArmed(null)}
            send={send}
            onFile={(tg) => {
              setWheel(null);
              setTarget(tg);
            }}
            onQueued={(label, x, y) => {
              const z = pageZoom();
              setFloater((cur) => ({
                text: t('ui.wheel.queued').replace('{verb}', label),
                x: x / z,
                y: y / z,
                n: (cur?.n ?? 0) + 1,
              }));
            }}
          />
        </div>
        {scene !== 'desk' && (
          <SceneWindow scene={scene} onScene={setScene} onClose={() => setScene('desk')}>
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
          onMenu={() => setPaused(true)}
        />
        <Dock
          snap={snap}
          scene={scene}
          onScene={(s) => {
            setScene(s);
            setArmed(null);
          }}
          onAdvance={advance}
          armed={armed}
          onArm={(id) => {
            setArmed(id);
            setWheel(null);
            if (id) setScene('desk');
          }}
        />
        <Announcer said={said} />
        {settings.captions && <Captions said={heard} />}
        {import.meta.env.DEV && board && <SoundBoard onClose={() => setBoard(false)} />}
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
              if (v.carryOver) void saveKnowledge(v.carryOver);
              onNewRun();
            }}
          />
        )}
        {inspector && import.meta.env.DEV && (
          <DevInspector session={session} onClose={() => setInspector(false)} />
        )}
        {chip && (
          <div key={chip.n} class="save-chip" aria-live="polite">
            {chip.text}
          </div>
        )}
        {paused && !savesMode && !guide && !showSettings && (
          <PauseMenu
            policy={v.difficulty.savePolicy}
            onResume={() => setPaused(false)}
            onSave={() => setSavesMode('save')}
            onLoad={() => setSavesMode('load')}
            onHowTo={() => setGuide(true)}
            onSettings={() => setShowSettings(true)}
            onExit={onExit}
          />
        )}
        {savesMode && (
          <SavesDialog
            mode={savesMode}
            busy={saving}
            onClose={() => setSavesMode(null)}
            onSave={(slot) => {
              if (!canManualSave(v.difficulty.savePolicy)) return;
              setSaving(true);
              persist('manual', slot, snap)
                .then(() => {
                  setSavesMode(null);
                  setPaused(false);
                })
                .catch((e: unknown) =>
                  showToast(fill(t('ui.saves.error.write'), { reason: storageText(e) })),
                )
                .finally(() => setSaving(false));
            }}
            onLoad={(m) => {
              setSaving(true);
              void onLoad(m).then((err) => {
                setSaving(false);
                if (err) showToast(err);
              });
            }}
          />
        )}
        {guide && <HowToPlay onClose={closeGuide} />}
      </div>
    </UiCtx.Provider>
  );
}

/** The Dossier Inspector, when the session offers it (dev builds only). */
function DevInspector({ session, onClose }: { session: GameSession; onClose: () => void }) {
  const data = session.inspector();
  return data ? <InspectorPanel data={data} onClose={onClose} /> : null;
}

interface Run {
  session: GameSession;
  runId: string;
  n: number;
  fresh: boolean;
  notice: string | null;
}

/**
 * The root (D-119): the main menu, then the new-game screen (choose a tier) and the prologue, or a
 * loaded save; then a run. When a run ends the Post-Mortem keeps its knowledge (storage.ts)
 * and the player is back at the new-game screen.
 */
function App({
  resume = [],
}: {
  /** Load the first of these that can be, at once. */ resume?: SaveMeta[];
}) {
  const [screen, setScreen] = useState<'menu' | 'newgame' | 'prologue' | 'game'>('menu');
  const [menuOverlay, setMenuOverlay] = useState<'howto' | 'load' | 'settings' | 'prologue' | null>(
    null,
  );
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [settings, setSettings] = useSettings();
  const [knowledge, setKnowledge] = useState(() => loadKnowledge());
  const runN = useRef(0);
  // Settings, knowledge and deletions are stored in the background, on any screen.
  useEffect(() => {
    device().listen((e) => {
      log.write('storage', { code: e.code }, 'warn');
      setAlert(fill(t('ui.storage.error.background'), { reason: storageText(e) }));
    });
    return () => device().listen(null);
  }, []);

  const begin = (session: GameSession, runId: string, fresh: boolean, notice: string | null) => {
    runN.current += 1;
    const { tick } = session.snapshot().view;
    void live.events?.flush();
    const events = isDesktop() ? new EventLog(runId, device()) : null;
    Object.assign(live, { session, runId, events });
    if (events) {
      session.onEvents = (e) => events.write(e);
      if (!fresh) events.loadedAt(tick);
    }
    log.run = runId;
    log.tick = tick;
    setRun({ session, runId, n: runN.current, fresh, notice });
  };
  const leave = (): void => {
    void live.events?.flush();
    Object.assign(live, { session: null, runId: null, events: null });
    log.run = log.tick = null;
    setRun(null);
  };

  const start = (c: RunChoice): void => {
    if (c.cleanSlate) void forgetKnowledge();
    const kb = c.cleanSlate ? null : knowledge;
    const session = new GameSession({
      seed: c.seed ?? (Date.now() >>> 0) % 2147483647,
      tier: c.tier,
      adaptation: c.adaptation,
      knowledge: kb,
      constitutionId: c.constitution,
      templateId: c.nation,
      packId: c.pack,
    });
    begin(session, newRunId(), true, null);
    const { cleanSlate: _slate, ...choice } = c;
    log.write('run.start', { ...choice, seed: session.record().setup?.seed ?? null });
    setScreen('prologue');
  };

  /** Load a save into a new run. Returns an error sentence, or null when the run started. */
  const load = async (m: SaveMeta): Promise<string | null> => {
    setBusy(true);
    try {
      let text: string;
      try {
        text = await readSave(m.id);
      } catch (e) {
        return fill(t('ui.saves.error.read'), { reason: storageText(e) });
      }
      let loaded: LoadedRun;
      try {
        loaded = GameSession.fromSave(text, await readRun(m.id));
      } catch (e) {
        return fill(t('ui.saves.error.load'), { reason: errText(e) });
      }
      begin(
        loaded.session,
        m.runId,
        false,
        loaded.warnings.length > 0 ? t('ui.saves.warn.content') : null,
      );
      log.write('run.load', {
        id: m.id,
        savedBy: m.build ?? null,
        otherRules: loaded.warnings.length > 0,
        fromFirstCycle: loaded.session.record().setup !== null,
      });
      lastLoad = { id: m.id, at: performance.now() };
      setMenuOverlay(null);
      setScreen('game');
      return null;
    } finally {
      setBusy(false);
    }
  };
  const loadFromMenu = (m: SaveMeta): void => {
    void load(m).then((err) => setAlert(err));
  };
  useEffect(() => {
    void (async () => {
      let err: string | null = null;
      for (const m of resume) {
        err = await load(m);
        if (!err) return;
      }
      setAlert(err);
    })();
  }, []);

  let body;
  if (screen === 'game' && run) {
    body = (
      <Game
        key={run.n}
        session={run.session}
        runId={run.runId}
        fresh={run.fresh}
        notice={run.notice}
        settings={settings}
        setSettings={setSettings}
        onNewRun={() => {
          setKnowledge(loadKnowledge());
          leave();
          setScreen('newgame');
        }}
        onExit={() => {
          leave();
          setScreen('menu');
        }}
        onLoad={load}
      />
    );
  } else if (screen === 'prologue' && run) {
    const v = run.session.snapshot().view;
    body = (
      <Prologue nation={v.nation.name} tier={v.difficulty.tier} onDone={() => setScreen('game')} />
    );
  } else if (screen === 'newgame') {
    body = <NewGameScreen knowledge={knowledge} onStart={start} onBack={() => setScreen('menu')} />;
  } else {
    body = (
      <>
        <MainMenu
          busy={busy}
          onContinue={loadFromMenu}
          onNew={() => setScreen('newgame')}
          onLoad={() => setMenuOverlay('load')}
          onHowTo={() => setMenuOverlay('howto')}
          onPrologue={() => setMenuOverlay('prologue')}
          onSettings={() => setMenuOverlay('settings')}
        />
        {menuOverlay === 'howto' && <HowToPlay onClose={() => setMenuOverlay(null)} />}
        {menuOverlay === 'load' && (
          <SavesDialog
            mode="load"
            busy={busy}
            onLoad={loadFromMenu}
            onClose={() => setMenuOverlay(null)}
          />
        )}
        {menuOverlay === 'settings' && (
          <SettingsDialog
            settings={settings}
            onChange={setSettings}
            onClose={() => setMenuOverlay(null)}
          />
        )}
        {menuOverlay === 'prologue' && (
          <Prologue
            nation={content.nations[0]?.name ?? GAME_TITLE}
            tier="Statesman"
            doneLabel={t('ui.newgame.back')}
            onDone={() => setMenuOverlay(null)}
          />
        )}
      </>
    );
  }
  return (
    <SettingsCtx.Provider value={settings}>
      {CRASHTEST && <CrashKeys />}
      {body}
      {alert && (
        <div class="toast" role="alert">
          <span>{alert}</span>
          <button class="close" onClick={() => setAlert(null)} aria-label={t('ui.close')}>
            ✕
          </button>
        </div>
      )}
    </SettingsCtx.Provider>
  );
}

// ---------------------------------------------------------------------------------------------
// Start, and starting again after a crash (D-142)
// ---------------------------------------------------------------------------------------------

/** A save that crashes this soon after it was loaded is not offered again. */
const CRASH_SOON_MS = 10_000;
/** Tasks longer than this are worth a line in the log. */
const LONG_TASK_MS = 200;
let lastLoad: { id: string; at: number } | null = null;
const crashedSaves = new Set<string>();

function mount(root: HTMLElement, page: ComponentChildren): void {
  // A clean tree each time: what crashed may not be able to unmount.
  try {
    render(null, root);
  } catch {
    root.replaceChildren();
  }
  render(page, root);
}

function showCrash(root: HTMLElement, c: Crash): void {
  if (lastLoad && performance.now() - lastLoad.at < CRASH_SOON_MS) crashedSaves.add(lastLoad.id);
  lastLoad = null;
  const saves = device().saves.filter(
    (m) => m.runId === c.runId && !isDamaged(m) && !crashedSaves.has(m.id),
  );
  const again = (resume: SaveMeta[]) => (): void => {
    Object.assign(live, { session: null, runId: null, events: null });
    recovered();
    mount(
      root,
      <CrashGuard>
        <App resume={resume} />
      </CrashGuard>,
    );
  };
  mount(
    root,
    <CrashScreen
      crash={c}
      onLoadLast={saves.length > 0 ? again(saves) : null}
      onMenu={again([])}
    />,
  );
}

/** What the shell wrote if it failed the last time (main.rs). */
async function readPanic(): Promise<void> {
  const { backend } = device();
  try {
    const text = await backend.read(PANIC);
    if (!text) return;
    log.write('panic', { text }, 'error');
    await backend.remove(PANIC);
  } catch {
    // Nothing to report, or nothing that can be read.
  }
}
const PANIC = 'logs/panic.txt';

async function start(root: HTMLElement): Promise<void> {
  const places = { keys: legacyWebStore };
  const files = isDesktop();
  installCrashHandler({ keepFiles: files, show: (c) => showCrash(root, c) });
  await hydrate(
    files ? tauriBackend() : webBackend(),
    files ? { ...places, web: webBackend() } : places,
  );
  if (device().busy) {
    render(<AlreadyRunning />, root);
    return;
  }
  log.write('boot', {
    rules: content.rulesHash,
    content: content.contentHash,
    saves: device().saves.length,
  });
  // The content policy (tauri.conf.json) stopped something: a bug of ours, or somebody's attempt.
  document.addEventListener('securitypolicyviolation', (e) =>
    log.write('csp', { rule: e.effectiveDirective, blocked: e.blockedURI }, 'error'),
  );
  if (files) void readPanic().then(() => log.open(device()));
  new PerformanceObserver((list) => {
    for (const e of list.getEntries())
      if (e.duration >= LONG_TASK_MS) log.write('longtask', { ms: Math.round(e.duration) });
  }).observe({ entryTypes: ['longtask'] });
  render(
    <CrashGuard>
      <App />
    </CrashGuard>,
    root,
  );
  installGameScrollbars(root);
}

player.setMix(MENU_MIX);
player.arm();
// Every button answers with the same small click, on a bus of its own.
window.addEventListener(
  'click',
  (e) => {
    if ((e.target as Element | null)?.closest?.('button:not(:disabled)')) player.click();
  },
  { capture: true },
);
onClosing(quitGame);
installDesktopFeel({ blockKeys: import.meta.env.PROD, dev: import.meta.env.DEV });
const root = document.getElementById('app');
if (root) void start(root);
