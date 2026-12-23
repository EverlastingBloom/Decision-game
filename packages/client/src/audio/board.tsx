/** Dev only (F8): hear every effect and layer by itself, to judge and tune them. */
import { useState } from 'preact/hooks';
import { CUES } from './cues';
import { LAYERS, SILENCE, type Layer } from './mix';
import { player } from './player';

export function SoundBoard({ onClose }: { onClose: () => void }) {
  const [on, setOn] = useState<ReadonlySet<Layer>>(new Set(['base']));
  const flip = (l: Layer): void => {
    const next = new Set(on);
    if (!next.delete(l)) next.add(l);
    setOn(next);
    player.setMix(LAYERS.reduce((m, x) => ({ ...m, [x]: next.has(x) ? 1 : 0 }), { ...SILENCE }));
  };
  return (
    <aside class="sound-board">
      {LAYERS.map((l) => (
        <button key={l} aria-pressed={on.has(l)} onClick={() => flip(l)}>
          {on.has(l) ? '■' : '▶'} {l}
        </button>
      ))}
      {CUES.map((id) => (
        <button key={id} onClick={() => player.cues([{ id, level: 1 }])}>
          {id}
        </button>
      ))}
      <button onClick={onClose}>✕</button>
    </aside>
  );
}
