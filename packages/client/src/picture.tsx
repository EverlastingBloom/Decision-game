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

/**
 * A story's picture: its event's own if there is one, else one of its subject's two. Neighbours on
 * the newsstand take different ones.
 */
export function newsPicture(story: { domain: string; labelKey: string }, n: number): string {
  const own = `press.event.${story.labelKey.replace(/^event\./, '')}`;
  return art(own) ? own : `press.${story.domain}.${(Math.abs(n) % 2) + 1}`;
}

/** Decisions that a picture of a subject fits as it is; the rest have their own or none. */
const FITS: Record<string, string> = {
  assassination_attempt: 'security.1',
  hostage_crisis: 'security.1',
  bait_tax_holiday: 'economy.1',
  bait_border_town_riot: 'society.2',
  bait_fast_track_offer: 'politics.2',
  'ultimatum.military': 'security.2',
  'ultimatum.unions': 'economy.2',
  'ultimatum.oligarchs': 'economy.1',
  'ultimatum.business': 'economy.1',
  'ultimatum.press': 'media.2',
  'ultimatum.students': 'society.2',
};
/** A decision shows only a picture that fits it: a march over a flood would mislead (D-153). */
export function decisionPicture(promptKey: string): string {
  const id = promptKey.replace(/^decision\./, '');
  return FITS[id] ? `press.${FITS[id]}` : `press.event.${id}`;
}

/** A paper's emblem, by its id in the run (`outlet:courier`). */
export const paperMark = (outlet: string): string => `press.mark.${outlet.replace(/^outlet:/, '')}`;
