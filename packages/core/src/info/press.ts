/**
 * The press (section 14) and the news-cycle attention economy (Y5), M8 slice 3.
 *
 * Every event a template emits becomes a story with heat (by severity), novelty (repeats on the
 * same topic and subject land softer), and a hidden valence (how its facts read for the
 * government). Stories compete for a conserved share of attention:
 *   share_s = heat_s^gamma / sum(heat^gamma),  impact_s = base_s * min(1, k * share_s * novelty_s)
 * Each outlet frames each story:
 *   tone = fact * valence + owner * stance * (1 - independence) + fit + access + pressure
 *          + frameBias[domain] - neglect          (clamped to -1..1)
 * so you can win the facts and lose the story. At Aftermath each outlet prints a front page
 * (one headline in the cycle is spun), and each voter bloc's mood moves with what its papers
 * printed, weighted by its media diet; national approval follows the blocs.
 */
import type { ContentBundle, EventTemplateDef } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { clamp, detPow, roundTo } from '../math';
import { rngStream } from '../rng';
import { brand, type EventId, type FactionId, type OutletId } from '../state/ids';
import type { FrontPage, Ideology, PressOutlet, Story, WorldState } from '../state/types';

const AXES = ['economic', 'social', 'national', 'authority'] as const;
/** Largest possible distance between two ideologies on the four -100..100 axes. */
const MAX_DIST = 400;
/** Tone bands for headlines: below -BAND hostile, above +BAND friendly. */
export const TONE_BAND = 0.2;

export type PressActionKind =
  | 'grantAccess'
  | 'denyAccess'
  | 'exclusive'
  | 'threaten'
  | 'regulate'
  | 'pressConference';

function distance(a: Ideology, b: Ideology): number {
  let d2 = 0;
  for (const k of AXES) d2 += (a[k] - b[k]) * (a[k] - b[k]);
  // sqrt via detPow keeps core free of platform-variant math.
  return detPow(d2, 0.5);
}

/** Outlets from content; owners named by faction kind resolve to this run's faction. */
export function seedPress(s: WorldState, content: ContentBundle): void {
  for (const o of content.press.outlets) {
    let owner = o.owner;
    if (owner.startsWith('faction:')) {
      const kind = owner.slice('faction:'.length);
      const f = Object.values(s.factions)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .find((x) => x.kind === kind);
      owner = f ? f.id : 'independent';
    }
    const id = brand<OutletId>(`outlet:${o.id}`);
    s.info.outlets[id] = {
      id,
      name: o.labelKey,
      owner,
      ideology: { ...o.ideology },
      circulation: o.circulation,
      independence: o.independence,
      access: o.access,
      credibility: o.credibility,
      frameBias: { ...o.frameBias },
      pressure: 0,
    };
  }
  s.info.attention ??= [];
  s.info.frontPages ??= [];
  s.info.opinion ??= {};
  for (const b of s.politics.blocs) s.info.opinion[b.id] ??= 0;
  s.info.pressActionTick ??= s.tick;
}

/** How a template's facts read for the government, -1..1 (authored, or from its effects). */
export function valenceOf(content: ContentBundle, t: EventTemplateDef): number {
  if (t.valence !== undefined) return t.valence;
  const w = content.press.framing.valence;
  let x = 0;
  for (const e of t.effects) if ('metric' in e) x += (w[e.metric.path] ?? 0) * e.metric.delta;
  return roundTo(x / (Math.abs(x) + 2), 3);
}

/** A template just fired: it becomes a story (or a repeat of one, with less novelty). */
export function injectStory(
  s: WorldState,
  content: ContentBundle,
  t: EventTemplateDef,
  subject: string | null,
  eventId: EventId | null,
): Story {
  const A = content.press.attention;
  const repeats = s.info.attention.filter(
    (x) => x.template === t.id && x.subject === subject && s.tick - x.bornTick < A.noveltyWindow,
  ).length;
  const story: Story = {
    id: `story:${s.info.nextSeq++}`,
    template: t.id,
    domain: t.domain,
    severity: t.severity,
    subject,
    heat: A.injectBySeverity[t.severity],
    novelty: roundTo(detPow(A.repeatNovelty, repeats), 4),
    valence: valenceOf(content, t),
    bornTick: s.tick,
    eventId,
    buried: false,
    coverUp: false,
  };
  s.info.attention.push(story);
  if (s.info.attention.length > A.keep) {
    s.info.attention.sort((a, b) => b.heat - a.heat || (a.id < b.id ? -1 : 1));
    s.info.attention = s.info.attention.slice(0, A.keep);
  }
  return story;
}

/** Each story's share of attention; shares sum to 1 over the stories given. */
export function attentionShares(stories: readonly Story[], gamma: number): Map<string, number> {
  const out = new Map<string, number>();
  let total = 0;
  for (const x of stories) total += detPow(Math.max(0, x.heat), gamma);
  for (const x of stories)
    out.set(x.id, total > 0 ? detPow(Math.max(0, x.heat), gamma) / total : 0);
  return out;
}

/** Approval points a story can move at full tone: impact = base * min(1, k * share * novelty). */
export function storyImpact(content: ContentBundle, story: Story, share: number): number {
  const A = content.press.attention;
  const cover = story.coverUp ? content.info.handling.bury.coverUp : 1;
  return A.impactBySeverity[story.severity] * Math.min(1, A.k * share * story.novelty) * cover;
}

/** How an outlet frames a story, -1 (hostile) .. 1 (friendly). */
export function toneOf(
  s: WorldState,
  content: ContentBundle,
  o: PressOutlet,
  story: Story,
): number {
  const F = content.press.framing;
  let stance = 0;
  if (o.owner === 'state') stance = 1 - s.nation.society.mediaFreedom / 100;
  else if (o.owner !== 'independent') {
    const tension = s.tension[o.owner as FactionId]?.value ?? 40;
    stance = 0.4 - tension / 100;
  }
  const fit = 1 - distance(o.ideology, s.coalitionSys.policy) / MAX_DIST;
  const neglect = s.tick - s.info.pressActionTick > F.neglectCycles ? F.neglectPenalty : 0;
  const tone =
    F.factWeight * story.valence +
    F.ownerWeight * stance * (1 - o.independence) +
    F.fitWeight * (fit - 0.5) * 2 +
    F.accessWeight * (o.access - 0.5) * 2 +
    o.pressure +
    (o.frameBias[story.domain] ?? 0) -
    neglect;
  return roundTo(clamp(tone, -1, 1), 3) + 0;
}

function outletsSorted(s: WorldState): PressOutlet[] {
  return Object.keys(s.info.outlets)
    .sort()
    .map((k) => s.info.outlets[k as OutletId])
    .filter((x): x is PressOutlet => x !== undefined);
}

/** Each bloc's media diet: outlet weights by reach and ideological closeness, summing to 1. */
export function mediaDiet(s: WorldState): Record<string, Record<string, number>> {
  const outlets = outletsSorted(s);
  const out: Record<string, Record<string, number>> = {};
  for (const b of s.politics.blocs) {
    const raw = outlets.map(
      (o) => o.circulation * (1 - distance(o.ideology, b.ideology) / MAX_DIST),
    );
    const total = raw.reduce((n, x) => n + x, 0) || 1;
    out[b.id] = Object.fromEntries(outlets.map((o, i) => [o.id, (raw[i] ?? 0) / total]));
  }
  return out;
}

/** Aftermath: front pages, framed opinion by bloc, then heat decays. */
export function pressUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter,
  cause: GameEvent,
): void {
  const P = content.press;
  const live = s.info.attention.filter((x) => !x.buried);
  const shares = attentionShares(live, P.attention.gamma);
  const outlets = outletsSorted(s);
  const byHeat = [...live].sort((a, b) => b.heat - a.heat || (a.id < b.id ? -1 : 1));
  const top = byHeat.slice(0, P.frontPage.stories);

  // Front pages: what each outlet leads with, and how it frames it.
  const pages: FrontPage['pages'] = outlets.map((o) => ({
    outlet: o.id,
    stories: top.map((x) => ({
      storyId: x.id,
      template: x.template,
      tone: toneOf(s, content, o, x),
      spun: false,
    })),
  }));
  // One headline in the cycle is spun: pushed against what the facts say. Papers with less
  // credibility are likelier to do it.
  if (top.length > 0 && pages.length > 0) {
    const r = rngStream(s.rng, 'press').fork(`${s.tick}`);
    const weights = outlets.map((o) => 1 - o.credibility + 0.05);
    const total = weights.reduce((n, x) => n + x, 0);
    let x = r.next() * total;
    let at = 0;
    for (; at < weights.length - 1; at++) {
      x -= weights[at] ?? 0;
      if (x < 0) break;
    }
    const lead = pages[at]?.stories[0];
    const story = top[0];
    if (lead && story) {
      const push = story.valence >= 0 ? -P.frontPage.spinTone : P.frontPage.spinTone;
      lead.tone = roundTo(clamp(lead.tone + push, -1, 1), 3) + 0;
      lead.spun = true;
    }
  }

  // Opinion: each bloc reads its diet; national approval follows the blocs by size.
  const diet = mediaDiet(s);
  let national = 0;
  for (const b of s.politics.blocs) {
    let mood = 0;
    for (const page of pages) {
      const w = diet[b.id]?.[page.outlet] ?? 0;
      for (const st of page.stories) {
        const story = live.find((x) => x.id === st.storyId);
        if (!story) continue;
        mood += w * st.tone * storyImpact(content, story, shares.get(story.id) ?? 0);
      }
    }
    const prev = s.info.opinion[b.id] ?? 0;
    s.info.opinion[b.id] = roundTo(prev * (1 - P.framing.moodFade) + mood, 3) + 0;
    national += (b.size / 100) * mood;
  }
  const soc = s.nation.society;
  soc.approval = roundTo(clamp(soc.approval + national, 0, 100), 2) + 0;

  const crowding = roundTo(
    s.info.attention.reduce((n, x) => n + x.heat, 0),
    3,
  );
  s.info.frontPages.push({ tick: s.tick, crowding, pages });
  if (s.info.frontPages.length > P.frontPage.keep)
    s.info.frontPages.splice(0, s.info.frontPages.length - P.frontPage.keep);
  emitter.emitFollowUp(cause, 'FrontPagePrinted', {
    stories: top.length,
    approvalShift: roundTo(national, 3),
  });

  // Heat decays by domain half-life; cold stories leave the agenda; threats wear off.
  for (const x of s.info.attention) {
    const hl = P.attention.halfLife[x.domain] ?? 2;
    x.heat = roundTo(x.heat * detPow(0.5, 1 / hl), 4);
  }
  s.info.attention = s.info.attention.filter((x) => x.heat >= P.attention.floorHeat);
  for (const o of outlets)
    o.pressure = roundTo(o.pressure * (1 - P.actions.threaten.pressureFade), 3) + 0;
}

/** A press action. Returns an error message, or null on success. */
export function pressAction(
  s: WorldState,
  content: ContentBundle,
  outletId: string,
  action: PressActionKind,
  emitter: Emitter,
  emitTemplate: (templateId: string) => void,
): string | null {
  const A = content.press.actions;
  const o = s.info.outlets[outletId as OutletId];
  if (!o && action !== 'regulate' && action !== 'pressConference')
    return `unknown outlet ${outletId}`;
  const attention = A[action].attention;
  const elite =
    action === 'threaten' ? A.threaten.elite : action === 'regulate' ? A.regulate.elite : 0;
  if (s.player.attention < attention) return 'not enough Attention';
  if (s.player.capitals.elite < elite) return 'not enough capital';
  s.player.attention -= attention;
  s.player.capitals.elite -= elite;
  s.player.capital = s.player.capitals.public + s.player.capitals.elite;
  const soc = s.nation.society;
  switch (action) {
    case 'grantAccess':
      if (o) o.access = roundTo(clamp(o.access + A.grantAccess.delta, 0, 1), 3);
      break;
    case 'denyAccess':
      if (o) o.access = roundTo(clamp(o.access + A.denyAccess.delta, 0, 1), 3);
      break;
    case 'exclusive':
      for (const x of outletsSorted(s))
        x.access = roundTo(
          clamp(x.access + (x.id === o?.id ? A.exclusive.delta : A.exclusive.others), 0, 1),
          3,
        );
      break;
    case 'threaten':
      if (o) {
        // A pliant outlet falls in line for a while; an independent one turns on you.
        o.pressure = roundTo(
          o.independence > A.threaten.defiantAbove
            ? o.pressure - A.threaten.pressure
            : o.pressure + A.threaten.pressure,
          3,
        );
        if (o.independence > A.threaten.defiantAbove)
          o.access = roundTo(clamp(o.access - 0.2, 0, 1), 3);
      }
      soc.mediaFreedom = roundTo(clamp(soc.mediaFreedom + A.threaten.mediaFreedom, 0, 100), 2);
      break;
    case 'regulate':
      soc.mediaFreedom = roundTo(clamp(soc.mediaFreedom + A.regulate.mediaFreedom, 0, 100), 2);
      for (const x of outletsSorted(s))
        x.independence = roundTo(clamp(x.independence + A.regulate.independence, 0, 1), 3);
      for (const n of Object.keys(s.world.nations).sort()) {
        const nat = s.world.nations[n as keyof typeof s.world.nations];
        if (nat)
          nat.relationToPlayer.trust = roundTo(
            nat.relationToPlayer.trust + A.regulate.foreignTrust,
            2,
          );
      }
      break;
    case 'pressConference':
      emitTemplate(A.pressConference.template);
      break;
  }
  s.info.pressActionTick = s.tick;
  emitter.emit('PressActionTaken', { outlet: outletId, action }, { actors: [s.player.actorId] });
  return null;
}
