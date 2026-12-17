/**
 * Event templates in play (section 15): apply a template's effects and tell the world. Used by
 * sprouts, scenarios (tripwires, outcomes), and the systemic generator.
 */
import type { ContentBundle, EventTemplateDef } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { clamp } from '../math';
import type { ActorId, EventId, NationId, OutletId, PartyId, RegionId } from '../state/ids';
import type { FlagSubject, WorldState } from '../state/types';
import { readMetric, writeMetric } from '../telemetry';
import { injectStory } from '../info/press';
import { plantFlag } from './index';

export type TemplateEffect = NonNullable<EventTemplateDef['effects']>[number];

export function templateDef(content: ContentBundle, id: string): EventTemplateDef | undefined {
  return content.events.find((e) => e.id === id);
}

/** How clearly the player sees something about `subject`: observation level / 4 (0..1). */
export function clarityOf(s: WorldState, subject: string | null): number {
  if (!subject) return 0.5;
  const a = s.actors[subject as ActorId];
  if (a) return a.observation / 4;
  const p = s.parties[subject as PartyId];
  if (p) return (s.info.observation[`party:${subject}`]?.level ?? 0) / 4;
  return 0.5;
}

/** Fill `{var}` placeholders from a binding. */
export function fill(text: string, binding: Readonly<Record<string, string>>): string {
  return text.replace(/\{([a-zA-Z_]+)\}/g, (m, k: string) => binding[k] ?? m);
}

/** A one-shot metric change, clamped to the content ranges (percent fields to 0..100). */
export function applyMetric(
  s: WorldState,
  content: ContentBundle,
  path: string,
  delta: number,
): number {
  const before = readMetric(s, path);
  const range = content.economy.ranges[path];
  const pct = path.startsWith('society.') || path.startsWith('security.');
  const next = range
    ? clamp(before + delta, range[0], range[1])
    : pct
      ? clamp(before + delta, 0, 100)
      : before + delta;
  if (path === 'econ.debtToGdp') {
    // M10 slice 7 (D-122): debt/GDP is derived (the debt identity). A change to it is new (or
    // forgiven) debt, so the stock moves and the ratio is recomputed from it.
    const e = s.nation.econ;
    e.debt = Math.max(0, (next * e.gdp) / 100);
    e.debtToGdp = (e.debt / e.gdp) * 100;
    return e.debtToGdp - before;
  }
  writeMetric(s, path, next);
  return next - before;
}

const pct = (v: number): number => Math.round(clamp(v, 0, 100) * 100) / 100;

/**
 * M10 slice 6c (D-120): move a number on an entity a scenario role names (a region, a foreign
 * nation, an outlet, an actor), on the courts, or on the player. Percent fields clamp to 0..100,
 * an outlet's (independence, credibility) to 0..1. Unknown refs and fields that
 * kind does not carry are ignored (content lint checks the field names).
 */
export function applyEntity(s: WorldState, ref: string, field: string, delta: number): void {
  if (ref === 'courts') {
    const c = s.institutions.courts;
    if (field === 'independence') c.independence = pct(c.independence + delta);
    else if (field === 'packed' && delta !== 0) c.packed = delta > 0;
    return;
  }
  if (ref === 'player') {
    if (field === 'slide') s.player.slide = pct(s.player.slide + delta);
    return;
  }
  const region = s.nation.society.regions[ref as RegionId];
  if (region) {
    if (field === 'separatism' || field === 'unrest') region[field] = pct(region[field] + delta);
    return;
  }
  const nation = s.world.nations[ref as NationId];
  if (nation) {
    if (field === 'border') {
      const t = s.nation.security.borderTension;
      t[ref as NationId] = pct((t[ref as NationId] ?? 0) + delta);
    } else if (field === 'tension' || field === 'trust')
      nation.relationToPlayer[field] = pct(nation.relationToPlayer[field] + delta);
    return;
  }
  const outlet = s.info.outlets[ref as OutletId];
  if (outlet) {
    if (field === 'independence' || field === 'credibility')
      outlet[field] = Math.round(clamp(outlet[field] + delta, 0, 1) * 1000) / 1000;
    return;
  }
  const actor = s.actors[ref as ActorId];
  if (actor && (field === 'ambition' || field === 'loyalty' || field === 'foreignInfluence'))
    actor.traits[field] = pct(actor.traits[field] + delta);
}

export function applyEffects(
  s: WorldState,
  content: ContentBundle,
  effects: readonly TemplateEffect[],
  binding: Readonly<Record<string, string>>,
  subjects: FlagSubject[],
  source: EventId | null,
): void {
  for (const e of effects) {
    if ('metric' in e) applyMetric(s, content, e.metric.path, e.metric.delta);
    else if ('entity' in e)
      applyEntity(s, fill(e.entity.ref, binding), e.entity.field, e.entity.delta);
    else
      plantFlag(
        s.flags,
        {
          key: fill(e.plantFlag.key, binding),
          subjects,
          strength: e.plantFlag.strength,
          visible: e.plantFlag.visible,
          ttl: null,
          halfLife: e.plantFlag.halfLife,
          source,
        },
        s.tick,
        content.tunables.flags.replantGain,
      );
  }
}

/** Emit a template: its effects apply and a SystemicEvent tells the world. */
export function emitTemplate(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
  templateId: string,
  subject: string | null,
  source: string,
  binding: Readonly<Record<string, string>> = {},
): GameEvent | null {
  const t = templateDef(content, templateId);
  if (!t) return null;
  const data = {
    template: t.id,
    domain: t.domain,
    severity: t.severity,
    subject,
    warning: t.warning,
    clarity: Math.round(clarityOf(s, subject) * 100) / 100,
    source,
  };
  const actors =
    subject && (s.actors[subject as ActorId] || s.parties[subject as PartyId])
      ? [subject as ActorId]
      : [s.player.actorId];
  const ev = emitter
    ? cause
      ? emitter.emitFollowUp(cause, 'SystemicEvent', data, { actors })
      : emitter.emit('SystemicEvent', data, { actors })
    : null;
  const subjects: FlagSubject[] =
    subject && (s.actors[subject as ActorId] || s.parties[subject as PartyId])
      ? [subject as FlagSubject]
      : [];
  applyEffects(s, content, t.effects, binding, subjects, ev?.id ?? null);
  // M8 (Y5): every event becomes a story competing for attention.
  injectStory(s, content, t, subject, ev?.id ?? null);
  s.butterfly.events.history = [
    ...s.butterfly.events.history,
    { tick: s.tick, template: t.id, domain: t.domain },
  ].slice(-content.butterfly.sprouts.historySize);
  return ev;
}
