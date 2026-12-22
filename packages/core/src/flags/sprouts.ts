/**
 * Sprout rules (section 15). Each Aftermath: emissions that fall due go out, then every rule
 * whose conditions hold rolls its chance on the 'sprouts' stream; a success is recorded with
 * its probability breakdown and scheduled after its delay. A rule's `{var}` segments bind to
 * the matching flags' keys, so one rule can fire separately for each subject. Hidden flags a
 * sprout read become visible when it fires (the post-hoc explanation). Scenario starts are
 * recorded as `scenario_request:<id>` flags, which the scenario framework consumes.
 */
import type { ContentBundle, SproutDef } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { clamp } from '../math';
import { evaluate, parseConditionCached } from '../plans/condition';
import { rngStream } from '../rng';
import type { ActorId, PartyId, ScheduledId } from '../state/ids';
import { brand } from '../state/ids';
import type {
  ButterflyState,
  Flag,
  FlagSubject,
  ProbabilityTerm,
  WorldState,
} from '../state/types';
import { readMetric } from '../telemetry';
import { flagsSorted, plantFlag } from './index';
import { applyMetric, emitTemplate, fill } from './templates';

export function emptyButterfly(): ButterflyState {
  return {
    sprouts: { cooldowns: {}, history: [] },
    scenarios: [],
    events: { open: [], history: [] },
    nextSeq: 0,
  };
}

type Binding = Record<string, string>;

const reCache = new Map<string, { re: RegExp; vars: string[] }>();
/** `a:{x}:b` -> a regex whose groups capture each `{var}` (one or more key segments). */
function patternRe(pattern: string): { re: RegExp; vars: string[] } {
  const hit = reCache.get(pattern);
  if (hit) return hit;
  const vars: string[] = [];
  const body = pattern
    .split(':')
    .map((seg) => {
      const m = /^\{([a-zA-Z_]+)\}$/.exec(seg);
      if (m) {
        vars.push(m[1] ?? '');
        return '(.+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join(':');
  const out = { re: new RegExp(`^${body}$`), vars };
  reCache.set(pattern, out);
  return out;
}

function bindingKey(b: Binding): string {
  return Object.keys(b)
    .sort()
    .map((k) => `${k}=${b[k]}`)
    .join('&');
}

function metricValue(s: WorldState, path: string): number | null {
  try {
    return readMetric(s, path);
  } catch {
    return null;
  }
}

function actorTrait(s: WorldState, id: string, trait: string): number | null {
  const a = s.actors[id as ActorId];
  if (!a) return null;
  const v = (a.traits as unknown as Record<string, number>)[trait];
  return typeof v === 'number' ? v : null;
}

/** Every binding under which all of a rule's conditions hold (capped), with the flags read. */
export function sproutBindings(
  s: WorldState,
  content: ContentBundle,
  def: SproutDef,
): { binding: Binding; read: Flag[] }[] {
  let cands: { binding: Binding; read: Flag[] }[] = [{ binding: {}, read: [] }];
  const flags = flagsSorted(s.flags);
  for (const cond of def.when.all) {
    const next: { binding: Binding; read: Flag[] }[] = [];
    for (const c of cands) {
      if ('flag' in cond) {
        const pattern = fill(cond.flag.key, c.binding);
        const { re, vars } = patternRe(pattern);
        for (const f of flags) {
          if (f.strength < cond.flag.minStrength) continue;
          const m = re.exec(f.key);
          if (!m) continue;
          const b = { ...c.binding };
          vars.forEach((v, i) => (b[v] = m[i + 1] ?? ''));
          next.push({ binding: b, read: [...c.read, f] });
          if (vars.length === 0) break;
        }
      } else if ('actor' in cond) {
        const v = actorTrait(s, fill(cond.actor.id, c.binding), cond.actor.trait);
        if (v === null) continue;
        if (cond.actor.gte !== undefined && v < cond.actor.gte) continue;
        if (cond.actor.lte !== undefined && v > cond.actor.lte) continue;
        next.push(c);
      } else if ('metric' in cond) {
        const v = metricValue(s, cond.metric.path);
        if (v === null) continue;
        if (cond.metric.gte !== undefined && v < cond.metric.gte) continue;
        if (cond.metric.lte !== undefined && v > cond.metric.lte) continue;
        next.push(c);
      } else if ('scenario' in cond) {
        const who = cond.scenario.involves ? fill(cond.scenario.involves, c.binding) : null;
        const ok = s.butterfly.scenarios.some(
          (sc) =>
            sc.def === cond.scenario.id &&
            sc.outcome === null &&
            (!cond.scenario.state || cond.scenario.state.includes(sc.state)) &&
            (who === null || Object.values(sc.roles).includes(who)),
        );
        if (ok) next.push(c);
      } else {
        const ast = parseConditionCached(fill(cond.condition, c.binding));
        if (evaluate(ast, { state: s, events: [], plan: null })) next.push(c);
      }
    }
    cands = next.slice(0, content.butterfly.sprouts.maxBindings);
    if (cands.length === 0) break;
  }
  return cands;
}

/**
 * Chance with a labelled breakdown (base plus each modifier that applied). `coupling` is the
 * difficulty tier's cascade coupling (section 17): how readily one consequence leads to the next.
 */
export function sproutChance(
  s: WorldState,
  def: SproutDef,
  binding: Binding,
  coupling = 1,
): { p: number; breakdown: ProbabilityTerm[] } {
  const breakdown: ProbabilityTerm[] = [{ source: 'base', value: def.chance.base }];
  for (const m of def.chance.modifiers) {
    if ('flag' in m) {
      const key = fill(m.flag, binding);
      const id = s.flags.byKey[key];
      const f = id ? s.flags.byId[id] : undefined;
      if (f) breakdown.push({ source: `flag:${key}`, value: m.perStrength * f.strength });
    } else if ('metric' in m) {
      const v = metricValue(s, m.metric);
      if (v === null) continue;
      const hit = (m.gt === undefined || v > m.gt) && (m.lt === undefined || v < m.lt);
      if (hit) breakdown.push({ source: `metric:${m.metric}`, value: m.add });
    } else {
      const id = fill(m.actor, binding);
      const v = actorTrait(s, id, m.trait);
      if (v !== null)
        breakdown.push({ source: `actor:${id}.${m.trait}`, value: (m.per * (v - m.pivot)) / 100 });
    }
  }
  const sum = breakdown.reduce((n, t) => n + t.value, 0);
  if (coupling !== 1 && sum > 0)
    breakdown.push({ source: 'tier:cascadeCoupling', value: sum * (coupling - 1) });
  const p = clamp(
    breakdown.reduce((n, t) => n + t.value, 0),
    0,
    1,
  );
  return { p: Math.round(p * 1e6) / 1e6, breakdown };
}

function subjectsOf(s: WorldState, binding: Binding): FlagSubject[] {
  return Object.values(binding)
    .filter((v) => s.actors[v as ActorId] || s.parties[v as PartyId])
    .sort() as FlagSubject[];
}

/** Carry out a fired rule's emissions. */
function emitSprout(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
  def: SproutDef,
  binding: Binding,
): GameEvent | null {
  let first: GameEvent | null = null;
  for (const e of def.emit) {
    if ('event' in e) {
      const subject = e.subject ? fill(e.subject, binding) : null;
      const ev = emitTemplate(
        s,
        content,
        emitter,
        cause,
        e.event,
        subject,
        `sprout:${def.id}`,
        binding,
      );
      first ??= ev;
    } else if ('plantFlag' in e) {
      plantFlag(
        s.flags,
        {
          key: fill(e.plantFlag.key, binding),
          subjects: subjectsOf(s, binding),
          strength: e.plantFlag.strength,
          visible: e.plantFlag.visible,
          ttl: null,
          halfLife: e.plantFlag.halfLife,
          source: first?.id ?? null,
        },
        s.tick,
        content.tunables.flags.replantGain,
      );
    } else if ('metric' in e) {
      applyMetric(s, content, e.metric.path, e.metric.delta);
    } else {
      plantFlag(
        s.flags,
        {
          key: `scenario_request:${e.startScenario.id}`,
          subjects: subjectsOf(s, binding),
          strength: 1,
          visible: false,
          ttl: null,
          halfLife: null,
          source: first?.id ?? null,
          data: Object.fromEntries(
            Object.entries(e.startScenario.roles).map(([k, v]) => [`role.${k}`, fill(v, binding)]),
          ),
        },
        s.tick,
        content.tunables.flags.replantGain,
      );
    }
  }
  return first;
}

/** Aftermath: emit what is due, then evaluate every rule. */
export function sproutUpkeep(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter | null,
  cause: GameEvent | null,
): void {
  const B = content.butterfly.sprouts;
  const coupling = content.difficulty.tiers[s.difficulty.tier].cascadeCoupling;
  // 1. Due emissions.
  const due = s.scheduled.filter((x) => x.kind === 'sprout' && x.dueTick <= s.tick);
  if (due.length > 0)
    s.scheduled = s.scheduled.filter((x) => !(x.kind === 'sprout' && x.dueTick <= s.tick));
  for (const item of due.sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const def = content.sprouts.find((d) => d.id === item.data['sprout']);
    if (!def) continue;
    const binding = JSON.parse(String(item.data['binding'] ?? '{}')) as Binding;
    const ev = emitSprout(s, content, emitter, cause, def, binding);
    const rec = s.butterfly.sprouts.history.find(
      (r) => !r.emitted && r.sprout === def.id && bindingKey(r.binding) === bindingKey(binding),
    );
    if (rec) {
      rec.emitted = true;
      rec.event = ev?.id ?? null;
    }
  }
  // 2. Evaluate.
  const cd = s.butterfly.sprouts.cooldowns;
  for (const def of [...content.sprouts].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    for (const { binding, read } of sproutBindings(s, content, def)) {
      const key = `${def.id}|${bindingKey(binding)}`;
      if ((cd[key] ?? -1) > s.tick) continue;
      const { p, breakdown } = sproutChance(s, def, binding, coupling);
      const fork = rngStream(s.rng, 'sprouts').fork(`${s.tick}|${key}`);
      if (fork.next() >= p) continue;
      cd[key] = s.tick + Math.max(1, def.cooldown);
      const span = def.delay.max - def.delay.min;
      const delay = def.delay.min + (span > 0 ? Math.floor(fork.next() * (span + 1)) : 0);
      const fired = emitter
        ? cause
          ? emitter.emitFollowUp(
              cause,
              'SproutFired',
              { sprout: def.id, binding, p, breakdown, dueTick: s.tick + delay },
              { actors: [s.player.actorId] },
            )
          : emitter.emit(
              'SproutFired',
              { sprout: def.id, binding, p, breakdown, dueTick: s.tick + delay },
              { actors: [s.player.actorId] },
            )
        : null;
      // The post-hoc explanation: hidden flags this rule read come to light.
      for (const f of read)
        if (!f.visible) {
          f.visible = true;
          if (emitter && fired)
            emitter.emitFollowUp(
              fired,
              'FlagRevealed',
              { key: f.key, by: def.id },
              { actors: [s.player.actorId] },
            );
        }
      const record = {
        tick: s.tick,
        sprout: def.id,
        binding,
        p,
        breakdown,
        dueTick: s.tick + delay,
        emitted: false,
        event: null,
      };
      s.butterfly.sprouts.history = [...s.butterfly.sprouts.history, record].slice(-B.historySize);
      if (delay === 0) {
        const ev = emitSprout(s, content, emitter, fired ?? cause, def, binding);
        const rec = s.butterfly.sprouts.history[s.butterfly.sprouts.history.length - 1];
        if (rec) {
          rec.emitted = true;
          rec.event = ev?.id ?? null;
        }
      } else {
        s.scheduled.push({
          id: brand<ScheduledId>(`sched:sprout:${s.butterfly.nextSeq++}`),
          kind: 'sprout',
          dueTick: s.tick + delay,
          data: { sprout: def.id, binding: JSON.stringify(binding) },
          causedBy: fired?.id ?? null,
        });
      }
    }
  }
  // Cooldowns that have run out are dropped to keep state small.
  const live: Record<string, number> = {};
  for (const k of Object.keys(cd).sort()) if ((cd[k] ?? 0) > s.tick) live[k] = cd[k] ?? 0;
  s.butterfly.sprouts.cooldowns = live;
}
