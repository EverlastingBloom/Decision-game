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
const unit0 = z.number().min(0).max(1);
const num = z.number();
const pos = z.number().min(0);
const nonNegNum = z.number().min(0);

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

/** A policy red line: the party refuses partners whose position crosses it (section 9). */
const policyRedLineSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    target: z.string().regex(/^(economic|social|national|authority)(<|>)-?\d+$/),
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
    /** M10 slice 6b: parties the founding pool adds over the template's count (micro-parties). */
    fragmentation: z
      .object({ extraParties: z.number().int().min(0).max(6) })
      .strict()
      .default({ extraParties: 0 }),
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

const unit = z.number().min(0).max(1);
const uprisingSchema = z
  .object({
    mobilization: z.object({ start: pos, pivot: pos, gain: pos, decay: pos, max: pos }).strict(),
    /** Organizer multipliers by faction kind, read from that faction's tension. */
    organizers: z.record(z.string(), pos),
    priceShock: z.object({ inflationAbove: z.number(), add: pos }).strict(),
    policeViolence: pos,
    elite: z
      .object({
        kinds: z.array(z.string()).min(1),
        below: z.number().min(0).max(100),
        partnerTrustBelow: z.number().min(0).max(100),
        partnerWeight: pos,
      })
      .strict(),
    paralysis: z
      .object({ from: pos, rate: pos, unionBoost: pos, recovery: pos, gdpPerCycle: pos })
      .strict(),
    tipping: z.object({ elite: unit, paralysis: unit }).strict(),
    resignAt: unit,
    clearing: z.object({ regimeChange: unit, crackdown: unit, precedentLegitimacy: pos }).strict(),
    repression: z
      .object({
        obeyed: unit,
        refused: pos,
        policeViolence: z.object({ strength: unit, halfLife: z.number().int().min(1) }).strict(),
      })
      .strict(),
    dialogue: pos,
    election: unit,
  })
  .strict();
const spillSchema = z
  .object({
    pledge: z
      .object({
        forBase: pos,
        againstBase: pos,
        perTrust: pos,
        perPowerBase: pos,
        perApproval: pos,
        perLoyalty: pos,
        approvalPivot: pos,
        cap: unit,
        stateFactor: z.record(z.string(), pos),
      })
      .strict(),
    vote: z
      .object({
        base: unit,
        threshold: unit,
        perTrust: pos,
        perApproval: pos,
        approvalPivot: pos,
        preemptLean: pos,
      })
      .strict(),
    splitShare: unit,
    moves: z.object({ swing: unit, reshuffle: unit, expose: unit, election: unit }).strict(),
    /** Fog on the pledge counts: the band's half-width as a share of the caucus, by observation. */
    fog: z.array(unit).length(5),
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
        /** Utility a party gains while fully funded from abroad (the `foreign_money` flag at 1). */
        foreignMoney: pos0,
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
    /** M10 slice 6b: the second chamber, impeachment, the presidency, and cohabitation. */
    upper: z
      .object({
        /** Chance a member votes with the party line (a free vote splits on the bill's fit). */
        lineHold: unit0,
        /** A free vote: yes if the party sits within this distance of the bill. */
        freeDistance: pos0,
        /** A filibustered bill waits a cycle, and dies after this many. */
        filibusterCycles: z.number().int().min(1),
      })
      .strict(),
    impeachment: z
      .object({
        approvalBelow: pos0,
        /** ... or a scandal flag on you at least this strong. */
        scandalAbove: unit0,
        cooldown: z.number().int().min(1),
        /** Opposition members cross to you with this chance, plus approval/100 x approvalPull. */
        crossBase: unit0,
        approvalPull: unit0,
        /** A court trial convicts with this chance, plus scandal x scandalWeight. */
        court: z.object({ base: unit0, scandalWeight: unit0 }).strict(),
      })
      .strict(),
    presidency: z
      .object({
        /** Run-off: this share of a beaten party's voters turn out, split by closeness (D-137). */
        transfer: unit0,
        /** Points added to the sitting president's party in the run-off (name, office, record). */
        incumbency: pos0,
        /** Points for a sitting president in government per approval point above the pivot. */
        approvalPull: pos0,
        approvalPivot: z.number(),
      })
      .strict(),
    cohabitation: z
      .object({
        vetoDistance: pos0,
        dissolveApprovalBelow: pos0,
        /** The president warns this many cycles before dissolving. */
        warning: z.number().int().min(1),
      })
      .strict(),
    /** M10 slice 3b: the mass uprising model (section 15, civil coup). */
    uprising: uprisingSchema,
    /** M10 slice 3b: the leadership spill model (section 15, soft coup). */
    spill: spillSchema,
  })
  .strict();
export type PoliticsDef = z.infer<typeof politicsSchema>;
export type UprisingDef = PoliticsDef['uprising'];
export type SpillDef = PoliticsDef['spill'];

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

/** M10 slice 4: what a foreign nation can want (section 13). */
export const NATION_GOALS = [
  'containRival',
  'securePorts',
  'extractResources',
  'spreadModel',
  'defendAllies',
  'domesticDistraction',
  'blocCohesion',
  'hedge',
  'probeWeakness',
  'capture',
] as const;
export const NATION_STATUSES = ['stable', 'unrest', 'crisis', 'coup', 'civilWar'] as const;

export const nationTemplateSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    /** D-121: still loads and resolves in a save that holds it, but is never offered or started. */
    deprecated: z.boolean().optional(),
    name: z.string(),
    /**
     * M11 slice 4e (D-131): the nation a new game starts in unless the player picks another. The
     * loader puts it first, so `nations[0]` is the default whatever the file names are.
     */
    default: z.boolean().optional(),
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
                /** Added (M5): authored policy red lines, e.g. "economic<-30" (section 9). */
                redLines: z.array(policyRedLineSchema).default([]),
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
    /** Foreign nations (section 13; lite until M10 slice 4). */
    neighbors: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z_]+$/),
            name: z.string(),
            archetype: z.enum([
              'hegemon',
              'regionalPower',
              'rival',
              'smallAlly',
              'patron',
              'pariah',
              'bloc',
            ]),
            /** 1 = across the border; logistics fall with distance (section 12). */
            distance: z.number().int().min(1).max(5),
            strength: range,
            readiness: range,
            gdp: range,
            stability: range,
            ideology: ideologySchema,
            trust: range,
            tension: range,
            tradeDependence: range,
            growth: range.default([1, 3]),
            inflation: range.default([2, 4]),
            commodityExposure: range.default([0.2, 0.5]),
            /** M10 slice 4: the leader's archetype weights (an actor of the foreign_leader role). */
            leader: z.record(z.string(), z.number().positive()).default({ survivor: 1 }),
            /** M10 slice 4: goal weights over the archetype's defaults from `foreign.goals`. */
            goals: z.record(z.enum(NATION_GOALS), z.number().min(0).max(1)).default({}),
          })
          .strict(),
      )
      .default([]),
    /** M10 slice 5: treaties in force at the start (a template, its nation parties, you or not). */
    treaties: z
      .array(
        z
          .object({
            template: z.string(),
            parties: z.array(z.string()).min(1),
            player: z.boolean().default(true),
          })
          .strict(),
      )
      .default([]),
    /** M10 slice 4: blocs at the start: a leader nation, member nations, and whether you are in. */
    blocs: z
      .array(
        z
          .object({
            leader: z.string(),
            members: z.array(z.string()).default([]),
            player: z.boolean().default(false),
          })
          .strict(),
      )
      .default([]),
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
    /**
     * What people here count as normal (D-137): the condition that opens a standing demand, by
     * demand id, where the shared one (difficulty.yaml, `tension.demands`) does not fit. A press
     * that was never free does not march over it; it marches when things get worse.
     */
    demandLines: z.record(z.string(), z.string()).default({}),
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

/** Target kinds a verb may name (section 6). Every verb resolves on every kind (section 1A). */
export const TARGET_KINDS = [
  'actor',
  'party',
  'faction',
  'nation',
  'bill',
  'region',
  'institution',
  'public',
  'secret',
] as const;
export type TargetKindDef = (typeof TARGET_KINDS)[number];

/** Memory kinds (section 7, plus Y3 `complicity`). */
export const MEMORY_KINDS = [
  'promiseMade',
  'promiseKept',
  'promiseBroken',
  'insult',
  'favorGiven',
  'favorReceived',
  'betrayal',
  'threat',
  'rescue',
  'exposure',
  'snub',
  'complicity',
] as const;
export type MemoryKindDef = (typeof MEMORY_KINDS)[number];

/** The closed Effect union (section 6, "at least" these). Content may only use these. */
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
  // M4 additions (see DECISIONS.md D-033)
  'adjustCapital',
  'adjustPowerBase',
  'addMemory',
  'assignOffice',
  'callElection',
  'draftBill',
  'delayItem',
  'probe',
  'audit',
  'deploy',
  'delegateTask',
] as const;
export type EffectKind = (typeof EFFECT_KINDS)[number];

/**
 * Whom an effect touches. `target` is the verb target, `actor` the performer, `player` the
 * leader; the rest resolve through the target (its faction, party, or that body's leader).
 */
export const WHO = [
  'target',
  'actor',
  'player',
  'targetFaction',
  'targetParty',
  'targetLeader',
] as const;
const who = z.enum(WHO);
const capitalName = z.enum(capitalNames);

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
      halfLife: z.number().positive().nullable().default(8),
    })
    .strict(),
  z.object({ effect: z.literal('clearFlag'), key: z.string() }).strict(),
  z
    .object({
      effect: z.literal('modifyMetric'),
      metric: z.string().regex(/^(society|security)\.[a-zA-Z]+$/),
      delta: z.number(),
    })
    .strict(),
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
    .object({
      effect: z.literal('setObservation'),
      who,
      /** Absolute level, or `raise` levels above the current one. */
      level: z.number().int().min(0).max(4).nullable().default(null),
      raise: z.number().int().min(-4).max(4).default(0),
    })
    .strict(),
  z.object({ effect: z.literal('startScenario'), id: z.string() }).strict(),
  z
    .object({ effect: z.literal('adjustCapital'), capital: capitalName, delta: z.number() })
    .strict(),
  z.object({ effect: z.literal('adjustPowerBase'), who, delta: z.number() }).strict(),
  z
    .object({
      effect: z.literal('addMemory'),
      who,
      kind: z.enum(MEMORY_KINDS),
      magnitude: z.number().min(-100).max(100),
    })
    .strict(),
  z.object({ effect: z.literal('assignOffice') }).strict(),
  z.object({ effect: z.literal('callElection') }).strict(),
  z.object({ effect: z.literal('draftBill'), publicSupport: z.number().default(0) }).strict(),
  z.object({ effect: z.literal('delayItem'), cycles: z.number().int().min(1).max(8) }).strict(),
  z
    .object({
      effect: z.literal('probe'),
      measure: z.enum(['position', 'reaction', 'sentiment']),
      /** Half-width of the reported band, in points (fog, not lies; liars answer falsely). */
      accuracy: z.number().min(0).max(50),
    })
    .strict(),
  z.object({ effect: z.literal('audit') }).strict(),
  z.object({ effect: z.literal('deploy'), unrest: z.number().default(-6) }).strict(),
  /** M10 operations layer: apply the mission's outcome tier (section 12). */
  z.object({ effect: z.literal('operation') }).strict(),
  /** M10 slice 5: apply a diplomacy act on a nation (section 13). */
  z.object({ effect: z.literal('diplomacy') }).strict(),
  /** M10 slice 2: the army as an institution (section 12). Each reads its verb's params. */
  z.object({ effect: z.literal('procure') }).strict(),
  z.object({ effect: z.literal('militaryReform') }).strict(),
  z.object({ effect: z.literal('coupProof') }).strict(),
  z.object({ effect: z.literal('purge') }).strict(),
  z.object({ effect: z.literal('delegateTask') }).strict(),
  /** M9 feint (section 16): fake dossier signals into the target observer's view. */
  z
    .object({
      effect: z.literal('feint'),
      /** Signal units pushed toward the chosen lean (0: nothing believed). */
      strength: z.number().min(0),
      /** The feint was seen through: the target learns you lie instead. */
      exposed: z.boolean().default(false),
    })
    .strict(),
  /** M9 counterintelligence (section 16): learn who holds a view of you, and how accurate. */
  z
    .object({
      effect: z.literal('counterintel'),
      /** How many observer views are mapped (the target's own first). */
      reach: z.number().int().min(0),
      /** Half-width of the band each believed axis is reported in, in points. */
      blur: z.number().min(0).max(100),
    })
    .strict(),
  /** M9 decoy (section 16): witnesses read the act as the verb it pretends to be. */
  z.object({ effect: z.literal('decoy'), believed: z.number().min(0).max(1) }).strict(),
  /** M9 composure training (section 16): the poker face rises. */
  z.object({ effect: z.literal('composure'), delta: z.number() }).strict(),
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

const tierEffects = z.array(effectSchema);
const outcomesSchema = z
  .object({
    critical_success: tierEffects.min(1),
    success: tierEffects.min(1),
    partial: tierEffects.min(1),
    failure: tierEffects.min(1),
    critical_failure: tierEffects.min(1),
  })
  .strict();
export type OutcomesDef = z.infer<typeof outcomesSchema>;

export const verbSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    /** D-121: still loads and resolves in a save that holds it, but is never offered or started. */
    deprecated: z.boolean().optional(),
    category: z.string(),
    /** Verb class for the learning budget (section 1A rule 4); defaults to the category. */
    class: z.string().nullable().default(null),
    label: z.string(),
    tags: z.array(z.string()),
    /** Target kinds with authored outcomes; other kinds go to the generic fallback resolver. */
    targets: z.array(z.enum([...TARGET_KINDS, 'any'])).min(1),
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
        /** `operation` (M10): the base comes from the section 12 Power model, not `base`. */
        /** `diplomacy` (M10 slice 5): the base comes from the act and the nation's goodwill. */
        kind: z.enum(['simple', 'contested', 'none', 'operation', 'diplomacy']),
        base: z.number(),
        skill: z.enum(skillNames),
        modifiers: z.array(verbModifierSchema).default([]),
      })
      .strict(),
    difficultyClass: z.enum(['ZAYIN', 'TETH', 'HE', 'WAW', 'ALEPH']).default('TETH'),
    /** Resolution priority (section 6: queue sorted by priority desc, queuedTick, actorId). */
    priority: z.number().int().min(-10).max(10).default(0),
    outcomes: outcomesSchema,
    exposure: z
      .object({
        base: z.number().min(0).max(100),
        tracedBy: z.array(z.enum(['press', 'rival_intel', 'target', 'bystanders'])),
        /** The target always knows who did it (face-to-face verbs). */
        targetAware: z.boolean().default(false),
      })
      .strict(),
    /**
     * Legal power (section 6, step 1). Illegal-but-possible verbs resolve anyway; they carry a
     * rule-of-law cost and an exposure bonus. Never hard-block dirty play, only price it.
     */
    legality: z
      .object({
        rule: z
          .enum(['legal', 'headOfGovernment', 'cabinet', 'evidence', 'never'])
          .default('legal'),
        trustCost: z.number().min(0).default(0),
        exposureBonus: z.number().min(0).default(0),
      })
      .strict()
      .default({}),
    /** What an attributing target remembers (section 7 memory), scaled by the outcome tier. */
    memory: z
      .object({ kind: z.enum(MEMORY_KINDS), magnitude: z.number().min(-100).max(100) })
      .strict()
      .nullable()
      .default(null),
    /** Probe verbs (section 1A rule 5): cheap, noisy, always leave a trace. */
    probe: z.boolean().default(false),
    dossierSignals: z.record(z.string(), z.number()).default({}),
    irreversible: z.boolean().default(false),
    /** Flavor template key for the event log (strings/en.yaml). */
    flavorKey: z.string().nullable().default(null),
  })
  .strict();
export type VerbDef = z.infer<typeof verbSchema>;

// ---------------------------------------------------------------------------------------------
// Verb engine tunables (section 6, 1A): exposure, learning budget, contests, plans, fallback
// ---------------------------------------------------------------------------------------------

const tierName = z.enum(['critical_success', 'success', 'partial', 'failure', 'critical_failure']);

export const verbEngineSchema = z
  .object({
    exposure: z
      .object({
        /** Observer strength (0..100) by observer type, before per-target adjustments. */
        observers: z
          .object({
            press: z.object({ base: num, perMediaFreedom: num }).strict(),
            rival_intel: z.object({ base: num, perIntrigue: num }).strict(),
            target: z.object({ base: num, perParanoia: num }).strict(),
            bystanders: z.object({ base: num, max: z.number().int().min(0).max(10) }).strict(),
          })
          .strict(),
        pokerFacePerPoint: num,
        /** Chance an observer who saw the act also attributes it: base + strength * scale. */
        attribution: z.object({ base: num, perStrength: num }).strict(),
        /** Extra exposure (points) on critical failures; less on critical successes. */
        tierShift: z.record(tierName, num),
        /** An act attributed to an executor reaches the player with this chance (chain). */
        chainToPlayer: z.number().min(0).max(1),
        defaultRumor: z.string(),
      })
      .strict(),
    learningBudget: z
      .object({
        /** Applies while tick <= this (section 1A: ends at cycle 3). */
        lastTick: z.number().int().min(0),
        /** Negative magnitudes of capped first uses are scaled by this. */
        severityScale: z.number().min(0).max(1),
      })
      .strict(),
    contested: z
      .object({
        /** Counter-pressure roll spread (+-points) for contested checks. */
        spread: pos,
        skillDivisor: z.number().positive(),
      })
      .strict(),
    plans: z
      .object({
        rigidityPenalty: z.number().min(4).max(8),
        improvisationBonus: num,
        contingencyCapitalDiscount: z.number().min(0).max(1),
        abortRefund: z.number().min(0).max(1),
        maxActive: z.number().int().min(1).max(10),
        maxSteps: z.number().int().min(1).max(30),
      })
      .strict(),
    leverage: z
      .object({
        /** shiftPosition amount -> leverage points on the target. */
        perAmount: num,
        /** Fraction of leverage kept each Aftermath. */
        keep: z.number().min(0).max(1),
        /** Leverage points per unit of the whip `pressure` term. */
        whipScale: z.number().positive(),
        cap: pos,
      })
      .strict(),
    effects: z
      .object({
        /** shiftPosition amount -> points on non-actor targets (approval, tension, unrest...). */
        pointsPerAmount: num,
        /** transferMoney amount -> powerBase points and corruption points. */
        moneyToPowerBase: num,
        moneyToCorruption: num,
        arrestTrustCost: num,
        observationTtl: z.number().int().min(1),
      })
      .strict(),
    /** Memory magnitude multiplier by outcome tier (failures are still noticed). */
    memoryByTier: z.record(tierName, z.number().min(0)),
    historyCycles: z.number().int().min(1).max(32),
    queueMax: z.number().int().min(1).max(100),
    difficultyByTargetPower: z
      .array(
        z.object({ minPowerBase: num, class: z.enum(['ZAYIN', 'TETH', 'HE', 'WAW', 'ALEPH']) }),
      )
      .min(1),
    /** Generic fallback resolver (section 1A rule 2): effects by verb tag, then defaults. */
    fallback: z
      .object({
        byTag: z.record(z.string(), outcomesSchema.partial()),
        default: outcomesSchema,
        flavorKey: z.string(),
      })
      .strict(),
  })
  .strict();
export type VerbEngineDef = z.infer<typeof verbEngineSchema>;

// ---------------------------------------------------------------------------------------------
// Synergy and combo rules (section 6), data-driven and possibly negative
// ---------------------------------------------------------------------------------------------

const synergyWhen = z
  .object({
    verb: z.string().optional(),
    tag: z.string().optional(),
    /** Only `$T` (same target as the current verb) is supported. */
    target: z.literal('$T').default('$T'),
    outcome: z.array(tierName).optional(),
    count: z.number().int().min(1).default(1),
    /** Whose earlier actions count: the same performer (default), anyone, or anyone else. */
    by: z.enum(['self', 'any', 'other']).default('self'),
  })
  .strict()
  .refine((w) => w.verb !== undefined || w.tag !== undefined, {
    message: 'a synergy condition needs a verb or a tag',
  });

export const synergySchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    when: z.array(synergyWhen).min(1),
    within: z.number().int().min(0).max(16),
    effect: z
      .object({
        checkModifier: z
          .object({ source: z.string(), value: num, visible: z.boolean().default(true) })
          .strict()
          .optional(),
        unlock: z.string().optional(),
        addTension: z
          .object({ who: z.enum(['$T', '$T.faction']), delta: num })
          .strict()
          .optional(),
        plantFlag: z.string().optional(),
        exposure: num.optional(),
      })
      .strict(),
  })
  .strict();
export type SynergyDef = z.infer<typeof synergySchema>;

// ---------------------------------------------------------------------------------------------
// Actor engine (section 7): memory, relations, ripple, goals, loop, advisors, plots, favors
// ---------------------------------------------------------------------------------------------

const relDelta = z
  .object({
    trust: num.default(0),
    respect: num.default(0),
    fear: num.default(0),
    resentment: num.default(0),
    debt: num.default(0),
  })
  .strict();
const EDGE_KINDS = [
  'kin',
  'patron',
  'client',
  'ally',
  'rival',
  'lover',
  'creditor',
  'blackmailer',
  'colleague',
] as const;
const GOAL_KINDS = [
  'gainOffice',
  'keepOffice',
  'enrichSelf',
  'passPolicy',
  'blockPolicy',
  'protectFaction',
  'removeRival',
  'avengeSlight',
  'serveForeignPatron',
  'survive',
  'seizePower',
  'reformSystem',
] as const;

export const actorEngineSchema = z
  .object({
    memory: z
      .object({
        /** Fraction of magnitude lost per cycle, by kind (betrayal slowest). */
        decayRate: z.record(z.enum(MEMORY_KINDS), z.number().min(0).max(1)),
        stickyKinds: z.array(z.enum(MEMORY_KINDS)),
        stickyAbove: pos,
        dropBelow: pos,
        /** Relation change per point of signed magnitude (magnitude < 0 means a harm). */
        relationPerPoint: z.record(z.enum(MEMORY_KINDS), relDelta),
      })
      .strict(),
    relations: z
      .object({
        base: relDelta,
        edges: z.record(z.enum(EDGE_KINDS), relDelta),
        /** Grudges and gratitude reach checks through R_hidden (section 7). */
        grudgePerPoint: pos,
        grudgeCap: pos,
      })
      .strict(),
    ripple: z
      .object({
        depth: z.number().int().min(1).max(4),
        attenuation: z.number().min(0).max(1),
        /** Edge weights the reaction travels through (0 or missing = not traversed). */
        edgeWeight: z.record(z.enum(EDGE_KINDS), z.number().min(0).max(1)),
        exposureThreshold: z.number().min(0).max(100),
        minMagnitude: pos,
      })
      .strict(),
    betrayal: z
      .object({
        /** A hostile act across one of these edges is remembered as a betrayal. */
        edges: z.array(z.enum(EDGE_KINDS)),
        magnitude: z.number().min(-100).max(0),
      })
      .strict(),
    goals: z
      .object({
        maxLive: z.number().int().min(1).max(8),
        /** Candidate verbs per goal kind (role filters apply). */
        actions: z.record(z.enum(GOAL_KINDS), z.array(z.string()).min(1)),
        /** A remembered slight at least this strong (|magnitude|) creates an avengeSlight goal. */
        slightThreshold: pos,
        avengeDeadline: z.number().int().min(1),
        coupCri: pos,
        coupAmbition: pos,
      })
      .strict(),
    roles: z.record(z.string(), z.array(z.string())),
    loop: z
      .object({
        maxActionsPerCycle: z.number().int().min(0).max(30),
        minUtility: num,
        gainScale: pos,
        costPerCapital: pos,
        exposurePenalty: pos,
        noise: z.object({ ambition: pos, courage: pos }).strict(),
        lowCompetence: pos,
        topK: z.number().int().min(1).max(5),
        /** NPCs pay this share of a verb's capital cost out of their powerBase. */
        powerBaseCost: pos,
      })
      .strict(),
    beliefs: z.object({ alpha: z.number().min(0).max(1) }).strict(),
    advisors: z
      .object({
        offices: z.record(z.string(), z.array(z.string()).min(1)),
        /** p(distort) = clamp((honestyPivot - honesty) / honestyPivot, 0, 1) * maxRate + interest. */
        honestyPivot: z.number().positive(),
        maxRate: z.number().min(0).max(1),
        interestBump: z.number().min(0).max(0.2),
        exaggerate: pos,
        tellChanceByLevel: z.tuple([num, num, num, num, num]),
        followTrust: num,
        ignoreMagnitude: num,
        ignoreAfter: z.number().int().min(1),
        longCon: z
          .object({
            foreignInfluenceAbove: pos,
            enterChance: z.number().min(0).max(1),
            buildCycles: z.tuple([z.number().int().min(1), z.number().int().min(1)]),
          })
          .strict(),
        gatekeeperOmitPerPoint: z.number().min(0).max(0.02),
      })
      .strict(),
    plots: z
      .object({
        startChance: z.number().min(0).max(1),
        stages: z.number().int().min(1).max(8),
        rumorChance: z.number().min(0).max(1),
        powerBaseGain: pos,
        foreignInfluenceGain: pos,
        kinds: z.array(z.enum(['powerBase', 'alliance', 'courtParty', 'foreignDebt', 'defection'])),
      })
      .strict(),
    favors: z
      .object({
        dueCycles: z.number().int().min(1),
        brokenMagnitude: z.number().min(-100).max(0),
        callBonus: pos,
      })
      .strict(),
    executor: z
      .object({
        tags: z.array(z.string()).min(1),
        minWillingness: num,
        unwillingExposureBonus: pos,
        unwillingCapitalMultiplier: z.number().min(1),
        guiltPerExposure: pos,
      })
      .strict(),
    secrets: z
      .object({
        corruptionAbove: pos,
        foreignAbove: pos,
        evidence: z.tuple([num, num]),
      })
      .strict(),
  })
  .strict();
export type ActorEngineDef = z.infer<typeof actorEngineSchema>;

// ---------------------------------------------------------------------------------------------
// Strings
// ---------------------------------------------------------------------------------------------

export const stringsSchema = z.record(z.string().regex(/^[a-zA-Z0-9_.]+$/), z.string());
export type StringsDef = z.infer<typeof stringsSchema>;

// ---------------------------------------------------------------------------------------------
// Economy coefficients (section 11). Every coefficient is tunable here.
// ---------------------------------------------------------------------------------------------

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
            /** M10 slice 4: CRI points at full strength of a regional coup precedent. */
            precedent: pos,
            coupProofing: pos,
            counterintel: pos,
            militaryRespect: pos,
            /** Respect counts up to this (percent of the military capital cap). */
            militaryRespectMax: z.number().min(0).max(100),
            politicization: pos,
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
          /** Require the flag to name the acting actor among its subjects (reputation flags). */
          requireActorSubject: z.boolean().default(false),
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
    /** Times politics.election.incumbencyApproval: how hard voters judge a government (D-139). */
    approvalAtPollsScale: pos,
    // ---- M9 (section 17), the rest of the tier table ----
    /** Added to every advisor's honesty at generation (high / medium / low / very low). */
    advisorHonestyShift: z.number(),
    /** One advisor starts captured by a foreign patron (Day 50). */
    capturedAdvisor: z.boolean(),
    /** Chance per Briefing that a baseless (false) rumor starts (the tier's rumor false-rate). */
    baselessRumorChance: z.number().min(0).max(1),
    /** Quota tightening per term, relative to quotas.growthUnit (Statesman 1.5 = the table). */
    quotaGrowth: pos,
    /** Capital cost scale of intel verbs (tags in difficulty.intelTags). */
    intelCostScale: pos,
    /** When the Habit Meter and What They Think show (section 16 fairness 1). */
    habitMeter: z.enum(['visible', 'afterFirstTerm', 'intel']),
    /** Save policy (the client enforces it through its StorageAdapter). */
    savePolicy: z.enum(['free', 'termCheckpoint', 'autosavePhase', 'singleAutosave']),
    /** Optional curiosity nudges (never instructions; section 1A). */
    curiosityPrompts: z.enum(['on', 'optional', 'off']),
    /** Day 50: quotas as if this many terms in, and these crises already live. */
    start: z
      .object({
        quotaTermOffset: z.number().int().min(0),
        crises: z.array(z.string()),
        /**
         * Vote points moved from the founding government to the opposition before the founding
         * vote (D-102): negative widens the inherited majority, positive thins it. 0 skips it.
         */
        foundingSwing: z.number().min(-15).max(15),
      })
      .strict(),
  })
  .strict();

const tensionKindSchema = z
  .object({
    /** Template emitted (subject: the faction) when tension first crosses the warning line. */
    warning: z.string(),
    /** Template emitted at the breakpoint. */
    breakpoint: z.string(),
    /** A scenario the breakpoint starts (the army's coup plot). */
    scenario: z.string().optional(),
  })
  .strict();

/** Tension meters (section 17): the meltdown counters. */
const tensionSchema = z
  .object({
    /** Cycles without attention before neglect accrues. */
    neglectAfter: z.number().int().min(0),
    /** Neglect counts at most this many cycles beyond neglectAfter. */
    neglectCap: z.number().int().min(1),
    /** Delta T = k.neglect * neglect + k.grievance * sum(grievances) + k.provocation * acts
     *  + k.unmetDemand * demands - k.relief * acts - k.damping * (T - dampingFrom)+ * 0.05 */
    k: z
      .object({
        neglect: nonNegNum,
        grievance: nonNegNum,
        provocation: nonNegNum,
        unmetDemand: nonNegNum,
        relief: nonNegNum,
        damping: nonNegNum,
      })
      .strict(),
    dampingFrom: z.number(),
    dampingRate: nonNegNum,
    /** Grievance weight added per provocation; grievances fade by this factor a cycle. */
    grievancePerProvocation: nonNegNum,
    grievanceDecay: z.number().min(0).max(1),
    /** Verb tags that provoke or relieve a faction when aimed at it or its people. */
    provokeTags: z.array(z.string()),
    reliefTags: z.array(z.string()),
    thresholds: z
      .object({
        hint: z.number(),
        warning: z.number(),
        ultimatum: z.number(),
        breakpoint: z.number(),
      })
      .strict(),
    /** Tension must fall this far below a line before crossing it again counts. */
    hysteresis: nonNegNum,
    /** Above the hint line: points off the player's checks against the faction, capped. */
    hint: z.object({ perPoint: nonNegNum, cap: nonNegNum }).strict(),
    ultimatum: z
      .object({
        /** The deadline in player actions (unanswered at Resolution: refused). */
        actions: z.number().int().min(1),
        meetRelief: nonNegNum,
        refuseAnger: nonNegNum,
        meetCost: z.object({ capital: capitalName, amount: nonNegNum }).strict(),
      })
      .strict(),
    breakpoint: z
      .object({ ventTo: z.number().min(0).max(100), cooldown: z.number().int().min(0) })
      .strict(),
    byKind: z.record(z.string(), tensionKindSchema),
    defaultKind: tensionKindSchema,
    /** Standing demands: open while their condition holds; met when it stops holding. */
    demands: z
      .array(
        z
          .object({ factionKind: z.string(), id: z.string().regex(/^[a-z_]+$/), when: z.string() })
          .strict(),
      )
      .default([]),
  })
  .strict();

const quotaMetricSchema = z
  .object({
    id: z.enum(['approval', 'stability', 'gdpGrowth', 'debtToGdp', 'coalitionCohesion']),
    /** Metric path (coalitionCohesion is computed: seat-weighted government cohesion). */
    path: z.string().optional(),
    base: z.number(),
    perTerm: z.number(),
    /** min: stay at or above; max: stay at or below. */
    direction: z.enum(['min', 'max']),
    /** The quota never tightens past this. */
    limit: z.number(),
  })
  .strict();

/** Escalating quotas and the punishment ladder (section 17). */
const quotasSchema = z
  .object({
    metrics: z.array(quotaMetricSchema).min(1),
    growthUnit: pos,
    ladder: z
      .object({
        /** 1 strike: coalition and press warn. */
        warning: z.array(z.string()).min(1),
        /** 2 strikes: a no-confidence motion is tabled (or a party spill threat without one). */
        noConfidence: z.string(),
        spillThreat: z.string(),
        /** M10 slice 3b: the scenario a spill threat starts (the leadership spill). */
        spillScenario: z.string().optional(),
        /** 3 strikes: external intervention by what was missed, else a forced early election. */
        imf: z.string(),
        militaryUltimatum: z.string(),
        forcedElection: z.string(),
      })
      .strict(),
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
    /** Verbs whose capital cost scales with intelCostScale. */
    intelTags: z.array(z.string()),
    tension: tensionSchema,
    quotas: quotasSchema,
    /** Permanent losses (section 17): their offices are refilled by generated successors. */
    successors: z
      .object({
        statuses: z.array(z.enum(['dead', 'jailed', 'exiled', 'defected'])),
        /** Cycles an office stays empty before a successor takes it. */
        delay: z.number().int().min(0),
      })
      .strict(),
  })
  .strict();
export type DifficultyDef = z.infer<typeof difficultySchema>;

// ---------------------------------------------------------------------------------------------
// Coalition bargaining (section 9). Every weight in formation and bargaining is tunable here.
// ---------------------------------------------------------------------------------------------

const axisEnum = z.enum(['economic', 'social', 'national', 'authority']);
const nonNeg = z.number().min(0);

export const coalitionSchema = z
  .object({
    formation: z
      .object({
        /** Seated parties beyond this many are left out of the 2^n enumeration (largest kept). */
        maxParties: z.number().int().min(2).max(12),
        /** How many starting sets the formateur is shown. */
        present: z.object({ min: z.number().int().min(1), max: z.number().int().min(1) }).strict(),
        /** Axis used for connectedness (no skipped party in between partners). */
        mainAxis: axisEnum,
        /** A leader whose (vanity + ambition) / 2 reaches this wants the top job (ego conflict). */
        egoThreshold: z.number().min(0).max(100),
        /**
         * Who leads talks after an election: `largest` (the largest party; the player is
         * removed when theirs is not), or `incumbentCamp` (also the player's party while the
         * outgoing government still holds a majority together).
         */
        formateurRule: z.enum(['largest', 'incumbentCamp']),
        /** Cycles the formateur has to strike a deal after an election. */
        deadlineCycles: z.number().int().min(1),
        /** What happens at the deadline without a deal (section 9 step 6). */
        fallback: z.enum(['grand', 'minority', 'election']),
        /** score = -spread*w - redLineConflicts*w - egoConflicts*w + minimalWinning + connected */
        score: z
          .object({
            spread: nonNeg,
            redLineConflict: nonNeg,
            egoConflict: nonNeg,
            minimalWinning: nonNeg,
            connected: nonNeg,
          })
          .strict(),
      })
      .strict(),
    redLines: z
      .object({
        /** Ideology distance (mean absolute, 0..200) at which a party may refuse a partner. */
        partnerDistance: z.number().min(0).max(200),
        /** Seeded chance that a pair this far apart produces a partner red line. */
        partnerChance: z.number().min(0).max(1),
        /** Seeded chance that a generated or authored red line starts hidden (shown as "?"). */
        hiddenChance: z.number().min(0).max(1),
      })
      .strict(),
    partners: z
      .object({
        /** Trust (0..100) a new partner starts with; continuing partners keep theirs. */
        initialTrust: z.number().min(0).max(100),
        /** The player's credibility with each party at the start (called bluffs lower it). */
        initialCredibility: z.number().min(0).max(100),
      })
      .strict(),
    /** How much each party cares about each ideology axis (w_k), drawn per party. */
    salience: z.object({ min: z.number().min(0).max(1), max: z.number().min(0).max(1) }).strict(),
    negotiation: z
      .object({
        /** Rounds before a session must end in Accept or WalkAway. */
        maxRounds: z.number().int().min(1),
        /** Attention each round costs the player. */
        attentionPerRound: z.number().int().min(0),
        /** Hard cap on rounds any party sits through, whatever maxRounds says (termination). */
        patienceRounds: z.number().int().min(1),
        /** Closed sessions kept in state for the log and the post-mortem. */
        keepClosed: z.number().int().min(0),
        /** Media heat added each round; it raises electoral risk (time pressure). */
        heatPerRound: nonNeg,
      })
      .strict(),
    /** U = sum w_k sat_k * issueScale + O_office + L_ego - E_risk (section 9). */
    utility: z
      .object({
        issueScale: nonNeg,
        /** Distance on an axis (0..200) at which satisfaction reaches 0. */
        satSpan: z.number().positive(),
        office: z
          .object({
            /** Per unit of (portfolio share - Gamson share). */
            weight: nonNeg,
            /** Leader corruption (0..100) scales greed: weight * (1 + greed * corruption / 100). */
            greed: nonNeg,
          })
          .strict(),
        ego: z
          .object({
            weight: nonNeg,
            /** Offices whose holder is "seen as a winner" (office ids without the prefix). */
            prestige: z.array(z.string()),
            /** Fraction of the weight lost when an ambitious leader gets no prestige post. */
            snub: z.number().min(0).max(1),
          })
          .strict(),
        electoral: z
          .object({
            approvalPivot: z.number().min(1).max(100),
            approvalWeight: nonNeg,
            perBreach: nonNeg,
            heatWeight: nonNeg,
          })
          .strict(),
        budget: z
          .object({
            /** A party's ideal change to a budget line = idealPerEconomic * economic axis. */
            idealPerEconomic: z.number(),
            span: z.number().positive(),
          })
          .strict(),
        appointment: z.object({ own: z.number(), rival: z.number(), weight: nonNeg }).strict(),
        pardon: z.object({ own: z.number(), aversion: nonNeg, weight: nonNeg }).strict(),
      })
      .strict(),
    /** reservation = U_outside + riskPremium(trust, paranoia) +- time pressure (section 9). */
    reservation: z
      .object({
        outsideBase: z.number(),
        /** Times the party's Banzhaf index. */
        outsidePower: nonNeg,
        riskBase: nonNeg,
        riskParanoia: nonNeg,
        /** Parties with less power than seat share lower their reservation as the clock runs. */
        pressureWeak: nonNeg,
        /** Parties with more power than seat share raise it. */
        pressureStrong: nonNeg,
      })
      .strict(),
    ai: z
      .object({
        /** Counter = ideal + (offer - ideal) * concession * clock. */
        concession: z.number().min(0).max(1),
        /** Salience gap at which a party trades its low-weight issue for its high-weight one. */
        logrollGap: z.number().min(0).max(1),
        /** A strong party this far below its reservation stalls while rounds remain. */
        stallMargin: nonNeg,
      })
      .strict(),
    bluff: z
      .object({
        base: z.number().min(0).max(100),
        /** Reservation drop for a believed bluff (half on a partial). */
        effect: nonNeg,
        calledCredibility: nonNeg,
        /** Credibility lost with every other party at the table ("anyone who hears"). */
        calledSpread: nonNeg,
        /** Check modifier per point of credibility above or below 50. */
        credibilityScale: nonNeg,
      })
      .strict(),
    threat: z
      .object({
        base: z.number().min(0).max(100),
        effect: nonNeg,
        /** Trust a partner loses for being threatened, believed or not. */
        trustCost: nonNeg,
        failedCredibility: nonNeg,
      })
      .strict(),
    /** Utility per unit of sweetener value; money also costs that much capital. */
    sweetener: z.object({ post: nonNeg, money: nonNeg, favor: nonNeg, pardon: nonNeg }).strict(),
    /** Government policy position (what policy clauses are tested against). */
    policy: z
      .object({
        /** Share of the way policy moves toward an enacted bill's position. */
        enactShift: z.number().min(0).max(1),
      })
      .strict(),
    clauses: z
      .object({
        /** A policy clause holds while policy is within this of the promised position. */
        tolerance: z.number().min(0).max(200),
        /** Cycles the government has to deliver a promise before the test applies. */
        deadlineCycles: z.number().int().min(0),
        /** Policy clause severity = round(min + salience * (max - min)), 1..10. */
        severityMin: z.number().int().min(1).max(10),
        severityMax: z.number().int().min(1).max(10),
        portfolioSeverity: z.number().int().min(1).max(10),
        /** Clauses older than this many cycles that were kept retire (status expired). */
        lifetimeCycles: z.number().int().min(1),
      })
      .strict(),
    trust: z
      .object({
        /** Trust lost per point of severity of a breach (section 9: -severity * 3). */
        breachPerSeverity: nonNeg,
        /** Trust gained when a clause is delivered by its deadline. */
        kept: nonNeg,
        /** Trust every excluded partner loses when a secret clause leaks. */
        leakExcluded: nonNeg,
      })
      .strict(),
    ladder: z
      .object({
        /** Grievance (0..100) at which each rung is reached. */
        thresholds: z
          .object({
            privateComplaint: z.number().min(0).max(100),
            publicWarning: z.number().min(0).max(100),
            ultimatum: z.number().min(0).max(100),
            boycott: z.number().min(0).max(100),
            resignation: z.number().min(0).max(100),
            exit: z.number().min(0).max(100),
          })
          .strict(),
        grievancePerSeverity: nonNeg,
        /** Grievance from a leaked secret clause, for each excluded partner. */
        leakGrievance: nonNeg,
        decayPerCycle: nonNeg,
        /** Grievance removed by each successful calming verb on the party or its leader. */
        calmPerVerb: nonNeg,
        calmTags: z.array(z.string()),
        ultimatumCycles: z.number().int().min(1),
        /** A leader whose (vanity + ambition) / 2 reaches this skips a rung. */
        egoSkip: z.number().min(0).max(100),
        /** A leader with courage below this stalls at a public warning. */
        timidCourage: z.number().min(0).max(100),
        /** Grievance must fall this far below a rung before the partner steps down. */
        hysteresis: nonNeg,
      })
      .strict(),
    secrets: z
      .object({
        /** Leak chance per cycle = base + perParty * parties privy + perPressPoint * media freedom. */
        leakBase: z.number().min(0).max(1),
        leakPerParty: z.number().min(0).max(1),
        leakPerPressPoint: z.number().min(0).max(0.01),
      })
      .strict(),
    /** Section 9 adaptation hook (section 16): burned partners demand protection. */
    adaptation: z
      .object({
        /** Player breaches after which new partners demand exit clauses and money up front. */
        breaches: z.number().int().min(1),
        /** Reservation premium until money changes hands. */
        upfrontPremium: nonNeg,
        /** Exit clause: the partner leaves if its trust falls below this. */
        exitTrust: z.number().min(0).max(100),
      })
      .strict(),
    /** How the client shows coalition trust: band lower bounds, strings trust.band.<index>. */
    view: z.object({ trustBands: z.array(z.number().min(0).max(100)).min(2) }).strict(),
    /** Fragmentation (section 9): cohesion, splits, poaching, mergers, expulsions. */
    fragmentation: z
      .object({
        /** Cohesion recovers toward this, by `recovery` a cycle. */
        baseline: z.number().min(0).max(100),
        recovery: nonNeg,
        /** Ideology distance from government policy a governing party tolerates for free. */
        strainFree: z.number().min(0).max(200),
        /** Cohesion lost per point of distance beyond strainFree, each cycle. */
        policyStrain: nonNeg,
        /** Visible flags naming the party with these key prefixes count as scandals. */
        scandalKeys: z.array(z.string()),
        scandalHit: nonNeg,
        /** Members (not the leader) with ambition at or above this pull the party apart. */
        ambitiousAt: z.number().min(0).max(100),
        ambitionDrag: nonNeg,
        split: z
          .object({
            threshold: z.number().min(0).max(100),
            minSeats: z.number().int().min(2),
            chance: z.number().min(0).max(1),
            /** Share of the party's seats that leave, drawn in this range. */
            share: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
            /** The breakaway leans this much further out on the parent's strongest axis. */
            drift: nonNeg,
            /** No splits once this many parties exist (power indices stay exact). */
            maxParties: z.number().int().min(2).max(16),
            newCohesion: z.number().min(0).max(100),
            parentCohesionGain: nonNeg,
            /** Breakaway names: {name} is the parent's name, {n} a counter. */
            names: z.array(z.string()).min(1),
          })
          .strict(),
        poach: z
          .object({ victimTrust: nonNeg, victimCredibility: nonNeg, victimCohesion: nonNeg })
          .strict(),
        merge: z
          .object({
            distance: z.number().min(0).max(200),
            /** Only parties at or below this share of the chamber merge. */
            smallShare: z.number().min(0).max(1),
            chance: z.number().min(0).max(1),
          })
          .strict(),
        expel: z.object({ grudge: z.number() }).strict(),
      })
      .strict(),
  })
  .strict();
export type CoalitionDef = z.infer<typeof coalitionSchema>;

// ---------------------------------------------------------------------------------------------
// Lawmaking (section 10): the clause library and law tunables
// ---------------------------------------------------------------------------------------------

export const POLICY_AREAS = [
  'tax',
  'energy',
  'welfare',
  'labor',
  'health',
  'education',
  'security',
  'rights',
  'finance',
  'trade',
  'agriculture',
  'housing',
  'governance',
  'defense',
] as const;

/**
 * One time-phased effect of an enacted clause (section 10, long tail). `delta` is an arithmetic
 * expression over the clause's parameters (numbers, + - * /, parentheses). Metrics:
 * econ.<x>, society.<x>, security.<x> (one-shot deltas); econ.deficit (also moves the spending
 * lever, so it lasts); policy.<lever> and sector.<id>.<subsidy|tax> (persistent while the law
 * stands); society.regions.<rural|urban|all>.<unrest|separatism>.
 */
export const effectCurveSchema = z
  .object({
    at: z.number().int().min(0),
    metric: z.string().optional(),
    delta: z.string().optional(),
    /** Scale an approval effect by this bloc group's share of the electorate. */
    bloc: z.enum(['rural', 'urban']).optional(),
    /** Simulated but never previewed. */
    hidden: z.boolean().default(false),
    plantFlag: z
      .object({
        key: z.string(),
        strength: z.number().min(0).max(1),
        visible: z.boolean(),
      })
      .strict()
      .optional(),
    chance: z.number().min(0).max(1).optional(),
    /** Section 15 scenario to start (wired in M6; until then it plants a request flag). */
    startScenario: z.string().optional(),
    /** Condition language (section 6): the effect applies only if it holds. */
    requires: z.string().optional(),
    if: z.string().optional(),
  })
  .strict();
export type EffectCurveDef = z.infer<typeof effectCurveSchema>;

export const clauseDefSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    /** D-121: still loads and resolves in a save that holds it, but is never offered or started. */
    deprecated: z.boolean().optional(),
    area: z.enum(POLICY_AREAS),
    label: z.string(),
    params: z
      .array(
        z
          .object({
            name: z.string().regex(/^[a-zA-Z]+$/),
            min: z.number(),
            max: z.number(),
            step: z.number().positive(),
            default: z.number(),
          })
          .strict(),
      )
      .default([]),
    /** rights, federalism, retroactivity, delegation raise constitutional risk. */
    tags: z.array(z.string()),
    ideology: ideologySchema,
    winners: z.array(z.string()),
    losers: z.array(z.string()),
    enforcement: z
      .object({
        /** Spending lever cost (percent of GDP) at standard enforcement. */
        cost: z.number().min(0),
        /** Baseline compliance 0..1 of the people the clause regulates. */
        compliance: z.number().min(0).max(1),
      })
      .strict(),
    loopholes: z.array(z.object({ id: z.string(), label: z.string() }).strict()).default([]),
    constitutionalRisk: z.number().min(0).max(100),
    effects: z.array(effectCurveSchema).min(1),
  })
  .strict();
export type ClauseDef = z.infer<typeof clauseDefSchema>;

export const lawSchema = z
  .object({
    fidelity: z
      .object({
        /** Reference levels: at these, a factor counts as 1 (an ordinary bureaucracy). */
        referenceCompliance: z.number().positive(),
        referenceCapacity: z.number().positive(),
        referenceCompetence: z.number().positive(),
        /** corruptionLeak = society.corruption / 100 * this. */
        corruptionWeight: z.number().min(0).max(1),
        /** lobbyDrag = mean lobby power of losing sectors / 100 * this. */
        lobbyWeight: z.number().min(0).max(1),
        enforcementBoost: z
          .object({ lenient: z.number(), standard: z.number(), strict: z.number() })
          .strict(),
        /** Enforcement cost multiplier by level. */
        enforcementCost: z
          .object({ lenient: z.number(), standard: z.number(), strict: z.number() })
          .strict(),
        /** A minister with honesty below this overstates fidelity in reports. */
        honestyBelow: z.number().min(0).max(100),
        /** Largest overstatement (fidelity points) by the least honest minister. */
        maxOverstate: z.number().min(0).max(1),
      })
      .strict(),
    review: z
      .object({
        /** Bills below this constitutional risk are not reviewed, by review strength. */
        minRisk: z.object({ strong: z.number(), weak: z.number() }).strict(),
        /** The court's ideology for the ideology gap term (until courts have members). */
        courtIdeology: ideologySchema,
        gapWeight: z.number().min(0),
        packedBonus: z.number().min(0).max(1),
        /** Chance a ruling against a multi-clause bill narrows it instead of striking it. */
        narrowShare: z.number().min(0).max(1),
        /** Risk added per distinct risky tag (rights, federalism, retroactivity, delegation). */
        riskyTags: z.array(z.string()),
        perRiskyTag: z.number().min(0),
        /** M10 slice 6c: a struck law plants `court_struck` (read by constitutional_crisis). */
        struckFlag: z.object({ strength: unit0, halfLife: z.number().positive() }).strict(),
      })
      .strict(),
    /** Killed bills stay visible (and re-introducible after this cycle) for this long. */
    killedRetention: z.number().int().min(1),
    /** The most clauses one bill may carry. */
    maxClauses: z.number().int().min(1),
    /** Party lines on bills: support below, oppose above this ideology distance (was M3 code). */
    bill: z
      .object({ supportDistance: z.number().min(0), opposeDistance: z.number().min(0) })
      .strict(),
    amendments: z
      .object({
        max: z.number().int().min(0),
        /** Softening moves each parameter this share of the way back toward its minimum. */
        softenShare: z.number().min(0).max(1),
        porkCorruption: z.number().min(0).max(100),
        carveCorruption: z.number().min(0).max(100),
        pillAmbition: z.number().min(0).max(100),
        sunsetSalience: z.number().min(0).max(100),
        sunsetCycles: z.number().int().min(1),
        /** Spending lever per accepted pork rider, at enactment. */
        porkSpending: z.number().min(0),
        /** Corruption perception per accepted pork rider or carve-out. */
        corruptionPerception: z.number().min(0),
        /** Fidelity each exemption costs its clause. */
        carveFidelity: z.number().min(0).max(1),
        /** Constitutional risk a poison pill adds. */
        pillRisk: z.number().min(0).max(100),
        /** Whip leverage the amender's party gives for an accepted amendment. */
        leverage: z.number(),
        /** Ladder grievance when a partner's amendment is rejected (consultation not honoured). */
        rejectGrievance: z.number().min(0),
        /** Memory magnitude of an amender whose poison pill is refused. */
        rejectGrudge: z.number(),
      })
      .strict(),
    budget: z
      .object({
        /** A new budget is introduced every this many cycles (one year). */
        everyCycles: z.number().int().min(1),
        title: z.string(),
        /** Office id (without the prefix) whose holder forecasts revenue. */
        financeOffice: z.string(),
        /** A finance minister below this honesty forecasts optimistically, up to maxOptimism. */
        honestyBelow: z.number().min(0).max(100),
        maxOptimism: z.number().min(0).max(1),
        /** Economic-axis lean per point of extra spending, transfers, or tax. */
        lean: z.number().min(0),
        /** A failed budget: rollover (last year's levels), shutdown, or the government falls. */
        fallback: z.enum(['rollover', 'shutdown', 'fall']),
        failedApproval: z.number(),
        shutdownCut: z.number().min(0),
        shutdownApproval: z.number(),
      })
      .strict(),
    /** M10 slice 6b: executive orders (a presidential decree without emergency powers). */
    executiveOrders: z
      .object({ duration: z.number().int().min(1), slide: pos0, trustCost: pos0 })
      .strict(),
    decrees: z
      .object({
        /** Slippery-slope tracker (player.slide) per decree. */
        slide: z.number().min(0),
        trustCost: z.number().min(0),
        flagStrength: z.number().min(0).max(1),
      })
      .strict(),
    /** Title prefix of a repeal bill. */
    repealTitle: z.string(),
    /** Repealing a law with at least this public support is noticed. */
    repealPopular: z.number().min(-1).max(1),
    speeches: z
      .object({
        attention: z.number().int().min(0),
        base: z
          .object({
            technical: z.number(),
            emotional: z.number(),
            partisan: z.number(),
            conciliatory: z.number(),
          })
          .strict(),
        /** Public support (-1..1) a successful speech wins, by tone. */
        support: z
          .object({
            technical: z.number(),
            emotional: z.number(),
            partisan: z.number(),
            conciliatory: z.number(),
          })
          .strict(),
        salience: z
          .object({
            technical: z.number(),
            emotional: z.number(),
            partisan: z.number(),
            conciliatory: z.number(),
          })
          .strict(),
        /** A failed speech loses this share of what success would have won. */
        backfire: z.number().min(0),
        /** Check modifier per point of approval above or below 50. */
        approvalScale: z.number().min(0),
        partisanCohesion: z.number().min(0),
        conciliatoryLeverage: z.number(),
        opposition: z.object({ base: z.number(), support: z.number() }).strict(),
      })
      .strict(),
  })
  .strict();
export type LawDef = z.infer<typeof lawSchema>;

// Bill templates (section 9: the draft screen lets the player "pick a template or start empty";
// section 19 inventory). Pre-made starting points: a title, clauses with their parameters, and
// an optional sunset. The player can change everything before drafting (M11 slice 4b, D-128).
export const billTemplateSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    labelKey: z.string(),
    clauses: z
      .array(
        z
          .object({
            def: z.string(),
            params: z.record(z.number()).default({}),
            enforcementLevel: z.enum(['lenient', 'standard', 'strict']).default('standard'),
          })
          .strict(),
      )
      .min(1),
    /** Cycles until the law lapses; none means it stands until repealed. */
    sunsetCycles: z.number().int().min(1).optional(),
  })
  .strict();
export type BillTemplateDef = z.infer<typeof billTemplateSchema>;

/**
 * M11 slice 5 (D-132): a scenario pack (Y12). Familiar pressures under fictional names, built only
 * from systems the game already has: a nation template and constitution, crises already running
 * at the start, planted flags, nudged starting numbers, and reweighted events. Mutators, Chronicle
 * voices and per-pack endings are expansion features (section 23) and wait.
 */
export const scenarioPackSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    labelKey: z.string(),
    descKey: z.string(),
    nation: z.string(),
    /** A constitution preset, or null for the nation's own. */
    constitution: z.string().nullable().default(null),
    start: z
      .object({
        /** Scenarios already running on the first day (cast like the Day 50 tier's crises). */
        scenarios: z.array(z.string()).default([]),
        flags: z
          .array(
            z
              .object({
                key: z.string(),
                strength: z.number().min(0).max(1),
                visible: z.boolean().default(false),
              })
              .strict(),
          )
          .default([]),
        /** Starting numbers moved from what the template drew (clamped to their ranges). */
        metrics: z.array(z.object({ path: z.string(), delta: z.number() }).strict()).default([]),
      })
      .strict()
      .default({}),
    /** Event weight multipliers for this pack (template id to factor). */
    eventWeights: z.record(z.string(), z.number().positive()).default({}),
  })
  .strict();
export type ScenarioPackDef = z.infer<typeof scenarioPackSchema>;

// ---------------------------------------------------------------------------------------------
// The Butterfly System (section 15): event templates and sprout rules
// ---------------------------------------------------------------------------------------------

export const EVENT_DOMAINS = [
  'economy',
  'security',
  'politics',
  'society',
  'foreign',
  'media',
] as const;

/** One-shot metric change (econ.*, society.*, security.*), clamped to the economy ranges. */
const metricDeltaSchema = z
  .object({ path: z.string().regex(/^(econ|society|security)\.[a-zA-Z]+$/), delta: z.number() })
  .strict();
const flagPlantSchema = z
  .object({
    key: z.string(),
    strength: z.number().min(0).max(1),
    visible: z.boolean(),
    halfLife: z.number().positive().nullable().default(8),
  })
  .strict();
/**
 * M10 slice 6c (D-120): move a number on a scenario role's entity, or on the courts or the
 * player. `ref` is a role in braces (a region, nation, outlet, or actor), `courts`, or
 * `player`; the field must be one the kind allows (see ENTITY_FIELDS). Values clamp to 0..100
 * (an outlet's 0..1 fields to 0..1);
 * `courts.packed` turns on with a positive delta and off with a negative one.
 */
export const ENTITY_FIELDS = {
  region: ['separatism', 'unrest'],
  nation: ['border', 'tension', 'trust'],
  outlet: ['independence', 'credibility'],
  actor: ['ambition', 'loyalty', 'foreignInfluence'],
  courts: ['independence', 'packed'],
  player: ['slide'],
} as const;
const entityFieldNames = [...new Set(Object.values(ENTITY_FIELDS).flat())] as [string, ...string[]];
const entityDeltaSchema = z
  .object({ ref: z.string(), field: z.enum(entityFieldNames), delta: z.number() })
  .strict();
const templateEffectSchema = z.union([
  z.object({ metric: metricDeltaSchema }).strict(),
  z.object({ plantFlag: flagPlantSchema }).strict(),
  z.object({ entity: entityDeltaSchema }).strict(),
]);

/**
 * An event template: what happens when a sprout emits it or the systemic generator draws it.
 * `warning` templates are telegraph artifacts (rumors, report anomalies, advisor slips).
 */
export const eventTemplateSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    /** D-121: still loads and resolves in a save that holds it, but is never offered or started. */
    deprecated: z.boolean().optional(),
    domain: z.enum(EVENT_DOMAINS),
    severity: z.enum(['low', 'medium', 'high']),
    labelKey: z.string(),
    warning: z.boolean().default(false),
    effects: z.array(templateEffectSchema).default([]),
    /** M8: how the story reads for the government when its effects do not say (-1..1). */
    valence: z.number().min(-1).max(1).optional(),
    /** Systemic generator (section 15): drawn from the state, not a script (M6 slice 3). */
    generator: z
      .object({
        weight: z.number().min(0),
        requires: z.string().optional(),
        /** Weight multipliers: factor applies when the condition holds. */
        multipliers: z
          .array(z.object({ when: z.string(), factor: z.number().min(0) }).strict())
          .default([]),
        /** An interrupt event opens a decision (section 3). */
        interrupt: z
          .object({
            promptKey: z.string(),
            options: z
              .array(
                z
                  .object({
                    id: z.string().regex(/^[a-z_]+$/),
                    labelKey: z.string(),
                    irreversible: z.boolean().default(false),
                    effects: z.array(templateEffectSchema).default([]),
                  })
                  .strict(),
              )
              .min(2),
          })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type EventTemplateDef = z.infer<typeof eventTemplateSchema>;

/** A sprout condition. `{var}` segments in flag keys bind variables used by later conditions. */
const sproutCondSchema = z.union([
  z
    .object({
      flag: z
        .object({ key: z.string(), minStrength: z.number().min(0).max(1).default(0.05) })
        .strict(),
    })
    .strict(),
  z
    .object({
      actor: z
        .object({
          id: z.string(),
          trait: z.string(),
          gte: z.number().optional(),
          lte: z.number().optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      metric: z
        .object({ path: z.string(), gte: z.number().optional(), lte: z.number().optional() })
        .strict(),
    })
    .strict(),
  z
    .object({
      scenario: z
        .object({
          id: z.string(),
          state: z.array(z.string()).optional(),
          involves: z.string().optional(),
        })
        .strict(),
    })
    .strict(),
  /** Any condition in the section 6 language (`society.unrest > 50 and ...`). */
  z.object({ condition: z.string() }).strict(),
]);

const chanceModifierSchema = z.union([
  /** Adds perStrength x the flag's strength. */
  z.object({ flag: z.string(), perStrength: z.number() }).strict(),
  /** Adds `add` when the metric is past the bound. */
  z
    .object({
      metric: z.string(),
      gt: z.number().optional(),
      lt: z.number().optional(),
      add: z.number(),
    })
    .strict(),
  /** Adds per x (trait - pivot) / 100 for a bound actor. */
  z.object({ actor: z.string(), trait: z.string(), pivot: z.number(), per: z.number() }).strict(),
]);

const sproutEmitSchema = z.union([
  z.object({ event: z.string(), subject: z.string().optional() }).strict(),
  z.object({ plantFlag: flagPlantSchema }).strict(),
  z.object({ metric: metricDeltaSchema }).strict(),
  z
    .object({
      startScenario: z
        .object({ id: z.string(), roles: z.record(z.string(), z.string()).default({}) })
        .strict(),
    })
    .strict(),
]);

export const sproutSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    when: z.object({ all: z.array(sproutCondSchema).min(1) }).strict(),
    chance: z
      .object({
        base: z.number().min(0).max(1),
        modifiers: z.array(chanceModifierSchema).default([]),
      })
      .strict(),
    delay: z
      .object({ min: z.number().int().min(0), max: z.number().int().min(0) })
      .strict()
      .default({ min: 0, max: 0 }),
    emit: z.array(sproutEmitSchema).min(1),
    /** Cycles before the same rule may fire again for the same bindings. */
    cooldown: z.number().int().min(0),
  })
  .strict();
export type SproutDef = z.infer<typeof sproutSchema>;

/** Scenario chance: a base plus condition-gated additions (conditions see role names). */
const scenarioChanceSchema = z
  .object({
    base: z.number().min(0).max(1),
    modifiers: z.array(z.object({ when: z.string(), add: z.number() }).strict()).default([]),
  })
  .strict();

/** How a role is cast when a scenario starts without one given. */
const roleSelectorSchema = z
  .object({
    /** M10 slice 6c: also a region, a foreign nation, or a press outlet (picked from all). */
    kind: z.enum(['actor', 'party', 'region', 'nation', 'outlet']),
    /** M10 slice 3b: `ownParty` is the player's party (a party role) or its members (an actor role). */
    from: z.enum([
      'commanders',
      'cabinet',
      'partyLeaders',
      'opposition',
      'partners',
      'ownParty',
      /** M10 slice 6c: any living domestic actor (no foreign leaders), never you. */
      'domestic',
      'any',
    ]),
    /** Pick the highest of this actor trait (or party field), or the lowest with `lowest`. */
    by: z.string(),
    lowest: z.boolean().default(false),
    /** Never the same actor or party as these roles. */
    notRoles: z.array(z.string()).default([]),
  })
  .strict();

/**
 * M10: code hooks a scenario state can run each step: the coup's plot and its execution, the
 * mass uprising (slice 3b), and the leadership spill (slice 3b).
 */
export const SCENARIO_ENGINES = ['coupPlot', 'coupExecution', 'uprising', 'spill'] as const;
/** How a run can end through a scenario. */
export const SCENARIO_GAME_OVERS = [
  'coup',
  'removed',
  'uprising',
  'spill',
  /** M10 slice 6c: your deputy took the government (shadow cabinet). */
  'usurped',
  'other',
] as const;
const scenarioStateSchema = z
  .object({
    onEnter: z.array(templateEffectSchema).default([]),
    /**
     * M10: a warning artifact sent on entering this state (section 12: each transition of the
     * coup emits one). A `warning` template counts for the telegraph rule.
     */
    herald: z.string().optional(),
    /** M10: a code hook run each step before tripwires; an execution hook picks the next state. */
    engine: z.enum(SCENARIO_ENGINES).optional(),
    /** Once entered, it cannot be undone; the telegraph rule guards the way in. */
    irreversible: z.boolean().default(false),
    /** Warning artifacts: each rolls its chance every cycle in this state. */
    tripwires: z
      .array(
        z
          .object({
            event: z.string(),
            chance: z.number().min(0).max(1),
            subject: z.string().optional(),
          })
          .strict(),
      )
      .default([]),
    transitions: z
      .array(
        z
          .object({
            to: z.string(),
            when: z.string().default('true'),
            chance: scenarioChanceSchema,
            /** Cycles the scenario must spend in this state first. */
            minCycles: z.number().int().min(0).default(0),
          })
          .strict(),
      )
      .default([]),
    /** Player outs: a successful verb from this list on the role moves the scenario. */
    outs: z
      .array(
        z
          .object({
            verbs: z.array(z.string()).min(1),
            role: z.string(),
            to: z.string(),
          })
          .strict(),
      )
      .default([]),
    /** Terminal state: the scenario ends here (and may end the run). */
    outcome: z
      .object({
        id: z.string(),
        event: z.string().optional(),
        gameOver: z.enum(SCENARIO_GAME_OVERS).optional(),
        /** A coalition partner role leaves the government. */
        partnerExits: z.string().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const scenarioDefSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    /** D-121: still loads and resolves in a save that holds it, but is never offered or started. */
    deprecated: z.boolean().optional(),
    labelKey: z.string(),
    /** Coups, bank runs, wars: the telegraph rule and the tripwire lint apply. */
    catastrophic: z.boolean(),
    roles: z.record(z.string(), roleSelectorSchema).default({}),
    start: z.string(),
    /** Starts on its own when this holds and the chance roll succeeds (else only on request). */
    trigger: z
      .object({ when: z.string(), chance: scenarioChanceSchema, cooldown: z.number().int().min(0) })
      .strict()
      .optional(),
    states: z.record(z.string(), scenarioStateSchema),
  })
  .strict();
export type ScenarioDef = z.infer<typeof scenarioDefSchema>;

/** Butterfly-system tunables. */
export const butterflySchema = z
  .object({
    /** The post-mortem builder (section 15, data for the M8 screen). */
    postMortem: z
      .object({
        /** Pivotal choices listed. */
        top: z.number().int().min(1),
        /** Alternatives shown when no scenario ran (verb ids). */
        fallbackAlternatives: z.array(z.string()).min(1),
        // ---- M9 (section 17): the full Post-Mortem ----
        /** Habits listed: true axes at least this far from neutral. */
        habitMin: z.number().min(0).max(100),
        /** Observers listed per habit: their confidence at least this, most confident first. */
        learnedMinConfidence: z.number().min(0).max(1),
        learnedPerHabit: z.number().int().min(1),
        /** Hidden goals revealed at most, and timeline entries kept. */
        secretGoals: z.number().int().min(0),
        timeline: z.number().int().min(1),
      })
      .strict(),
    /** The systemic event generator (section 15). */
    generator: z
      .object({
        /** Events per Briefing = clamp(min + floor(volatility / perVolatility), min, max). */
        minEvents: z.number().int().min(0),
        maxEvents: z.number().int().min(1),
        perVolatility: z.number().positive(),
        /** Weight multiplier for the rest of a domain once one of its events is drawn. */
        diversityPenalty: z.number().min(0).max(1),
        /** High-severity events open at once, at most. */
        maxOpenHigh: z.number().int().min(0),
        /** Cycles an event stays open (counts toward the pileup limit). */
        openCycles: z.number().int().min(1),
      })
      .strict(),
    scenarios: z
      .object({
        /** Running scenarios at most (new starts wait). */
        maxActive: z.number().int().min(1),
        /** Ended scenarios kept in state for the post-mortem. */
        keepEnded: z.number().int().min(0),
        /** Cycles of true transition chances kept per scenario (M9 post-mortem). */
        oddsKeep: z.number().int().min(0),
      })
      .strict(),
    sprouts: z
      .object({
        /** Most variable bindings considered per rule per cycle (bounds the work). */
        maxBindings: z.number().int().min(1),
        /** Fired-sprout records kept for the post-mortem. */
        historySize: z.number().int().min(1),
      })
      .strict(),
  })
  .strict();
export type ButterflyDef = z.infer<typeof butterflySchema>;

// ---------------------------------------------------------------------------------------------
// Information warfare (section 14, M8)
// ---------------------------------------------------------------------------------------------

/** Claims a report can make; each topic has a truth reader in core/src/info. */
export const INTEL_TOPICS = ['plot', 'defection', 'coup', 'bankStress', 'secret'] as const;
/** Who a topic can be about. */
export const INTEL_SUBJECTS = ['officeHolders', 'partners', 'nation'] as const;

const rangeSchema = z.tuple([z.number(), z.number()]);

export const infoSchema = z
  .object({
    observation: z
      .object({
        /** Cycles without a refresh before a level drops one step (never below its start). */
        dropAfter: z.number().int().min(1),
      })
      .strict(),
    sources: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z_]+$/),
            kind: z.enum([
              'spy',
              'ministry',
              'journalist',
              'advisor',
              'foreignAgency',
              'publicData',
            ]),
            labelKey: z.string(),
            /** Sources in one group share an upstream: not corroboration (circular reporting). */
            group: z.string(),
            /** True reliability is drawn from this range per run (hidden from the player). */
            reliability: rangeSchema,
            /** Chance per run that a rival owns this source and can plant reports through it. */
            compromiseChance: z.number().min(0).max(1),
            /** Relative chance this source files a given report. */
            weight: z.number().positive(),
          })
          .strict(),
      )
      .min(2),
    reports: z
      .object({
        /** Reports filed per Briefing. */
        perBriefing: z
          .object({ min: z.number().int().min(0), max: z.number().int().min(1) })
          .strict(),
        /** Cycles a report counts toward a belief. */
        ttl: z.number().int().min(1),
        /** Chance a report is about a claim that currently holds, when one exists. */
        truthBias: z.number().min(0).max(1),
        /** Prior belief that a claim holds, before any report. */
        prior: z.number().gt(0).lt(1),
        /** Weight a later report from the same independence group loses (section 14). */
        overlap: z.number().min(0).max(1),
        /** Chance a compromised source plants a false report instead of filing an honest one. */
        plantChance: z.number().min(0).max(1),
        /** Stated confidence = reliability +/- this much (sources oversell or undersell). */
        statedSpread: z.number().min(0).max(1),
        /** Reports kept in state. */
        keep: z.number().int().min(1),
      })
      .strict(),
    topics: z
      .array(
        z
          .object({
            id: z.enum(INTEL_TOPICS),
            subjects: z.enum(INTEL_SUBJECTS),
            labelKey: z.string(),
            /** Planted reports use this topic (a false "yes" aimed at an overreaction). */
            plantable: z.boolean(),
            /** The claim holds while this scenario runs (coup, bankStress). */
            scenario: z.string().optional(),
            /** ...or while this flag is planted. */
            flag: z.string().optional(),
          })
          .strict(),
      )
      .min(1),
    verification: z
      .object({
        attention: z.number().int().min(0),
        /** The player's starting estimate of every source's reliability. */
        estimateStart: z.number().min(0).max(1),
        /** How far one cross-check moves the estimate. */
        estimateStep: z.number().min(0).max(1),
      })
      .strict(),
    /** Rumors (section 14): SIR-style spread, drift, self-fulfilling rules, player responses. */
    rumors: z
      .object({
        /** reach' = reach + beta * contacts * credibility * reach * (1 - reach) - fade. */
        beta: z.number().min(0),
        /** fade = gamma * (1 + denials) + ageFade * age (cycles since the rumor was born). */
        gamma: z.number().min(0),
        ageFade: z.number().min(0),
        contacts: z.number().min(0),
        /** How believable a rumor is by its truth (the public cannot see truth, but it shows). */
        credibility: z
          .object({ true: z.number(), partial: z.number(), false: z.number() })
          .strict(),
        /** Rumors below this strength die out. */
        floor: z.number().min(0).max(1),
        keep: z.number().int().min(1),
        /** Chance per cycle a rumor about a person drifts to someone close to them. */
        mutationChance: z.number().min(0).max(1),
        /** Denials lose this share of their weight each cycle. */
        denialFade: z.number().min(0).max(1),
        /** Rumors the world starts on its own when a condition holds (rolled at Briefing). */
        seeds: z
          .array(
            z
              .object({
                topic: z.string(),
                when: z.string(),
                chance: z.number().min(0).max(1),
                strength: z.number().min(0).max(1),
                /** Intel topic whose truth decides whether the rumor is true. */
                claim: z.enum(INTEL_TOPICS),
              })
              .strict(),
          )
          .default([]),
        /** A rumor that crosses `threshold` may make itself true (rolled once). */
        selfFulfilling: z
          .array(
            z
              .object({
                id: z.string(),
                topic: z.string(),
                threshold: z.number().min(0).max(1),
                chance: z.number().min(0).max(1),
                scenario: z.string(),
              })
              .strict(),
          )
          .default([]),
        responses: z
          .object({
            deny: z
              .object({
                attention: z.number().int().min(0),
                drop: z.number().min(0).max(1),
                /** Denying a true rumor feeds it this much and plants `caught_denying`. */
                backfire: z.number().min(0).max(1),
              })
              .strict(),
            counter: z
              .object({
                attention: z.number().int().min(0),
                elite: z.number().min(0),
                drop: z.number().min(0).max(1),
                decoyTopic: z.string(),
                decoyStrength: z.number().min(0).max(1),
              })
              .strict(),
            investigate: z
              .object({ attention: z.number().int().min(0), observationGain: z.number().int() })
              .strict(),
            leakTruth: z
              .object({
                attention: z.number().int().min(0),
                public: z.number().min(0),
                /** A false rumor loses this much when the evidence comes out... */
                dropIfFalse: z.number().min(0).max(1),
                /** ...and a true one gains this much (you just confirmed it). */
                gainIfTrue: z.number().min(0).max(1),
              })
              .strict(),
          })
          .strict(),
      })
      .strict(),
    /** Secrets and leaks (section 14). */
    leaks: z
      .object({
        /** leakChance = base + grudge + price + streak + press + age - loyalty - fear (per holder). */
        base: z.number().min(0),
        grudge: z.number().min(0),
        price: z.number().min(0),
        streak: z.number().min(0),
        press: z.number().min(0),
        loyalty: z.number().min(0),
        fear: z.number().min(0),
        /** Leak pressure added per cycle a secret is held (holding too long risks a leak). */
        agePressure: z.number().min(0),
        /** A secret's force fades with age, never below the floor. */
        forceFade: z.number().min(0),
        forceFloor: z.number().min(0).max(1),
        /** Evidence (0..100) at or above which a leak is a scandal, below it a rumor. */
        scandalEvidence: z.number().min(0).max(100),
        maxPerCycle: z.number().int().min(0),
        streakWindow: z.number().int().min(1),
        scandalTemplate: z.string(),
        rumorTopic: z.string(),
      })
      .strict(),
    handling: z
      .object({
        /** Release a controlled version first: less damage, a softer story. */
        preempt: z
          .object({
            attention: z.number().int().min(0),
            damageFactor: z.number().min(0).max(1),
            template: z.string(),
          })
          .strict(),
        /** Bury it: leaks are held down for a while; if it surfaces anyway it is a cover-up. */
        bury: z
          .object({
            attention: z.number().int().min(0),
            elite: z.number().min(0),
            cycles: z.number().int().min(1),
            /** Leak chance is multiplied by this while buried. */
            hold: z.number().min(0).max(1),
            /** Impact multiplier on a buried story that surfaces (Y5 cover_up). */
            coverUp: z.number().min(1),
            /** Every outlet's access to you drops this much when a burial is exposed. */
            pressAccess: z.number(),
          })
          .strict(),
        /** Discredit the source of a fresh leak: cools the story unless the evidence is strong. */
        discredit: z
          .object({
            attention: z.number().int().min(0),
            elite: z.number().min(0),
            heatCut: z.number().min(0).max(1),
            backfireEvidence: z.number().min(0).max(100),
          })
          .strict(),
      })
      .strict(),
    /** The Lab Notebook, Hypothesis Board, and Field Manual (section 1A, M8). */
    knowledge: z
      .object({
        /** Notebook entries kept per run. */
        notebookKeep: z.number().int().min(1),
        /** Hypotheses pinned at once. */
        maxPinned: z.number().int().min(1),
        /** Consistent observations needed before the player may confirm a hypothesis. */
        confirmAfter: z.number().int().min(1),
        /** Observation level at which an actor's type counts as known in the notebook. */
        archetypeLevel: z.number().int().min(0).max(4),
      })
      .strict(),
    /** Your own leaks are traced against your poker face (section 14, for the M9 dossier). */
    attribution: z.object({ traceBase: z.number().min(0).max(1) }).strict(),
    overreaction: z
      .object({
        /** Verbs that count as acting against a report's subject. */
        verbs: z.array(z.string()).min(1),
        /** Cycles after a planted report during which acting on it counts. */
        window: z.number().int().min(1),
        strength: z.number().min(0).max(1),
        halfLife: z.number().int().min(1),
      })
      .strict(),
  })
  .strict();
export type InfoDef = z.infer<typeof infoSchema>;

/** The press (section 14) and the news-cycle attention economy (Y5). */
export const pressSchema = z
  .object({
    outlets: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z_]+$/),
            labelKey: z.string(),
            /** independent, state, or a faction kind (`faction:oligarchs`). */
            owner: z.string().regex(/^(independent|state|faction:[a-z_]+)$/),
            ideology: ideologySchema,
            /** Share of readers, 0..1. */
            circulation: z.number().min(0).max(1),
            independence: z.number().min(0).max(1),
            credibility: z.number().min(0).max(1),
            /** Starting access to the government, 0..1. */
            access: z.number().min(0).max(1),
            /** Standing slant per event domain, -1..1 (negative is harder on the government). */
            frameBias: z.record(z.string(), z.number().min(-1).max(1)).default({}),
          })
          .strict(),
      )
      .min(3)
      .max(6),
    attention: z
      .object({
        /** Heat half-life in cycles, by event domain. */
        halfLife: z.record(z.string(), z.number().positive()),
        /** share = heat^gamma / sum(heat^gamma). */
        gamma: z.number().positive(),
        /** impact = base * min(1, k * share * novelty). */
        k: z.number().positive(),
        /** Heat a story starts with, by severity. */
        injectBySeverity: z
          .object({ low: z.number(), medium: z.number(), high: z.number() })
          .strict(),
        /** Approval points a story moves at full share and unanimous tone, by severity. */
        impactBySeverity: z
          .object({ low: z.number(), medium: z.number(), high: z.number() })
          .strict(),
        /** Each earlier story on the same topic and subject in the window multiplies novelty. */
        repeatNovelty: z.number().min(0).max(1),
        noveltyWindow: z.number().int().min(1),
        /** Stories below this heat drop off the agenda. */
        floorHeat: z.number().min(0),
        keep: z.number().int().min(1),
        /** "Front page crowding" bands for the coarse meter (total heat thresholds). */
        crowdingBands: z.array(z.number()).min(1),
      })
      .strict(),
    framing: z
      .object({
        /** tone = fact * valence + owner + fit + access + frameBias - neglect, clamped to -1..1. */
        factWeight: z.number(),
        ownerWeight: z.number(),
        fitWeight: z.number(),
        accessWeight: z.number(),
        /** Valence of a story: weighted metric effects of its template (positive helps you). */
        valence: z.record(z.string(), z.number()),
        /** Cycles without any press action before outlets fill the silence themselves. */
        neglectCycles: z.number().int().min(1),
        neglectPenalty: z.number().min(0).max(1),
        /** A bloc's framed mood fades by this share each cycle. */
        moodFade: z.number().min(0).max(1),
      })
      .strict(),
    frontPage: z
      .object({
        /** Stories per page (lead plus subs). */
        stories: z.number().int().min(1),
        /** Every Aftermath one headline is spun or misreported. */
        spinTone: z.number().min(0).max(2),
        /** The spin hint shows when the owner faction is known at this level... */
        hintLevel: z.number().int().min(0).max(4),
        /** ...or when your access to the outlet is at least this. */
        hintAccess: z.number().min(0).max(1),
        /** Front pages kept. */
        keep: z.number().int().min(1),
      })
      .strict(),
    actions: z
      .object({
        grantAccess: z.object({ attention: z.number().int(), delta: z.number() }).strict(),
        denyAccess: z.object({ attention: z.number().int(), delta: z.number() }).strict(),
        exclusive: z
          .object({ attention: z.number().int(), delta: z.number(), others: z.number() })
          .strict(),
        threaten: z
          .object({
            attention: z.number().int(),
            elite: z.number(),
            /** Pressure pushes a pliant outlet's tone your way for a while... */
            pressure: z.number(),
            pressureFade: z.number().min(0).max(1),
            /** ...but an independent one (above this) turns on you instead. */
            defiantAbove: z.number().min(0).max(1),
            mediaFreedom: z.number(),
          })
          .strict(),
        regulate: z
          .object({
            attention: z.number().int(),
            elite: z.number(),
            mediaFreedom: z.number(),
            independence: z.number(),
            foreignTrust: z.number(),
          })
          .strict(),
        pressConference: z.object({ attention: z.number().int(), template: z.string() }).strict(),
      })
      .strict(),
  })
  .strict();
export type PressDef = z.infer<typeof pressSchema>;

// ---------------------------------------------------------------------------------------------
// The Shadow Dossier (section 16, M9)
// ---------------------------------------------------------------------------------------------

export const AXIS_IDS = [
  'dirty',
  'promise',
  'risk',
  'spending',
  'force',
  'delegation',
  'speed',
  'allyLoyalty',
  'centralization',
  'predictability',
] as const;

export const dossierSchema = z
  .object({
    /** Verb signals are small integers; one unit is this many axis points (-100..100). */
    signalScale: z.number().positive(),
    learning: z
      .object({
        /** Base learning rate alpha before the adaptation dial and the observer's wits. */
        alpha: z.number().min(0).max(1),
        /** alpha shrinks as confidence grows: alpha * (1 - damp * confidence). */
        confidenceDamp: z.number().min(0).max(1),
        /** Confidence gained per witnessed act at full clarity (c0). */
        confidenceGain: z.number().min(0).max(1),
        /** Archetypes that learn faster or slower (multiplier on alpha). */
        archetype: z.record(z.string(), z.number().positive()).default({}),
        /** alpha * (1 + competence * (competence/100 - 0.5)) for actors. */
        competence: z.number().min(0),
        /** Institutional memory: a witness's party and faction learn at this share of its clarity. */
        institutional: z.number().min(0).max(1),
      })
      .strict(),
    /** Clarity by how an act was witnessed (section 16). */
    clarity: z.object({ attributed: z.number(), rumor: z.number(), unseen: z.number() }).strict(),
    /** Views drift toward 0 and lose confidence with this half-life in cycles. */
    decayHalfLife: z.number().positive(),
    /** The adaptation setting scales learning and counters (section 16 dial). */
    dial: z
      .object({
        Naive: z.number().min(0),
        Observant: z.number().min(0),
        Ruthless: z.number().min(0),
        Paranoid: z.number().min(0),
      })
      .strict(),
    sequence: z
      .object({
        /** Laplace smoothing lambda. */
        lambda: z.number().positive(),
        /** Counts decay by this factor each cycle. */
        decay: z.number().min(0).max(1),
        /** Situations a decision can be made in (condition strings; first match wins). */
        situations: z.array(z.object({ id: z.string(), when: z.string() }).strict()).min(1),
        /** Situation when none of the above holds. */
        calm: z.string(),
        /** Coarse target groups for action classes (verb category x group). */
        targetGroups: z.record(z.string(), z.string()),
        playbookSize: z.number().int().min(1),
      })
      .strict(),
    /** Who sees what by the nature of the act: the army carries out force, so it always knows. */
    institutionalWitness: z
      .array(z.object({ tags: z.array(z.string()).min(1), factionKind: z.string() }).strict())
      .default([]),
    /** Caps by adaptation setting (section 16 fairness table). */
    caps: z.record(
      z.enum(['Naive', 'Observant', 'Ruthless', 'Paranoid']),
      z
        .object({
          /** Most total A_adapt on one check (points, positive). */
          adapt: z.number().min(0),
          /** Highest event-weight multiplier. */
          eventWeight: z.number().min(1),
          /** Most total utility counters add to one NPC option (CLAUDE.md: all channels capped). */
          npcBonus: z.number().min(0),
          /** Trap effects of a bait are scaled by this (section 16: severity capped by tier). */
          baitSeverity: z.number().min(0),
          /** A bait at most once per this many cycles (null: no baits). */
          baitEvery: z.number().int().min(1).nullable(),
        })
        .strict(),
    ),
    /** Counter firings kept for the post-mortem. */
    firedKeep: z.number().int().min(1),
    /** Rivals with theory of mind, and Out of Character moves (section 16). */
    rivals: z
      .object({
        /** A move the observer gave less than this chance surprises it. */
        outOfCharacter: z.number().min(0).max(1),
        /** The observer predicts a situation only after this many (weighted) acts in it. */
        minSamples: z.number().min(0),
        /** Check points the player gains when a counter misfires. */
        surpriseBonus: z.number().min(0),
        /** Share of confidence an observer keeps on every axis after misreading you. */
        misreadKeep: z.number().min(0).max(1),
        /** Cycles the `rival_misread` flag lasts. */
        misreadTtl: z.number().int().min(1),
        /** Points lost on a check that breaks your own established habit (short-term cost). */
        unpracticed: z.number().min(0),
        /** A rival answers your predicted move only when it is at least this likely. */
        predictMin: z.number().min(0).max(1),
        /** Utility a rival adds to an answering verb (channel 2; capped with the counters). */
        answerBonus: z.number().min(0),
        /** What a rival does about the move it expects: by your verb category. */
        answers: z.array(
          z
            .object({
              category: z.string(),
              verbs: z.array(z.string()).min(1),
              target: z.enum(['player', 'any']).default('player'),
            })
            .strict(),
        ),
      })
      .strict(),
    /** Deception tools (section 16). */
    deception: z
      .object({
        pokerFace: z
          .object({
            base: z.number().min(0).max(100),
            max: z.number().min(0).max(100),
            /** Points lost per cycle above base (it costs attention to keep up). */
            decay: z.number().min(0),
            /** Clarity scale: clarity x (1 - scale x (poker - base) / 100). */
            clarityScale: z.number().min(0),
            minClarity: z.number().min(0).max(1),
          })
          .strict(),
        feint: z
          .object({
            /** Feints land at this clarity, or `mapped` when counterintel mapped them lately. */
            clarity: z.number().min(0).max(1),
            mapped: z.number().min(0).max(1),
            /** Cycles a counterintel map stays fresh. */
            mappedFor: z.number().int().min(1),
            /** The liar signal an exposed feint teaches (promise axis units). */
            liarSignal: z.number(),
          })
          .strict(),
        /** Counterintel reports kept (newest last). */
        intelKeep: z.number().int().min(1),
      })
      .strict(),
    /** What They Think of You: band half-widths by observation level, and who can be read. */
    reputation: z
      .object({
        bands: z.array(z.number().min(0)).length(5),
        publicBand: z.number().min(0),
        readFrom: z.number().int().min(0).max(4),
        minConfidence: z.number().min(0).max(1),
      })
      .strict(),
    /** Cross-run reputation (section 16): the legend prior a new run starts from. */
    legend: z
      .object({ weight: z.number().min(0).max(1), confidence: z.number().min(0).max(1) })
      .strict(),
  })
  .strict();
export type DossierDef = z.infer<typeof dossierSchema>;

/** Who holds the view a counter reads (section 16 `observer`). */
const counterObserverSchema = z.union([
  z.object({ kind: z.literal('faction'), factionKind: z.string() }).strict(),
  z.object({ kind: z.literal('party'), role: z.enum(['opposition', 'partner', 'any']) }).strict(),
  z.object({ kind: z.literal('outlet') }).strict(),
  z.object({ kind: z.literal('nation') }).strict(),
  z.object({ kind: z.literal('market') }).strict(),
  z.object({ kind: z.literal('public') }).strict(),
]);

const counterChannelSchema = z.union([
  /** Channel 1: systemic-event template weights (section 15), capped by tier. */
  z
    .object({ type: z.literal('eventWeight'), template: z.string(), multiplier: z.number().min(1) })
    .strict(),
  /** Channel 2: utility bonus on the observer's people choosing this verb (section 7). */
  z
    .object({
      type: z.literal('npcAction'),
      verb: z.string(),
      utilityBonus: z.number().min(0),
      /** Only against the player (and their party), or against anyone. */
      target: z.enum(['player', 'any']).default('player'),
      /** Only while this condition holds (section 16 `trigger`, e.g. 'society.unrest > 50'). */
      trigger: z.string().optional(),
    })
    .strict(),
  /** Channel 3: a negative A_adapt term on the player's matching checks (section 5), capped. */
  z
    .object({
      type: z.literal('checkModifier'),
      /** Player checks with any of these tags (a verb's tags, or a coalition check's)... */
      tags: z.array(z.string()).default([]),
      /** ...or of these kinds (verb ids; both empty: every player check). */
      verbs: z.array(z.string()).default([]),
      value: z.number().max(0),
    })
    .strict(),
]);

/** A counter (section 16, `content/counters/`): a pre-authored reaction to a believed habit. */
export const counterSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    labelKey: z.string(),
    observer: counterObserverSchema,
    when: z
      .object({
        axis: z.enum(AXIS_IDS),
        gte: z.number().optional(),
        lte: z.number().optional(),
        minConfidence: z.number().min(0).max(1).default(0.3),
      })
      .strict(),
    channels: z.array(counterChannelSchema).min(1),
    /** A hint through the press when the counter first activates (section 16 fairness 2). */
    telegraph: z.object({ template: z.string() }).strict().optional(),
  })
  .strict();
export type CounterDef = z.infer<typeof counterSchema>;

/**
 * A bait (section 16): an attractive option matching your habit with a hidden trap. Its event
 * template's first option is the non-habitual alternative (also the default when unanswered).
 */
export const baitSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    labelKey: z.string(),
    observer: counterObserverSchema,
    when: z
      .object({
        axis: z.enum(AXIS_IDS),
        gte: z.number().optional(),
        lte: z.number().optional(),
        minConfidence: z.number().min(0).max(1).default(0.5),
      })
      .strict(),
    /** An interrupt template (generator weight 0, so only the bait opens it). */
    template: z.string(),
    /** The option that matches the habit (the trap). */
    habitOption: z.string(),
    /** The visible tell (an odd sponsor, a sunset clause, an advisor hesitating). */
    tellKey: z.string(),
    trap: z
      .object({
        /** Cycles until the trap springs. */
        delay: z.number().int().min(0),
        /** A story when it springs (the consequence is seen). */
        template: z.string(),
        /** Effects, scaled by the adaptation setting's bait severity. */
        effects: z
          .array(
            z
              .object({ metric: z.object({ path: z.string(), delta: z.number() }).strict() })
              .strict(),
          )
          .min(1),
      })
      .strict(),
  })
  .strict();
export type BaitDef = z.infer<typeof baitSchema>;

// ---------------------------------------------------------------------------------------------
// Military operations (section 12, M10)
// ---------------------------------------------------------------------------------------------

export const ESCALATION_STATES = [
  'none',
  'showOfForce',
  'skirmish',
  'limitedWar',
  'fullWar',
] as const;
const escalationEnum = z.enum(ESCALATION_STATES);
const pct100 = z.number().min(0).max(100);
const forceSchema = z
  .object({
    size: nonNeg,
    sizePerUnrest: nonNeg.default(0),
    quality: nonNeg,
    equipment: nonNeg,
    readiness: nonNeg.default(100),
    morale: nonNeg,
  })
  .strict();
const perCycleSchema = z
  .object({ approval: z.number(), unrest: z.number(), cost: nonNeg, tension: z.number() })
  .strict();
const outcomeRowSchema = z
  .object({
    objective: z.enum(['achieved', 'partial', 'failed']),
    casualties: z.number().min(0).max(1),
    morale: z.number(),
    approval: z.number(),
    tension: z.number(),
    trust: z.number(),
    unrest: z.number(),
    discontent: z.number(),
    cost: nonNeg,
  })
  .strict();
const DRIVER_IDS = [
  'budgetCuts',
  'payArrears',
  'humiliation',
  'interference',
  'corruption',
  'casualties',
  'purges',
  'perks',
  'withdrawal',
] as const;
export type DiscontentDriverId = (typeof DRIVER_IDS)[number];
export const DISCONTENT_DRIVERS: readonly DiscontentDriverId[] = DRIVER_IDS;
const tierRecord = <T extends z.ZodTypeAny>(row: T) =>
  z
    .object({
      critical_success: row,
      success: row,
      partial: row,
      failure: row,
      critical_failure: row,
    })
    .strict();
const conscriptionRow = z
  .object({
    size: pos,
    quality: pos,
    cost: nonNeg,
    approval: z.number(),
    unrest: z.number(),
    cohesion: z.number(),
  })
  .strict();
const doctrineRow = z
  .object({
    missions: z.record(z.string(), pos),
    politicization: pct100,
    repression: z.number().min(0).max(1),
  })
  .strict();
const institutionSchema = z
  .object({
    discontent: z
      .object({
        rate: z.number().min(0).max(1),
        weights: z.object(Object.fromEntries(DRIVER_IDS.map((d) => [d, z.number()]))).strict(),
      })
      .strict(),
    drivers: z
      .object({
        pulseDecay: z
          .object({ interference: z.number().min(0).max(1), purges: z.number().min(0).max(1) })
          .strict(),
        budgetCutScale: nonNeg,
        expectationDown: z.number().min(0).max(1),
        arrearsFlags: z.record(z.string(), nonNeg),
        humiliationFlag: z.string(),
        humiliationPoints: nonNeg,
        corruptionFloor: pct100,
        corruptionScale: nonNeg,
        kickbackFlag: z.string(),
        kickbackPoints: nonNeg,
        casualtiesPerThousand: nonNeg,
        commissarInterference: nonNeg,
        rotationInterference: nonNeg,
      })
      .strict(),
    budget: z
      .object({
        step: pos,
        shareRange: z.tuple([nonNeg, pos]),
        cyclesPerYear: z.number().int().min(1),
      })
      .strict(),
    procurement: z
      .object({
        items: z
          .array(
            z
              .object({
                id: z.string().regex(/^[a-z_]+$/),
                branch: z.string().regex(/^[a-z_]+$/),
                cost: pos,
                cycles: z.number().int().min(1),
                equipment: nonNeg,
                quality: nonNeg,
                readiness: nonNeg,
              })
              .strict(),
          )
          .min(1),
        tiers: tierRecord(z.object({ value: nonNeg, delay: z.number().int() }).strict()),
        kickback: z
          .object({
            base: z.number().min(0).max(1),
            perCorruption: nonNeg,
            tierBonus: z.record(z.string(), z.number().min(0).max(1)),
            skim: z.number().min(0).max(1),
            corruption: nonNeg,
            evidence: z.tuple([pct100, pct100]),
            damage: z
              .object({ approval: nonNeg, trust: nonNeg, legal: nonNeg, foreign: nonNeg })
              .strict(),
            flagStrength: z.number().min(0).max(1),
          })
          .strict(),
        cap: pct100,
      })
      .strict(),
    conscription: z
      .object({
        branches: z.array(z.string().regex(/^[a-z_]+$/)).min(1),
        levels: z
          .object({
            volunteer: conscriptionRow,
            selective: conscriptionRow,
            universal: conscriptionRow,
          })
          .strict(),
      })
      .strict(),
    doctrine: z
      .object({
        change: z.object({ readiness: z.number(), interference: nonNeg }).strict(),
        politicizationRate: z.number().min(0).max(1),
        politicizationNeutral: pct100,
        kinds: z
          .object({
            territorialDefense: doctrineRow,
            expeditionary: doctrineRow,
            counterInsurgency: doctrineRow,
            deterrence: doctrineRow,
            internalSecurity: doctrineRow,
          })
          .strict(),
      })
      .strict(),
    coupProofing: z
      .object({
        step: tierRecord(nonNeg),
        aggregate: z
          .object({ counterbalance: nonNeg, politicalCommissars: nonNeg, rotation: nonNeg })
          .strict(),
        measures: z
          .object({
            counterbalance: z
              .object({
                upkeep: nonNeg,
                cohesion: z.number(),
                morale: z.number(),
                guardPerPoint: nonNeg,
                guardQuality: pct100,
              })
              .strict(),
            politicalCommissars: z.object({ upkeep: nonNeg, commandPenalty: nonNeg }).strict(),
            rotation: z.object({ upkeep: nonNeg, readiness: z.number() }).strict(),
            patronage: z.object({ upkeep: nonNeg, corruption: nonNeg }).strict(),
            counterintel: z
              .object({ upkeep: nonNeg, mediaFreedom: z.number(), approval: z.number() })
              .strict(),
          })
          .strict(),
        perksFade: z.number().min(0).max(1),
        purge: z
          .object({
            scar: pos,
            quality: z.number(),
            morale: z.number(),
            cohesion: z.number(),
            pulse: nonNeg,
            martyrSkill: pct100,
            martyrStrength: z.number().min(0).max(1),
          })
          .strict(),
        paranoia: z
          .object({
            perScar: nonNeg,
            freeScars: z.number().int().min(0),
            perCounterintel: nonNeg,
            scarFade: z.number().min(0).max(1),
          })
          .strict(),
        reports: z.object({ source: z.string(), detect: nonNeg, falsePositive: nonNeg }).strict(),
      })
      .strict(),
  })
  .strict();

const siteSchema = z.object({ rebel: pos, loyal: pos, guard: nonNegNum }).strict();
const coupSchema = z
  .object({
    detection: z
      .object({ base: z.number().min(0).max(1), perCounterintel: nonNegNum, evidence: nonNegNum })
      .strict(),
    investigateEvidence: nonNegNum,
    recruitment: z
      .object({
        base: z.number().min(0).max(1),
        perDiscontent: nonNegNum,
        perAmbition: nonNegNum,
        perLoyalty: nonNegNum,
        perCommissar: nonNegNum,
        guardFactor: z.number().min(0).max(1),
        loyaltyGain: z.number().min(0).max(100),
      })
      .strict(),
    execution: z
      .object({
        rounds: z.number().int().min(1).max(5),
        surprise: pos,
        sites: z
          .object({
            palace: siteSchema,
            broadcast: siteSchema,
            airport: siteSchema,
            parliament: siteSchema,
          })
          .strict(),
        crowd: z.object({ pivot: z.number().min(0).max(100), perPoint: nonNegNum }).strict(),
        foreign: z.object({ perPoint: nonNegNum }).strict(),
        rally: pos,
        callPublic: nonNegNum,
        foreignHelp: nonNegNum,
        refusedStrength: z.number().min(0).max(1),
        civilWarBand: z.tuple([pos, pos]),
        failure: z.object({ morale: z.number(), cohesion: z.number() }).strict(),
        negotiated: z
          .object({
            politicization: nonNegNum,
            perks: nonNegNum,
            militaryCapital: z.number().min(0).max(1),
          })
          .strict(),
      })
      .strict(),
    ordersRefused: z
      .object({
        base: z.number(),
        perLoyalty: nonNegNum,
        perMorale: nonNegNum,
        perLegitimacy: nonNegNum,
        perRepression: nonNegNum,
        civilianUnrest: z.number().min(0).max(100),
        humiliation: z.number().min(0).max(1),
      })
      .strict(),
  })
  .strict();
export const COUP_SITES = ['palace', 'broadcast', 'airport', 'parliament'] as const;
export type CoupSite = (typeof COUP_SITES)[number];

export const militarySchema = z
  .object({
    power: z
      .object({
        kWar: pos,
        sizeUnit: pos,
        morale: z.object({ base: nonNeg, span: nonNeg }).strict(),
        commander: z.object({ base: nonNeg, span: nonNeg }).strict(),
        intelPerLevel: nonNeg,
        logistics: z.object({ home: pos, abroad: pos, perDistance: nonNeg }).strict(),
        pClamp: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
      })
      .strict(),
    opposition: z
      .object({
        nation: z
          .object({
            sizePerStrength: pos,
            qualityBase: nonNeg,
            qualityPerStrength: nonNeg,
            equipment: nonNeg,
            morale: nonNeg,
          })
          .strict(),
        insurgents: forceSchema,
        disaster: forceSchema,
      })
      .strict(),
    missions: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z_]+$/),
            targets: z.array(z.enum(['nation', 'region'])).min(1),
            branches: z.array(z.string().regex(/^[a-z_]+$/)).min(1),
            terrain: pos,
            opposition: z.enum(['nation', 'insurgents', 'disaster']),
            tension: z.number(),
            trust: z.number(),
            floor: escalationEnum,
            political: z.boolean(),
            cost: nonNeg,
            approval: nonNeg,
            /** Casualty multiplier on the outcome table (relief and shows of force bleed less). */
            casualties: nonNeg.default(1),
          })
          .strict(),
      )
      .min(1),
    outcomes: z
      .object({
        critical_success: outcomeRowSchema,
        success: outcomeRowSchema,
        partial: outcomeRowSchema,
        failure: outcomeRowSchema,
        critical_failure: outcomeRowSchema,
      })
      .strict(),
    escalation: z
      .object({
        up: z
          .object({ showOfForce: pct100, skirmish: pct100, limitedWar: pct100, fullWar: pct100 })
          .strict(),
        downGap: nonNeg,
        cooling: nonNeg,
        perCycle: z
          .object({
            none: perCycleSchema,
            showOfForce: perCycleSchema,
            skirmish: perCycleSchema,
            limitedWar: perCycleSchema,
            fullWar: perCycleSchema,
          })
          .strict(),
        warCasualties: z.object({ limitedWar: nonNeg, fullWar: nonNeg }).strict(),
      })
      .strict(),
    warWeariness: z
      .object({
        unrestPerThousand: nonNeg,
        approvalPerThousand: z.number(),
        windowCycles: z.number().int().min(1),
        durationGrowth: nonNeg,
        durationCap: pos,
        politicalDiscontent: nonNeg,
      })
      .strict(),
    /** M10 slice 2: the army as an institution. */
    institution: institutionSchema,
    /** M10 slice 3: the coup's code hooks (detection, recruitment, execution, refusals). */
    coup: coupSchema,
  })
  .strict();
export type MilitaryDef = z.infer<typeof militarySchema>;
export type MissionDef = MilitaryDef['missions'][number];
export type InstitutionDef = MilitaryDef['institution'];
export type ProcurementDef = InstitutionDef['procurement']['items'][number];
export const COUP_PROOFING_MEASURES = [
  'counterbalance',
  'politicalCommissars',
  'rotation',
  'patronage',
  'counterintel',
] as const;
export type CoupProofingMeasure = (typeof COUP_PROOFING_MEASURES)[number];
export type EscalationState = (typeof ESCALATION_STATES)[number];

// ---------------------------------------------------------------------------------------------
// Bundle
// ---------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------
// M10 slice 4: the world AI (section 13)
// ---------------------------------------------------------------------------------------------

const goalWeights = z.record(z.enum(NATION_GOALS), z.number().min(0).max(1));
const unitF = z.number().min(0).max(1);
export const foreignActionSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    labelKey: z.string(),
    target: z.array(z.enum(['player', 'nation'])).min(1),
    hostile: z.boolean().default(false),
    /** Counts as probing (section 13 test 3). */
    probe: z.boolean().default(false),
    /** Covert: the exposure (0 = always seen). */
    covert: z.number().min(0).max(1).default(0),
    cost: z.number().min(0),
    success: z.number().min(0).max(1),
    needs: z
      .object({
        stronger: z.boolean().optional(),
        sanctioning: z.boolean().optional(),
        notSanctioning: z.boolean().optional(),
        neighbour: z.boolean().optional(),
        ally: z.boolean().optional(),
        tensionFrom: z.number().min(0).max(100).optional(),
        tensionBelow: z.number().min(0).max(100).optional(),
        grudgeBelow: z.number().min(0).optional(),
        criFrom: z.number().min(0).max(100).optional(),
      })
      .strict()
      .default({}),
    serves: goalWeights,
    belief: z
      .object({ lowResolve: z.number().optional(), hostility: z.number().optional() })
      .strict()
      .default({}),
    effect: z
      .object({
        trust: z.number().optional(),
        tension: z.number().optional(),
        tradeDependence: z.number().optional(),
        growth: z.number().optional(),
        stability: z.number().optional(),
        unrest: z.number().optional(),
        readiness: z.number().optional(),
        demandDrag: z.number().optional(),
        blowback: z.number().optional(),
        penetration: z.number().optional(),
        /** Money for the opposition party closest to them: a `foreign_money` flag that fades. */
        partyFunding: z
          .object({ strength: unitF, halfLife: z.number().positive() })
          .strict()
          .optional(),
        backing: z.number().optional(),
        sanction: z.boolean().optional(),
        lift: z.boolean().optional(),
        /** A warning template sent when it lands on the player. */
        event: z.string().optional(),
      })
      .strict(),
  })
  .strict();
export type ForeignActionDef = z.infer<typeof foreignActionSchema>;

export const foreignSchema = z
  .object({
    economy: z
      .object({
        demand: z
          .object({ rho: unitF, noise: nonNegNum, min: z.number(), max: z.number() })
          .strict(),
        growth: z
          .object({
            beta: nonNegNum,
            noise: nonNegNum,
            pull: unitF,
            min: z.number(),
            max: z.number(),
          })
          .strict(),
        statusHit: z.record(z.enum(NATION_STATUSES), nonNegNum),
        inflation: z
          .object({
            pull: unitF,
            target: z.number(),
            perDemand: nonNegNum,
            min: z.number(),
            max: z.number(),
          })
          .strict(),
        stability: z
          .object({
            base: z.number().min(0).max(100),
            pull: unitF,
            perGrowth: nonNegNum,
            perSanction: nonNegNum,
            noise: nonNegNum,
            upset: z.object({ chance: unitF, hit: z.tuple([nonNegNum, nonNegNum]) }).strict(),
          })
          .strict(),
      })
      .strict(),
    status: z
      .object({
        unrestBelow: z.number().min(0).max(100),
        crisisGrowthBelow: z.number(),
        coup: z.object({ below: z.number().min(0).max(100), chance: unitF }).strict(),
        civilWar: z.object({ below: z.number().min(0).max(100), chance: unitF }).strict(),
        recoverAbove: z.number().min(0).max(100),
        settle: z
          .object({ cycles: z.number().int().min(1), stability: z.number().min(0).max(100) })
          .strict(),
      })
      .strict(),
    shocks: z
      .object({
        recession: z
          .object({
            largest: z.number().int().min(1),
            shock: z.string(),
            cooldown: z.number().int().min(0),
          })
          .strict(),
        commodity: z
          .object({
            exposureAbove: unitF,
            statuses: z.array(z.enum(NATION_STATUSES)),
            shock: z.string(),
            cooldown: z.number().int().min(0),
          })
          .strict(),
        keep: z.number().int().min(1),
      })
      .strict(),
    setup: z
      .object({
        trustBase: z.number().min(0).max(100),
        trustPerDistance: nonNegNum,
        tensionPerDistance: nonNegNum,
        tradeBase: nonNegNum,
        tradePerDistance: nonNegNum,
        neighbourTension: nonNegNum,
        bloc: z.object({ trust: z.number(), tension: z.number() }).strict(),
        rivalry: z.object({ trust: z.number(), tension: z.number() }).strict(),
      })
      .strict(),
    goals: z.record(z.string(), goalWeights),
    targeting: z
      .object({
        near: unitF,
        rivalTrustBelow: z.number().min(0).max(100),
        allyTrustFrom: z.number().min(0).max(100),
        weakStabilityBelow: z.number().min(0).max(100),
        tradeGdpShare: nonNegNum,
        distractionPivot: z.number().positive(),
      })
      .strict(),
    engine: z
      .object({
        threshold: z.number(),
        noise: nonNegNum,
        exposurePenalty: nonNegNum,
        perGrudge: nonNegNum,
        repeatPenalty: nonNegNum,
        repeatWindow: z.number().int().min(0),
        warAversion: z
          .object({
            weight: nonNegNum,
            from: z.number().min(0).max(100),
            span: z.number().positive(),
          })
          .strict(),
        logKeep: z.number().int().min(1),
      })
      .strict(),
    beliefs: z
      .object({
        foldResolve: z.number(),
        forceResolve: z.number(),
        hostilePerAct: z.number(),
        defectReliability: z.number(),
        drift: unitF,
      })
      .strict(),
    grudges: z
      .object({
        perAct: nonNegNum,
        decay: unitF,
        dropBelow: nonNegNum,
        trustPer: nonNegNum,
        max: z.number().positive(),
      })
      .strict(),
    relations: z.object({ pull: unitF, commonEnemyTrust: nonNegNum }).strict(),
    bloc: z
      .object({
        window: z.number().int().min(1),
        courtVerbs: z.array(z.string()),
        hostileVerbs: z.array(z.string()),
        joinSanctions: z.object({ base: unitF, perTrust: nonNegNum }).strict(),
      })
      .strict(),
    sanctions: z
      .object({
        perNation: nonNegNum,
        maxDrag: nonNegNum,
        gdpWeight: nonNegNum,
        blowback: nonNegNum,
        foldVerbs: z.array(z.string()).min(1),
      })
      .strict(),
    fog: z
      .object({
        base: unitF,
        perObservation: nonNegNum,
        perCounterintel: nonNegNum,
        caughtTrust: z.number(),
      })
      .strict(),
    contagion: z
      .object({
        civilWar: z
          .object({
            tension: nonNegNum,
            unrest: nonNegNum,
            refugees: z.object({ strength: unitF, halfLife: z.number().int().min(1) }).strict(),
          })
          .strict(),
        crisisDrag: nonNegNum,
        coupPrecedent: z.object({ strength: unitF, halfLife: z.number().int().min(1) }).strict(),
      })
      .strict(),
    backing: z.object({ decay: unitF }).strict(),
    actions: z.array(foreignActionSchema).min(1),
  })
  .strict();
export type ForeignDef = z.infer<typeof foreignSchema>;

// ---------------------------------------------------------------------------------------------
// Diplomacy and treaties (section 13, M10 slice 5, D-116)
// ---------------------------------------------------------------------------------------------

export const TREATY_KINDS = [
  'trade',
  'defense',
  'nonAggression',
  'sanctionsRegime',
  'basing',
  'debtRestructuring',
  'union',
] as const;

const diplomacyEffectSchema = z
  .object({
    trust: z.number().optional(),
    tension: z.number().optional(),
    border: z.number().optional(),
    growth: z.number().optional(),
    stability: z.number().optional(),
    observation: z.number().int().min(0).max(3).optional(),
    embassy: z.boolean().optional(),
    resolve: z.number().optional(),
    approval: z.number().optional(),
    sanction: z.boolean().optional(),
    lift: z.boolean().optional(),
    drag: z
      .object({ amount: nonNegNum, cycles: z.number().int().min(1) })
      .strict()
      .optional(),
    /** M10 slice 6a: open a summit with them. */
    summit: z.boolean().optional(),
  })
  .strict();
export type DiplomacyEffectDef = z.infer<typeof diplomacyEffectSchema>;

export const diplomacyActSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    labelKey: z.string(),
    kind: z.enum(['cooperative', 'unilateral', 'covert']),
    base: z.number().min(0).max(100),
    perTrust: nonNegNum.default(0),
    hostile: z.boolean().default(false),
    court: z.boolean().default(false),
    needs: z
      .object({
        embassy: z.boolean().optional(),
        sanctioning: z.boolean().optional(),
        treaty: z.boolean().optional(),
        summit: z.boolean().optional(),
      })
      .strict()
      .default({}),
    effect: diplomacyEffectSchema,
    onFailure: diplomacyEffectSchema.default({}),
  })
  .strict();
export type DiplomacyActDef = z.infer<typeof diplomacyActSchema>;

const inForceSchema = z
  .object({
    demand: z.number().optional(),
    trust: z.number().optional(),
    tension: z.number().optional(),
    tradeDependence: z.number().optional(),
    partnerGrowth: z.number().optional(),
    borderCooling: nonNegNum.optional(),
    approval: z.number().optional(),
  })
  .strict();
export type InForceDef = z.infer<typeof inForceSchema>;

export const treatyTemplateSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    kind: z.enum(TREATY_KINDS),
    labelKey: z.string(),
    /** For the ratification bill's title. */
    title: z.string(),
    base: z.number().min(0).max(100),
    goals: z.record(z.enum(NATION_GOALS), z.number()).default({}),
    perGap: nonNegNum,
    minTrust: z.number().min(0).max(100),
    ratification: z
      .object({
        required: z.boolean(),
        threshold: z.union([z.enum(['passage', 'amendment']), thresholdRuleSchema]),
      })
      .strict(),
    position: ideologySchema,
    publicSupport: z.number().min(-1).max(1),
    expiry: z.number().int().min(1).nullable(),
    inForce: inForceSchema,
    clauses: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z_]+$/),
            labelKey: z.string(),
            obliges: z.enum(['player', 'partners', 'all']),
            breaksOn: z.array(z.string()).default([]),
            test: z.string().nullable().default(null),
            trigger: z.enum(['attack']).nullable().default(null),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
export type TreatyTemplateDef = z.infer<typeof treatyTemplateSchema>;

/** M10 slice 6a: summits and crisis diplomacy (section 13). */
export const summitIssueSchema = z
  .object({
    id: z.string().regex(/^[a-z_]+$/),
    labelKey: z.string(),
    binary: z.boolean(),
    ideal: unitF,
    weight: z.number().positive(),
    goals: z.record(z.enum(NATION_GOALS), z.number()).default({}),
    onAgree: z
      .object({
        demand: z.number().optional(),
        cycles: z.number().int().min(1).optional(),
        trust: z.number().optional(),
        border: z.number().optional(),
        tension: z.number().optional(),
        approval: z.number().optional(),
        lift: z.boolean().optional(),
        treaty: z.string().optional(),
      })
      .strict(),
  })
  .strict();
export type SummitIssueDef = z.infer<typeof summitIssueSchema>;

const summitsSchema = z
  .object({
    maxRounds: z.number().int().min(1),
    patience: z.number().int().min(1),
    lapse: z.number().int().min(1),
    move: z.object({ attention: nonNegNum }).strict(),
    reservation: z
      .object({ base: unitF, perTrust: z.number(), perHostility: z.number(), leverage: nonNegNum })
      .strict(),
    leverage: z
      .object({
        military: nonNegNum,
        dependence: nonNegNum,
        alliance: nonNegNum,
        domestic: nonNegNum,
      })
      .strict(),
    weakMargin: unitF,
    counter: unitF,
    concede: unitF,
    threat: z
      .object({
        base: z.number().min(0).max(100),
        value: unitF,
        failTrust: z.number(),
        failTension: z.number(),
      })
      .strict(),
    bluff: z
      .object({ base: z.number().min(0).max(100), value: unitF, calledResolve: z.number() })
      .strict(),
    photoOp: z.object({ approval: z.number() }).strict(),
    fail: z.object({ trust: z.number(), tension: z.number() }).strict(),
    crisis: z
      .object({
        opensAt: z.enum(['showOfForce', 'skirmish', 'limitedWar', 'fullWar']),
        rounds: z.number().int().min(1),
        deadline: z.number().int().min(1),
        issues: z.array(z.string()).min(1),
        threatsFrom: z.number().int().min(1),
        clock: unitF,
        failBorder: z.number(),
        failTension: z.number(),
        lapseBorder: z.number(),
      })
      .strict(),
    issues: z.array(summitIssueSchema).min(1),
  })
  .strict();

export const diplomacySchema = z
  .object({
    billTitle: z.string(),
    defaultAct: z.string(),
    acts: z.array(diplomacyActSchema).min(1),
    treaties: z.array(treatyTemplateSchema).min(1),
    annexes: z.array(
      z
        .object({
          id: z.string().regex(/^[a-z_]+$/),
          labelKey: z.string(),
          sweetener: nonNegNum,
          evidence: z.tuple([z.number().min(0).max(100), z.number().min(0).max(100)]),
          damage: z
            .object({ approval: nonNegNum, trust: nonNegNum, legal: nonNegNum, foreign: nonNegNum })
            .strict(),
          inForce: inForceSchema,
        })
        .strict(),
    ),
    exposure: z
      .object({
        learnBase: unitF,
        perPenetration: nonNegNum,
        hostilityFrom: z.number().min(0).max(100),
      })
      .strict(),
    pacts: z
      .object({
        playerEscalation: z.enum(['showOfForce', 'skirmish', 'limitedWar', 'fullWar']),
        nationTension: z.number().min(0).max(100),
        rearmGap: nonNegNum,
        honour: z.object({ base: unitF, perTrust: nonNegNum, perReliability: nonNegNum }).strict(),
        support: z
          .object({
            tension: z.number(),
            border: z.number(),
            approval: z.number(),
            trust: z.number(),
          })
          .strict(),
        playerDue: z.number().int().min(1),
        honouredBy: z.array(z.string()),
        broken: z
          .object({ trust: z.number(), reliability: z.number(), approval: z.number() })
          .strict(),
        abandoned: z.object({ approval: z.number(), resolve: z.number() }).strict(),
      })
      .strict(),
    breach: z.object({ trust: z.number(), maxBreaches: z.number().int().min(1) }).strict(),
    rejection: z.object({ trust: z.number() }).strict(),
    summits: summitsSchema,
  })
  .strict();
export type DiplomacyDef = z.infer<typeof diplomacySchema>;

export const bundleDataSchema = z
  .object({
    schemaVersion: z.number().int(),
    tunables: tunablesSchema,
    archetypes: z.array(archetypeSchema),
    constitutions: z.array(constitutionSchema),
    nations: z.array(nationTemplateSchema),
    names: namesSchema,
    verbs: z.array(verbSchema),
    verbEngine: verbEngineSchema,
    synergies: z.array(synergySchema),
    actorEngine: actorEngineSchema,
    strings: z.record(z.string(), stringsSchema),
    economy: economySchema,
    shocks: z.array(shockSchema),
    telemetry: telemetrySchema,
    checks: checksSchema,
    difficulty: difficultySchema,
    politics: politicsSchema,
    coalition: coalitionSchema,
    clauses: z.array(clauseDefSchema),
    law: lawSchema,
    billTemplates: z.array(billTemplateSchema),
    packs: z.array(scenarioPackSchema),
    events: z.array(eventTemplateSchema),
    sprouts: z.array(sproutSchema),
    scenarios: z.array(scenarioDefSchema),
    butterfly: butterflySchema,
    info: infoSchema,
    press: pressSchema,
    dossier: dossierSchema,
    counters: z.array(counterSchema),
    baits: z.array(baitSchema),
    military: militarySchema,
    foreign: foreignSchema,
    diplomacy: diplomacySchema,
  })
  .strict();
export type ContentData = z.infer<typeof bundleDataSchema>;

/** Compiled content bundle consumed by core, client, and cli. */
export interface ContentBundle extends ContentData {
  /** Hash of the canonical JSON of `ContentData`: which exact build this is (a diagnostic). */
  contentHash: string;
  /** Hash of everything but the strings: what saves and replays check (D-121). */
  rulesHash: string;
  stringsHash: string;
}

/** Bumped whenever content shapes change incompatibly. */
export const CONTENT_SCHEMA_VERSION = 12;

export const TRAIT_NAMES = traitNames;
export const SKILL_NAMES = skillNames;
export const CAPITAL_NAMES = capitalNames;
export const SECTOR_IDS = sectorIds;
