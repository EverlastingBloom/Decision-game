/**
 * Fogged view (sections 3 and 14). The UI consumes only this projection, never WorldState.
 *
 * Displayed noise is deterministic: `hash(target, metric, tick, level)`, never the live RNG,
 * so reopening a screen never re-rolls uncertainty. Hidden values are `null` (shown as "?").
 */
import { cohabitation } from '../politics/presidency';
import { buildMilitaryView, type MilitaryView } from './view-military';
import { buildReputation, type ReputationView } from './view-reputation';
import { cloneJson } from '../save/canonical';
import { buildDifficultyView, type DifficultyView } from './view-difficulty';
import { buildPostMortem, type PostMortem } from '../scenarios/postmortem';
import { spillView, type SpillView } from '../politics/spill';
import { uprisingLive } from '../politics/uprising';
import { formationOptions } from '../coalition/government';
import {
  buildCoalitionView,
  buildLawView,
  type CoalitionView,
  buildNegotiationsView,
  type LawView,
  redLinesView,
  type NegotiationView,
  type RedLineView,
} from './view-coalition';
import type { ContentBundle } from '@mandate/content/schema';
import { hashToUnit } from '../hash';
import type { ActorId, FactionId, PartyId } from '../state/ids';
import type {
  ActorStatus,
  AgendaItem,
  Capitals,
  CounterintelReport,
  DecisionOption,
  FactionKind,
  GameOverRecord,
  Ideology,
  KnowledgeBase,
  ObservationLevel,
  Phase,
  TargetRef,
} from '../state/types';
import type { WorldState } from '../state/types';
import { laggedValue, statsLag } from '../economy';
import { factionName } from '../verbs/targets';
import { foggedWhipCount, type FoggedWhipCount } from '../politics/whip';
import { electoralCycle } from './phases';
import { buildIntelView, type IntelView } from './view-intel';
import { buildPressView, type PressView } from './view-press';
import { buildKnowledgeView, type KnowledgeView } from './view-knowledge';
import {
  buildAdviceView,
  buildPlansView,
  buildRumorsView,
  buildVerbsView,
  type AdviceView,
  type PlanView,
  type VerbsView,
  type RumorView,
} from './view-verbs';

export interface FoggedMetric {
  /** Displayed value (null when unknown at this observation level). */
  shown: number | null;
  /** Half-width of the uncertainty band around `shown` (0 = exact). */
  band: number;
  level: ObservationLevel;
  /** Reporting lag in cycles (official statistics only). */
  lag: number;
  /** Recent shown values, oldest first (sparklines); empty when not tracked. */
  series: number[];
}

export interface FoggedActor {
  id: ActorId;
  name: string;
  role: string;
  office: string | null;
  partyId: PartyId | null;
  status: ActorStatus;
  observation: ObservationLevel;
  /** Level >= 1 */
  factionId: FactionId | null;
  /** Level >= 2: approximate ideology (rounded, with deterministic noise). */
  ideology: Ideology | null;
  /** Level >= 3: archetype; level 4 adds exact traits. */
  archetype: string | null;
  traits: Record<string, number> | null;
}

export interface FoggedParty {
  id: PartyId;
  name: string;
  short: string;
  seats: number;
  inGovernment: boolean;
  leader: ActorId;
  /** Level >= 2 */
  cohesion: FoggedMetric;
  /** M5: red lines; hidden ones read "?" until probed or hit. */
  redLines: RedLineView[];
}

export interface FoggedFaction {
  id: FactionId;
  name: string;
  kind: FactionKind;
  /** Mood glyph at level >= 2, band at level >= 3 (section 17). */
  tension: FoggedMetric;
}

export interface FoggedView {
  tick: number;
  phase: Phase;
  term: number;
  cycleInTerm: number;
  player: {
    actorId: ActorId;
    attention: number;
    attentionMax: number;
    capitals: Capitals;
    capitalCaps: Capitals;
    capital: number;
    capitalCap: number;
    planBTokens: number;
    agenda: AgendaItem[];
  };
  nation: {
    id: string;
    name: string;
    telemetry: Record<string, FoggedMetric>;
    /** Active economic shocks are public news. */
    shocks: { labelKey: string; untilTick: number }[];
    /** The regions and their names: public (the map). */
    regions: { id: string; name: string }[];
  };
  actors: FoggedActor[];
  parties: FoggedParty[];
  factions: FoggedFaction[];
  legislature: {
    size: number;
    majority: number;
    constitutionId: string;
    electoralSystem: string;
    term: number;
    nextElectionTick: number;
    snapCallableFromTick: number;
    electionCalled: boolean;
    /** M10 slice 6b: the second chamber's seats by party (public), when there is one. */
    upper: {
      chamber: string;
      size: number;
      majority: number;
      seats: Record<string, number>;
    } | null;
    /** M10 slice 6b: the elected presidency (public), and bills a filibuster holds back. */
    presidency: {
      party: string | null;
      nextElectionTick: number;
      cohabitation: boolean;
      dissolveAt: number | null;
      lastRunoff: { tick: number; shares: Record<string, number> } | null;
    } | null;
    filibustered: string[];
    /** Pending motions with the whip count as the player sees it. */
    motions: {
      id: string;
      kind: string;
      voteTick: number;
      tabledBy: string;
      whip: FoggedWhipCount;
    }[];
    lastVote: {
      kind: string;
      passed: boolean;
      yes: number;
      no: number;
      abstain: number;
      tick: number;
    } | null;
    lastElection: {
      tick: number;
      votes: Record<string, number>;
      seats: Record<string, number>;
      turnout: number;
    } | null;
    bills: {
      id: string;
      title: string;
      status: string;
      tiedToConfidence: boolean;
      /** M5: committee amendments and who proposed them. */
      amendments: { id: string; by: string; kind: string; status: string }[];
      /** M5: budget lines and the finance minister's forecast (not the truth). */
      budget: {
        spendingPct: number;
        transfersPct: number;
        taxAdjust: number;
        forecastRevenue: number;
      } | null;
      repeals: string | null;
    }[];
  };
  coalition: { members: PartyId[]; seats: number } | null;
  visibleFlags: { key: string; strength: number }[];
  pendingDecisions: {
    id: string;
    promptKey: string;
    options: DecisionOption[];
    actionsRemaining: number;
    /** M9: something a careful reader notices about the offer (a bait's tell; strings key). */
    tellKey?: string;
  }[];
  /** M9: what counterintelligence found out about who reads you (section 16), newest last. */
  counterintel: CounterintelReport[];
  /** M9 (section 17): the tier's rules the player lives by, the term's quotas, and the Habit
   *  Meter once it is visible (by tier: always, after the first term, or earned through intel). */
  difficulty: DifficultyView;
  /** M9: What They Think of You, and the Out of Character tags (section 16). */
  reputation: ReputationView;
  /** Targets the player may put on the agenda this cycle. */
  agendaOptions: TargetRef[];
  /**
   * M10 slice 3b: the civil and soft coups as the player sees them. The street is public (the
   * crowds' size and the strike), the elites' mood is not; a spill's pledge counts are fogged.
   */
  crises: { uprising: UprisingView | null; spill: SpillView | null };
  /**
   * M10 slice 4: the world as the player sees it (the war room's data, section 13). Statuses and
   * public acts are news; trust and tension need an observation level; covert acts show only when
   * they were caught.
   */
  world: WorldView;
  /** M10 slice 7: your forces, borders, operations, and coup-proofing (the war room). */
  military: MilitaryView;
  gameOver: GameOverRecord | null;
  /** M4: the verb panel (catalog from content), queue, outcomes, probes, honeymoon. */
  verbs: VerbsView;
  /** M4: advice as the advisors claim it, with any tells the player noticed. */
  advice: AdviceView[];
  /** M4: rumors heard (never marked true or false). */
  rumors: RumorView[];
  /** M4: committed plans. */
  plans: PlanView[];
  /** M4: the player's favor ledger. */
  favors: { owedBy: string; owedTo: string; weight: number; dueTick: number | null }[];
  /** M5: negotiation sessions, open and recently closed. */
  negotiations: NegotiationView[];
  /** M5: power, partners on the ladder, clauses in force (section 9). */
  coalitionDetail: CoalitionView;
  /** M5: the clause catalog and the statute book (section 10). */
  laws: LawView;
  /** M6: the news, most recent first (what the briefing reports; warnings flagged). */
  news: { tick: number; labelKey: string; domain: string; severity: string; warning: boolean }[];
  /** M6: once the run has ended, the post-mortem (pivotal choices and what they led to). */
  postMortem: PostMortem | null;
  /** M9: once the run ends, the KnowledgeBase to keep for the next run (StorageAdapter). */
  carryOver: KnowledgeBase | null;
  /** M5: a government being formed (the player's party leads it), with starting sets. */
  formation: { formateur: string; deadline: number; options: string[][] } | null;
  /** M8: intel reports, beliefs, and sources as the player sees them (section 14). */
  intel: IntelView;
  /** M8: front pages, outlets, crowding, and bloc moods (section 14, Y5). */
  press: PressView;
  /** M8: Lab Notebook tallies, the Hypothesis Board, and Field Manual notes (section 1A). */
  knowledge: KnowledgeView;
}

/** News items the briefing shows. */
const NEWS_ITEMS = 12;
/** Noise scale (in party cohesion points) for the party cohesion readout. */
const COHESION_NOISE_SCALE = 8;
/** Noise scale (in tension points) for faction tension bands (section 17). */
const TENSION_NOISE_SCALE = 15;
/** Noise (in ideology points) applied before rounding approximate ideology to tens. */
const IDEOLOGY_NOISE = 15;

/** Deterministic fog: `true + noise(hash(target, metric, tick, level))`. */
export function fogMetric(
  trueValue: number,
  targetId: string,
  metric: string,
  tick: number,
  level: ObservationLevel,
  scale: number,
  noiseByLevel: readonly number[],
): FoggedMetric {
  const amp = scale * (noiseByLevel[level] ?? 1);
  const u = hashToUnit(targetId, metric, tick, level) * 2 - 1;
  const shown = Math.round((trueValue + u * amp) * 10) / 10;
  return { shown, band: Math.round(amp * 10) / 10, level, lag: 0, series: [] };
}

const HIDDEN: Omit<FoggedMetric, 'level'> = { shown: null, band: 0, lag: 0, series: [] };

/**
 * Bias a finance minister adds to official statistics (section 11): below the honesty threshold
 * they flatter growth and understate unemployment, scaled by how dishonest they are. Hidden.
 */
export function statisticsBias(s: WorldState, content: ContentBundle, metric: string): number {
  const S = content.economy.stats;
  const holder =
    s.institutions.offices[('office:' + S.financeOffice) as keyof typeof s.institutions.offices]
      ?.holder;
  const minister = holder ? s.actors[holder] : undefined;
  if (!minister || minister.traits.honesty >= S.honestyThreshold) return 0;
  // Once an audit has exposed the cooked books (M4), the figures come back straight.
  if (s.flags.byKey[`cooked_books:${minister.id}`] !== undefined) return 0;
  const k = (S.honestyThreshold - minister.traits.honesty) / S.honestyThreshold;
  if (metric === 'econ.gdpGrowth') return S.biasGrowth * k;
  if (metric === 'econ.unemployment') return -S.biasUnemployment * k;
  return 0;
}

/** Telemetry as the player sees it: reported = true(lagged) + bias + noise (section 11). */
export function foggedTelemetry(
  s: WorldState,
  content: ContentBundle,
): Record<string, FoggedMetric> {
  const tun = content.tunables;
  const level = tun.fog.playerTelemetryLevel as ObservationLevel;
  const official = new Set(content.economy.stats.official);
  const out: Record<string, FoggedMetric> = {};
  for (const metric of Object.keys(tun.fog.metricNoise).sort()) {
    const scale = tun.fog.metricNoise[metric] ?? 1;
    const lag = official.has(metric)
      ? statsLag(s.institutions.bureaucracy.statsQuality, content)
      : 0;
    const bias = statisticsBias(s, content, metric);
    const m = fogMetric(
      laggedValue(s, metric, lag) + bias,
      s.nation.id,
      metric,
      s.tick,
      level,
      scale,
      tun.fog.noiseByLevel,
    );
    const series: number[] = [];
    for (const e of s.nation.econ.history) {
      const v = e.values[metric];
      if (v === undefined || e.tick + lag > s.tick || e.tick + lag === s.tick) continue;
      series.push(
        fogMetric(v + bias, s.nation.id, metric, e.tick + lag, level, scale, tun.fog.noiseByLevel)
          .shown ?? 0,
      );
    }
    series.push(m.shown ?? 0);
    out[metric] = { ...m, lag, series };
  }
  return out;
}

/** Project true state into what the player may see. Pure. */
export function buildView(s: WorldState, content: ContentBundle): FoggedView {
  const tun = content.tunables;
  const noise = tun.fog.noiseByLevel;
  const telemetry = foggedTelemetry(s, content);

  const actors: FoggedActor[] = (Object.keys(s.actors) as ActorId[]).sort().map((id) => {
    const a = s.actors[id];
    if (!a) throw new Error(`missing actor ${id}`);
    const lvl = a.observation;
    const approx = (axis: keyof Ideology): number =>
      Math.round(
        (a.ideology[axis] + (hashToUnit(id, axis, s.tick, lvl) * 2 - 1) * IDEOLOGY_NOISE) / 10,
      ) * 10;
    return {
      id,
      name: a.name,
      role: a.role,
      office: a.office,
      partyId: a.partyId,
      status: a.status,
      observation: lvl,
      factionId: lvl >= 1 ? a.factionId : null,
      ideology:
        lvl >= 2
          ? {
              economic: approx('economic'),
              social: approx('social'),
              national: approx('national'),
              authority: approx('authority'),
            }
          : null,
      archetype: lvl >= 3 ? a.archetype : null,
      traits: lvl >= 4 ? { ...a.traits } : null,
    };
  });

  const parties: FoggedParty[] = (Object.keys(s.parties) as PartyId[]).sort().map((id) => {
    const p = s.parties[id];
    if (!p) throw new Error(`missing party ${id}`);
    const lvl = (s.info.observation[`party:${id}`]?.level ?? 0) as ObservationLevel;
    return {
      id,
      name: p.name,
      short: p.short,
      seats: p.seats,
      inGovernment: p.inGovernment,
      leader: p.leader,
      redLines: redLinesView(p),
      cohesion:
        lvl >= 2
          ? fogMetric(p.cohesion, id, 'cohesion', s.tick, lvl, COHESION_NOISE_SCALE, noise)
          : { ...HIDDEN, level: lvl },
    };
  });

  const factions: FoggedFaction[] = (Object.keys(s.factions) as FactionId[]).sort().map((id) => {
    const f = s.factions[id];
    if (!f) throw new Error(`missing faction ${id}`);
    const lvl = (s.info.observation[`faction:${id}`]?.level ?? 0) as ObservationLevel;
    const t = s.tension[id]?.value ?? 0;
    return {
      id,
      name: factionName(s, content, id),
      kind: f.kind,
      tension:
        lvl >= 2
          ? fogMetric(t, id, 'tension', s.tick, lvl, TENSION_NOISE_SCALE, noise)
          : { ...HIDDEN, level: lvl },
    };
  });

  const agendaOptions: TargetRef[] = [
    ...factions.map((f): TargetRef => ({ kind: 'faction', id: f.id })),
    ...parties
      .filter((p) => p.id !== s.actors[s.player.actorId]?.partyId)
      .map((p): TargetRef => ({ kind: 'party', id: p.id })),
  ];

  return {
    tick: s.tick,
    phase: s.phase,
    term: s.politics.term,
    cycleInTerm: electoralCycle(s),
    player: {
      actorId: s.player.actorId,
      attention: s.player.attention,
      attentionMax: s.player.attentionMax,
      capitals: { ...s.player.capitals },
      capitalCaps: { ...s.player.capitalCaps },
      capital: s.player.capital,
      capitalCap: s.player.capitalCap,
      planBTokens: s.player.planBTokens,
      agenda: s.player.agenda.map((a) => ({ ...a, target: { ...a.target } }) as AgendaItem),
    },
    nation: {
      id: s.nation.id,
      name: s.nation.name,
      telemetry,
      shocks: s.nation.econ.shocks.map((a) => ({
        labelKey: content.shocks.find((d) => d.id === a.shockId)?.labelKey ?? a.shockId,
        untilTick: a.untilTick,
      })),
      regions: Object.values(s.nation.society.regions)
        .map((r) => ({ id: String(r.id), name: r.name }))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    },
    actors,
    parties,
    factions,
    legislature: {
      size: s.institutions.legislature.chambers[0]?.size ?? 0,
      majority: s.institutions.legislature.majority,
      constitutionId: s.constitutionId,
      electoralSystem:
        s.constitution.electoral[
          (s.institutions.legislature.chambers[0]?.id ?? '').slice('chamber:'.length)
        ]?.system ?? 'unknown',
      term: s.politics.term,
      nextElectionTick: s.politics.nextElectionTick,
      snapCallableFromTick: s.politics.snapCallableFromTick,
      electionCalled: s.politics.snapPending,
      upper: (() => {
        const u = s.institutions.legislature.upper;
        return u
          ? { chamber: u.chamber, size: u.size, majority: u.majority, seats: { ...u.seats } }
          : null;
      })(),
      presidency: (() => {
        const p = s.politics.presidency;
        return p
          ? {
              party: p.party,
              nextElectionTick: p.nextElectionTick,
              cohabitation: cohabitation(s),
              dissolveAt: p.dissolveAt,
              lastRunoff: p.lastRunoff
                ? { tick: p.lastRunoff.tick, shares: { ...p.lastRunoff.shares } }
                : null,
            }
          : null;
      })(),
      filibustered: Object.keys(s.politics.presidency?.filibustered ?? {}).sort(),
      motions: s.politics.motions.map((m) => ({
        id: m.id,
        kind: m.kind,
        voteTick: m.voteTick,
        tabledBy: m.tabledBy,
        whip: foggedWhipCount(s, content, m),
      })),
      lastVote: s.politics.lastVote
        ? {
            kind: s.politics.lastVote.kind,
            passed: s.politics.lastVote.passed,
            ...s.politics.lastVote.tally,
            tick: s.politics.lastVote.tick,
          }
        : null,
      lastElection: (() => {
        const e = s.politics.history[s.politics.history.length - 1];
        return e
          ? { tick: e.tick, votes: { ...e.votes }, seats: { ...e.seats }, turnout: e.turnout }
          : null;
      })(),
      bills: s.laws.pipeline.map((b) => ({
        id: b.id,
        title: b.title,
        status: b.status,
        tiedToConfidence: b.tiedToConfidence,
        amendments: b.amendments.map((a) => ({
          id: a.id,
          by: a.by,
          kind: a.kind,
          status: a.status,
        })),
        budget: b.budget
          ? {
              spendingPct: b.budget.spendingPct,
              transfersPct: b.budget.transfersPct,
              taxAdjust: b.budget.taxAdjust,
              forecastRevenue: b.budget.forecastRevenue,
            }
          : null,
        repeals: b.repeals,
      })),
    },
    coalition: s.coalition ? { members: [...s.coalition.members], seats: s.coalition.seats } : null,
    visibleFlags: Object.values(s.flags.byId)
      .filter((f) => f.visible)
      .sort((a, b) => (a.key < b.key ? -1 : 1))
      .map((f) => ({ key: f.key, strength: Math.round(f.strength * 100) / 100 })),
    pendingDecisions: s.pendingDecisions.map((d) => ({
      id: d.id,
      promptKey: d.promptKey,
      options: d.options.map((o) => ({ ...o })),
      actionsRemaining: d.actionsRemaining,
      ...(d.tellKey !== undefined ? { tellKey: d.tellKey } : {}),
    })),
    counterintel: s.dossier.intel.map((r) => ({ ...r, axes: r.axes.map((a) => ({ ...a })) })),
    difficulty: buildDifficultyView(s, content),
    reputation: buildReputation(s, content),
    agendaOptions,
    crises: { uprising: buildUprisingView(s), spill: spillView(s, content) },
    world: buildWorldView(s, content.diplomacy.summits.crisis.threatsFrom),
    military: buildMilitaryView(s, content),
    gameOver: s.gameOver ? { ...s.gameOver } : null,
    verbs: buildVerbsView(s, content),
    advice: buildAdviceView(s),
    rumors: buildRumorsView(s),
    plans: buildPlansView(s),
    favors: s.player.favors.map((f) => ({
      owedBy: f.owedBy,
      owedTo: f.owedTo,
      weight: f.weight,
      dueTick: f.dueTick,
    })),
    negotiations: buildNegotiationsView(s, content),
    laws: buildLawView(s, content),
    postMortem: s.gameOver ? buildPostMortem(s, content) : null,
    carryOver: s.gameOver ? cloneJson(s.player.knowledge) : null,
    intel: buildIntelView(s, content),
    press: buildPressView(s, content),
    knowledge: buildKnowledgeView(s, content),
    news: [...s.butterfly.events.history]
      .reverse()
      .slice(0, NEWS_ITEMS)
      .map((h) => {
        const t = content.events.find((e) => e.id === h.template);
        return {
          tick: h.tick,
          labelKey: t?.labelKey ?? h.template,
          domain: h.domain,
          severity: t?.severity ?? 'low',
          warning: t?.warning ?? false,
        };
      }),
    coalitionDetail: buildCoalitionView(s, content),
    formation: s.coalitionSys.formation
      ? {
          formateur: s.coalitionSys.formation.formateur,
          deadline: s.coalitionSys.formation.deadline,
          options: formationOptions(s, content),
        }
      : null,
  };
}

/** Capitals type re-export for client convenience. */
export type { Capitals };

/** M10 slice 3b: what the player sees of a running uprising. */
export interface UprisingView {
  state: string;
  /** The crowds, rounded to 5 (everyone can see them). */
  mobilization: number;
  /** The general strike, rounded to a tenth. */
  paralysis: number;
  /** Tipping points already announced. */
  marks: string[];
}

function buildUprisingView(s: WorldState): UprisingView | null {
  const u = s.politics.uprising;
  if (!u || !uprisingLive(s)) return null;
  const inst = s.butterfly.scenarios.find((i) => i.id === u.scenario);
  return {
    state: inst?.state ?? '',
    mobilization: Math.round(u.mobilization / 5) * 5,
    paralysis: Math.round(u.paralysis * 10) / 10,
    marks: [...u.marks],
  };
}

/** M10 slice 4: one nation as the player sees it. */
export interface NationView {
  id: string;
  name: string;
  archetype: string;
  leader: string;
  status: string;
  distance: number;
  /** Rounded to 5; null below observation level 1. */
  trust: number | null;
  tension: number | null;
  sanctionsYou: boolean;
  bloc: string | null;
  /** M10 slice 5: you keep an embassy there; you sanction them. */
  embassy: boolean;
  youSanction: boolean;
}
/** M10 slice 5: a treaty you are party to (your own annexes included: you know them). */
export interface TreatyView {
  id: string;
  template: string;
  kind: string;
  parties: string[];
  status: string;
  signedTick: number;
  expiryTick: number | null;
  clauses: { id: string; text: string; obliges: string; status: string }[];
  annex: string | null;
  /** The annex has leaked. */
  annexOut: boolean;
  billId: string | null;
  vote: { yes: number; no: number; abstain: number; passed: boolean } | null;
}
/** M10 slice 6a: a summit as you see it (their ideals and reservation stay hidden). */
export interface SummitView {
  id: string;
  nation: string;
  crisis: boolean;
  status: string;
  round: number;
  maxRounds: number;
  deadlineTick: number;
  issues: { id: string; binary: boolean; position: number; counter: number | null }[];
  /** Your leverage over them, rounded to a tenth. */
  leverage: number;
  /** Whether threats are on the table this round. */
  threats: boolean;
  log: { round: number; by: string; move: string; issue: string | null; outcome: string | null }[];
}
/** M10 slice 5: what a defense pact asks of you. */
export interface ObligationView {
  treaty: string;
  aggressor: string;
  victim: string;
  dueTick: number;
  status: string;
}
export interface WorldView {
  nations: NationView[];
  /** Global demand for exports, as the markets report it (rounded). */
  globalDemand: number;
  /** Demand you lose to sanctions, tariffs, and neighbours' crises (rounded). */
  demandDrag: number;
  /** The blocs you belong to. */
  blocs: string[];
  /** What you saw the world do, newest last. */
  recent: { tick: number; nation: string; action: string; target: string; success: boolean }[];
  /** World-level shocks, newest last. */
  shocks: { tick: number; kind: string }[];
  /** M10 slice 5: your treaties, and your pact obligations (open first). */
  treaties: TreatyView[];
  obligations: ObligationView[];
  /** M10 slice 6a: open summits first, then the last few closed. */
  summits: SummitView[];
}

function buildWorldView(s: WorldState, threatsFrom: number): WorldView {
  const w = s.world;
  const on = w.sanctions.find((x) => x.target === 'player' && x.liftedTick === null);
  const nations: NationView[] = Object.values(w.nations)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((n) => {
      const id = n.id;
      const obs = s.info.observation[`nation:${id}`]?.level ?? 0;
      const r5 = (x: number): number => Math.round(x / 5) * 5;
      const bloc = w.blocs.find((b) => b.leader === id || b.members.includes(id))?.id ?? null;
      return {
        id,
        name: n.name,
        archetype: n.archetype,
        leader: n.leader,
        status: n.status,
        distance: n.distance,
        trust: obs >= 1 ? r5(n.relationToPlayer.trust) : null,
        tension:
          obs >= 1
            ? r5(Math.max(n.relationToPlayer.tension, s.nation.security.borderTension[id] ?? 0))
            : null,
        sanctionsYou: on?.by.includes(id) ?? false,
        bloc,
        embassy: n.embassy,
        youSanction: w.sanctions.some((x) => x.target === id && x.liftedTick === null && x.player),
      };
    });
  return {
    nations,
    globalDemand: Math.round(w.globalDemand),
    demandDrag: Math.round(w.demandDrag),
    blocs: w.blocs.filter((b) => b.player).map((b) => b.id),
    recent: w.log
      .filter((a) => a.seen)
      .slice(-10)
      .map((a) => ({
        tick: a.tick,
        nation: a.nation,
        action: a.action,
        target: a.target,
        success: a.success,
      })),
    shocks: w.shocks.map((x) => ({ tick: x.tick, kind: x.kind })),
    treaties: Object.values(w.treaties)
      .filter((t) => t.player && Array.isArray(t.clauses))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((t) => ({
        id: t.id,
        template: t.template,
        kind: t.kind,
        parties: [...t.parties],
        status: t.status,
        signedTick: t.signedTick,
        expiryTick: t.expiryTick,
        clauses: t.clauses.map((c) => ({
          id: c.id,
          text: c.text,
          obliges: c.obliges,
          status: c.status,
        })),
        annex: t.annex,
        annexOut:
          t.secretId !== null &&
          s.info.secrets.some((x) => x.id === t.secretId && x.revealedTick !== null),
        billId: t.billId,
        vote: t.vote ? { ...t.vote.tally, passed: t.vote.passed } : null,
      })),
    summits: [...w.summits]
      .sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1))
      .map((x) => ({
        id: x.id,
        nation: x.nation,
        crisis: x.crisis,
        status: x.status,
        round: x.round,
        maxRounds: x.maxRounds,
        deadlineTick: x.deadlineTick,
        issues: x.issues.map((i) => ({
          id: i.id,
          binary: i.binary,
          position: x.positions[i.id] ?? 0,
          counter: x.counter ? (x.counter[i.id] ?? null) : null,
        })),
        leverage: Math.round(x.leverage * 10) / 10 + 0,
        threats: !x.crisis || x.round + 1 >= threatsFrom,
        log: x.log.map((m) => ({ ...m })),
      })),
    obligations: w.obligations
      .filter((o) => o.party === 'player')
      .sort(
        (a, b) =>
          (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || a.dueTick - b.dueTick,
      )
      .map((o) => ({
        treaty: o.treaty,
        aggressor: o.aggressor,
        victim: o.victim,
        dueTick: o.dueTick,
        status: o.status,
      })),
  };
}
