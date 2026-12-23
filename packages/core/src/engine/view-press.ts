/**
 * The press view (section 14, Y5): today's front pages as each outlet printed them, in tone
 * bands, with a spin hint only where the player has earned it (knowing the owner well, or close
 * access); a coarse "front page crowding" meter (never the heat); outlets with access in bands;
 * and each bloc's framed mood in bands. Valence, true heat, and shares are never shown.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { TONE_BAND } from '../info/press';
import type { FactionId } from '../state/ids';
import type { WorldState } from '../state/types';

/** Bloc moods shown in steps: below -STEP souring, above +STEP warming. */
const MOOD_STEP = 0.15;

export interface PressView {
  outlets: {
    id: string;
    labelKey: string;
    owner: string;
    /** 0 shut out .. 3 close. */
    access: number;
    circulation: number;
  }[];
  frontPage: {
    tick: number;
    /** 0 quiet .. 3 saturated. */
    crowding: number;
    pages: {
      outlet: string;
      stories: {
        template: string;
        labelKey: string;
        /** The event's domain, as the news feed prints it. */
        domain: string;
        tone: -1 | 0 | 1;
        spinHint: boolean;
      }[];
    }[];
  } | null;
  /** -1 souring, 0 steady, 1 warming, by bloc. */
  moods: Record<string, -1 | 0 | 1>;
  /** Cycles since the government last dealt with the press. */
  silence: number;
}

export function buildPressView(s: WorldState, content: ContentBundle): PressView {
  const P = content.press;
  const outlets = Object.values(s.info.outlets)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((o) => ({
      id: o.id as string,
      labelKey: o.name,
      owner: o.owner,
      access: Math.min(3, Math.floor(o.access * 4)),
      circulation: o.circulation,
    }));
  const latest = s.info.frontPages[s.info.frontPages.length - 1] ?? null;
  const frontPage = latest
    ? {
        tick: latest.tick,
        crowding: P.attention.crowdingBands.filter((b) => latest.crowding >= b).length,
        pages: latest.pages.map((p) => {
          const o = s.info.outlets[p.outlet];
          const ownerLevel =
            o && o.owner !== 'independent' && o.owner !== 'state'
              ? (s.info.observation[`faction:${o.owner as FactionId}`]?.level ?? 0)
              : 0;
          const hintAllowed =
            ownerLevel >= P.frontPage.hintLevel || (o?.access ?? 0) >= P.frontPage.hintAccess;
          return {
            outlet: p.outlet as string,
            stories: p.stories.map((st) => {
              const def = content.events.find((e) => e.id === st.template);
              return {
                template: st.template,
                labelKey: def?.labelKey ?? `event.${st.template}`,
                domain: def?.domain ?? 'politics',
                tone: (st.tone < -TONE_BAND ? -1 : st.tone > TONE_BAND ? 1 : 0) as -1 | 0 | 1,
                spinHint: st.spun && hintAllowed,
              };
            }),
          };
        }),
      }
    : null;
  const moods: Record<string, -1 | 0 | 1> = {};
  for (const b of Object.keys(s.info.opinion).sort()) {
    const m = s.info.opinion[b] ?? 0;
    moods[b] = m < -MOOD_STEP ? -1 : m > MOOD_STEP ? 1 : 0;
  }
  return { outlets, frontPage, moods, silence: s.tick - s.info.pressActionTick };
}
