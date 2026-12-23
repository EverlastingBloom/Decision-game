/**
 * Only in the crash-test build (`vite build --mode crashtest`): keys that make each kind of crash,
 * so the crash screen and its report can be tried in a real .exe. Release builds leave this out.
 */
import type { Command } from '@mandate/core';
import { useEffect, useState } from 'preact/hooks';
import { live } from './crash';

export function CrashKeys() {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // No such command: the engine throws, and throws the same when the report is replayed.
      if (e.key === 'F2') live.session?.send({ t: 'CrashTest' } as unknown as Command);
      if (e.key === 'F3') setBroken(true);
      if (e.key === 'F4')
        setTimeout(() => {
          throw new Error('crash test: window');
        });
      if (e.key === 'F6') void Promise.reject(new Error('crash test: promise'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (broken) throw new Error('crash test: screen');
  return null;
}
