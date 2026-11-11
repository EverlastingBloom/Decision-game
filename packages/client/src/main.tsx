/**
 * Mandate client (placeholder skin, M0/M1). Thin layer over core: reads FoggedView, sends
 * Commands. Full scenes arrive in M7 (vertical slice).
 */
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { computeDeterminismProbe, engineProbeHash, GAME_TITLE } from '@mandate/core';
import { mountDesk } from './desk';
import { content, GameSession, t, type SessionSnapshot } from './session';
import './style.css';

const GUIDE_KEY = 'mandate.guideDismissed';

function readGuideDismissed(): boolean {
  try {
    return localStorage.getItem(GUIDE_KEY) === '1';
  } catch {
    return false;
  }
}

function BriefGuide({ onClose }: { onClose: () => void }) {
  return (
    <div class="guide" role="dialog" aria-modal="true" aria-labelledby="guide-title">
      <div class="guide-card">
        <h2 id="guide-title">{t('game.title')}</h2>
        <p>{t('guide.brief')}</p>
        <button onClick={onClose} autoFocus>
          OK
        </button>
      </div>
    </div>
  );
}

const SPARK = '▁▂▃▄▅▆▇█';

/** Text sparkline of recent shown values (shape only; numbers stay in the value column). */
function sparkline(series: readonly number[]): string {
  if (series.length < 2) return '';
  const lo = Math.min(...series);
  const hi = Math.max(...series);
  const span = hi - lo || 1;
  return series
    .map((x) => SPARK[Math.min(SPARK.length - 1, Math.floor(((x - lo) / span) * SPARK.length))])
    .join('');
}

function Terminal({ snap }: { snap: SessionSnapshot }) {
  const v = snap.view;
  const rows = Object.entries(v.nation.telemetry);
  return (
    <section class="panel" aria-label="Telemetry terminal">
      <h3>
        {v.nation.name} · {t(`phase.${v.phase}`)} · term {v.term}, cycle {v.cycleInTerm}
      </h3>
      <table>
        <tbody>
          {rows.map(([k, m]) => (
            <tr key={k}>
              <td>{k}</td>
              <td class="num">{m.shown === null ? '?' : m.shown}</td>
              <td class="fog">{m.band > 0 ? `~${m.band}` : ''}</td>
              <td class="spark" aria-hidden="true">
                {sparkline(m.series)}
              </td>
              <td class="fog" title={m.lag > 0 ? `reported with a ${m.lag}-cycle lag` : undefined}>
                {m.lag > 0 ? `lag ${m.lag}` : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {v.nation.shocks.length > 0 && (
        <p class="news" aria-live="polite">
          {v.nation.shocks.map((sh) => t(sh.labelKey)).join(' · ')}
        </p>
      )}
    </section>
  );
}

function Player({ snap }: { snap: SessionSnapshot }) {
  const p = snap.view.player;
  return (
    <section class="panel" aria-label="Resources">
      <h3>Resources</h3>
      <p>
        Attention {p.attention}/{p.attentionMax}
      </p>
      <p>
        Public {p.capitals.public}/{p.capitalCaps.public} · Elite {p.capitals.elite}/
        {p.capitalCaps.elite}
      </p>
      <h3>Assembly</h3>
      <ul>
        {snap.view.parties.map((party) => (
          <li key={party.id}>
            {party.short} {party.name}: {party.seats}
            {party.inGovernment ? ' (gov)' : ''}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Determinism() {
  const probe = useMemo(() => computeDeterminismProbe().probeHash, []);
  const engine = useMemo(() => engineProbeHash(content, 42, 10), []);
  return (
    <section class="panel small" aria-label="Determinism probe">
      <h3>Determinism probe</h3>
      <p>
        probe <code data-testid="probe-hash">{probe}</code>
      </p>
      <p>
        engine(seed 42, 10 cycles) <code data-testid="engine-hash">{engine}</code>
      </p>
      <p>
        content <code data-testid="content-hash">{content.contentHash}</code>
      </p>
    </section>
  );
}

function App() {
  const session = useMemo(() => new GameSession(42), []);
  const [snap, setSnap] = useState<SessionSnapshot>(() => session.snapshot());
  const [guide, setGuide] = useState(() => !readGuideDismissed());
  const host = useRef<HTMLDivElement>(null);
  const desk = useRef<{ setPhase(l: string): void; destroy(): void } | null>(null);
  const reduceMotion =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    let alive = true;
    if (host.current) {
      void mountDesk(host.current, reduceMotion).then((d) => {
        if (alive) desk.current = d;
        else d.destroy();
      });
    }
    return () => {
      alive = false;
      desk.current?.destroy();
    };
  }, []);

  useEffect(() => {
    desk.current?.setPhase(`${t(`phase.${snap.view.phase}`)}  ${snap.view.tick}`);
  }, [snap]);

  const advance = (): void => setSnap(session.send({ t: 'AdvancePhase' }));

  // A ref (not effect deps) so key presses right after closing the guide are never dropped.
  const guideOpen = useRef(guide);
  guideOpen.current = guide;
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (guideOpen.current) return;
      if (e.key === ' ' || e.key === 'Enter') {
        if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return;
        e.preventDefault();
        advance();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const closeGuide = (): void => {
    try {
      localStorage.setItem(GUIDE_KEY, '1');
    } catch {
      /* storage unavailable: guide shows again next launch */
    }
    guideOpen.current = false;
    setGuide(false);
  };

  return (
    <main>
      <header>
        <h1>{GAME_TITLE}</h1>
        <button
          onClick={advance}
          title={`${t('controls.advance')} (Space / Enter)`}
          disabled={snap.view.phase === 'GameOver'}
        >
          {t('controls.advance')}
        </button>
        <button onClick={() => setGuide(true)}>Guide</button>
      </header>
      <div class="stage" ref={host} />
      <div class="panels">
        <Terminal snap={snap} />
        <Player snap={snap} />
        <Determinism />
      </div>
      <p class="log" aria-live="polite">
        {snap.lastErrors.length > 0
          ? snap.lastErrors.map((e) => e.message).join('; ')
          : snap.lastEvents.map((e) => e.kind).join(' · ')}
      </p>
      {guide && <BriefGuide onClose={closeGuide} />}
    </main>
  );
}

const root = document.getElementById('app');
if (root) render(<App />, root);
