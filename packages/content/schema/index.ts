/**
 * zod schemas for every content file (section 19). Unknown keys are errors (`.strict()`).
 * `core` may import *types only* from this module.
 */
import { z } from 'zod';

const range = z
  .tuple([z.number(), z.number()])
  .refine(([a, b]) => a <= b, { message: 'range min must be <= max' });
export type Range = z.infer<typeof range>;
const pos0 = z.number().min(0);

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

/** Vote threshold (section 8): simple majority of those voting, absolute majority of members, or a fraction. */
export const thresholdRuleSchema = z
  .object({
    kind: z.enum(['simple', 'absolute', 'fraction']),
    fraction: z.number().min(0).max(1).nullable().default(null),
    of: z.enum(['present', 'members']).default('present'),
  })
  .strict()
  .refine((t) => t.kind !== 'fraction' || t.fraction !== null, {
    message: 'fraction rules need a fraction',
  });
export type ThresholdRuleDef = z.infer<typeof thresholdRuleSchema>;

const POWERS = [
  'dissolve',
  'veto',
  'decree',
  'appointPm',
  'foreignPolicy',
  'commandForces',
  'pardon',
  'referendum',
] as const;
const powerSet = z.array(z.enum(POWERS));
export const ELECTORAL_SYSTEMS = [
  'fptp',
  'dhondt',
  'sainteLague',
  'largestRemainder',
  'mmp',
  'irv',
  'electoralCollege',
] as const;

/** SPEC: Constitution (section 8). The constitution is data; core/politics interprets it. */
export const constitutionSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    labelKey: z.string(),
    regime: z.enum(['parliamentary', 'presidential', 'semiPresidential']),
    headOfState: z
      .object({
        elected: z.enum(['direct', 'parliament', 'electoralCollege', 'hereditary']),
        powers: powerSet,
        termTicks: z.number().int().min(1),
        termLimit: z.number().int().min(1).nullable(),
      })
      .strict(),
    headOfGovernment: z
      .object({
        selection: z.enum([
          'partyLeaderMajority',
          'coalitionNegotiation',
          'directElection',
          'presidentAppoints',
        ]),
        powers: powerSet,
      })
      .strict(),
    chambers: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z_]+$/),
            nameKey: z.string(),
            size: z.number().int().min(10).max(800),
            role: z.enum(['lower', 'upper']),
            termTicks: z.number().int().min(1),
            dissolvable: z.boolean(),
          })
          .strict(),
      )
      .min(1)
      .max(2),
    electoral: z.record(
      z.string(),
      z
        .object({
          system: z.enum(ELECTORAL_SYSTEMS),
          /** Legal threshold, percent of valid votes. */
          threshold: z.number().min(0).max(20),
          /** MMP: share of seats filled from lists (the rest are districts). */
          listShare: z.number().min(0).max(1).default(0.5),
          overhang: z.enum(['compensate', 'keep']).default('compensate'),
          /** Share of votes for hopeless candidates that move to the top two (FPTP, IRV first round). */
          strategicVoting: z.number().min(0).max(1).default(0),
        })
        .strict(),
    ),
    confidence: z
      .object({
        required: z.boolean(),
        mode: z.enum(['simple', 'constructive']),
        votesAgainstToFall: z.enum(['majority', 'supermajority']),
        /** Added: what happens when a simple no-confidence motion passes. */
        onFall: z.enum(['election', 'formation']),
      })
      .strict(),
    veto: z
      .object({
        holder: z.enum(['headOfState', 'headOfGovernment', 'none']),
        override: thresholdRuleSchema.nullable(),
        lineItem: z.boolean(),
      })
      .strict(),
    amendment: z
      .object({
        threshold: thresholdRuleSchema,
        extraStep: z.enum(['none', 'referendum', 'stateRatification', 'secondChamber']),
      })
      .strict(),
    impeachment: z
      .object({
        enabled: z.boolean(),
        initiator: z.string(),
        trial: z.string(),
        threshold: thresholdRuleSchema,
      })
      .strict(),
    emergencyPowers: z
      .object({
        enabled: z.boolean(),
        duration: z.number().int().min(0),
        renewalThreshold: thresholdRuleSchema,
        checks: z.array(z.enum(['court', 'legislature', 'none'])),
      })
      .strict(),
    courts: z
      .object({
        judicialReview: z.enum(['strong', 'weak', 'none']),
        appointment: z.enum(['executive', 'legislature', 'council', 'election']),
        independence: range,
      })
      .strict(),
    referendum: z
      .object({
        enabled: z.boolean(),
        binding: z.boolean(),
        initiator: z.array(z.enum(['government', 'citizens', 'opposition'])),
        quorum: z.number().min(0).max(100).nullable(),
      })
      .strict(),
    federalism: z
      .object({
        enabled: z.boolean(),
        regions: z.array(z.string()),
        reservedPowers: z.array(z.string()),
      })
      .strict(),
    snapElection: z
      .object({
        whoCalls: z.enum(['headOfGovernment', 'headOfState', 'automaticOnFailedConfidence']),
        cooldownTicks: z.number().int().min(0),
      })
      .strict(),
    /** Added: legislative procedure for ordinary bills. */
    procedure: z
      .object({
        committeeStage: z.boolean(),
        readings: z.number().int().min(1).max(3),
        passage: thresholdRuleSchema,
        filibuster: z.boolean(),
        cloture: thresholdRuleSchema.nullable(),
      })
      .strict(),
    centralBankIndependence: range,
  })
  .strict();
export type ConstitutionDef = z.infer<typeof constitutionSchema>;

// ---------------------------------------------------------------------------------------------
// Politics: voter blocs, election model, whip model, opposition behaviour (section 8)
// ---------------------------------------------------------------------------------------------

const whipWeights = z
  .object({
    ideoFit: pos0,
    partyWhip: pos0,
    constituency: pos0,
    deal: pos0,
    trust: pos0,
    donors: pos0,
    pressure: pos0,
  })
  .strict();

export const politicsSchema = z
  .object({
    blocs: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z_]+$/),
            labelKey: z.string(),
            ideology: ideologySchema,
            size: range,
            turnout: range,
            /** Share of the bloc living in rural regions (0..1). */
            rural: z.number().min(0).max(1),
          })
          .strict(),
      )
      .min(12)
      .max(20),
    election: z
      .object({
        distanceScale: z.number().positive(),
        appealWeight: pos0,
        incumbencyApproval: pos0,
        incumbencyEhi: pos0,
        leaderOratory: pos0,
        noise: pos0,
        regionalLean: pos0,
        districtJitter: z.number().min(0).max(1),
        /** Stable per (district, party) lean: local candidates and machines. */
        districtLean: pos0,
        /** Iterations fitting party appeal to the template's popularity at world generation. */
        calibrationIterations: z.number().int().min(0).max(50),
      })
      .strict(),
    whip: z
      .object({
        kVote: z.number().positive(),
        weights: whipWeights,
        archetypeWeights: z.record(z.string(), whipWeights.partial()),
        ideoFitScale: z.number().positive(),
        confidenceWhipMultiplier: pos0,
        categories: z
          .object({
            yes: z.number(),
            leanYes: z.number(),
            undecided: z.number(),
            leanNo: z.number(),
          })
          .strict(),
        absence: z
          .object({ base: z.number().min(0).max(1), crossPressure: z.number().min(0).max(1) })
          .strict(),
        buyable: z.object({ minVenality: pos0, costPerPoint: pos0 }).strict(),
        /** Party observation below this hides individual positions (Unknown). */
        unknownBelowLevel: z.number().int().min(0).max(4),
        /** At the lowest visible level, chance a category is shown one step off. */
        fogShiftChance: z.number().min(0).max(1),
      })
      .strict(),
    legislators: z
      .object({
        courage: range,
        loyalty: range,
        venality: range,
        trust: range,
        ideologySpread: pos0,
        archetypes: z.record(z.string(), z.number().positive()),
      })
      .strict(),
    opposition: z
      .object({
        approvalBelow: pos0,
        minorityApprovalBelow: pos0,
        cooldown: z.number().int().min(0),
        minOppositionShare: z.number().min(0).max(1),
      })
      .strict(),
    committee: z
      .object({ hostileDistance: pos0, delayCycles: z.number().int().min(0).max(4) })
      .strict(),
    veto: z.object({ distance: pos0 }).strict(),
  })
  .strict();
export type PoliticsDef = z.infer<typeof politicsSchema>;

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
        /** Hidden banking-sector fragility 0..100 (section 11). */
        bankFragility: range,
        /** Neutral real interest rate r* (Taylor rule), percent. */
        neutralRealRate: range,
        inflationTarget: range,
        /** Nominal world interest rate (currency differential), percent. */
        worldRate: range,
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
    bureaucracy: z
      .object({
        compliance: range,
        capacity: range,
        /** Statistics agency quality 0..100: sets reporting lag (section 11 statistics fog). */
        statsQuality: range,
      })
      .strict(),
    /** World volatility 0..100: scales shock rates and check variance. */
    volatility: range,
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
// Economy coefficients (section 11). Every coefficient is tunable here.
// ---------------------------------------------------------------------------------------------

const num = z.number();
const pos = z.number().min(0);
const sectorRecord = <T extends z.ZodTypeAny>(t: T) =>
  z
    .object(
      Object.fromEntries(sectorIds.map((s) => [s, t])) as Record<(typeof sectorIds)[number], T>,
    )
    .strict();

export const economySchema = z
  .object({
    sectors: sectorRecord(
      z
        .object({
          /** Share of the sector's output that is exported (drives FX and global demand effects). */
          exportShare: z.number().min(0).max(1),
          /** Sensitivity of the sector to energy shocks (0..1). */
          energyIntensity: z.number().min(0).max(1),
        })
        .strict(),
    ),
    growth: z
      .object({
        fiscal: pos,
        rate: pos,
        tax: pos,
        subsidy: pos,
        globalDemand: pos,
        fx: pos,
        energy: pos,
        unrest: pos,
        unrestCalm: pos,
        gapReversion: pos,
        noise: pos,
        ema: z.number().min(0).max(1),
      })
      .strict(),
    labor: z.object({ okun: pos, naturalReversion: pos, min: num, max: num }).strict(),
    inflation: z
      .object({
        gap: pos,
        fx: pos,
        energy: pos,
        rate: pos,
        anchor: pos,
        noise: pos,
        perSubstepDivisor: z.number().positive(),
      })
      .strict(),
    transmission: z.object({ rateLagAlpha: z.number().min(0).max(1) }).strict(),
    centralBank: z
      .object({
        taylorInflation: num,
        taylorGap: num,
        smoothing: z.number().min(0).max(1),
        minRate: num,
        maxRate: num,
        announceThreshold: pos,
      })
      .strict(),
    fiscal: z
      .object({
        complianceBase: z.number().min(0).max(1),
        complianceFromBureaucracy: z.number().min(0).max(1),
        startingTransfersPct: pos,
        maxActiveShocks: z.number().int().min(0).max(6),
      })
      .strict(),
    bonds: z
      .object({
        beta1: pos,
        beta2: pos,
        beta3: pos,
        beta4: pos,
        beta5: pos,
        debtThreshold: z.number().min(0).max(5),
        /** Sovereign spread never falls below this (percent). */
        minPremium: pos,
        rolloverSharePerSubstep: z.number().min(0).max(1),
        spiralMinDebtToGdp: pos,
        spiralSubsteps: z.number().int().min(1),
        spiralWarningCooldown: z.number().int().min(0),
        rolloverFailureYield: pos,
        maxYield: pos,
      })
      .strict(),
    currency: z
      .object({
        rate: pos,
        trade: pos,
        cred: pos,
        flight: pos,
        stabilityCalm: pos,
        speed: z.number().min(0).max(1),
      })
      .strict(),
    trade: z.object({ fx: pos, globalDemand: pos, gap: pos }).strict(),
    society: z
      .object({
        approvalSpeed: pos,
        approvalPerEhi: pos,
        unrestSpeed: pos,
        unrestPerUp: pos,
        stabilitySpeed: pos,
        stabilityPerUnrest: pos,
        stabilityPerApproval: pos,
        giniPerTransfer: pos,
        giniSpeed: pos,
        regionSpeed: pos,
      })
      .strict(),
    bank: z.object({ boomRate: pos, boomGrowth: pos, regulation: pos, decay: pos }).strict(),
    stats: z
      .object({
        /** [minQuality, lagCycles] pairs, highest quality first. */
        lagByQuality: z.array(z.tuple([z.number(), z.number().int().min(0).max(4)])).min(1),
        honestyThreshold: pos,
        biasGrowth: pos,
        biasUnemployment: pos,
        historyLength: z.number().int().min(4).max(64),
        /** Metrics published by the statistics agency (lagged and possibly massaged). */
        official: z.array(z.string()).min(1),
        /** Office whose holder can massage official statistics. */
        financeOffice: z.string(),
      })
      .strict(),
    /** Documented range of every metric; values are clamped into it (section 11 numerical safety). */
    ranges: z.record(z.string(), range),
    /** Maximum change per cycle without an active crisis shock. */
    cycleCaps: z.record(z.string(), pos),
    /** Legal range of each policy lever. */
    policyRanges: z
      .object({
        playerRate: range,
        spendingPct: range,
        transfersPct: range,
        taxAdjust: range,
        subsidy: range,
        devalue: range,
        regulation: range,
      })
      .strict(),
  })
  .strict();
export type EconomyDef = z.infer<typeof economySchema>;

export const shockSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    labelKey: z.string(),
    chancePerCycle: z.number().min(0).max(1),
    duration: range,
    /** Optional precondition on a metric path (e.g. econ.bankFragility >= 60). */
    requires: z.object({ metric: z.string(), gte: num }).strict().nullable(),
    sectorGrowth: z.record(z.string(), num).default({}),
    allSectors: num.default(0),
    energyShock: num.default(0),
    globalDemand: num.default(0),
    /** Random sign for symmetric shocks (commodity swings can go either way). */
    signRandom: z.boolean().default(false),
    /** Crisis shocks lift the per-cycle change caps. */
    crisis: z.boolean().default(false),
    /** Applied once when the shock starts. */
    onStart: z.record(z.string(), num).default({}),
  })
  .strict();
export type ShockDef = z.infer<typeof shockSchema>;

// ---------------------------------------------------------------------------------------------
// Telemetry curves and derived indices (section 5)
// ---------------------------------------------------------------------------------------------

export const curveSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    metric: z.string().regex(/^(econ|society|derived|security|player)\.[a-zA-Z]+$/),
    label: z.string(),
    /** Piecewise-linear points [x, y], x strictly increasing; clamped outside. */
    points: z
      .array(z.tuple([num, num]))
      .min(2)
      .refine((ps) => ps.every((p, i) => i === 0 || p[0] > (ps[i - 1]?.[0] ?? -Infinity)), {
        message: 'curve x values must be strictly increasing',
      }),
  })
  .strict();
export type CurveDef = z.infer<typeof curveSchema>;

export const telemetrySchema = z
  .object({
    indices: z
      .object({
        ehi: z
          .object({
            growth: pos,
            inflation: pos,
            unemployment: pos,
            debt: pos,
            currency: pos,
            growthScoreBase: num,
            growthScorePerPoint: num,
            inflationDevPerPoint: pos,
            unemploymentFactor: pos,
            debtStressThreshold: pos,
            debtStressPerPoint: pos,
            debtStressYieldThreshold: pos,
            debtStressPerYieldPoint: pos,
            currencyDevPerPoint: pos,
          })
          .strict(),
        up: z.object({ ehi: pos, gini: pos, approval: pos, regional: pos }).strict(),
        gov: z.object({ cohesion: pos, trust: pos, compliance: pos }).strict(),
        cred: z
          .object({
            promise: pos,
            honesty: pos,
            alpha: z.number().min(0).max(1),
            startPromise: pos,
            startHonesty: pos,
          })
          .strict(),
        legitimacy: z.object({ trust: pos, approval: pos, corruption: pos }).strict(),
        cri: z
          .object({
            discontent: pos,
            legitimacy: pos,
            ambition: pos,
            opportunity: pos,
            foreign: pos,
            coupProofing: pos,
            counterintel: pos,
            militaryRespect: pos,
            opportunityPerUp: pos,
            opportunityDividedGovernment: pos,
          })
          .strict(),
      })
      .strict(),
    curves: z.array(curveSchema),
  })
  .strict();
export type TelemetryDef = z.infer<typeof telemetrySchema>;

// ---------------------------------------------------------------------------------------------
// Check resolution tables (section 5)
// ---------------------------------------------------------------------------------------------

export const DIFFICULTY_CLASSES = ['ZAYIN', 'TETH', 'HE', 'WAW', 'ALEPH'] as const;

export const checksSchema = z
  .object({
    k: z.number().positive(),
    pMin: z.number().min(0).max(0.5),
    pMax: z.number().min(0.5).max(1),
    tiers: z
      .object({
        criticalSuccess: z.number().min(0).max(1),
        partialBand: z.number().min(0).max(1),
        criticalFailure: z.number().min(0).max(1),
      })
      .strict(),
    difficultyClasses: z
      .object(
        Object.fromEntries(DIFFICULTY_CLASSES.map((c) => [c, pos])) as Record<
          (typeof DIFFICULTY_CLASSES)[number],
          typeof pos
        >,
      )
      .strict(),
    skill: z.object({ center: num, divisor: z.number().positive() }).strict(),
    capital: z.object({ scale: pos, divisor: z.number().positive() }).strict(),
    intelByLevel: z.tuple([num, num, num, num, num]),
    hiddenResistance: z.object({ rigidityPerPoint: pos }).strict(),
    volatility: z.object({ perPoint: pos, minShown: pos }).strict(),
    personal: z
      .object({
        burnoutThreshold: pos,
        burnoutPerPoint: pos,
        healthThreshold: pos,
        healthPerPoint: pos,
      })
      .strict(),
    odds: z
      .object({
        words: z
          .array(z.object({ min: z.number().min(0).max(1), key: z.string() }).strict())
          .min(1),
        bandWidthByLevel: z.tuple([num, num, num]),
        pointError: pos,
      })
      .strict(),
    flagModifiers: z.array(
      z
        .object({
          /** Flag key pattern; `{x}` matches any single segment. */
          flag: z.string(),
          tags: z.array(z.string()).min(1),
          value: num,
          scaleByStrength: z.boolean().default(false),
          label: z.string(),
          /** Require the flag to name the check target among its subjects. */
          requireTargetSubject: z.boolean().default(true),
        })
        .strict(),
    ),
  })
  .strict();
export type ChecksDef = z.infer<typeof checksSchema>;

// ---------------------------------------------------------------------------------------------
// Difficulty tiers (section 17)
// ---------------------------------------------------------------------------------------------

const tierSchema = z
  .object({
    startingObservation: z.number().int().min(0).max(4),
    oddsLevelShift: z.number().int().min(0).max(2),
    oddsLevelCap: z.number().int().min(0).max(4),
    hiddenResistanceScale: pos,
    volatilityScale: pos,
    cascadeCoupling: pos,
  })
  .strict();
export const difficultySchema = z
  .object({
    tiers: z
      .object({
        Observer: tierSchema,
        Statesman: tierSchema,
        Realpolitik: tierSchema,
        Day50: tierSchema,
      })
      .strict(),
  })
  .strict();
export type DifficultyDef = z.infer<typeof difficultySchema>;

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
    economy: economySchema,
    shocks: z.array(shockSchema),
    telemetry: telemetrySchema,
    checks: checksSchema,
    difficulty: difficultySchema,
    politics: politicsSchema,
  })
  .strict();
export type ContentData = z.infer<typeof bundleDataSchema>;

/** Compiled content bundle consumed by core, client, and cli. */
export interface ContentBundle extends ContentData {
  /** Hash of the canonical JSON of `ContentData` (saves record it, section 19). */
  contentHash: string;
}

/** Bumped whenever content shapes change incompatibly. */
export const CONTENT_SCHEMA_VERSION = 3;

export const TRAIT_NAMES = traitNames;
export const SKILL_NAMES = skillNames;
export const CAPITAL_NAMES = capitalNames;
export const SECTOR_IDS = sectorIds;
