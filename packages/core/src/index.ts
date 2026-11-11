/**
 * Public API of @mandate/core. Consumers (client, cli, testkit) import only from here.
 * The client must not import `WorldState` (lint-enforced); it reads `FoggedView`.
 */
export const GAME_TITLE = 'Mandate'; // working title (open question 1): keep in this one constant

export * from './hash';
export * from './math';
export * from './rng';
export * from './state/ids';
export type * from './state/types';
export {
  generateWorld,
  allocateLargestRemainder,
  AXIS_IDS,
  STATE_VERSION,
  type NewGameSetup,
} from './state/generate';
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
export * from './save';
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
