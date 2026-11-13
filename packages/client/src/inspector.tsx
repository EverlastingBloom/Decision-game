/**
 * Dev-only Dossier Inspector (section 16 "Debug and tuning tools"), M9 slice 6: the true profile
 * against each observer's view, active counters with their effective multipliers, bait
 * cooldowns, armed traps, and faction tension. Toggled with F9 in dev builds; the release client
 * never shows it (it reads the truth).
 */
import type { DossierInspector } from '@mandate/core';

const r1 = (x: number): string => (Math.round(x * 10) / 10).toFixed(1);

export function InspectorPanel({ data, onClose }: { data: DossierInspector; onClose: () => void }) {
  const axes = Object.keys(data.truth);
  return (
    <aside class="inspector" aria-label="Dossier Inspector (dev)">
      <header>
        <strong>Dossier Inspector</strong> <span class="note">dev · dial {data.dial}</span>
        <button class="close" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <table class="grid-table inspector-table">
        <thead>
          <tr>
            <th>observer</th>
            {axes.map((a) => (
              <th key={a}>{a}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr class="truth">
            <td>TRUTH</td>
            {axes.map((a) => (
              <td key={a} class="mono">
                {r1(data.truth[a] ?? 0)}
              </td>
            ))}
          </tr>
          {data.views.map((v) => (
            <tr key={v.observer}>
              <td>{v.observer}</td>
              {axes.map((a) => {
                const c = v.axes[a];
                return (
                  <td
                    key={a}
                    class="mono"
                    style={{ opacity: c ? 0.35 + 0.65 * c.confidence : 0.3 }}
                  >
                    {c ? r1(c.value) : '·'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <h4>Active counters ({data.counters.length})</h4>
      <ul class="plain mono">
        {data.counters.map((c) => (
          <li key={c.id}>
            {c.id}{' '}
            <span class="note">
              since {c.since} · {c.observers.join(', ')}
            </span>
            {c.eventWeights.map((w) => (
              <span key={w.template} class="note">
                {' '}
                · {w.template} ×{w.factor}
              </span>
            ))}
          </li>
        ))}
      </ul>
      <h4>Baits</h4>
      <p class="mono note">
        every {data.baits.every ?? 'never'} · last {data.baits.lastTick ?? '-'} · next from{' '}
        {data.baits.nextFrom ?? '-'} · traps{' '}
        {data.traps.map((x) => `${x.bait}@${x.dueTick}×${x.scale}`).join(', ') || 'none'}
      </p>
      <h4>Tension</h4>
      <ul class="plain mono">
        {data.tension.map((x) => (
          <li key={x.faction}>
            {x.faction} {r1(x.value)}{' '}
            <span class="note">
              line {x.level} · {x.demands.join(', ') || 'no demands'}
            </span>
          </li>
        ))}
      </ul>
      <h4>Last firings</h4>
      <ul class="plain mono">
        {data.fired.slice(-12).map((f, i) => (
          <li key={i}>
            {f.tick} {f.counter}{' '}
            <span class="note">
              {f.channel} {f.detail} {f.value}
            </span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
