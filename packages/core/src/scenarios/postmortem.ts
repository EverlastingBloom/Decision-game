/**
 * Cascade tracker and post-mortem builder (section 15, data only; the screen is M8).
 *
 * The causal graph is already in state: every flag remembers the event that planted it
 * (`source`), the verb history carries those event ids, laws are named by the flags they
 * plant, and every sprout and scenario step stores its probability breakdown. Walking back:
 * each breakdown term that reads a flag credits the flag's origin (a verb, a law, a broken
 * promise) with that much probability, and a flag a fired sprout needed at all credits its
 * origin with the whole firing probability. The top choices by total contribution are the
 * pivotal ones, each with the "if you had..." alternatives that existed: the outs of the
 * scenarios that ran.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { fill } from '../flags/templates';
import type { BillId } from '../state/ids';
import type { Flag, WorldState } from '../state/types';

export interface PivotalChoice {
  tick: number;
  kind: 'verb' | 'law' | 'promise' | 'event';
  /** A stable reference: the verb event id, the bill id, or the flag key. */
  ref: string;
  label: string;
  /** Total probability this choice added to later steps (sum of breakdown terms). */
  contribution: number;
  /** The sprouts and scenario steps it fed, in order. */
  via: string[];
  /** Verbs that could have changed course (the outs of the scenarios that ran). */
  alternatives: string[];
}

export interface PostMortem {
  ended: boolean;
  cause: string | null;
  tick: number;
  /** Scenarios that ran, with their endings. */
  scenarios: { def: string; outcome: string | null; path: string[] }[];
  pivotal: PivotalChoice[];
}

interface Origin {
  kind: PivotalChoice['kind'];
  ref: string;
  label: string;
  tick: number;
}

function originOf(s: WorldState, f: Flag): Origin {
  const verb = f.source ? s.verbs.history.find((v) => v.event === f.source) : undefined;
  if (verb && verb.side === 'player')
    return {
      kind: 'verb',
      ref: verb.event,
      label: `${verb.verb} on ${verb.targetKey}`,
      tick: verb.tick,
    };
  const bill = [...s.laws.enacted, ...s.laws.pipeline].find((b) =>
    f.subjects.includes(b.id as BillId),
  );
  if (bill)
    return {
      kind: 'law',
      ref: bill.id,
      label: bill.title,
      tick: bill.enactedTick ?? f.plantedTick,
    };
  if (f.key.startsWith('broke_promise:'))
    return {
      kind: 'promise',
      ref: f.key,
      label: `promise broken to ${f.key.slice(14)}`,
      tick: f.plantedTick,
    };
  return { kind: 'event', ref: f.key, label: f.key, tick: f.plantedTick };
}

export function buildPostMortem(s: WorldState, content: ContentBundle): PostMortem {
  const credit = new Map<string, { origin: Origin; value: number; via: string[] }>();
  const add = (key: string, value: number, via: string): void => {
    if (value <= 0) return;
    const id = s.flags.byKey[key];
    const f = id ? s.flags.byId[id] : undefined;
    if (!f) return;
    const o = originOf(s, f);
    const cur = credit.get(o.ref) ?? { origin: o, value: 0, via: [] };
    cur.value += value;
    if (!cur.via.includes(via)) cur.via.push(via);
    credit.set(o.ref, cur);
  };

  // Sprouts: the flags they needed (the whole p) and the flag terms of their breakdown.
  for (const rec of s.butterfly.sprouts.history) {
    const def = content.sprouts.find((d) => d.id === rec.sprout);
    if (!def) continue;
    const via = `sprout ${rec.sprout} (cycle ${rec.tick})`;
    for (const c of def.when.all) if ('flag' in c) add(fill(c.flag.key, rec.binding), rec.p, via);
    for (const t of rec.breakdown)
      if (t.source.startsWith('flag:')) add(t.source.slice(5), t.value, via);
  }
  // Scenario steps: condition terms that read a flag.
  for (const sc of s.butterfly.scenarios)
    for (const h of sc.history)
      for (const t of h.breakdown) {
        const m = /flag:([A-Za-z0-9_:{}]+)/.exec(t.source);
        if (m?.[1]) add(fill(m[1], sc.roles), t.value, `${sc.def} → ${h.state} (cycle ${h.tick})`);
      }

  const alternatives = new Set<string>();
  for (const sc of s.butterfly.scenarios) {
    const def = content.scenarios.find((d) => d.id === sc.def);
    for (const st of Object.values(def?.states ?? {}))
      for (const o of st.outs) for (const v of o.verbs) alternatives.add(v);
  }
  const alts =
    alternatives.size > 0
      ? [...alternatives].sort()
      : [...content.butterfly.postMortem.fallbackAlternatives];

  const pivotal = [...credit.values()]
    .sort(
      (a, b) =>
        b.value - a.value ||
        a.origin.tick - b.origin.tick ||
        (a.origin.ref < b.origin.ref ? -1 : 1),
    )
    .slice(0, content.butterfly.postMortem.top)
    .map((c) => ({
      tick: c.origin.tick,
      kind: c.origin.kind,
      ref: c.origin.ref,
      label: c.origin.label,
      contribution: Math.round(c.value * 1000) / 1000,
      via: c.via.slice(0, 6),
      alternatives: alts,
    }));

  return {
    ended: s.gameOver !== null,
    cause: s.gameOver?.cause ?? null,
    tick: s.gameOver?.tick ?? s.tick,
    scenarios: s.butterfly.scenarios.map((sc) => ({
      def: sc.def,
      outcome: sc.outcome,
      path: sc.history.map((h) => h.state),
    })),
    pivotal,
  };
}
