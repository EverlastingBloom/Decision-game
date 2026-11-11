# Claude Code Master Prompt - Political Decision CRPG (Mandate)

Nov 11, 2026 · @Evan David

## 1. Mission and How to Read This Prompt

You are Claude Code. You are building **Mandate** (working title), a single-player, pixel-art political-decision CRPG, for the product owner, David. This document is the single source of truth: build what it says, and when it is silent, decide, then log the decision.

**Reading conventions**

- **MUST / MUST NOT** = hard requirement; a failing test blocks the milestone.
- **SHOULD** = default unless you record a reason not to in `docs/DECISIONS.md`.
- **MAY** = optional; build only after the milestone's MUST items pass.
- Code blocks marked `// SPEC` are normative shapes. You may add fields; you MUST NOT remove or rename them without logging a decision.
- Numbers marked `(tunable)` live in data files, never hard-coded in logic.

**Product in one paragraph**

The player is a head of government in a fictional, real-world-inspired country. Power is borrowed from parties, the military, donors, courts, press, and foreign allies. Each *Term Cycle* the player reads unreliable briefings, spends scarce attention and political capital on flexible *verbs* (persuade, pressure, leak, bribe, and so on), negotiates coalitions, passes laws, and lives with delayed consequences. Success and failure are decided by checks shaped by live national telemetry, not by dice alone. The world learns the player's habits and counters them.

**Design pillars (every feature is judged against these)**

1. **Verbs, not menus.** Any verb may target any actor or institution; there is no "intended" solution.
2. **Systems, not scripts.** Events emerge from simulation state. Hand-authored content is a *template with conditions*, never a fixed timeline.
3. **Cascades.** A small action plants a flag; flags interact; consequences surface 1 to 5 terms later.
4. **Fog and learning.** Hidden information is revealed by observation. Failure teaches. The game is hard in the way Lobotomy Corporation is hard: unknown rules, compounding mistakes, no hand-holding.
5. **The world adapts.** Actors build a dossier on the player's habits and rationally counter them, without cheating.
6. **Readable cause and effect.** Every outcome can be traced after the fact (post-mortem). Hard is fine; arbitrary is not.

**Non-goals (do NOT build)**

- Multiplayer, networking, accounts, or online services.
- Real-world named politicians, parties, or current-event content. Use fictional nations and people only.
- 3D, voice acting, or cinematic cutscenes.
- Machine-learning models in v1 (the adaptive system is rule-based; see section 16).
- Monetization hooks of any kind.

**Glossary**

| Term | Meaning |
| --- | --- |
| Term Cycle | One game turn: Briefing, Agenda, Negotiation, Resolution, Aftermath |
| Telemetry | The numeric state of the nation (economy, society, politics, military, world) |
| Verb | A player action type applied to a target (Persuade, Pressure, Bribe, ...) |
| Capital | Political capital, the main spendable resource |
| Attention | Limited slots for watching crises per cycle |
| Flag | A stored fact about past events that later systems read |
| Seed / Sprout | A flag planted now / the event it later triggers |
| Dossier | The adaptive profile of the player's habits |
| Tension | A hidden per-faction counter that triggers a crisis when it crosses a threshold |
| Fog | The gap between true state and what the player is shown |

## 1A. Core Philosophy: Fuck Around and Find Out (FAFO)

The dominant way a player learns this game is by **trying things, being wrong, and finding out why**. Authored guidance is a few lines; discovery does the rest. When this section conflicts with any other section about *how much to tell the player*, this section wins. It never overrides determinism, fairness, or the telegraph rule (sections 15 and 16): the world must be experimentable *because* it is consistent and explainable.

**The contract with the player (MUST hold everywhere)**

1. **Anything legal in the verb engine can be tried.** No tutorial gates, no greyed-out options for "bad" ideas. Stupid, dirty, or absurd actions are *priced*, never blocked (section 6, step 1).
2. **The world is consistent.** The same action in the same conditions follows the same rules, so experiments produce knowledge. No rubber-banding, no hidden "fun" adjustments that make results unreliable.
3. **Consequences are real and proportional.** They can be severe, but they are never arbitrary.
4. **Everything is explainable afterwards.** Immediate effects are shown, delayed effects are telegraphed, hidden effects are revealed in the Post-Mortem or Field Manual. There is no outcome the causal graph cannot explain.
5. **The game never grades a choice before its consequences arrive.** No "recommended" tag, no green-good and red-bad coloring on options, no advisor that is secretly the tutorial.

**The Brief Guide (the only authored onboarding; MUST be at most 90 words)**

Shown once on the first launch, dismissible, re-readable from the Field Manual. Suggested text (David may edit the wording, not the length or the no-mechanics rule):

```text
You lead a government you do not control. Everyone around you wants
something. Spend Attention and Capital on verbs, and try anything.
The world remembers what you do. Numbers can be wrong; people lie more.
When it goes bad, the Post-Mortem will tell you why. Fail, learn,
try again.
```

The guide MUST NOT contain numbers, formulas, named counters, or step-by-step instructions. Mechanical help is limited to a **controls reference** (keys, how to open the Verb Panel) and tooltips that explain *what a control does*, not *what you should do*.

**FAFO design rules (MUST)**

1. **No mandatory tutorial, no scripted teaching scenario.** `Observer` difficulty may show optional **curiosity prompts** ("You have never investigated anyone in the cabinet"), never instructions. Statesman makes them an optional setting; Realpolitik and Day 50 show none.
2. **Generic fallback resolver (MUST).** Every `(verb, target kind)` pair resolves to *something* meaningful. If no authored outcome exists, a fallback built from verb tags, target archetype, and current state produces effects, flags, and templated flavor text. The game never answers "nothing happens" or "you can't do that" to a legal action. The content linter checks full coverage of the verb-by-target matrix.
3. **In-character reactions to absurd actions.** Arresting the central bank governor, pardoning a rival's murderer, or declaring war on a trade partner are all legal. Markets, press, courts, army, and allies respond systemically, with legitimacy and rule-of-law costs. No joke text and no scripted instant game over; the run can still end through the normal systems.
4. **Learning budget (SHOULD, tunable).** In a run's first 2 cycles, consequence severity from the player's *first use of each verb class* is capped, so early curiosity is educational, not instantly fatal. This is an in-world honeymoon status (press, markets, and partners are forgiving), shown in the Briefing, tied only to the tick and never to how well the player is doing, so it is a rule of the world and not rubber-banding. It ends at cycle 3.
5. **Cheap, noisy probes (MUST).** The player needs safe-ish ways to test the world. Ship these as verbs, all low cost, all returning *fogged* information, all leaving traces:

| Probe verb | What it tests | Cost and catch |
| --- | --- | --- |
| Trial balloon | Leak a policy idea to see press, bloc, and market reaction | Reveals your intent; feeds dossier signals (section 16) |
| Sound out | Ask an actor their position without committing | Small exposure; a liar answers falsely |
| Pilot program | Apply a clause to one region with a short sunset | Results arrive late and noisy; the region may resent being a test |
| Tabletop exercise | Simulate a mission or crisis response with a wide outcome band | Costs Budget; may leak plans |
| Poll or focus group | Measure bloc sentiment | Lags reality; poor sampling can mislead |

Probes reduce uncertainty but never remove it, and each carries a catch. Over-probing is itself a dossier signal (`speed` and `delegation` axes).

6. **Lab Notebook (MUST, M8).** The game silently records every action and the outcome the player *saw*, tagged with context (verb, target archetype, observation level, key modifiers shown). The player can browse it by verb, target, or scenario and sees raw tallies ("Bribe on Zealot-type: 0 of 3"). It reports **counts only**, never a rule.
7. **Hypothesis Board (MUST, M8).** The player can pin a belief ("Zealots cannot be bribed", "Pardoning corrupt aides pays off"). The board attaches matching evidence from the Lab Notebook as *supporting*, *contradicting*, or *unrelated*, and shows tallies only. It never says *true* or *false*. A hypothesis whose evidence is consistent over at least 5 observations becomes eligible to be **confirmed by the player**, and a confirmed entry creates a Field Manual note (section 17). Discovery is earned, not purchased.
8. **Irreversibility markers are allowed; value judgments are not.** Actions that cannot be undone (assassination, arrest, purge, court packing, emergency decree) show an *Irreversible* marker. No action ever shows *Good* or *Bad*.
9. **Failure is content.** Every game-over path has its own Post-Mortem and Chronicle ending. Failing in a way the player has not failed before always yields at least one Field Manual entry. Measure learning yield (below).
10. **Chaos Mode (MUST, M9).** A pure-sandbox mode: no quotas, no punishment ladder, game over only on removal from office, extreme verbs unlocked, higher scenario frequency, and a **Consequence Speed** dial (x1, x2, x3) that compresses delayed sprout delays so players can *see* cascades quickly. Time-lapse fast-forward is available in all modes outside crises.

**What players are meant to discover themselves (never stated by the game up front)**

Examples the design relies on: Zealots resist bribes but can be provoked; two reports can share one upstream spy; pardoning a corrupt aide can buy a later coup warning; cutting rural subsidies feeds an outsider surge; coups give warning signs; markets price your habits in advance; secret coalition clauses leak. Each must be discoverable through play and recorded in the Field Manual only after the player has witnessed it.

**The discovery loop (design target)**

1. **Experiment:** the player tries a verb, a plan, or a deal.
2. **Observe:** a fogged result plus the traces it leaves in the world.
3. **Explain:** the Lab Notebook, the Post-Mortem, or a later revelation shows the cause.
4. **Know:** the player forms a hypothesis, tests it, and confirms it into the Field Manual.
5. **Exploit or counter:** the player uses it, and the adaptive world starts learning *that* (section 16). The loop restarts.

**Local metrics to tune FAFO (written to the Run Report, section 19)**

| Metric | Meaning | Target |
| --- | --- | --- |
| Novel action rate | Share of cycles where the player tries a verb-target-context combination not used before | at least 35% in the first 3 cycles of runs 1 to 3 |
| Learning yield | Game-overs after which the Post-Mortem revealed at least one new Field Manual entry | at least 80% |
| Unexplained outcomes | Outcome events with no causal chain and no declared root cause | exactly 0 |
| Probe usage | Runs where the player used at least one probe verb by cycle 6 | at least 60% |
| Repeat-failure rate | Same verb, same target archetype, same context failing 3 times in a row | trending down across runs |

**Milestone placement:** generic fallback resolver and the first three probes in M4 and M5; UI lint for no value-judging labels in M7; Lab Notebook and Hypothesis Board in M8; Chaos Mode in M9.

**Acceptance tests for this section**

1. **Coverage:** every `(verb, targetKind)` pair resolves without error and without an empty outcome, in 100% of cases (table-driven).
2. **Consistency:** a property test shows the success rate of an identical check does *not* depend on the number of recent failures or successes (no rubber-banding), within sampling tolerance over 5,000 draws.
3. **Explainability:** across 1,000 soak runs, the Run Report's `unexplainedOutcomes` is 0.
4. **Probes:** each probe verb returns information within its declared accuracy band, and each one emits at least one dossier signal or exposure roll.
5. **Hypothesis Board:** tallies equal a direct count over the event log, and the UI text never contains verdict words ("true", "false", "correct", "wrong").
6. **UI lint:** a static check fails the build if option components use the strings "recommended", "best", or "optimal", or good and bad semantic colors, on choices.
7. **Learning budget:** a verb-class first use in cycle 1 never exceeds the severity cap; the same use in cycle 3 may.

## 2. Tech Stack, Repo Layout, and Coding Standards

Use a strictly layered TypeScript monorepo whose simulation core runs headless in Node, so it can be tested, soak-simulated, and balanced without a browser.

**Stack (MUST unless noted)**

| Concern | Choice | Reason |
| --- | --- | --- |
| Language | TypeScript 5.x, `strict: true`, `noUncheckedIndexedAccess: true` | Safety across a very large state model |
| Package manager | pnpm workspaces | Clean package boundaries |
| Build/dev | Vite | Fast HMR for the client |
| Scene rendering | PixiJS v8 (canvas/WebGL), integer scaling, nearest-neighbor | Pixel-perfect sprites, seat blocks, maps |
| Panel UI | Preact + CSS (pixel font, CRT overlay) | Text-heavy dashboards are easier in DOM than canvas |
| Validation | zod | Validate every content file at load and at build |
| Content format | YAML (authoring) compiled to JSON (runtime) | Human-friendly, diffable |
| Tests | Vitest, fast-check (property tests) | Unit + property + soak |
| Desktop packaging | Tauri (SHOULD, after M8) | Small binary; web build must still work |
| Lint/format | ESLint (typescript-eslint strict), Prettier | Consistency |

**Repository layout (SPEC)**

```text
mandate/
  package.json  pnpm-workspace.yaml  tsconfig.base.json
  docs/
    DESIGN.md          # copy of this prompt, kept in sync
    DECISIONS.md       # append-only decision log (date, context, decision, why)
    BALANCE.md         # tunables and tuning history
  packages/
    core/              # PURE simulation. No DOM, no Pixi, no I/O, no Date, no Math.random
      src/
        rng/           # seeded PRNG, named streams, fork(hash)
        math/          # deterministic logistic, ln, and pow tables
        hash/          # stable string hash (fog noise, RNG fork keys)
        state/         # types + factories for WorldState
        engine/        # tick loop, term-cycle state machine, event bus
        telemetry/     # metrics, derived stats, fog
        checks/        # check resolver, odds, difficulty
        verbs/         # verb definitions + resolvers
        plans/         # multi-step plans, contingencies
        actors/        # actor model, memory, goals, relationships
        politics/      # chambers, electoral rules, procedures, votes
        coalition/     # bargaining, agreements, trust
        law/           # bill lifecycle, clauses, review, implementation
        economy/       # sectors, macro, bonds, central bank
        military/      # forces, loyalty, coup model
        foreign/       # nations, treaties, sanctions, world AI
        info/          # intel, rumors, press, leaks
        flags/         # flag store, seeds/sprouts, event generator
        scenarios/     # scenario framework and definitions (section 15)
        dossier/       # player profile, counters, deception
        difficulty/    # tiers, observation levels, tension meters
        save/          # serialize, migrate, replay log
    content/           # YAML: nations, parties, laws, verbs, events, clauses, strings
      schema/          # zod schemas
    client/            # Vite app: scenes, panels, input, audio
    cli/               # headless runner: soak, balance, replay, content-lint
    testkit/           # fixtures, scenario builders, golden-file helpers
  scripts/             # build content, generate sprites manifest
```

**Dependency rule (MUST, enforced by an ESLint import-boundary rule)**

`client` and `cli` may import `core` and `content`. `core` may import only `content/schema` types. `core` MUST NOT import `client`. No circular imports between `core` subfolders except through `state/` types and the event bus.

**Determinism rules for `packages/core` (MUST)**

1. The simulation is a pure function: `(state, input, rngSeed) -> (nextState, events)`. Same inputs MUST produce byte-identical outputs on any machine.
2. Ban `Math.random`, `Date.now`, `new Date`, `performance.now`, and `crypto.getRandomValues` inside `core` (lint rule `no-restricted-globals` plus a test that greps the build).
3. Use one PRNG (`sfc32` or `xoshiro128**`) with **named streams** (`rng.stream('economy')`, `'events'`, `'combat'`, `'npc.<id>'`) so adding a roll in one system does not shift rolls in another.
4. Never iterate over `Object.keys` or `Map` for logic without sorting by stable id first.
5. Avoid platform-variant math (`Math.sin`, `Math.exp`, `Math.pow` with non-integers) in simulation paths. Use `core/src/math/` helpers (lookup tables or polynomial approximations) and test them against golden values.
6. All state MUST be JSON-serializable (no classes with hidden state, no functions, no `undefined` in persisted data; use `null`).
7. Time is a **tick counter** (integer cycles and sub-steps), never wall-clock.

**Coding standards (SHOULD)**

- Prefer plain data + pure functions. State is immutable at module boundaries (use `structuredClone` or an Immer-style produce helper at the engine edge).
- Branded ID types: `type ActorId = string & { __brand: 'ActorId' }`. Never pass a raw string where an ID is expected.
- Every system exposes a narrow API through its folder `index.ts`; internals are not imported from outside.
- Every system has a `README.md` of 10 to 20 lines: purpose, inputs, outputs, invariants.
- No function over \~60 lines or cyclomatic complexity over 12 without a comment justifying it.
- Every tunable number is read from `content/` data via a typed accessor; magic numbers in logic MUST be named constants with a comment.
- Public functions get TSDoc. Tests are named by behavior (`it('breaks the coalition when two red lines are crossed')`).

## 3. Architecture: State, Engine, Events, and the Term Cycle

The game is a deterministic **command to event to state** machine. The client sends *commands*; the engine validates them, runs systems, and emits *events*; the client renders state and events. Nothing in the client mutates state directly.

```text
  Client (Pixi + Preact)                      core (pure, deterministic)
  ----------------------                      --------------------------
  Player input --> Command --------------->  Engine.dispatch(state, cmd)
                                                |  1. validate (phase, resources, targets)
                                                |  2. resolve via system(s) using RNG streams
                                                |  3. apply patches -> nextState
                                                |  4. emit Events[] (typed, ordered)
  Render <-- state view (fogged) <-----------   v
  Animate <-- Events[] ---------------------  EventBus -> subscribers (flags, dossier,
                                                           press, actors' memory, log)
```

**Key contracts (SPEC)**

```ts
// SPEC: engine surface
interface Engine {
  init(setup: NewGameSetup): WorldState;
  dispatch(state: WorldState, cmd: Command): DispatchResult;   // pure
  view(state: WorldState, observer: 'player'): FoggedView;    // what the UI may see
  serialize(state: WorldState): string;                       // canonical JSON
}
interface DispatchResult {
  state: WorldState;
  events: GameEvent[];
  errors: CommandError[];      // empty on success; state unchanged if non-empty
}
type Command =
  | { t: 'SetAgenda'; items: AgendaItem[] }
  | { t: 'ApplyVerb'; verb: VerbId; actor: ActorRef; target: TargetRef; params: VerbParams }
  | { t: 'CommitPlan'; plan: Plan }
  | { t: 'Propose'; billId: BillId; action: BillAction }
  | { t: 'Negotiate'; session: NegotiationId; offer: Offer }
  | { t: 'AdvancePhase' }
  | { t: 'ResolveDecision'; decisionId: DecisionId; optionId: string }
  | { t: 'Debug'; payload: unknown };                         // dev builds only
```

**Event bus rules (MUST)**

- Events are immutable, typed, and carry `{ id, tick, kind, actors[], causedBy: EventId | null, data }`. The `causedBy` chain powers the post-mortem screen.
- Subscribers run in a fixed, documented order (flags, then actor memory, then dossier, then press, then log). They may emit follow-up events (bounded: max depth 8, then error).
- Systems never call each other directly for side effects. They emit events or return patches.

**Tick model**

- 1 *Term Cycle* = 1 quarter (3 months) by default (tunable). A *term* (legislature or presidency) = 16 cycles by default, varies by constitution.
- Within a cycle the economy sub-steps monthly (3 sub-steps); everything else is phase-driven.
- Long clocks (bill sunset, treaty expiry, scandal timers, coup countdowns) are stored as an absolute `dueTick` and checked at phase boundaries.

**Term Cycle state machine (SPEC)**

```text
[Briefing] --AdvancePhase--> [Agenda] --AdvancePhase--> [Negotiation] --AdvancePhase--> [Resolution]
    ^                                                                                       |
    |                                                                                       v
[Aftermath] <--------------------- (all queued votes, plans, checks resolved) ---------------+
    |
    +--> if term ended: [Election/Succession] --> [Briefing]
    +--> if hard fail (removed, coup, assassination, no-confidence): [GameOver] --> post-mortem
```

What happens in each phase (MUST):

| Phase | Engine does | Player may |
| --- | --- | --- |
| Briefing | Advance simulation; generate reports with fog; spawn systemic events; refill Attention and Capital income; update newspapers | Read, inspect dossiers, spend Attention to *observe* (raise observation level on a target) |
| Agenda | Open the agenda; list live crises, bills in pipeline, scheduled summits | Choose agenda items (limited by Attention), queue verbs, draft bills, set contingencies |
| Negotiation | Run bargaining sessions, whip counts, backroom meetings (a mini-loop of offers and counters, see section 9) | Offer, counter, threaten, walk away, trade favors |
| Resolution | Resolve queued verbs, plans, votes, and checks in a deterministic order (section 5 and 6) | Respond to interrupt decisions (urgent events pause resolution and ask the player) |
| Aftermath | Apply long-tail effects, tick delayed flags, update actor memory and dossier, run world AI, publish the front page | Review results, adjust strategy |

**Interrupts.** Some events (coup attempt, leak, assassination attempt, bank run) may pause Resolution and open a `Decision` with a countdown measured in *actions*, not wall-clock. The player resolves it with the same verbs available elsewhere, plus any contingency orders pre-set.

**Fogged view (MUST).** `view()` returns a projection of true state with noise, delay, and omissions controlled by observation levels and advisor honesty (sections 14 and 17). The UI MUST consume only `FoggedView`, never `WorldState`. A lint rule forbids importing `WorldState` into `packages/client`, except in the debug overlay, which lives behind a build flag.

## 4. Core Data Model

Implement these shapes in `packages/core/src/state/`. All numbers are plain `number` unless noted. Percent-like values are stored as `0..100` floats; rates (growth, inflation) as percent per annum; ideology axes as `-100..100`.

```ts
// SPEC: identifiers and primitives
type Id<B extends string> = string & { __brand: B };
type ActorId = Id<'Actor'>;   type FactionId = Id<'Faction'>;  type PartyId = Id<'Party'>;
type BillId = Id<'Bill'>;     type NationId = Id<'Nation'>;    type FlagId = Id<'Flag'>;
type EventId = Id<'Event'>;   type SeatId = Id<'Seat'>;        type TreatyId = Id<'Treaty'>;
type Tick = number;           // integer; 1 tick = 1 Term Cycle; sub-steps use tick + fraction in economy only
type Pct = number;            // 0..100 unless noted

// SPEC: root state
interface WorldState {
  version: number;                 // save schema version
  seed: number;                    // master seed
  rng: RngState;                   // all named streams
  tick: Tick;
  phase: Phase;                    // 'Briefing' | 'Agenda' | 'Negotiation' | 'Resolution' | 'Aftermath' | 'Election' | 'GameOver'
  difficulty: DifficultyConfig;
  player: PlayerState;
  nation: NationState;             // the player's country
  world: WorldNations;             // other countries (simplified)
  actors: Record<ActorId, Actor>;
  factions: Record<FactionId, Faction>;
  parties: Record<PartyId, Party>;
  institutions: InstitutionSet;    // legislature, executive, courts, central bank, bureaucracy, press, military
  laws: LawBook;                   // enacted laws + pipeline of bills
  coalition: CoalitionState | null;
  flags: FlagStore;
  pendingDecisions: Decision[];
  scheduled: ScheduledItem[];      // timers: treaties, sunsets, trials, summits
  info: InfoState;                 // intel network, rumors, press, leaks
  dossier: DossierState;           // shadow profile of the player (section 16)
  tension: Record<FactionId, TensionMeter>;
  log: EventLogRef;                // append-only, stored separately in saves
}

// SPEC: player
interface PlayerState {
  actorId: ActorId;                // the leader is also an Actor
  capital: number;                 // political capital (0..cap)
  capitalCap: number;
  attention: number;               // remaining slots this cycle
  attentionMax: number;
  favors: Favor[];                 // IOU ledger (owed to/by)
  health: number; burnout: number; // personal layer (0..100)
  principles: Principle[];         // ideals the player committed to; compromising shifts identity
  slide: number;                   // 'slippery slope' tracker 0..100 (normalization of abuses)
  knowledge: KnowledgeBase;        // persistent across runs (section 17)
}

// SPEC: nation telemetry (ground truth)
interface NationState {
  id: NationId; name: string; population: number;
  econ: {
    gdp: number; gdpGrowth: number; inflation: number; unemployment: number;
    debt: number;               // absolute
    debtToGdp: Pct; deficit: Pct; tradeBalance: number;
    currency: number;           // index, 100 = baseline
    bondYield: number;          // sovereign borrowing cost, percent
    sectors: Record<SectorId, Sector>;
    centralBankRate: number;
  };
  society: {
    stability: Pct; approval: Pct; unrest: Pct; gini: number;
    mediaFreedom: Pct; institutionalTrust: Pct; corruption: Pct;
    regions: Record<RegionId, Region>;  // regional unrest, separatism, governor ambition
  };
  security: { crime: Pct; terrorThreat: Pct; borderTension: Record<NationId, Pct> };
  military: MilitaryState;
}

interface Sector { id: SectorId; output: number; employment: number; growth: number; subsidy: number; tax: number; lobbyPower: Pct; }

// SPEC: actors (people). See section 7 for behavior.
interface Actor {
  id: ActorId; name: string; role: RoleId; partyId: PartyId | null; factionId: FactionId | null;
  alive: boolean; status: 'active' | 'jailed' | 'exiled' | 'dead' | 'defected';
  traits: Traits;                  // TRUE values (hidden from the player by default)
  skills: { negotiation: number; intrigue: number; administration: number; military: number; oratory: number; };
  ideology: Ideology;
  goals: Goal[];                   // ordered; actors pursue these even off-screen
  fears: Fear[]; price: Price;     // what moves them
  memory: MemoryEntry[];           // bounded ring buffer with decay
  relations: Record<ActorId, Relation>;
  secrets: Secret[];
  powerBase: number;               // influence independent of office
  observation: ObservationLevel;   // how much the PLAYER currently knows (0..4)
}

interface Traits {            // each 0..100
  corruption: number; ideologyRigidity: number; ambition: number; courage: number;
  loyalty: number; vanity: number; paranoia: number; competence: number;
  foreignInfluence: number;      // >0 means on someone's payroll
  honesty: number;               // drives advisor lying
}
interface Ideology { economic: number; social: number; national: number; authority: number; }   // -100..100

// SPEC: parties and factions
interface Party {
  id: PartyId; name: string; leader: ActorId; ideology: Ideology;
  seats: number; voteShare: Pct;
  funding: Record<DonorId, number>; cohesion: Pct; redLines: RedLine[]; demands: Demand[];
  inGovernment: boolean;
}
interface Faction {            // non-party power blocs: military, unions, oligarchs, church, press owners, regions
  id: FactionId; kind: FactionKind; name: string; leader: ActorId | null;
  strength: number; loyaltyToPlayer: number; grievances: Grievance[]; resources: number;
}

// SPEC: flags (butterfly system storage)
interface Flag {
  id: FlagId; key: string;          // e.g. 'pardoned:aide:gen_okoro'
  plantedTick: Tick; source: EventId | null;
  subjects: (ActorId | FactionId | NationId | BillId)[];
  strength: number;                 // 0..1, decays by rule
  visible: boolean;                 // does the player know it exists?
  expiresTick: Tick | null; data: Record<string, number | string | boolean>;
}
```

**Invariants (MUST be asserted by a `validateState(state)` function called in tests and in dev builds after every dispatch)**

1. Every `ActorId` referenced anywhere exists in `actors`; dead actors hold no office.
2. Party seats sum to the legislature size; coalition seats equal the sum of member party seats.
3. `debtToGdp` equals `debt / gdp * 100` within epsilon; no negative output, population, or seats.
4. Every flag's `subjects` resolve; expired flags are purged at Aftermath.
5. `capital` is in `[0, capitalCap]`; `attention` is in `[0, attentionMax]`.
6. The state round-trips: `deserialize(serialize(s))` deep-equals `s`.

## 5. Telemetry and Check Resolution Engine

Every uncertain outcome (a persuasion attempt, a vote flip, a coup, a bond auction, a spy mission) goes through ONE resolver in `packages/core/src/checks/`. Dice are only the last step; the state of the nation does most of the work.

**Pipeline (MUST, in this order)**

1. **Build the `CheckSpec`** from the verb, bill, or event template: `{ id, kind, actor, target, base, difficultyClass, tags[], stakes }`.
2. **Collect modifiers** from telemetry curves, actor skills, relationship, flags, spent capital, intel, and the adaptive dossier. Each modifier is `{ source, label, value, visibleToPlayer }`.
3. **Compute the pressure score** `P` (formula below).
4. **Convert to probability** `p` through a deterministic logistic lookup table.
5. **Roll** on the `'checks'` RNG stream and map to an outcome tier.
6. **Emit `CheckResolved`** carrying the full modifier breakdown. The UI "why" tooltip and the post-mortem both read this event.

**Pressure score and probability**

```latex
P = B + \sum_i T_i(\text{telemetry}) + S + C_{spent} + I_{intel} + F_{flags} - R_{hidden} - D_{class} - A_{adapt} \pm V_{event}
```

```latex
p = p_{min} + (p_{max} - p_{min}) \cdot \frac{1}{1 + e^{-P / k}}
```

Implement `1 / (1 + e^(-x))` as a lookup table with linear interpolation (determinism rule 5).

| Term | Meaning | Source |
| --- | --- | --- |
| B | Base for the verb or check kind | `content/verbs`, `content/checks` |
| T\_i | Telemetry modifiers, each a piecewise-linear curve of one metric | `content/telemetry_curves` |
| S | Relevant skill of the acting actor (0..100 scaled to -10..+10) | `actors` |
| C\_spent | Capital spent: diminishing returns, `+8 * ln(1 + spent / 10)` approximated by table | player |
| I\_intel | Bonus from observation level on the target (more knowledge, better targeting) | `difficulty` |
| F\_flags | Sum of flag effects that tag this check (for example `pardoned:aide` gives +6 to "warn of coup") | `flags` |
| R\_hidden | The target's hidden resistance (ideological rigidity, grudge, price mismatch) | `actors` |
| D\_class | Difficulty class penalty (below) | `difficulty` |
| A\_adapt | Penalty from the adaptive dossier when the player repeats a pattern | `dossier` |
| V\_event | Small variance from current volatility (rises in crises) | `world` |

Tunables: `k = 18`, `p_min = 0.03`, `p_max = 0.97`. No check is ever 0% or 100%.

**Outcome tiers (MUST)**

Let `r` be uniform in `[0,1)`.

| Condition | Tier | Typical effect |
| --- | --- | --- |
| `r < 0.12 * p` | Critical success | Full effect plus a bonus flag (a favor, a secret, a rumor in your favor) |
| `r < p` | Success | Full effect |
| `r < p + 0.35 * (1 - p)` | Partial | Reduced effect with a cost or a catch (a concession, a leak risk) |
| `r < 1 - 0.12 * (1 - p)` | Failure | No effect; cost paid; target may remember |
| otherwise | Critical failure | Backfire: exposure, grudge, flag planted against you |

Partial results are where most of the game's tension lives. Every check template MUST define its `partial` and `critical` outcomes in content, never fall back to "nothing happens".

**Difficulty classes (Lobotomy Corporation naming, as a homage)**

Crises, targets, and bills carry a class that sets `D_class` and also decides how much information the player gets up front.

| Class | `D_class` | Example | Info shown up front |
| --- | --- | --- | --- |
| ZAYIN | 0 | Routine committee vote with an allied majority | Full |
| TETH | 6 | Budget passage with one unreliable partner | Most |
| HE | 14 | Pushing a controversial reform against an active opposition | Partial |
| WAW | 24 | Surviving a no-confidence vote after a scandal | Little |
| ALEPH | 36 | Quelling an attempted coup with a split army and a hostile press | Almost none |

A class is revealed only to the extent of the player's observation level. Misjudging a WAW as a TETH is a classic, intended way to lose.

**Derived indices (compute at Briefing, store on state, MUST be unit-tested)**

| Index | Formula sketch | Used for |
| --- | --- | --- |
| Economic Health (EHI) | `0.30*growthScore + 0.20*(100-inflationDev) + 0.20*(100-unemployment*4) + 0.20*(100-debtStress) + 0.10*currencyScore` | Approval drift, bond yield, quotas |
| Unrest Pressure (UP) | `0.35*(100-EHI) + 0.25*gini + 0.20*(100-approval) + 0.20*regionalUnrestMax` | Protest and strike events |
| Coup Risk (CRI) | see section 12 | Coup scenario state machine |
| Credibility (CRED) | rolling average of promise-keeping and statistic honesty, 0..100 | Bond markets, foreign trust, press tone |
| Governability (GOV) | `0.4*coalitionCohesion + 0.3*institutionalTrust + 0.3*bureaucracyCompliance` | Law implementation, vote discipline |

All of the weights above are `(tunable)` in `content/telemetry_curves.yaml`.

**Fog of odds (MUST)**

The player never sees `p` directly by default. What they see depends on the **observation level** (0 to 4) of the *relevant target*:

| Level | Display |
| --- | --- |
| 0 | Word only: Likely / Risky / Long shot / Gamble |
| 1 | A band of about 30 points ("40 to 70%") |
| 2 | A band of about 15 points |
| 3 | Point estimate within 5 points |
| 4 | Exact `p` and the full modifier list |

Displayed noise MUST be deterministic: derive it from `hash(checkId, tick, level)` so reopening the screen does not re-roll the uncertainty (no refresh abuse). Hidden modifiers (`visibleToPlayer: false`) are shown as "?" lines until revealed.

**Worked example (use as a unit test fixture)**

*Persuade the leader of a 6-seat minor party to back the budget.* Base 40. Coalition cohesion is high: +4. Approval is 38%, so the minor party fears the next election: -6. The player's negotiation skill adds +5. The player spends 20 capital: `+8*ln(3) = +8.8`. Observation level 2 on the leader: +3. Flag `broke_promise:minor_party` from two terms ago: -9. The leader's hidden rigidity: -12. Class TETH: -6. Adaptive penalty (the player always buys votes with pork): -4.

`P = 40 + 4 - 6 + 5 + 8.8 + 3 - 9 - 12 - 6 - 4 = 23.8`, so `p = 0.03 + 0.94 * 1/(1+e^(-23.8/18)) = 0.03 + 0.94 * 0.790 = 0.773`. The player at level 2 sees "about 65 to 80%". The test MUST assert the breakdown event lists all nine modifiers with the right signs.

## 6. Verb-Based Action System, Plans, and Contingencies

This is the flexibility core. A **verb** is a data-defined action the player (or any actor) applies to a **target**. Any verb may be tried on any legal target; the *quality* of the outcome depends on telemetry, relationships, flags, and information, not on a hand-authored "correct option".

**Core verb set (MUST ship in v1; all defined in `content/verbs/*.yaml`)**

| Verb | Intent | Typical targets | Key stat | Exposure | Typical cost |
| --- | --- | --- | --- | --- | --- |
| Persuade | Change a position with arguments and framing | Actor, party, public | oratory / negotiation | Low | 1 Attention, 5 to 25 Capital |
| Pressure | Coerce with a threat of cost | Actor, party, faction, nation | intrigue | Medium | 1 Attention, grudge risk |
| Bribe | Buy with money, posts, or favors | Actor, party, faction | negotiation | High if traced | Budget or favor; corruption rises |
| Delay | Stall a process (procedure, review, deal) | Bill, vote, court, nation | administration | Low | 1 Attention; opponents gain time |
| Leak | Release information to the press or an actor | Secret, rumor, press owner | intrigue | Medium (source tracing) | 0 Attention if prepared |
| Investigate | Raise observation level or find secrets | Actor, faction, institution, nation | intrigue | Medium (target may learn) | 1 Attention, Budget |
| Reward | Grant a post, honor, subsidy, or pardon | Actor, party, region | administration | Low | Capital or Budget |
| Isolate | Cut a target's alliances and access | Actor, party, faction | intrigue | Medium | 1 Attention; target tension rises |
| Delegate | Hand a task to a subordinate | Any task | (delegate's skills) | Low | Frees Attention; loses control and tells |
| Bluff | Claim strength or intent you do not have | Actor, nation, market | oratory / intrigue | Medium (if called) | Credibility at risk |
| Concede | Give ground to lower tension or buy time | Any | negotiation | Low | Capital gained or tension reduced; dossier notes weakness |
| Distract | Shift attention to another issue | Press, public, opposition | oratory | Low | Real problem keeps growing |

Also ship these *extended verbs* (MUST, simpler rules): **Appoint, Dismiss, Pardon, Deploy** (forces), **Declare** (speech or emergency powers), **Legislate** (starts the bill lifecycle, section 10), **Negotiate** (opens a bargaining session, section 9), **Summon** (call a meeting), **Arrest** (legal power; huge legitimacy cost when abused), **Audit**.

**Verb definition format (SPEC)**

```yaml
# content/verbs/pressure.yaml
id: pressure
category: coercion
label: Pressure
tags: [coercive, hostile, traceable]
targets: [actor, party, faction, nation]
cost: { attention: 1, capital: 8 }
check:
  kind: contested            # 'simple' | 'contested' | 'none'
  base: 35
  skill: intrigue
  modifiers:
    - { curve: stability_vs_coercion, weight: 1.0 }
    - { actorTrait: courage, sign: -1, weight: 0.3 }   # brave targets resist
    - { actorTrait: paranoia, sign: +1, weight: 0.15 } # paranoid targets fold or lash out
outcomes:
  critical_success: [ { effect: shiftPosition, amount: 2 }, { effect: plantFlag, key: 'coerced:{target}', visible: false } ]
  success:          [ { effect: shiftPosition, amount: 1 }, { effect: adjustRelation, who: target, field: fear, delta: +10 } ]
  partial:          [ { effect: shiftPosition, amount: 1 }, { effect: adjustRelation, who: target, field: resentment, delta: +15 } ]
  failure:          [ { effect: adjustRelation, who: target, field: resentment, delta: +20 }, { effect: addTension, who: targetFaction, delta: +8 } ]
  critical_failure: [ { effect: plantFlag, key: 'blackmail_exposed:{actor}', visible: true }, { effect: spawnRumor, template: 'bully_leader' } ]
exposure: { base: 30, tracedBy: [press, rival_intel] }
dossierSignals: { dirty: +2, forceReflex: +1 }
```

**Effects are typed patches (MUST).** Implement an `Effect` union in `core/src/verbs/effects.ts` with at least: `shiftPosition`, `adjustRelation`, `addTension`, `plantFlag`, `clearFlag`, `modifyMetric`, `grantFavor`, `callFavor`, `spawnRumor`, `revealSecret`, `changeStatus` (jail, dismiss, exile), `scheduleItem`, `transferMoney`, `setObservation`, `startScenario`. Content may only use effects from this union; the schema validator rejects unknown effects.

**Resolution pipeline for one verb (MUST)**

1. **Validate**: phase allows it, target exists and is legal, resources suffice, the player has the *power* to do this (a constitutional or institutional permission). Illegal-but-possible verbs are allowed and carry a **legitimacy cost** and an automatic exposure bonus; never hard-block dirty play, only price it.
2. **Pay costs** (Attention, Capital, Budget, Favors) up front. Refunds happen only through explicit effects.
3. **Run the check** (section 5) unless `check.kind: none`. For `contested`, the target (or the target's side) rolls a counter-pressure and the *difference* feeds `P`.
4. **Apply outcome effects** in listed order.
5. **Exposure and witnesses**: compute who learns what (below).
6. **Emit events** (`VerbApplied`, `CheckResolved`, plus effect events), each with `causedBy` set.
7. **Notify subscribers**: target memory, dossier signals, flags, press.

**Exposure and witnesses (MUST)**

Every verb has `exposure.base`. The chance an observer learns *that it happened* and *who did it* is computed per observer from: observer type (press, rival intel, the target, bystanders), the observer's surveillance strength, the player's `pokerFace` stat, and a trace skill roll. Outcomes: *unseen*, *seen but unattributed* (becomes a rumor), *attributed* (becomes a fact plus a flag). This is what lets the player use proxies and delegates (the dirty work is attributed to the delegate).

**Synergy and combo rules (MUST, data-driven)**

Verbs carry `tags`. A rule file `content/synergies.yaml` lists conditions over recent actions on the same target (within `N` cycles) and the modifier or unlocked option:

```yaml
- id: expose_chain
  when: [ { verb: investigate, target: $T, outcome: [success, critical_success] }, { verb: leak, target: $T } ]
  within: 2
  effect: { checkModifier: { source: 'Evidence in hand', value: +12 }, unlock: 'demand_resignation' }
- id: soften_then_ask
  when: [ { verb: isolate, target: $T }, { verb: persuade, target: $T } ]
  within: 1
  effect: { checkModifier: { source: 'Target has no allies left', value: +8 }, addTension: { who: $T.faction, delta: +6 } }
- id: overplay
  when: [ { tag: coercive, target: $T, count: 3 } ]
  within: 3
  effect: { checkModifier: { source: 'Coercion fatigue', value: -10 }, plantFlag: 'martyr:$T' }
```

Synergies MUST also be able to be *negative* (fatigue, backlash). Seed at least 20 synergy rules.

**Multi-step plans (MUST)**

A `Plan` chains verbs into a scheme the player commits to, paying Attention once per *step group* rather than per verb, in exchange for rigidity.

```ts
// SPEC
interface Plan {
  id: string; name: string;
  steps: PlanStep[];                // ordered; may declare parallel groups
  contingencies: Contingency[];
  abort: Condition[];               // if any holds, cancel remaining steps; refund 50% unspent capital
  budget: { attention: number; capital: number };
}
interface PlanStep {
  id: string; verb: VerbId; actor: ActorRef; target: TargetRef; params?: VerbParams;
  after?: string[];                 // step ids that must have resolved
  delayCycles?: number;
  requires?: Condition[];           // e.g. 'step.leak.outcome in [success]'
}
interface Contingency {
  when: Condition;                  // 'vote.failed', 'actor.general_okoro.status == moving', 'rumor.leak_traced_to_player'
  then: PlanStep[];                 // pre-authorized responses, resolved at a discount, with a rigidity penalty
  priority: number;
}
```

Rules:

- A plan's steps resolve inside the normal Resolution ordering. Contingencies are evaluated after every event; a matching contingency fires once per cycle by default.
- **Rigidity penalty:** contingency steps carry `-4` to `-8` on checks, because they were decided before the facts. **Improvisation bonus:** a step the player *does not* pre-plan, taken in response to a live `Decision`, gets `+3` only if the player has spare Attention (rewarding reserves).
- **Plan B tokens:** a limited resource (1 to 3 per term) that lets a failed step be retried or a fallback step be fired without paying Attention.
- Plans can be *discovered by opponents*: if a plan's steps are exposed (witnessed leaks of its first steps), actors may preemptively counter (section 16).

**Condition language (MUST).** A small typed expression language over state and events: comparisons on telemetry, actor fields, flags, bill status, vote tallies, and event kinds; boolean `and/or/not`. Parse at content-load time into an AST; no `eval`. Provide `explain(condition, state)` so the UI can show why a contingency did or did not fire.

**Contested resolution order (MUST).** In Resolution, queued verbs are sorted by `(priority desc, queuedTick asc, actorId asc)`. Opposing verbs aimed at the same target resolve as a single **contested group**: all pressure scores sum by side, then one roll decides the group's winner, so "two people lobbying the same MP" behaves coherently.

**Natural-language command bar (MAY, after M9).** A text box that parses intents such as *"offer the defense minister a promotion if he stays quiet"* into a draft `Plan`, using a deterministic keyword grammar (verbs, titles, conditionals like *if / unless / after*). It MUST show the parsed plan for confirmation, never execute silently, and MUST NOT call any external service.

**Acceptance tests for this section**

1. For every verb, a table-driven test runs 1,000 seeded resolutions and asserts the five outcome tiers all occur at mid-range `P`.
2. A plan with a contingency fires the contingency only when its condition becomes true, exactly once per cycle, and costs the documented discount.
3. Two opposing verbs on one target produce one contested group with one roll (assert by event log).
4. Removing a verb's YAML file removes it from the UI with no code change.

## 7. Actor Engine: Goals, Memory, Relationships, and Lying Advisors

Every named person is a small agent. They pursue their own goals every cycle, even when the player is not looking, and the world changes because of it. Build this in `core/src/actors/`.

**Actor loop (MUST, runs in Aftermath for every active actor, in sorted ActorId order)**

1. **Perceive**: read what the actor could know (their own observation of events, rumors reaching them through the relationship graph, press). Never read hidden state they could not know.
2. **Update beliefs**: adjust their estimate of the player's strength, honesty, and intentions (`beliefs` block).
3. **Score goals**: each goal has a `utility(state, beliefs)` function from a small library. Pick the top goal whose *preconditions* hold.
4. **Choose an action**: an actor selects from the **same verb set** the player has, filtered by role, then scores candidates with `utility = expectedGain * successChance - cost - riskOfExposure * exposurePenalty`. Add noise by `ambition` and `courage`. Take the best (or, at low `competence`, a top-3 random pick).
5. **Act**: apply through the same verb pipeline (section 6). NPC actions create events and flags exactly like the player's.
6. **Remember**: write memory entries for what they did and what was done to them.

**Goals (SPEC)**

```ts
interface Goal {
  kind: 'gainOffice' | 'keepOffice' | 'enrichSelf' | 'passPolicy' | 'blockPolicy'
      | 'protectFaction' | 'removeRival' | 'avengeSlight' | 'serveForeignPatron'
      | 'survive' | 'seizePower' | 'reformSystem';
  target?: ActorId | FactionId | BillId | OfficeId;
  weight: number;            // 0..1, how strongly they pursue it
  hidden: boolean;           // is it concealed from the player (even at mid observation)?
  deadline?: Tick;
}
```

Goals are generated from traits and circumstances at actor creation and **re-generated** on triggers: promotion, humiliation, being passed over, a patron's death, a coup opportunity (`CRI` high and `ambition` high), a scandal. Cap at 4 live goals per actor.

**Price and fears (SPEC)**

```ts
interface Price { money: number; office: OfficeId[]; policy: PolicyAsk[]; safety: boolean; legacy: boolean; revenge: ActorId[] }
interface Fear { kind: 'exposure' | 'prison' | 'poverty' | 'violence' | 'irrelevance' | 'foreignRetaliation'; severity: number; linkedSecret?: SecretId }
```

A **negotiation offer** is scored against the target's price: how many price dimensions it satisfies, weighted by what the actor values, minus what the offer threatens. This is the backbone of coalition bargaining (section 9) and of Bribe, Reward, and Persuade checks (`R_hidden`).

**Memory (MUST)**

```ts
interface MemoryEntry {
  id: string; tick: Tick; kind: 'promiseMade' | 'promiseKept' | 'promiseBroken' | 'insult'
    | 'favorGiven' | 'favorReceived' | 'betrayal' | 'threat' | 'rescue' | 'exposure' | 'snub';
  other: ActorId | FactionId; magnitude: number;   // -100..100, signed valence
  decayRate: number;                                // per cycle; betrayal decays slowest
  sourceEvent: EventId; known: boolean;             // known = actor is certain it happened
}
```

- Memory is a bounded ring (max 64 entries). Low-magnitude entries evict first; betrayal and rescue entries are *sticky* (never evicted while magnitude > 30).
- `relations[other].trust`, `.respect`, `.fear`, `.resentment`, `.debt` are *derived caches* recomputed from memory plus structural ties (kin, party, patronage). Persist both.
- Memory affects checks through `R_hidden`, price, and willingness to cooperate. A grudge MUST outlast the original context: if the player betrays a minor MP in term 1, a minister who *is that MP's cousin* remembers in term 4.

**Relationship graph (MUST)**

`relations` form a directed weighted graph with typed edges: `kin`, `patron`, `client`, `ally`, `rival`, `lover` (hidden by default), `creditor`, `blackmailer`, `colleague`. Provide graph queries: shortest path between two actors, neighbors by edge type, and `ripple(actor, event, depth=2)`, which spreads a reaction (outrage, loyalty, fear) to neighbors with attenuation. Hitting one node MUST trigger `ripple` for any verb with exposure above threshold.

**Advisors who disagree and sometimes lie (MUST)**

The cabinet and key staff give the player **advice items** each Briefing. An advice item is `{ advisor, claim, recommendedAction, confidence, spin }`.

- Each advisor evaluates the real situation, then distorts it by their **interest** (their goals and fears) and their `honesty`. Distortions are one of: *omit*, *exaggerate*, *understate*, *redirect blame*, *recommend the option that helps them*.
- Lies are detectable: each distortion creates a **tell** the player can learn (a pixel-portrait tell, a contradiction with another advisor, a number that fails a cross-check with an independent source). Observation level and the `Investigate` verb raise the chance the UI surfaces the tell.
- Advisors have **trust** with the player. Overriding them often lowers it and raises `resentment`. Trusting blindly is a dossier signal (`delegation`) that adversaries exploit.
- A *captured* advisor (foreign influence trait above threshold, or blackmailed) can feed the player consistently good advice for several cycles to build credibility, then one fatal piece of bad advice (the **long con**). Implement this as a scripted *behavior mode* an actor can enter, not as an authored scene.

**Off-screen drama (MUST)**

Actors should generate events the player did not cause: a minister quietly builds a power base (`powerBase` rises), two ministers form an alliance, a general courts a party, a rival is indebted to a foreign patron. These appear in the world as **rumors and reports** with fog, and become **facts** only when the player investigates or the situation reaches a head. Rate-limit: at most 3 off-screen plots active at once (tunable) to keep the simulation readable.

**Personality archetype library (content, MUST ship at least 12)**

Examples: *Technocrat* (honest, rigid, low intrigue), *Fixer* (corrupt, loyal to whoever pays), *Zealot* (rigid, high courage, cannot be bribed but can be provoked), *Survivor* (switches sides at the first sign of weakness), *Dynast* (family first), *Reformer* (idealist, vulnerable to scandal), *Soldier* (loyal to institution, dislikes politicians), *Oligarch*, *Populist*, *Spymaster*, *Prelate*, *Dove*. Each archetype is a **trait distribution** used by the generator, not a fixed script, so no two playthroughs have the same cast.

**Acceptance tests for this section**

1. Given a fixed seed and state, an actor with a high-weight `avengeSlight` goal chooses an action targeting the slighter within 3 cycles, and a corresponding memory entry exists.
2. A betrayal memory entry still influences a check against the betrayer's kin 12 cycles later (assert the `R_hidden` breakdown includes it).
3. Over 200 seeded runs, advisors with `honesty < 30` distort at least 40% of items; honest advisors distort below 5%.
4. `ripple` attenuates monotonically with graph distance and never revisits a node.

## 8. Political Systems and Voting Engine

The constitution is **data**, not code. One `Constitution` object configures which offices exist, how seats are won, how laws pass, and how a leader falls. The engine in `core/src/politics/` interprets it. Ship at least four presets modelled on real mechanisms (with fictional country names), and make every rule *reformable* by in-game constitutional amendment.

**Constitution spec (SPEC)**

```ts
interface Constitution {
  regime: 'parliamentary' | 'presidential' | 'semiPresidential';
  headOfState: { elected: 'direct' | 'parliament' | 'electoralCollege' | 'hereditary'; powers: PowerSet; termTicks: number; termLimit: number | null };
  headOfGovernment: { selection: 'partyLeaderMajority' | 'coalitionNegotiation' | 'directElection' | 'presidentAppoints'; powers: PowerSet };
  chambers: Chamber[];                       // 1 or 2
  electoral: Record<ChamberId, ElectoralRule>;
  confidence: { required: boolean; mode: 'simple' | 'constructive'; votesAgainstToFall: 'majority' | 'supermajority' };
  veto: { holder: 'headOfState' | 'headOfGovernment' | 'none'; override: ThresholdRule | null; lineItem: boolean };
  amendment: { threshold: ThresholdRule; extraStep: 'none' | 'referendum' | 'stateRatification' | 'secondChamber' };
  impeachment: { enabled: boolean; initiator: ChamberId; trial: ChamberId | 'court'; threshold: ThresholdRule };
  emergencyPowers: { enabled: boolean; duration: number; renewalThreshold: ThresholdRule; checks: ('court' | 'legislature' | 'none')[] };
  courts: { judicialReview: 'strong' | 'weak' | 'none'; appointment: 'executive' | 'legislature' | 'council' | 'election'; independence: Pct };
  referendum: { enabled: boolean; binding: boolean; initiator: ('government' | 'citizens' | 'opposition')[]; quorum: Pct | null };
  federalism: { enabled: boolean; regions: RegionId[]; reservedPowers: PolicyArea[] };
  snapElection: { whoCalls: 'headOfGovernment' | 'headOfState' | 'automaticOnFailedConfidence'; cooldownTicks: number };
}
```

**Presets (MUST ship; content in `content/constitutions/`)**

| Preset | Real-world mechanism it echoes | Signature mechanics |
| --- | --- | --- |
| Westminster-style | Majoritarian parliament, first-past-the-post | Single-party majorities, whips, confidence votes, snap elections, leadership spills |
| Rhine-style | Proportional parliament with constructive no-confidence | Coalition agreements, 5% threshold, a weak head of state, a strong constitutional court |
| Levant-style | Highly fragmented proportional parliament | Kingmaker micro-parties, frequent collapse, low threshold |
| Presidential-republic | Separation of powers, bicameral legislature, electoral college | Veto and override, divided government, filibuster, impeachment, executive orders |
| Semi-presidential | Dual executive with cohabitation | President vs prime minister conflict, dissolution power, decree powers |

Treat the first two as the M3 targets; the rest arrive in M10.

**Electoral systems (MUST implement as pure functions with golden tests)**

```ts
// SPEC: all return seat allocations; tie-break by larger remainder then by seeded rng stream 'elections'
allocateFPTP(districts, votesByDistrict): Record<PartyId, number>;
allocateDHondt(votes: Record<PartyId, number>, seats: number, threshold: Pct): Record<PartyId, number>;
allocateSainteLague(votes, seats, threshold): Record<PartyId, number>;
allocateMMP(districtResults, listVotes, seats, threshold, overhang: 'compensate' | 'keep'): ...;
allocateIRV(ballots: Ranking[][], districts): ...;           // ranked-choice, elimination rounds
allocateElectoralCollege(statePopularResults, ecVotes, rule: 'winnerTakeAll' | 'proportional'): ...;
```

Golden fixtures (use exactly these in tests): votes `A=100000, B=80000, C=30000, D=20000`, 8 seats, no threshold. **D'Hondt** gives `A4, B3, C1, D0`. **Sainte-Lague** gives `A3, B3, C1, D1`. Also test a 10% threshold: D (8.7% of the vote) is removed before allocation, and Sainte-Lague then gives A4, B3, C1, D0. A 5% threshold removes nobody, so assert that the result is unchanged.

**Voter model for elections (MUST, keep simple in v1)**

1. Voters are aggregated into **blocs** (about 12 to 20 per nation) with an ideology vector, size, turnout propensity, issue weights, and media diet.
2. Each bloc assigns utility to each party: `-distance(bloc.ideology, party.ideology) + incumbencyEffect(EHI, approval) + leaderCharisma + issueSalience * stance + scandalPenalty`.
3. Convert to vote shares by softmax with a `noise` term (higher volatility in crises) and turnout adjustments. Strategic voting under FPTP (voters abandoning hopeless parties) is a tunable factor.
4. Districts get a regional modifier; gerrymandering (below) reshapes district composition.

**Legislative procedure engine (MUST)**

Model each chamber's rules as a small procedure graph that a bill traverses (section 10). Required mechanisms:

| Mechanism | Behavior |
| --- | --- |
| Readings and committee | Stages with amendment windows; committee chairs can delay |
| Filibuster and cloture | A minority can block unless a cloture threshold (for example 60%) is met; costs the minority Capital, or time for everyone |
| Supermajority | Amendments and overrides require thresholds from the constitution |
| Confidence vote | Tying a bill to confidence forces rebels to choose between the bill and an election |
| Constructive no-confidence | A government falls only if a successor is simultaneously elected, which makes opposition coordination a mini-game |
| Veto and override | Executive veto; override by threshold; line-item veto if allowed |
| Impeachment | Initiation, trial, thresholds, public opinion sensitivity |
| Snap election | A weapon (call it when polls are good) and a risk (it can backfire) |
| Cohabitation | Different-party president and prime minister split powers and block each other |
| Referendum | Escape hatch or trap; turnout and framing matter; may be non-binding |

**Whip count and vote resolution (MUST)**

For each legislator `i` and bill `b`, compute a support score and convert it to a probability:

```latex
s_{i,b} = w_1\,\text{ideoFit}_{i,b} + w_2\,\text{partyWhip}_i + w_3\,\text{constituency}_i + w_4\,\text{deal}_{i,b} + w_5\,\text{trust}_{i,player} + w_6\,\text{donors}_i + w_7\,\text{pressure}_{i}
```

`p_yes = logistic(s / k_vote)`. Weights are `(tunable)` and differ by archetype (a Zealot has a high `w_1`, a Fixer a high `w_4`).

- **Party discipline:** the party whip pulls members toward the party line by `whipStrength * cohesion`; rebels are counted deterministically from the `'votes'` stream in sorted member order.
- **Whip count screen data (MUST output):** each legislator is categorized `Yes (p>0.8)`, `Lean Yes`, `Undecided`, `Lean No`, `No (p<0.2)`, plus a **Buyable** tag if the cheapest satisfying offer is below the player's current means, and an **Unknown** tag if observation level is too low to see their position. The UI shows these under fog.
- **Resolution:** at vote time, each legislator votes yes if `rng('votes').next() < p_yes`, with absences and abstentions modelled as a function of `courage` and political risk. Record `VoteHeld` with the full roll-call.

**Dirty electoral and procedural tools (MUST, as verbs or bill clauses, each priced with exposure and legitimacy cost)**

- Gerrymandering and redistricting (FPTP and district systems): shifts seat expectation at the cost of `courtIntervention` risk and `mediaFreedom`-linked exposure.
- Ballot access, voter ID, and registration rules: change turnout by bloc; legal challenges follow.
- Election timing manipulation: call a snap election, postpone one under emergency powers (huge legitimacy cost).
- Committee rigging: pack a committee with allies or schedule it at inconvenient times.
- Patronage to swing members, procedural stalling, and manufactured crises to justify emergency powers.

**Acceptance tests for this section**

1. The golden electoral fixtures above pass exactly; allocations always sum to the seat total.
2. A constructive no-confidence vote fails when no successor wins a majority, even if a majority opposes the government.
3. Two chambers with an override threshold of two thirds produce the correct override outcomes on a 30-case table.
4. For a fixed seed, repeated whip-count computation returns identical categorizations (no RNG used in preview); the actual vote consumes the RNG only once per legislator.

## 9. Coalition Bargaining

This system is the heart of the game, so it gets a real model, not a slider. Build it in `core/src/coalition/`. A coalition is a **contract** between parties with clauses, trust, and exit conditions that every partner tracks.

**Party decision model (MUST)**

Each party evaluates any proposed deal with a utility function. It accepts if `U >= reservation`.

```latex
U_{party} = \sum_{k \in \text{issues}} w_k \cdot sat_k(offer_k) + O_{office} + L_{leaderEgo} - E_{electoralRisk} - \infty \cdot \mathbb{1}[\text{red line crossed}]
```

```latex
\text{reservation} = U_{\text{outside option}} + \text{riskPremium}(\text{trust}_{player}, \text{leaderParanoia})
```

| Term | Meaning |
| --- | --- |
| `w_k`, `sat_k` | Weight the party places on issue `k` and how satisfied it is with the offered position (distance on ideology axes or on a concrete clause) |
| `O_office` | Value of portfolios, offices, and patronage, roughly proportional to seat share within the coalition (Gamson's law), adjusted by leader greed |
| `L_leaderEgo` | Personal ambition and slights (the leader wants the foreign ministry and to be seen as a winner) |
| `E_electoralRisk` | Expected vote loss from association with the player (low approval or past broken promises raise it) |
| Red line | A hard constraint (for example "no tax increase", "no coalition with Party X"); crossing it forces `U` to negative infinity |
| Outside option | The best alternative: joining the opposition's bloc, staying out and extracting concessions, or triggering new elections |

**Coalition formation algorithm (MUST, runs after elections and after any collapse)**

1. **Choose the formateur**: the constitution says who (largest party, head of state's pick, or the player if they won an outright majority).
2. **Enumerate feasible sets**: with up to 8 parties, enumerate all 2^n subsets; keep those whose seats reach the majority threshold.
3. **Score each set**: `score = -ideologicalSpread - redLineConflicts*100 - egoConflicts*10 + (minimalWinning ? 8 : 0) + connectedness bonus`. *Connectedness* means no party sits between two partners on the main ideology axis without being included.
4. **Present the top 3 to 5 sets** to the player as starting positions (fogged: hidden red lines are shown as "?" until investigated).
5. The player runs **negotiation sessions** with each target party (below). The deal is struck when every party in the set accepts the package.
6. If formation fails after the constitutional deadline, trigger the fallback: minority government, grand coalition, caretaker, or new elections.

**Negotiation session (MUST; a mini-loop inside the Negotiation phase)**

```ts
// SPEC
interface NegotiationSession {
  id: NegotiationId; parties: PartyId[]; issues: Issue[];      // portfolios, policy clauses, budget lines, appointments, pardons
  round: number; maxRounds: number;                              // default 6; each round costs 1 Attention
  positions: Record<PartyId, Record<IssueId, Position>>;         // current offers
  leverage: Record<PartyId, number>;                             // power index + outside option strength
  pressure: { clock: number; mediaHeat: number };                // time pressure shapes concessions
  log: NegotiationMove[];
}
type NegotiationMove =
  | { t: 'Offer'; to: PartyId; issue: IssueId; position: Position }
  | { t: 'Counter'; from: PartyId; issue: IssueId; position: Position }
  | { t: 'Package'; items: { issue: IssueId; position: Position }[] }   // logrolling: trade issues across the table
  | { t: 'Threat'; verb: VerbId; target: PartyId }
  | { t: 'Sweetener'; kind: 'post' | 'money' | 'favor' | 'pardon'; value: number }
  | { t: 'WalkAway' } | { t: 'Accept' } | { t: 'Bluff'; claim: string };
```

- Each round, every party AI responds: accept, counter (it asks for the issue with the largest `w_k * shortfall`), or stall. **Logrolling** is encouraged: a party that cares about issue A and is neutral on B will trade B for A.
- **Bluffing and threats** are checks (section 5). A called bluff damages credibility with that party and anyone who hears.
- **Time pressure** lowers reservation values for weak parties and raises them for parties with strong outside options.
- The UI shows each party's **last known position** and a **confidence meter** on whether they would accept; hidden red lines remain hidden until probed (Investigate, or a failed offer that triggers a hard refusal).

**Coalition agreement as a contract (SPEC)**

```ts
interface CoalitionState {
  members: PartyId[]; formedTick: Tick; seats: number;
  clauses: Clause[]; trust: Record<PartyId, number>;           // 0..100 per partner
  portfolios: Record<OfficeId, PartyId>; exitTriggers: ExitTrigger[];
  history: CoalitionEvent[];
}
interface Clause {
  id: string; kind: 'policy' | 'portfolio' | 'consultation' | 'veto' | 'spending' | 'sunset' | 'secret';
  owner: PartyId | 'all'; text: string;                        // human-readable
  test: Condition;                                             // machine check, evaluated each cycle
  deadline?: Tick; severity: number;                           // 1..10 how bad a breach is
  visible: boolean;                                            // secret side-deals exist and can leak
}
interface ExitTrigger { party: PartyId; when: Condition; reason: string; }
```

- **Compliance engine (MUST):** each cycle, evaluate every clause's `test`. A failed test creates a `ClauseBreached` event with the responsible party. The player may breach on purpose (a verb), at a cost.
- **Trust (MUST):** `trust[p]` rises with kept clauses, favors, and honored consultation; falls with breaches (`-severity * 3`), unilateral action on shared issues, and leaks of secret clauses. It feeds the party utility (`riskPremium`) and the check modifier for dealing with that party.
- **Reaction ladder (MUST):** a partner who feels wronged escalates through *private complaint, public warning, ultimatum with a deadline, boycott of key votes, ministers resign, exit and vote against the government*. Each step is an event the player can intercept with verbs. Partners with high `ego` skip steps; partners with low `courage` stall at warnings.
- **Secret side-deals (MUST):** clauses with `visible: false` exist. If one leaks, every party that was excluded recalculates trust. This is a core betrayal engine.
- **Adaptation hook (section 16):** after the player breaks two or more clauses, new coalition partners demand **exit clauses and upfront payment** automatically.

**Power indices and the kingmaker mechanic (MUST)**

Compute and expose a **Banzhaf power index** (and optionally Shapley-Shubik) for every party under the current seat distribution and majority rule, because *seat count is not power*. The UI shows each party's pivotality.

Golden fixture: seats `A=40, B=30, C=20, D=10`, quota 51. Banzhaf swing counts are `A=5, B=3, C=3, D=1` (total 12), so the normalized indices are `A=0.417, B=0.25, C=0.25, D=0.083`.

- A tiny party with a high index is a **kingmaker**: it can demand portfolios and policy far above its size. The player chooses to **feed** it, **replace** it by courting another partner, **split** it (poach its members), or **call its bluff** with a snap election.
- Recompute the index whenever seats change (defections, by-elections, expulsions).

**Fragmentation dynamics (MUST)**

- **Party cohesion** `0..100` drops when the player pushes policies against the party's ideology, when scandals hit, and when ambitious deputies see opportunity. Below a threshold (tunable, default 35), a **faction** may split off with a share of seats.
- **Poaching:** verbs (`Reward`, `Persuade`, `Bribe`) targeting individual legislators can move them across parties; poaching damages the victim party's trust in you and raises `E_electoralRisk` for the poached.
- **Mergers and new parties:** two parties with a close ideological distance and low rivalry may merge; an outsider populist can found a new party when unrest and distrust are high (links to section 15).
- **Expulsions:** the player (or a party leader) can expel a member, which changes seat counts and may free them to cause trouble.

**Acceptance tests for this section**

1. The Banzhaf fixture above passes exactly.
2. For a seeded 6-party parliament, the formation algorithm returns only sets that reach the majority and never includes a pair that violates a mutual red line.
3. Breaching a `severity: 8` clause lowers that partner's trust by at least 20 and starts the reaction ladder at *public warning* or higher.
4. A leaked `visible: false` clause lowers trust among all excluded parties in the same cycle and creates a `ScandalLeak` flag.
5. A negotiation with unlimited rounds terminates (the AI never loops); with `maxRounds` reached it ends in `WalkAway` or `Accept` deterministically.

## 10. Lawmaking Pipeline

A bill is a **playable object**: the player drafts it from clauses, fights over its amendments, wins or buys the votes, survives the courts, and then watches the bureaucracy and the economy bend it over several terms. Build in `core/src/law/`.

**Bill lifecycle (state machine, MUST)**

```text
Draft -> CabinetClearance -> Introduced -> Committee -> Debate/Readings -> VoteChamber1
   -> (VoteChamber2 | Reconciliation) -> ExecutiveAction(sign | veto | pocket) -> [Override?]
   -> JudicialReview(upheld | struck | narrowed) -> Enacted -> Implementation -> LongTail -> (Sunset | Repeal | Amended)
  any stage -> Withdrawn | Killed(by procedure, vote, court, timeout)
```

Each transition is a command plus a check or a vote, and emits events. Stages and their gating come from the `Constitution` (section 8), so the same bill moves differently under different regimes.

**Bill and clause model (SPEC)**

```ts
interface Bill {
  id: BillId; title: string; sponsor: ActorId; ministry: OfficeId;
  clauses: ClauseInstance[]; amendments: Amendment[];
  status: BillStatus; stageHistory: StageEntry[];
  constitutionalRisk: number;          // computed 0..100, drives judicial review
  publicSalience: number;              // 0..100
  tags: string[];                      // 'tax', 'security', 'labor', 'rights', 'energy', ...
  riders: ClauseInstance[];            // pork or poison pills attached by anyone
  sunsetTick: Tick | null;
}
interface ClauseDef {                  // content/clauses/*.yaml
  id: string; area: PolicyArea; label: string;
  params: ParamDef[];                  // e.g. { name: 'rate', min: 0, max: 40, step: 0.5, default: 15 }
  effects: EffectCurve[];              // what it does over time (below)
  ideology: Ideology;                  // where the clause sits on each axis, used by the whip model
  winners: GroupRef[]; losers: GroupRef[];
  enforcement: { cost: number; compliance: number };
  loopholes: Loophole[];               // exemptions the player may add or that others may demand
  constitutionalRisk: number;
}
interface ClauseInstance { def: string; params: Record<string, number | string>; exemptions: string[]; enforcementLevel: 'lenient' | 'standard' | 'strict'; }
```

**Drafting (MUST)**

- The Draft UI lets the player pick a template or start empty, add clauses from a categorized menu, set each clause's parameters (rates, thresholds, caps), choose an enforcement level, add exemptions, set a **sunset date**, and attach riders.
- A live **Impact Preview** shows projected effects under fog: short-term numbers are fairly reliable, long-term numbers are shown as wide ranges (Observation level and advisor quality narrow them). Hidden second-order effects are *not shown* but are simulated.
- A **Coalition Fit** readout flags clauses that cross a partner's red line or lie far from their ideology, with the likely whip impact.
- **Constitutional Risk** is computed from clause tags (rights, federalism, retroactivity, delegation) and displayed as a band.

**Committee and amendments (MUST)**

- Committee chairs (actors) can delay, schedule, or hold hearings. Each is a verb target.
- Actors attach **amendments** that pursue their goals: *softening* (reduce a parameter), *carve-out* (add an exemption for a donor or region), *pork* (unrelated spending for votes), *poison pill* (a clause that makes the bill toxic to a partner or to the courts), *sunset*, and *delay*.
- The player may accept, reject, or counter-amend each. Accepting pork buys a vote but raises corruption perception and lowers fiscal health; rejecting a poison pill may cost the sponsor's goodwill.
- Amendments are generated from the actors' goal engine (section 7), not from a fixed table.

**Debate and speeches (MUST, lightweight)**

At the Debate stage, the player may spend Attention on a **speech**. Pick a tone (*technical*, *emotional*, *partisan*, *conciliatory*). The speech is a check against the swing bloc's media diet and trust; success shifts `constituency` and `publicSalience`. Opposition leaders speak too, with their own checks, creating a small tug of war that shifts whip scores before the vote.

**Vote (MUST)**

Use the whip engine in section 8. The player sees the whip count with fog and may use verbs (Persuade, Bribe, Pressure, Delay) in the Negotiation phase to move it before Resolution. A bill may be tied to **confidence** to discipline rebels at the price of risking the government.

**Executive action and judicial review (MUST)**

- Under presidential or semi-presidential rules, the executive may sign, veto (with override thresholds), or let the bill lapse.
- **Judicial review** probability of strike-down:

```latex
p_{strike} = \text{clamp}\big( 0.01 \cdot \text{constRisk} \cdot (0.3 + 0.7 \cdot \text{independence}/100) + \text{ideologyGap}_{court,bill} \cdot 0.002 - \text{courtPackedBonus}, 0.0, 0.95 \big)
```

- Outcomes: *upheld*, *struck* (the bill dies), *narrowed* (clauses removed). The player's responses: **obey**, **redraft**, **pack or reform the court** (legitimacy and `institutionalTrust` cost, backlash flags), **ignore the ruling** (rule-of-law collapse path with civil-military and press consequences).

**Implementation (MUST)**

Passing a law does not make it happen. Each enacted clause has an **implementation fidelity** `f` in `[0,1]`:

```latex
f = \text{clamp}\big( \text{bureaucracyCompliance} \cdot \text{capacity} \cdot (1 - \text{corruptionLeak}) \cdot \text{ministerCompetence} + \text{enforcementBoost} - \text{lobbyDrag} \big)
```

Effective effect = nominal effect times `f`. The bureaucracy can **slow-walk**, **quietly sabotage** (if loyalty to a hostile faction is high), or **creatively reinterpret** (a clause drifts toward the ministry's preferences). The player can respond with `Audit`, `Appoint`, `Dismiss`, `Reward`, or by adding enforcement budget. Fidelity is **fogged**: the minister's report may overstate it.

**Long-tail effects (MUST)**

Every clause's `effects` are time-phased curves that apply deltas to telemetry **and** plant flags:

```yaml
# content/clauses/fuel_subsidy_cut.yaml
id: fuel_subsidy_cut
area: energy
label: Cut fuel subsidy
params: [ { name: cutPct, min: 5, max: 100, step: 5, default: 30 } ]
tags: [tax, energy, regressive]
ideology: { economic: +35, social: 0, national: 0, authority: 0 }
winners: [ treasury, urban_middle ]
losers: [ rural_poor, transport_sector ]
effects:
  - { at: 0, metric: econ.deficit, delta: '-0.04 * cutPct' }              # immediate fiscal gain
  - { at: 0, metric: society.approval, delta: '-0.05 * cutPct', bloc: rural }
  - { at: 1, metric: society.regions.rural.unrest, delta: '+0.10 * cutPct', hidden: true }
  - { at: 1, plantFlag: { key: 'subsidy_cut:rural_anger', strength: 0.6, visible: false } }
  - { at: 2, metric: econ.inflation, delta: '+0.03 * cutPct', hidden: true }   # transport cost pass-through
  - { at: 3, chance: 0.35, startScenario: 'populist_outsider_rise', requires: 'flag(subsidy_cut:rural_anger) and approval < 45' }
```

- Time `at` is in cycles after enactment. `hidden: true` effects are simulated but not previewed.
- Effects can be **conditional** (an `if` expression over state) and **probabilistic** (a seeded chance), and may *start scenarios* (section 15). This is how "a small cut becomes a coup three terms later".
- Provide a **Law History** screen listing each enacted law, its projected vs actual effects, and which flags it planted (visible ones only).

**The budget (special bill, MUST)**

The annual budget is a mandatory bill with line items (ministries, subsidies, interest, defense, transfers) and revenue assumptions. Failure to pass triggers the constitution's fallback: shutdown, last-year rollover, or government fall. Revenue forecasts are produced by the finance minister and may be **optimistic** (a fogged, possibly lying input), which is a standard way to hide a deficit until bond markets notice.

**Terms, sunsets, repeal, emergency decrees (MUST)**

- Sunset clauses auto-expire laws; renewal is a new vote.
- Repeal is a bill. Repealing a popular law is a dossier signal.
- Emergency decrees bypass the legislature for `duration` cycles under the constitution's checks. Each use raises `slide` (the slippery-slope tracker) and lowers `institutionalTrust`; the player's staff begin to expect it.

**Acceptance tests for this section**

1. A bill that fails a vote stays in `Killed` and cannot be re-introduced the same cycle.
2. `fuel_subsidy_cut` with `cutPct = 40` produces the documented deficit change at cycle +0 and the hidden unrest delta at +1, and the `subsidy_cut:rural_anger` flag exists but `visible: false`.
3. Judicial review with `independence = 90` and `constRisk = 70` strikes down at the computed probability within sampling tolerance over 2,000 seeded runs.
4. Implementation fidelity `f = 0.5` halves the effective effect; the minister's report shows a higher number when the minister's `honesty < 40`.

## 11. Economy and World Simulation

The economy is a compact, coupled macro model, not a spreadsheet of unrelated meters. It must be simple enough to tune and explain, yet rich enough that policy trade-offs (growth vs equality, short term vs long term) and the bond market behave like a *silent opponent*. Build in `core/src/economy/`. The model runs on monthly sub-steps (3 per cycle).

**State recap.** Sectors (agriculture, industry, energy, tech, finance, services, public) each hold `output`, `employment`, `growth`, `tax`, `subsidy`, `lobbyPower`. Macro aggregates are in `NationState.econ` (section 4).

**Update order per sub-step (MUST, fixed and documented)**

1. Apply scheduled **policy effects** (section 10) and active shocks.
2. **Sector growth** and **GDP**.
3. **Labor market** (unemployment).
4. **Inflation**.
5. **Central bank** rate decision (every 3 sub-steps, that is, once per cycle; emergency meetings allowed).
6. **Fiscal flows** (revenue, spending, deficit, interest).
7. **Debt** and **bond yield**.
8. **Currency** and **trade balance**.
9. **Derived indices** (EHI, UP, CRED; section 5) and society drift (approval, unrest, gini).
10. **Validation and clamping**.

**Core equations (MUST; coefficients are `(tunable)` in `content/economy.yaml`)**

Sector growth for sector `s`:

```latex
g_s = g^{base}_s + \alpha_1 \cdot demand_s + \alpha_2 \cdot invest_s - \alpha_3 \cdot taxBurden_s + \alpha_4 \cdot subsidy_s + \alpha_5 \cdot globalDemand_s - \alpha_6 \cdot unrestDrag + \epsilon_s
```

Output gap, Okun's law, and a Phillips-style inflation update:

```latex
gap = \frac{GDP - GDP^{potential}}{GDP^{potential}}, \qquad \Delta u = -0.4\,(g - g^{pot}), \qquad \pi_{t+1} = \pi_t + 0.25\,gap + 0.10\,\Delta fx + 0.15\,energyShock - 0.20\,(i - i^{neutral}) + \eta
```

Central bank (Taylor-type rule with independence `I` in `[0,1]`):

```latex
i^{taylor} = r^* + \pi + 0.5\,(\pi - \pi^*) + 0.5\,gap, \qquad i = I \cdot i^{taylor} + (1 - I) \cdot i^{player}
```

Fiscal and debt dynamics:

```latex
Rev = \sum_s taxRate_s \cdot output_s \cdot compliance, \qquad Def = Spend + i_{eff} \cdot Debt - Rev, \qquad Debt_{t+1} = Debt_t + Def
```

Sovereign bond yield (the silent opponent):

```latex
y = i + \rho, \qquad \rho = \rho_0 + \beta_1\,\max(0, \tfrac{Debt}{GDP} - 0.6)^{1.5} + \beta_2\,Def/GDP + \beta_3\,(100 - CRED) + \beta_4\,(100 - stability) + \beta_5\,\pi_{excess}
```

Implementation notes: avoid fractional-power `pow` in simulation code (determinism rule 5); use a lookup table for the `x^1.5` term or an integer-friendly approximation, and unit-test it.

**Notation.** Percent-valued state fields are stored as 0..100, but the equations above use ratios where written: `Debt/GDP` means `debtToGdp / 100` (so `0.6` is 60%). `Δfx` is currency *depreciation* in percent, positive when the currency weakens, so depreciation raises inflation. Unit-test these conversions.

**Bond market behavior (MUST)**

- **Debt spiral:** when `y` exceeds nominal growth for several sub-steps, interest cost grows faster than output; raise a `DebtSpiralWarning` event and, if unaddressed, an auction failure or IMF-style intervention scenario.
- **Pricing in reputation:** `CRED` is fed by the dossier (section 16). A leader known for serial deficit spending pays the premium *before* the next stimulus.
- **Auction events:** each cycle the treasury rolls over debt. If `y` crosses a threshold, a rollover shortfall forces emergency austerity, central bank monetization (inflation and independence cost), or default.

**Currency, trade, and shocks (MUST)**

- `currency` index responds to interest differentials versus a world rate, `tradeBalance`, `CRED`, and capital flight from instability. Devaluation lifts exports but passes into `inflation` through the `0.10 * Δfx` term and raises the real cost of foreign-denominated debt.
- **Trade:** tariffs and sanctions modify sector export demand (`globalDemand_s`). Partners react in the world AI (section 13).
- **Shocks** are systemic events (section 15) drawn with probabilities scaled by `volatility`: commodity price swing, global recession (comes from the world simulation, not a dice roll), banking crisis (driven by a hidden `bankFragility` variable that rises with credit booms and falls with regulation), pandemic, natural disaster, cyberattack on infrastructure. Each shock defines which sectors and metrics it hits and over how many cycles.

**Policy levers the player can pull (MUST; each is a clause or a verb effect)**

Income, corporate, consumption, and sector-specific taxes; subsidies; tariffs; minimum wage; labor regulation; central bank appointments and independence; privatization or nationalization (changes sector `lobbyPower`, corruption exposure, and efficiency); infrastructure and education spending (slow, high long-run growth); welfare transfers (affect `gini`, approval, deficit); capital controls (stabilize currency, hurt `CRED`); price controls (short-term approval gain, long-term shortages).

**Official statistics and fog (MUST)**

- The player sees `reportedMetric = trueMetric + lag + bias + noise`. `lag` is 0 to 2 cycles by statistics-agency quality; `bias` is set by the minister's incentives (a minister who fears dismissal may *massage* growth or unemployment); `noise` shrinks as observation and independent sources increase.
- `Audit` and foreign institutions (IMF-style reports, rating agencies, independent think tanks) provide second opinions. Disagreement between sources is itself a clue and an event.
- When truth surfaces after a long gap (**the numbers were wrong**), apply a `CRED` penalty proportional to the gap and the player's involvement.

**Nation templates for initial conditions (MUST, in `content/nations/`)**

| Template | Traits | Initial pressure |
| --- | --- | --- |
| Developed service economy | High GDP per capita, low growth, high debt tolerance, aging population | Pension and debt politics |
| Emerging manufacturer | Fast growth, credit boom risk, uneven regions | Inequality and bank fragility |
| Resource exporter | Commodity-dependent, strong oligarch faction, weak institutions | Price shocks and corruption |
| Fragile post-conflict state | Low stability, strong army, weak currency | Coup risk and aid dependence |

The procedural generator samples ranges around a template and rolls a seed-determined cast (section 7).

**Stability and numerical safety (MUST)**

- Clamp every metric to a documented range; smooth large moves with an EMA (`x = x + 0.6*(target - x)`); cap per-cycle change per metric (for example inflation changes at most 6 points per cycle without a flagged crisis).
- Never allow `NaN` or `Infinity`: wrap each step with `assertFinite`; on failure, dump state and fail fast in dev, clamp and log in release.

**Acceptance tests for this section**

1. **Neutral-policy steady state:** from each template, with no player action and no shocks, 100 cycles keep every metric inside its documented range.
2. **Sign tests:** raise the policy rate and assert inflation falls and growth falls with the expected lags; cut taxes and assert deficit rises and growth rises; devalue and assert inflation rises.
3. **Debt identity:** after every sub-step `debtToGdp == debt / gdp * 100` within epsilon.
4. **Fuzz:** 10,000 seeded random policy sequences over 40 cycles never produce `NaN`, negative GDP, or negative population.
5. **Bond spiral:** a scripted profligate run with `CRED` decaying produces a `DebtSpiralWarning` before any rollover failure.

## 12. Military, Tactics, and Civil-Military Relations

The military is both a **tool** and a **threat**. v1 has no real-time or grid combat; it has an abstract **operations layer** (the "tactics" in the game) resolved by the check engine, plus a deep **civil-military tension model** that produces coup risk. Build in `core/src/military/`.

**Military state (SPEC)**

```ts
interface MilitaryState {
  branches: Record<BranchId, Branch>;      // army, navy, airForce, gendarmerie, intelligence, presidentialGuard
  budget: number; budgetShare: Pct;        // of GDP and of spending
  conscription: 'volunteer' | 'selective' | 'universal';
  doctrine: 'territorialDefense' | 'expeditionary' | 'counterInsurgency' | 'deterrence' | 'internalSecurity';
  nuclear: { has: boolean; doctrine: 'none' | 'minimum' | 'firstUse'; command: ActorId | null } | null;  // MAY, optional module
  officerCorps: { factions: OfficerFaction[]; cohesion: Pct; politicization: Pct; discontent: Pct };
  commanders: ActorId[];                   // generals and admirals are Actors (section 7)
  coupProofing: { counterbalance: number; purgeScars: number; politicalCommissars: number; rotation: number };
  deployments: Deployment[];
}
interface Branch {
  id: BranchId; size: number; quality: number; readiness: Pct; equipment: Pct; morale: Pct;
  loyalty: Record<ActorId | 'player' | 'state', number>;   // loyalty to whom: the player, the constitution, a commander
  procurementQueue: ProcurementItem[]; stationedRegion: RegionId | null;
}
```

**Operations layer (MUST)**

The player assigns a **mission** to branches and a commander. Mission types (data-driven): *border defense, peacekeeping, expeditionary strike, proxy support, counter-insurgency, internal security, disaster relief, naval blockade, evacuation, show of force, coup suppression*.

Combat strength per side (simplified Lanchester-style model):

```latex
Power = size \cdot quality \cdot \frac{readiness}{100} \cdot \frac{equipment}{100} \cdot logistics \cdot moraleFactor \cdot (1 + intelAdv) \cdot terrainMod \cdot (0.8 + 0.4 \cdot \frac{cmdSkill}{100})
```

```latex
R = \frac{Power_{us}}{Power_{them}}, \qquad P = \frac{1}{1 + e^{-k_{war} \ln R}} \text{ then fed into the check pipeline (section 5) as base } B
```

- Mission results use the standard tiers. Each tier maps to **objective achieved, casualties, cost, escalation, and political fallout** (domestic approval, international reaction, army morale).
- **Escalation ladder (MUST):** each mission can shift `borderTension` and trigger responses from the target nation's AI (section 13). Show of force, skirmish, limited war, full war are distinct states with different costs.
- **War weariness:** casualties and duration raise `unrest`, lower `approval`, and raise `officerCorps.discontent` if the mission is seen as politically driven.
- **Logistics:** deploying far from home divides `logistics` by distance factor; allied bases and treaties raise it.
- **Intel advantage:** from section 14; good intel can swing a mission more than raw force.

**Procurement, conscription, doctrine (MUST)**

- Procurement items take cycles to deliver and carry corruption risk (kickbacks to generals or oligarchs, which also create secrets and flags).
- Conscription raises `size` and lowers `quality` and approval among affected blocs; volunteer forces are smaller and costlier but cohesive.
- Doctrine shifts mission bonuses and which scenarios the military is *comfortable* with (an internal-security doctrine makes the army more willing to repress protests and more likely to meddle in politics).

**Civil-military tension model (MUST)**

`officerCorps.discontent` is driven by a weighted sum of: budget cuts below expectations, pay arrears, humiliating defeats, civilian interference in promotions, perceived corruption of politicians, casualties for unpopular wars, and purges of respected officers. It decays slowly.

**Coup Risk Index (CRI) (MUST, 0..100, recomputed every Briefing, stored on state)**

```latex
CRI = \text{clamp}\big( w_1 \cdot discontent + w_2 \cdot (100 - legitimacy) + w_3 \cdot maxCommanderAmbition + w_4 \cdot opportunity + w_5 \cdot foreignBacking - w_6 \cdot coupProofing - w_7 \cdot counterintel \big)
```

where `legitimacy = 0.4*institutionalTrust + 0.3*approval + 0.3*(100 - corruption)`, and `opportunity` rises with `unrestPressure`, divided government, and a leader who is abroad or ill.

Here `coupProofing` is one aggregate score (a weighted sum of `counterbalance`, `politicalCommissars`, and `rotation`; `purgeScars` is tracked separately and raises paranoia and false positives), and `counterintel` is the counterintelligence investment level. Both are scaled to 0..100 before use.

**Coup-proofing options (each has a cost; no free lunch, MUST):**

| Tactic | Effect | Cost |
| --- | --- | --- |
| Counterbalancing (parallel guard or gendarmerie) | Reduces CRI, raises rebel difficulty | Budget; rivalry between branches; guard becomes its own threat |
| Purge | Removes ambitious officers | Lower competence and morale; martyr flags; purge scars raise future paranoia |
| Political commissars | Loyalty monitoring | Resentment; slows decisions |
| Rotation of commands | Prevents power bases | Lower readiness; officers feel insecure |
| Patronage and perks | Buys loyalty | Budget; corruption; dependency (they expect it) |
| Counterintelligence | Detects plots earlier | Budget; privacy and press backlash; false positives |

**Coup scenario state machine (MUST; section 15 provides the shared scenario framework)**

```text
Latent --(CRI > 40 and an ambitious commander)--> Grievance
Grievance --(trigger: humiliation, purge, scandal, protest wave)--> PlotForming
PlotForming --(recruitment checks each cycle; detection roll vs counterintel)--> Recruiting
Recruiting --(enough units loyal to the plotter; foreign signal; window opens)--> DecisionPoint
DecisionPoint --(go | postpone | abort)--> Execution
Execution --> Outcome { Success | Failure | CivilWar | Negotiated }
```

- Each state transition emits an **early-warning artifact** the player may notice: a rumor, an anomaly in a deployment report, an advisor's slip, a missing officer at a ceremony, a pixel-portrait tell. Good intel turns these into actionable certainty.
- **Player interventions by stage:** Grievance (reward, reform, share power), PlotForming (investigate, isolate, reassign, arrest with evidence), Recruiting (counter-recruit loyal units, call allies), DecisionPoint (pre-emptive strike, negotiate, flee plan), Execution (rally loyal units, call the public, foreign help).
- **Execution resolution:** compare loyal vs rebel `Power` in the capital and key sites (broadcast station, airport, presidential palace, parliament) over 3 sub-rounds, each a check, with public reaction (protest or acceptance) and foreign recognition as modifiers. An **orders refused** check applies to units told to fire on civilians: loyalty, morale, and legitimacy decide if the army obeys.
- **Civil coup and soft coup (same framework, different actors):** general strike and mass protests (civil), or a leadership spill and procedural removal inside the player's own party (political). See section 15.

**Acceptance tests for this section**

1. With discontent at 80 and no coup-proofing, CRI exceeds 60 and the coup state machine enters `Grievance` within 4 cycles over 100 seeded runs; with a counterintel investment it detects at least 50% of plots in `Recruiting`.
2. A mission with `R = 2` yields success probability above `R = 1`, and the monotonic relation holds across a 50-point table.
3. Purging an officer lowers CRI contribution from that commander and raises `purgeScars`; a second purge raises paranoia-based false positives.
4. Orders-refused check returns a refusal more often when `legitimacy` is low and `morale` is low (property test).

## 13. Foreign Policy and World AI

The world is a set of simplified nations with **their own leaders, agendas, and domestic politics**, so crises elsewhere become the player's problem. Build in `core/src/foreign/`. Other nations run a *lite* version of the same engines (a few telemetry numbers, a leader actor, a faction set) so that you reuse code and keep them consistent.

**Foreign nation model (SPEC)**

```ts
interface ForeignNation {
  id: NationId; name: string; archetype: 'hegemon' | 'regionalPower' | 'rival' | 'smallAlly' | 'patron' | 'pariah' | 'bloc';
  leader: ActorId; domesticStability: Pct; econ: { gdp: number; growth: number; inflation: number; commodityExposure: number };
  military: { strength: number; readiness: Pct; nuclear: boolean };
  ideology: Ideology; goals: NationGoal[];            // 'containRival', 'securePorts', 'extractResources', 'spreadModel', 'defendAllies', 'domesticDistraction'
  relations: Record<NationId, NationRelation>;        // trust, tension, tradeDependence, defensePact, grievances
  intel: { penetrationOfPlayer: number; networks: Network[] };   // their spies in your country
  dossierOnPlayer: DossierView;                        // filtered copy (section 16)
}
```

**World update loop (MUST, in Aftermath, sorted by NationId)**

1. Update each nation's economy with a coarse model (growth, inflation, commodity price coupling) and detect **world-level shocks** (global recession if the three largest economies contract; commodity swing if a major producer goes unstable).
2. Run each nation's **goal engine**: select an action from the diplomacy and military verb set (below), scored by utility versus beliefs about the player and others.
3. Resolve **diplomatic events** (summit invitations, ultimatums, sanction packages, coalition formation against a hegemon).
4. Update `relations` from outcomes and memory (nations have grudges like actors do).
5. Emit **world events** with fog (some are visible only through intel).

**Diplomacy toolbox (MUST; reuses the verb engine with a `nation` target)**

| Action | Effect | Notes |
| --- | --- | --- |
| Open embassy / recall ambassador | Intel and trust channel; recall signals displeasure | Cheap, reversible |
| Trade deal | Raises `globalDemand` for chosen sectors; dependency rises | Can be a leash: partners threaten to cut it |
| Tariffs and counter-tariffs | Sector shocks, inflation effects | Retaliation modeled by AI |
| Sanctions (impose, join, evade) | Hit target economy; blowback to you; evasion creates secret networks | Effectiveness depends on coalition size |
| Defense pact / alliance | Mutual obligations; basing; arms access | A pact is a clause with triggers (section 9's clause engine reused) |
| Aid and loans | Soft power; creates debt leverage | Debt-trap scenario template |
| Summit | Multi-round negotiation using the session engine | Photo-ops affect domestic approval |
| Intelligence sharing / espionage | Raises or lowers observation levels; scandals when caught | Links to section 14 |
| Proxy support and covert action | Influence a rival's instability | High risk of exposure and escalation |
| Military posture | Show of force, border buildup, joint exercises | Feeds the escalation ladder (section 12) |
| Recognition, UN-style votes, bloc membership | Legitimacy and constraints | Bloc rules can bind or protect you |

**Treaties as data (MUST)**

```ts
interface Treaty {
  id: TreatyId; kind: 'trade' | 'defense' | 'nonAggression' | 'sanctionsRegime' | 'basing' | 'debtRestructuring' | 'union';
  parties: NationId[]; clauses: Clause[];           // same clause + test + deadline machinery as coalitions
  expiryTick: Tick | null; ratification: { required: boolean; threshold: ThresholdRule };
  secretAnnexes: Clause[];                            // can leak, can be exposed by rivals
}
```

Ratification flows through the domestic legislature (section 8 and 10), so a good deal can die at home. Secret annexes (basing rights, arms deals) are a major scandal engine.

**AI behavior (MUST)**

- Nations choose actions with `utility = expectedGain * successChance - cost - exposure*penalty`, using *beliefs* about the player from the dossier (section 16). They are **not omniscient**: they react to the player's *visible* behavior.
- A **hegemon** pursues bloc cohesion and punishes defection; a **regional power** hedges between blocs; a **rival** probes weakness (more probing after the player folds under sanctions); a **patron** funds actors it wants to capture; a **pariah** takes risks.
- **Alliance dynamics:** allies have *trust* and *cost-of-support* meters. Neglected allies drift; over-reliance makes the player a client (loss of autonomy checks, policy constraints).
- **Contagion:** a neighbor's civil war raises refugee flows and border tension; a neighbor's financial crisis hits your currency and exports; a regional ally's coup creates a precedent flag that raises your own CRI slightly.
- **Election interference and influence operations:** foreign powers may fund parties, boost rumors, or hack information. These are **systemic events** with fog and attribution uncertainty (section 14).

**Summits and crisis diplomacy (MUST, mini-game)**

A summit reuses `NegotiationSession` with issues like trade terms, basing, border incidents, and joint statements. Each round the player can *Offer*, *Package*, *Threaten*, *Bluff*, or *Concede*. Outcome modifiers come from `leverage`: military balance, economic dependence, domestic constraints (a leader with a weak coalition cannot concede), and alliance backing. Crisis diplomacy (a border incident, a hostage case, a naval standoff) is a time-limited summit with **escalation**: each failed round raises tension and unlocks harsher options for both sides.

**World state for the UI (MUST)**

A **world map** (stylized pixel regions, not geography-accurate) shows nations as tiles with relation colors, tension icons, and fogged markers. Rumors on the map are pins with confidence. This is the "war room" scene (section 18).

**Acceptance tests for this section**

1. For a fixed seed, running the world 100 cycles produces at least one world-level shock and no impossible states (negative GDP, relations out of range).
2. A defense-pact trigger fires exactly once when its condition is met and propagates obligations to the correct parties.
3. A hegemon penalizes bloc defection within 2 cycles in at least 80% of seeded trials; a rival increases probing after the player folds to sanctions (assert on action selection frequency over 300 runs).
4. Treaty ratification fails when the domestic legislature lacks the threshold, and the failure appears in the log with the vote tally.

## 14. Information Warfare: Intel, Rumors, Press, Leaks, and Fog

The player never sees the true state. They see a **fogged view** assembled from sources of varying quality, some of them lying. This section defines how truth becomes information, and how information becomes beliefs and action. Build in `core/src/info/`.

**Info state (SPEC)**

```ts
interface InfoState {
  sources: Record<SourceId, Source>;        // spies, ministry reports, journalists, advisors, foreign agencies, public data
  reports: IntelReport[];                   // current and archived
  rumors: Rumor[];
  secrets: Secret[];                        // facts held by someone, with leak risk
  outlets: Record<OutletId, PressOutlet>;
  observation: Record<TargetRef, { level: 0|1|2|3|4; staleness: number; lastRefreshTick: Tick }>;
  playerPokerFace: number;                  // 0..100 how little the player leaks
}
interface Source { id: SourceId; kind: SourceKind; reliability: number /*0..1*/; bias: number /*-1..1 toward a faction*/; compromisedBy: FactionId | NationId | null; independenceGroup: string; cost: number; }
interface IntelReport { id: string; claim: Claim; sourceId: SourceId; confidenceStated: number; freshness: Tick; isTrue: boolean | null /* hidden from UI */; planted: boolean /* hidden */; }
```

**Observation levels (MUST)**

Every actor, faction, institution, and nation has an observation level 0 to 4 *from the player's perspective*. Raising it costs Attention and Budget (the `Investigate` verb, intel assets, embassy staff). It **decays** (`staleness` rises each cycle) unless refreshed.

| Level | Reveals |
| --- | --- |
| 0 | Public face only: name, office, visible statements |
| 1 | Party, faction ties, known relationships, rough strength |
| 2 | Ideology axes (approximate), a few traits, current stance on live issues |
| 3 | Goals, fears, price (fuzzy), secrets *exist* (not content), loyalty tendencies |
| 4 | Full dossier incl. secret content and exact check modifiers; still **not** future intentions |

The level gates what the whip count, the check odds, the negotiation screen, and the coup tripwires can show (sections 5, 8, 9, 12).

**Combining reports (MUST)**

The game forms a *belief* about a hidden claim by combining reports in log-odds space, discounting sources that are not independent.

```latex
L_{post} = L_{prior} + \sum_{i} s_i \cdot w_i \cdot \ln\frac{r_i}{1 - r_i}, \qquad w_i = 1 - overlap(i, \text{earlier sources in the same independenceGroup})
```

`s_i` is +1 if the report asserts the claim and -1 if it denies it; `r_i` is the source's *true* reliability (the UI shows only an estimate, which improves as the player verifies reports against outcomes). Belief `= 1/(1+e^{-L})`.

- **Circular reporting trap (MUST):** two reports from different sources that trace to the same upstream (same `independenceGroup`) are *not* corroboration. Show a "shared origin?" hint only at observation level 3 or higher or after an `Audit` of the source. This is the intended "you were fooled by two newspapers quoting one spy" lesson.
- **Planted intel (MUST):** adversaries (rival parties, foreign agencies) can feed false reports through compromised sources. They aim to trigger an overreaction (a purge, a war scare, a hasty bill). Over-reaction to red herrings has a real cost.
- **Verification:** the player can spend Attention to cross-check a claim with a second independent source, which raises or lowers belief and updates the estimated reliability of the original source.

**Rumor system (MUST)**

```ts
interface Rumor {
  id: string; claim: Claim; origin: ActorId | OutletId | NationId | null; truth: 'true' | 'false' | 'partial';
  strength: number;               // 0..1 current spread
  credibilityByGroup: Record<GroupId, number>;
  mutation: number;               // chance per cycle of detail drift
  selfFulfilling: SelfFulfillRule | null;   // e.g. a bank run when a rumor of insolvency reaches enough depositors
  bornTick: Tick;
}
```

- **Spread:** each cycle, a rumor spreads along the relationship graph and through press outlets with an SIR-style rule. `reach_{t+1} = reach_t + β * contacts * credibility - γ * denial`. Rumors may mutate (details drift, targets shift).
- **Self-fulfilling rumors (MUST):** if a rumor triggers real reactions (investors withdraw, a general feels threatened and moves first), the rumor can become true. Implement through `selfFulfilling` rules that emit flags or scenario triggers.
- **Player tools:** *Deny* (credibility check; may backfire if you were lying), *Counter-rumor* (a distraction), *Investigate source*, *Leak truth* (replace falsehood with evidence).
- Rumors are the main channel for off-screen drama (section 7) and early warnings (coup, defection, scandal).

**Press model (MUST)**

```ts
interface PressOutlet {
  id: OutletId; name: string; owner: ActorId | FactionId; ideology: Ideology;
  circulation: number; independence: number; access: number;     // access to the player: granted by the player, affects tone
  credibility: number; frameBias: Record<Topic, number>;
}
```

- **Framing function:** `tone(outlet, event) = f(facts, ownerRelationToPlayer, ideologyFit, access, outletCredibility, mediaFreedom)`. Same fact, different headline. You can **win the facts and lose the story**.
- **Front page generator (MUST):** at Aftermath, select the top events by salience and compose headlines from templates keyed on `(topic, tone, severity)`, from three to six outlets. Include one headline that **misreports** or **spins**, with a hint available at higher observation levels. This is the newspaper screen (section 18).
- **Press actions:** grant or deny access, give an exclusive, leak, threaten, regulate, buy an outlet through an oligarch, ignore. Each has costs: regulation lowers `mediaFreedom` and international standing; ignoring the press lets them invent the narrative.
- **Public opinion** (approval by bloc) responds to the *framed* story weighted by outlet reach in that bloc's media diet, not to raw facts.

**Secrets and leaks (MUST)**

```ts
interface Secret {
  id: SecretId; fact: Claim; about: (ActorId | FactionId | NationId)[];
  holders: ActorId[]; evidence: number /*0..1*/; damage: { approval: number; trust: number; legal: number; foreign: number };
  leakPressure: number; expiresTick: Tick | null;
}
```

- Each cycle, for each secret and holder: `leakChance = base + grudge + price + whistleblowerStreak + pressureFromPress - loyalty - fear`. A leak creates a rumor (low evidence) or a scandal (high evidence) and plants flags.
- **Kompromat:** the player can acquire secrets (Investigate, Audit, intel) and use them as leverage (Pressure, Isolate, Leak). Secrets age: stale secrets lose force, and holding them too long risks someone else leaking first.
- **Counter-leaks and burying:** the player can pre-empt (release a controlled version), bury (costly and traceable), or discredit the source.
- **Poker face and attribution:** leaks from the player's circle are traced with a skill check; a poor `pokerFace` gets the player tagged as the source in the dossier (section 16).

**Deterministic fog rendering (MUST)**

`view()` (section 3) produces every displayed number with:

`shown = true + lag(level) + bias(source) + noise(hash(targetId, metric, tick, level))`

Noise comes from a hash, not from the live RNG, so reopening a screen does not change what the player sees. Values the player cannot know at their level are shown as "?" or ranges. Add a `debug.truthOverlay` in dev builds to compare shown vs true (never shipped to release).

**Acceptance tests for this section**

1. **Circular reporting:** two reports with the same `independenceGroup` raise belief by less than two independent ones with identical reliability (assert numeric ordering).
2. A planted report that is acted on increases the relevant `overreaction` flag; if the player verifies first, no flag is planted.
3. A bank-solvency rumor above the strength threshold triggers the self-fulfilling bank-run scenario with probability in the documented range over 500 seeded runs.
4. Fog noise is deterministic: calling `view()` twice at the same tick returns byte-identical output; at a new tick it differs.

## 15. The Butterfly System: Flags, Sprouts, Systemic Events, and Scenarios

This section turns "choices matter" into machinery. A small action plants **flags**; flags and telemetry make **sprout rules** more likely to fire; sprouts spawn **events** or whole **scenarios** (state machines with warning signs and player outs). Build in `core/src/flags/` and `core/src/scenarios/`.

**Design rules (MUST, enforced by a content linter)**

1. **No purely good option.** Every verb outcome and clause must carry at least one cost, immediate or delayed. The linter flags any content definition with only positive effects.
2. **Telegraph rule.** Every catastrophic scenario (coup execution, bank run, impeachment, war) MUST emit at least one early-warning artifact (rumor, report anomaly, advisor slip, newspaper item) at least one cycle before it becomes irreversible, with the *clarity* of the warning scaled by observation level.
3. **No orphan flags.** Every flag key planted by content must be read by at least one sprout, check modifier, or UI. The linter fails on unused flags.
4. **Everything traceable.** Sprouts and scenario transitions store a `probabilityBreakdown` listing each contributing flag, metric, and actor trait.

**Flag lifecycle (MUST)**

- Plant: `plantFlag(key, subjects, strength, visible, ttl?)`. Re-planting an existing key *strengthens* it (diminishing returns) instead of duplicating.
- Decay: strength decays by a per-key half-life (content-defined). Expiry purges the flag at Aftermath.
- Reveal: `visible: false` flags become visible through observation, investigation, or when a sprout fires (post-hoc explanation).
- Keys follow `domain:what:subject`, for example `pardoned:aide:gen_okoro`, `broke_promise:minor_party`, `subsidy_cut:rural_anger`, `purge:officer_corps`, `rigged:committee:finance`.

**Sprout rules (SPEC, content in `content/sprouts/*.yaml`)**

```yaml
id: general_warns_of_coup
when:
  all:
    - flag: { key: 'pardoned:aide:{general}', minStrength: 0.2 }
    - scenario: { id: military_coup, state: [PlotForming, Recruiting], involves: '{general}' }
    - actor: { id: '{general}', trait: loyalty, gte: 25 }          # some residual loyalty to the aide's patron
chance:
  base: 0.15
  modifiers:
    - { flag: 'pardoned:aide:{general}', per_strength: +0.45 }
    - { metric: society.corruption, gt: 60, add: -0.10 }
delay: { min: 0, max: 2 }
emit:
  - event: anonymous_warning
    clarity: 'by_observation(general)'
  - plantFlag: { key: 'warned:coup:{general}', visible: true, strength: 0.8 }
cooldown: 6
```

Sprout evaluation (MUST): each Aftermath, evaluate every sprout whose conditions hold (index flags by key to avoid scanning all). Compute `chance`, roll on the `'sprouts'` stream, and, on success, schedule emission after a random `delay`. Record `probabilityBreakdown`.

**Systemic event generator (MUST)**

Beyond sprouts, a generator proposes events that come from the *state*, not a script.

1. Each event template has `requires` conditions, a `weight = base * product(conditionMultipliers)`, a `domain`, and a `severity`.
2. At Briefing, build the candidate list, then sample **N events** (N between 1 and 4, driven by `volatility`) *without replacement*, with a **diversity penalty** so the same domain does not dominate, and a **pileup limit** (max 2 severity-high events open at once).
3. Adaptive bias (section 16) multiplies weights of templates that exploit the player's dossier, up to the configured cap.
4. Interrupt-type events open `Decision`s (section 3).

Example templates: *bank run, currency attack, general strike, mass protest, wildcat strike, border incident, refugee surge, cyberattack on grid, pandemic wave, natural disaster, corruption exposé, leaked treaty annex, assassination attempt, hostage crisis, coalition ultimatum, party leadership challenge, court defies government, foreign election interference, charismatic outsider surge, oligarch buys outlet, regional secession referendum*.

**Scenario framework (SPEC)**

A scenario is a reusable state machine that runs across cycles.

```ts
interface ScenarioDef {
  id: string; label: string; actorsRoles: Record<string, RoleSelector>;   // e.g. { plotter: 'ambitiousGeneral', ally: 'oppositionLeader' }
  states: Record<string, ScenarioState>; start: string;
}
interface ScenarioState {
  onEnter: Effect[]; tripwires: Tripwire[];               // warning artifacts, clarity by observation
  transitions: { to: string; when: Condition; chance?: ChanceSpec; delay?: Range }[];
  playerOuts: OutSpec[];                                  // verbs or plans that alter transitions, with check bonuses
  outcomes?: OutcomeSpec;                                 // terminal
}
```

Implement the engine so that scenarios can *overlap*, *interact* (a coup plot in `Recruiting` raises the chance a civil protest scenario is allowed to escalate), and *end the run* (hard-fail endings go to the post-mortem).

**Scenarios to ship in v1 (MUST, one table row each; build as content using the framework)**

| Scenario | Key triggers | Warning signs | Player outs | Endings |
| --- | --- | --- | --- | --- |
| Military coup | CRI high, ambitious general, humiliation or purge | Deployment anomalies, rumors, missing officers | Reward, investigate, reassign, arrest with evidence, allies | Suppressed, negotiated exit, seized power, civil war |
| Civil coup (mass uprising) | Unrest pressure high, price shock, police violence, organizing flag | Protest size curve, union ultimatum, student groups, social media chatter | Concede, repress (army-refusal check), dialogue, call election | Reform, regime change, crackdown, civil war |
| Soft coup (leadership spill) | Approval < 35, rival with `powerBase`, scandal, caucus unrest | Whip count shifts, plotting dinners, resignations from cabinet | Buy time, reshuffle, snap election, expel plotters, resign on terms | Survive, replaced, party splits |
| Coalition betrayal | Broken clauses, better offer from the opposition, scandal | Partner trust falls, secret meetings, abstentions | Concessions, replace partner, call bluff, leak their deal | Stays, defects, brings down government |
| Shadow cabinet (VP or deputy) | Ambition, vacuum of power, health problem for the player | Deputy's media appearances, parallel briefings | Delegate, promote to a harmless post, isolate, expose | Loyal, usurpation, power-sharing |
| Foreign asset exposed | `foreignInfluence` trait high, patron wants a result | Odd advice patterns, financial anomalies, leak of foreign contact | Audit, counterintel, turn the asset, expose | Turned, expelled, scandal, hidden until the long con triggers |
| Charismatic outsider | Distrust high, gini high, media fragmentation | Poll jumps for an unknown, rallies, new party registered | Co-opt, discredit, reform, ban (legitimacy cost) | Absorbed, wins election, splits vote |
| Oligarch media capture | Weak media regulation, debt of an outlet | Ownership changes, tone shifts | Regulate, buy competitor, leak ownership deal | Captured press, reform, scandal |
| Regional separatism | Regional grievances, fiscal transfers, referendum rules | Governor rhetoric, regional party surge | Devolve, fiscal deal, repress, referendum | Autonomy, secession, civil conflict |
| Bank run / debt spiral | `bankFragility`, bond yield, rumor | Spread widening, deposit outflows | Guarantee, IMF-style loan, haircut, austerity | Contained, bailout, default |
| Border crisis and proxy war | Tension, hegemon pressure, domestic distraction | Troop movements, diplomatic notes | Summit, mobilize, concede, alliance | De-escalation, limited war, wider war |
| Constitutional crisis | Court strikes law, leader defies | Court leaks, army statements | Obey, pack court, referendum | Rule of law holds, erosion, autocracy |

**Civil and soft coup specifics (MUST)**

- **Mass uprising model:** `mobilization` grows from `UP` (section 5) with organizers (unions, students, church) as multipliers; **tipping points** are `elite defections`, `army refusal`, and `economic paralysis`. Leader resignation occurs when `mobilization * eliteSplit * paralysis` crosses a threshold *and* repression fails the refusal check.
- **Leadership spill model:** challengers collect pledges. Track `pledgesFor` and `pledgesAgainst` among caucus members in secret; the player sees fogged counts. A spill vote fires when the challenger's count passes a threshold or a trigger event (poll crash, scandal) hits. Counter-moves: pre-empt with a confidence vote, buy off the swing group, reshuffle the cabinet, expose the challenger.

**Betrayal decision rule (MUST, used by all NPC betrayals)**

```latex
U_{betray} = gain_{offer} + revengeValue + exposureOfPlayer - (loyaltyCost + riskOfFailure \cdot lossIfFail + reputationCost)
```

An actor betrays when `U_betray > U_stay + threshold`, where `threshold` is raised by `loyalty` and lowered by `ambition`. Every betrayal creates **tells** beforehand (reduced contact, new meetings, mixed messages) that observation can surface.

**Cascade tracker and post-mortem builder (MUST)**

- The event log's `causedBy` chain plus each sprout's `probabilityBreakdown` forms a **causal graph**.
- On `GameOver`, walk the graph backward from the terminal event, rank nodes by `contributionToProbability` (how much that flag or decision raised the probability of the next step), and output the top 5 **pivotal choices** with cycle numbers and the "if you had..." alternative verbs that existed at the time. This powers the Post-Mortem screen (section 17).

**Acceptance tests for this section**

1. **Golden chain test:** a scripted run cuts the fuel subsidy at cycle 2 with approval < 45, and asserts that over 200 seeds the `populist_outsider_rise` scenario starts in at least 25% and at most 60% of runs, and never before cycle 5.
2. **Counterfactual test:** with `pardoned:aide:gen_okoro` planted, `general_warns_of_coup` fires at least one cycle before coup `Execution` in at least 90% of coup runs; without the flag it fires in under 10%.
3. Telegraph rule: across 1,000 seeded runs, no coup, bank run, or war reaches `Execution` or its equivalent without at least one warning artifact emitted at least one cycle earlier.
4. The content linter fails on an orphan flag, a positive-only effect list, and a catastrophic scenario with no tripwire.

## 16. Adaptive Opposition: The Shadow Dossier

The world learns how David plays and counters it, rationally and without cheating. v1 is **rule-based** (no ML): transparent enough to debug, tune, and explain to the player. Build in `core/src/dossier/`.

**Core idea (MUST)**

The dossier is **per observer**, not global. Each actor, faction, press outlet, and foreign nation holds a `DossierView` built *only from events they plausibly witnessed or learned about* (via the exposure model in section 6 and the info model in section 14). A move nobody saw teaches nobody.

```ts
// SPEC
interface DossierState {
  truth: PlayerProfile;                              // ground truth habits (used for the post-mortem and the player's own 'Habit Meter')
  views: Record<ObserverRef, DossierView>;           // what each observer believes
  public: DossierView;                               // aggregate reputation known broadly (press + voters)
}
interface PlayerProfile { axes: Record<AxisId, number /*-100..100*/>; samples: Record<AxisId, number>; }
interface DossierView {
  axes: Record<AxisId, { value: number; confidence: number; lastSeenTick: Tick }>;
  sequences: SequenceModel;                          // context -> action frequency tables (pattern memory)
  predictedPlaybook: Prediction[];                   // their current best guesses of what you do next
  legend: number;                                    // weight of cross-run reputation prior (section 17)
}
```

**Behavioral axes (MUST ship these 10; add more later)**

| Axis id | Low end to high end | Example signals (`dossierSignals` in verb/clause/decision content) |
| --- | --- | --- |
| `dirty` | Clean to Dirty | Bribe, Leak, kompromat, rigging, purge, emergency decree |
| `promise` | Breaks to Keeps | Honored or breached clauses, retracted statements |
| `risk` | Cautious to Gambler | Choosing bad-odds options, high-stakes plans, bluffs |
| `spending` | Austere to Free-spender | Deficit-financed buys, pork, subsidies |
| `force` | Dialogue to Force | Deploy, Arrest, crackdowns, military first responses |
| `delegation` | Micromanages to Delegates | Overriding advisors, tasks delegated |
| `speed` | Stalls to Rushes | Emergency powers, last-minute bills, early votes |
| `allyLoyalty` | Sells out to Protects | Abandoning partners, shielding scandal-hit allies |
| `centralization` | Shares power to Hoards | Packing courts, controlling appointments, regional overrides |
| `predictability` | Erratic to Repeats | Computed from the sequence model, below |

**Updating an observer's view (MUST)**

On each event the observer *witnessed*, for each axis signal `s` (range -100..100):

```latex
value \leftarrow (1 - \alpha) \cdot value + \alpha \cdot s, \qquad confidence \leftarrow \min(1,\ confidence + c_0 \cdot clarity)
```

- `alpha` depends on the observer's attention and intelligence (`spymaster` archetypes learn faster), and decreases as `confidence` grows (stable beliefs).
- **Decay:** each cycle, `value` drifts toward 0 and `confidence` shrinks with a half-life of about 6 cycles (tunable), so a reformed leader can shed a reputation.
- **Clarity:** attributed and public events give high clarity; rumored events low; unattributed none.

**Pattern memory: sequences, not just totals (MUST)**

Each view keeps a small predictive model so rivals anticipate *this specific habit*.

- Define a **situation class** for each decision the player makes (for example `unrest>60`, `approval<40`, `billFailed`, `coalitionAtRisk`, `coupRumor`). Define an **action class** (verb family, plus target kind).
- Keep counts `N[situation][action]`. Predict with Laplace smoothing:

```latex
P(a \mid c) = \frac{N[c][a] + \lambda}{\sum_{a'} N[c][a'] + \lambda K}
```

- **Predictability score** is `1 - H(P)/log(K)` averaged over recent situations; it feeds the `predictability` axis and the Habit Meter. Decay old counts by 0.9 per cycle so style changes register.
- Observers store the top 3 predicted playbook entries with their confidence.

**Counter tables (MUST, content in `content/counters.yaml`)**

A counter is a pre-authored reaction that is *only eligible* when the observer's belief matches a condition and the observer has the means.

```yaml
- id: price_in_the_army
  observer: faction.military
  when: { axis: force, gte: 45, minConfidence: 0.5 }
  channels:
    - { type: eventWeight, template: officers_demand_autonomy, multiplier: 1.6 }
    - { type: npcAction, verb: pressure, target: player, trigger: 'unrest>50', utility_bonus: +6 }
  cost_to_observer: { capital: 0, riskOfExposure: 0.1 }
  telegraph: { hint: 'Analysts say the leader reaches for the army first.', channel: press, clarity_min: 2 }
- id: stall_the_last_minute_bills
  observer: party.opposition
  when: { axis: speed, gte: 40 }
  channels:
    - { type: checkModifier, applies_to: 'bill.vote', value: -4 }
    - { type: npcAction, verb: delay, target: bill, utility_bonus: +5 }
- id: bond_markets_price_in_the_pattern
  observer: market
  when: { axis: spending, gte: 40, minConfidence: 0.6 }
  channels: [ { type: metricModifier, metric: econ.bondYield, delta: '+0.3 * ((axis - 40) / 10)' } ]
- id: partners_demand_exit_clauses
  observer: coalitionPartner
  when: { axis: promise, lte: -25 }
  channels: [ { type: negotiationTerm, add: 'exitClause', upfrontPayment: +10 } ]
```

Counters work through **three channels only** (MUST), so tuning stays tractable:

1. **Event weighting:** multiply systemic-event template weights (section 15), up to a cap.
2. **NPC action selection:** add utility bonuses to the observer's chosen verbs (section 7).
3. **Check modifiers:** a negative `A_adapt` term (section 5), up to a cap.

All three channels MUST write their effect to the `probabilityBreakdown` or `modifier` lists so the UI and post-mortem can say *"the opposition stalled because you rush bills"*.

**Bait-and-switch events (MUST, limited)**

A bait template offers an attractive option that matches the player's dominant habit but hides a trap (for example the "perfect shortcut" tax cut that is actually a debt trap). Constraints:

- At most 1 bait per 3 cycles, only after the observer's confidence on that axis exceeds the threshold.
- A bait MUST contain a *visible tell* discoverable by observation (an odd sponsor, a clause with a sunset, an advisor hesitating) and at least one reasonable **non-habitual alternative**.
- The trap's severity is capped by the difficulty tier. Baits are labeled in the post-mortem so the player can learn them.

**Rival with theory of mind (MUST for key rivals)**

A rival evaluating their move simulates the player's response: `predictedAction = argmax P(a|c)` from their own view. They choose the action that best counters that prediction (utility computed with the verb engine). If the player acts against type (**Out of Character** move), the rival's counter misfires: apply a `surpriseBonus` to the player's check and a flag `rival_misread` that lowers that rival's confidence. The **Out of Character** option is surfaced as a selectable tag on actions that deviate from the player's top predicted behavior, when the player has the intel to see their own predicted profile (Habit Meter).

**Deception tools (MUST; the counter-counter game)**

| Tool | Effect | Risk |
| --- | --- | --- |
| Poker face (stat, raises with training and staff) | Reduces attribution chance and clarity of witnessed events | Costs Attention to maintain |
| Feint (verb) | Emits fake dossier signals to chosen observers, poisoning their view (for example act soft publicly to hide a force reflex) | If exposed, a `liar` signal and trust loss |
| Scapegoat or proxy | Delegate dirty work; the delegate's profile absorbs the signals | Delegate may leak or turn |
| Break pattern on purpose | Triggers Out of Character | Short-term efficiency loss |
| Counterintelligence | Reveals *who holds a view of you* and how accurate it is; allows feeding a specific observer false data | Budget and backlash |
| Decoy plans | Visible first steps of a false plan to draw a counter | Costs capital; exposure |

**Fairness guardrails (MUST; non-negotiable design constraints)**

1. **Readable:** a *"What They Think of You"* screen shows, per observer, the axes they believe, with their confidence, gated by intel level. A *Habit Meter* shows the player's own predictability (unlocked early in Observer and Statesman difficulties; hidden on harder ones until earned).
2. **Telegraphed:** each active counter with a `telegraph` field emits a hint through press or advisors, with clarity by observation level.
3. **Capped:** a global cap on total adaptive penalty per check and per event weight by difficulty tier (below). No style may be reduced below 25% base success on average over a run in the balance harness.
4. **Decaying:** old habits fade (half-life about 6 cycles).
5. **Pattern, not result:** counters target habitual *behavior*, never punish winning itself.
6. **Dial:** `adaptation` setting `Naive (0.0) / Observant (0.5) / Ruthless (1.0) / Paranoid (1.5)` scales channel multipliers and the learning rate `alpha`.

| Tier | `A_adapt` cap | Event-weight cap | Bait frequency |
| --- | --- | --- | --- |
| Naive | 0 | x1.0 | none |
| Observant | 6 | x1.5 | 1 per 5 cycles |
| Ruthless | 12 | x2.2 | 1 per 3 cycles |
| Paranoid | 18 | x3.0 | 1 per 2 cycles |

**Cross-run reputation (MUST in M9, design hooks earlier)**

When a run ends, store the player's final `PlayerProfile` in the persistent `KnowledgeBase`. In later runs, observers start with a **legend prior**: `view.axes = legend * oldProfile` at low confidence, decaying quickly if the new behavior differs. Historical NPC dialogue and press can reference "the last leader who tried this" (content strings with a `legend` gate). Because *knowledge* persists and *power* does not, replays reward learning without removing challenge.

**Debug and tuning tools (MUST)**

A dev-only **Dossier Inspector** overlay: true profile vs each observer's view, active counters with their multipliers, bait cooldowns. The CLI `pnpm sim:adapt` runs scripted habit bots and prints how quickly each observer learns and which counters fire.

**Acceptance tests for this section**

1. **Habit bot:** a bot that always answers unrest with Deploy produces `force > 45` in the military's view within 8 cycles and `officers_demand_autonomy` weight >= 1.5x; a rotating-strategy bot keeps all multipliers below 1.2x.
2. **Witness test:** an unattributed, unseen action never changes the press outlet's dossier; a leaked one changes it with low clarity.
3. **Cap test:** at Ruthless, total `A_adapt` on any single check never exceeds 12, and event-weight multipliers never exceed 2.2x, under adversarial bot inputs.
4. **Decay test:** after 12 cycles of reversed behavior, the relevant axis in every view falls by at least 50% of its peak.
5. **Out of Character:** when the player's action has predicted probability under 10% in the rival's view, the rival's counter does not fire and `rival_misread` is planted.

## 17. Difficulty Design (Lobotomy Corporation Inspired)

The game is hard because the player does not know the rules yet, mistakes compound, and information is the real progression. It must never be hard because of arbitrary numbers. Build in `core/src/difficulty/` plus the client Post-Mortem and Field Manual screens.

**Design pillars of difficulty (MUST)**

1. **Information is progression.** Observation levels (section 14) unlock what the UI shows; mastery comes from knowing whom to watch and what to verify.
2. **Learn by failing.** Early runs end in ways that teach. The Post-Mortem explains *why* so each loss yields knowledge.
3. **Compounding consequences.** Cascades (section 15) mean a minor error becomes a crisis several cycles later.
4. **Persistent knowledge, not persistent power.** Learned facts persist across runs; resources and standing reset.
5. **Fair, not cheap.** Telegraph rule, caps on adaptation, and traceable outcomes (sections 15 and 16) are non-negotiable.

**Difficulty tiers (SPEC; stored in `DifficultyConfig`, all values `(tunable)`)**

| Parameter | Observer | Statesman | Realpolitik | Day 50 |
| --- | --- | --- | --- | --- |
| Starting observation (key actors) | 3 | 2 | 1 | 0 |
| Odds display | One level more generous (exact from L3) | Standard (section 5 levels) | Capped at bands (never point or exact) | Capped at words (never bands) |
| Hidden resistance scale (`R_hidden`) | 0.8x | 1.0x | 1.2x | 1.4x |
| Volatility and shock rate | 0.8x | 1.0x | 1.2x | 1.5x |
| Cascade coupling | 0.8x | 1.0x | 1.2x | 1.4x |
| Adaptation tier (section 16) | Naive | Observant | Ruthless | Paranoid |
| Advisor honesty (average) | high | medium | low | very low, one captured advisor guaranteed |
| Rumor false-rate | 20% | 35% | 50% | 60% |
| Quota growth per term | +1.0 | +1.5 | +2.0 | +3.0 |
| Intel and verification costs | 0.7x | 1.0x | 1.3x | 1.6x |
| Habit Meter / What They Think | Visible | Visible after 1st term | Earned via intel only | Earned via intel only |
| Saves | Free | Checkpoint each term | Autosave each phase | Single autosave, no manual |
| Curiosity prompts (optional nudges, never instructions; section 1A) | On | Optional | Off | Off |

*Day 50 Mode* is the hardcore mode: it starts at term 3 with 2 live crises, a mid-level cast, no free information, and a single autosave. The name nods to Lobotomy Corporation's late-game pressure.

**Tension meters (MUST; the "meltdown counters")**

Every faction and major party has a hidden `tension` 0..100 (`TensionMeter` on `WorldState`). It rises with neglect and provocation, and triggers crises at thresholds.

```latex
\Delta T = k_1 \cdot neglect + k_2 \cdot \sum grievances + k_3 \cdot provocation + k_4 \cdot unmetDemands - k_5 \cdot relief - k_6 \cdot (T - 40)^+ \cdot 0.05
```

| Threshold | Consequence |
| --- | --- |
| 40 | Hint: mood icon, small modifiers to checks with that faction |
| 60 | Warning event: press item, delegation visits, ultimatum drafts |
| 80 | Ultimatum event: demands with a deadline measured in actions |
| 100 | Breakpoint: strike, walkout, defection, coup plot, uprising, depending on faction kind |

`neglect` accrues when the player has not spent Attention on that faction for N cycles and has unmet demands. `relief` comes from Reward, Concede, a meeting (Summon), or visible policy wins. The UI reveals tension only at observation level 2 or above as a mood icon and at level 3 as a band, so players who *watch the right people* survive. A **tension report** listing the top 5 factions by tension is a purchasable intel product.

**Escalating quotas (MUST)**

Each term the system sets minimum targets (the "quota"). Missing them triggers a **punishment ladder**.

| Term (Statesman example) | Approval | Stability | GDP growth | Debt/GDP max | Coalition cohesion |
| --- | --- | --- | --- | --- | --- |
| 1 | 40 | 50 | 1.0% | 75 | 55 |
| 2 | 42 | 52 | 1.5% | 75 | 58 |
| 3 | 44 | 54 | 2.0% | 72 | 60 |
| 4 | 46 | 56 | 2.0% | 70 | 62 |
| 5 | 48 | 58 | 2.5% | 68 | 64 |

Quotas are generated from the tier's `quotaGrowth` and the nation template; a miss of one metric is a *strike*; the punishment ladder is: 1 strike (warning from coalition and press), 2 strikes (no-confidence vote scheduled or party spill threat), 3 strikes (forced early election or external intervention such as IMF conditions or military ultimatum). Strikes decay after a successful term. Quotas are visible but their *consequences* are only partly telegraphed at harder tiers.

**Permanent losses (MUST)**

- Actors with `status` `dead`, `jailed` beyond their term, `exiled`, or `defected` do not return within the run. Their offices are refilled by generated successors with different traits.
- Institutional damage is sticky: a packed court keeps its reputation penalty for 12 cycles even after reform, a purged officer corps keeps `purgeScars`.
- Burned bridges: some `memory` entries (betrayal, rescue) are sticky (section 7).

**Anti-save-scumming (MUST)**

To stop reload-and-retry exploits, the outcome RNG for a command is **forked from stable inputs**: `rng.stream('checks').fork(hash(tick, actorId, verbId, targetId, commandSeq))`. Reloading and issuing the same command in the same situation produces the same result; changing the situation or order changes rolls. Manual saves are disabled in Realpolitik and Day 50 (autosave on every phase commit). Provide a debug flag to bypass this for tuning.

**Field Manual and persistent knowledge (MUST; `KnowledgeBase`)**

A persistent codex across runs, filled by experience. Entries *discovered*, not purchased:

- **Archetype notes:** "Zealots cannot be bribed but can be provoked" (discovered after observing a Zealot refuse).
- **Scenario notes:** the stages and warning signs of each scenario seen (coup stages, bank run signs).
- **Sprout notes:** causal chains you have seen complete ("cutting rural subsidies fed the outsider surge").
- **Counter notes:** which of your habits each observer learned (feeds the legend prior, section 16).
- **Tell notes:** portrait tells and report patterns you have *correctly* identified as lies.

Unlocks change **UI visibility only** (for example showing a scenario's stage name earlier), never numeric power. Store a `seenCount` and `lastRun` per entry.

**Post-Mortem screen (MUST)**

After every run end (win, loss, removal, coup, assassination, term limit), show:

1. **Timeline** of the main events colored by domain, with the `causedBy` links highlighted.
2. **Pivotal choices** (top 5, from section 15) with "what else you could have done" using verbs that were available then.
3. **Habits that killed you:** the axes the world learned, who learned them, when, and which counters fired.
4. **What you did not know:** the hidden facts at the moment of the decisions (true odds, secret goals, planted intel), revealed now. This is the main learning engine.
5. **Knowledge unlocked** this run.

**Balance targets for the harness (guidance for `docs/BALANCE.md`)**

Use scripted bots in `packages/cli`: *Random*, *Heuristic Competent* (reads fogged view, pays attention to coalition and tension), *Habitual* (one style), *Oracle* (sees truth; upper bound).

| Tier | Competent bot survives 5 terms | Random bot survives 3 terms | Habitual bot survives 5 terms |
| --- | --- | --- | --- |
| Observer | 55 to 70% | 10 to 25% | 25 to 45% |
| Statesman | 30 to 45% | below 8% | 10 to 25% |
| Realpolitik | 10 to 25% | below 2% | 3 to 12% |
| Day 50 | 3 to 10% | below 1% | below 4% |

The Oracle bot must clear Statesman at 70% or higher (the game is winnable and fair); a gap between Oracle and Competent that is too small means information has no value, so tune fog accordingly.

**Acceptance tests for this section**

1. Tension meter test: a faction ignored for 8 cycles with unmet demands crosses 60 in at least 80% of seeded runs and triggers its breakpoint event by cycle 14 in at least 50%; meeting the faction every 3 cycles keeps it under 60 in at least 90%.
2. Re-issuing an identical command after a reload yields identical outcomes (assert on 200 commands); a different `commandSeq` changes outcomes.
3. Quota ladder: three consecutive misses produce the documented punishment sequence, in order.
4. The Post-Mortem builder, given a scripted coup run, lists the pardon decision as a top-5 pivotal choice and reveals the true coup probability at that cycle.

## 18. UI/UX and Pixel Art Direction

The look is **simple, readable 16-bit-style pixel art**; the feel is a tense, text-rich political thriller. Build in `packages/client/`. The client is a thin skin over `core`: it reads `FoggedView`, sends `Command`s, and animates `Event`s. Placeholder art MUST be generated procedurally first, so the game is playable before final art exists.

**Render spec (MUST)**

| Item | Value |
| --- | --- |
| Internal canvas | 480 x 270 (16:9), integer-scaled to the window, nearest-neighbor, letterboxed |
| Tile / icon size | 16 x 16 |
| Portrait size | 64 x 64 (bust), 4 to 6 animation frames for tells |
| Seat block (parliament) | 8 x 8 per seat, colored by party; hover shows member card |
| Palette | One global 32-color palette (`content/art/palette.json`); each scene uses an 8 to 12 color subset for mood (muted blues for parliament, warm ambers for the leader's desk, desaturated reds for crisis) |
| Fonts | A bitmap pixel font under an open license (for example an OFL-licensed one); record the license in `docs/ASSETS.md`. Provide two sizes (8 px and 16 px) plus a scalable DOM font for dense panels |
| Effects | Optional CRT overlay (scanlines, slight curvature, noise), toggle in settings; palette-swap shader for mood shifts; screen shake on shocks, capped by `reduceMotion` |
| Performance | 60 fps at 1080p on a mid-range laptop; a full cycle's simulation under 50 ms (headless benchmark in CI) |

**Scenes (MUST; each is a Pixi scene plus Preact panels)**

| Scene | Purpose | Key content |
| --- | --- | --- |
| Leader's Desk (hub) | Central navigation and the phase driver | Desk objects are buttons: phone (calls, messages), dossier folder, newspaper, red folder (crises), ledger (favors), calendar (scheduled items), window (ambient crowd noise and weather track unrest) |
| Briefing | Read the state | Telemetry terminal, advisor cards (with tells), report list with confidence, newspaper stack |
| Parliament Hall | Votes and speeches | Seat blocks colored by party, whip-count overlay (Yes / Lean / Undecided / No / Buyable / Unknown), speech podium mini-game, vote animation |
| Negotiation Room | Coalition and summit bargaining | Table with portraits, issue cards, offer slots, trust meters, confidence meter, clock |
| Cabinet Room | Advisors and internal politics | Seating chart (who sits near whom, who is absent, who whispers), agenda list |
| War Room | Military and foreign | Stylized world and national maps with unit chips, relation colors, tension icons, fogged markers |
| Press Room | Narrative | Press cards by outlet, access toggles, statement drafting, front page preview |
| Dark Alley / Back Channel | Sketchy meetings | Night-only scenes, unlocks dirty verbs, exposure meter prominent |
| Court Chamber | Judicial review | Judges' portraits, ruling animation, response options |
| Plan Board | Multi-step plans | Node-link timeline editor, contingency lanes, cost summary |
| Law Workshop | Bill drafting | Clause shelves, parameter sliders, impact preview with fog, coalition fit panel |
| Relationship Web | Graph of actors | Pin-and-string board; edge types as line styles; hidden edges shown as dotted with `?` |
| Dossier / What They Think | Adaptive system | Per observer axis bars with confidence; Habit Meter |
| Post-Mortem | Learning | Timeline, pivotal choices, hidden truths revealed, knowledge unlocked |
| Field Manual | Persistent codex | Discovered notes by category |
| New Game / Nation Generator | Setup | Seed input, template, constitution preset, tier, adaptation dial |

**FAFO scenes and rules (add in M8; see section 1A):** a **Lab Notebook** (every action and the outcome the player saw, browsable by verb, target, or scenario, raw tallies only), a **Hypothesis Board** (pin a belief; evidence is attached as supporting, contradicting, or unrelated, with counts and no verdict), a first-launch **Brief Guide** overlay (90 words or fewer), and a **Chaos Mode** toggle with a Consequence Speed dial in New Game. The UI MUST NOT label any option as recommended, best, or optimal, and MUST NOT color options as good or bad.

**Primary interaction pattern (MUST): the Verb Panel**

1. Select a **target** anywhere (portrait, seat, party, faction, bill, region, nation).
2. A **Verb Panel** lists legal verbs for that target with cost (Attention, Capital, Budget), *fogged* odds (section 5), exposure warning, and synergy hints ("Evidence in hand: +12").
3. Choose a verb, set params, preview, then **Queue** (or **Add to Plan**). Queued actions sit in a **tray** visible at all times with total costs.
4. Everything reachable in at most 3 clicks; full keyboard navigation (tab order, hotkeys shown in tooltips).

**Showing fog visually (MUST)**

- Observation level maps to **portrait sharpness**: level 0 heavily pixelated silhouette, level 2 normal with a gray overlay on unknown traits, level 4 crisp with full trait icons. Unknown numbers show `?`; ranges show as bars with fuzzy ends; unreliable reports carry a confidence icon (solid, dashed, dotted).
- **Tells (MUST):** portraits have animation frames (sweating, eye twitch, glance at door, fidget, tight smile, long blink). A tell plays when the actor is lying, fearful, or plotting, with **imperfect reliability** (for example 70% when true, 15% false-positive rate) so tells are *evidence*, not proof. Players learn tells through the Field Manual.
- Tension appears as a mood glyph on faction portraits at observation >= 2; rumors appear as pins on the board with strength-coded size.

**Procedural placeholders and the portrait generator (MUST for M1+)**

Build `portraitGenerator(seed, traits, archetype)` that composites layered palette-indexed parts (head, hair, eyes, mouth, brows, clothing, accessory, tell overlay) from `content/art/portrait_parts/`. Selection is seeded and archetype-weighted so the cast looks varied and recognizable. Until sprites exist, generate parts as simple shapes in the palette. Same for rooms: draw flat color rooms with labeled hotspots, then replace with art later via the asset manifest (no code change).

**Newspaper front page (MUST)**

A layout template (masthead, lead headline, two sub-stories, a pixel image slot, opinion box, a small ad) composed from the generated headline set (section 14). 3 to 6 outlets, each with their own masthead, palette, and bias. Player can open any outlet to compare framing. Include one subtle clue per issue that is only meaningful at higher observation.

**Telemetry terminal (MUST)**

A retro terminal panel with grouped metrics (Economy, Society, Politics, Military, World), sparklines for the last 12 cycles, and trend arrows. Values come from `FoggedView` with lag and noise visible as small `~` markers. Color alone must never carry meaning (use shapes and text too).

**Audio (SHOULD)**

- Adaptive chiptune built from layers: base ambient (always), tension layer (rises with `UP` and `CRI`), crisis layer (open Decision), and a heartbeat when stability is low.
- SFX set: phone ring, stamp, gavel, camera flash, door, paper, typewriter, crowd murmur and chant (volume scales with unrest), siren, distant gunfire for coup events (tasteful, no gore).
- Use only original or properly licensed assets and record licenses; do not use commercial game audio. Procedural WebAudio synthesis is acceptable for v1.

**Accessibility and localization (MUST)**

- Colorblind-safe palette (test with a simulator); `colorblind` mode swaps party colors for patterns.
- Settings: text size (100 to 200%), `reduceMotion`, `highContrast`, CRT off, screen-shake off, UI scale, subtitles for all audio cues, keyboard-only play.
- ARIA roles and live regions on DOM panels; the Preact layer exposes a text-only version of key screens.
- All strings live in `content/strings/<lang>.yaml`; no user-visible text in code. Support variable substitution and plural rules from day one. English first.

**Client architecture (SHOULD)**

- `SceneManager` (Pixi containers with enter and exit hooks), `UIStore` (signals) holding the current `FoggedView` and the command tray, `EventAnimator` mapping `GameEvent.kind` to short animations and sound, `InputMap` for keyboard and mouse.
- The client MUST NOT contain game rules. A lint rule bans importing `core/src/*` internals from `client`; only the public `core` API is allowed.

**Acceptance tests for this section**

1. Visual regression: headless screenshot tests for the Desk, Parliament, Negotiation, and Telemetry scenes using a fixed seed; diff threshold under 0.5%.
2. The client builds and runs with **only procedural placeholders** (no external art files present).
3. Keyboard-only run-through of one full cycle (Briefing to Aftermath) passes an automated UI test.
4. Switching `reduceMotion` removes screen shake and animation loops (assert via DOM and animator state).

## 19. Persistence, Content Pipeline, Determinism Tooling, and Debug Tools

The game is data-driven and replayable. If saves, content, and determinism are right, balancing and bug-fixing become tractable for a small team.

**Save, load, and replay (MUST)**

- **Canonical serialization:** `serialize(state)` outputs JSON with **sorted keys**, no `undefined`, numbers via a stable formatter, and a top-level `{ version, contentHash, seed, state }`. Compress with gzip for storage.
- **Versioning:** each schema change bumps `version` and ships a pure `migrate(vN -> vN+1)` function with a test using a stored fixture of the old version.
- **Content hash:** a save records the hash of the compiled content bundle; loading with a different hash warns and (in release) refuses unless a migration exists.
- **Replay file:** `{ version, contentHash, setup, seed, commands[] }`. Re-running the commands from a fresh init MUST reproduce the final state hash. Keep golden replays in `packages/testkit/replays/` and verify them in CI.
- **Event log:** append-only NDJSON stored beside the save (not inside the state) to keep saves small; the Post-Mortem reads it.
- **Autosave policy:** per tier (section 17). Always write to a temp file and atomically rename; keep the last 3 autosaves.
- **Storage adapter:** `StorageAdapter` interface with `WebIndexedDB` and `TauriFs` implementations; the cross-run `KnowledgeBase` and settings live in a `profile` record separate from run saves.

**Content pipeline (MUST)**

```text
content/**/*.yaml  --(parse)-->  zod schema validation  --(resolve refs)-->  cross-reference check
   --(lint rules)-->  compile to one JSON bundle + contentHash  --> consumed by core, client, cli
```

- Every file is validated against a zod schema from `content/schema/`. Unknown keys are errors. Error messages include file, path, and a suggestion.
- **Reference resolution:** all ids (verbs, clauses, flags, events, strings) must exist. Dangling references fail the build.
- **Content linter (`pnpm content:lint`) rules (MUST):** orphan flag, positive-only effect list, catastrophic scenario without a tripwire, unreachable scenario state, sprout whose `when` can never hold, missing string key, verb with no outcomes for a tier, `Effect` type not in the union, numeric tunable outside its documented range, duplicate ids, synergy referencing a missing verb.
- **Strings:** content references string keys; localization files are separate (`content/strings/en.yaml`).

**Content inventory targets**

| Content type | MVP (M1 to M6) | v1 (by M11) | Notes |
| --- | --- | --- | --- |
| Verbs | 16 (12 core + 4 extended) | 24 | Section 6 |
| Clauses | 25 | 70 | Across tax, spending, labor, energy, security, rights, federalism |
| Bill templates | 8 | 25 | Pre-made starting points |
| Systemic event templates | 20 | 70 | Section 15 |
| Sprout rules | 12 | 45 | Each linked to flags that are planted somewhere |
| Scenarios | 3 (coup, betrayal, bank run) | 12 | Section 15 table |
| Synergy rules | 8 | 24 | Section 6 |
| Counter entries | 8 | 28 | Section 16 |
| Personality archetypes | 6 | 14 | Section 7 |
| Constitutions | 2 | 5 | Section 8 |
| Nation templates | 1 | 4 | Section 11 |
| Portrait parts | placeholders | 150+ | Procedural until art arrives |

**Modding hooks (MAY, after M10)**

Data-only mods: a `mods/<name>/` folder with a manifest `{ name, version, requiresContentSchema }` overriding or adding YAML. Load order is explicit; conflicts are reported, not silently merged. No scripting in v1 (keeps determinism and safety). Publish the zod schemas as JSON Schema for editor support.

**Debug and developer tools (MUST in dev builds; stripped from release)**

| Tool | Purpose |
| --- | --- |
| Debug console | Commands: `/seed N`, `/skip N` (advance cycles), `/set <path> <value>`, `/plant <flag>`, `/trigger <scenario>`, `/reveal <actor>`, `/give capital N`, `/dump`, `/replay save` |
| State inspector | Tree view of `WorldState` with search and diff between ticks |
| Check inspector | Last 50 checks with full modifier breakdown and the RNG fork key |
| Event log viewer | Filter by actor, kind, domain; follow `causedBy` chains up and down |
| RNG stream inspector | Counts and last draws per named stream |
| Truth overlay | Toggle to show true values next to fogged ones |
| Dossier Inspector | Section 16 |
| Time travel | Step back and forward through the replay (re-simulate from the nearest checkpoint) |
| Sim speed | Fast-forward with no rendering for balance runs |

**Local logging and run reports (MUST; no network anywhere)**

- Structured logs (JSON lines) to a local file in the Tauri build, to the console and an in-memory ring in the web build.
- A **Run Report** JSON is written at run end: tier, seed, constitution, per-cycle telemetry summary, final cause of game-over, top counters fired, which scenarios occurred, and the FAFO metrics from section 1A (novel action rate, learning yield, unexplained outcomes, probe usage, repeat-failure rate). David can collect these for balancing; no data leaves the device.
- **Crash handling:** an invariant failure in dev halts with the state dump and replay saved; in release it shows a friendly error, writes a crash bundle (replay plus last state) to disk, and offers to restart from the last autosave.

**CI pipeline (MUST; GitHub Actions or equivalent)**

1. Install, typecheck, lint (including import-boundary and banned-globals rules).
2. Unit and property tests (Vitest, fast-check).
3. Content build and `content:lint`.
4. **Determinism check:** run the same seeded replay twice and compare state hashes; also run in the Node LTS and in a headless browser (Playwright) and compare hashes. A mismatch fails the build.
5. Replay goldens: all golden replays must reproduce their stored hash.
6. Performance benchmark: a full cycle under the documented budget on the CI machine (with generous tolerance).
7. Nightly: **soak** (section 20) and balance harness with a summary artifact.

**Acceptance tests for this section**

1. `deserialize(serialize(s))` deep-equals `s` for 500 randomly generated mid-game states; `serialize` output is identical across two runs.
2. A v1 fixture save loads through the migration chain to the current version and passes `validateState`.
3. Replaying a golden file reproduces the stored final hash in Node and in the headless browser.
4. `content:lint` fails on each seeded bad fixture (one per rule) with a precise message.

## 20. Testing Strategy and Quality Gates

This game is a large interacting system, so correctness comes from layered tests, not from playing it. Write tests *with* each system, never after. A milestone is not done until its tests pass in CI.

**Test pyramid (MUST)**

| Layer | Tool | What it covers | Examples |
| --- | --- | --- | --- |
| Unit | Vitest | Pure functions with golden values | D'Hondt and Sainte-Lague fixtures, Banzhaf fixture, logistic table, check tier mapping, Taylor rule, ln table |
| Property-based | fast-check | Invariants over random inputs | Seat allocation sums to total; probabilities stay in `[p_min, p_max]`; `validateState` holds after any legal command sequence; no `NaN` in the economy |
| Table-driven | Vitest `it.each` | Rules with many cases | Veto override thresholds (30 cases), constructive no-confidence, clause tests |
| Integration (scenario) | Vitest + testkit | Multi-system chains | Fuel subsidy to outsider rise; pardon to coup warning; broken clause to coalition exit |
| Determinism | CLI + CI | Same seed, same hash | Replay goldens in Node and browser |
| Soak | CLI nightly | Long random runs | 2,000 runs x 40 cycles with random bots; no crash, no invariant failure, no stuck phase |
| Balance harness | CLI nightly | Win and survival rates by tier and bot | Section 17 targets; produces a CSV and a summary |
| Content lint | CLI | Content correctness | Section 19 rules |
| UI | Playwright | Key flows and visuals | Keyboard-only cycle; screenshot diffs |
| Performance | CLI | Time and memory budgets | Cycle under 50 ms; heap growth bounded over 200 cycles |

**Testkit (MUST, `packages/testkit`)**

- `buildWorld({ constitution, parties, seats, ... })`: small deterministic fixture builder with sensible defaults.
- `scenario(world).do(cmd).advance(n).expect(...)`: fluent helpers to script cycles.
- `forceRoll(streamName, value)`: test-only hook to pin an RNG draw (never available in release).
- `snapshot(world)`: stable string for golden comparisons; `diffState(a, b)` returns a readable path-level diff.
- `bots/`: Random, Heuristic Competent, Habitual (per axis), Oracle; each implements `choose(fogView | state): Command[]`.

**Simulation soak details (MUST)**

- Run N seeded games per tier with each bot; record the cause of game-over, the cycle of game-over, scenarios fired, counters fired, and the peak of each telemetry metric.
- **Assertions:** zero invariant violations; zero unhandled exceptions; no phase stuck for more than 3 AdvancePhase calls; every run terminates (win, loss, or cycle cap).
- **Anomaly detection:** flag any metric that saturates at its clamp for more than 10 consecutive cycles in more than 5% of runs (signals broken balance), and any scenario that never fires across 2,000 runs (dead content).

**Coverage and review gates (SHOULD)**

- `core` line coverage target >= 85%, branch >= 75%; pure math and rules modules >= 95%.
- Every new `Effect` type, verb, or constitution rule requires at least one unit test and one integration test.
- Every bug fix lands with a regression test (a replay file where possible).

**Definition of Done (applies to every task)**

1. Implemented per this prompt; deviations logged in `docs/DECISIONS.md`.
2. Types strict; lint and import-boundary rules clean; no banned globals in `core`.
3. Unit, property, and integration tests added; CI green.
4. Determinism preserved (golden replay unchanged, or intentionally updated with a note explaining the change).
5. Content schema and linter updated if content shapes changed.
6. Relevant system `README.md` updated.
7. If player-visible: UI works with placeholders, keyboard, and `reduceMotion`.

## 21. Milestone Roadmap

Build in vertical, testable slices. Each milestone ends with a **gate**: tests green in CI, a short demo script run headless, and an entry in `docs/DECISIONS.md`. Do not start a milestone before the previous gate passes, except for content authoring and art, which may run ahead.

```text
M0 Bootstrap --> M1 State+Cycle --> M2 Checks+Economy --> M3 Parliament+Voting --> M4 Verbs+Actors
   --> M5 Coalition+Law --> M6 Flags+Scenarios --> M7 VERTICAL SLICE (playable, placeholder art) [playtest gate]
   --> M8 Info Warfare --> M9 Adaptive+Difficulty --> M10 Military+Foreign --> M11 Content+Balance+Art+Audio --> M12 Beta
```

| Milestone | Goal | Main sections |
| --- | --- | --- |
| M0 | Repo, tooling, CI, determinism harness | 2, 19 |
| M1 | Core state, Term Cycle, event bus, save and replay, headless runner | 3, 4, 19 |
| M2 | Check engine, telemetry, economy v1 | 5, 11 |
| M3 | Constitutions, electoral systems, whip count, votes, elections | 8 |
| M4 | Verb engine, actors, memory, relationships, advisors | 6, 7 |
| M5 | Coalition bargaining and the lawmaking pipeline | 9, 10 |
| M6 | Flags, sprouts, systemic events, three scenarios, post-mortem builder, content linter | 15 |
| M7 | Playable vertical slice with placeholder pixel client | 18 |
| M8 | Intel, rumors, press, leaks, observation levels, tells | 14 |
| M9 | Shadow Dossier, counters, difficulty tiers, tension, quotas, Post-Mortem screen | 16, 17 |
| M10 | Military operations, coup-proofing, world AI, treaties, extra constitutions | 12, 13 |
| M11 | Content expansion, balance, art, audio, accessibility, localization, packaging | 18, 19, 20 |
| M12 | Beta: hardening, soak and balance sign-off, optional modding | all |

**M0: Bootstrap**

- Create the monorepo (section 2), strict TS config, ESLint with import-boundary and banned-globals rules, Prettier, Vitest, fast-check, CI pipeline.
- Implement `rng/` (sfc32, named streams, `fork(hash)`), `math/` (logistic table, ln table, deterministic pow approximation), and `hash/` (stable string hash).
- Skeleton of `content/` with zod schemas and a working `content:build` and `content:lint` (even with trivial rules).
- `docs/DESIGN.md` (copy of this prompt), `docs/DECISIONS.md`, `docs/BALANCE.md`, `docs/ASSETS.md`.
- **Gate:** CI green; determinism test (same seed, same PRNG sequence, in Node and in a browser); a test that fails if `Math.random` or `Date.now` is used in `core`.

**M1: State and the Term Cycle**

- Implement `WorldState` types, factories, `validateState`, `Engine.init/dispatch/view/serialize`, the phase state machine, command validation, event bus with ordered subscribers, canonical serialization with versioning, replay recorder and player.
- Procedural **nation generator** (one template, one constitution placeholder) producing parties, a cast of 30 actors, and factions from a seed.
- CLI: `pnpm sim:run --seed 42 --cycles 20 --bot random` prints per-cycle summaries and the final hash.
- **Gate:** a random bot completes 20 cycles with zero invariant failures across 500 seeds; replay reproduces hashes; save round-trip test passes.

**M2: Checks, Telemetry, Economy v1**

- Check resolver exactly as section 5, including the worked-example fixture, tiers, fog-of-odds display with deterministic noise, derived indices.
- Economy v1 (section 11) with sector growth, Okun, Phillips, Taylor, fiscal and debt, bond yield, currency, shocks, official-statistics fog.
- **Gate:** all section 5 and section 11 acceptance tests; economy fuzz (10,000 sequences) clean; neutral-policy steady-state for the template.

**M3: Parliament and Voting**

- Constitution schema and two presets (Westminster-style, Rhine-style); electoral functions with golden fixtures; legislative procedure engine (readings, committee, confidence, constructive no-confidence, veto and override); voter-bloc election model; whip count and vote resolution; snap elections.
- **Gate:** all section 8 acceptance tests; an election can be simulated and produces plausible seat distributions (assert ranges across 200 seeds).

**M4: Verbs and Actors**

- Verb definition loader, 12 core verbs plus extended verbs, the `Effect` union, exposure and witnesses, synergy rules (20 seeded), contested groups.
- Actor loop, goals, price and fears, memory ring, relationship graph and `ripple`, advisors and distortions, favor ledger, off-screen plots (rate-limited), 6 archetypes.
- Plan model, condition language, contingencies, Plan B tokens.
- **Gate:** all section 6 and section 7 acceptance tests; an NPC-only simulation (player passive) produces off-screen events and at least one betrayal in 40% of 100-cycle runs.

**M5: Coalition and Lawmaking**

- Coalition formation, negotiation sessions with party AI, clause contracts, trust and reaction ladder, secret clauses, Banzhaf index, fragmentation and poaching.
- Bill lifecycle, clause library (25), amendments (AI-generated), speeches, judicial review, implementation fidelity, long-tail effects, budget bill, emergency decrees.
- **Gate:** all section 9 and section 10 acceptance tests; scripted playthrough passes a budget, loses a partner, and rebuilds a coalition.

**M6: Flags, Scenarios, Systemic Events**

- Flag store, sprout engine, systemic event generator with diversity and pileup limits, scenario framework, three scenarios (military coup using a *lite* military state: one branch plus commanders and the CRI; coalition betrayal; bank run), telegraph rule enforcement, cascade tracker, post-mortem builder (data only), full content linter.
- **Gate:** all section 15 acceptance tests, especially the golden chain and counterfactual tests; soak (2,000 runs) with no invariant failures.

**M7: Vertical Slice (playtest gate)**

- The playable client with placeholders: Leader's Desk, Briefing and telemetry terminal, newspaper stub, Parliament scene with whip count, Negotiation scene, Verb Panel and tray, Plan Board (basic), Law Workshop (basic), Decision interrupts, simple Post-Mortem (text).
- Scope: one fictional country, parliamentary, 5 parties, 12 core verbs plus the extended verbs the loop needs (Legislate, Negotiate, Appoint, Dismiss), 25 clauses, 20 systemic events, 3 scenarios.
- **Gate:** a human can play a full term and see a Post-Mortem; keyboard-only cycle test passes; David playtests and writes feedback into `docs/DECISIONS.md` before M8 begins. This is the "prove the cascade and coalition bargaining feel great" checkpoint.

**M8: Information Warfare**

- Observation levels and decay, intel sources and reports, log-odds belief combination, circular reporting, planted intel, rumor spread and self-fulfilling rules, press outlets and framing, front-page generator, secrets and leaks, advisor lies with tells, portrait tells, Field Manual v1.
- **Gate:** all section 14 acceptance tests; the UI shows fog for odds, whip counts, and statistics.

**M9: Adaptive Opposition and Difficulty**

- Dossier per observer, axes, sequence model, counters (8 then 28), three channels with caps, bait events, rival theory of mind, deception tools, What They Think screen, Habit Meter.
- Difficulty tiers, tension meters and thresholds, escalating quotas and the punishment ladder, permanent losses, anti-save-scum forking, cross-run `KnowledgeBase` and legend prior, full Post-Mortem screen.
- **Gate:** all section 16 and section 17 acceptance tests; balance harness prints survival rates per tier and bot and lands within or near the targets (document gaps).

**M10: Military and Foreign Policy**

- Full military state, operations layer, procurement, conscription, doctrine, coup-proofing options, the complete coup state machine (replacing the lite state), civil and soft coup scenarios, other scenarios (shadow cabinet, foreign asset, outsider, oligarch media, separatism, border crisis, constitutional crisis).
- World AI, treaties, summits, sanctions, contagion; three more constitution presets.
- **Gate:** all section 12 and section 13 acceptance tests; scenario coverage (every scenario fires at least once across 2,000 soak runs).

**M11: Content, Balance, Art, Audio, Polish**

- Bring content to the v1 inventory (section 19), tune balance, replace placeholders with final pixel art through the asset manifest, adaptive audio, accessibility and localization pass, performance pass, Tauri packaging.
- **Gate:** the content linter is clean; soak and balance sign-off per tier; accessibility checklist passes; visual regression baselines updated deliberately.

**M12: Beta**

- Bug bash from playtests, difficulty tuning from Run Reports, optional data-only modding and the natural-language command bar (MAY), release build, README and player-facing Field Manual text.
- **Gate:** no known crashers; 24-hour soak clean; determinism verified across Node and browsers; David signs off.

**Hooks and FAFO items by milestone (cross-reference for sections 1A, 23, and 24)**

- **M1:** the `capitals` record and vector `Cost` type (Y6); per-cycle replay checkpoints (Y1); reserve the replay and Chronicle export shapes (Y11).
- **M2:** wire `health` and `burnout` into check modifiers (Y7).
- **M4:** the generic fallback resolver for every verb-by-target pair, and the first probe verbs (FAFO); `executor` and the `complicity` memory kind (Y3); `scars` and `comeback` fields (Y2); `informalInfluence` and `gatekeeper` (Y9).
- **M5:** at least the first three probe verbs are live (all five by M8).
- **M6:** event tags rich enough to trigger Codex entries (Y10).
- **M7:** the UI lint for value-judging labels (FAFO).
- **M8:** Lab Notebook and Hypothesis Board (FAFO); `heat` and `salience` on press events (Y5).
- **M9:** Chaos Mode and Consequence Speed (FAFO); persist the sequence model per run (Y4).
- **M11:** the `ScenarioPack` content type (Y12).

## 22. Working Rules and First-Session Kickoff

**Priority order when requirements conflict (MUST)**

1. **Determinism and state validity** (replays reproduce; invariants hold)
2. **Correctness of rules as specified** (this document)
3. **Fairness and readability** (telegraph rule, traceability, caps)
4. **Testability** (everything in `core` runs headless)
5. **Performance** (budgets in sections 18 and 20)
6. **Polish** (art, audio, animation)

**FAFO and this order.** Section 1A governs how much the player is told, and ranks with item 3 (fairness and readability). It never outranks item 1 (determinism and state validity) or item 2 (correctness of rules as specified).

**Operating rules for Claude Code (MUST)**

- **Plan, then build.** At the start of each milestone, write a short plan (files, order, risks) in `docs/DECISIONS.md` or the PR description, then implement in small, reviewable commits using conventional commit messages (`feat(core/checks): ...`).
- **Decide within bounds, then log.** When this document is silent or ambiguous, pick the most conservative option that preserves the design pillars, implement it, and append a one-paragraph entry to `docs/DECISIONS.md` (date, context, decision, alternatives, why). Ask David only when a choice changes player-facing design or scope (list in the open questions below).
- **Never silently drop spec.** Do not remove or rename `// SPEC` fields, acceptance tests, or MUST items. If one proves wrong, propose a change in `DECISIONS.md` and implement the corrected version with its test.
- **Never fake results.** Do not claim tests pass without running them. Report failures and flaky tests honestly, with the command and output summary.
- **Keep the docs alive.** Update the relevant system `README.md` and `docs/DESIGN.md` references when behavior changes.
- **No network, no telemetry, no accounts** in the game. Dev tooling may install packages; runtime code makes no network calls.
- **Licensing hygiene.** Only original or permissively licensed assets, fonts, and audio, each recorded in `docs/ASSETS.md`. No copyrighted game assets or music.
- **Fiction only.** Nations, parties, and people are fictional. Do not depict real current politicians or parties. Mature political themes (coups, corruption, assassinations) are portrayed as strategic fiction without graphic gore or glorification of real-world violence or hatred.

**Anti-patterns (do NOT do these)**

- Hidden randomness (any `Math.random`, wall-clock time, or unordered iteration in `core`).
- Game rules in the client; UI reading `WorldState` instead of `FoggedView`.
- Hard-coded tunables in logic; unlabeled hidden modifiers (every modifier carries a `source` and `label`).
- Content with only upside; flags nobody reads; catastrophic scenarios with no warning.
- Unbounded loops or recursion in AI, bus, or scenario code (always cap depth and iterations; test the caps).
- All-pairs actor computations beyond the scale limits below.
- Adaptive counters that bypass the three channels or the caps (section 16).

**Scale and budget limits (MUST design for these)**

| Entity | Limit | Handling |
| --- | --- | --- |
| Legislators per chamber | up to 400 | Simulated individually with cheap scoring; whip count computed per member |
| Fully simulated actors (goals, memory, AI) | up to 120 | Key people only |
| Background actors (legislators, officers, journalists) | thousands | Lightweight records, no per-cycle AI unless activated by an event |
| Parties | up to 12 | Subset enumeration capped at 10 parties (2^10) |
| Foreign nations | 8 to 20 | Lite model |
| Memory entries per actor | 64 | Ring buffer |
| Active scenarios | up to 6 at once | Pileup limits (section 15) |
| Event log | unbounded on disk | In-memory window of the last 500 events |

**Open questions for David (defaults assumed; Claude Code proceeds with the default and logs it)**

| # | Question | Default assumed |
| --- | --- | --- |
| 1 | Final title | *Mandate* (working title; keep it in one constants file) |
| 2 | Primary platform | Web build first, Tauri desktop packaging after M11 |
| 3 | Art source | Procedural placeholders now; final pixel art made or commissioned later through the asset manifest |
| 4 | Languages at launch | English only, with the string system ready for more |
| 5 | First nation flavor | A fictional mid-income parliamentary republic ("Valdoria" placeholder) with a Rhine-style constitution available as an alternative |
| 6 | Run length | 5 terms of 16 cycles (about 80 cycles) per full run; sandbox mode with no win condition after M9 |

**CLAUDE.md to create at the repo root (SHOULD; Claude Code reads it automatically)**

```markdown
# Mandate - CLAUDE.md

Source of truth: docs/DESIGN.md (the full spec). Read the relevant section before touching a system.

## Commands
- pnpm install
- pnpm test            # unit + property + integration
- pnpm lint && pnpm typecheck
- pnpm content:build && pnpm content:lint
- pnpm sim:run --seed 42 --cycles 20 --bot random
- pnpm sim:soak --runs 500 --cycles 40
- pnpm dev             # client

## Hard rules
- packages/core is pure and deterministic: no Math.random, Date, I/O, DOM. Use named RNG streams.
- Client never imports WorldState; it reads FoggedView and sends Commands.
- All tunables live in content/ YAML, validated by zod. No magic numbers in logic.
- Every hidden modifier has a source + label. Every catastrophe has a tripwire (telegraph rule).
- Adaptive counters only act through: event weights, NPC action utility, check modifiers (all capped).
- FAFO (section 1A) outranks other guidance on how much to tell the player: no tutorials that explain discoverable mechanics, no good/bad labels on choices, every legal verb-target pair resolves.
- Log non-obvious decisions in docs/DECISIONS.md. Never remove // SPEC fields.
- Definition of Done: tests added, CI green, determinism preserved, READMEs updated.

## Current milestone
(Update this line each session: e.g. 'M2 - Checks, Telemetry, Economy v1')
```

**First-session kickoff (follow these steps exactly)**

1. Read this entire document, then write `docs/DESIGN.md` as a verbatim copy, and create `CLAUDE.md` from the template above.
2. Initialize the pnpm monorepo per section 2, with strict TypeScript, ESLint boundary rules, Prettier, Vitest, and fast-check.
3. Implement **M0** fully (RNG with named streams and `fork`, math tables, hash, content pipeline skeleton, CI, determinism and banned-globals tests).
4. Start **M1**: define `WorldState` and related types from section 4, `validateState`, the phase machine, event bus, serialization, and the replay recorder. Stop after the gate for M1 if time runs out; do not skip ahead.
5. Run the full test suite and the CLI smoke test (`sim:run`), and fix everything before reporting.
6. Write `docs/STATUS.md` containing: what is done, test results (actual output summary), decisions made, risks and surprises, the next three tasks, and up to five questions for David.

**Kickoff message to paste into Claude Code (short form)**

```text
You are building "Mandate", a deterministic political-decision CRPG, for David. The full spec is the attached document; save it as docs/DESIGN.md and treat it as the source of truth. Follow section 22 exactly: create CLAUDE.md, scaffold the monorepo (section 2), complete Milestone M0, then start M1 (section 21). Work in small commits with tests. Log decisions in docs/DECISIONS.md, never remove // SPEC fields, and never claim tests pass without running them. End the session by writing docs/STATUS.md with results, risks, next three tasks, and up to five questions for David.
```

## 23. Expansion Roadmap (Post-v1, after M12)

Build these only after M12 sign-off, as additive modules on the existing engines. Every expansion MUST obey FAFO (section 1A), determinism (section 2), the three adaptive channels and caps (section 16), and the schema rule: **additive changes only**, with a version bump and a migration (section 19). Each new verb needs the generic fallback resolver, each new system needs content-linter rules, and each feature ships with golden replays.

**Priority order and dependencies**

1. X1 Mutators and daily seeds, then X4 Chronicle and legacy (both cheap, high replay value).
2. X2 Election campaign layer.
3. X3 Regime drift and the autocracy path (needs X2 for sham-election mechanics).
4. X5 Role swap modes (needs X2 and X3 for the opposition and strongman variants).
5. Deeper simulation layers (X6 to X13) as independent content-and-module packs, in any order.
6. Riskier ideas (X14, X15) only with David's explicit approval.

| ID | Feature | Reuses | Needs new | Effort |
| --- | --- | --- | --- | --- |
| X1 | Mutators, challenge runs, daily seeds | `DifficultyConfig`, content pipeline, seed and replay system | `Mutator` content type, seed codes | S |
| X2 | Election campaign layer | Verbs, press, rumors, dossier, voter blocs (section 8) | `CampaignState`, campaign phase, donor model | M |
| X3 | Regime drift and autocracy path | `slide`, `institutionalTrust`, constitution, press, courts | `RegimeState`, strongman verbs, loyalty network | L |
| X4 | Chronicle and legacy | Causal graph, Post-Mortem, `KnowledgeBase` | Chronicle templates and projection | S to M |
| X5 | Role swap modes | Actor engine, dossier, scenarios | `RoleDef`, role hubs, role victory conditions | L |
| X6 to X13 | Deeper layers (table below) | Various | Content and small modules | M each |
| X14, X15 | LLM flavor layer, in-game content editor | Content schema, mod format | Tooling | M to L |

**X1: Mutators, challenge runs, and daily seeds**

Mutators are content-defined modifiers chosen at New Game. They change difficulty, starting state, or active counters. They are **shown by name and one line of flavor**, not by full numbers (FAFO), but their score multiplier is visible.

```yaml
# content/mutators/paranoid_military.yaml
id: paranoid_military
label: Paranoid Military
flavor: The generals remember every purge, including the ones that never happened.
scoreMultiplier: 1.25
apply:
  - { patch: 'military.officerCorps.politicization', add: +25 }
  - { patch: 'military.coupProofing.purgeScars', add: +2 }
  - { counter: price_in_the_army, minConfidence: 0.0 }
incompatibleWith: [ clean_hands_mandate ]
```

Ship at least these 10: *Hung Parliament Start, Paranoid Military, Foreign Patron Owns Your Debt, Lying Cabinet, Media Oligarch, Glass House (secrets leak faster), Short Fuse (tension rises 1.5x), Clean Hands Mandate (dirty verbs cost double legitimacy), Austerity Inheritance, Two Crises Deep*.

- Max 4 mutators per run; incompatibilities are enforced; the score multiplier is the product of the chosen mutators (local score table only).
- **Seed codes (MUST):** `MANDATE-<contentVersion>-<seedBase32>-<tier>-<mutatorBitset>-<checksum>`. Entering a code recreates the exact start; a mismatched content version is refused with a clear message. The checksum rejects typos.
- **Daily seed (MUST):** computed locally from the UTC date string, a fixed tier, and a mutator set chosen by `hash(date)`. The client passes the date string in as setup input, so `core` stays pure. No network is used; everyone with the same date and content version gets the same run.
- Acceptance: code round trip; same code gives the same initial state hash; invalid checksum rejected; incompatible or over-limit mutator sets rejected; the daily seed is identical on two machines.

**X2: Election campaign layer**

Insert a **Campaign** phase before `Election` with 4 sub-rounds (weeks). Resources: Campaign Funds, Organization (volunteers), Media Time, Candidate Energy.

- **Campaign verbs (MUST):** Rally, Debate, Ad buy (positive or negative), Ground game (turnout drive), Seek endorsement, Oppo research (reuses Investigate), Smear (reuses Leak), Electoral pact, Strategic withdrawal.
- **Model:** the bloc utility in section 8 gains campaign terms: `persuasion(bloc) * mediaDietMatch`, `turnoutLift(bloc) * reach`, and `momentum` (an EMA of recent net coverage). Gaffes are state-weighted events (fatigue, low honesty, and a tight schedule raise them). Debates are checks weighted by the audience blocs.
- **Dossier hook (MUST):** rivals' attacks draw from *their* dossier view of the player. A low `promise` score produces promise-breaker ads with real strength. True attacks hit harder; false attacks risk backfire if the press fact-checks them (section 14).
- **Money:** donors give for access (a favor ledger entry); spending limits come from the constitution or law; finance scandals are a case for the secrets engine.
- **Bounded effect (MUST):** total campaign impact on any party's vote share is capped (default 8 points), so structure still matters more than any one gimmick.
- Acceptance: the campaign effect respects the cap; unseen negative ads do not change an observer's dossier; turnout drives only affect reachable blocs; seeded determinism; the generic fallback resolves every campaign verb on every target kind.

**X3: Regime drift and the autocracy path**

Track a **democracy index** (0 to 100) built from components, each moved by the player's actions through existing effects.

```ts
// SPEC (additive)
interface RegimeState {
  components: { electoralIntegrity: Pct; judicialIndependence: Pct; pressFreedom: Pct; civilLiberties: Pct; executiveConstraints: Pct };
  index: Pct;                       // weighted mean, tunable weights
  class: 'consolidated' | 'flawed' | 'hybrid' | 'authoritarian';   // thresholds 75 / 55 / 35 (tunable)
  legitimacyDebt: number;           // grows with propaganda and sham results, collapses fast when exposed
  fear: Pct;                        // repression level; drives the dictator's dilemma
  loyaltyNetwork: LoyaltyNode[];    // patronage pyramid: who eats because of you
}
```

- **Strongman toolkit (MUST, unlocked as the regime class falls; never hard-blocked earlier, only priced):** loyalty network management, secret police and surveillance (raises observation on everyone, lowers `pressFreedom`, creates informants and false positives), sham elections with margin management, propaganda and press ownership, cult of personality (an approval floor with high `legitimacyDebt`), purges and elite rotation, succession planning.
- **Dictator's dilemma (MUST):** as `fear` rises, the quality of information the player receives *falls*. All fog parameters worsen (more lag and bias), and advisor lying probability scales with `fear` (sections 7 and 14). A repressive leader governs on worse numbers, which is how this path becomes dangerous, not just easy.
- **Counter-forces:** mass protest and uprising scenarios, elite defection, military coup (section 12), foreign pressure and sanctions, courts until they are captured, economic stress, and a color-revolution scenario template. A collapse of `legitimacyDebt` is a hard-fail route.
- **Endings:** at least four distinct Chronicle endings (peaceful handover, entrenched rule, overthrow, civil war), in addition to the democratic ones.
- Acceptance: the index responds monotonically to each component's driving actions; a repression-heavy run has strictly worse mean fog than a democratic run (assert over 200 seeds); the democratic path never becomes impossible because of the new system.

**X4: Chronicle and legacy**

After each run, generate a **history chapter** (600 to 1,200 words) deterministically from templates, the causal graph, and the metrics trajectory.

- **Long-run projection (MUST):** extrapolate the final state at +10, +25, and +50 years using enacted laws' long-tail curves, institutional health, debt dynamics, and regime class. Verdicts are given per decade: what aged well, what aged badly.
- **Narrator voices:** neutral historian, revisionist, and **state-approved history** (an unreliable narrator that appears when the player captured the press or the regime is authoritarian; it omits or inverts facts, and the true record is shown alongside once unlocked).
- **Legacy (MUST):** past leaders become historical figures in the `KnowledgeBase`: statues, party myths, and press references in later runs (the legend prior of section 16).
- **Dynasty Mode (SHOULD):** chain runs so that laws, institutional damage, debt, and factional grudges carry over, but power, capital, and personal standing do not.
- Acceptance: identical inputs give identical text; no unfilled placeholders; at least 3 pivotal choices are named; the verdict is consistent with the metrics; length bounds hold.

**X5: Role swap modes**

Parametrize the player slot with a `RoleDef` (allowed verbs, resources, hub variant, win and loss conditions). The leader is already an `Actor` (section 4), so the engine mostly stays as it is; the former player's slot is filled by the Heuristic bot with dossier-driven theory of mind.

| Role | Goal | New elements |
| --- | --- | --- |
| Opposition leader | Win the next election or force a no-confidence vote | Shadow cabinet, motions, protest organizing, oppo files; the *government AI* learns *your* habits |
| Rebel general | Seize power or fail with your head | Recruitment mini-game, timing choices, detection risk vs counterintelligence (section 12 from the other side) |
| Investigative journalist | Expose the truth before it is buried | Sources, evidence strength, publish or withhold, legal and owner pressure; the info engine (section 14) in reverse |

- Acceptance: each role completes a headless full run with bots; win and loss conditions are testable; no player-only state leaks to the wrong role (assert on the fogged view).

**Deeper simulation layers (independent packs)**

| ID | Pack | How it plugs in |
| --- | --- | --- |
| X6 | Bureaucracy as a player | Agencies as a `Faction` kind with agendas, civil-service reform clauses, leaking officials via the secrets engine |
| X7 | Party internals | Primaries, conventions, and intra-party factions feeding the leadership-spill mechanism (section 15) |
| X8 | Social media and disinformation | Platform model with virality, bots, and echo chambers keyed to bloc media diets; disinformation as a rumor type with high spread and low credibility; moderation verbs; foreign influence operations |
| X9 | Informal economy and crime | An informal sector, tax evasion, cartel factions, smuggling and sanctions evasion that bias reported statistics |
| X10 | International institutions | IMF-style programs as treaties whose conditions are clauses with tests and deadlines (the coalition clause engine reused); rating agencies feeding `CRED`; trade blocs; UN-style council votes via the voting engine |
| X11 | Constitution-writing mini-game | A constituent assembly run as a negotiation session whose output is a `Constitution` object, scored against factions' red lines; links to regime drift |
| X12 | New crisis families | Pandemic with a health system, climate disasters, migration waves, tech and AI regulation, and energy transition, each as sector, scenario, and sprout content |
| X13 | Intelligence agency sub-game | Assets, an operations board, and counterintelligence on top of the observation and exposure systems |

**Riskier ideas (require David's explicit approval before work starts)**

- **X14: LLM flavor layer.** Speechwriting, press-conference questions, and NPC dialogue. It MUST be cosmetic only (it can never change state or outcomes), cached by content hash, optional and off by default, and backed by deterministic template text so replays stay valid. It conflicts with the no-network rule in section 22, so it needs either a local on-device model or an explicit amendment of that rule.
- **X15: In-game content editor.** A GUI for laws, events, and scenarios that exports to the mod format and validates with the zod schemas and the content linter (section 19).

**Guardrails for every expansion (MUST)**

1. Additive schema changes with a migration and a version bump; golden replays unchanged unless deliberately updated.
2. FAFO checks (section 1A): the generic fallback covers every new verb-target pair, probes exist where uncertainty is added, and no value-judgment labels appear.
3. Content linter rules are extended for every new content type (orphans, positive-only effects, tripwires).
4. The balance harness targets are re-run per tier (section 17); any drift is documented in `docs/BALANCE.md`.

## 24. Additional Features (Backlog With Early Hooks)

These twelve features (Y1 to Y12) extend the game beyond section 23. Most are post-v1, but a few need **small data-model hooks before v1** so they do not force a painful migration later. Build the hooks in the milestones listed; build the full features after M12 unless David promotes one earlier. All of them MUST follow FAFO (section 1A), determinism (section 2), and the expansion guardrails at the end of section 23.

| ID | Feature | FAFO angle | Hook needed before v1 | Priority |
| --- | --- | --- | --- | --- |
| Y1 | Post-mortem time machine | Test the move you wish you had made, with the truth shown | Per-cycle checkpoints in the replay system (M1) | 1 |
| Y2 | Nemesis system | Your methods shape who comes back and how | `scars` and `comeback` fields on actors (M4) | 2 |
| Y3 | Complicity web | Dirty work has witnesses who keep what they know | `executor` on verb resolution, `complicity` memory kind (M4) | 5 |
| Y4 | Mirror rival | Fight your own recorded habits | Persist the sequence model per run in `KnowledgeBase` (M9) | 8 |
| Y5 | News-cycle attention economy | Learn what can be buried and when | `salience` and `heat` on press events (M8) | 4 |
| Y6 | Multiple capital types | Discover which kinds of power you are burning | `capitals` record and vector costs instead of one number (M1) | 3 |
| Y7 | Personal life layer | Tired and exposed leaders decide worse | Use the existing `health` and `burnout` fields in check modifiers (M2) | 9 |
| Y8 | Overton window | Learn what is sayable and how to move it | `position` on clauses already exists (section 10) | 6 |
| Y9 | Kitchen cabinet | Find out who really runs things | `informalInfluence` and `gatekeeper` flag on actors (M4) | 7 |
| Y10 | Real-world codex | Explanations arrive after you live the concept | Event kinds carry enough tags to trigger entries (M6) | 10 |
| Y11 | Share a run without a server | Compare your outcome with a friend's on the same seed | Replay and Chronicle export formats (M1, X4) | 11 |
| Y12 | Historical scenario packs | Familiar pressures, fictional names | `ScenarioPack` content type (M11) | 12 |

**Y1: Post-mortem time machine**

After a run ends, the player may **branch** from any checkpoint into a what-if sandbox with the truth overlay on, try a different decision, and watch the consequences. The original run is never modified.

- **Checkpoints (MUST):** the replay system stores a compressed state checkpoint at the start of every cycle (and at every `Decision` interrupt) for the *most recent run* and for pinned runs. Budget: at most 40 MB total on disk, oldest unpinned runs evicted first.
- **Branching (MUST):** `branch(runId, checkpointTick) -> BranchRun` loads the checkpoint, sets `mode: 'whatIf'`, enables the truth overlay by default (toggleable), and records the new commands separately. Limit: 5 branches per run.
- **Consistency demonstration:** because command outcomes are forked from stable inputs (section 17), re-issuing the *same* command in the *same* situation gives the *same* result. Changing an earlier decision changes the situation and therefore the outcomes. A **Seed Peek** option shows what the dice would have done for the original choice, to make this visible.
- **No contamination (MUST):** what-if runs grant no score, no unlocks, and no Field Manual entries. Their observations appear in the Lab Notebook tagged `whatIf` and do **not** count toward confirming a hypothesis (section 1A); only real-run evidence confirms.
- **UI:** a timeline slider in the Post-Mortem; pivotal choices (section 15) are pinned as suggested branch points, but the player may pick any cycle.
- Acceptance: replaying the original commands from a checkpoint reproduces the original final hash; a branch never mutates the parent replay file; what-if evidence never confirms a hypothesis; the 6th branch is refused; checkpoint storage stays under budget in a 20-run soak.

**Y2: Nemesis system**

Defeated rivals are not deleted. Some come back, changed by how you beat them. This **amends the permanent-loss rule in section 17**: actors who are *jailed with a release date, exiled, defected, or dismissed* MAY return through this system; **dead actors never return**, and their martyr flags persist.

```ts
// SPEC (additive)
interface NemesisRecord {
  actor: ActorId; defeatedTick: Tick; method: DefeatMethod;   // 'electoral' | 'scandal' | 'jailed' | 'exiled' | 'purged' | 'humiliated' | 'bought'
  scars: Scar[];              // e.g. 'public_humiliation', 'family_harmed', 'framed', 'betrayed_by_ally'
  title: string;              // generated from the scar, e.g. 'The Exile', 'The Martyr'
  stage: 'defeated' | 'dormant' | 'rebuilding' | 'resurgent' | 'resolved';
  returnClock: Tick | null; supporters: (FactionId | NationId | ActorId)[];
  signatureMove: VerbId | null;   // a counter learned from the method that beat them
}
```

- **Stage machine (MUST):** `defeated` to `dormant` (timer) to `rebuilding` (the actor runs off-screen plots to gain `powerBase`, a foreign patron, or a media outlet) to `resurgent` (a scenario starts: comeback campaign, coup plot, return from exile) to `resolved` (reconciled, neutralized, or beaten again).
- **Method shapes the comeback (MUST):** brutal methods (jail without trial, exile, framing) lower the *speed* of return but raise `martyr` strength, grudge, and the chance of foreign backing. Mercy (pardon, co-opt, soft landing) raises later loyalty but lets them rebuild faster. Neither is better; both are priced.
- **Learned counters (MUST):** the nemesis's dossier view of the player has high confidence on the specific action that beat them, and they gain a `signatureMove` built to counter it (section 16 channels only, with the usual caps).
- **Triggers for return:** amnesty bills, regime change, a foreign patron's push, an election window, a health crisis for the player, a scandal that weakens your hold.
- **Limits (MUST):** at most 3 live nemeses; at most 1 in `resurgent` at a time; the strongest escalates first.
- **Telegraph rule applies:** a resurgence is preceded by rumors, travel reports, or funding anomalies at least one cycle earlier.
- Acceptance: a dead actor never returns; a `framed` method produces a higher martyr flag than `electoral` (assert); the stage machine reaches `resurgent` in at least 30% of 200 seeded runs where the player jailed a major rival; no more than 1 resurgent nemesis at a time.

**Y3: Complicity web**

Every dirty order is carried out by someone. Those people keep what they know, and what you do for them or to them afterwards decides whether they become accomplices, blackmailers, or whistleblowers.

```ts
// SPEC (additive)
interface Complicity {
  id: string; executor: ActorId; act: EventId; knowledge: 0 | 1 | 2 | 3;   // 0 suspects, 3 knows everything
  guilt: number; leverageOverPlayer: number; leverageOfPlayer: number;       // mutual hostage values, 0..100
  treatment: 'rewarded' | 'protected' | 'distanced' | 'silenced' | 'promoted' | 'scapegoated' | 'none';
}
```

- **Executor selection (MUST):** any verb tagged `traceable` or `dirty` that is not performed by the player personally picks an executor from available staff by willingness (loyalty, ambition, corruption, courage). If nobody is willing, the verb costs more or fails. Zealot loyalists will do almost anything but cause larger blowback.
- **Records and secrets (MUST):** each act creates a `Complicity` record, a memory entry of kind `complicity`, and a `Secret` (section 14) that lists the executor among the holders.
- **Treatment options (MUST):** Reward, Protect (legal cover), Distance, Silence (Pressure), Promote, Scapegoat. Each changes the executor's `loyalty`, `fear`, `resentment`, and leak chance. A scapegoated executor's bond flips: `leverageOverPlayer` rises and a whistleblower or blackmailer path opens.
- **Whistleblower triggers (MUST):** a conscience trait (`honesty`), legal jeopardy, a better offer from the press or a foreign agency, or being scapegoated. Courts may subpoena executors, creating a *flip witness* mechanic.
- **Dirty-hands tally:** the number of complicit staff feeds `slide` (section 4): a staff that has done dirty work comes to expect it, which makes later dirty verbs cheaper in Attention but riskier in exposure.
- Acceptance: every dirty verb not performed by the player creates at least one `Complicity` record and a secret listing the executor; scapegoating raises that executor's leak chance above the baseline for the same traits (assert over 500 seeds); an unwilling staff makes the verb fail or cost more as specified.

**Y4: Mirror rival**

A ghost opponent that plays the player's own recorded style from past runs. Everything stays local.

- **Source data (MUST):** at the end of each run, store the player's `sequence model` (the situation-to-action count tables from section 16) and `PlayerProfile` in the `KnowledgeBase`. A ghost needs at least 2 completed runs and 100 recorded decisions; otherwise the feature is disabled.
- **Behavior (MUST):** the ghost fills an opposition leader, a foreign leader, or an internal challenger role. In each situation class it samples an action from `P(a | c)` (section 16 formula), with a noise term, and executes it through the **same verb pipeline** and the same rules as any actor. It also *adapts* normally: it builds its own dossier view of the current player, so it does not simply replay the past.
- **No cheating (MUST):** the ghost never has extra verbs, resources, or information. It starts as strong as an ordinary rival of its role.
- **Availability:** default on at Ruthless and Paranoid adaptation tiers from run 3 onward; otherwise via the `Mirror Rival` mutator (section 23, X1). The player can import a friend's exported run (Y11) as the ghost source.
- **Post-Mortem line (MUST):** "Your reflection" shows where the ghost's choices matched or diverged from yours in the same situations, and which of the player's habits it exploited.
- Acceptance: over 2,000 samples in a fixed situation, the ghost's action frequencies match the stored table within a chi-square tolerance; same seed gives identical behavior; the feature is disabled with insufficient data; the ghost's resources never exceed a standard rival's (assert in the balance harness).

**Y5: News-cycle attention economy**

Public attention is a **limited resource** that stories compete for. This makes timing matter: bad news can be buried under bigger news, and a scandal dumped into a crowded day lands softer.

```latex
heat_s(t+1) = heat_s(t) \cdot decay_s + injected_s, \qquad share_s = \frac{heat_s^{\gamma}}{\sum_j heat_j^{\gamma}}, \qquad impact_s = baseImpact_s \cdot \min(1,\ k \cdot share_s \cdot novelty_s)
```

- **State (MUST, `info.attention`):** a list of live stories with `heat`, `decay` (half-life by topic), `novelty` (0..1), `salience`, and `outlets[]` amplifying it. Total share sums to 1 each cycle (conserved).
- **Novelty and fatigue (MUST):** repeated stories on the same topic lose novelty, so the third scandal about the same minister lands softer than the first. A genuinely new angle resets part of the novelty.
- **Player tools (MUST):** *Feed* a story (a press conference, a leak, a staged event, the Distract verb), *Hold* a story (timing: Delay the release), *Drip vs dump* (many small releases keep per-release heat low but sustain the story; one dump saturates it), *Counter-program* (schedule a summit or a bill signing for the same day). Real big events (war, coup, disaster) take a large share automatically and cannot be buried.
- **Backfire (MUST):** a buried story that surfaces later with evidence of the burial gets a `cover_up` multiplier on its impact and plants a flag. Reporters who feel played become hostile (press access, section 14).
- **Fog:** the player sees a coarse "front page crowding" meter and the headline list; true heat values are hidden until observation is high (a media-monitoring service is a purchasable intel product).
- Acceptance: the same scandal released during high total heat produces lower impact than during low heat; novelty decay lowers impact on repeats; shares always sum to 1 within epsilon; a buried story later exposed carries the `cover_up` multiplier; deterministic for a fixed seed.

**Y6: Multiple capital types**

Replace the single political-capital number with several kinds of power that cost different things and cannot always be exchanged.

```ts
// SPEC (additive; replaces PlayerState.capital and capitalCap; implement the shape in M1)
interface Capitals { public: number; elite: number; donor: number; military: number; foreign?: number }
interface CapitalCaps { public: number; elite: number; donor: number; military: number; foreign?: number }
type Cost = { attention?: number; budget?: number; capitals?: Partial<Capitals>; favors?: number };
```

| Type | Earned from | Spent on | Typical backlash when drained |
| --- | --- | --- | --- |
| Public trust | Approval, visible wins, honesty, crisis handling | Unpopular bills, tough decisions, speeches | Protests, weaker whip scores from constituency terms |
| Elite favor | Deals, appointments, kept promises, patronage | Coalition concessions, committee control, procedural wins | Defections, leaks, spill threats |
| Donor money | Fundraising, sector lobbies, access sales | Campaigns, ad buys, bribes, pork | Obligations, corruption flags, capture risk |
| Military respect | Fair budgets, deference, successful missions, no purges | Deployments, emergency measures, coup-proofing | Higher discontent and CRI (section 12 gains a `- w8 * militaryRespect` term) |
| Foreign standing (optional) | Treaties kept, aid, summit results | Pressure on allies, sanctions coordination | Isolation, sanctions |

- **Verb costs (MUST):** content declares costs as a `Cost` vector. Some verbs have **bleed**: Pressure spends elite favor and, if exposed, also drains public trust.
- **Conversion (MUST):** limited and lossy (for example donor money to public trust through ad buys at about 50% efficiency, elite favor to donor money through access sales with a corruption cost). No free currency exchange.
- **MVP rule:** M1 to M7 content may use only `public` and `elite`; the other types are defined and validated but start at fixed values until their content lands.
- **UI:** the single capital meter becomes a compact set of 4 meters with caps; costs show per type. FAFO: costs and caps are visible, but the *consequences* of running a type dry are discovered through play.
- Acceptance: spending one type never changes another unless a bleed or conversion is defined; caps are enforced; `validateState` covers all capitals; the balance harness shows no single type dominating (no strategy wins above 60% by using only one type, across 500 runs).

**Y7: Personal life layer**

The leader is a person. Health, family, and fatigue affect decisions, and personal scandals are a real political risk. Use respectful, non-graphic portrayals.

```ts
// SPEC (additive)
interface PersonalState {
  health: number; burnout: number;                  // already in PlayerState; now drive check modifiers
  conditions: { id: string; stage: number; known: boolean; progression: number }[];   // may be hidden from everyone, including the player
  family: ActorId[];                                // spouse, children, siblings as Actors with their own goals
  routines: { sleep: number; leisure: number };     // choices in the Agenda that trade time for resilience
}
```

- **Fatigue effects (MUST):** burnout above 60 gives a negative modifier on every check (`-0.1 * (burnout - 60)`), raises gaffe odds, and lowers advisor trust in the leader's judgment. Rest verbs (Vacation, Delegate fully, Medical leave) recover burnout at a cost in Attention, credibility, and risk of a power vacuum.
- **Family (MUST):** relatives are actors who can be assets (a popular spouse), liabilities (a corrupt sibling), vulnerabilities (pressure through a child), or political players. Family scandals are templates on the secrets engine.
- **Hidden conditions (MUST):** a condition can progress unseen. Symptoms leak as small signs (a missed appearance, a cancelled trip, a tell in the portrait) so the telegraph rule holds. Revelation timing is a secret with leak pressure.
- **Incapacity and succession (MUST):** if the leader becomes incapacitated, a succession scenario starts: acting leader contests, party and army reactions, a possible shadow cabinet (section 15).
- Acceptance: burnout 80 lowers check scores by the documented amount; a hidden condition progresses deterministically for a seed and emits at least one symptom artifact before revelation; incapacity starts the succession scenario; no graphic or gratuitous content in generated text (content lint rule).

**Y8: Overton window**

The range of policy that is politically sayable drifts over time. Some bills become viable only after a long campaign, and some stop being viable after a shock.

```ts
// SPEC (additive)
interface OvertonWindow { axis: 'economic' | 'social' | 'national' | 'authority' | PolicyAxisId; center: number; width: number; margin: number; }   // -100..100
```

```latex
c_{t+1} = c_t + \alpha (o_t - c_t) + s_t + n_t, \qquad w_t = w_0 (1 - \lambda \cdot polarization_t)
```

Here `o_t` is the opinion centroid weighted by turnout, `s_t` is shocks (a terror attack shifts the security axis, a crash shifts the economic axis), and `n_t` is a **normalization ratchet**: passing a clause near the window's edge pulls the center a small step toward it.

- **Acceptability (MUST):** for a clause at position `x` on an axis, distance `d = |x - c|`. If `d <= w` it is *sayable*; if `w < d <= w + margin` it is *controversial* (whip and press penalties scale with `d - w`); beyond that it is *unthinkable* (very large penalties, effectively blocked without a shock or a long campaign). Show these as bands in the Law Workshop, **fogged** (an estimate from polls; exact values are hidden).
- **Moving the window (MUST, player tools):** sustained Persuade and Distract campaigns, think-tank and influence operations, setting precedent with edge-of-window bills, and exploiting shocks. Moving it slowly (the ratchet) is cheaper than forcing it.
- **Counter-reaction:** pushing too fast raises `polarization` and narrows `w`; opponents move the window the other way.
- **Dossier hook:** a leader who always pushes the window earns a `centralization` and `risk` signal, and opponents prepare counters (section 16).
- Acceptance: a sustained opinion shift moves `c` toward the new centroid at rate `alpha`; acceptability is monotonic in `d`; the ratchet moves `c` by the documented step per N edge-of-window passes; the UI shows only estimated bands.

**Y9: Kitchen cabinet**

Real influence and official titles can diverge. The informal inner circle may matter more than the formal cabinet.

- **Model (MUST):** up to 5 `InnerCircle` slots hold actors with `informalInfluence` (0..100) independent of office, plus `access` (time with the leader). Formal ministers have `formalPower`. The influence of an advisor on advice items (section 7) and on which items reach the player uses `informalInfluence`, not title.
- **Gatekeeper (MUST):** an actor flagged `gatekeeper` (chief of staff, spouse, security chief) filters what reaches the player: low honesty or high ambition raises the **omission rate** and the **spin rate** on reports and advice. This is a strong fog layer; the seating chart in the Cabinet Room and portrait tells hint at who really decides.
- **Sidelining (MUST):** a minister bypassed repeatedly gains a `sidelined` flag, raising their faction's tension (section 17), their leak chance, and their resignation chance. In a coalition, bypassing a partner's minister can breach a consultation clause (section 9).
- **Exposure:** an unaccountable inner circle is a scandal template ("who is really running the country"), and members can be targeted by rivals (Isolate, Leak, Investigate).
- **Player tools:** appoint or remove inner-circle members, set access levels, formally elevate a favorite (which costs them informal mystique), or test the gatekeeper by cross-checking sources (section 14).
- Acceptance: a sidelined minister's tension rises monotonically with bypass count; a gatekeeper with `honesty < 30` omits at least 25% of reports over 200 seeded cycles while an honest one omits under 5%; bypassing a coalition partner's minister creates a `ClauseBreached` event when a consultation clause exists.

**Y10: Real-world codex**

A collection of short explanations of real political-science and economics concepts, unlocked **only after the player experiences them in play**. It is separate from the Field Manual (which records game-specific discoveries). It serves the goal of using real-life systems without lecturing.

- **Format (MUST):** each entry has a title, 80 to 150 words, a templated "how this showed up in your run" paragraph filled with the actual events, and a hedge that these are tendencies, not laws. Fictional examples only; no named current politicians or parties. Content is data in `content/codex/*.yaml`.
- **Unlock rule (MUST):** an entry unlocks when its trigger condition is met by a real run (never in what-if branches, never at game start). The condition language of section 6 is reused over event kinds and state.
- **Content linter (MUST):** every entry has at least one trigger reachable in soak runs; no entry is unlocked at start; templates render with real data.

| Concept | Plain meaning | Example unlock trigger |
| --- | --- | --- |
| Duverger's law | Plurality voting in single-member districts tends toward two main parties | Strategic voting shift under first-past-the-post collapses a third party |
| Gamson's law | Cabinet posts tend to follow each party's share of the coalition's seats | A coalition split of portfolios finishes close to seat shares |
| Power indices | Voting power is not the same as seat share | A small party becomes a kingmaker (section 9) |
| Median voter | In majority contests, parties are drawn toward the middle | A moderate bloc decides an election |
| Veto players | The more actors who can block change, the harder policy change gets | A bill dies at a second chamber, court, or partner veto |
| Dictator's dilemma | Repression reduces the information a ruler receives | A high-fear regime acts on a false report (X3) |
| Coup-proofing trade-off | Measures that prevent coups tend to weaken military effectiveness | A purge lowers mission success (section 12) |
| Rally-round-the-flag | Approval often rises briefly when a crisis begins | Approval jumps after a border incident |
| Political business cycle | Governments are tempted to stimulate before elections | Pre-election deficit spending followed by a bond reaction |
| Principal-agent problem | Delegates pursue their own interests | A bureaucracy slow-walks a law or an advisor distorts advice |
| Overton window | The range of sayable policy shifts over time | A clause moves from unthinkable to controversial (Y8) |
| Credible commitment | Markets and partners trust rules and track records more than promises | Bond yields rise after a broken promise (section 11) |

- Acceptance: entry count meets the target (12 at launch); none unlock at start; each has a trigger that fires in at least 1% of 2,000 soak runs; rendered text contains no unfilled placeholders.

**Y11: Share a run without a server**

Players can exchange runs by file or text, with no network service.

- **Export (MUST):** a `.mandate-run` file bundles the seed code (X1), the replay (section 19), the Chronicle (X4), a summary, and the final state hash. A compact **share string** (compressed and base64) carries the same for pasting. The profile and `KnowledgeBase` are never included unless the player opts in.
- **Import modes (MUST):** *Spectate* (a replay viewer with the event log, causal graph, and pivotal choices), *Challenge* (play the same seed code and mutators), and *Compare* (side-by-side Chronicles, outcomes, and the **first divergence** between two command lists).
- **Verification:** a run is marked *verified* if re-simulating the commands reproduces the final hash on the recipient's machine (a consistency check, not anti-cheat; this is a local, trust-based feature). A different content version is refused with a clear message and a pointer to the needed version.
- Acceptance: export then import reproduces the final hash; a tampered file is marked unverified; the compare tool finds the first differing command on a constructed pair; no network calls are made (assert in the build).

**Y12: Historical scenario packs**

Fictionalized scenarios that echo real historical pressures, as **content packs** (a `ScenarioPack` type) built from existing systems.

| Pack | Pressures echoed | Starting conditions |
| --- | --- | --- |
| Fragile Republic | Inter-war style collapse of a young democracy | Hyperinflation risk, street militias, polarized parties, emergency-decree temptation, a captured press risk |
| Brinkmanship | Cold-War style bloc rivalry | Two blocs, proxy wars, arms race, crisis summits, optional nuclear doctrine module |
| Decolonization | Post-colonial transition | Weak institutions, ethnic and regional fragmentation, an extractive patron, a constitution to draft (X11), an inherited colonial-era army |

```yaml
# content/packs/fragile_republic.yaml
id: fragile_republic
label: Fragile Republic
nationTemplate: emerging_manufacturer_variant
constitution: rhine_style_weak_head
mutators: [ hung_parliament_start, short_fuse ]
eventPoolOverrides: { hyperinflation_scare: 2.0, paramilitary_marches: 1.8 }
quotas: { profile: 'fragile_republic' }
chronicleVoice: neutral_historian
```

- **Rules (MUST):** all nations, parties, and people are fictional and unnamed after real ones; pressures are *analogies*, never reenactments. No glorification of atrocities or hate ideologies; sensitive themes are treated with care and without gore. A fictionality lint checks content against `content/blocklist.txt` of real names.
- Each pack defines its own quotas, endings, Chronicle voice, and warning-sign set, and is compatible with mutators.
- Acceptance: each pack loads and runs headless; soak across 500 seeds per pack has no invariant failures; the fictionality lint fails a fixture containing a blocklisted name.

**Hooks and amendments to earlier sections (MUST track in `docs/DECISIONS.md`)**

| Feature | Earlier section it touches | Change |
| --- | --- | --- |
| Y6 | Section 4 (`PlayerState.capital`), section 6 (verb `cost`), section 12 (CRI) | Replace the single capital with `capitals`; costs become a vector; CRI gains a military-respect term. Keep `capital` as a derived accessor during migration |
| Y2 | Section 17 (permanent losses) | Exiled, released, defected, and dismissed actors MAY return only through the nemesis system; the dead never do |
| Y3 | Section 7 (memory kinds), section 14 (secrets) | Add a `complicity` memory kind and executor-holder secrets |
| Y9 | Section 14 (fog), section 9 (consultation clauses) | Add gatekeeper filtering and sidelining effects |
| Y1 | Section 19 (replay) | Add per-cycle checkpoints and a branch mode |
| Y5 | Section 14 (press) | Add the attention model beneath the press framing function |
| Y8 | Section 10 (clauses), section 8 (whip model) | Add window-based acceptability to the whip `ideoFit` and press tone |

When a Y-section and an earlier section disagree, **the Y-section wins**, and the change is logged. Keep all changes additive where possible, bump the save version, and write a migration for each.
