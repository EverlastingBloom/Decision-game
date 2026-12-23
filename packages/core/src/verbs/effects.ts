/**
 * The Effect union executor (section 6). Effects are typed patches; content may only use
 * effects from this union (the schema rejects others). Every effect does something meaningful
 * on every target kind: when the named body does not exist for a target (a region has no
 * party), the effect falls back to the closest systemic quantity, so no legal action ever
 * resolves to "nothing happens" (section 1A rule 2).
 */
import type { ContentBundle, EffectDef, VerbDef } from '@mandate/content/schema';
import { applyComposure, applyCounterintel, applyFeint } from '../dossier/deception';
import { noteVacancy } from '../difficulty/successors';
import { getFlag, plantFlag } from '../flags';
import { hashToUnit } from '../hash';
import { clamp } from '../math';
import { callSnapElection, draftBill, proposeBill } from '../politics/procedure';
import { brand, type ActorId, type EventId, type OfficeId, type ScheduledId } from '../state/ids';
import type {
  CapitalType,
  MemoryKind,
  OutcomeTier,
  QueuedVerb,
  RelationField,
  TargetRef,
  WorldState,
} from '../state/types';
import { readMetric, writeMetric } from '../telemetry';
import { statisticsBias } from '../engine/view';
import { adjustRelation } from '../actors/memory';
import { applyOperation, missionOdds, planMission } from '../military/operations';
import { applyDiplomacy, planDiplomacy } from '../foreign/diplomacy';
import { missionRefusal, noteRefusal } from '../military/coup';
import { noteRepression, uprisingLive } from '../politics/uprising';
import { applyCoupProof, applyProcure, applyPurge, applyReform } from '../military/institution';
import {
  factionOf,
  leaderOf,
  observationOf,
  parseTargetKey,
  partyOf,
  setObservationOf,
  targetExists,
  targetKey,
  targetLabel,
} from './targets';
import { label } from '../text';

export type Effect = EffectDef;

/** What happened, for the `EffectApplied` event and tests. */
export interface EffectOutcome {
  effect: Effect['effect'];
  /** Short machine-readable summary, e.g. `tension faction:faction:unions +8`. */
  detail: string;
}

/** A memory the actorMemory subscriber should record (emitted as a `Witnessed` event). */
export interface PendingMemory {
  observer: ActorId;
  other: ActorId;
  kind: MemoryKind;
  magnitude: number;
  known: boolean;
}

export interface EffectContext {
  s: WorldState;
  content: ContentBundle;
  verb: VerbDef;
  item: QueuedVerb;
  tier: OutcomeTier;
  /** Who did it (for flags and relations): the executor if one carried it out, else the performer. */
  doer: ActorId;
  /** +1 when the act serves the player's side, -1 when it works against the player. */
  direction: 1 | -1;
  /** Learning budget (section 1A rule 4): harmful magnitudes are scaled by this. */
  harmScale: number;
  /** The VerbApplied event id (flags and rumors cite it as their source). */
  source: EventId;
  memories: PendingMemory[];
  /** Verbs queued as a consequence (Delegate). */
  queued: QueuedVerb[];
  /** Events effects ask the pipeline to emit (kind + data). */
  notes: {
    kind:
      | 'SecretRevealed'
      | 'ProbeReported'
      | 'ScenarioRequested'
      | 'FavorChanged'
      | 'OfficeChanged'
      | 'StatusChanged'
      | 'SnapElectionCalled'
      | 'Deployed'
      | 'MissionResolved'
      | 'EscalationChanged'
      | 'ProcurementOrdered'
      | 'MilitaryReformed'
      | 'CoupProofingChanged'
      | 'OfficerPurged'
      | 'OrdersRefused'
      | 'DiplomacyResolved'
      | 'TreatySigned';
    data: Record<string, unknown>;
  }[];
}

const isPlayer = (c: EffectContext, id: ActorId | null): boolean => id === c.s.player.actorId;
const playerSide = (c: EffectContext): boolean => c.item.side === 'player';
/** Rounded to 2 decimals; '+ 0' keeps -0 out of state (saves have no -0). */
const round2 = (x: number): number => Math.round(x * 100) / 100 + 0;

/** Scale a magnitude that hurts the player (learning budget). */
function harm(c: EffectContext, x: number, hurtsPlayer: boolean): number {
  return hurtsPlayer ? x * c.harmScale : x;
}

/** Substitute `{target}`, `{actor}`, `{verb}`, and `$T` in a flag key. */
export function fillKey(key: string, target: TargetRef, doer: ActorId, verb: string): string {
  return key
    .replace(/\{target\}|\$T/g, String(target.id))
    .replace(/\{actor\}/g, doer)
    .replace(/\{verb\}/g, verb);
}

/** Subjects for a flag: whatever ids in the key resolve, plus the target when it can be one. */
function flagSubjects(c: EffectContext, key: string): string[] {
  const s = c.s;
  const out = new Set<string>();
  const t = c.item.target;
  const subjOk = (id: string): boolean =>
    s.actors[id as ActorId] !== undefined ||
    s.factions[id as keyof typeof s.factions] !== undefined ||
    s.parties[id as keyof typeof s.parties] !== undefined ||
    id === s.nation.id ||
    s.world.nations[id as keyof typeof s.world.nations] !== undefined ||
    s.laws.pipeline.some((b) => b.id === id) ||
    s.laws.enacted.some((b) => b.id === id);
  if (key.includes(String(t.id)) && subjOk(String(t.id))) out.add(String(t.id));
  if (key.includes(c.doer) && subjOk(c.doer)) out.add(c.doer);
  if (out.size === 0) {
    const lead = leaderOf(s, t);
    if (lead !== null) out.add(lead);
    else out.add(s.nation.id);
  }
  return [...out].sort();
}

function plant(
  c: EffectContext,
  key: string,
  strength: number,
  visible: boolean,
  ttl: number | null,
  halfLife: number | null,
): string {
  const filled = fillKey(key, c.item.target, c.doer, c.item.verb);
  const r = plantFlag(
    c.s.flags,
    {
      key: filled,
      subjects: flagSubjects(c, filled) as never,
      strength,
      visible,
      ttl,
      halfLife,
      source: c.source,
    },
    c.s.tick,
    c.content.tunables.flags.replantGain,
  );
  return `flag ${filled} ${round2(r.flag.strength)}`;
}

/** Resolve `who` to an actor id (the person who answers for that body), or null. */
function whoActor(c: EffectContext, who: string): ActorId | null {
  const s = c.s;
  const t = c.item.target;
  switch (who) {
    case 'actor':
      return c.doer;
    case 'player':
      return s.player.actorId;
    case 'target':
    case 'targetLeader':
      return leaderOf(s, t);
    case 'targetFaction': {
      const f = factionOf(s, t);
      return f ? (s.factions[f]?.leader ?? null) : null;
    }
    case 'targetParty': {
      const p = partyOf(s, t);
      return p ? (s.parties[p]?.leader ?? null) : null;
    }
    default:
      return null;
  }
}

/** Nudge a society metric (0..100), returning a detail string. */
function society(c: EffectContext, metric: string, delta: number): string {
  const v = clamp(readMetric(c.s, metric) + delta, 0, 100);
  writeMetric(c.s, metric, v);
  return `${metric} ${delta >= 0 ? '+' : ''}${round2(delta)}`;
}

function addLeverage(c: EffectContext, key: string, points: number): string {
  const L = c.content.verbEngine.leverage;
  const v = clamp((c.s.verbs.leverage[key] ?? 0) + points, -L.cap, L.cap);
  c.s.verbs.leverage[key] = round2(v);
  return `leverage ${key} ${round2(v)}`;
}

function memory(
  c: EffectContext,
  observer: ActorId | null,
  kind: MemoryKind,
  magnitude: number,
): void {
  if (observer === null || observer === c.doer) return;
  c.memories.push({ observer, other: c.doer, kind, magnitude, known: true });
}

/** Position of a target toward the player, -100..100 (the truth a probe estimates). */
export function positionOf(s: WorldState, t: TargetRef): number {
  const lev = s.verbs.leverage[targetKey(t)] ?? 0;
  switch (t.kind) {
    case 'actor': {
      const r = s.actors[t.id]?.relations[s.player.actorId];
      const base = r ? r.trust - 50 + (r.respect - 50) / 2 - r.resentment : 0;
      return clamp(base + lev, -100, 100);
    }
    case 'party': {
      const ls = Object.values(s.legislators).filter((l) => l.partyId === t.id);
      const avg = ls.length > 0 ? ls.reduce((n, l) => n + l.trust, 0) / ls.length : 50;
      const gov = s.parties[t.id]?.inGovernment ? 20 : -20;
      return clamp((avg - 50) * 2 + gov + lev, -100, 100);
    }
    case 'faction': {
      const f = s.factions[t.id];
      const ten = s.tension[t.id]?.value ?? 50;
      return clamp((f?.loyaltyToPlayer ?? 50) - ten + lev, -100, 100);
    }
    default:
      return clamp(s.nation.society.approval - 50 + lev, -100, 100);
  }
}

function sentimentOf(s: WorldState, t: TargetRef, measure: 'reaction' | 'sentiment'): number {
  switch (t.kind) {
    case 'region':
      return 100 - (s.nation.society.regions[t.id]?.unrest ?? 50);
    case 'party':
      return measure === 'reaction'
        ? (s.parties[t.id]?.cohesion ?? 50)
        : (s.parties[t.id]?.voteShare ?? 0);
    case 'faction':
      return 100 - (s.tension[t.id]?.value ?? 50);
    case 'actor':
      return 50 + positionOf(s, t) / 2;
    default:
      return s.nation.society.approval;
  }
}

const TIER_ACCURACY_SHIFT: Record<OutcomeTier, number> = {
  critical_success: 0,
  success: 0,
  partial: 0,
  failure: 0.5,
  critical_failure: 1,
};

/** Apply one effect. Returns what happened (never throws for a legal target). */
export function applyEffect(c: EffectContext, e: Effect): EffectOutcome {
  const s = c.s;
  const t = c.item.target;
  const VE = c.content.verbEngine;
  const out = (detail: string): EffectOutcome => ({ effect: e.effect, detail });
  switch (e.effect) {
    case 'shiftPosition': {
      const amt = e.amount * c.direction;
      const pts = amt * VE.effects.pointsPerAmount;
      switch (t.kind) {
        case 'actor': {
          if (isPlayer(c, t.id)) {
            const doer = s.actors[c.doer];
            if (c.direction > 0 || !doer) {
              // A friendly push on the leader buys the pusher the leader's ear (Y9).
              if (doer)
                doer.informalInfluence = round2(
                  clamp(doer.informalInfluence + Math.abs(e.amount) * EAR_PER_AMOUNT, 0, 100),
                );
              return out(
                `${c.doer} gains the leader's ear +${round2(Math.abs(e.amount) * EAR_PER_AMOUNT)}`,
              );
            }
            // A hostile push on the leader drains elite goodwill.
            const loss = Math.min(s.player.capitals.elite, Math.max(0, Math.abs(pts)));
            s.player.capitals.elite -= harm(c, loss, true);
            s.player.capital = s.player.capitals.public + s.player.capitals.elite;
            return out(`player elite -${round2(loss)}`);
          }
          const d = addLeverage(c, targetKey(t), amt * VE.leverage.perAmount);
          const party = s.actors[t.id]?.partyId;
          if (party && s.parties[party]?.leader === t.id)
            addLeverage(c, `party:${party}`, (amt * VE.leverage.perAmount) / 2);
          return out(d);
        }
        case 'party':
          return out(addLeverage(c, targetKey(t), amt * VE.leverage.perAmount));
        case 'faction': {
          const tm = s.tension[t.id];
          const f = s.factions[t.id];
          if (tm) tm.value = round2(clamp(tm.value - pts, 0, 100));
          if (f) f.loyaltyToPlayer = round2(clamp(f.loyaltyToPlayer + pts / 2, 0, 100));
          return out(`faction ${t.id} tension ${round2(-pts)}`);
        }
        case 'region': {
          const r = s.nation.society.regions[t.id];
          if (r) r.unrest = round2(clamp(r.unrest - pts, 0, 100));
          return out(`region ${t.id} unrest ${round2(-pts)}`);
        }
        case 'bill': {
          const b = s.laws.pipeline.find((x) => x.id === t.id);
          if (b) b.publicSupport = round2(clamp(b.publicSupport + amt * 0.05, -1, 1));
          return out(`bill ${t.id} support ${round2(amt * 0.05)}`);
        }
        case 'nation': {
          const n = s.world.nations[t.id as keyof typeof s.world.nations];
          if (n) {
            n.relationToPlayer.trust = round2(clamp(n.relationToPlayer.trust + pts, 0, 100));
            return out(`nation ${t.id} trust ${round2(pts)}`);
          }
          return out(society(c, 'society.stability', pts / 2));
        }
        case 'institution': {
          const b = s.institutions.bureaucracy;
          b.compliance = round2(clamp(b.compliance + pts / 2, 0, 100));
          return out(`institution ${t.id} compliance ${round2(pts / 2)}`);
        }
        case 'secret': {
          const sec = s.info.secrets.find((x) => x.id === t.id);
          if (sec) sec.leakPressure = round2(clamp(sec.leakPressure + Math.abs(pts) * 2, 0, 100));
          return out(`secret ${t.id} pressure +${round2(Math.abs(pts) * 2)}`);
        }
        case 'public':
          return out(society(c, 'society.approval', harm(c, pts / 2, pts < 0)));
      }
      return out('none');
    }
    case 'adjustRelation': {
      const who = whoActor(c, e.who);
      const field = e.field as RelationField;
      const hurts =
        (field === 'resentment' && e.delta > 0) ||
        (field !== 'resentment' && field !== 'fear' && e.delta < 0);
      const delta = harm(c, e.delta, hurts && playerSide(c));
      if (who !== null && who !== c.doer && adjustRelation(s, who, c.doer, field, delta, c.content))
        return out(`relation ${who}->${c.doer} ${field} ${round2(delta)}`);
      // No person answers for this target: the public mood absorbs it.
      const sign = field === 'resentment' || field === 'fear' ? -1 : 1;
      return out(society(c, 'society.approval', (sign * delta) / 10));
    }
    case 'addTension': {
      const hurts = e.delta > 0 && playerSide(c);
      const delta = harm(c, e.delta, hurts);
      const fid =
        e.who === 'targetFaction' || e.who === 'target'
          ? factionOf(s, t)
          : e.who === 'actor'
            ? (s.actors[c.doer]?.factionId ?? null)
            : null;
      const tm = fid ? s.tension[fid] : undefined;
      if (fid && tm) {
        tm.value = round2(clamp(tm.value + delta, 0, 100));
        return out(`tension ${fid} ${round2(delta)}`);
      }
      const pid = partyOf(s, t);
      const p = pid ? s.parties[pid] : undefined;
      if (p) {
        p.cohesion = round2(clamp(p.cohesion - delta / 2, 0, 100));
        return out(`party ${pid} cohesion ${round2(-delta / 2)}`);
      }
      if (t.kind === 'region') {
        const r = s.nation.society.regions[t.id];
        if (r) r.unrest = round2(clamp(r.unrest + delta / 2, 0, 100));
        return out(`region ${t.id} unrest ${round2(delta / 2)}`);
      }
      return out(society(c, 'society.unrest', delta / 4));
    }
    case 'plantFlag':
      return out(
        plant(
          c,
          e.key,
          harm(c, e.strength, e.visible && playerSide(c)),
          e.visible,
          e.ttl,
          e.halfLife,
        ),
      );
    case 'clearFlag': {
      const key = fillKey(e.key, t, c.doer, c.item.verb);
      const f = getFlag(s.flags, key);
      if (f) f.strength = 0; // purged at Aftermath
      return out(`clear ${key}${f ? '' : ' (absent)'}`);
    }
    case 'modifyMetric': {
      const harmful =
        playerSide(c) &&
        ((e.delta < 0 && !/unrest|corruption|crime|terrorThreat/.test(e.metric)) ||
          (e.delta > 0 && /unrest|corruption|crime|terrorThreat/.test(e.metric)));
      return out(society(c, e.metric, harm(c, e.delta, harmful)));
    }
    case 'grantFavor': {
      const debtor = whoActor(c, e.who);
      if (debtor === null || debtor === c.doer)
        return out(society(c, 'society.approval', 0.2 * e.weight));
      const creditor = c.doer;
      if (isPlayer(c, creditor)) {
        // Doing something for someone you owe settles the debt first.
        if (repayFavor(c, debtor)) return out(`favor to ${debtor} repaid`);
        s.player.favors.push({
          id: `favor:${s.actorSys.nextSeq++}`,
          owedBy: debtor,
          owedTo: creditor,
          weight: e.weight,
          createdTick: s.tick,
          dueTick: null,
          sourceEvent: c.source,
        });
        c.notes.push({
          kind: 'FavorChanged',
          data: { owedBy: debtor, owedTo: creditor, weight: e.weight, change: 'granted' },
        });
        return out(`favor ${debtor} owes ${creditor} x${e.weight}`);
      }
      // An NPC doing the leader a favor expects something back, but the leader never agreed:
      // it lives in their relation, not in the leader's ledger.
      if (isPlayer(c, debtor))
        adjustRelation(s, creditor, debtor, 'debt', -10 * e.weight, c.content);
      else adjustRelation(s, debtor, creditor, 'debt', 10 * e.weight, c.content);
      return out(`favor ${debtor} owes ${creditor} x${e.weight}`);
    }
    case 'callFavor': {
      const debtor = whoActor(c, e.who);
      const idx = s.player.favors.findIndex((f) => f.owedBy === debtor && f.owedTo === c.doer);
      const f = s.player.favors[idx];
      if (debtor !== null && f) {
        s.player.favors.splice(idx, 1);
        const lev = addLeverage(c, `actor:${debtor}`, f.weight * VE.leverage.perAmount);
        c.notes.push({
          kind: 'FavorChanged',
          data: { owedBy: debtor, owedTo: c.doer, weight: f.weight, change: 'called' },
        });
        return out(`favor called from ${debtor}; ${lev}`);
      }
      memory(c, debtor, 'snub', -10);
      return out(`no favor owed by ${debtor ?? 'nobody'}`);
    }
    case 'spawnRumor': {
      const id = `rumor:${s.actorSys.nextSeq++}`;
      s.info.rumors.push({
        id,
        claim: { topic: e.template, subject: targetKey(t), value: true },
        origin: null,
        truth: 'true',
        strength: 0.6,
        credibilityByGroup: {},
        mutation: 0,
        selfFulfilling: null,
        bornTick: s.tick,
        denials: 0,
        originKnown: false,
        mutated: false,
      });
      if (s.info.rumors.length > MAX_RUMORS)
        s.info.rumors.splice(0, s.info.rumors.length - MAX_RUMORS);
      return out(`rumor ${e.template} about ${targetKey(t)}`);
    }
    case 'revealSecret': {
      const about = whoActor(c, e.who);
      const sec =
        t.kind === 'secret'
          ? s.info.secrets.find((x) => x.id === t.id)
          : (s.info.secrets.find(
              (x) =>
                x.revealedTick === null &&
                about !== null &&
                x.about.includes(about) &&
                !x.holders.includes(c.doer),
            ) ??
            s.info.secrets.find(
              (x) => x.revealedTick === null && about !== null && x.about.includes(about),
            ));
      if (!sec) return out(`no secret found about ${about ?? targetKey(t)}`);
      const publish = c.verb.tags.includes('leak');
      if (!sec.holders.includes(c.doer)) sec.holders.push(c.doer);
      sec.holders.sort();
      if (!publish) {
        c.notes.push({
          kind: 'SecretRevealed',
          data: { secretId: sec.id, to: c.doer, public: false },
        });
        return out(`secret ${sec.id} now known to ${c.doer}`);
      }
      if (sec.revealedTick === null) sec.revealedTick = s.tick;
      for (const a of sec.about) {
        const victim = s.actors[a as ActorId];
        if (!victim) continue;
        victim.powerBase = round2(clamp(victim.powerBase - sec.damage.trust / 2, 0, 100));
        memory(c, victim.id, 'exposure', -Math.min(100, 20 + sec.damage.trust));
        if (victim.id === s.player.actorId)
          society(c, 'society.approval', -harm(c, sec.damage.approval, true));
      }
      const subj = sec.about.filter((a) => s.actors[a as ActorId] !== undefined);
      if (subj.length > 0)
        plantFlag(
          s.flags,
          {
            key: `scandal:${subj[0]}`,
            subjects: subj as never,
            strength: clamp(sec.evidence / 100, 0.2, 1),
            visible: true,
            ttl: null,
            halfLife: 10,
            source: c.source,
          },
          s.tick,
          c.content.tunables.flags.replantGain,
        );
      c.notes.push({
        kind: 'SecretRevealed',
        data: { secretId: sec.id, to: 'public', public: true },
      });
      return out(`secret ${sec.id} made public`);
    }
    case 'changeStatus': {
      const who = whoActor(c, e.who);
      const a = who ? s.actors[who] : undefined;
      if (!a || !a.alive) return out(society(c, 'society.institutionalTrust', -1));
      if (a.id === s.player.actorId)
        return out('the leader is beyond this verb (office ends through elections and votes)');
      const before = a.status;
      if (e.status === 'dismissed') {
        const office = vacate(s, a.id);
        a.comeback ??= {
          defeatedTick: s.tick,
          method: 'purged',
          stage: 'defeated',
          returnClock: null,
        };
        if (office !== null)
          c.notes.push({ kind: 'OfficeChanged', data: { actor: a.id, office, change: 'vacated' } });
        return out(
          office === null ? `${a.id} holds no office to lose` : `${a.id} dismissed from ${office}`,
        );
      }
      if (e.status === 'active') {
        if (a.status === 'jailed' || a.status === 'exiled') a.status = 'active';
        c.notes.push({ kind: 'StatusChanged', data: { actor: a.id, from: before, to: a.status } });
        return out(`${a.id} ${before} -> ${a.status}`);
      }
      // jailed / exiled: they lose office, and remember; a successor takes it (section 17).
      const office = vacate(s, a.id);
      if (office !== null) noteVacancy(s, office, a.id);
      a.status = e.status;
      if (!a.scars.includes(e.status)) a.scars.push(e.status);
      a.comeback = {
        defeatedTick: s.tick,
        method: e.status === 'jailed' ? 'jailed' : 'exiled',
        stage: 'defeated',
        returnClock: null,
      };
      if (e.status === 'jailed' && !hasEvidence(s, a.id))
        society(c, 'society.institutionalTrust', -c.content.verbEngine.effects.arrestTrustCost);
      c.notes.push({
        kind: 'StatusChanged',
        data: { actor: a.id, from: before, to: a.status, office },
      });
      return out(`${a.id} ${before} -> ${a.status}`);
    }
    case 'scheduleItem': {
      const id = brand<ScheduledId>(`sched:${s.actorSys.nextSeq++}`);
      s.scheduled.push({
        id,
        kind: 'other',
        dueTick: s.tick + e.delay,
        data: { item: e.item, target: targetKey(t) },
        causedBy: c.source,
      });
      return out(`scheduled ${e.item} at ${s.tick + e.delay}`);
    }
    case 'transferMoney': {
      const to = e.to === null ? null : whoActor(c, e.to);
      const a = to ? s.actors[to] : undefined;
      const pb = e.amount * VE.effects.moneyToPowerBase;
      if (a) a.powerBase = round2(clamp(a.powerBase + pb, 0, 100));
      const d = society(c, 'society.corruption', e.amount * VE.effects.moneyToCorruption);
      return out(`money ${e.amount} to ${to ?? 'nobody'}; ${d}`);
    }
    case 'setObservation': {
      if (!playerSide(c)) return out(`${c.doer} learns more about ${targetKey(t)}`);
      const cur = observationOf(s, t);
      const lv = setObservationOf(s, t, e.level ?? cur + e.raise);
      revealPlots(s, t);
      return out(`observation ${targetKey(t)} ${cur} -> ${lv}`);
    }
    case 'startScenario': {
      c.notes.push({ kind: 'ScenarioRequested', data: { scenario: e.id, target: targetKey(t) } });
      return out(plant(c, `scenario_seed:${e.id}`, 0.5, false, null, 6));
    }
    case 'adjustCapital': {
      if (!playerSide(c)) {
        const a = s.actors[c.doer];
        if (a) a.powerBase = round2(clamp(a.powerBase + e.delta / 2, 0, 100));
        return out(`${c.doer} powerBase ${round2(e.delta / 2)}`);
      }
      const k = e.capital as CapitalType;
      const delta = harm(c, e.delta, e.delta < 0);
      s.player.capitals[k] = round2(
        clamp(s.player.capitals[k] + delta, 0, s.player.capitalCaps[k]),
      );
      s.player.capital = s.player.capitals.public + s.player.capitals.elite;
      return out(`capital ${k} ${round2(delta)}`);
    }
    case 'adjustPowerBase': {
      const who = whoActor(c, e.who);
      const a = who ? s.actors[who] : undefined;
      if (a) {
        a.powerBase = round2(clamp(a.powerBase + e.delta, 0, 100));
        return out(`${a.id} powerBase ${e.delta}`);
      }
      const pid = partyOf(s, t);
      const p = pid ? s.parties[pid] : undefined;
      if (p) {
        p.cohesion = round2(clamp(p.cohesion + e.delta / 2, 0, 100));
        return out(`party ${pid} cohesion ${round2(e.delta / 2)}`);
      }
      return out(society(c, 'society.stability', e.delta / 4));
    }
    case 'addMemory': {
      const who = whoActor(c, e.who);
      memory(c, who, e.kind, e.magnitude);
      return out(`memory ${e.kind} ${who ?? 'nobody'}`);
    }
    case 'assignOffice':
      return out(assignOffice(c));
    case 'callElection': {
      if (c.item.params['kind'] !== 'snapElection' || !playerSide(c)) return out('speech only');
      const refused = callSnapElection(s);
      if (refused !== null) {
        // Priced, not blocked: the call goes ahead outside the rules.
        if (!s.politics.snapPending) s.politics.snapPending = true;
        society(c, 'society.institutionalTrust', -4);
        plant(c, 'unconstitutional_call:{actor}', 0.7, true, null, 10);
        c.notes.push({
          kind: 'SnapElectionCalled',
          data: { electionTick: s.tick, outsideRules: refused },
        });
        return out(`snap election called outside the rules: ${refused}`);
      }
      c.notes.push({ kind: 'SnapElectionCalled', data: { electionTick: s.tick } });
      return out('snap election called');
    }
    case 'draftBill': {
      const p = c.item.params;
      const num = (k: string): number =>
        typeof p[k] === 'number' ? clamp(p[k] as number, -100, 100) : 0;
      const author = s.actors[c.doer];
      const b = draftBill(s, {
        title:
          typeof p['title'] === 'string'
            ? (p['title'] as string)
            : `${author?.name ?? 'Government'} bill`,
        position: {
          economic: num('economic') || (author?.ideology.economic ?? 0),
          social: num('social') || (author?.ideology.social ?? 0),
          national: num('national') || (author?.ideology.national ?? 0),
          authority: num('authority') || (author?.ideology.authority ?? 0),
        },
        tags: ['verb:legislate'],
        publicSupport: clamp(e.publicSupport, -1, 1),
      });
      b.sponsor = c.doer;
      const err = proposeBill(s, b.id, 'introduce');
      return out(`bill ${b.id} drafted${err === null ? ' and introduced' : ''}`);
    }
    case 'delayItem': {
      const cycles = e.cycles;
      if (t.kind === 'bill') {
        const b = s.laws.pipeline.find((x) => x.id === t.id);
        if (b) b.delayUntil = Math.max(b.delayUntil ?? s.tick, s.tick) + cycles;
        for (const m of s.politics.motions) if (m.billId === t.id) m.voteTick += cycles;
        return out(`bill ${t.id} delayed ${cycles}`);
      }
      const motions = s.politics.motions.filter(
        (m) =>
          (t.kind === 'party' && m.tabledBy === t.id) ||
          (t.kind === 'institution' && t.id === 'legislature'),
      );
      for (const m of motions) m.voteTick += cycles;
      if (motions.length > 0) return out(`${motions.length} motion(s) delayed ${cycles}`);
      return out(plant(c, 'delayed:{target}', 0.5, true, cycles, null));
    }
    case 'probe':
      return out(probe(c, e.measure, e.accuracy));
    case 'audit':
      return out(audit(c));
    case 'deploy': {
      const delta = harm(c, e.unrest, e.unrest > 0);
      const branch = Object.keys(s.nation.military.branches).sort()[0];
      if (branch && s.nation.military.deployments.length < MAX_DEPLOYMENTS)
        s.nation.military.deployments.push({
          id: `deploy:${s.actorSys.nextSeq++}`,
          branch: branch as never,
          mission: c.item.verb,
          region: t.kind === 'region' ? t.id : null,
          nation: t.kind === 'nation' && t.id !== s.nation.id ? t.id : null,
          sinceTick: s.tick,
          commander: null,
          objective: null,
          casualties: 0,
        });
      c.notes.push({ kind: 'Deployed', data: { target: targetKey(t), unrest: delta } });
      if (t.kind === 'region') {
        const r = s.nation.society.regions[t.id];
        if (r) r.unrest = round2(clamp(r.unrest + delta, 0, 100));
        return out(`region ${t.id} unrest ${round2(delta)}`);
      }
      if (t.kind === 'nation' && t.id !== s.nation.id) {
        const n = s.world.nations[t.id as keyof typeof s.world.nations];
        if (n) n.relationToPlayer.tension = round2(clamp(n.relationToPlayer.tension + 10, 0, 100));
        s.nation.security.borderTension[t.id] = round2(
          clamp((s.nation.security.borderTension[t.id] ?? 0) + 10, 0, 100),
        );
        return out(`border tension with ${t.id} +10`);
      }
      const fid = factionOf(s, t);
      const tm = fid ? s.tension[fid] : undefined;
      if (fid && tm) {
        tm.value = round2(clamp(tm.value + Math.abs(delta), 0, 100));
        return out(`tension ${fid} +${round2(Math.abs(delta))}`);
      }
      return out(society(c, 'society.unrest', delta / 2));
    }
    case 'operation': {
      // M10 operations layer (section 12): the mission's outcome tier, from the forces involved.
      const plan = planMission(s, c.content, t, c.item.params);
      if (typeof plan === 'string') return out(`no mission: ${plan}`);
      const odds = missionOdds(s, c.content, plan);
      // M10 slice 3: a politically driven mission into a restless region means firing on
      // civilians; the units may refuse (section 12 orders-refused check).
      // M10 slice 3b: while an uprising runs, the crowds are in every region's streets.
      const crowds = uprisingLive(s);
      const unrest =
        t.kind === 'region'
          ? crowds
            ? 100
            : (s.nation.society.regions[t.id]?.unrest ?? null)
          : null;
      const refusal = missionRefusal(
        s,
        c.content,
        plan.branch,
        plan.def.political,
        unrest,
        c.item.seq,
      );
      let tier = c.tier;
      // Troops sent against an uprising: obeyed, the crowds thin; refused, they grow.
      if (refusal && crowds && playerSide(c)) noteRepression(s, c.content, refusal.refused);
      if (refusal?.refused) {
        tier = c.tier === 'critical_failure' ? 'critical_failure' : 'failure';
        noteRefusal(s, c.content);
        c.notes.push({
          kind: 'OrdersRefused',
          data: { branch: plan.branch, mission: plan.def.id, p: refusal.p },
        });
      }
      const r = applyOperation(s, c.content, plan, tier, c.harmScale, c.item.seq);
      c.notes.push({
        kind: 'MissionResolved',
        data: {
          mission: plan.def.id,
          target: targetKey(t),
          branch: plan.branch,
          commander: plan.commander,
          tier,
          objective: r.objective,
          casualties: r.casualties,
          R: odds.R,
          p: Math.round(odds.p * 1000) / 1000,
        },
      });
      if (r.escalation) c.notes.push({ kind: 'EscalationChanged', data: { ...r.escalation } });
      return out(r.detail);
    }
    // M10 slice 5: a diplomacy act on a nation (section 13). An NPC has no foreign ministry to
    // order: its attempt falls back to a systemic nudge.
    case 'diplomacy': {
      if (!playerSide(c)) return out(society(c, 'society.institutionalTrust', -0.5));
      const plan = planDiplomacy(s, c.content, t, c.item.params);
      if (typeof plan === 'string') return out(`no diplomacy: ${plan}`);
      const r = applyDiplomacy(s, c.content, plan, c.tier, c.item.seq);
      c.notes.push({
        kind: 'DiplomacyResolved',
        data: { nation: plan.nation.id, act: plan.act.id, tier: c.tier, caught: r.caught },
      });
      if (r.signed)
        c.notes.push({
          kind: 'TreatySigned',
          data: { ...r.signed, nation: plan.nation.id },
        });
      return out(r.detail);
    }
    // M10 slice 2: the army as an institution (section 12). The government's levers: an NPC
    // has no army of its own to order, so its attempt falls back to a systemic nudge.
    case 'procure': {
      if (!playerSide(c)) return out(society(c, 'society.institutionalTrust', -0.5));
      const r = applyProcure(s, c.content, c.item.params, c.tier, c.item.seq);
      c.notes.push({
        kind: 'ProcurementOrdered',
        data: { item: r.item, deliveryTick: r.deliveryTick, kickback: r.kickback !== null },
      });
      return out(r.detail);
    }
    case 'militaryReform': {
      if (!playerSide(c)) return out(society(c, 'society.institutionalTrust', -0.5));
      const change = applyReform(s, c.content, c.item.params, c.tier, c.harmScale);
      c.notes.push({ kind: 'MilitaryReformed', data: { change } });
      return out(change);
    }
    case 'coupProof': {
      if (!playerSide(c)) return out(society(c, 'society.institutionalTrust', -0.5));
      const change = applyCoupProof(s, c.content, c.item.params, c.tier, c.harmScale);
      c.notes.push({ kind: 'CoupProofingChanged', data: { change } });
      return out(change);
    }
    case 'purge': {
      const who = t.kind === 'actor' ? t.id : leaderOf(s, t);
      const a = who ? s.actors[who] : undefined;
      if (!who || !a || !a.alive || who === s.player.actorId || !playerSide(c))
        return out(society(c, 'society.institutionalTrust', -1));
      const r = applyPurge(s, c.content, who, c.harmScale);
      if (!r.officer) {
        // A civilian: purged from office instead (a dismissal by another name).
        const office = vacate(s, who);
        if (office !== null) {
          noteVacancy(s, office, who);
          c.notes.push({ kind: 'OfficeChanged', data: { actor: who, office, change: 'vacated' } });
        }
        return out(office === null ? r.detail : `${who} purged from ${office}`);
      }
      const office = vacate(s, who);
      if (office !== null) noteVacancy(s, office, who);
      if (r.martyr)
        plant(
          c,
          'martyr:{target}',
          c.content.military.institution.coupProofing.purge.martyrStrength,
          true,
          null,
          null,
        );
      c.notes.push({
        kind: 'OfficerPurged',
        data: { actor: who, martyr: r.martyr, scars: s.nation.military.coupProofing.purgeScars },
      });
      return out(r.detail);
    }
    case 'delegateTask':
      return out(delegate(c));
    // M9 deception (section 16): they work on the player's own dossier, so only for the player.
    case 'feint':
      return out(
        c.item.side === 'player'
          ? applyFeint(s, c.content, c.item, e.strength, e.exposed)
          : 'feint (no dossier of theirs to poison)',
      );
    case 'counterintel':
      return out(
        c.item.side === 'player'
          ? applyCounterintel(s, c.content, c.item, e.reach, e.blur)
          : 'counterintel (nothing of theirs to map)',
      );
    case 'decoy':
      // The witnesses are fooled where the dossier learns from them (dossierAfterVerb).
      return out(`decoy believed x${e.believed}`);
    case 'composure':
      return out(c.item.side === 'player' ? applyComposure(s, c.content, e.delta) : 'composure');
  }
}

const MAX_RUMORS = 40;
const MAX_DEPLOYMENTS = 12;
/** informalInfluence gained per point of friendly shiftPosition on the leader (Y9). */
const EAR_PER_AMOUNT = 2;
/** Memory magnitude for a kept promise (a repaid favor). */
const PROMISE_KEPT = 20;

/** The player settles a favor they owe `creditor`. Returns true when one was repaid. */
function repayFavor(c: EffectContext, creditor: ActorId | null): boolean {
  const s = c.s;
  if (creditor === null) return false;
  // A debt created by this very act is not settled by it.
  const idx = s.player.favors.findIndex(
    (f) => f.owedBy === s.player.actorId && f.owedTo === creditor && f.sourceEvent !== c.source,
  );
  const f = s.player.favors[idx];
  if (!f) return false;
  s.player.favors.splice(idx, 1);
  c.memories.push({
    observer: creditor,
    other: s.player.actorId,
    kind: 'promiseKept',
    magnitude: PROMISE_KEPT * f.weight,
    known: true,
  });
  c.notes.push({
    kind: 'FavorChanged',
    data: { owedBy: s.player.actorId, owedTo: creditor, weight: f.weight, change: 'repaid' },
  });
  return true;
}

function hasEvidence(s: WorldState, id: ActorId): boolean {
  const f = getFlag(s.flags, `scandal:${id}`);
  // M10: a coup plot that was found (counterintelligence or an investigation) is evidence.
  const plot = getFlag(s.flags, `coup_evidence:${id}`);
  return (
    (f !== null && f.visible) ||
    (plot !== null && plot.visible) ||
    s.info.secrets.some((x) => x.revealedTick !== null && x.about.includes(id))
  );
}

/** Is a verb legal for the performer right now (section 6 step 1)? */
export function isLegal(
  s: WorldState,
  verb: VerbDef,
  performer: ActorId,
  target: TargetRef,
): boolean {
  const rule = verb.legality.rule;
  const holder = s.institutions.offices[s.institutions.executive.headOfGovernment]?.holder ?? null;
  const executive = (id: ActorId): boolean => {
    const o = s.actors[id]?.office;
    return o !== null && o !== undefined && s.institutions.offices[o]?.institution === 'executive';
  };
  switch (rule) {
    case 'legal':
      return true;
    case 'never':
      return false;
    case 'headOfGovernment':
      return performer === holder;
    case 'cabinet': {
      if (!executive(performer)) return false;
      // Dismissing someone outside the executive (a judge, a governor) is beyond the cabinet.
      return target.kind !== 'actor' || verb.id !== 'dismiss' || executive(target.id);
    }
    case 'evidence':
      return target.kind === 'actor' && hasEvidence(s, target.id);
  }
}

/** Remove an actor from their office (if any). Returns the vacated office id. */
export function vacate(s: WorldState, id: ActorId): OfficeId | null {
  const a = s.actors[id];
  if (!a || a.office === null) return null;
  const o = s.institutions.offices[a.office];
  if (o && o.holder === id) o.holder = null;
  const office = a.office;
  a.office = null;
  return office;
}

function assignOffice(c: EffectContext): string {
  const s = c.s;
  const t = c.item.target;
  const raw = c.item.params['office'];
  const target = t.kind === 'actor' ? s.actors[t.id] : undefined;
  if (!target || target.status !== 'active' || !target.alive) {
    plant(c, 'botched_appointment:{actor}', 0.3, true, 4, null);
    return 'nobody to appoint';
  }
  const officeId = (
    typeof raw === 'string' ? (raw.startsWith('office:') ? raw : `office:${raw}`) : null
  ) as OfficeId | null;
  const office = officeId ? s.institutions.offices[officeId] : undefined;
  if (!office || officeId === null || officeId === s.institutions.executive.headOfGovernment) {
    // No post named (or one that cannot be given): it becomes a promise, on the ledger.
    memory(c, target.id, 'promiseMade', 15);
    plant(c, 'promised_post:{target}', 0.5, false, 8, null);
    if (
      c.item.side === 'player' &&
      !s.player.favors.some((f) => f.owedBy === s.player.actorId && f.owedTo === target.id)
    ) {
      s.player.favors.push({
        id: `favor:${s.actorSys.nextSeq++}`,
        owedBy: s.player.actorId,
        owedTo: target.id,
        weight: 1,
        createdTick: s.tick,
        dueTick: s.tick + c.content.actorEngine.favors.dueCycles,
        sourceEvent: c.source,
      });
      c.notes.push({
        kind: 'FavorChanged',
        data: { owedBy: s.player.actorId, owedTo: target.id, weight: 1, change: 'promised' },
      });
    }
    return `post promised to ${target.id}`;
  }
  const prev = office.holder;
  if (prev === target.id) return `${target.id} already holds ${officeId}`;
  if (prev !== null) {
    vacate(s, prev);
    memory(c, prev, 'insult', -30);
    c.notes.push({
      kind: 'OfficeChanged',
      data: { actor: prev, office: officeId, change: 'replaced' },
    });
  }
  vacate(s, target.id);
  office.holder = target.id;
  target.office = officeId;
  target.comeback = null;
  if (c.item.side === 'player') repayFavor(c, target.id);
  c.notes.push({
    kind: 'OfficeChanged',
    data: { actor: target.id, office: officeId, change: 'appointed' },
  });
  return `${target.id} appointed to ${officeId}`;
}

function probe(
  c: EffectContext,
  measure: 'position' | 'reaction' | 'sentiment',
  accuracy: number,
): string {
  const s = c.s;
  const t = c.item.target;
  if (!playerSide(c)) return `${c.doer} sounds out ${targetKey(t)}`;
  const truth = measure === 'position' ? positionOf(s, t) : sentimentOf(s, t, measure);
  // A liar answers falsely (sound out, section 1A): dishonest actors flatter.
  const lead = t.kind === 'actor' ? s.actors[t.id] : null;
  const lie =
    measure === 'position' && lead && lead.traits.honesty < 40
      ? (40 - lead.traits.honesty) * 0.8
      : 0;
  const widen = 1 + TIER_ACCURACY_SHIFT[c.tier];
  const half = accuracy * widen;
  const h = hashToUnit('probe', c.item.seq, targetKey(t), s.tick);
  // The band contains the reported value, which is the truth unless someone lied; poor
  // samples (failure tiers) may miss.
  const miss = TIER_ACCURACY_SHIFT[c.tier] > 0 ? (h * 2 - 1) * half : 0;
  const centre = truth + lie + miss + (h * 2 - 1) * half * 0.5;
  const range = measure === 'position' ? [-100, 100] : [0, 100];
  const lo = Math.round(clamp(centre - half, range[0] ?? 0, range[1] ?? 100)) + 0;
  const hi = Math.round(clamp(centre + half, range[0] ?? 0, range[1] ?? 100)) + 0;
  s.verbs.probes.push({
    tick: s.tick,
    verb: c.item.verb,
    targetKey: targetKey(t),
    measure,
    lo,
    hi,
  });
  if (s.verbs.probes.length > MAX_PROBES)
    s.verbs.probes.splice(0, s.verbs.probes.length - MAX_PROBES);
  c.notes.push({
    kind: 'ProbeReported',
    data: { verb: c.item.verb, target: targetKey(t), measure, lo, hi },
  });
  return `probe ${measure} ${targetKey(t)} ${lo}..${hi}`;
}

const MAX_PROBES = 20;

function audit(c: EffectContext): string {
  const s = c.s;
  const t = c.item.target;
  const fin =
    s.institutions.offices[('office:' + c.content.economy.stats.financeOffice) as OfficeId]
      ?.holder ?? null;
  const touchesStats =
    (t.kind === 'institution' &&
      (t.id === 'statistics' || t.id === 'bureaucracy' || t.id === 'executive')) ||
    (t.kind === 'actor' && t.id === fin);
  if (touchesStats && fin !== null && statisticsBias(s, c.content, 'econ.gdpGrowth') !== 0) {
    plant(c, `cooked_books:${fin}`, 0.9, true, null, 12);
    s.derived.credInputs.statHonesty = round2(clamp(s.derived.credInputs.statHonesty - 15, 0, 100));
    memory(c, fin, 'exposure', -40);
    return `cooked statistics exposed (${fin})`;
  }
  const about = leaderOf(s, t);
  const sec = s.info.secrets.find(
    (x) => x.revealedTick === null && about !== null && x.about.includes(about),
  );
  if (sec && !sec.holders.includes(c.doer)) {
    sec.holders.push(c.doer);
    sec.holders.sort();
    c.notes.push({ kind: 'SecretRevealed', data: { secretId: sec.id, to: c.doer, public: false } });
    return `audit found ${sec.id}`;
  }
  return `the books of ${targetKey(t)} are in order`;
}

function delegate(c: EffectContext): string {
  const s = c.s;
  const t = c.item.target;
  const task = c.item.params['task'];
  const tk = c.item.params['taskTarget'];
  const delegateId = t.kind === 'actor' ? t.id : null;
  const d = delegateId ? s.actors[delegateId] : undefined;
  if (typeof task !== 'string' || typeof tk !== 'string' || !d) {
    if (d) adjustRelation(s, d.id, c.doer, 'trust', 3, c.content);
    return `vote of confidence in ${delegateId ?? 'nobody'}`;
  }
  const taskTarget = parseTargetKey(tk);
  const def = c.content.verbs.find((v) => v.id === task);
  if (!def || !taskTarget || !targetExists(s, taskTarget) || d.status !== 'active')
    return `task ${task} could not be handed over`;
  if (c.tier === 'failure') return `${d.id} declined ${task}`;
  if (c.tier === 'critical_failure') {
    plant(c, 'delegation_leaked:{actor}', 0.5, true, 4, null);
    return `${d.id} declined ${task}, and talked about it`;
  }
  c.queued.push({
    seq: -1,
    verb: task,
    actor: d.id,
    target: taskTarget,
    params: {},
    priority: def.priority,
    queuedTick: s.tick,
    source: 'delegate',
    side: c.item.side,
    planId: c.item.planId,
    stepId: null,
    checkAdjust:
      c.tier === 'partial'
        ? [{ source: 'delegate:handover', label: label('mod.handover'), value: -5 }]
        : [],
    capitalSpent: 0,
    causedBy: c.source,
  });
  return `${d.id} takes on ${task} -> ${tk} (${targetLabel(s, c.content, taskTarget)})`;
}

/** Investigating an actor surfaces off-screen plots they run (section 7). */
function revealPlots(s: WorldState, t: TargetRef): void {
  if (t.kind !== 'actor') return;
  for (const p of s.actorSys.plots) if (p.actor === t.id || p.other === t.id) p.revealed = true;
}
