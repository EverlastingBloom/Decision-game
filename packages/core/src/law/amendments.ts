/**
 * Committee amendments and debate speeches (section 10).
 *
 * Amendments come from the people around a bill, not a fixed table: when a bill reaches
 * committee, coalition partners caught between support and opposition offer a softening,
 * corrupt members ask for pork, members tied to the losers ask for a carve-out, ambitious
 * hostile opposition leaders slip in a poison pill, and moderates propose a sunset on salient
 * bills. The player accepts or rejects each (`Amend`); anything still open when the bill leaves
 * committee counts as rejected. Accepting buys the amender's party (whip leverage); rejecting a
 * partner's amendment is unhonoured consultation (ladder grievance), and rejecting a poison
 * pill costs the amender's goodwill.
 *
 * Speeches are checks at the Debate stage in one of four tones; the opposition's leader answers
 * before the vote. Both move public support (the whip's constituency term) and salience.
 */
import type { ContentBundle } from '@mandate/content/schema';
import { addMemory } from '../actors/memory';
import { checkIdFor, resolveCheck } from '../checks';
import { clamp } from '../math';
import { ideologyDistance } from '../politics/elections';
import { rngStream } from '../rng';
import type { ActorId, EventId, PartyId } from '../state/ids';
import { brand } from '../state/ids';
import type { Amendment, Bill, Ideology, WorldState } from '../state/types';
import { billPosition, billRisk, clauseDef } from './clauses';
import { label } from '../text';

export type SpeechTone = 'technical' | 'emotional' | 'partisan' | 'conciliatory';

function partyOf(s: WorldState, a: ActorId): PartyId | null {
  return s.actors[a]?.partyId ?? null;
}

function governmentParties(s: WorldState): PartyId[] {
  return (Object.keys(s.parties) as PartyId[]).sort().filter((p) => s.parties[p]?.inGovernment);
}

/** Generate committee amendments for a bill (at most `max`, seeded per bill). */
export function generateAmendments(s: WorldState, content: ContentBundle, b: Bill): Amendment[] {
  const A = content.law.amendments;
  const P = content.law;
  if (b.amendments.length > 0 || !b.position) return [];
  const pos: Ideology = b.position;
  const gov = governmentParties(s);
  const own = partyOf(s, s.player.actorId);
  const out: Amendment[] = [];
  const add = (by: ActorId, kind: Amendment['kind'], extra: Partial<Amendment> = {}): void => {
    if (out.some((x) => x.by === by)) return;
    out.push({
      id: `${b.id}:am:${out.length}`,
      by,
      kind,
      clause: null,
      status: 'proposed',
      clauseIndex: null,
      sunsetCycles: null,
      ...extra,
    });
  };
  const leaders = (Object.keys(s.parties) as PartyId[])
    .sort()
    .filter((p) => p !== own)
    .map((p) => ({ p, leader: s.parties[p]?.leader as ActorId }))
    .filter((x) => x.leader && s.actors[x.leader]?.alive);

  // Partners caught in between: soften the most extreme clause.
  for (const { p, leader } of leaders) {
    const party = s.parties[p];
    if (!party || !gov.includes(p)) continue;
    const d = ideologyDistance(party.ideology, pos);
    if (d < P.bill.supportDistance || d > P.bill.opposeDistance) continue;
    const ci = mostExtremeClause(content, b);
    if (ci !== null) add(leader, 'softening', { clauseIndex: ci });
  }
  // Corrupt members of governing parties want pork; those near the losers want a carve-out.
  const members = Object.values(s.actors)
    .filter((a) => a.alive && a.partyId && a.id !== s.player.actorId)
    .sort((x, y) => (x.id < y.id ? -1 : 1));
  for (const a of members) {
    if (a.traits.corruption >= A.porkCorruption && a.partyId && gov.includes(a.partyId))
      add(a.id, 'pork');
  }
  for (const a of members) {
    if (a.traits.corruption >= A.carveCorruption && b.clauses.length > 0)
      add(a.id, 'carveOut', { clauseIndex: 0 });
  }
  // Ambitious, hostile opposition leaders slip in a poison pill.
  for (const { p, leader } of leaders) {
    const party = s.parties[p];
    const l = s.actors[leader];
    if (!party || !l || gov.includes(p)) continue;
    if (
      ideologyDistance(party.ideology, pos) > P.bill.opposeDistance &&
      l.traits.ambition >= A.pillAmbition
    )
      add(leader, 'poisonPill');
  }
  // Moderates want a sunset on salient bills.
  if (b.publicSalience >= A.sunsetSalience && b.sunsetTick === null)
    for (const { p, leader } of leaders) {
      const party = s.parties[p];
      if (party && ideologyDistance(party.ideology, pos) <= P.bill.supportDistance) {
        add(leader, 'sunset', { sunsetCycles: A.sunsetCycles });
        break;
      }
    }

  // Keep at most `max`, chosen by a seeded shuffle so the same bill always draws the same set.
  const r = rngStream(s.rng, 'law').fork(`amend|${b.id}`);
  const chosen = r
    .shuffle(out)
    .slice(0, A.max)
    .sort((x, y) => (x.id < y.id ? -1 : 1));
  chosen.forEach((x, i) => (x.id = `${b.id}:am:${i}`));
  b.amendments = chosen;
  return chosen;
}

function mostExtremeClause(content: ContentBundle, b: Bill): number | null {
  let best: number | null = null;
  let score = -1;
  b.clauses.forEach((c, i) => {
    const def = clauseDef(content, c.def);
    if (!def || def.params.length === 0) return;
    const ext = def.params.reduce((n, p) => {
      const v = c.params[p.name];
      return n + (typeof v === 'number' ? (v - p.min) / Math.max(1e-9, p.max - p.min) : 0);
    }, 0);
    if (ext > score) {
      score = ext;
      best = i;
    }
  });
  return best;
}

export type AmendError = string;

/** The player accepts or rejects an amendment. */
export function resolveAmendment(
  s: WorldState,
  content: ContentBundle,
  b: Bill,
  amendmentId: string,
  accept: boolean,
  source: EventId | null,
): AmendError | null {
  const A = content.law.amendments;
  const am = b.amendments.find((x) => x.id === amendmentId);
  if (!am) return `no amendment ${amendmentId} on ${b.id}`;
  if (am.status !== 'proposed') return `amendment ${amendmentId} is already ${am.status}`;
  const party = partyOf(s, am.by);
  if (!accept) {
    am.status = 'rejected';
    // Unhonoured consultation for a partner; a slighted amender remembers a poison pill refused.
    const l = party ? s.coalition?.ladder[party] : undefined;
    if (l) l.grievance = clamp(l.grievance + A.rejectGrievance, 0, 100);
    const amender = s.actors[am.by];
    if (amender && am.kind === 'poisonPill')
      addMemory(
        amender,
        {
          kind: 'snub',
          other: s.player.actorId,
          magnitude: A.rejectGrudge,
          sourceEvent: source ?? brand<EventId>(`ev:amend:${am.id}`),
          known: true,
        },
        s.tick,
        content,
      );
    return null;
  }
  am.status = 'accepted';
  if (party) {
    const key = `party:${party}`;
    const cap = content.verbEngine.leverage.cap;
    s.verbs.leverage[key] = clamp((s.verbs.leverage[key] ?? 0) + A.leverage, -cap, cap);
  }
  switch (am.kind) {
    case 'softening': {
      const ci = am.clauseIndex ?? 0;
      const c = b.clauses[ci];
      const def = c ? clauseDef(content, c.def) : undefined;
      if (c && def) {
        const params = { ...c.params };
        for (const p of def.params) {
          const v = params[p.name];
          if (typeof v !== 'number') continue;
          const softened = v - A.softenShare * (v - p.min);
          params[p.name] = clamp(Math.round(softened / p.step) * p.step, p.min, p.max);
        }
        const next = { ...c, params };
        am.clause = next;
        b.clauses = b.clauses.map((x, i) => (i === ci ? next : x));
      }
      break;
    }
    case 'carveOut': {
      const ci = am.clauseIndex ?? 0;
      const c = b.clauses[ci];
      if (c) {
        const next = { ...c, exemptions: [...c.exemptions, `exempt:${am.by}`].sort() };
        am.clause = next;
        b.clauses = b.clauses.map((x, i) => (i === ci ? next : x));
      }
      s.nation.society.corruption = clamp(
        s.nation.society.corruption + A.corruptionPerception,
        0,
        100,
      );
      break;
    }
    case 'pork':
      s.nation.society.corruption = clamp(
        s.nation.society.corruption + A.corruptionPerception,
        0,
        100,
      );
      break;
    case 'poisonPill':
      b.constitutionalRisk = clamp(b.constitutionalRisk + A.pillRisk, 0, 100);
      break;
    case 'sunset':
      b.sunsetTick = s.tick + (am.sunsetCycles ?? A.sunsetCycles);
      break;
    case 'delay':
      b.delayUntil = s.tick + 1;
      break;
  }
  b.position = billPosition(content, b.clauses) ?? b.position;
  if (am.kind !== 'poisonPill')
    b.constitutionalRisk = Math.max(b.constitutionalRisk, billRisk(content, b.clauses));
  return null;
}

/** Anything still open when the bill leaves committee counts as rejected. */
export function closeAmendments(s: WorldState, content: ContentBundle, b: Bill): void {
  for (const am of b.amendments)
    if (am.status === 'proposed') resolveAmendment(s, content, b, am.id, false, null);
}

// ---------------------------------------------------------------------------------------------
// Speeches
// ---------------------------------------------------------------------------------------------

/** A speech at the Debate stage: a check that moves public support and salience. */
export function giveSpeech(
  s: WorldState,
  content: ContentBundle,
  b: Bill,
  tone: SpeechTone,
  speaker: ActorId,
  side: 'government' | 'opposition',
): { tier: string; support: number } {
  const S = content.law.speeches;
  const base = side === 'opposition' ? S.opposition.base : S.base[tone];
  const r = resolveCheck(
    s,
    content,
    {
      id: checkIdFor(`speech.${side}`, speaker, b.id, s.tick),
      kind: `speech.${tone}`,
      actor: speaker,
      target: { kind: 'bill', id: b.id },
      base,
      difficultyClass: 'TETH',
      tags: ['speech', tone],
      stakes: 1,
    },
    {
      curves: [],
      skill: 'oratory',
      capitalSpent: 0,
      observation: 4,
      extraResistance: [],
      adapt: 0,
      extra: [
        {
          term: 'R',
          source: 'trust',
          label: label('mod.mood'),
          value: (s.nation.society.approval - 50) * S.approvalScale,
          visibleToPlayer: true,
        },
      ],
    },
  );
  const strength = side === 'opposition' ? S.opposition.support : S.support[tone];
  const sign = side === 'opposition' ? -1 : 1;
  let delta = 0;
  if (r.tier === 'critical_success' || r.tier === 'success') delta = sign * strength;
  else if (r.tier === 'partial') delta = (sign * strength) / 2;
  else delta = -sign * strength * S.backfire;
  b.publicSupport = clamp(b.publicSupport + delta, -1, 1) + 0; // no -0
  if (side === 'government') {
    b.publicSalience = clamp(b.publicSalience + S.salience[tone], 0, 100);
    if (delta > 0 && tone === 'partisan')
      for (const p of governmentParties(s)) {
        const party = s.parties[p];
        if (party) party.cohesion = clamp(party.cohesion + S.partisanCohesion, 0, 100);
      }
    if (delta > 0 && tone === 'conciliatory')
      for (const p of (Object.keys(s.parties) as PartyId[]).sort())
        if (!s.parties[p]?.inGovernment) {
          const key = `party:${p}`;
          const cap = content.verbEngine.leverage.cap;
          s.verbs.leverage[key] = clamp(
            (s.verbs.leverage[key] ?? 0) + S.conciliatoryLeverage,
            -cap,
            cap,
          );
        }
  }
  return { tier: r.tier, support: delta };
}
