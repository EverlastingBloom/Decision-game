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
 *
 * M9 (section 17) completes it: a timeline; the habits that killed you (the axes the world
 * learned, who learned them, and when, and which counters fired); what you did not know (the
 * true odds at each pivotal choice, every scenario's true chances that cycle, planted intel,
 * hidden goals, the baits set for you); and the knowledge this run unlocked.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { counterLabel } from '../dossier/counters';
import { fill } from '../flags/templates';
import type { BillId, PartyId } from '../state/ids';
import type { Flag, WorldState } from '../state/types';
import { label, type Label } from '../text';
import { parseTargetKey, targetLabel } from '../verbs/targets';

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
  // ---- M9 (section 17) ----
  /** The main events, by cycle and domain (systemic events, scenario steps, pivotal choices). */
  timeline: {
    tick: number;
    kind: 'event' | 'scenario' | 'choice';
    label: string;
    domain: string;
  }[];
  /** Habits that killed you: what you were, who learned it, and the counters that answered. */
  habits: {
    axis: string;
    truth: number;
    learnedBy: { observer: string; value: number; confidence: number; lastSeenTick: number }[];
  }[];
  counters: { id: string; label: string; fired: number; firstTick: number; channels: string[] }[];
  /** What you did not know at the time, revealed now. */
  unknowns: {
    /** Per pivotal choice: its true chance, and every running scenario's true odds that cycle. */
    atChoices: { ref: string; tick: number; p: number | null; scenarios: ScenarioOdds[] }[];
    plantedIntel: {
      id: string;
      topic: string;
      subject: string;
      source: string;
      verified: boolean;
    }[];
    secretGoals: { actor: string; name: string; goal: string; weight: number }[];
    baits: { id: string; label: string; tick: number; taken: boolean | null }[];
  };
  /** Field Manual notes first made this run. */
  knowledgeUnlocked: { id: string; category: string }[];
}

export interface ScenarioOdds {
  def: string;
  state: string;
  next: { to: string; p: number }[];
}

interface Origin {
  kind: PivotalChoice['kind'];
  ref: string;
  label: string;
  tick: number;
}

/** "Bluff on Mira Kade": the target by name, or the verb alone when it has none. */
function choiceLabel(s: WorldState, content: ContentBundle, verb: string, key: string): Label {
  const name = label(`verb.${verb}.label`);
  const target = parseTargetKey(key);
  if (!target || target.kind === 'secret') return label('postmortem.choicePlain', { verb: name });
  const who =
    target.kind === 'public'
      ? label('target.public')
      : target.kind === 'institution'
        ? label(`institution.${target.id}`)
        : targetLabel(s, content, target);
  return label('postmortem.choice', { verb: name, target: who });
}

const partyName = (s: WorldState, id: string): string => s.parties[id as PartyId]?.name ?? id;

/** A sprout is known by the first event it sets off. */
function sproutLabel(content: ContentBundle, def: ContentBundle['sprouts'][number]): Label {
  const first = def.emit.find((e) => 'event' in e);
  const ev = first && 'event' in first ? content.events.find((x) => x.id === first.event) : null;
  return ev ? label(ev.labelKey) : def.id;
}

function originOf(s: WorldState, content: ContentBundle, f: Flag): Origin {
  const verb = f.source ? s.verbs.history.find((v) => v.event === f.source) : undefined;
  if (verb && verb.side === 'player')
    return {
      kind: 'verb',
      ref: verb.event,
      label: choiceLabel(s, content, verb.verb, verb.targetKey),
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
      label: label('postmortem.promise', {
        who: partyName(s, f.key.slice('broke_promise:'.length)),
      }),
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
    const o = originOf(s, content, f);
    const cur = credit.get(o.ref) ?? { origin: o, value: 0, via: [] };
    cur.value += value;
    if (!cur.via.includes(via)) cur.via.push(via);
    credit.set(o.ref, cur);
  };

  // Sprouts: the flags they needed (the whole p) and the flag terms of their breakdown.
  for (const rec of s.butterfly.sprouts.history) {
    const def = content.sprouts.find((d) => d.id === rec.sprout);
    if (!def) continue;
    const via = label('postmortem.via.sprout', {
      event: sproutLabel(content, def),
      tick: rec.tick,
      id: rec.sprout,
    });
    for (const c of def.when.all) if ('flag' in c) add(fill(c.flag.key, rec.binding), rec.p, via);
    for (const t of rec.breakdown)
      if (t.source.startsWith('flag:')) add(t.source.slice(5), t.value, via);
  }
  // Scenario steps: condition terms that read a flag.
  for (const sc of s.butterfly.scenarios)
    for (const h of sc.history)
      for (const t of h.breakdown) {
        const m = /flag:([A-Za-z0-9_:{}]+)/.exec(t.source);
        if (m?.[1])
          add(
            fill(m[1], sc.roles),
            t.value,
            label('postmortem.via.scenario', {
              scenario: label(`scenario.${sc.def}`),
              state: label(`scenario.state.${h.state}`),
              tick: h.tick,
            }),
          );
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

  const P = content.butterfly.postMortem;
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
    timeline: timeline(s, pivotal, P.timeline),
    habits: habits(s, P.habitMin, P.learnedMinConfidence, P.learnedPerHabit),
    counters: countersFired(s, content),
    unknowns: {
      atChoices: pivotal.map((c) => ({
        ref: c.ref,
        tick: c.tick,
        p: s.verbs.history.find((v) => v.event === c.ref)?.p ?? null,
        scenarios: oddsAt(s, c.tick),
      })),
      plantedIntel: s.info.reports
        .filter((r) => r.planted)
        .map((r) => ({
          id: r.id,
          topic: r.claim.topic,
          subject: String(r.claim.subject),
          source: String(r.sourceId),
          verified: r.verified,
        })),
      secretGoals: secretGoals(s, P.secretGoals),
      baits: s.dossier.baits.log.map((b) => {
        const key = content.baits.find((x) => x.id === b.bait)?.labelKey ?? '';
        return {
          id: b.bait,
          label: key ? label(key) : b.bait,
          tick: b.tick,
          taken: b.taken,
        };
      }),
    },
    knowledgeUnlocked: unlocked(s),
  };
}

/** Every scenario's true odds on a cycle (its entry for that cycle, if it stepped then). */
function oddsAt(s: WorldState, tick: number): ScenarioOdds[] {
  const out: ScenarioOdds[] = [];
  for (const sc of s.butterfly.scenarios) {
    const o = (sc.odds ?? []).find((x) => x.tick === tick);
    if (o) out.push({ def: sc.def, state: o.state, next: o.next.map((n) => ({ ...n })) });
  }
  return out;
}

const KIND_ORDER = { choice: 0, scenario: 1, event: 2 } as const;

function timeline(
  s: WorldState,
  pivotal: readonly PivotalChoice[],
  keep: number,
): PostMortem['timeline'] {
  const out: PostMortem['timeline'] = [];
  for (const e of s.butterfly.events.history)
    out.push({ tick: e.tick, kind: 'event', label: e.template, domain: e.domain });
  for (const sc of s.butterfly.scenarios)
    for (const h of sc.history)
      out.push({
        tick: h.tick,
        kind: 'scenario',
        label: `${sc.def}: ${h.state}`,
        domain: 'scenario',
      });
  for (const c of pivotal)
    out.push({ tick: c.tick, kind: 'choice', label: c.label, domain: 'choice' });
  return out
    .sort(
      (a, b) =>
        a.tick - b.tick || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.label < b.label ? -1 : 1),
    )
    .slice(-keep);
}

function habits(s: WorldState, min: number, minConf: number, per: number): PostMortem['habits'] {
  const T = s.dossier.truth.axes;
  const views = [
    ['public', s.dossier.public] as const,
    ...Object.keys(s.dossier.views)
      .sort()
      .map((k) => [k, s.dossier.views[k]] as const),
  ];
  return (Object.keys(T) as (keyof typeof T)[])
    .filter((a) => Math.abs(T[a]) >= min)
    .sort((a, b) => Math.abs(T[b]) - Math.abs(T[a]) || (a < b ? -1 : 1))
    .map((axis) => ({
      axis,
      truth: T[axis],
      learnedBy: views
        .flatMap(([observer, v]) => {
          const c = v?.axes[axis];
          return c && c.confidence >= minConf
            ? [{ observer, value: c.value, confidence: c.confidence, lastSeenTick: c.lastSeenTick }]
            : [];
        })
        .sort((x, y) => y.confidence - x.confidence || (x.observer < y.observer ? -1 : 1))
        .slice(0, per),
    }));
}

function countersFired(s: WorldState, content: ContentBundle): PostMortem['counters'] {
  const by = new Map<string, { fired: number; firstTick: number; channels: Set<string> }>();
  for (const f of s.dossier.counters.fired) {
    const cur = by.get(f.counter) ?? { fired: 0, firstTick: f.tick, channels: new Set<string>() };
    cur.fired += 1;
    cur.firstTick = Math.min(cur.firstTick, f.tick);
    cur.channels.add(f.channel);
    by.set(f.counter, cur);
  }
  return [...by.entries()]
    .sort((a, b) => b[1].fired - a[1].fired || (a[0] < b[0] ? -1 : 1))
    .map(([id, v]) => {
      const def = content.counters.find((c) => c.id === id);
      return {
        id,
        label: def ? counterLabel(def) : id,
        fired: v.fired,
        firstTick: v.firstTick,
        channels: [...v.channels].sort(),
      };
    });
}

function secretGoals(s: WorldState, max: number): PostMortem['unknowns']['secretGoals'] {
  const out: PostMortem['unknowns']['secretGoals'] = [];
  for (const id of Object.keys(s.actors).sort()) {
    const a = s.actors[id as keyof typeof s.actors];
    if (!a || id === s.player.actorId) continue;
    for (const g of a.goals)
      if (g.hidden) out.push({ actor: id, name: a.name, goal: g.kind, weight: g.weight });
  }
  return out.sort((x, y) => y.weight - x.weight || (x.actor < y.actor ? -1 : 1)).slice(0, max);
}

/** Notes first made this run (once the run is closed, its index is one below the count). */
function unlocked(s: WorldState): PostMortem['knowledgeUnlocked'] {
  const K = s.player.knowledge;
  const run = s.dossier.runClosed ? K.runsCompleted - 1 : K.runsCompleted;
  return Object.values(K.entries)
    .filter((e) => e.firstRun === run)
    .map((e) => ({ id: e.id, category: e.category }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}
