/**
 * Save, load, replay (section 19) plus the Y1 checkpoint hook and Y11 export shapes.
 *
 * Save file: canonical JSON of `{ version, contentHash, rulesHash, seed, state }`. Compression (gzip) and
 * storage adapters live at the edges (cli / client), keeping core free of I/O.
 * Replay file: `{ version, contentHash, rulesHash, setup, seed, commands[], checkpoints[],
 * finalHash }`.
 */
import { emptyActorSys, emptyPlanState, emptyVerbState, seedActors } from '../actors/seed';
import { seedRedLines } from '../coalition/redlines';
import { emptyButterfly } from '../flags/sprouts';
import {
  calmLadder,
  emptyCoalitionSys,
  seatWeightedIdeology,
  seedSalience,
} from '../coalition/state';
import type { Command } from '../engine/commands';
import type { GameEvent } from '../engine/events';
import { STATE_VERSION, type NewGameSetup } from '../state/generate';
import { seedInfo } from '../info';
import { emptyInstitution, seedInstitution } from '../military/institution';
import { seedWorldAI } from '../foreign/setup';
import { seedTreaties } from '../foreign/treaties';
import type { ContentBundle } from '@mandate/content/schema';
import { calibrateEconomy } from '../economy';
import { generateBlocs, majorityOf, seatLegislators } from '../politics/elections';
import { rngStream } from '../rng';
import { label } from '../text';
import type { ChamberId, PartyId } from '../state/ids';
import type { WorldState } from '../state/types';
import { computeDerived, initialDerived } from '../telemetry';
import { canonicalJson, hashJson } from './canonical';
import { missingContentIds, type ContentId } from './content-id';
import { structuralFault } from './shape';

export { contentHashes, missingContentIds, type ContentHashes, type ContentId } from './content-id';

export {
  canonicalJson,
  cloneJson,
  fastClone,
  hashJson,
  findNonJson,
  CanonicalJsonError,
} from './canonical';

export interface SaveFile {
  version: number;
  /** The exact content build it was made with (a diagnostic). */
  contentHash: string;
  /** The rules it was made with (D-121), or null in a save from before that was recorded. */
  rulesHash: string | null;
  seed: number;
  state: WorldState;
}

/** Stable hash of a world state (determinism and golden replays). */
export function stateHash(state: WorldState): string {
  return hashJson(state);
}

export function serializeSave(state: WorldState, content: ContentId): string {
  const save: SaveFile = {
    version: state.version,
    contentHash: content.contentHash,
    rulesHash: content.rulesHash,
    seed: state.seed,
    state,
  };
  return canonicalJson(save);
}

/** A pure migration from version N to N+1. */
export type Migration = (
  raw: Record<string, unknown>,
  content: ContentBundle,
) => Record<string, unknown>;

/**
 * Migration chain keyed by source version. Empty at v1; every schema bump adds one entry and
 * a test with a stored fixture of the old version (section 19).
 */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  /** v1 -> v2 (M2): economy model fields, derived indices, world volatility, stats quality. */
  1: (raw, content) => {
    const s = raw as unknown as WorldState;
    const template = content.nations.find((n) => n.id === s.templateId) ?? content.nations[0];
    if (!template) throw new SaveError('migration 1->2 needs a nation template');
    const mid = (r: readonly [number, number]): number => Math.round((r[0] + r[1]) / 2);
    s.world.volatility = mid(template.volatility);
    s.institutions.bureaucracy.statsQuality = mid(template.bureaucracy.statsQuality);
    s.derived = initialDerived(content);
    // v1 rounded sector outputs; v2 requires gdp == sum(output) and the debt identity.
    const econ = s.nation.econ;
    econ.gdp = Object.keys(econ.sectors)
      .sort()
      .reduce((n, k) => n + (econ.sectors[k as keyof typeof econ.sectors]?.output ?? 0), 0);
    econ.debtToGdp = (econ.debt / econ.gdp) * 100;
    calibrateEconomy(s, content, mid(template.econ.bankFragility));
    computeDerived(s, content, false);
    return s as unknown as Record<string, unknown>;
  },
  /** v2 -> v3 (M3): full constitution in state, voter blocs, legislators, politics, bill fields. */
  2: (raw, content) => {
    const s = raw as unknown as WorldState;
    const id =
      s.constitutionId === 'parliamentary_placeholder'
        ? 'parliamentary_republic'
        : s.constitutionId;
    const def = content.constitutions.find((c) => c.id === id) ?? content.constitutions[0];
    const lower = def?.chambers.find((c) => c.role === 'lower');
    if (!def || !lower)
      throw new SaveError('migration 2->3 needs a constitution with a lower chamber');
    s.constitutionId = def.id;
    s.constitution = {
      ...(JSON.parse(JSON.stringify(def)) as Omit<
        WorldState['constitution'],
        'courts' | 'centralBankIndependence'
      >),
      courts: { ...def.courts, independence: s.institutions.courts.independence },
      centralBankIndependence: s.institutions.centralBank.independence,
    };
    const size = s.institutions.legislature.chambers[0]?.size ?? lower.size;
    s.institutions.legislature.chambers = [
      { id: `chamber:${lower.id}` as ChamberId, nameKey: lower.nameKey, size },
    ];
    s.institutions.legislature.majority = majorityOf(size);
    for (const p of Object.values(s.parties)) p.appeal = Math.max(1, p.voteShare);
    for (const b of [...s.laws.pipeline, ...s.laws.enacted]) {
      Object.assign(b, {
        position: null,
        publicSupport: 0,
        tiedToConfidence: false,
        stageEnteredTick: s.tick,
        delayUntil: null,
      });
    }
    const perTerm = content.tunables.engine.cyclesPerTerm;
    const term = Math.floor((s.tick - 1) / perTerm) + 1;
    s.politics = {
      term,
      nextElectionTick: term * perTerm,
      lastElectionTick: term > 1 ? (term - 1) * perTerm : null,
      snapCallableFromTick: s.tick,
      snapPending: false,
      uprising: null,
      spill: null,
      presidency: null,
      blocs: generateBlocs(content, rngStream(s.rng, 'migration.v3')),
      motions: [],
      lastVote: null,
      history: [],
      lastMotionTick: null,
      nextSeq: 0,
    };
    s.legislators = {};
    const seats: Record<string, number> = {};
    const votesPct: Record<string, number> = {};
    for (const p of Object.values(s.parties)) {
      seats[p.id] = p.seats;
      votesPct[p.id] = p.voteShare;
    }
    seatLegislators(s, content, {
      seats,
      votesPct,
      totalSeats: size,
      turnout: 0,
      districtWinners: [],
    });
    return s as unknown as Record<string, unknown>;
  },
  /** v3 -> v4 (M4): verbs, plans, actor system, actor hook fields, relation offsets, secrets. */
  3: (raw, content) => {
    const s = raw as unknown as WorldState;
    s.verbs = emptyVerbState();
    s.plans = emptyPlanState();
    s.actorSys = emptyActorSys();
    for (const sec of s.info.secrets) sec.revealedTick ??= null;
    seedActors(s, content);
    return s as unknown as Record<string, unknown>;
  },
  /**
   * v4 -> v5 (M5): party salience and origin, red lines for saves made before they existed,
   * coalition formateur and reaction ladder, clause contract fields, the coalition system.
   */
  4: (raw, content) => {
    const s = raw as unknown as WorldState;
    const r = rngStream(s.rng, 'migration.v5');
    const template = content.nations.find((n) => n.id === s.templateId) ?? content.nations[0];
    const parties = Object.values(s.parties);
    if (template && parties.every((p) => p.redLines.length === 0))
      seedRedLines(s.parties, template.parties.pool, content, r);
    for (const p of parties) p.origin = { kind: 'founding', from: [], tick: 1 };
    seedSalience(s.parties, content, r);
    const c = s.coalition;
    if (c) {
      const formateur = c.members.find((m) => c.trust[m] === undefined) ?? c.members[0];
      if (!formateur) throw new SaveError('migration 4->5: coalition without members');
      c.formateur = formateur;
      c.ladder = {};
      for (const p of Object.keys(c.trust).sort() as PartyId[]) c.ladder[p] = calmLadder(s.tick);
      c.clauses = c.clauses.map((cl) => ({
        ...cl,
        parties: cl.owner === 'all' ? [...c.members] : [cl.owner],
        createdTick: c.formedTick,
        status: 'active' as const,
        breaches: 0,
      }));
    }
    for (const b of [...s.laws.pipeline, ...s.laws.enacted]) {
      b.enactedTick ??= b.status === 'Enacted' ? b.stageEnteredTick : null;
      b.fidelity ??= [];
      b.reportedFidelity ??= [];
      b.appliedEffects ??= [];
      b.levers ??= {};
      b.ruling ??= null;
      b.budget ??= null;
      b.repeals ??= null;
      for (const am of b.amendments) {
        am.clauseIndex ??= null;
        am.sunsetCycles ??= null;
      }
    }
    s.coalitionSys = emptyCoalitionSys(s.parties, content);
    const own = s.actors[s.player.actorId]?.partyId;
    s.coalitionSys.policy = seatWeightedIdeology(s.parties, c ? c.members : own ? [own] : []);
    return s as unknown as Record<string, unknown>;
  },
  /** v5 -> v6 (M6): the butterfly root (sprouts, scenarios, systemic events). */
  5: (raw) => {
    const s = raw as unknown as WorldState;
    s.butterfly = emptyButterfly();
    return s as unknown as Record<string, unknown>;
  },
  /** v6 -> v7 (M8): intel sources, report fields, observation floors, the info id counter. */
  6: (raw, content) => {
    const s = raw as unknown as WorldState;
    s.info.nextSeq ??= 0;
    for (const r of s.info.reports) {
      r.verified ??= false;
      r.checkOf ??= null;
    }
    s.info.attention ??= [];
    s.info.frontPages ??= [];
    s.info.opinion ??= {};
    s.info.pressActionTick ??= s.tick;
    s.info.leakLog ??= [];
    s.info.notebook ??= [];
    s.info.hypotheses ??= [];
    for (const sec of s.info.secrets) {
      sec.heldSince ??= s.tick;
      sec.buriedUntil ??= null;
      sec.buried ??= false;
      sec.storyId ??= null;
    }
    for (const o of Object.values(s.info.outlets)) o.pressure ??= 0;
    for (const r of s.info.rumors) {
      r.denials ??= 0;
      r.originKnown ??= false;
      r.mutated ??= false;
    }
    seedInfo(s, content);
    return s as unknown as Record<string, unknown>;
  },
  /** v7 -> v8 (M9): the dossier's true pattern memory, and the rest of the M9 fields. */
  7: (raw) => {
    const s = raw as unknown as WorldState;
    s.dossier.truthSequences ??= { counts: {} };
    s.dossier.counters ??= { active: {}, fired: [] };
    s.dossier.intel ??= [];
    s.dossier.baits ??= { lastTick: null, log: [], pending: [] };
    for (const m of Object.values(s.tension)) {
      m.level ??= 0;
      m.demands ??= [];
      m.provocation ??= 0;
      m.relief ??= 0;
      m.breakpointTick ??= null;
    }
    s.pressure ??= { quota: { term: 1, targets: {}, strikes: 0, history: [] }, vacancies: [] };
    s.dossier.legend ??= null;
    return s as unknown as Record<string, unknown>;
  },
  /**
   * v8 -> v9 (M10 slice 1): the escalation ladder, war bookkeeping, mission records, and nation
   * distance. A v8 world had no foreign nations; it keeps none (missions stay at home).
   */
  8: (raw) => {
    const s = raw as unknown as WorldState;
    s.nation.security.escalation ??= {};
    s.nation.military.casualties ??= [];
    s.nation.military.warCycles ??= {};
    for (const d of s.nation.military.deployments) {
      d.commander ??= null;
      d.objective ??= null;
      d.casualties ??= 0;
    }
    for (const n of Object.values(s.world.nations)) n.distance ??= 1;
    return s as unknown as Record<string, unknown>;
  },
  /**
   * v9 -> v10 (M10 slice 2): the army as an institution. Patronage and counterintelligence
   * start at 0; the officers' resting discontent is set so nothing drifts on load.
   */
  9: (raw, content) => {
    const s = raw as unknown as WorldState;
    const mil = s.nation.military;
    mil.coupProofing.patronage ??= 0;
    mil.coupProofing.counterintel ??= 0;
    for (const b of Object.values(mil.branches))
      for (const q of b.procurementQueue) {
        q.item ??= q.label;
        q.value ??= 1;
        q.kickback ??= null;
      }
    if (!mil.institution) {
      mil.institution = emptyInstitution(mil.budget, mil.budgetShare);
      if (content) seedInstitution(s, content);
    }
    // Older steps computed the CRI before counterintelligence existed: recompute it.
    computeDerived(s, content, false);
    return s as unknown as Record<string, unknown>;
  },
  /**
   * v10 -> v11 (D-112): enacted bills used to stay in the pipeline as stale copies (frozen at
   * enactment) next to the live law in `laws.enacted`. Drop every pipeline bill whose id is on the
   * statute book; the live copy keeps its state.
   */
  10: (raw) => {
    const s = raw as unknown as WorldState;
    const enacted = new Set(s.laws.enacted.map((b) => b.id));
    s.laws.pipeline = s.laws.pipeline.filter((b) => !enacted.has(b.id));
    return s as unknown as Record<string, unknown>;
  },
  /**
   * v11 -> v12 (M10 slice 3): the coup record. A lite coup running in an old save keeps its
   * state; the record is made the first time a code hook runs for it.
   */
  11: (raw) => {
    const s = raw as unknown as WorldState;
    s.nation.military.coup ??= null;
    return s as unknown as Record<string, unknown>;
  },
  /**
   * v12 -> v13 (M10 slice 3b): the uprising and spill records. Neither scenario existed before,
   * so both start empty.
   */
  12: (raw) => {
    const s = raw as unknown as WorldState;
    s.politics.uprising ??= null;
    s.politics.spill ??= null;
    return s as unknown as Record<string, unknown>;
  },
  /**
   * v13 -> v14 (M10 slice 4): the world AI. Nations gain leaders, goals, relations with each
   * other, intel, beliefs, grudges, and a status; the world gains its business cycle, blocs,
   * sanctions, and logs (seedWorldAI fills whatever is missing).
   */
  13: (raw, content) => {
    const s = raw as unknown as WorldState;
    if (!content) throw new SaveError('migrating a v13 save needs the content bundle');
    seedWorldAI(s, content);
    return s as unknown as Record<string, unknown>;
  },
  // M10 slice 5 (D-116): full treaties, obligations, embassies, the player's sanctions, and
  // ratification bills.
  14: (raw, content) => {
    const s = raw as unknown as WorldState;
    if (!content) throw new SaveError('migrating a v14 save needs the content bundle');
    for (const n of Object.values(s.world.nations)) (n as { embassy?: boolean }).embassy ??= true;
    for (const x of s.world.sanctions) (x as { player?: boolean }).player ??= false;
    for (const b of [...s.laws.pipeline, ...s.laws.enacted])
      (b as { treaty?: unknown }).treaty ??= null;
    (s.world as { obligations?: unknown[] }).obligations ??= [];
    // Lite treaties carried no clauses and nothing ever wrote one: start the world's again.
    const full = Object.values(s.world.treaties ?? {}).some((t) => Array.isArray(t.clauses));
    if (!full) {
      s.world.treaties = {};
      seedTreaties(s, content);
    }
    return s as unknown as Record<string, unknown>;
  },
  // M10 slice 6a (D-117): summits and the crisis latch.
  15: (raw) => {
    const s = raw as unknown as WorldState;
    (s.world as { summits?: unknown[] }).summits ??= [];
    (s.world as { crisisLatch?: unknown[] }).crisisLatch ??= [];
    return s as unknown as Record<string, unknown>;
  },
  // M10 slice 6b: the second chamber and the presidency (no earlier preset had either).
  16: (raw) => {
    const s = raw as unknown as WorldState;
    (s.institutions.legislature as { upper?: unknown }).upper ??= null;
    (s.politics as { presidency?: unknown }).presidency ??= null;
    (s.constitution as { fragmentation?: unknown }).fragmentation ??= { extraParties: 0 };
    return s as unknown as Record<string, unknown>;
  },
  // M11 slice 5 (D-132): scenario packs; every earlier run started without one.
  17: (raw) => {
    const s = raw as unknown as WorldState;
    (s as { packId?: string | null }).packId ??= null;
    return s as unknown as Record<string, unknown>;
  },
  // M11 slice 8b (D-147): bills held their title in English; now a label. A title of the
  // player's own, or one this build no longer has, stays as it is.
  18: (raw, content) => {
    const s = raw as unknown as WorldState;
    if (content)
      for (const b of [...s.laws.enacted, ...s.laws.pipeline])
        b.title = titleLabel(b.title, content);
    return s as unknown as Record<string, unknown>;
  },
};

/** The label of a bill title that version 18 wrote in English. */
function titleLabel(title: string, content: ContentBundle): string {
  const en = content.strings['en'] ?? {};
  if (title === en['bill.budget']) return label('bill.budget');
  const [repeal = ''] = (en['bill.repeal'] ?? '').split('{law}');
  if (repeal && title.startsWith(repeal))
    return label('bill.repeal', { law: titleLabel(title.slice(repeal.length), content) });
  for (const tpl of content.diplomacy.treaties) {
    const key = `treaty.${tpl.id}.ratify`;
    const [before = ''] = (en[key] ?? '').split('{partner}');
    if (before && title.startsWith(before))
      return label(key, { partner: title.slice(before.length) });
  }
  const clause = content.clauses.find((c) => en[`clause.${c.id}.title`] === title);
  if (clause) return label(`clause.${clause.id}.title`);
  const template = content.billTemplates.find((x) => en[x.labelKey] === title);
  return template ? label(template.labelKey) : title;
}

export class SaveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SaveError';
  }
}

export interface LoadOptions {
  /**
   * The running build's content: migrations need it, and the save's rules hash and ids are
   * checked against it. Without it neither check runs.
   */
  content?: ContentBundle | null;
  /** A save made under other rules: load it with a warning (the default, D-121), or refuse. */
  onContentMismatch?: 'warn' | 'refuse';
}

export interface LoadResult {
  save: SaveFile;
  warnings: string[];
}

/** Read a save: parse, migrate, and check it is a run. Every refusal is a `SaveError`. */
export function deserializeSave(text: string, opts: LoadOptions = {}): LoadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SaveError('save is not readable');
  }
  const raw = (parsed ?? {}) as Record<string, unknown>;
  const warnings: string[] = [];
  let version = typeof raw['version'] === 'number' ? raw['version'] : NaN;
  if (!Number.isInteger(version)) throw new SaveError('save has no integer version');
  if (version > STATE_VERSION)
    throw new SaveError(`save version ${version} is newer than this build (${STATE_VERSION})`);
  let state = raw['state'] as Record<string, unknown>;
  while (version < STATE_VERSION) {
    const m = MIGRATIONS[version];
    if (!m) throw new SaveError(`no migration from version ${version}`);
    if (!opts.content)
      throw new SaveError(`migration from version ${version} needs the content bundle`);
    try {
      state = m(state, opts.content);
    } catch {
      throw new SaveError(`save is damaged: it could not be migrated from version ${version}`);
    }
    version += 1;
    state['version'] = version;
  }
  const contentHash = String(raw['contentHash'] ?? '');
  const rulesHash = typeof raw['rulesHash'] === 'string' ? raw['rulesHash'] : null;
  if (opts.content && rulesHash !== opts.content.rulesHash) {
    const msg = `save is from another version of the game (rules ${rulesHash ?? 'not recorded'}, this build ${opts.content.rulesHash})`;
    if (opts.onContentMismatch === 'refuse') throw new SaveError(msg);
    warnings.push(msg);
  }
  const fault = structuralFault(state);
  if (fault !== null) throw new SaveError(`save is damaged: ${fault}`);
  const run = state as unknown as WorldState;
  const missing = opts.content ? missingContentIds(run, opts.content) : [];
  if (missing.length > 0)
    throw new SaveError(`save needs content this version no longer has: ${missing.join(', ')}`);
  return { save: { version, contentHash, rulesHash, seed: run.seed, state: run }, warnings };
}

// ---------------------------------------------------------------------------------------------
// Replay (section 19) with per-cycle checkpoints (Y1 hook)
// ---------------------------------------------------------------------------------------------

export interface ReplayCheckpoint {
  tick: number;
  /** Number of commands applied before this checkpoint. */
  commandIndex: number;
  hash: string;
}

export interface ReplayFile {
  format: 'mandate-replay';
  version: number;
  contentHash: string;
  /** The rules it was recorded under (D-121). Replays from before that lack it. */
  rulesHash?: string;
  setup: NewGameSetup;
  seed: number;
  commands: Command[];
  /** Y1: a checkpoint at the start of every cycle (state hash; full snapshots are opt-in). */
  checkpoints: ReplayCheckpoint[];
  finalHash: string;
}

/** Minimal engine surface replay needs (avoids a cycle with engine/index). */
export interface ReplayEngine {
  init(setup: NewGameSetup): WorldState;
  dispatch(
    state: WorldState,
    cmd: Command,
  ): { state: WorldState; events: GameEvent[]; errors: { code: string; message: string }[] };
  readonly content: ContentId;
}

export interface ReplayRecorder {
  readonly state: WorldState;
  dispatch(cmd: Command): { events: GameEvent[]; errors: { code: string; message: string }[] };
  finish(): ReplayFile;
}

/** Record a run: every accepted command is stored, rejected ones are not. */
export function recordReplay(engine: ReplayEngine, setup: NewGameSetup): ReplayRecorder {
  let state = engine.init(setup);
  const commands: Command[] = [];
  const checkpoints: ReplayCheckpoint[] = [
    { tick: state.tick, commandIndex: 0, hash: stateHash(state) },
  ];
  return {
    get state() {
      return state;
    },
    dispatch(cmd: Command) {
      const r = engine.dispatch(state, cmd);
      if (r.errors.length === 0) {
        commands.push(cmd);
        const prevTick = state.tick;
        state = r.state;
        if (state.tick !== prevTick)
          checkpoints.push({
            tick: state.tick,
            commandIndex: commands.length,
            hash: stateHash(state),
          });
      }
      return { events: r.events, errors: r.errors };
    },
    finish(): ReplayFile {
      return {
        format: 'mandate-replay',
        version: state.version,
        contentHash: engine.content.contentHash,
        rulesHash: engine.content.rulesHash,
        setup,
        seed: setup.seed,
        commands: commands.slice(),
        checkpoints: checkpoints.slice(),
        finalHash: stateHash(state),
      };
    },
  };
}

export interface ReplayResult {
  state: WorldState;
  finalHash: string;
  matches: boolean;
  /** Index of the first checkpoint whose hash differs, or -1. */
  firstDivergentCheckpoint: number;
  rejectedCommand: number;
}

/**
 * Why a replay cannot reproduce on this content, or null when its rules are the same (D-121):
 * a changed sentence does not matter, any retuned number does.
 */
export function replayContentFault(replay: ReplayFile, content: ContentId): string | null {
  if (replay.rulesHash === content.rulesHash) return null;
  return `rules changed: ${replay.rulesHash ?? 'not recorded'} -> ${content.rulesHash}`;
}

/** Re-run a replay from a fresh init and compare hashes. */
export function playReplay(
  engine: ReplayEngine,
  replay: ReplayFile,
  upToCommand: number = replay.commands.length,
): ReplayResult {
  let state = engine.init(replay.setup);
  let cp = 0;
  let firstDivergent = -1;
  const checkCp = (index: number): void => {
    const c = replay.checkpoints[cp];
    if (c && c.commandIndex === index) {
      if (firstDivergent < 0 && c.hash !== stateHash(state)) firstDivergent = cp;
      cp += 1;
    }
  };
  checkCp(0);
  let rejected = -1;
  for (let i = 0; i < upToCommand; i++) {
    const cmd = replay.commands[i];
    if (!cmd) break;
    const r = engine.dispatch(state, cmd);
    if (r.errors.length > 0) {
      rejected = i;
      break;
    }
    state = r.state;
    checkCp(i + 1);
  }
  const finalHash = stateHash(state);
  return {
    state,
    finalHash,
    matches:
      rejected < 0 &&
      firstDivergent < 0 &&
      (upToCommand < replay.commands.length || finalHash === replay.finalHash),
    firstDivergentCheckpoint: firstDivergent,
    rejectedCommand: rejected,
  };
}

// ---------------------------------------------------------------------------------------------
// Event log (append-only NDJSON beside the save) and bounded in-memory window
// ---------------------------------------------------------------------------------------------

export function eventsToNdjson(events: readonly GameEvent[]): string {
  return events.map((e) => canonicalJson(e)).join('\n') + (events.length > 0 ? '\n' : '');
}

/** Append to a bounded window (section 22: last 500 events in memory). Returns a new array. */
export function appendWindow<T>(window: readonly T[], items: readonly T[], max: number): T[] {
  const out = window.concat(items);
  return out.length > max ? out.slice(out.length - max) : out;
}

// ---------------------------------------------------------------------------------------------
// Y11 / X4: reserved shapes for run export and the Chronicle (full feature after M12)
// ---------------------------------------------------------------------------------------------

export interface ChronicleEntry {
  tick: number;
  headlineKey: string;
  params: Record<string, string | number>;
  causedBy: string | null;
}

export interface RunExport {
  format: 'mandate-run';
  version: number;
  seedCode: string;
  replay: ReplayFile;
  chronicle: ChronicleEntry[];
  summary: { cause: string | null; finalTick: number; terms: number };
  finalHash: string;
}
