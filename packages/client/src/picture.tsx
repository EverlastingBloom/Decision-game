/**
 * A picture from the asset manifest, at a whole multiple of its own pixels. It is decoration: the
 * words beside it say everything, so screen readers skip it, and nothing is drawn if it is missing.
 */
import { art } from './art';

export function Picture({
  id,
  scale = 2,
  class: cls = '',
}: {
  id: string;
  scale?: number;
  class?: string;
}) {
  const a = art(id);
  if (!a) return null;
  return (
    <img
      class={`pic ${cls}`}
      src={a.src}
      width={a.w * scale}
      height={a.h * scale}
      alt=""
      draggable={false}
    />
  );
}

/** Each subject has two pictures; neighbours on the newsstand take different ones. */
export const newsPicture = (domain: string, n: number): string =>
  `press.${domain}.${(Math.abs(n) % 2) + 1}`;

/** A paper's emblem, by its id in the run (`outlet:courier`). */
export const paperMark = (outlet: string): string => `press.mark.${outlet.replace(/^outlet:/, '')}`;
