/**
 * Public API of @mandate/core. Consumers (client, cli, testkit) import only from here.
 * The client must not import `WorldState` (lint-enforced); it reads `FoggedView`.
 */
export const GAME_TITLE = 'Mandate'; // working title (open question 1): keep in this one constant

export * from './hash';
export * from './math';
export * from './rng';
export { fillText, isLabel, label, parseLabel, renderDeep, renderText, type Label } from './text';
export * from './state/ids';
export type * from './state/types';
export { generateWorld, AXIS_IDS, STATE_VERSION, type NewGameSetup } from './state/generate';
export {
  validateState,
  assertValidState,
  InvariantError,
  type Violation,
  type ValidateOptions,
} from './state/validate';
export { createEngine, type Engine, type EngineOptions, type DispatchResult } from './engine';
export type {
  Command,
  CommandError,
  CommandErrorCode,
  Plan,
  PlanStep,
  Contingency,
  Offer,
  BillAction,
  VerbParams,
} from './engine/commands';
export type { GameEvent, GameEventOf, EventKind, EventDataMap } from './engine/events';
export { SUBSCRIBER_ORDER, EventBusError, MAX_EVENTS_PER_DISPATCH, Emitter } from './engine/bus';
export { PHASE_ORDER, termOf, cycleInTerm, nextPhase } from './engine/phases';
export {
  buildView,
  fogMetric,
  type FoggedView,
  type FoggedMetric,
  type FoggedActor,
  type FoggedParty,
  type FoggedFaction,
} from './engine/view';
export type { MilitaryView } from './engine/view-military';
export * from './save';
export {
  reproduceCrash,
  type CrashEngine,
  type CrashOutcome,
  type CrashReport,
  type EngineCall,
  type RunRecord,
} from './save/crash';
export {
  RunRecorder,
  type CycleRow,
  type FafoNumbers,
  type RunReport,
  type RunTally,
} from './report/run-report';
export { CLOCK, DECLARED, type Declared } from './report/causes';
export {
  createFlagStore,
  plantFlag,
  decayFlags,
  purgeFlags,
  getFlag,
  flagsSorted,
  type PlantArgs,
} from './flags';
export { computeDeterminismProbe, engineProbeHash, type DeterminismProbe } from './determinism';
export * from './telemetry';
export {
  forcePower,
  warOdds,
  operationBase,
  planMission,
  missionDef,
  missionOdds,
  ownForce,
  opposingForce,
  stepLadder,
  escalationOf,
  applyOperation,
  militaryUpkeep,
  recentCasualties,
  ESCALATION_STATES,
  type Force,
  type MissionPlan,
  type MissionOdds,
  type OperationResult,
} from './military/operations';
export {
  DISCONTENT_DRIVER_IDS,
  COUP_MEASURE_IDS,
  CONSCRIPTION_LEVELS,
  DOCTRINES,
  GUARD_BRANCH,
  computeDrivers,
  driverPressure,
  discontentTarget,
  seedInstitution,
  coupProofingScore,
  paranoiaOf,
  falsePositiveChance,
  detectionChance,
  doctrineBonus,
  repressionWillingness,
  commandPenalty,
  institutionUpkeep,
  counterintelReports,
  procurementItem,
  applyProcure,
  applyReform,
  applyCoupProof,
  applyPurge,
  type ConscriptionLevel,
  type Doctrine,
  type ProcureResult,
  type PurgeResult,
} from './military/institution';
export {
  COUP_SITE_IDS,
  refusalChance,
  missionRefusal,
  coupRecord,
  branchPower,
  rebelShareOf,
  recruitChance,
  coupPlotHook,
  coupExecutionHook,
  playerDid,
  type RefusalInputs,
  type HookCtx,
  type HookStep,
} from './military/coup';
export * from './foreign';
export { startWorldShock } from './economy';
export {
  uprisingHook,
  uprisingLive,
  uprisingRecord,
  noteRepression,
  organizerMultiplier,
  eliteSplitOf,
} from './politics/uprising';
export {
  spillHook,
  spillRecord,
  spillView,
  caucusSeats,
  pledgeChances,
  type SpillView,
} from './politics/spill';
export {
  economyCycle,
  economySubstep,
  calibrateEconomy,
  fiscalFlows,
  bondYield,
  riskPremiumTerms,
  statsLag,
  laggedValue,
  REGULATION_NEUTRAL,
  type EconEvent,
  type EconomyOptions,
} from './economy';
export * from './checks';
export { handleDebug } from './engine/debug';
export { foggedTelemetry, statisticsBias } from './engine/view';
export * from './politics';
// M5: coalition bargaining (section 9)
export * from './coalition';
// M5: lawmaking (section 10)
export * from './law';
export * from './law/special';
// M6: the butterfly system (section 15)
export * from './flags/sprouts';
export * from './flags/templates';
export * from './scenarios';
export * from './scenarios/postmortem';
export * from './scenarios/packs';
export * from './flags/generator';
// M4: verbs, actors, plans (sections 6 and 7)
export * from './verbs/targets';
export {
  queueVerb,
  resolveOne,
  resolveGroup,
  prepareVerb,
  verbOdds,
  verbDef,
  verbClass,
  outcomeEffects,
  fallbackEffects,
  compareQueued,
  chooseExecutor,
  type VerbCtx,
  type QueueArgs,
  type Prepared,
  type Resolved,
} from './verbs/pipeline';
export {
  applyEffect,
  positionOf,
  isLegal,
  fillKey,
  type Effect,
  type EffectContext,
} from './verbs/effects';
export { synergyHolds, preRollSynergies, postRollSynergies } from './verbs/synergy';
export { witnesses, exposurePoints, type Witness } from './verbs/exposure';
export {
  addMemory,
  decayMemory,
  recomputeRelation,
  recomputeAll,
  adjustRelation,
  relationOf,
  rememberedValence,
  RELATION_FIELDS,
} from './actors/memory';
export { neighbors, shortestPath, ripple, hasEdge, type RippleHit } from './actors/graph';
export { chooseIntent, adoptGoal, updateBeliefs, runActorLoop, type Intent } from './actors/loop';
export { issueAdvice, reviewAdvice, distortChance, maybeStartLongCon } from './actors/advisors';
export { actorUpkeep, advancePlots, onWitnessed } from './actors/upkeep';
export { seedActors } from './actors/seed';
export {
  parseCondition,
  evaluate,
  explain,
  resolvePath,
  conditionToString,
  ConditionError,
  commitPlan,
  schedulePlans,
  evaluateContingencies,
  onStepResolved,
  type CondEnv,
  type Explanation,
} from './plans';
export { drainQueue, runVerbResolution } from './engine/resolution';
export type { VerbsView, AdviceView, PlanView, VerbCatalogEntry } from './engine/view-verbs';
export type { IntelView } from './engine/view-intel';
export type { RumorView } from './engine/view-verbs';
export type { PressView } from './engine/view-press';
export type { KnowledgeView } from './engine/view-knowledge';
export {
  actionClassOf,
  dossierAfterVerb,
  dossierUpkeep,
  emptyDossierView,
  learn,
  playbook,
  predict,
  predictability,
  situationOf,
} from './dossier';
export {
  adaptTerms,
  checkAdaptation,
  THEORY_OF_MIND,
  counterUpkeep,
  eventWeightFactor,
  npcBonus,
  observerKeys,
  viewQualifies,
  type AdaptTerm,
  type CounterTerm,
} from './dossier/counters';
export {
  keyRivals,
  misreadAfterCheck,
  outOfCharacter,
  readSituation,
  rivalAnswers,
  rivalExpectation,
  surprises,
} from './dossier/rivals';
export {
  applyCounterintel,
  applyFeint,
  feintPlan,
  mappedRecently,
  observerKeyOf,
  pokerClarity,
  viewAccuracy,
} from './dossier/deception';
export { baitChoice, baitReady, baitUpkeep, eligibleBaits } from './dossier/baits';
export type { OddsPreview } from './engine/odds-preview';
export { truthOverlay, type TruthOverlay } from './engine/view-truth';
export { attentionShares, storyImpact, toneOf, injectStory } from './info/press';
export { combineBelief } from './info';
// M9 slice 4: difficulty (section 17).
export {
  coalitionCohesion,
  isLastCycleOfTerm,
  quotaMisses,
  quotaTargets,
  quotaTerm,
  quotaUpkeep,
  termNumber,
} from './difficulty/quotas';
export {
  resolveUltimatum,
  tensionAfterVerb,
  tensionHint,
  tensionUpkeep,
} from './difficulty/tension';
export { noteVacancy, spawnSuccessor, successorUpkeep } from './difficulty/successors';
export {
  applyTierStart,
  baselessRumor,
  habitMeterVisible,
  intelCostScale,
  tierOf,
} from './difficulty/tiers';
export type { DifficultyView } from './engine/view-difficulty';
// M9 slice 5: persistent knowledge and the legend prior (sections 16 and 17).
export { applyLegend, closeRun, emptyKnowledge, startFromKnowledge } from './dossier/legend';
export type { ScenarioOdds } from './scenarios/postmortem';
// M9 slice 6: the client's reputation view and the dev Dossier Inspector.
export type { ReputationEntry, ReputationView } from './engine/view-reputation';
export { buildReputation } from './engine/view-reputation';
export { dossierInspector, type DossierInspector } from './engine/view-truth';
