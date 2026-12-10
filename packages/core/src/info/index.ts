/**
 * Information warfare (section 14), slice 1: observation decay, intel sources and reports,
 * beliefs combined in log-odds with the circular-reporting discount, cross-checks, and the
 * overreaction a planted report provokes when acted on unchecked.
 *
 * Truth stays in state. A report carries the claim a source asserted, whether it was true, and
 * whether it was planted; the view shows only the claim, the source, its stated confidence,
 * and the belief the game forms from everything filed (section 14, "Combining reports").
 */
import type { ContentBundle } from '@mandate/content/schema';
import type { Emitter } from '../engine/bus';
import type { GameEvent } from '../engine/events';
import { getFlag, plantFlag } from '../flags';
import { clamp, detExp, detLn, roundTo } from '../math';
import { rngStream, type RngStream } from '../rng';
import { brand, type SourceId } from '../state/ids';
import { seedPress } from './press';
import type {
  IntelReport,
  LadderStep,
  ObservationLevel,
  QueuedVerb,
  Source,
  WorldState,
} from '../state/types';

type TopicDef = ContentBundle['info']['topics'][number];

const LADDER: readonly LadderStep[] = [
  'none',
  'privateComplaint',
  'publicWarning',
  'ultimatum',
  'boycott',
  'resignation',
  'exit',
];
/** Reliability is clamped away from 0 and 1 so one report never decides a belief alone. */
const R_MIN = 0.01;
const R_MAX = 0.99;

function pick<T>(r: RngStream, items: readonly T[]): T | undefined {
  return items[Math.floor(r.next() * items.length)];
}

function pickWeighted<T>(
  r: RngStream,
  items: readonly T[],
  weight: (x: T) => number,
): T | undefined {
  const total = items.reduce((n, x) => n + weight(x), 0);
  let x = r.next() * total;
  for (const it of items) {
    x -= weight(it);
    if (x < 0) return it;
  }
  return items[items.length - 1];
}

// ---------------------------------------------------------------------------------------------
// Setup and observation decay
// ---------------------------------------------------------------------------------------------

/** Sources for this run (reliability and ownership hidden) and actor observation records. */
export function seedInfo(s: WorldState, content: ContentBundle): void {
  const def = content.info;
  const rivals = [...Object.keys(s.world.nations).sort(), ...Object.keys(s.factions).sort()];
  const base = rngStream(s.rng, 'intel');
  for (const src of def.sources) {
    const r = base.fork(`setup:${src.id}`);
    const [lo, hi] = src.reliability;
    const reliability = roundTo(lo + r.next() * (hi - lo), 3);
    const owned = r.next() < src.compromiseChance && rivals.length > 0;
    const id = brand<SourceId>(`source:${src.id}`);
    s.info.sources[id] = {
      id,
      kind: src.kind,
      reliability,
      bias: 0,
      compromisedBy: owned ? ((pick(r, rivals) ?? null) as Source['compromisedBy']) : null,
      independenceGroup: src.group,
      cost: 0,
      labelKey: src.labelKey,
      estimate: def.verification.estimateStart,
      checks: { agree: 0, disagree: 0 },
      audited: false,
    };
  }
  syncActorRecords(s);
  for (const rec of Object.values(s.info.observation)) rec.floor ??= rec.level;
  s.info.nextSeq ??= 0;
  if (Object.keys(s.info.outlets).length === 0) seedPress(s, content);
}

/** Keep one record per actor; actor levels live on the actor, records track staleness. */
function syncActorRecords(s: WorldState): void {
  for (const id of Object.keys(s.actors).sort()) {
    const a = s.actors[id as keyof typeof s.actors];
    if (!a || id === s.player.actorId) continue;
    const key = `actor:${id}`;
    const rec = s.info.observation[key];
    if (!rec)
      s.info.observation[key] = {
        level: a.observation,
        staleness: 0,
        lastRefreshTick: s.tick,
        floor: a.observation,
      };
    else if (a.observation !== rec.level) {
      // Raised elsewhere (a verb, a revelation): fresh again.
      if (a.observation > rec.level) {
        rec.staleness = 0;
        rec.lastRefreshTick = s.tick;
      }
      rec.level = a.observation;
    }
  }
}

/** Aftermath: what you have not refreshed goes stale; a level drops a step at a time. */
export function decayObservation(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter,
  cause: GameEvent,
): void {
  syncActorRecords(s);
  const dropAfter = content.info.observation.dropAfter;
  for (const key of Object.keys(s.info.observation).sort()) {
    const rec = s.info.observation[key];
    if (!rec) continue;
    rec.staleness += 1;
    if (rec.staleness < dropAfter || rec.level <= rec.floor) continue;
    rec.level = (rec.level - 1) as ObservationLevel;
    rec.staleness = 0;
    if (key.startsWith('actor:')) {
      const a = s.actors[key.slice('actor:'.length) as keyof typeof s.actors];
      if (a) a.observation = rec.level;
    }
    emitter.emitFollowUp(cause, 'ObservationFaded', { target: key, level: rec.level });
  }
}

// ---------------------------------------------------------------------------------------------
// Claims: what is actually true
// ---------------------------------------------------------------------------------------------

function hasFlagKey(s: WorldState, key: string): boolean {
  return getFlag(s.flags, key) !== null;
}

/** Does the claim hold in the true state right now? */
export function claimHolds(s: WorldState, topic: TopicDef, subject: string): boolean {
  switch (topic.id) {
    case 'plot':
      return s.actorSys.plots.some((p) => p.actor === subject);
    case 'defection': {
      const step = s.coalition?.ladder[subject as keyof NonNullable<typeof s.coalition>['ladder']];
      if (step && LADDER.indexOf(step.step) >= LADDER.indexOf('ultimatum')) return true;
      return s.actorSys.plots.some(
        (p) =>
          (p.kind === 'defection' || p.kind === 'courtParty') &&
          s.actors[p.actor]?.partyId === subject,
      );
    }
    case 'coup':
    case 'bankStress':
      return (
        (topic.scenario !== undefined &&
          s.butterfly.scenarios.some((i) => i.def === topic.scenario && i.outcome === null)) ||
        (topic.flag !== undefined && hasFlagKey(s, topic.flag))
      );
    case 'secret':
      return s.info.secrets.some(
        (x) => x.revealedTick === null && x.about.includes(subject as never),
      );
  }
}

/** Who a topic can be about, in stable order. */
export function subjectsFor(s: WorldState, topic: TopicDef): string[] {
  switch (topic.subjects) {
    case 'officeHolders':
      return Object.keys(s.actors)
        .sort()
        .filter((id) => {
          const a = s.actors[id as keyof typeof s.actors];
          return a !== undefined && a.alive && a.office !== null && id !== s.player.actorId;
        });
    case 'partners': {
      const own = s.actors[s.player.actorId]?.partyId;
      return (s.coalition?.members ?? []).filter((p) => p !== own).sort();
    }
    case 'nation':
      return [s.nation.id];
  }
}

// ---------------------------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------------------------

export function fileReport(
  s: WorldState,
  content: ContentBundle,
  src: Source,
  topic: TopicDef,
  subject: string,
  asserted: boolean,
  planted: boolean,
  checkOf: string | null,
  r: RngStream,
): IntelReport {
  const truth = claimHolds(s, topic, subject);
  const spread = content.info.reports.statedSpread;
  const report: IntelReport = {
    id: `report:${s.info.nextSeq++}`,
    claim: { topic: topic.id, subject, value: asserted },
    sourceId: src.id,
    confidenceStated: roundTo(clamp(src.reliability + (r.next() * 2 - 1) * spread, 0.05, 0.95), 2),
    freshness: s.tick,
    isTrue: asserted === truth,
    planted,
    verified: checkOf !== null,
    checkOf,
  };
  s.info.reports.push(report);
  const keep = content.info.reports.keep;
  if (s.info.reports.length > keep) s.info.reports.splice(0, s.info.reports.length - keep);
  return report;
}

/** Briefing: sources file this cycle's reports. Returns how many were filed. */
export function issueReports(
  s: WorldState,
  content: ContentBundle,
  emitter: Emitter,
  cause: GameEvent,
): number {
  const def = content.info;
  const r = rngStream(s.rng, 'intel').fork(`${s.tick}`);
  const { min, max } = def.reports.perBriefing;
  const n = min + Math.floor(r.next() * (max - min + 1));
  const weights = new Map(def.sources.map((x) => [`source:${x.id}`, x.weight]));
  const sources = Object.keys(s.info.sources)
    .sort()
    .map((k) => s.info.sources[k as SourceId])
    .filter((x): x is Source => x !== undefined);
  const topics = def.topics.filter((tp) => subjectsFor(s, tp).length > 0);
  let filed = 0;
  for (let i = 0; i < n && topics.length > 0 && sources.length > 0; i++) {
    const src = pickWeighted(r, sources, (x) => weights.get(x.id) ?? 1);
    if (!src) break;
    let report: IntelReport | null = null;
    if (src.compromisedBy !== null && r.next() < def.reports.plantChance) {
      // A planted claim: a false "yes" about someone, aimed at provoking an overreaction.
      const options = topics.flatMap((tp) =>
        tp.plantable
          ? subjectsFor(s, tp)
              .filter((sub) => !claimHolds(s, tp, sub))
              .map((sub) => ({ tp, sub }))
          : [],
      );
      const choice = pick(r, options);
      if (choice) report = fileReport(s, content, src, choice.tp, choice.sub, true, true, null, r);
    }
    if (!report) {
      const tp = pick(r, topics);
      if (!tp) break;
      const subs = subjectsFor(s, tp);
      const holding = subs.filter((sub) => claimHolds(s, tp, sub));
      const sub =
        holding.length > 0 && r.next() < def.reports.truthBias ? pick(r, holding) : pick(r, subs);
      if (sub === undefined) continue;
      const truth = claimHolds(s, tp, sub);
      const honest = r.next() < src.reliability;
      report = fileReport(s, content, src, tp, sub, honest ? truth : !truth, false, null, r);
    }
    filed++;
    emitter.emitFollowUp(cause, 'IntelReported', {
      reportId: report.id,
      topic: report.claim.topic,
      subject: String(report.claim.subject),
    });
  }
  return filed;
}

/** Live reports on one claim, oldest first (the order the discount is applied in). */
export function reportsOn(
  s: WorldState,
  content: ContentBundle,
  topic: string,
  subject: string,
): IntelReport[] {
  const ttl = content.info.reports.ttl;
  return s.info.reports
    .filter(
      (x) =>
        x.claim.topic === topic &&
        String(x.claim.subject) === subject &&
        s.tick - x.freshness < ttl,
    )
    .sort((a, b) => a.freshness - b.freshness || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Belief that a claim holds (section 14): log-odds from the prior plus each report's
 * s * w * ln(r / (1 - r)); w is 1 for the first report from an independence group and
 * (1 - overlap) for each later one, so two outlets quoting one spy are not corroboration.
 */
export function combineBelief(
  prior: number,
  overlap: number,
  items: readonly { asserts: boolean; reliability: number; group: string }[],
): number {
  let L = detLn(prior / (1 - prior));
  const seen = new Map<string, number>();
  for (const it of items) {
    const r = clamp(it.reliability, R_MIN, R_MAX);
    const w = (seen.get(it.group) ?? 0) === 0 ? 1 : 1 - overlap;
    seen.set(it.group, (seen.get(it.group) ?? 0) + 1);
    L += (it.asserts ? 1 : -1) * w * detLn(r / (1 - r));
  }
  return 1 / (1 + detExp(-L));
}

export function beliefOf(
  s: WorldState,
  content: ContentBundle,
  topic: string,
  subject: string,
): number {
  const items = reportsOn(s, content, topic, subject).flatMap((x) => {
    const src = s.info.sources[x.sourceId];
    return src
      ? [
          {
            asserts: x.claim.value === true,
            reliability: src.reliability,
            group: src.independenceGroup,
          },
        ]
      : [];
  });
  return combineBelief(content.info.reports.prior, content.info.reports.overlap, items);
}

/** Do two or more live reports on this claim share an upstream? */
export function sharedOrigin(
  s: WorldState,
  content: ContentBundle,
  topic: string,
  subject: string,
): boolean {
  const groups = reportsOn(s, content, topic, subject).flatMap((x) => {
    const g = s.info.sources[x.sourceId]?.independenceGroup;
    return g === undefined ? [] : [g];
  });
  return new Set(groups).size < groups.length;
}

/**
 * Cross-check a report with an independent source (a different group). The check is filed as
 * its own report; the original source's estimated reliability moves toward agreement.
 * Returns an error message, or null on success.
 */
export function verifyReport(
  s: WorldState,
  content: ContentBundle,
  reportId: string,
  emitter: Emitter,
): string | null {
  const rep = s.info.reports.find((x) => x.id === reportId);
  if (!rep) return `unknown report ${reportId}`;
  if (rep.checkOf !== null) return `report ${reportId} is itself a cross-check`;
  if (rep.verified) return `report ${reportId} was already checked`;
  const topic = content.info.topics.find((tp) => tp.id === rep.claim.topic);
  const origin = s.info.sources[rep.sourceId];
  if (!topic || !origin) return `report ${reportId} has no topic or source`;
  const checker = Object.values(s.info.sources)
    .filter((x) => x.independenceGroup !== origin.independenceGroup)
    .sort((a, b) => b.reliability - a.reliability || (a.id < b.id ? -1 : 1))[0];
  if (!checker) return 'no independent source to check with';
  const r = rngStream(s.rng, 'intel').fork(`verify:${s.tick}:${reportId}`);
  const subject = String(rep.claim.subject);
  const truth = claimHolds(s, topic, subject);
  const asserted = r.next() < checker.reliability ? truth : !truth;
  const check = fileReport(s, content, checker, topic, subject, asserted, false, rep.id, r);
  rep.verified = true;
  origin.audited = true;
  const agree = asserted === rep.claim.value;
  origin.checks[agree ? 'agree' : 'disagree'] += 1;
  const step = content.info.verification.estimateStep;
  origin.estimate = roundTo(clamp(origin.estimate + (agree ? step : -step), 0.05, 0.95), 3);
  emitter.emit(
    'ReportVerified',
    { reportId: rep.id, checkId: check.id, agree },
    { actors: [s.player.actorId] },
  );
  return null;
}

/**
 * After a verb resolves: acting against the subject of an unchecked planted report within the
 * window is an overreaction (section 14 test 2). The flag is hidden until something reads it.
 */
export function overreactionAfterVerb(
  s: WorldState,
  content: ContentBundle,
  item: QueuedVerb,
  emitter: Emitter,
  parent: GameEvent,
): void {
  const o = content.info.overreaction;
  if (item.side !== 'player' || !o.verbs.includes(item.verb)) return;
  const subject = String(item.target.id);
  const hit = s.info.reports.find(
    (x) =>
      x.planted &&
      !x.verified &&
      x.claim.value === true &&
      String(x.claim.subject) === subject &&
      s.tick - x.freshness <= o.window,
  );
  if (!hit) return;
  const ev = emitter.emitFollowUp(parent, 'Overreaction', {
    reportId: hit.id,
    verb: item.verb,
    subject,
  });
  plantFlag(
    s.flags,
    {
      key: `overreaction:${subject}`,
      subjects: [subject as never],
      strength: o.strength,
      visible: false,
      ttl: null,
      halfLife: o.halfLife,
      source: ev.id,
    },
    s.tick,
    content.tunables.flags.replantGain,
  );
}
