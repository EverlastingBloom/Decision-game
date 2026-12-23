/**
 * Sound in words (section 18, D-150): one short line for each effect and each change of the
 * music, for whoever cannot hear them. Off until asked for. A caption has the same source as its
 * sound, so it gives away nothing more.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../session';
import type { Cue } from './cues';
import type { Layer } from './mix';

/** How long a caption stays, in milliseconds. */
const STAY_MS = 4500;
const MOST = 4;

export interface Caption {
  key: string;
  n: number;
}

export const captionKeys = (
  cues: readonly Cue[],
  layers: { came: readonly Layer[]; went: readonly Layer[] },
): string[] => [
  ...cues.map((c) => `caption.${c.id}`),
  ...layers.came.map((l) => `caption.music.${l}.on`),
  ...layers.went.map((l) => `caption.music.${l}.off`),
];

export function Captions({ said }: { said: { keys: string[]; n: number } }) {
  const [shown, setShown] = useState<Caption[]>([]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    if (said.keys.length === 0) return;
    const fresh = said.keys.map((key, i) => ({ key, n: said.n * 100 + i }));
    setShown((s) => [...s, ...fresh].slice(-MOST));
    // Each line has its own time: what comes next must not keep this one on screen.
    timers.current.push(
      setTimeout(() => setShown((s) => s.filter((c) => !fresh.some((f) => f.n === c.n))), STAY_MS),
    );
  }, [said.n]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  if (shown.length === 0) return null;
  return (
    <ul class="captions" aria-label={t('ui.sound.captions')}>
      {shown.map((c) => (
        <li key={c.n}>{t(c.key)}</li>
      ))}
    </ul>
  );
}
