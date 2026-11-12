/**
 * The intel view (section 14): reports as filed (claim, source, stated confidence, freshness),
 * the belief the game forms per claim, and the player's estimate of each source. Hidden: true
 * reliability, who owns a source, whether a report was true or planted. The shared-origin
 * hint appears only once the player knows the subject well (level 3+) or has checked a source.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { beliefOf, reportsOn, sharedOrigin } from '../info';
import { knownToPlayer } from '../info/secrets';
import type { WorldState } from '../state/types';

/** Beliefs are shown in steps of this size, never as an exact figure. */
const BELIEF_STEP = 0.05;
/** Observation level at which the shared-origin hint can show (section 14). */
const HINT_LEVEL = 3;

export interface IntelView {
  reports: {
    id: string;
    topic: string;
    subject: string;
    /** True if the report says the claim holds, false if it says it does not. */
    asserts: boolean;
    sourceId: string;
    stated: number;
    tick: number;
    verified: boolean;
    checkOf: string | null;
  }[];
  claims: {
    topic: string;
    subject: string;
    labelKey: string;
    belief: number;
    reports: number;
    sharedOrigin: boolean;
  }[];
  sources: {
    id: string;
    kind: string;
    labelKey: string;
    estimate: number;
    checks: { agree: number; disagree: number };
  }[];
  verifyCost: number;
  /** Secrets you know about (held by you, or about you). */
  secrets: {
    id: string;
    topic: string;
    subject: string;
    /** 0 thin, 1 solid, 2 damning. */
    evidence: number;
    /** Cycles held. */
    age: number;
    out: boolean;
    buried: boolean;
    /** How many people know, as far as you can tell (null when you cannot). */
    holders: number | null;
    aboutYou: boolean;
    inTheNews: boolean;
  }[];
}

function subjectLevel(s: WorldState, subject: string): number {
  const a = s.actors[subject as keyof typeof s.actors];
  if (a) return a.observation;
  return s.info.observation[`party:${subject}`]?.level ?? 0;
}

export function buildIntelView(s: WorldState, content: ContentBundle): IntelView {
  const ttl = content.info.reports.ttl;
  const live = s.info.reports.filter((r) => s.tick - r.freshness < ttl);
  const reports = [...live]
    .sort((a, b) => b.freshness - a.freshness || (a.id < b.id ? 1 : -1))
    .map((r) => ({
      id: r.id,
      topic: r.claim.topic,
      subject: String(r.claim.subject),
      asserts: r.claim.value === true,
      sourceId: r.sourceId,
      stated: r.confidenceStated,
      tick: r.freshness,
      verified: r.verified,
      checkOf: r.checkOf,
    }));
  const seen = new Set<string>();
  const claims: IntelView['claims'] = [];
  for (const r of reports) {
    const key = `${r.topic}|${r.subject}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const topic = content.info.topics.find((t) => t.id === r.topic);
    const on = reportsOn(s, content, r.topic, r.subject);
    const audited = on.some((x) => s.info.sources[x.sourceId]?.audited === true);
    const hintAllowed = audited || subjectLevel(s, r.subject) >= HINT_LEVEL;
    const belief = beliefOf(s, content, r.topic, r.subject);
    claims.push({
      topic: r.topic,
      subject: r.subject,
      labelKey: topic?.labelKey ?? `intel.claim.${r.topic}`,
      belief: Math.round(belief / BELIEF_STEP) * BELIEF_STEP,
      reports: on.length,
      sharedOrigin: hintAllowed && sharedOrigin(s, content, r.topic, r.subject),
    });
  }
  const sources = Object.values(s.info.sources)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((x) => ({
      id: x.id,
      kind: x.kind,
      labelKey: x.labelKey,
      estimate: x.estimate,
      checks: { ...x.checks },
    }));
  const secrets = s.info.secrets
    .filter((x) => knownToPlayer(s, x))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((x) => {
      const subj = String(x.about[0] ?? '');
      const level = s.actors[subj as keyof typeof s.actors]?.observation ?? 0;
      return {
        id: x.id,
        topic: x.fact.topic,
        subject: subj,
        evidence: x.evidence >= 70 ? 2 : x.evidence >= 40 ? 1 : 0,
        age: Math.max(0, s.tick - x.heldSince),
        out: x.revealedTick !== null,
        buried: x.buriedUntil !== null && s.tick < x.buriedUntil,
        holders:
          level >= HINT_LEVEL || x.about.includes(s.player.actorId) ? x.holders.length : null,
        aboutYou: x.about.includes(s.player.actorId),
        inTheNews: x.storyId !== null && s.info.attention.some((st) => st.id === x.storyId),
      };
    });
  return {
    reports,
    claims,
    sources,
    verifyCost: content.info.verification.attention,
    secrets,
  };
}
