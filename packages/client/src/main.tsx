/**
 * Mandate client: the game screen (section 18). A thin skin over core: reads FoggedView, sends
 * Commands. A top bar (where you are, the phase, your resources, advance), a rail of scenes
 * (Desk, Briefing, Parliament, Negotiation, Law workshop, Actions), the active scene, and an
 * inbox (decisions, the papers). The post-mortem takes over the screen when the run ends.
 */
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { computeDeterminismProbe, engineProbeHash, GAME_TITLE, type Command } from '@mandate/core';
import { CoalitionPanel, TalksPanel } from './coalition';
import { mountDesk } from './desk';
import { PixelIcon } from './icons';
import { LawPanel } from './law';
import { content, GameSession, t, type SessionSnapshot } from './session';
import { DecisionsPanel, NewsPanel, PlanBoard, PostMortemPanel } from './slice';
import { Advice, VerbPanel } from './verbs';
import './style.css';

const GUIDE_KEY = 'mandate.guideDismissed';
const CRT_KEY = 'mandate.crt';
const PHASES = ['Briefing', 'Agenda', 'Negotiation', 'Resolution', 'Aftermath'] as const;
const SCENES = ['desk', 'briefing', 'parliament', 'negotiation', 'laws', 'actions'] as const;
type Scene = (typeof SCENES)[number];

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
// Top bar
// ---------------------------------------------------------------------------------------------

function TopBar({
  snap,
  onAdvance,
  onGuide,
  crt,
  onCrt,
}: {
  snap: SessionSnapshot;
  onAdvance: () => void;
  onGuide: () => void;
  crt: boolean;
  onCrt: () => void;
}) {
  const v = snap.view;
  const p = v.player;
  const at = PHASES.indexOf(v.phase as (typeof PHASES)[number]);
  return (
    <header class="topbar" aria-label={t('ui.status')}>
      <div class="brand">
        <h1>{GAME_TITLE}</h1>
        <span class="where">
          {v.nation.name} · {t('ui.term')} {v.term} · {t('ui.cycle')} {v.cycleInTerm} ·{' '}
          {t(`phase.${v.phase}`)}
        </span>
      </div>
      <ol class="stepper" aria-label={t(`phase.${v.phase}`)}>
        {PHASES.map((ph, i) => (
          <li key={ph} class={i === at ? 'now' : i < at ? 'done' : ''}>
            {t(`phase.${ph}`)}
          </li>
        ))}
      </ol>
      <div class="resources">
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
      <div class="top-actions">
        <button onClick={onGuide}>{t('ui.guide')}</button>
        <button onClick={onCrt} aria-pressed={crt}>
          {t('ui.crt')}
        </button>
        <button
          class="primary advance"
          onClick={onAdvance}
          disabled={v.phase === 'GameOver'}
          title={t('ui.advance.hint')}
        >
          {t('ui.advance')}
          <kbd>␣</kbd>
        </button>
      </div>
    </header>
  );
}

function Rail({
  scene,
  onScene,
  pending,
}: {
  scene: Scene;
  onScene: (s: Scene) => void;
  pending: number;
}) {
  return (
    <nav class="rail" aria-label={t('ui.scene.desk')}>
      {SCENES.map((s) => (
        <button
          key={s}
          aria-current={scene === s ? 'page' : undefined}
          onClick={() => onScene(s)}
          title={t(`ui.scene.${s}`)}
        >
          <PixelIcon name={s} />
          {t(`ui.scene.${s}`)}
          {s === 'desk' && pending > 0 && <span class="badge">{pending}</span>}
        </button>
      ))}
    </nav>
  );
}

// ---------------------------------------------------------------------------------------------
// Scenes
// ---------------------------------------------------------------------------------------------

function DeskScene({ snap, onScene }: { snap: SessionSnapshot; onScene: (s: Scene) => void }) {
  const v = snap.view;
  const host = useRef<HTMLDivElement>(null);
  const desk = useRef<{ setPhase(l: string): void; destroy(): void } | null>(null);
  const reduceMotion =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    let alive = true;
    if (host.current)
      void mountDesk(host.current, reduceMotion).then((d) => {
        if (alive) desk.current = d;
        else d.destroy();
      });
    return () => {
      alive = false;
      desk.current?.destroy();
      desk.current = null;
    };
  }, []);
  useEffect(() => {
    desk.current?.setPhase(`${t(`phase.${v.phase}`)}  ${v.tick}`);
  }, [v.phase, v.tick]);
  const tele = v.nation.telemetry;
  const shown = (k: string): string => {
    const m = tele[k as keyof typeof tele];
    return m && m.shown !== null ? String(Math.round(m.shown)) : '?';
  };
  const gov = v.parties.filter((p) => p.inGovernment);
  const govSeats = gov.reduce((n, p) => n + p.seats, 0);
  const headline = v.news[0];
  return (
    <>
      <div class="scene-head">
        <h2>{t('ui.desk.title')}</h2>
        <p>{t('ui.desk.hint')}</p>
      </div>
      <div class="desk-stage" ref={host} />
      <div class="glance">
        <div class="stat">
          <div class="k">{t('ui.desk.approval')}</div>
          <div class="v">{shown('society.approval')}</div>
        </div>
        <div class="stat">
          <div class="k">{t('ui.desk.stability')}</div>
          <div class="v">{shown('society.stability')}</div>
        </div>
        <div class="stat">
          <div class="k">{t('ui.desk.government')}</div>
          <div class="v">{govSeats}</div>
          <div class="s">
            {gov.map((p) => p.short).join(' + ')} · {t('ui.majority')} {v.legislature.majority}
          </div>
        </div>
        <div class="stat">
          <div class="k">{t('ui.desk.election')}</div>
          <div class="v">{v.legislature.nextElectionTick}</div>
          <div class="s">{t('ui.desk.cycle')}</div>
        </div>
      </div>
      <section class="card" aria-label={t('ui.desk.headline')}>
        <h3>{t('ui.desk.headline')}</h3>
        <p class="headline">{headline ? t(headline.labelKey) : t('news.empty')}</p>
        <div class="desk-objects" style={{ marginTop: '12px' }}>
          <button onClick={() => onScene('briefing')}>{t('ui.scene.briefing')}</button>
          <button onClick={() => onScene('parliament')}>{t('ui.scene.parliament')}</button>
          <button onClick={() => onScene('negotiation')}>{t('ui.scene.negotiation')}</button>
          <button onClick={() => onScene('laws')}>{t('ui.scene.laws')}</button>
          <button onClick={() => onScene('actions')}>{t('ui.scene.actions')}</button>
        </div>
      </section>
    </>
  );
}

const SPARK = '▁▂▃▄▅▆▇█';
function sparkline(series: readonly number[]): string {
  if (series.length < 2) return '';
  const lo = Math.min(...series);
  const hi = Math.max(...series);
  const span = hi - lo || 1;
  return series
    .map((x) => SPARK[Math.min(SPARK.length - 1, Math.floor(((x - lo) / span) * SPARK.length))])
    .join('');
}

/** The telemetry terminal, grouped (section 18). `~` marks noise; late figures are marked. */
function Terminal({ snap }: { snap: SessionSnapshot }) {
  const v = snap.view;
  const rows = Object.entries(v.nation.telemetry);
  const groups: [string, typeof rows][] = [
    ['ui.economy', rows.filter(([k]) => k.startsWith('econ.'))],
    ['ui.society', rows.filter(([k]) => k.startsWith('society.'))],
  ];
  return (
    <section class="panel terminal" aria-label="Telemetry terminal">
      {groups.map(([label, list]) => (
        <div key={label}>
          <h3>{t(label)}</h3>
          <table>
            <tbody>
              {list.map(([k, m]) => (
                <tr key={k}>
                  <td class="name">{t(`metric.${k}`)}</td>
                  <td class="num">{m.shown === null ? '?' : m.shown}</td>
                  <td class="band">{m.band > 0 ? `~${m.band}` : ''}</td>
                  <td class="spark" aria-hidden="true">
                    {sparkline(m.series)}
                  </td>
                  <td class="lagged">{m.lag > 0 ? t('ui.lag') : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {v.nation.shocks.length > 0 && (
        <p class="note" aria-live="polite">
          {v.nation.shocks.map((sh) => t(sh.labelKey)).join(' · ')}
        </p>
      )}
    </section>
  );
}

function ParliamentPanel({ snap }: { snap: SessionSnapshot }) {
  const L = snap.view.legislature;
  const parties = [...snap.view.parties].sort((a, b) => b.seats - a.seats);
  const total = Math.max(1, L.size);
  const W = ['yes', 'leanYes', 'undecided', 'leanNo', 'no', 'unknown'] as const;
  return (
    <section class="panel" aria-label="Parliament">
      <h3>{t(`constitution.${L.constitutionId}`)}</h3>
      <p class="note">
        {t('ui.term')} {L.term} · {t('ui.desk.election')} {t('ui.desk.cycle')} {L.nextElectionTick}
        {L.electionCalled ? ` · ${t('ui.electionCalled')}` : ''} · {t('ui.majority')} {L.majority}/
        {L.size}
      </p>
      <div class="seatbar" role="img" aria-label={t('ui.seats')}>
        {parties.map((p) => (
          <span
            key={p.id}
            class={`seg c${p.short.length % 6}`}
            style={{ flexGrow: Math.max(p.seats, 0.0001) }}
            title={`${p.name}: ${p.seats}`}
          >
            {p.seats >= 20 ? p.short : ''}
          </span>
        ))}
      </div>
      <div class="majority-tick" aria-hidden="true">
        <span style={{ left: `${(100 * L.majority) / total}%` }} />
      </div>
      <table>
        <thead>
          <tr>
            <th>{t('coalition.party')}</th>
            <th>{t('ui.seats')}</th>
          </tr>
        </thead>
        <tbody>
          {parties.map((p) => (
            <tr key={p.id}>
              <td>
                <span class={`chip c${p.short.length % 6}`} style={{ color: 'var(--void)' }}>
                  {p.short}
                </span>
                {p.name}
                {p.inGovernment ? ' ★' : ''}
              </td>
              <td class="num">{p.seats}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {L.motions.length > 0 && <h4>{t('ui.motions')}</h4>}
      {L.motions.map((m) => {
        const c = m.whip.counts as Record<string, number>;
        const sum = W.reduce((n, k) => n + (c[k] ?? 0), 0) || 1;
        return (
          <div key={m.id}>
            <p>
              {t(`motion.${m.kind}`)} · {t('ui.voteCycle')} {m.voteTick}
            </p>
            <div class="whip" role="img" aria-label={t(`motion.${m.kind}`)}>
              {W.map((k) => (
                <span key={k} class={`w-${k}`} style={{ width: `${(100 * (c[k] ?? 0)) / sum}%` }} />
              ))}
            </div>
            <div class="legend">
              {W.map((k) => (
                <span key={k}>
                  {t(`ui.whip.${k}`)} {c[k] ?? 0}
                </span>
              ))}
            </div>
          </div>
        );
      })}
      {L.lastVote && (
        <p class="note" style={{ marginTop: '10px' }}>
          {t('ui.lastVote')} ({t(`motion.${L.lastVote.kind}`)}):{' '}
          {L.lastVote.passed ? t('ui.carried') : t('ui.defeated')} {L.lastVote.yes}–{L.lastVote.no},{' '}
          {L.lastVote.abstain} {t('ui.absent')}
        </p>
      )}
    </section>
  );
}

function SceneView({
  scene,
  snap,
  send,
  onScene,
}: {
  scene: Scene;
  snap: SessionSnapshot;
  send: (c: Command) => void;
  onScene: (s: Scene) => void;
}) {
  switch (scene) {
    case 'desk':
      return <DeskScene snap={snap} onScene={onScene} />;
    case 'briefing':
      return (
        <>
          <h2>{t('ui.scene.briefing')}</h2>
          <div class="grid-2">
            <Terminal snap={snap} />
            <div style={{ display: 'grid', gap: '16px' }}>
              <NewsPanel snap={snap} />
              <Advice snap={snap} />
            </div>
          </div>
        </>
      );
    case 'parliament':
      return (
        <>
          <h2>{t('ui.scene.parliament')}</h2>
          <div class="grid-2">
            <ParliamentPanel snap={snap} />
            <CoalitionPanel snap={snap} />
          </div>
        </>
      );
    case 'negotiation':
      return (
        <>
          <h2>{t('ui.scene.negotiation')}</h2>
          <div class="grid-2">
            <TalksPanel snap={snap} send={send} />
            <CoalitionPanel snap={snap} />
          </div>
        </>
      );
    case 'laws':
      return (
        <>
          <h2>{t('ui.scene.laws')}</h2>
          <LawPanel snap={snap} send={send} />
        </>
      );
    case 'actions':
      return (
        <>
          <h2>{t('ui.scene.actions')}</h2>
          <div class="grid-2">
            <VerbPanel snap={snap} send={send} />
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

function App() {
  const session = useMemo(() => new GameSession(42), []);
  const [snap, setSnap] = useState<SessionSnapshot>(() => session.snapshot());
  const [scene, setScene] = useState<Scene>('desk');
  const [guide, setGuide] = useState(() => !readFlag(GUIDE_KEY));
  const [crt, setCrt] = useState(() => readFlag(CRT_KEY));
  const send = (c: Command): void => setSnap(session.send(c));
  const advance = (): void => setSnap(session.send({ t: 'AdvancePhase' }));

  useEffect(() => {
    document.documentElement.classList.toggle('crt', crt);
  }, [crt]);

  // A ref (not effect deps) so key presses right after closing the guide are never dropped.
  const guideOpen = useRef(guide);
  guideOpen.current = guide;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (guideOpen.current) return;
      if (e.key !== ' ' && e.key !== 'Enter') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'BUTTON' || tag === 'SELECT' || tag === 'INPUT' || tag === 'SUMMARY') return;
      e.preventDefault();
      advance();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const closeGuide = (): void => {
    writeFlag(GUIDE_KEY, true);
    guideOpen.current = false;
    setGuide(false);
  };

  const v = snap.view;
  return (
    <div class="app" data-scene={scene}>
      <TopBar
        snap={snap}
        onAdvance={advance}
        onGuide={() => setGuide(true)}
        crt={crt}
        onCrt={() => {
          writeFlag(CRT_KEY, !crt);
          setCrt(!crt);
        }}
      />
      <div class="body">
        <Rail scene={scene} onScene={setScene} pending={v.pendingDecisions.length} />
        <main class="scene">
          <SceneView scene={scene} snap={snap} send={send} onScene={setScene} />
        </main>
        <aside class="inbox" aria-label={t('ui.inbox')}>
          {v.pendingDecisions.length > 0 ? (
            <DecisionsPanel snap={snap} send={send} />
          ) : (
            <section class="card">
              <h3>{t('ui.inbox')}</h3>
              <p class="note">{t('ui.nothingWaiting')}</p>
            </section>
          )}
          <NewsPanel snap={snap} limit={6} />
          <Build />
        </aside>
      </div>
      {snap.lastErrors.length > 0 && (
        <div class="toast" role="alert">
          {snap.lastErrors.map((e) => e.message).join('; ')}
        </div>
      )}
      {v.postMortem && (
        <div class="overlay" role="dialog" aria-modal="true" aria-label={t('postmortem.panel')}>
          <div class="overlay-card wide">
            <h2>{t('ui.gameover.title')}</h2>
            <PostMortemPanel snap={snap} />
            <p class="note" style={{ marginTop: '12px' }}>
              {t('ui.gameover.newRun')}
            </p>
          </div>
        </div>
      )}
      {guide && <BriefGuide onClose={closeGuide} />}
    </div>
  );
}

const root = document.getElementById('app');
if (root) render(<App />, root);
