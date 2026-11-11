/**
 * zod schemas for every content file (section 19). Unknown keys are errors (`.strict()`).
 * `core` may import *types only* from this module.
 */
import { z } from 'zod';

const range = z
  .tuple([z.number(), z.number()])
  .refine(([a, b]) => a <= b, { message: 'range min must be <= max' });
export type Range = z.infer<typeof range>;

const traitNames = [
  'corruption',
  'ideologyRigidity',
  'ambition',
  'courage',
  'loyalty',
  'vanity',
  'paranoia',
  'competence',
  'foreignInfluence',
  'honesty',
] as const;
const skillNames = ['negotiation', 'intrigue', 'administration', 'military', 'oratory'] as const;
const capitalNames = ['public', 'elite', 'donor', 'military', 'foreign'] as const;

const capitalsSchema = z
  .object({
    public: z.number().min(0),
    elite: z.number().min(0),
    donor: z.number().min(0),
    military: z.number().min(0),
    foreign: z.number().min(0),
  })
  .strict();

const ideologySchema = z
  .object({
    economic: z.number().min(-100).max(100),
    social: z.number().min(-100).max(100),
    national: z.number().min(-100).max(100),
    authority: z.number().min(-100).max(100),
  })
  .strict();

// ---------------------------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------------------------

export const tunablesSchema = z
  .object({
    engine: z
      .object({
        cyclesPerTerm: z.number().int().min(4).max(40),
        economySubsteps: z.number().int().min(1).max(12),
        eventBusMaxDepth: z.number().int().min(1).max(32),
        eventLogWindow: z.number().int().min(50).max(5000),
        memoryRingSize: z.number().int().min(8).max(256),
        maxOffscreenPlots: z.number().int().min(0).max(10),
        maxPendingDecisions: z.number().int().min(1).max(20),
      })
      .strict(),
    player: z
      .object({
        attentionMax: z.number().int().min(1).max(10),
        capitalCaps: capitalsSchema,
        startingCapitals: capitalsSchema,
        incomePerCycle: capitalsSchema,
        planBTokensPerTerm: z.number().int().min(0).max(5),
        startingHealth: z.number().min(0).max(100),
        agendaAttentionCost: z.number().int().min(0).max(5),
      })
      .strict(),
    flags: z
      .object({
        purgeBelowStrength: z.number().min(0).max(1),
        replantGain: z.number().min(0).max(1),
      })
      .strict(),
    fog: z
      .object({
        /** Telemetry noise amplitude (in metric units, scaled per metric) per observation level 0..4. */
        noiseByLevel: z.tuple([z.number(), z.number(), z.number(), z.number(), z.number()]),
        playerTelemetryLevel: z.number().int().min(0).max(4),
        /** Noise scale per telemetry metric, in that metric's units (multiplied by noiseByLevel). */
        metricNoise: z.record(z.string().regex(/^(econ|society)\.[a-zA-Z]+$/), z.number().min(0)),
      })
      .strict(),
    run: z
      .object({
        terms: z.number().int().min(1).max(20),
      })
      .strict(),
  })
  .strict();
export type Tunables = z.infer<typeof tunablesSchema>;

// ---------------------------------------------------------------------------------------------
// Archetypes (section 7): trait distributions, not scripts
// ---------------------------------------------------------------------------------------------

export const archetypeSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    labelKey: z.string(),
    traits: z
      .object(
        Object.fromEntries(traitNames.map((t) => [t, range])) as Record<
          (typeof traitNames)[number],
          typeof range
        >,
      )
      .strict(),
    skills: z
      .object(
        Object.fromEntries(skillNames.map((s) => [s, range])) as Record<
          (typeof skillNames)[number],
          typeof range
        >,
      )
      .strict(),
    /** How far (on each ideology axis) members stray from their party centre. */
    ideologySpread: z.number().min(0).max(100),
  })
  .strict();
export type ArchetypeDef = z.infer<typeof archetypeSchema>;

// ---------------------------------------------------------------------------------------------
// Constitutions (section 8). Placeholder subset in M1; full SPEC shape lands in M3.
// ---------------------------------------------------------------------------------------------

export const constitutionSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    labelKey: z.string(),
    regime: z.enum(['parliamentary', 'presidential', 'semiPresidential']),
    chambers: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z_]+$/),
            nameKey: z.string(),
            size: z.number().int().min(10).max(800),
          })
          .strict(),
      )
      .min(1)
      .max(2),
    majority: z.enum(['simple', 'absolute']),
    confidence: z
      .object({ required: z.boolean(), mode: z.enum(['simple', 'constructive']) })
      .strict(),
    courts: z
      .object({
        judicialReview: z.enum(['strong', 'weak', 'none']),
        independence: range,
      })
      .strict(),
    centralBankIndependence: range,
  })
  .strict();
export type ConstitutionDef = z.infer<typeof constitutionSchema>;

// ---------------------------------------------------------------------------------------------
// Nation templates (section 11)
// ---------------------------------------------------------------------------------------------

const sectorIds = [
  'agriculture',
  'industry',
  'energy',
  'tech',
  'finance',
  'services',
  'public',
] as const;

const castEntrySchema = z
  .object({
    role: z.string().regex(/^[a-z_]+$/),
    /** Office id this role holds (null for no office). For `perRegion`, `{region}` is substituted. */
    office: z.string().nullable(),
    count: z.number().int().min(1).max(20),
    perRegion: z.boolean().default(false),
    archetypes: z.record(z.string(), z.number().positive()),
    party: z.enum(['player', 'government', 'opposition', 'any', 'none', 'eachOtherLeader']),
    faction: z.string().nullable(),
  })
  .strict();

const officeDefSchema = z
  .object({
    id: z.string().regex(/^[a-z_{}]+$/),
    labelKey: z.string(),
    institution: z.enum([
      'executive',
      'legislature',
      'courts',
      'centralBank',
      'military',
      'bureaucracy',
      'regional',
    ]),
    perRegion: z.boolean().default(false),
  })
  .strict();

export const nationTemplateSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    name: z.string(),
    constitution: z.string(),
    population: range,
    econ: z
      .object({
        gdp: range,
        gdpGrowth: range,
        inflation: range,
        unemployment: range,
        debtToGdp: range,
        deficit: range,
        tradeBalance: range,
        currency: range,
        bondYield: range,
        centralBankRate: range,
        sectorShares: z
          .object(
            Object.fromEntries(sectorIds.map((s) => [s, range])) as Record<
              (typeof sectorIds)[number],
              typeof range
            >,
          )
          .strict(),
      })
      .strict(),
    society: z
      .object({
        stability: range,
        approval: range,
        unrest: range,
        gini: range,
        mediaFreedom: range,
        institutionalTrust: range,
        corruption: range,
      })
      .strict(),
    security: z.object({ crime: range, terrorThreat: range }).strict(),
    regions: z
      .object({
        count: range,
        ruralShare: z.number().min(0).max(1),
        unrest: range,
        separatism: range,
      })
      .strict(),
    parties: z
      .object({
        count: z.number().int().min(2).max(12),
        pool: z
          .array(
            z
              .object({
                name: z.string(),
                short: z.string().max(5),
                ideology: ideologySchema,
                popularity: range,
                cohesion: range,
              })
              .strict(),
          )
          .min(2),
      })
      .strict(),
    factions: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z_]+$/),
            kind: z.enum([
              'military',
              'unions',
              'oligarchs',
              'church',
              'press',
              'regions',
              'students',
              'business',
            ]),
            nameKey: z.string(),
            strength: range,
            loyaltyToPlayer: range,
            tension: range,
          })
          .strict(),
      )
      .min(1),
    offices: z.array(officeDefSchema).min(1),
    headOfGovernmentOffice: z.string(),
    headOfStateOffice: z.string().nullable(),
    militaryChiefOffice: z.string().nullable(),
    cast: z.array(castEntrySchema).min(1),
    /** Fill the cast up to this many fully simulated actors with backbenchers. */
    castSize: z.number().int().min(5).max(120),
    filler: castEntrySchema,
    military: z
      .object({
        branches: z.array(
          z
            .object({
              id: z.string().regex(/^[a-z_]+$/),
              size: range,
              quality: range,
              readiness: range,
              equipment: range,
              morale: range,
            })
            .strict(),
        ),
        budgetShare: range,
        discontent: range,
        cohesion: range,
      })
      .strict(),
    bureaucracy: z.object({ compliance: range, capacity: range }).strict(),
  })
  .strict();
export type NationTemplateDef = z.infer<typeof nationTemplateSchema>;
export type CastEntryDef = z.infer<typeof castEntrySchema>;

// ---------------------------------------------------------------------------------------------
// Names (fictional only)
// ---------------------------------------------------------------------------------------------

export const namesSchema = z
  .object({
    given: z.array(z.string()).min(20),
    family: z.array(z.string()).min(20),
    regions: z.array(z.string()).min(8),
  })
  .strict();
export type NamesDef = z.infer<typeof namesSchema>;

// ---------------------------------------------------------------------------------------------
// Verbs (section 6) and the Effect union
// ---------------------------------------------------------------------------------------------

/** The closed Effect union (section 6). Content may only use these. */
export const EFFECT_KINDS = [
  'shiftPosition',
  'adjustRelation',
  'addTension',
  'plantFlag',
  'clearFlag',
  'modifyMetric',
  'grantFavor',
  'callFavor',
  'spawnRumor',
  'revealSecret',
  'changeStatus',
  'scheduleItem',
  'transferMoney',
  'setObservation',
  'startScenario',
] as const;
export type EffectKind = (typeof EFFECT_KINDS)[number];

const who = z.string();
export const effectSchema = z.discriminatedUnion('effect', [
  z.object({ effect: z.literal('shiftPosition'), amount: z.number() }).strict(),
  z
    .object({
      effect: z.literal('adjustRelation'),
      who,
      field: z.enum(['trust', 'respect', 'fear', 'resentment', 'debt']),
      delta: z.number(),
    })
    .strict(),
  z.object({ effect: z.literal('addTension'), who, delta: z.number() }).strict(),
  z
    .object({
      effect: z.literal('plantFlag'),
      key: z.string(),
      visible: z.boolean().default(false),
      strength: z.number().min(0).max(1).default(0.5),
      ttl: z.number().int().positive().nullable().default(null),
    })
    .strict(),
  z.object({ effect: z.literal('clearFlag'), key: z.string() }).strict(),
  z.object({ effect: z.literal('modifyMetric'), metric: z.string(), delta: z.number() }).strict(),
  z
    .object({
      effect: z.literal('grantFavor'),
      who: who.default('target'),
      weight: z.number().default(1),
    })
    .strict(),
  z.object({ effect: z.literal('callFavor'), who: who.default('target') }).strict(),
  z.object({ effect: z.literal('spawnRumor'), template: z.string() }).strict(),
  z.object({ effect: z.literal('revealSecret'), who: who.default('target') }).strict(),
  z
    .object({
      effect: z.literal('changeStatus'),
      who,
      status: z.enum(['jailed', 'dismissed', 'exiled', 'active']),
    })
    .strict(),
  z
    .object({ effect: z.literal('scheduleItem'), item: z.string(), delay: z.number().int().min(0) })
    .strict(),
  z
    .object({
      effect: z.literal('transferMoney'),
      amount: z.number(),
      from: who.nullable().default(null),
      to: who.nullable().default(null),
    })
    .strict(),
  z
    .object({ effect: z.literal('setObservation'), who, level: z.number().int().min(0).max(4) })
    .strict(),
  z.object({ effect: z.literal('startScenario'), id: z.string() }).strict(),
]);
export type EffectDef = z.infer<typeof effectSchema>;

const verbModifierSchema = z.union([
  z.object({ curve: z.string(), weight: z.number() }).strict(),
  z
    .object({
      actorTrait: z.enum(traitNames),
      sign: z.union([z.literal(1), z.literal(-1)]),
      weight: z.number(),
    })
    .strict(),
]);

export const verbSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    category: z.string(),
    label: z.string(),
    tags: z.array(z.string()),
    targets: z
      .array(
        z.enum([
          'actor',
          'party',
          'faction',
          'nation',
          'bill',
          'region',
          'institution',
          'public',
          'secret',
          'task',
          'any',
        ]),
      )
      .min(1),
    cost: z
      .object({
        attention: z.number().int().min(0).default(0),
        capital: z.number().min(0).default(0),
        budget: z.number().min(0).default(0),
        capitals: capitalsSchema.partial().default({}),
      })
      .strict(),
    check: z
      .object({
        kind: z.enum(['simple', 'contested', 'none']),
        base: z.number(),
        skill: z.enum(skillNames),
        modifiers: z.array(verbModifierSchema).default([]),
      })
      .strict(),
    outcomes: z
      .object({
        critical_success: z.array(effectSchema).min(1),
        success: z.array(effectSchema).min(1),
        partial: z.array(effectSchema).min(1),
        failure: z.array(effectSchema).min(1),
        critical_failure: z.array(effectSchema).min(1),
      })
      .strict(),
    exposure: z
      .object({ base: z.number().min(0).max(100), tracedBy: z.array(z.string()) })
      .strict(),
    dossierSignals: z.record(z.string(), z.number()).default({}),
    irreversible: z.boolean().default(false),
  })
  .strict();
export type VerbDef = z.infer<typeof verbSchema>;

// ---------------------------------------------------------------------------------------------
// Strings
// ---------------------------------------------------------------------------------------------

export const stringsSchema = z.record(z.string().regex(/^[a-zA-Z0-9_.]+$/), z.string());
export type StringsDef = z.infer<typeof stringsSchema>;

// ---------------------------------------------------------------------------------------------
// Bundle
// ---------------------------------------------------------------------------------------------

export const bundleDataSchema = z
  .object({
    schemaVersion: z.number().int(),
    tunables: tunablesSchema,
    archetypes: z.array(archetypeSchema),
    constitutions: z.array(constitutionSchema),
    nations: z.array(nationTemplateSchema),
    names: namesSchema,
    verbs: z.array(verbSchema),
    strings: z.record(z.string(), stringsSchema),
  })
  .strict();
export type ContentData = z.infer<typeof bundleDataSchema>;

/** Compiled content bundle consumed by core, client, and cli. */
export interface ContentBundle extends ContentData {
  /** Hash of the canonical JSON of `ContentData` (saves record it, section 19). */
  contentHash: string;
}

/** Bumped whenever content shapes change incompatibly. */
export const CONTENT_SCHEMA_VERSION = 1;

export const TRAIT_NAMES = traitNames;
export const SKILL_NAMES = skillNames;
export const CAPITAL_NAMES = capitalNames;
export const SECTOR_IDS = sectorIds;
