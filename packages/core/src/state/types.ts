/**
 * WorldState and related shapes (section 4, plus hooks from sections 7-17 and Y6).
 *
 * Rules: every field is JSON-serializable; absent values are `null`, never `undefined`;
 * no classes, no functions. Fields marked SPEC come from docs/DESIGN.md and must not be
 * removed or renamed without a decision entry. Optional SPEC fields (`x?: T`) are stored
 * as `x: T | null` so persisted data never contains `undefined` (see DECISIONS.md).
 */
import type { ConstitutionDef, ThresholdRuleDef } from '@mandate/content/schema';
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
  NationId,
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
  /** Added (M2): derived indices computed at Briefing (section 5). */
  derived: DerivedIndices;
  /** Added (M3): the constitution in force (data; reformable by amendment later). */
  constitution: Constitution;
  /** Added (M3): lightweight legislator records, one per seat (section 22 scale limits). */
  legislators: Record<LegislatorId, Legislator>;
  /** Added (M3): elections, motions, votes. */
  politics: PoliticsState;
}

export interface GameOverRecord {
  tick: Tick;
  cause: 'removed' | 'coup' | 'assassination' | 'noConfidence' | 'termLimit' | 'other';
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
}

export type TargetRef =
  | { kind: 'actor'; id: ActorId }
  | { kind: 'party'; id: PartyId }
  | { kind: 'faction'; id: FactionId }
  | { kind: 'nation'; id: NationId }
  | { kind: 'bill'; id: BillId }
  | { kind: 'region'; id: RegionId }
  | { kind: 'institution'; id: string }
  | { kind: 'public'; id: 'public' };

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
  security: { crime: Pct; terrorThreat: Pct; borderTension: Record<NationId, Pct> };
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
  };
  deployments: Deployment[];
}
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
}
export interface Deployment {
  id: string;
  branch: BranchId;
  mission: string;
  region: RegionId | null;
  nation: NationId | null;
  sinceTick: Tick;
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
  | 'snub';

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
}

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

export interface ChamberState {
  id: ChamberId;
  nameKey: string;
  size: number;
}

export interface InstitutionSet {
  offices: Record<OfficeId, OfficeState>;
  legislature: { chambers: ChamberState[]; majority: number };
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
  | { op: 'flag'; key: string; minStrength: number };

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
}
export interface ExitTrigger {
  party: PartyId;
  when: ConditionAst;
  reason: string;
}
export interface CoalitionEvent {
  tick: Tick;
  kind: 'formed' | 'joined' | 'left' | 'breach' | 'warning' | 'ultimatum';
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
}
export interface IntelReport {
  id: string;
  claim: Claim;
  sourceId: SourceId;
  confidenceStated: number;
  freshness: Tick;
  isTrue: boolean | null;
  planted: boolean;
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
}
export interface PressOutlet {
  id: OutletId;
  name: string;
  owner: ActorId | FactionId;
  ideology: Ideology;
  circulation: number;
  independence: number;
  access: number;
  credibility: number;
  frameBias: Record<string, number>;
}
export interface ObservationRecord {
  level: ObservationLevel;
  staleness: number;
  lastRefreshTick: Tick;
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
  views: Record<string, DossierView>;
  public: DossierView;
}

export interface TensionMeter {
  value: number;
  neglectCycles: number;
  lastAttendedTick: Tick | null;
}

// ---------------------------------------------------------------------------------------------
// World (section 13). Lite placeholder until M10.
// ---------------------------------------------------------------------------------------------

export interface ForeignNationLite {
  id: NationId;
  name: string;
  archetype: 'hegemon' | 'regionalPower' | 'rival' | 'smallAlly' | 'patron' | 'pariah' | 'bloc';
  domesticStability: Pct;
  econ: { gdp: number; growth: number; inflation: number; commodityExposure: number };
  military: { strength: number; readiness: Pct; nuclear: boolean };
  ideology: Ideology;
  relationToPlayer: { trust: number; tension: number; tradeDependence: number };
}
export interface WorldNations {
  nations: Record<NationId, ForeignNationLite>;
  worldRate: number;
  globalDemand: number;
  /** Added (M2): 0..100, scales shocks and check variance. */
  volatility: number;
  treaties: Record<TreatyId, { id: TreatyId; kind: string; parties: NationId[] }>;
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
  | 'override';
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
}

export interface EventLogRef {
  /** Next event sequence number (event ids are `ev:<seq>`). */
  nextSeq: number;
  /** Total events emitted this run. */
  count: number;
}
