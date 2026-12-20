/**
 * WorldState and related shapes (section 4, plus hooks from sections 7-17 and Y6).
 *
 * Rules: every field is JSON-serializable; absent values are `null`, never `undefined`;
 * no classes, no functions. Fields marked SPEC come from docs/DESIGN.md and must not be
 * removed or renamed without a decision entry. Optional SPEC fields (`x?: T`) are stored
 * as `x: T | null` so persisted data never contains `undefined` (see DECISIONS.md).
 */
import type {
  ConstitutionDef,
  DiscontentDriverId,
  ThresholdRuleDef,
} from '@mandate/content/schema';
import type { RngState } from '../rng';
import type {
  ActorId,
  BillId,
  BranchId,
  ChamberId,
  LegislatorId,
  MotionId,
  DecisionId,
  DonorId,
  EventId,
  FactionId,
  FlagId,
  IssueId,
  NationId,
  NegotiationId,
  OfficeId,
  OutletId,
  PartyId,
  Pct,
  RegionId,
  RoleId,
  ScheduledId,
  SecretId,
  SectorId,
  SourceId,
  Tick,
  TreatyId,
  VerbId,
} from './ids';

// ---------------------------------------------------------------------------------------------
// Root
// ---------------------------------------------------------------------------------------------

export type Phase =
  | 'Briefing'
  | 'Agenda'
  | 'Negotiation'
  | 'Resolution'
  | 'Aftermath'
  | 'Election'
  | 'GameOver';

/** SPEC: root state. */
export interface WorldState {
  version: number;
  seed: number;
  rng: RngState;
  tick: Tick;
  phase: Phase;
  difficulty: DifficultyConfig;
  player: PlayerState;
  nation: NationState;
  world: WorldNations;
  actors: Record<ActorId, Actor>;
  factions: Record<FactionId, Faction>;
  parties: Record<PartyId, Party>;
  institutions: InstitutionSet;
  laws: LawBook;
  coalition: CoalitionState | null;
  flags: FlagStore;
  pendingDecisions: Decision[];
  scheduled: ScheduledItem[];
  info: InfoState;
  dossier: DossierState;
  tension: Record<FactionId, TensionMeter>;
  log: EventLogRef;
  /** Added: terminal record once phase is GameOver (null otherwise). */
  gameOver: GameOverRecord | null;
  /** Added: the constitution preset id this run was generated with. */
  constitutionId: string;
  /** Added: nation template id this run was generated with. */
  templateId: string;
  /** Added (M11 slice 5, D-132): the scenario pack this run started from, or null. */
  packId: string | null;
  /** Added (M2): derived indices computed at Briefing (section 5). */
  derived: DerivedIndices;
  /** Added (M3): the constitution in force (data; reformable by amendment later). */
  constitution: Constitution;
  /** Added (M3): lightweight legislator records, one per seat (section 22 scale limits). */
  legislators: Record<LegislatorId, Legislator>;
  /** Added (M3): elections, motions, votes. */
  politics: PoliticsState;
  /** Added (M4): verb queue, recent history, leverage, probes, learning budget (section 6). */
  verbs: VerbState;
  /** Added (M4): committed multi-step plans (section 6). */
  plans: PlanState;
  /** Added (M4): off-screen plots, advice, complicity (section 7, Y3). */
  actorSys: ActorSystemState;
  /** Added (M5): negotiation sessions, formation, credibility (section 9). */
  coalitionSys: CoalitionSystemState;
  /** Added (M6): sprouts, scenarios, systemic events (section 15). */
  butterfly: ButterflyState;
  /** Added (M9): quotas, strikes, and successors (section 17). */
  pressure: PressureState;
}

/** A labelled contribution to a probability (section 15 "everything traceable"). */
export interface ProbabilityTerm {
  source: string;
  value: number;
}

/** A sprout that fired (kept for the post-mortem's causal graph). */
export interface SproutRecord {
  tick: Tick;
  sprout: string;
  binding: Record<string, string>;
  p: number;
  breakdown: ProbabilityTerm[];
  /** Tick the emission is (or was) due. */
  dueTick: Tick;
  emitted: boolean;
  event: EventId | null;
}

/** A running scenario (section 15 framework). */
export interface ScenarioInstance {
  id: string;
  def: string;
  state: string;
  roles: Record<string, string>;
  startedTick: Tick;
  stateSince: Tick;
  history: { state: string; tick: Tick; p: number; breakdown: ProbabilityTerm[] }[];
  /** Added (M9): each cycle's true chances of moving on, for the post-mortem (newest last). */
  odds?: { tick: Tick; state: string; next: { to: string; p: number }[] }[];
  /** Tripwire warnings emitted so far, and when the last one was. */
  warnings: number;
  lastWarningTick: Tick | null;
  /** Terminal outcome id once the scenario has ended. */
  outcome: string | null;
}

export interface OpenSystemicEvent {
  id: string;
  template: string;
  domain: string;
  severity: 'low' | 'medium' | 'high';
  tick: Tick;
  subject: string | null;
}

export interface ButterflyState {
  sprouts: { cooldowns: Record<string, Tick>; history: SproutRecord[] };
  scenarios: ScenarioInstance[];
  events: {
    open: OpenSystemicEvent[];
    history: { tick: Tick; template: string; domain: string }[];
  };
  nextSeq: number;
}

export interface GameOverRecord {
  tick: Tick;
  cause:
    | 'removed'
    | 'coup'
    | 'assassination'
    | 'noConfidence'
    | 'termLimit'
    /** M10 slice 3b: the civil coup (the streets) and the soft coup (your own party). */
    | 'uprising'
    | 'spill'
    /** M10 slice 6b: convicted at an impeachment trial. */
    | 'impeached'
    /** M10 slice 6c: your deputy took the government (shadow cabinet). */
    | 'usurped'
    /** M10 slice 7: you stepped down (the Resign command). */
    | 'resigned'
    | 'other';
  terminalEvent: EventId | null;
}

export type DifficultyTier = 'Observer' | 'Statesman' | 'Realpolitik' | 'Day50';
export type AdaptationTier = 'Naive' | 'Observant' | 'Ruthless' | 'Paranoid';

export interface DifficultyConfig {
  tier: DifficultyTier;
  adaptation: AdaptationTier;
  chaosMode: boolean;
  consequenceSpeed: 1 | 2 | 3;
}

// ---------------------------------------------------------------------------------------------
// Player (section 4, Y6)
// ---------------------------------------------------------------------------------------------

/** Y6: multiple capital types. `foreign` is optional in SPEC; stored as a number here. */
export interface Capitals {
  public: number;
  elite: number;
  donor: number;
  military: number;
  foreign: number;
}
export type CapitalCaps = Capitals;
export type CapitalType = keyof Capitals;

/** Y6: vector cost. */
export interface Cost {
  attention?: number;
  budget?: number;
  capitals?: Partial<Capitals>;
  favors?: number;
}

export interface PlayerState {
  actorId: ActorId;
  /** SPEC field kept as a derived accessor: always `capitals.public + capitals.elite` (Y6 MVP rule). */
  capital: number;
  /** SPEC field kept as a derived accessor: always `capitalCaps.public + capitalCaps.elite`. */
  capitalCap: number;
  attention: number;
  attentionMax: number;
  favors: Favor[];
  health: number;
  burnout: number;
  principles: Principle[];
  slide: number;
  knowledge: KnowledgeBase;
  /** Y6 */
  capitals: Capitals;
  capitalCaps: CapitalCaps;
  /** Added: agenda chosen this cycle (cleared at Briefing). */
  agenda: AgendaItem[];
  /** Added: monotonically increasing command counter (anti-save-scum fork key, section 17). */
  commandSeq: number;
  /** Added: Plan B tokens remaining this term (section 6). */
  planBTokens: number;
}

export interface Favor {
  id: string;
  /** Who owes whom. `owedBy` owes `owedTo`. */
  owedBy: ActorId;
  owedTo: ActorId;
  weight: number;
  createdTick: Tick;
  dueTick: Tick | null;
  sourceEvent: EventId | null;
}

export interface Principle {
  id: string;
  labelKey: string;
  strength: number;
  compromisedCount: number;
}

/** Cross-run persistent knowledge (section 17). Lives in the profile, mirrored here per run. */
export interface KnowledgeBase {
  entries: Record<string, KnowledgeEntry>;
  runsCompleted: number;
  legendProfile: PlayerProfile | null;
}
export interface KnowledgeEntry {
  id: string;
  category: 'archetype' | 'scenario' | 'sprout' | 'counter' | 'tell' | 'hypothesis';
  seenCount: number;
  lastRun: number;
  /** Added (M9): the run it was first noted in (the post-mortem's "knowledge unlocked"). */
  firstRun?: number;
}

export type TargetRef =
  | { kind: 'actor'; id: ActorId }
  | { kind: 'party'; id: PartyId }
  | { kind: 'faction'; id: FactionId }
  | { kind: 'nation'; id: NationId }
  | { kind: 'bill'; id: BillId }
  | { kind: 'region'; id: RegionId }
  | { kind: 'institution'; id: string }
  | { kind: 'public'; id: 'public' }
  | { kind: 'secret'; id: SecretId };

export type TargetKind = TargetRef['kind'];

export type ActorRef = { kind: 'player' } | { kind: 'actor'; id: ActorId };

export interface AgendaItem {
  kind: 'focus' | 'crisis' | 'bill' | 'summit';
  target: TargetRef;
}

// ---------------------------------------------------------------------------------------------
// Nation telemetry (ground truth)
// ---------------------------------------------------------------------------------------------

export interface NationState {
  id: NationId;
  name: string;
  population: number;
  econ: {
    gdp: number;
    gdpGrowth: number;
    inflation: number;
    unemployment: number;
    debt: number;
    debtToGdp: Pct;
    deficit: Pct;
    tradeBalance: number;
    currency: number;
    bondYield: number;
    sectors: Record<SectorId, Sector>;
    centralBankRate: number;
    // ---- Added (M2): economy v1 model state (section 11). Hidden from the player. ----
    /** Real output index (same units as gdp at generation). */
    realGdp: number;
    potentialGdp: number;
    /** Annual potential growth, percent. */
    potentialGrowth: number;
    naturalUnemployment: number;
    bankFragility: Pct;
    /** Average interest rate paid on the debt stock (reprices toward bondYield). */
    effectiveRate: number;
    /** Annualized revenue and spending (incl. interest excluded), same units as gdp. */
    revenue: number;
    spending: number;
    /** Monthly EMA of the policy rate and of the real rate: monetary transmission lag. */
    rateLag: number;
    realRateLag: number;
    /** Currency depreciation in percent during the last sub-step (feeds inflation). */
    lastDepreciation: number;
    energyShock: number;
    policy: EconPolicy;
    anchors: EconAnchors;
    shocks: ActiveShock[];
    spiral: { substeps: number; lastWarningTick: Tick | null };
    history: EconHistoryEntry[];
  };
  society: {
    stability: Pct;
    approval: Pct;
    unrest: Pct;
    gini: number;
    mediaFreedom: Pct;
    institutionalTrust: Pct;
    corruption: Pct;
    regions: Record<RegionId, Region>;
  };
  security: {
    crime: Pct;
    terrorThreat: Pct;
    borderTension: Record<NationId, Pct>;
    /** M10: the escalation ladder per foreign nation (section 12). Absent means 'none'. */
    escalation: Record<NationId, EscalationState>;
  };
  military: MilitaryState;
}

export interface Sector {
  id: SectorId;
  output: number;
  employment: number;
  growth: number;
  subsidy: number;
  tax: number;
  lobbyPower: Pct;
}

export interface Region {
  id: RegionId;
  name: string;
  population: number;
  unrest: Pct;
  separatism: Pct;
  governor: ActorId | null;
  governorAmbition: number;
  rural: boolean;
}

/** SPEC (section 12). Populated as a lite placeholder until M10. */
export interface MilitaryState {
  branches: Record<BranchId, Branch>;
  budget: number;
  budgetShare: Pct;
  conscription: 'volunteer' | 'selective' | 'universal';
  doctrine:
    | 'territorialDefense'
    | 'expeditionary'
    | 'counterInsurgency'
    | 'deterrence'
    | 'internalSecurity';
  nuclear: {
    has: boolean;
    doctrine: 'none' | 'minimum' | 'firstUse';
    command: ActorId | null;
  } | null;
  officerCorps: { factions: OfficerFaction[]; cohesion: Pct; politicization: Pct; discontent: Pct };
  commanders: ActorId[];
  coupProofing: {
    counterbalance: number;
    purgeScars: number;
    politicalCommissars: number;
    rotation: number;
    /** Added (M10 slice 2): patronage and perks, 0..100 (section 12 coup-proofing table). */
    patronage: number;
    /** Added (M10 slice 2): the counterintelligence investment level, 0..100 (CRI w7 term). */
    counterintel: number;
  };
  deployments: Deployment[];
  /** M10: casualties by cycle, kept for the war-weariness window (section 12). */
  casualties: { tick: Tick; count: number }[];
  /** M10: cycles spent at limited or full war, per nation (war weariness compounds with time). */
  warCycles: Record<NationId, number>;
  /** M10 slice 2: the army as an institution (section 12). */
  institution: MilitaryInstitution;
  /** M10 slice 3: the coup in progress, or the last one (section 12 state machine). */
  coup: CoupRecord | null;
}
/** M10 slice 3: what the coup's code hooks keep (the scenario instance keeps its state). */
export interface CoupRecord {
  /** The military_coup scenario instance this belongs to. */
  scenario: string;
  plotter: ActorId;
  /** Branches turned to the plotter, in the order they turned. */
  recruited: BranchId[];
  /** Share of all branch Power that is on the plotter's side, 0..1. */
  rebelShare: number;
  /** When counterintelligence or an investigation first found the plot. */
  detectedTick: Tick | null;
  /** 0..100; above the content threshold the plot is hard to deny and an arrest is lawful. */
  evidence: number;
  /** The execution, sub-round by site (empty until then). */
  rounds: CoupRound[];
  result: 'success' | 'failure' | 'civilWar' | 'negotiated' | null;
}
export interface CoupRound {
  round: number;
  site: string;
  rebel: number;
  loyal: number;
  /** The rebels' chance at this site this round. */
  p: number;
  winner: 'rebel' | 'loyal';
  /** Units of this side refused to fire on the crowd. */
  refused: 'rebel' | 'loyal' | null;
}
/** M10 slice 2: what drives officers' discontent, and what the state fears of its own army. */
export interface MilitaryInstitution {
  /** Each driver's pressure as of the last Aftermath (labelled, for the breakdown). */
  drivers: Record<DiscontentDriverId, number>;
  /** Acts that offended the officers; they fade each cycle. */
  pulses: { interference: number; purges: number };
  /** Where discontent rests with every driver at zero (the corps' temperament). */
  restingDiscontent: number;
  /** The defence budget the officers expect (billions a year). */
  budgetExpectation: number;
  /** The founding defence share of GDP; spending above or below it is paid every cycle. */
  baseBudgetShare: number;
  /** Patronage the officers have grown used to (dependency). */
  perksExpected: number;
  /** False-positive pressure from purge scars and counterintelligence, 0..100. */
  paranoia: number;
}
/** M10: the escalation ladder (section 12). */
export type EscalationState = 'none' | 'showOfForce' | 'skirmish' | 'limitedWar' | 'fullWar';
export interface Branch {
  id: BranchId;
  size: number;
  quality: number;
  readiness: Pct;
  equipment: Pct;
  morale: Pct;
  /** Loyalty to whom: the player, the constitution ('state'), or a commander (ActorId). */
  loyalty: Record<string, number>;
  procurementQueue: ProcurementItem[];
  stationedRegion: RegionId | null;
}
export interface OfficerFaction {
  id: string;
  label: string;
  leader: ActorId | null;
  share: Pct;
}
export interface ProcurementItem {
  id: string;
  label: string;
  cost: number;
  deliveryTick: Tick;
  /** Added (M10 slice 2): the catalogue item (content military.institution.procurement). */
  item: string;
  /** Added: share of the item's value that will arrive (tier, less any skim). */
  value: number;
  /** Added: the officer who took a kickback on the order, if one did. */
  kickback: ActorId | null;
}
export interface Deployment {
  id: string;
  branch: BranchId;
  mission: string;
  region: RegionId | null;
  nation: NationId | null;
  sinceTick: Tick;
  /** M10 operations layer: who commanded it, how it ended, what it cost (section 12). */
  commander: ActorId | null;
  objective: 'achieved' | 'partial' | 'failed' | null;
  casualties: number;
}

// ---------------------------------------------------------------------------------------------
// Actors (section 7)
// ---------------------------------------------------------------------------------------------

export type ObservationLevel = 0 | 1 | 2 | 3 | 4;
export type ActorStatus = 'active' | 'jailed' | 'exiled' | 'dead' | 'defected';

export interface Actor {
  id: ActorId;
  name: string;
  role: RoleId;
  partyId: PartyId | null;
  factionId: FactionId | null;
  alive: boolean;
  status: ActorStatus;
  traits: Traits;
  skills: {
    negotiation: number;
    intrigue: number;
    administration: number;
    military: number;
    oratory: number;
  };
  ideology: Ideology;
  goals: Goal[];
  fears: Fear[];
  price: Price;
  memory: MemoryEntry[];
  relations: Record<ActorId, Relation>;
  secrets: Secret[];
  powerBase: number;
  observation: ObservationLevel;
  /** Added: archetype id from content (trait distribution used by the generator). */
  archetype: string;
  /** Added: office currently held (null if none). Must match `institutions.offices`. */
  office: OfficeId | null;
  /** Added: beliefs about the player (section 7, step 2). */
  beliefs: { playerStrength: number; playerHonesty: number; playerHostility: number };
  /** Added (M4): scripted behavior mode, e.g. the advisor long con (section 7). */
  mode: ActorMode;
  /** Added (M4, Y2 hook): scars left by how they were beaten. */
  scars: string[];
  /** Added (M4, Y2 hook): comeback record once defeated (stage machine lands later). */
  comeback: ComebackRecord | null;
  /** Added (M4, Y9 hook): influence independent of office, 0..100. */
  informalInfluence: number;
  /** Added (M4, Y9 hook): filters what reaches the player. */
  gatekeeper: boolean;
  /** Added (M4): consecutive pieces of this advisor's advice the player ignored. */
  ignoredAdvice: number;
}

export type ActorMode = { kind: 'normal' } | { kind: 'longCon'; sinceTick: Tick; strikeTick: Tick };

/** Y2 hook (section 24). Only the shape lands in M4. */
export interface ComebackRecord {
  defeatedTick: Tick;
  method: 'electoral' | 'scandal' | 'jailed' | 'exiled' | 'purged' | 'humiliated' | 'bought';
  stage: 'defeated' | 'dormant' | 'rebuilding' | 'resurgent' | 'resolved';
  returnClock: Tick | null;
}

export interface Traits {
  corruption: number;
  ideologyRigidity: number;
  ambition: number;
  courage: number;
  loyalty: number;
  vanity: number;
  paranoia: number;
  competence: number;
  foreignInfluence: number;
  honesty: number;
}
export type TraitName = keyof Traits;
export type SkillName = keyof Actor['skills'];

export interface Ideology {
  economic: number;
  social: number;
  national: number;
  authority: number;
}

export type GoalKind =
  | 'gainOffice'
  | 'keepOffice'
  | 'enrichSelf'
  | 'passPolicy'
  | 'blockPolicy'
  | 'protectFaction'
  | 'removeRival'
  | 'avengeSlight'
  | 'serveForeignPatron'
  | 'survive'
  | 'seizePower'
  | 'reformSystem';

export interface Goal {
  kind: GoalKind;
  target: ActorId | FactionId | BillId | OfficeId | null;
  weight: number;
  hidden: boolean;
  deadline: Tick | null;
}

export interface PolicyAsk {
  area: string;
  direction: number;
}
export interface Price {
  money: number;
  office: OfficeId[];
  policy: PolicyAsk[];
  safety: boolean;
  legacy: boolean;
  revenge: ActorId[];
}
export interface Fear {
  kind: 'exposure' | 'prison' | 'poverty' | 'violence' | 'irrelevance' | 'foreignRetaliation';
  severity: number;
  linkedSecret: SecretId | null;
}

export type MemoryKind =
  | 'promiseMade'
  | 'promiseKept'
  | 'promiseBroken'
  | 'insult'
  | 'favorGiven'
  | 'favorReceived'
  | 'betrayal'
  | 'threat'
  | 'rescue'
  | 'exposure'
  | 'snub'
  | 'complicity';

export interface MemoryEntry {
  id: string;
  tick: Tick;
  kind: MemoryKind;
  other: ActorId | FactionId;
  magnitude: number;
  decayRate: number;
  sourceEvent: EventId;
  known: boolean;
}

export type EdgeKind =
  | 'kin'
  | 'patron'
  | 'client'
  | 'ally'
  | 'rival'
  | 'lover'
  | 'creditor'
  | 'blackmailer'
  | 'colleague';

/** Directed relation; trust..debt are derived caches recomputed from memory + ties (section 7). */
export interface Relation {
  edges: { kind: EdgeKind; hidden: boolean }[];
  trust: number;
  respect: number;
  fear: number;
  resentment: number;
  debt: number;
  /** Added (M4): direct adjustments from effects, fading each cycle; part of the cache input. */
  offsets: RelationFields;
}

export type RelationField = 'trust' | 'respect' | 'fear' | 'resentment' | 'debt';
export type RelationFields = Record<RelationField, number>;

// ---------------------------------------------------------------------------------------------
// Parties and factions
// ---------------------------------------------------------------------------------------------

export interface RedLine {
  id: string;
  labelKey: string;
  kind: 'policy' | 'partner';
  target: string;
  hidden: boolean;
}
export interface Demand {
  id: string;
  area: string;
  weight: number;
  sinceTick: Tick;
}

export interface Party {
  id: PartyId;
  name: string;
  leader: ActorId;
  ideology: Ideology;
  seats: number;
  voteShare: Pct;
  funding: Record<DonorId, number>;
  cohesion: Pct;
  redLines: RedLine[];
  demands: Demand[];
  inGovernment: boolean;
  /** Added: short display tag, e.g. "NCP". */
  short: string;
  /** Added: palette index for seat blocks. */
  color: number;
  /** Added (M3): valence in elections (leader, brand, organisation), > 0. */
  appeal: number;
  /** Added (M5): issue weights w_k, 0..1 per ideology axis (section 9 party utility). */
  salience: Ideology;
  /** Added (M5): where the party came from (fragmentation: splits, mergers, new parties). */
  origin: PartyOrigin;
}

export interface PartyOrigin {
  kind: 'founding' | 'split' | 'merger' | 'new';
  from: PartyId[];
  tick: Tick;
}

export type FactionKind =
  | 'military'
  | 'unions'
  | 'oligarchs'
  | 'church'
  | 'press'
  | 'regions'
  | 'students'
  | 'business';

export interface Grievance {
  id: string;
  area: string;
  weight: number;
  sinceTick: Tick;
}

export interface Faction {
  id: FactionId;
  kind: FactionKind;
  name: string;
  leader: ActorId | null;
  strength: number;
  loyaltyToPlayer: number;
  grievances: Grievance[];
  resources: number;
}

// ---------------------------------------------------------------------------------------------
// Institutions
// ---------------------------------------------------------------------------------------------

export interface OfficeState {
  id: OfficeId;
  labelKey: string;
  holder: ActorId | null;
  /** Which institution the office belongs to. */
  institution:
    | 'executive'
    | 'legislature'
    | 'courts'
    | 'centralBank'
    | 'military'
    | 'bureaucracy'
    | 'regional';
}

/** M10 slice 6b: a second chamber, voting by party blocs (no individual legislators). */
export interface UpperChamber {
  chamber: ChamberId;
  size: number;
  majority: number;
  seats: Record<PartyId, number>;
}
export interface ChamberState {
  id: ChamberId;
  nameKey: string;
  size: number;
}

export interface InstitutionSet {
  offices: Record<OfficeId, OfficeState>;
  legislature: {
    chambers: ChamberState[];
    majority: number;
    /** M10 slice 6b: the second chamber's seats by party (bicameral constitutions), else null. */
    upper: UpperChamber | null;
  };
  executive: { headOfGovernment: OfficeId; headOfState: OfficeId | null };
  courts: { independence: Pct; packed: boolean; judicialReview: 'strong' | 'weak' | 'none' };
  centralBank: { independence: number; neutralRate: number; inflationTarget: number };
  bureaucracy: { compliance: Pct; capacity: Pct; statsQuality: Pct };
  press: { outletCount: number };
  military: { chiefOffice: OfficeId | null };
}

// ---------------------------------------------------------------------------------------------
// Law, coalition, conditions (sections 6, 9, 10). Shapes reserved; behavior lands in M4/M5.
// ---------------------------------------------------------------------------------------------

/** Parsed condition AST (section 6 condition language). Built at content load; no eval. */
export type ConditionAst =
  | { op: 'true' }
  | { op: 'false' }
  | { op: 'and' | 'or'; args: ConditionAst[] }
  | { op: 'not'; arg: ConditionAst }
  | {
      op: 'cmp';
      path: string;
      cmp: '<' | '<=' | '>' | '>=' | '==' | '!=';
      value: number | string | boolean;
    }
  | { op: 'flag'; key: string; minStrength: number }
  | { op: 'in'; path: string; values: (number | string | boolean)[] }
  | { op: 'truthy'; path: string };

export type BillStatus =
  | 'Draft'
  | 'CabinetClearance'
  | 'Introduced'
  | 'Committee'
  | 'Debate'
  | 'VoteChamber1'
  | 'VoteChamber2'
  | 'Reconciliation'
  | 'ExecutiveAction'
  | 'Override'
  | 'JudicialReview'
  | 'Enacted'
  | 'Implementation'
  | 'LongTail'
  | 'Sunset'
  | 'Repealed'
  | 'Amended'
  | 'Withdrawn'
  | 'Killed';

export interface ClauseInstance {
  def: string;
  params: Record<string, number | string>;
  exemptions: string[];
  enforcementLevel: 'lenient' | 'standard' | 'strict';
}
export interface Amendment {
  id: string;
  by: ActorId;
  kind: 'softening' | 'carveOut' | 'pork' | 'poisonPill' | 'sunset' | 'delay';
  clause: ClauseInstance | null;
  status: 'proposed' | 'accepted' | 'rejected';
  /** Added (M5): the clause a softening or carve-out applies to. */
  clauseIndex: number | null;
  /** Added (M5): a proposed sunset, in cycles from acceptance. */
  sunsetCycles: number | null;
}
export interface StageEntry {
  status: BillStatus;
  tick: Tick;
  event: EventId | null;
}
export interface Bill {
  id: BillId;
  title: string;
  sponsor: ActorId;
  ministry: OfficeId;
  clauses: ClauseInstance[];
  amendments: Amendment[];
  status: BillStatus;
  stageHistory: StageEntry[];
  constitutionalRisk: number;
  publicSalience: number;
  tags: string[];
  riders: ClauseInstance[];
  sunsetTick: Tick | null;
  /** Added (M3): where the bill sits ideologically (from clauses in M5); drives the whip model. */
  position: Ideology | null;
  /** Added (M3): -1..1 public support, feeds the constituency term. */
  publicSupport: number;
  tiedToConfidence: boolean;
  stageEnteredTick: Tick;
  /** Committee delay: the bill cannot advance before this tick. */
  delayUntil: Tick | null;
  /** Added (M5): when the law was enacted (null before). */
  enactedTick: Tick | null;
  /** Added (M5): implementation fidelity per clause (0..1), refreshed every Briefing. */
  fidelity: number[];
  /** Added (M5): what the minister reports for each clause (may overstate). */
  reportedFidelity: number[];
  /** Added (M5): effects already applied, as "clauseIndex:effectIndex". */
  appliedEffects: string[];
  /** Added (M5): persistent lever changes this law made (reverted on sunset or repeal). */
  levers: Record<string, number>;
  /** Added (M5): the court's ruling, if the bill was reviewed. */
  ruling: 'upheld' | 'struck' | 'narrowed' | null;
  /** Added (M5): budget line items and the revenue forecast (the annual budget only). */
  budget: {
    spendingPct: number;
    transfersPct: number;
    taxAdjust: number;
    trueRevenue: number;
    forecastRevenue: number;
    /** Enacted, or its fallback applied. */
    settled: boolean;
  } | null;
  /** Added (M5): the law this bill repeals. */
  repeals: BillId | null;
  /** Added (M10 slice 5): the treaty this bill ratifies. */
  treaty: TreatyId | null;
}
export interface LawBook {
  enacted: Bill[];
  pipeline: Bill[];
}

export interface Clause {
  id: string;
  kind: 'policy' | 'portfolio' | 'consultation' | 'veto' | 'spending' | 'sunset' | 'secret';
  owner: PartyId | 'all';
  text: string;
  test: ConditionAst;
  deadline: Tick | null;
  severity: number;
  visible: boolean;
  /** Added (M5): the parties that agreed to it. A secret clause excludes the others. */
  parties: PartyId[];
  /** Added (M5): when it was agreed. */
  createdTick: Tick;
  /** Added (M5): compliance state; breaches counts failed tests (section 9 compliance engine). */
  status: 'active' | 'kept' | 'breached' | 'expired';
  breaches: number;
}
export interface ExitTrigger {
  party: PartyId;
  when: ConditionAst;
  reason: string;
}
export interface CoalitionEvent {
  tick: Tick;
  kind: 'formed' | 'joined' | 'left' | 'breach' | 'warning' | 'ultimatum' | 'leak';
  party: PartyId | null;
  event: EventId | null;
}
export interface CoalitionState {
  members: PartyId[];
  formedTick: Tick;
  seats: number;
  clauses: Clause[];
  trust: Record<PartyId, number>;
  portfolios: Record<OfficeId, PartyId>;
  exitTriggers: ExitTrigger[];
  history: CoalitionEvent[];
  /** Added (M5): the party that formed the government (trust and ladder cover the others). */
  formateur: PartyId;
  /** Added (M5): each partner's place on the reaction ladder (section 9). */
  ladder: Record<PartyId, LadderState>;
}

/** Reaction ladder steps, in order (section 9). */
export type LadderStep =
  | 'none'
  | 'privateComplaint'
  | 'publicWarning'
  | 'ultimatum'
  | 'boycott'
  | 'resignation'
  | 'exit';

export interface LadderState {
  step: LadderStep;
  /** Accumulated grievance 0..100; crossing step thresholds escalates. */
  grievance: number;
  /** Tick the current step began. */
  since: Tick;
  /** Ultimatum deadline (null otherwise). */
  deadline: Tick | null;
}

// Negotiation sessions (section 9, SPEC shapes plus round/by on moves).
export type IssueKind = 'portfolio' | 'policy' | 'budget' | 'appointment' | 'pardon';
export interface Issue {
  id: IssueId;
  kind: IssueKind;
  /** Office id (portfolio, appointment), axis (policy), budget line, or actor id (pardon). */
  subject: string;
}
/** A number (axis position, budget change, 0/1) or an id (party, actor). */
export type Position = number | string;

/**
 * SPEC union, extended: every move records its round, who made it, and the outcome of a check
 * (bluffs and threats; null otherwise). A Package may be addressed (`to`; null = everyone),
 * Sweetener and Bluff name the party they are aimed at, and parties may Stall.
 */
export type NegotiationMove = (
  | { t: 'Offer'; to: PartyId; issue: IssueId; position: Position; secret: boolean }
  | { t: 'Counter'; from: PartyId; issue: IssueId; position: Position }
  | {
      t: 'Package';
      items: { issue: IssueId; position: Position }[];
      to: PartyId | null;
      secret: boolean;
    }
  | { t: 'Threat'; verb: VerbId; target: PartyId }
  | { t: 'Sweetener'; kind: 'post' | 'money' | 'favor' | 'pardon'; value: number; to: PartyId }
  | { t: 'WalkAway' }
  | { t: 'Accept' }
  | { t: 'Bluff'; claim: string; to: PartyId }
  | { t: 'Stall' }
) & { round: number; by: PartyId | 'player'; outcome: 'success' | 'partial' | 'failure' | null };

export interface NegotiationSession {
  id: NegotiationId;
  parties: PartyId[];
  issues: Issue[];
  round: number;
  maxRounds: number;
  positions: Record<PartyId, Record<IssueId, Position>>;
  leverage: Record<PartyId, number>;
  pressure: { clock: number; mediaHeat: number };
  log: NegotiationMove[];
  /** Added: why the session exists (forming a government, or a deal on a bill or post). */
  purpose: 'formation' | 'deal';
  status: 'open' | 'agreed' | 'failed';
  /** Parties that have accepted the current package. */
  accepted: PartyId[];
  /** Hidden red lines this session revealed (hard refusals), as "party/redLineId". */
  revealed: string[];
  openedTick: Tick;
}

/** Government formation in progress (section 9 algorithm, steps 1 to 6). */
export interface FormationProcess {
  formateur: PartyId;
  startedTick: Tick;
  deadline: Tick;
  attempt: number;
  /** The set the formateur is trying to build (null until one is chosen). */
  target: PartyId[] | null;
}

export interface CoalitionSystemState {
  sessions: NegotiationSession[];
  formation: FormationProcess | null;
  /** The player's credibility with each party, 0..100 (called bluffs, broken threats). */
  credibility: Record<PartyId, number>;
  /** Clauses the player breached on purpose or by neglect (adaptation hook, section 16). */
  playerBreaches: number;
  /** Government policy position; policy clauses are tested against it; enacted bills move it. */
  policy: Ideology;
  nextSeq: number;
  stats: { sessions: number; breaches: number; leaks: number; exits: number; splits: number };
}

// ---------------------------------------------------------------------------------------------
// Flags (section 15)
// ---------------------------------------------------------------------------------------------

export type FlagSubject = ActorId | FactionId | NationId | BillId | PartyId;

export interface Flag {
  id: FlagId;
  key: string;
  plantedTick: Tick;
  source: EventId | null;
  subjects: FlagSubject[];
  strength: number;
  visible: boolean;
  expiresTick: Tick | null;
  data: Record<string, number | string | boolean>;
  /** Added: strength half-life in cycles (content-defined per key; null = no decay). */
  halfLife: number | null;
}

export interface FlagStore {
  byId: Record<FlagId, Flag>;
  /** Index: flag key -> id (re-planting strengthens instead of duplicating). */
  byKey: Record<string, FlagId>;
  nextSeq: number;
}

// ---------------------------------------------------------------------------------------------
// Decisions and timers
// ---------------------------------------------------------------------------------------------

export interface DecisionOption {
  id: string;
  labelKey: string;
  irreversible: boolean;
}
export interface Decision {
  id: DecisionId;
  kind: string;
  promptKey: string;
  options: DecisionOption[];
  /** Countdown measured in player actions, not wall-clock (section 3). */
  actionsRemaining: number;
  createdTick: Tick;
  causedBy: EventId | null;
  /** Added (M9): a bait's visible tell (strings key), shown with the decision. */
  tellKey?: string;
}
export interface ScheduledItem {
  id: ScheduledId;
  kind: 'treaty' | 'sunset' | 'trial' | 'summit' | 'scandal' | 'coupCountdown' | 'sprout' | 'other';
  dueTick: Tick;
  data: Record<string, number | string | boolean>;
  causedBy: EventId | null;
}

// ---------------------------------------------------------------------------------------------
// Information (section 14). Shapes reserved; behavior lands in M8.
// ---------------------------------------------------------------------------------------------

export interface Claim {
  topic: string;
  subject: string;
  value: number | string | boolean;
}
export interface Source {
  id: SourceId;
  kind: 'spy' | 'ministry' | 'journalist' | 'advisor' | 'foreignAgency' | 'publicData';
  reliability: number;
  bias: number;
  compromisedBy: FactionId | NationId | null;
  independenceGroup: string;
  cost: number;
  /** Added (M8): display name key. */
  labelKey: string;
  /** Added (M8): the player's estimate of reliability (moved by cross-checks). */
  estimate: number;
  /** Added (M8): cross-checks that agreed and disagreed with this source. */
  checks: { agree: number; disagree: number };
  /** Added (M8): checked at least once (unlocks the shared-origin hint, section 14). */
  audited: boolean;
}
export interface IntelReport {
  id: string;
  claim: Claim;
  sourceId: SourceId;
  confidenceStated: number;
  freshness: Tick;
  isTrue: boolean | null;
  planted: boolean;
  /** Added (M8): the player cross-checked this report. */
  verified: boolean;
  /** Added (M8): the report this one was filed to check (null for ordinary reports). */
  checkOf: string | null;
}
export interface Rumor {
  id: string;
  claim: Claim;
  origin: ActorId | OutletId | NationId | null;
  truth: 'true' | 'false' | 'partial';
  strength: number;
  credibilityByGroup: Record<string, number>;
  mutation: number;
  selfFulfilling: { ruleId: string; threshold: number } | null;
  bornTick: Tick;
  /** Added (M8): weight of the player's denials (fades each cycle). */
  denials: number;
  /** Added (M8): the player found out where it started. */
  originKnown: boolean;
  /** Added (M8): the details drifted (a different person, the same story). */
  mutated: boolean;
}
export interface Secret {
  id: SecretId;
  fact: Claim;
  about: (ActorId | FactionId | NationId)[];
  holders: ActorId[];
  evidence: number;
  damage: { approval: number; trust: number; legal: number; foreign: number };
  leakPressure: number;
  expiresTick: Tick | null;
  /** Added (M4): when the secret became public (null while hidden). */
  revealedTick: Tick | null;
  /** Added (M8): when it was first held (its age drives leak pressure and fading force). */
  heldSince: Tick;
  /** Added (M8): leaks are held down until this tick (a burial). */
  buriedUntil: Tick | null;
  /** Added (M8): it was ever buried (if it surfaces, it is a cover-up). */
  buried: boolean;
  /** Added (M8): the story it became, once leaked (for discrediting). */
  storyId: string | null;
}
export interface PressOutlet {
  id: OutletId;
  /** The name's string key (M8). */
  name: string;
  /** M8: `independent`, `state`, or a faction id. */
  owner: string;
  ideology: Ideology;
  circulation: number;
  independence: number;
  access: number;
  credibility: number;
  frameBias: Record<string, number>;
  /** Added (M8): pressure from threats, pushing tone (fades each cycle). */
  pressure: number;
}

/** A live story in the news cycle (Y5): heat, novelty, and how it reads for the government. */
export interface Story {
  id: string;
  template: string;
  domain: string;
  severity: 'low' | 'medium' | 'high';
  subject: string | null;
  heat: number;
  novelty: number;
  /** -1..1: how the facts read for the government (hidden). */
  valence: number;
  bornTick: Tick;
  eventId: EventId | null;
  /** Kept off the front page by the government (slice 4). */
  buried: boolean;
  /** Surfaced after a burial: its impact carries the cover-up multiplier (slice 4). */
  coverUp: boolean;
}

/** What each outlet led with at an Aftermath. */
export interface FrontPage {
  tick: Tick;
  /** Total heat that cycle (the player sees only a coarse band). */
  crowding: number;
  pages: {
    outlet: OutletId;
    stories: { storyId: string; template: string; tone: number; spun: boolean }[];
  }[];
}
export interface ObservationRecord {
  level: ObservationLevel;
  staleness: number;
  lastRefreshTick: Tick;
  /** Added (M8): what is known without effort (decay never goes below it). */
  floor: ObservationLevel;
}
export interface InfoState {
  sources: Record<SourceId, Source>;
  reports: IntelReport[];
  rumors: Rumor[];
  secrets: Secret[];
  outlets: Record<OutletId, PressOutlet>;
  /** Keyed by `targetKey(TargetRef)`, e.g. "actor:act:ilsa". */
  observation: Record<string, ObservationRecord>;
  playerPokerFace: number;
  /** Added (M8): id counter for reports and other info records. */
  nextSeq: number;
  /** Added (M8, Y5): live stories competing for attention. */
  attention: Story[];
  /** Added (M8): recent front pages, newest last. */
  frontPages: FrontPage[];
  /** Added (M8): each voter bloc's framed mood (fades), from the stories it reads. */
  opinion: Record<string, number>;
  /** Added (M8): the last cycle the government did anything with the press. */
  pressActionTick: Tick;
  /** Added (M8): ticks of recent leaks (whistleblower streak). */
  leakLog: Tick[];
  /** Added (M8, section 1A): every player action and the outcome the player saw. */
  notebook: NotebookEntry[];
  /** Added (M8, section 1A): beliefs the player pinned to test against the notebook. */
  hypotheses: Hypothesis[];
}

/** A Lab Notebook line: what was tried, on what kind of target, and what the player saw. */
export interface NotebookEntry {
  seq: number;
  tick: Tick;
  verb: string;
  targetKind: string;
  /** The target's type, if the player knew it at the time (else null). */
  archetype: string | null;
  /** How well the player knew the target then (0..4). */
  level: number;
  tier: string;
}

/** A pinned belief, e.g. "bribes fail on zealots". The game never says whether it is true. */
export interface Hypothesis {
  id: string;
  verb: string;
  /** null: any target type. */
  archetype: string | null;
  expect: 'works' | 'fails';
  pinnedTick: Tick;
  confirmedTick: Tick | null;
}

// ---------------------------------------------------------------------------------------------
// Dossier (section 16) and tension (section 17). Shapes reserved; behavior lands in M9.
// ---------------------------------------------------------------------------------------------

export type AxisId =
  | 'dirty'
  | 'promise'
  | 'risk'
  | 'spending'
  | 'force'
  | 'delegation'
  | 'speed'
  | 'allyLoyalty'
  | 'centralization'
  | 'predictability';

export interface PlayerProfile {
  axes: Record<AxisId, number>;
  samples: Record<AxisId, number>;
}
export interface SequenceModel {
  counts: Record<string, Record<string, number>>;
}
export interface Prediction {
  situation: string;
  action: string;
  p: number;
}
export interface DossierView {
  axes: Record<AxisId, { value: number; confidence: number; lastSeenTick: Tick }>;
  sequences: SequenceModel;
  predictedPlaybook: Prediction[];
  legend: number;
}
export interface DossierState {
  truth: PlayerProfile;
  /** Keyed by observer: `actor:<id>`, `party:<id>`, `faction:<id>`, `outlet:<id>`, `nation:<id>`, `market`. */
  views: Record<string, DossierView>;
  public: DossierView;
  /** Added (M9): the player's true pattern memory (for the Habit Meter and the post-mortem). */
  truthSequences: SequenceModel;
  /** Added (M9 slice 2): counters the world has switched on, and what they did. */
  counters: CounterState;
  /** Added (M9 slice 3): what counterintelligence found out about who reads you. */
  intel: CounterintelReport[];
  /** Added (M9 slice 3): baits set for your habits, and traps still to spring. */
  baits: BaitState;
  /** Added (M9 slice 5): the reputation a previous run left (section 16 legend prior). */
  legend: { profile: PlayerProfile; weight: number } | null;
  /** Added (M9 slice 5): the run end was written into the KnowledgeBase. */
  runClosed?: boolean;
}

/** One observer's view of you as counterintelligence reported it (section 16). */
export interface CounterintelReport {
  tick: Tick;
  observer: string;
  /** 0..1: how close their view is to the truth, weighted by their confidence. */
  accuracy: number;
  /** Their beliefs, reported in a band of +/- blur points (axes they hold with confidence). */
  axes: { axis: AxisId; low: number; high: number; confidence: number }[];
  blur: number;
}

export interface BaitRecord {
  tick: Tick;
  bait: string;
  decisionId: string;
  /** null until answered; true when the habit option (the trap) was taken. */
  taken: boolean | null;
}

export interface BaitState {
  lastTick: Tick | null;
  log: BaitRecord[];
  /** Traps that will spring (taken baits), with their severity scale fixed when taken. */
  pending: { bait: string; dueTick: Tick; scale: number }[];
}

/** A counter some observer's belief has switched on (section 16). */
export interface ActiveCounter {
  /** Tick it switched on (its telegraph went out then). */
  since: Tick;
  /** The observer views that qualify (their members carry out its NPC actions). */
  observers: string[];
}

/** One time a counter changed something: a weight drawn, an NPC move, a check. */
export interface CounterFiring {
  tick: Tick;
  counter: string;
  channel: 'eventWeight' | 'npcAction' | 'checkModifier' | 'misfire';
  /** The template drawn, `actor|verb`, or the check id. */
  detail: string;
  /** The multiplier, utility bonus, or check points it contributed. */
  value: number;
}

export interface CounterState {
  active: Record<string, ActiveCounter>;
  /** Most recent last, kept to `dossier.firedKeep` (for the post-mortem). */
  fired: CounterFiring[];
}

export interface TensionMeter {
  value: number;
  neglectCycles: number;
  lastAttendedTick: Tick | null;
  // ---- Added (M9, section 17): the full tension model ----
  /** The highest line crossed (0, hint, warning, ultimatum, breakpoint): lines fire once. */
  level: number;
  /** Unmet demands: standing ones (open while their condition holds) and ultimatums. */
  demands: { id: string; sinceTick: Tick; ultimatum: boolean }[];
  /** Provoking and relieving acts aimed at the faction since the last Aftermath. */
  provocation: number;
  relief: number;
  /** Last breakpoint (its cooldown runs from here). */
  breakpointTick: Tick | null;
}

/** One term's quota result (section 17). */
export interface QuotaRecord {
  term: number;
  targets: Record<string, number>;
  /** Metric ids missed (empty: a successful term). */
  missed: string[];
  /** Strikes after this term, and the ladder rung that fired (0: none). */
  strikes: number;
  rung: number;
}

/** Added (M9, section 17): quotas, strikes, and offices waiting for successors. */
export interface PressureState {
  quota: { term: number; targets: Record<string, number>; strikes: number; history: QuotaRecord[] };
  vacancies: { office: OfficeId; predecessor: ActorId; sinceTick: Tick }[];
}

// ---------------------------------------------------------------------------------------------
// World (section 13). Lite placeholder until M10.
// ---------------------------------------------------------------------------------------------

/** SPEC (section 13), M10 slice 4. The dossier on the player is `dossier.views['nation:<id>']`. */
export interface ForeignNation {
  id: NationId;
  name: string;
  archetype: 'hegemon' | 'regionalPower' | 'rival' | 'smallAlly' | 'patron' | 'pariah' | 'bloc';
  // SPEC: an actor of the foreign_leader role (inert in the domestic actor loop).
  leader: ActorId;
  domesticStability: Pct;
  econ: {
    gdp: number;
    growth: number;
    inflation: number;
    commodityExposure: number;
    trend: number;
  };
  military: { strength: number; readiness: Pct; nuclear: boolean };
  ideology: Ideology;
  // SPEC: what it wants; targets are found in the world each cycle.
  goals: NationGoal[];
  // SPEC: its relations with the other foreign nations (the player's are `relationToPlayer`).
  relations: Record<NationId, NationRelation>;
  // SPEC: its spies in your country.
  intel: { penetrationOfPlayer: number; networks: IntelNetwork[] };
  relationToPlayer: { trust: number; tension: number; tradeDependence: number };
  /** M10: 1 = across the border; logistics fall with distance (section 12). */
  distance: number;
  /** M10 slice 4: domestic status, and since when. */
  status: NationStatus;
  statusSince: Tick;
  /** M10 slice 4: what it believes about the player, from visible behaviour only, 0..100. */
  beliefs: { resolve: number; hostility: number; reliability: number };
  /** M10 slice 4: grudges against other nations or the player (`player`). */
  grudges: NationGrudge[];
  /** M10 slice 5: you keep an embassy there (an intel and trust channel). */
  embassy: boolean;
}
/** The lite shape before M10 slice 4 (kept as a name for older code and saves). */
export type ForeignNationLite = ForeignNation;
export type NationStatus = 'stable' | 'unrest' | 'crisis' | 'coup' | 'civilWar';
export type NationGoalKind =
  | 'containRival'
  | 'securePorts'
  | 'extractResources'
  | 'spreadModel'
  | 'defendAllies'
  | 'domesticDistraction'
  | 'blocCohesion'
  | 'hedge'
  | 'probeWeakness'
  | 'capture';
export interface NationGoal {
  kind: NationGoalKind;
  weight: number;
}
export interface NationRelation {
  trust: number;
  tension: number;
  tradeDependence: number;
  defensePact: boolean;
  /** Sum of grudge weights it holds against the other side (a cache, refreshed each cycle). */
  grievances: number;
}
export interface IntelNetwork {
  id: string;
  strength: number;
  sinceTick: Tick;
  exposed: boolean;
}
export interface NationGrudge {
  /** A NationId, or 'player'. */
  against: string;
  weight: number;
  sinceTick: Tick;
  reason: string;
}
/** M10 slice 4: one thing a nation did (the world log; `seen` is what the player learned). */
export interface WorldAction {
  tick: Tick;
  nation: NationId;
  action: string;
  /** A NationId, or 'player'. */
  target: string;
  success: boolean;
  seen: boolean;
  utility: number;
}
export interface Bloc {
  id: string;
  leader: NationId;
  members: NationId[];
  /** The player is a member. */
  player: boolean;
}
export interface SanctionRegime {
  id: string;
  /** A NationId, or 'player'. */
  target: string;
  by: NationId[];
  sinceTick: Tick;
  liftedTick: Tick | null;
  /** M10 slice 5: the player sanctions this target too. */
  player: boolean;
}
/** M10 slice 5: one clause of a treaty (section 13; the coalition clause's test and deadline). */
export interface TreatyClause {
  id: string;
  /** The clause's label key. */
  text: string;
  obliges: 'player' | 'partners' | 'all';
  /** Must hold each cycle for the side it obliges (tested for the player only). */
  test: ConditionAst | null;
  deadline: Tick | null;
  /** Your acts aimed at a party that breach it: verb ids, or `diplomacy:<act>`. */
  breaksOn: string[];
  /** A defense clause: an attack on one party obliges the others. */
  trigger: 'attack' | null;
  status: 'active' | 'kept' | 'breached' | 'expired';
  breaches: number;
}
export type TreatyKind =
  | 'trade'
  | 'defense'
  | 'nonAggression'
  | 'sanctionsRegime'
  | 'basing'
  | 'debtRestructuring'
  | 'union';
/** SPEC: Treaty (section 13). */
export interface Treaty {
  id: TreatyId; // SPEC
  kind: TreatyKind; // SPEC
  /** SPEC: the nation parties (the player is a party when `player`). */
  parties: NationId[];
  clauses: TreatyClause[]; // SPEC
  expiryTick: Tick | null; // SPEC
  ratification: { required: boolean; threshold: ThresholdRule }; // SPEC
  secretAnnexes: TreatyClause[]; // SPEC
  /** Added (M10 slice 5): the content template. */
  template: string;
  /** Added: the player is a party. */
  player: boolean;
  status: 'signed' | 'inForce' | 'rejected' | 'expired' | 'broken';
  signedTick: Tick;
  inForceTick: Tick | null;
  /** The ratification bill, while it is in the legislature. */
  billId: BillId | null;
  /** The ratification vote, once held. */
  vote: { tally: VoteTally; passed: boolean } | null;
  /** The secret annex (an annex id) and the secret it made. */
  annex: string | null;
  secretId: SecretId | null;
  /** Defense incidents: an aggressor outside the treaty against a party (fires once each). */
  incidents: { aggressor: NationId; victim: string; tick: Tick; active: boolean }[];
  /** Clauses you breached. */
  breaches: number;
}
/** M10 slice 5: what a defense pact asks of a party after an attack on another. */
export interface Obligation {
  id: string;
  treaty: TreatyId;
  /** Who owes it: a NationId or 'player'. */
  party: string;
  aggressor: NationId;
  /** Who was attacked: a NationId or 'player'. */
  victim: string;
  sinceTick: Tick;
  dueTick: Tick;
  status: 'open' | 'honoured' | 'broken';
}
/**
 * M10 slice 6a: a summit (section 13), a negotiation with one nation. It mirrors the coalition
 * `NegotiationSession` (issues, positions, rounds, leverage, pressure, log, status); the
 * nation's side is its own AI, since the coalition AI rests on parties (D-117).
 */
export interface SummitIssue {
  id: string;
  /** Yes / no (0 or 1) rather than a share. */
  binary: boolean;
  /** Hidden: where the nation wants it, and how much it cares (0..1 and > 0). */
  ideal: number;
  weight: number;
}
export interface SummitMove {
  round: number;
  by: 'player' | 'nation';
  move: 'Offer' | 'Package' | 'Concede' | 'Threat' | 'Bluff' | 'Accept' | 'WalkAway' | 'Counter';
  issue: string | null;
  /** A check's tier (threats and bluffs), else null. */
  outcome: string | null;
}
export interface Summit {
  id: string;
  nation: NationId;
  /** Crisis diplomacy: time-limited, escalating. */
  crisis: boolean;
  issues: SummitIssue[];
  /** What is on the table, by issue (0..1). */
  positions: Record<string, number>;
  /** Their last counter (the whole table), if any. */
  counter: Record<string, number> | null;
  round: number;
  maxRounds: number;
  /** Your leverage over them, -1..1, fixed at the opening. */
  leverage: number;
  /** Believed threats and bluffs (lower their reservation); the clock (crisis rounds). */
  pressure: { threats: number; bluffs: number; clock: number };
  /** Rounds since their utility last rose (patience). */
  stale: number;
  /** Their utility of the best table so far. */
  best: number;
  log: SummitMove[];
  status: 'open' | 'agreed' | 'failed' | 'lapsed';
  openedTick: Tick;
  deadlineTick: Tick;
  closedTick: Tick | null;
}
export interface WorldNations {
  nations: Record<NationId, ForeignNation>;
  worldRate: number;
  globalDemand: number;
  /** Added (M2): 0..100, scales shocks and check variance. */
  volatility: number;
  /** M10 slice 5: the SPEC Treaty (lite before). */
  treaties: Record<TreatyId, Treaty>;
  /** M10 slice 5: defense-pact obligations (open ones, and the last few settled). */
  obligations: Obligation[];
  /** M10 slice 6a: summits (open ones, and the last few closed). */
  summits: Summit[];
  /** M10 slice 6a: nations whose crisis summit has opened and whose escalation has not eased. */
  crisisLatch: NationId[];
  /** M10 slice 4: the business cycle behind global demand (demand = 100 + cycle). */
  demandCycle: number;
  /** M10 slice 4: demand lost for your exports (sanctions, tariffs, neighbours' crises). */
  demandDrag: number;
  /** M10 slice 4: temporary drags (tariffs), each until a tick. */
  drags: { amount: number; untilTick: Tick; source: string }[];
  blocs: Bloc[];
  sanctions: SanctionRegime[];
  /** World-level shocks detected (newest last). */
  shocks: { tick: Tick; kind: string; cause: string }[];
  /** Cooldowns by world-shock kind (tick it may fire again). */
  shockCooldowns: Record<string, Tick>;
  log: WorldAction[];
  /** Your acts that broke with your bloc (newest last). */
  defections: { tick: Tick; bloc: string; verb: string; target: string }[];
  /** Times you gave way to a sanctioning nation (newest last). */
  folds: { tick: Tick; to: NationId }[];
  /** Foreign backing for plots against you, 0..100 (the CRI's foreign term). */
  foreignBacking: number;
}

// ---------------------------------------------------------------------------------------------
// Event log reference (events themselves live outside state; section 19)
// ---------------------------------------------------------------------------------------------

/** Policy levers (section 11). Set by clauses and verbs from M4/M5; by debug commands until then. */
export interface EconPolicy {
  /** The rate the government wants; blended with the Taylor rule by central-bank independence. */
  playerRate: number;
  /** Government consumption and investment, percent of GDP. */
  spendingPct: number;
  /** Welfare transfers, percent of GDP (lower gini, raise the deficit). */
  transfersPct: number;
  /** Across-the-board change to sector tax rates, percentage points. */
  taxAdjust: number;
  /** Financial regulation 0..100 (50 = starting level); higher lowers bank fragility. */
  regulation: number;
  /** One-shot devaluation in percent, applied at the next Briefing. */
  devaluePending: number;
}

/** Calibration anchors captured at generation so neutral policy is a steady state. */
export interface EconAnchors {
  spendingPct0: number;
  transfersPct0: number;
  sectorTax0: Record<SectorId, number>;
  riskPremiumBase: number;
  currencyBase: number;
  currencyAnchor: number;
  rateDiff0: number;
  tradeBalance0: number;
  cred0: number;
  approval0: number;
  unrest0: number;
  stability0: number;
  gini0: number;
  ehi0: number;
  up0: number;
  bankFragility0: number;
  regionUnrestOffset: Record<RegionId, number>;
}

export interface ActiveShock {
  id: string;
  shockId: string;
  sign: 1 | -1;
  startTick: Tick;
  untilTick: Tick;
  crisis: boolean;
}

export interface EconHistoryEntry {
  tick: Tick;
  values: Record<string, number>;
}

/** Derived indices (section 5), recomputed at Briefing. */
export interface DerivedIndices {
  ehi: number;
  up: number;
  cri: number;
  cred: number;
  gov: number;
  legitimacy: number;
  coalitionCohesion: number;
  opportunity: number;
  /** Inputs to CRED's rolling average (promise-keeping and statistical honesty, 0..100). */
  credInputs: { promiseKeeping: number; statHonesty: number };
  computedTick: Tick;
}

// ---------------------------------------------------------------------------------------------
// Politics (section 8)
// ---------------------------------------------------------------------------------------------

export type ThresholdRule = ThresholdRuleDef;

/** SPEC: Constitution, with ranges resolved to the values this run uses. */
export type Constitution = Omit<ConstitutionDef, 'courts' | 'centralBankIndependence'> & {
  courts: Omit<ConstitutionDef['courts'], 'independence'> & { independence: Pct };
  centralBankIndependence: number;
};

/** One seat holder. Lightweight: no per-cycle AI (section 22); full actors link via actorId. */
export interface Legislator {
  id: LegislatorId;
  chamber: ChamberId;
  partyId: PartyId;
  /** District index for district-based systems; null for list seats. */
  district: number | null;
  actorId: ActorId | null;
  ideology: Ideology;
  archetype: string;
  courage: number;
  loyalty: number;
  venality: number;
  /** Trust in the player, 0..100. */
  trust: number;
  sinceTick: Tick;
}

export interface VoterBloc {
  id: string;
  /** Share of the electorate, percent. */
  size: number;
  turnout: number;
  ideology: Ideology;
  rural: number;
}

export type MotionKind =
  | 'bill'
  | 'confidence'
  | 'noConfidence'
  | 'constructiveNoConfidence'
  | 'override'
  /** M10 slice 6b: impeachment (initiation in one chamber, then the trial). */
  | 'impeachment'
  | 'impeachmentTrial';
export type PartyLine = 'yes' | 'no' | 'free';

export interface Motion {
  id: MotionId;
  kind: MotionKind;
  chamber: ChamberId;
  /** Ideological position of a yes vote (null for confidence motions, which use the government's). */
  position: Ideology | null;
  billId: BillId | null;
  partyLines: Record<PartyId, PartyLine>;
  threshold: ThresholdRule;
  tiedToConfidence: boolean;
  publicSupport: number;
  /** Constructive no-confidence: the proposed successor coalition. */
  successor: PartyId[];
  tabledBy: PartyId | 'government';
  tabledTick: Tick;
  voteTick: Tick;
}

export interface VoteTally {
  yes: number;
  no: number;
  abstain: number;
}

export interface VoteRecord {
  motionId: MotionId;
  kind: MotionKind;
  tick: Tick;
  tally: VoteTally;
  passed: boolean;
  byParty: Record<PartyId, VoteTally>;
}

export interface ElectionResult {
  tick: Tick;
  term: number;
  snap: boolean;
  /** Vote share percent by party. */
  votes: Record<PartyId, number>;
  seats: Record<PartyId, number>;
  turnout: number;
}

export interface PoliticsState {
  /** Electoral term number (1-based); increments at each election. */
  term: number;
  nextElectionTick: Tick;
  lastElectionTick: Tick | null;
  /** Earliest tick a snap election may be called (constitution cooldown). */
  snapCallableFromTick: Tick;
  snapPending: boolean;
  blocs: VoterBloc[];
  motions: Motion[];
  lastVote: VoteRecord | null;
  history: ElectionResult[];
  lastMotionTick: Tick | null;
  nextSeq: number;
  /** M10 slice 3b: the mass uprising in progress, or the last one (section 15 civil coup). */
  uprising: UprisingRecord | null;
  /** M10 slice 3b: the leadership spill in progress, or the last one (section 15 soft coup). */
  spill: SpillRecord | null;
  /** M10 slice 6b: the elected presidency (presidential and semi-presidential), else null. */
  presidency: Presidency | null;
}

/** M10 slice 6b: the elected presidency. */
export interface Presidency {
  /** The president's party: yours under a presidential regime; any party's under a dual one. */
  party: PartyId | null;
  nextElectionTick: Tick;
  /** The last run-off: the two finalists and their shares (percent). */
  lastRunoff: { tick: Tick; finalists: PartyId[]; shares: Record<PartyId, number> } | null;
  /** Cohabitation: the president has warned it will dissolve the assembly at this tick. */
  dissolveAt: Tick | null;
  /** Bills held back by a filibuster, and how many cycles each has waited. */
  filibustered: Record<BillId, number>;
}

/** M10 slice 3b: what the uprising hook keeps (the scenario instance keeps its state). */
export interface UprisingRecord {
  /** The mass_uprising scenario instance this belongs to. */
  scenario: string;
  /** Protest mobilization, 0..100. */
  mobilization: number;
  /** Elite defections, 0..1: the strength-weighted share of elites (and partners) turned. */
  eliteSplit: number;
  /** Economic paralysis, 0..1 (the general strike). */
  paralysis: number;
  /** mobilization / 100 x eliteSplit x paralysis. */
  index: number;
  /** The index has reached the resignation threshold (the streets can bring the leader down). */
  ripe: boolean;
  /** Marks already set, each once: the tipping points 'elite', 'paralysis', 'army', and 'election' (a called election was counted). */
  marks: string[];
  /** Times the player sent troops against the crowds, and whether any refused. */
  repressions: number;
  armyRefused: boolean;
  /** The order to clear the streets: the refusing share of branch Power (null until given). */
  refusedShare: number | null;
  result: 'reform' | 'regimeChange' | 'crackdown' | 'civilWar' | null;
}

/** M10 slice 3b: what the spill hook keeps. Pledges are secret; the view shows a fogged count. */
export interface SpillRecord {
  /** The leadership_spill scenario instance this belongs to. */
  scenario: string;
  challenger: ActorId;
  party: PartyId;
  /** Secret pledges by caucus seat: for the challenger, or for the leader. */
  pledges: Record<LegislatorId, 'for' | 'against'>;
  /** Caucus size when last counted (the party's seats, the leader's and challenger's left out). */
  caucus: number;
  /** The spill vote, once held. */
  vote: { tick: Tick; for: number; against: number; preempted: boolean } | null;
  /** The counter-moves that touched the count, and how many pledges each changed. */
  moves: { tick: Tick; move: string; changed: number }[];
  result: 'survived' | 'replaced' | 'split' | null;
}

export interface EventLogRef {
  /** Next event sequence number (event ids are `ev:<seq>`). */
  nextSeq: number;
  /** Total events emitted this run. */
  count: number;
}

// ---------------------------------------------------------------------------------------------
// Verbs, plans, and the actor system (M4: sections 6 and 7, Y3)
// ---------------------------------------------------------------------------------------------

export type OutcomeTier =
  | 'critical_success'
  | 'success'
  | 'partial'
  | 'failure'
  | 'critical_failure';

export type VerbParamValue = number | string | boolean;

/** A verb waiting for Resolution (section 6: sorted by priority desc, queuedTick, actorId). */
export interface QueuedVerb {
  seq: number;
  verb: string;
  /** The performer (the player's leader is an actor too). */
  actor: ActorId;
  target: TargetRef;
  params: Record<string, VerbParamValue>;
  priority: number;
  queuedTick: Tick;
  source: 'player' | 'npc' | 'plan' | 'contingency' | 'delegate';
  /** Whose side the verb is on (contested groups, section 6). */
  side: 'player' | 'npc';
  planId: string | null;
  stepId: string | null;
  /** Labelled check adjustments decided at queue time (rigidity, improvisation, favors). */
  checkAdjust: { source: string; label: string; value: number }[];
  /** Capital paid for this verb (cost plus any extra spend): the C_spent term (section 5). */
  capitalSpent: number;
  causedBy: EventId | null;
}

/** One resolved verb, kept for synergies (section 6) for a few cycles. */
export interface VerbRecord {
  seq: number;
  tick: Tick;
  verb: string;
  actor: ActorId;
  side: 'player' | 'npc';
  targetKey: string;
  tags: string[];
  tier: OutcomeTier;
  fallback: boolean;
  event: EventId;
  /** Added (M9): the true success chance at the time (revealed in the post-mortem). */
  p?: number;
}

/** A fogged probe result the player saw (section 1A rule 5). */
export interface ProbeReport {
  tick: Tick;
  verb: string;
  targetKey: string;
  measure: 'position' | 'reaction' | 'sentiment';
  lo: number;
  hi: number;
}

export interface VerbState {
  queue: QueuedVerb[];
  history: VerbRecord[];
  nextSeq: number;
  /** Leverage on a target from shiftPosition, keyed by targetKey; fades every Aftermath. */
  leverage: Record<string, number>;
  /** Learning budget: first tick the player used each verb class (section 1A rule 4). */
  classesUsed: Record<string, Tick>;
  probes: ProbeReport[];
}

export type PlanStepStatus = 'pending' | 'queued' | 'done' | 'failed' | 'skipped';

export interface PlanStepState {
  id: string;
  verb: string;
  actor: ActorRef;
  target: TargetRef;
  params: Record<string, VerbParamValue>;
  after: string[];
  delayCycles: number;
  requires: ConditionAst[];
  requiresSrc: string[];
  /** Spend a Plan B token to retry this step once if it fails. */
  planB: boolean;
  status: PlanStepStatus;
  outcome: OutcomeTier | null;
  resolvedTick: Tick | null;
  retried: boolean;
}

export interface ContingencyState {
  id: string;
  when: ConditionAst;
  whenSrc: string;
  then: PlanStepState[];
  priority: number;
  firedTicks: Tick[];
}

export interface ActivePlan {
  id: string;
  name: string;
  steps: PlanStepState[];
  contingencies: ContingencyState[];
  abort: ConditionAst[];
  abortSrc: string[];
  budget: { attention: number; capital: number };
  /** Capital reserved at commit and not yet spent. */
  capitalLeft: number;
  attentionSpent: number;
  committedTick: Tick;
  status: 'active' | 'done' | 'aborted';
  /** Tick in which the plan last paid Attention for a step group. */
  lastPaidTick: Tick | null;
}

export interface PlanState {
  active: ActivePlan[];
  finished: ActivePlan[];
  nextSeq: number;
}

export type PlotKind = 'powerBase' | 'alliance' | 'courtParty' | 'foreignDebt' | 'defection';

/** An off-screen plot (section 7): rumors first, facts only when investigated or at a head. */
export interface Plot {
  id: string;
  kind: PlotKind;
  actor: ActorId;
  other: string | null;
  stage: number;
  startedTick: Tick;
  revealed: boolean;
}

export type Spin = 'none' | 'omit' | 'exaggerate' | 'understate' | 'redirectBlame' | 'selfServing';

/** An advice item (section 7): truth stays in state; the view shows only claim and tells. */
export interface AdviceItem {
  id: string;
  tick: Tick;
  advisor: ActorId;
  topic: string;
  trueValue: number;
  claimValue: number;
  recommended: { verb: string; target: TargetRef } | null;
  confidence: number;
  spin: Spin;
  blame: ActorId | null;
  tell: { kind: 'portrait' | 'contradiction' | 'crossCheck'; surfaced: boolean } | null;
  /** Filtered out by a gatekeeper (Y9): the player never sees it. */
  omitted: boolean;
  followed: boolean | null;
}

/** Y3: who carried out a dirty act, what they know, and what each side holds over the other. */
export interface Complicity {
  id: string;
  executor: ActorId;
  act: EventId;
  verb: string;
  tick: Tick;
  knowledge: 0 | 1 | 2 | 3;
  guilt: number;
  leverageOverPlayer: number;
  leverageOfPlayer: number;
  treatment:
    | 'rewarded'
    | 'protected'
    | 'distanced'
    | 'silenced'
    | 'promoted'
    | 'scapegoated'
    | 'none';
  secret: SecretId;
}

export interface ActorSystemState {
  plots: Plot[];
  advice: AdviceItem[];
  complicity: Complicity[];
  nextSeq: number;
  /** Counters for the M4 gate and the post-mortem. */
  stats: { offscreen: number; betrayals: number; npcActions: number };
}
