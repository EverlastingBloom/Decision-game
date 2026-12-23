/**
 * Images from the asset manifest (section 18, D-151). `art(id)` is null when the manifest or the
 * file is missing, and whoever asked draws what it drew before: the game runs with no art at all.
 */
import manifest from '@mandate/content/art/manifest.json';

interface Entry {
  id: string;
  file: string;
  w: number;
  h: number;
  frames?: number;
}
export interface Art {
  src: string;
  /** One frame, in art pixels. */
  w: number;
  h: number;
  frames: number;
}

const FILES = import.meta.glob<string>('../../content/art/**/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
});

export function find(
  id: string,
  entries: readonly Entry[],
  files: Readonly<Record<string, string>>,
): Art | null {
  const e = entries.find((x) => x.id === id);
  const src = e && files[`../../content/art/${e.file}`];
  return e && src ? { src, w: e.w, h: e.h, frames: e.frames ?? 1 } : null;
}

export const art = (id: string): Art | null => find(id, manifest.assets as Entry[], FILES);
