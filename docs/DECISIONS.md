# Decision Log

Append-only. Each entry: date, context, decision, alternatives, why. Newest at the bottom.

---

## 2026-11-11 · M0/M1 plan

**Plan.** Files and order: root tooling -> `core/{hash,rng,math}` -> content schemas + YAML + compiler/linter -> `core/state` (types, generator, validate) -> `core/{flags,engine,save}` -> testkit (fixtures, scenario, bots) -> cli (content, sim, soak, replay, goldens) -> client placeholder -> tests -> CI.
**Risks.** Spec breadth (section 4 references types owned by M2-M10), determinism across Node and browser, soak speed on a laptop.
**Outcome.** Both gates met; see `docs/STATUS.md`.

## D-001 · Repo root is the `mandate/` root

The spec's layout starts at `mandate/`; the GitHub repository is `Decision-game`. The repository root _is_ the monorepo root; package names use the `@mandate/*` scope. Alternative (nest `mandate/` inside the repo) adds a directory level with no benefit.

## D-002 · Toolchain pinned for Node 18.16

Local Node is 18.16. Pinned: TypeScript 5.6, Vite 5.4, Vitest 2.1, ESLint 9.15 + typescript-eslint 8.15, PixiJS 8.5, Preact 10.24, zod 3.23, pnpm 9.15. CI runs Node 20. Recommendation for David: upgrade local Node to an active LTS (20 or newer) before M2 so dependencies can move forward.

## D-003 · Optional SPEC fields are stored as `T | null`

Determinism rule 6 forbids `undefined` in persisted data. SPEC fields written `x?: T` (`Goal.target`, `Goal.deadline`, `Fear.linkedSecret`, `Clause.deadline`, `Capitals.foreign`) are stored as `x: T | null` (or, for `Capitals.foreign`, a number that stays 0 while the foreign type is disabled). Names are unchanged.

## D-004 · Y6 capitals now, `capital` kept as a derived accessor

`PlayerState` carries `capitals` / `capitalCaps` (Y6, required in M1). The SPEC fields `capital` and `capitalCap` are kept and always equal `public + elite` (the Y6 MVP rule: only those two move in M1-M7). `validateState` asserts both derivations and every per-type cap.

## D-005 · RNG: sfc32, lazily seeded named streams, base-seeded forks, test-forced queue

Streams are seeded from `hash(master, name)` on first use and persisted as four uint32 words. `fork(key)` derives from the stream's _base seed_ plus the key and never advances the parent, so outcome rolls depend only on stable inputs (section 17 anti-save-scum). `forceRoll` is implemented as a FIFO `rng.forced[stream]` in state: JSON-serializable and deterministic; release code never writes it. Alternative (module-level override) would be hidden global state in core.

## D-006 · Deterministic transcendental math

`detExp` / `detLn` use only IEEE basic operations (range reduction + Taylor/atanh series), so results are bit-identical on every engine; they match the platform functions to ~1e-14. The logistic table spans [-16, 16] at 1/64 steps (interpolation error < 2e-5). `pow15` uses `Math.sqrt` (correctly rounded by IEEE 754).

## D-007 · Event log lives outside `WorldState`

`state.log` is an `EventLogRef { nextSeq, count }`. Events are returned by `dispatch` and appended by the edge (CLI, client) to NDJSON or a 500-event window (`appendWindow`). Keeps saves small (section 19) and hashing fast.

## D-008 · Invariant 6 is a JSON-ness walk by default

For plain JSON data (finite numbers, strings, booleans, null, plain objects, arrays), a JSON round trip is exact, so `validateState` checks JSON-ness with a walk (`findNonJson`) after every dispatch. Full re-serialization is available (`roundTrip: 'full'`, `sim:soak --full`) and the spec's 500-state round-trip acceptance test runs it explicitly. Why: 3x faster soak (0.42 s to 0.14 s per 20-cycle run) with no loss of coverage.

## D-009 · Phase work runs on entry; Resolution blocks on pending decisions

Entering Briefing advances the cycle and refills resources; entering Aftermath decays and purges flags and updates neglect counters; entering Election runs the election. `AdvancePhase` out of Resolution is refused while `pendingDecisions` is non-empty (interrupts pause resolution, section 3).

## D-010 · Placeholders until their milestones

- Election (M3): an `ElectionHeld { placeholder: true }` event with seats unchanged.
- Seat allocation (M3): largest remainder (Hare) at world generation.
- Government formation (M5): greedy nearest-ideology partners until a majority.
- Constitution (M3): `parliamentary_placeholder`, a validated subset of the SPEC shape.
- Hard-fail checks (M3/M6/M10): `checkHardFail` returns null; the run ends at the term limit (`termLimit`, 5 terms of 16 cycles, open question 6).
- Verb, plan, bill, and negotiation commands return a `NotYetImplemented` engine error. This is an engine-development signal, not a player-facing "you can't do that"; the FAFO fallback resolver lands with verbs in M4.

## D-011 · Orphan-flag lint is a warning until M6

The shipped reference verb (`pressure.yaml`, verbatim from section 6) plants flags that nothing reads yet, because sprouts arrive in M6. The rule reports warnings now and becomes an error when the sprout engine lands.

## D-012 · Client holds state only inside `GameSession`

UI code never names `WorldState` (ESLint `no-restricted-imports` with `importNames`). `GameSession` keeps the state as `ReturnType<Engine['init']>` and exposes `snapshot()` (FoggedView) and `send(cmd)`.

## D-013 · Banned-globals test scans sources

Core ships as TypeScript source (no build artifact), so the test scans `core/src` with comments stripped, alongside the ESLint rules (`no-restricted-globals`, `no-restricted-properties` for `Math.random` and platform-variant `Math.*`, `new Date`). The scanner is self-tested with a planted violation.

## D-014 · Browser determinism verified, automated in CI

The client page computes the determinism probe and a 10-cycle engine hash. Verified 2026-11-11 in the desktop app's Chromium-based browser: `probe 4427f4ffded9ce85`, `engine 19ce1b8f73d2de94`, identical to the Node golden. Playwright (`pnpm test:browser`) automates this in CI; it was not run locally to avoid downloading browsers.

## D-015 · Content layout and inventory

YAML lives directly in `packages/content/{tunables,archetypes,constitutions,nations,names,verbs,strings}`; zod schemas in `packages/content/schema`. Eight archetypes ship (MVP target 6). Telemetry fog noise scales are content tunables (`fog.metricNoise`).

---

## 2026-11-11 · M2 plan

**Plan.** Content tables first (economy coefficients, telemetry curves and index weights, check tables, difficulty tiers, shocks), then state v2 with a migration, then `core/telemetry`, `core/economy`, `core/checks`, engine wiring (Briefing runs the economy; debug ops), statistics fog in the view, tests, goldens.
**Risks.** Calibrating a coupled model so neutral play is steady but policy still bites; fuzz runtime.
**Outcome.** Gate met; see `docs/STATUS.md`.

## D-016 · State v2 and a content-aware migration

`STATE_VERSION` is 2. New fields: the economy model state (`realGdp`, `potentialGdp`, lags, `policy`, `anchors`, `shocks`, `spiral`, `history`), `WorldState.derived`, `world.volatility`, `bureaucracy.statsQuality`. Migrations now receive the content bundle (`Migration = (raw, content) => raw`) because recalibration needs coefficients; loading an old save without content throws. Fixture: `packages/testkit/fixtures/save-v1.json`, captured from the M1 code before the change.

## D-017 · Policy levers are state, set by debug commands until clauses exist

`nation.econ.policy` holds `playerRate`, `spendingPct`, `transfersPct`, `taxAdjust`, `regulation`, `devaluePending`, validated against `economy.policyRanges`. Until clauses and verbs (M4/M5) the only writer is the dev `Debug { op: 'setPolicy' }`. Tariffs, capital controls, and price controls are deferred to the clause library (M5).

## D-018 · Calibration makes neutral policy a steady state

At generation the model solves government spending from the sampled deficit, the risk-premium base from the sampled bond yield (floored at `minPremium`), and society anchors from sampled values. r* (0.75 to 1.25) sits below potential growth and the template deficit range is 1 to 3%, so neutral play drifts gently (debt/GDP about +10 points over 80 cycles) instead of spiralling. A first calibration with r* = 2 doubled debt under neutral play; fiscal pressure should come from choices.

## D-019 · Model choices the spec leaves open

- GDP is nominal (sector outputs grow by real growth plus inflation); `realGdp` and `potentialGdp` track the real side for the output gap.
- Phillips and rate terms use quarterly coefficients spread over monthly sub-steps; FX pass-through applies when the depreciation happens.
- A transmission lag (EMA of the policy rate) produces the "expected lags" of the sign tests.
- Spiral warnings need debt/GDP above 80 and the yield above nominal growth for 6 sub-steps. A rollover failure is only possible after a warning in an earlier cycle (telegraph rule); at failure the engine plants the visible flag `rollover:shortfall` for the M6 bank-run scenario.
- Society drift (approval, unrest, stability, gini, regions) pulls toward anchors shifted by EHI and UP.

## D-020 · Checks: fork per check, volatility from the same fork, zero terms omitted

`resolveCheck` forks the `checks` stream with `t|a|k|x|c|i` (tick, actor, kind, target, commandSeq, check id). The volatility term ±V and the roll both come from that fork, so the outcome depends only on stable inputs. Zero-valued modifiers are left out of the breakdown (the worked example lists exactly nine). Hidden resistance from traits is scaled by the difficulty tier. Odds bands always contain the true value (fog, not lies); lying belongs to advisors (M4/M8).

## D-021 · Y7 wired: burnout and health modify the leader's checks

Burnout above 60 costs 0.1 per point; health below 40 costs 0.1 per point (the latter is a design choice; Y7 only fixed the burnout rule). Applies only when the acting actor is the player.

## D-022 · Statistics fog

Official statistics (growth, inflation, unemployment, deficit, debt/GDP) are reported with a lag from the statistics agency's quality (0 to 2 cycles) and a hidden bias from a finance minister with honesty below 40 (flatter growth, lower unemployment). Market prices and polls are current. Truth surfacing and the CRED penalty arrive with Audit (M4) and independent sources (M8).

## D-023 · Goldens updated intentionally for M2

The economy now runs every Briefing, so state hashes changed: engine probe `424522c2c1f16630`, replays seed 42 `6f6dd5b20d101eaa` and seed 7 `61878039cc27690c`. The math/RNG probe (`4427f4ffded9ce85`) is unchanged. Browser hashes verified to match.

---

## 2026-11-11 · M3 plan

**Plan.** Full constitution schema and three presets; politics content (voter blocs, election, whip, opposition); state v3 (constitution, legislators, politics) with a v2 → v3 migration; pure electoral allocators with golden tests; the voter-bloc model and a founding election at world generation; whip count, votes, and the procedure engine; engine wiring and view; tests; goldens.
**Risks.** State size (300 legislators), election realism, and keeping elections from ending runs arbitrarily.
**Outcome.** Gate met; see `docs/STATUS.md`.

## D-024 · Valdoria defaults to a proportional parliamentary republic

Open question 5 asks for a generic parliamentary republic with Rhine-style as the alternative. The default `parliamentary_republic` uses D'Hondt with a 3% threshold, simple no-confidence that triggers an early election, and a ceremonial president. `westminster_style` (first-past-the-post) and `rhine_style` (Sainte-Lague 5%, constructive no-confidence, no early elections at will) are selectable through `NewGameSetup.constitutionId`. All three are unicameral in M3; second chambers arrive with the M10 presets. The constitution lives in state so later amendments can change it.

## D-025 · The founding election is real

World generation runs the same voter-bloc model as later elections. Party appeal is first fitted so a noise-free founding vote reproduces the template's popularity, so the template still controls national strength while blocs and geography decide where it lives. The player leads the party that forms the government. Incumbency effects compare approval and EHI with the start of the run, so neutral play is neutral at the polls.

## D-026 · Government formation and removal (placeholders until M5)

After every election the largest party forms the government with its nearest partners until it has a majority. If that party is not the player's, the run ends with `GameOver('removed')`. Losing a no-confidence vote ends it with `noConfidence` when the constitution forms a new government; under `onFall: election` it triggers an early election instead. Ministers from parties that leave government keep their offices until reshuffles exist (M4/M5).

## D-027 · Legislators are lightweight records

One record per seat (`mp:<n>`) with party, district, ideology, archetype, courage, loyalty, venality, and trust. Party leaders, ministers, the speaker, and backbenchers sit in parliament as linked records (`actorId`). After an election, actor-linked members are kept first, then the most senior incumbents; gains are filled with new members. Cost: state grew from ~52 KB to ~137 KB and a 20-cycle run takes ~0.33 s (about 14 ms per cycle, inside the 50 ms budget). The 500-seed M1 gate now runs as four parallel shards.

## D-028 · Whip model choices

`s = w·(ideoFit, partyWhip, constituency, deal, trust, donors, pressure)` with archetype weight overrides; `deal`, `donors`, and `pressure` are wired at zero until verbs and coalition deals exist. Confidence-related votes multiply whip strength by 1.5. One draw per legislator decides absence and the vote. Buyable means venal, undecided or leaning no, and cheap enough in elite capital. Unknown positions: parties below observation 1; at level 1 some categories show one step off; the player's own party is always seen at level 3.

## D-029 · Opposition motions and constructive no-confidence

At Aftermath the opposition tables no-confidence when approval is below 38, or below 45 against a minority government, if it holds at least 35% of seats, with a 6-cycle cooldown. The vote is held in the next cycle's Resolution (one cycle of warning). Under constructive rules, the motion names a successor coalition; parties outside it vote against, so a divided opposition cannot topple the government without agreeing on a replacement.

## D-030 · Bills move one stage per cycle

Introduced → Committee (a hostile speaker delays once) → Debate and vote → (second chamber) → executive action (veto when the holder is far from the bill) → override vote → Enacted. Bills come from `Debug draftBill` until the Law Workshop (M5); the SPEC `Propose` command introduces, withdraws, or ties them to confidence. A confidence-tied bill that fails brings the government down.

## D-031 · Snap elections via debug until the Declare verb

`callSnapElection` checks the constitution (`whoCalls: headOfGovernment`) and cooldown. It is a debug op until the Declare verb (M4).

## D-032 · CRI retune and a correction

The discontent weight in CRI moved from 0.5 to 0.6 so discontent 80 pushes CRI above 60 on every seed (section 12), while baseline stays below 40. Correction to the M2 status: `pnpm -s typecheck` piped through `tail` hid the output of failing packages, and three test-only type errors in `economy.test.ts` shipped with M2. They are fixed, and typecheck is now verified per package.

---

## 2026-11-12 · M4 plan

**Plan.** Content first (verb schema with legality, memory, probes; 25 verbs; the verb engine tunables and the fallback resolver; 22 synergies; actor engine tables; four archetypes to reach 12), then state v4 with a v3 → v4 migration, then `core/actors` (memory ring, derived relations, graph and `ripple`), `core/verbs` (targets, the Effect executor, exposure and executors, synergies, the pipeline, contested groups), `core/plans` (condition language, plans, contingencies, Plan B), engine wiring (ApplyVerb, CommitPlan, the actorMemory subscriber, phase hooks), the actor loop, advisors, and off-screen plots, then tests, the client Verb Panel, goldens, and docs.
**Risks.** Spec breadth (two full sections plus FAFO hooks), the cost of an actor loop over 30 actors every cycle, and NPC behavior that is either inert or overwhelming.
**Outcome.** Gate met; see `docs/STATUS.md`.

## D-033 · The Effect union grows by eleven effects

Section 6 lists the effects the union must contain "at least". M4 adds `adjustCapital`, `adjustPowerBase`, `addMemory`, `assignOffice`, `callElection`, `draftBill`, `delayItem`, `probe`, `audit`, `deploy`, and `delegateTask`, so the extended verbs (Appoint, Declare, Legislate, Delay, Audit, Deploy, Delegate) and the probes are data, not code paths. The union stays closed: the schema rejects anything else. `who` is now an enum (`target`, `actor`, `player`, `targetFaction`, `targetParty`, `targetLeader`).

## D-034 · Every verb is legal on every target kind

A verb's `targets` lists the kinds it has authored outcomes for. Every other kind goes to the generic fallback resolver (section 1A rule 2): effects from the verb's first two tags that define the tier, then the defaults in `verbengine.yaml`. Effects themselves fall back to the nearest systemic quantity when a body is missing (tension on a party becomes cohesion, on a region becomes unrest, on the public becomes national unrest), so no legal action resolves to nothing. Acceptance (FAFO 1) checks every pair in every tier; the linter checks the fallback defaults are non-empty.

## D-035 · When verbs resolve

The player's verbs queue from Briefing to Negotiation and pay their costs at queue time (section 6 step 2). In Resolution, `ApplyVerb` resolves at once, as a live response; with a Decision pending and spare Attention it earns the +3 improvisation bonus. NPCs choose their actions in Aftermath (section 7 loop) and those actions resolve in the next Resolution, through the same queue, so player and NPC verbs on one target can meet in a contested group. The player acts as the leader; others act for them only through Delegate or plan steps (cabinet and party members).

## D-036 · Contested groups

When the queue head's target also has queued verbs from the other side, every verb on that target forms one group. Sides are the player (and anyone acting for them) versus NPCs; NPC-only collisions resolve one by one. Each member's pressure score P comes from its normal check; P(player side) minus P(other side) gives one probability and one roll on a fork of `checks`. The player side gets the tier, the other side its mirror (success becomes failure, partial stays partial). One `CheckResolved` (kind `contested_group`) carries every member's P.

## D-037 · Memory through events; relations as derived caches

Systems never write memory directly. They emit `Witnessed` events, and the actorMemory subscriber records them, refreshes the relation cache, and adopts revenge goals (section 7 triggers). A relation field is `base + edge-table bonuses + sum(memory magnitude x per-kind weight) + a fading direct offset`, clamped to 0..100. Verb effects like `adjustRelation` write the offset (keeps 0.9 per cycle). The generator no longer hand-sets trust for rivals and kin; the edge table does it.

## D-038 · Exposure, witnesses, and attribution

Per observer: p(seen) = E/100 x (0.5 + strength/100), where E is the verb's exposure plus illegality, synergy, and tier shifts, minus the leader's poker face; p(attribute | seen) = 0.25 + 0.006 x strength. Face-to-face verbs (`targetAware`) are always attributed by the target. Observers: the target's leader (paranoia), the press (media freedom), rival intelligence (opposition leaders and the intelligence chief for NPC acts, intrigue), and up to three graph neighbours. A press attribution plants a visible `exposed:<verb>:<who>` fact; an unattributed sighting spreads a rumor. A traced illegal act costs institutional trust and approval. Exposure above the ripple threshold (30) spreads the target's reaction to its ties.

## D-039 · Executors (Y3)

A dirty or traceable verb by the player is carried out by the most willing member of staff (cabinet, the intelligence chief, party colleagues) unless `params.personal` is set. Willingness = 0.4 loyalty + 0.3 corruption + 0.2 ambition + 0.2 courage - 0.3 honesty + 0.2 (trust - 50). The executor's skill drives the check and the act is attributed to them; the chain reaches the player with probability 0.35. If nobody clears 45, the player does it personally with +15 exposure ("costs more"). Each executed act records a `Complicity`, a `complicity` memory, and a secret held by the executor and the player. Treatments (reward, scapegoat, ...) arrive with the Y3 feature proper.

## D-040 · Leverage feeds the whip

`shiftPosition` on an actor or party adds leverage (10 per amount, capped at 60, keeping 0.6 per cycle). The whip model's `pressure` term, wired at zero in M3 (D-028), now reads leverage on the legislator's party and linked actor (20 leverage = 1 unit). Persuading or pressuring a party before a vote moves its members.

## D-041 · Plans, contingencies, and the condition language

- A plan pays one Attention for each cycle in which it has steps to run (a step group); `budget.attention` caps how many. Capital is reserved at commit; steps draw on it. A finished plan refunds what is left; an aborted one refunds half.
- A step runs when the steps in `after` have resolved and `delayCycles` have passed since; its `requires` conditions are checked then, and a step whose requirements fail is skipped (decided before the facts).
- Contingencies are evaluated after every resolution step, after votes, and in Aftermath. A match fires once per cycle; its steps queue at half capital, no Attention, and -6 on their checks. A finished plan disarms its contingencies.
- Plan B (section 6): a step marked `planB` that fails is retried once without Attention if a token is left (2 per term).
- The condition language parses to an AST (no eval) with `and/or/not`, comparisons, `in [...]`, and bare-path truthiness over telemetry, derived indices, actors, parties, factions, bills, flags, votes, this cycle's events, plan steps, and rumors. `explain()` returns the evaluated tree.

## D-042 · Learning budget (section 1A rule 4)

The first use of each verb class (its `class`, defaulting to the category) by the player while tick <= 2 is capped: a critical failure becomes a failure and harmful magnitudes are halved. It depends only on the tick and the class, never on how the player is doing. The Briefing shows it as an in-world honeymoon line.

## D-043 · Advisors

Office holders listed in `actors.yaml` advise at each Briefing on a topic of their office. p(distort) = clamp((60 - honesty)/60) x 0.85, plus 0.02 with a concealed or office-seeking goal. The spin follows interest: self-enrichers recommend rewarding themselves, office seekers blame a rival, others understate trouble in their own portfolio (sometimes omitting it) or exaggerate elsewhere. Every distortion carries a tell (portrait, contradiction, cross-check); it surfaces with a chance set by the observation level. Following advice builds the advisor's trust; ignoring three in a row leaves a snub. A captured advisor (foreign influence >= 60, or blackmailed) may enter the long con: honest advice for 3 to 6 cycles, then one confident, harmful item. The view shows claims and surfaced tells only, never truth or spin. A gatekeeper (Y9 hook) can filter items; none is assigned yet.

## D-044 · Off-screen plots

At most three plots run at once (tunable). Each Aftermath a plot may start (35%) among the five most ambitious and powerful free actors: building a power base, an alliance with a party colleague, a general courting an opposition party, taking foreign money, or defecting to a stronger party. Plots advance one stage per cycle, spread rumors (50% per stage), and after three stages come to a head: their effect applies and a visible `plot:<kind>:<actor>` fact appears. Investigating an actor reveals their plots early. A defection is a betrayal of the party colleagues left behind.

## D-045 · The actor loop

Each active NPC updates its beliefs about the player and refreshes goal triggers (coup opportunity for ambitious generals when CRI >= 60, survival after a public scandal, keeping an office). It acts with probability 0.25 + ambition/200, scoring the role-allowed verbs for its top live goal against a few candidate targets: utility = weight x 20 x fit x p - 0.15 x capital - exposure risk + noise. Low-competence actors pick among their top three. The four highest utilities across all actors are queued; NPCs pay from their power base. Hostile verbs aim at the leader only when the actor is hostile; a friendly push on the leader buys the actor informal influence (Y9), not the leader's capital.

## D-046 · The favor ledger

`player.favors` records what the player is owed and what the player owes. Generous acts toward someone who is owed repay the debt first (`promiseKept`), except the act that created it. The player owes only what the player promised: an Appoint with no post becomes a promise due in 8 cycles; letting it lapse is a `promiseBroken` memory and lowers CRED's promise-keeping input. NPC favors to the leader stay in the NPC's relation; the leader never agreed to them.

## D-047 · Secrets and Audit

Actors with corruption >= 60 or foreign influence >= 40 start with a secret (evidence 20 to 70). `revealSecret` gives the secret to the performer; verbs tagged `leak` publish it (a scandal flag, power-base damage, an exposure memory). Audit on the statistics office, the bureaucracy, the executive, or the finance minister exposes cooked statistics: a visible `cooked_books` flag, a CRED statistical-honesty penalty, and the reporting bias stops (follow-up to D-022).

## D-048 · Observer sandbox for NPC-only runs

`EngineOptions.sandbox` keeps a run going through removal from office and past the run limit. It exists only for the M4 gate's NPC-only simulation and soak tooling; the game never sets it.

## D-049 · Flag patterns span segments

Actor and party ids contain a colon (`act:...`, `party:...`), so a `{x}` placeholder in a check-modifier pattern now matches one or more key segments. `requireActorSubject` lets reputation flags (`bluff_called`, `leaker_identified`, ...) apply to checks by the actor they name. 26 modifiers read flags planted by M4 verbs; the rest stay orphan warnings until M6 sprouts (D-011).

## D-050 · State v4 and goldens

`STATE_VERSION` is 4: `verbs`, `plans`, `actorSys` at the root; actors gain `mode`, `scars`, `comeback` (Y2 hooks), `informalInfluence`, `gatekeeper` (Y9 hooks), `ignoredAdvice`; relations gain `offsets`; secrets gain `revealedTick`; `TargetRef` gains `secret`; the memory kind `complicity` (Y3). The v3 → v4 migration seeds relations, rival goals, and secrets; fixture `packages/testkit/fixtures/save-v3.json` was captured from the M3 code. The random bot now tries verbs, and generation issues the first Briefing's advice. Goldens updated intentionally: engine probe `343f674c236092a1` (content `6985a740edeace1a`), replays seed 42 `cd62ad24deb466ba` and seed 7 `d95c3071c99b34bc`; the math/RNG probe `4427f4ffded9ce85` is unchanged.

## D-051 · Legal powers

`legality.rule` is one of `legal`, `headOfGovernment` (the holder of the head-of-government office), `cabinet` (an executive office holder; dismissing someone outside the executive is beyond it), `evidence` (a public scandal or revealed secret about the target; Arrest), or `never` (Bribe). An illegal use resolves anyway, costs institutional trust now and more if traced, and adds its `exposureBonus`.

## D-052 · Twelve archetypes

Populist, Spymaster, Dove, and Dynast join the eight M1 archetypes (section 7 asks for 12). The Valdoria cast now draws spymasters for the intelligence chief, populists and dynasts among party leaders and backbenchers, and doves among foreign ministers.

## D-053 · The shipped game is a Windows .exe

David confirmed (2026-11-12) that Mandate ships as a desktop executable, not a website. This answers open question 2 of the spec (default was "web build first"). The Vite web build stays as the development harness and the Playwright determinism target, and the client keeps the spec's split (`StorageAdapter` with a `TauriFs` implementation, file logs in the desktop build). Packaging uses Tauri as the stack table specifies; it wraps the same client in the system WebView2 (Chromium), so the browser determinism check still covers the shipped runtime. Nothing in `core` changes. Client work from M5 on avoids web-only assumptions (no reliance on URLs, browser tabs, or `localStorage` as the save store).

## D-054 · Desktop shell layout

The Tauri v2 shell lives in `packages/client/src-tauri` beside the Vite client it wraps. `pnpm desktop:build` builds content, then the client, then a release .exe and an NSIS installer (`src-tauri/target/release/bundle/nsis/`); `pnpm desktop:dev` opens the game in a desktop window with hot reload. The Rust side is a bare host (no commands, `core:default` permissions only); saves and file logs move to it through `StorageAdapter` when the spec's `TauriFs` adapter is built. The installer fetches WebView2 only on machines that lack it. The content security policy is unset for now because nothing loads from the network and PixiJS's shader path has not been tested under a strict policy; tighten it in the M11 packaging pass. The placeholder icon (a gold parliament on navy) comes from `packages/client/scripts/make-icon.mjs` and is replaced by final art later. The `tauri` and `tauri-build` crates follow the 2.x line; the CLI is pinned at 2.12.4.

## D-055 · M5 plan

**Plan.** Coalition first (section 9), then lawmaking (section 10), then the gate. (1) `content/coalition` tunables, party red lines, the Banzhaf index, and the formation enumerator (acceptance 9.1, 9.2). (2) State v5 (negotiation sessions, clause contracts, the reaction ladder, cohesion and factions) with a v4 → v5 migration. (3) Negotiation sessions with party AI, logrolling, bluffs and threats as checks, and the `Negotiate` command (9.5). (4) The compliance engine, trust, the reaction ladder, secret clauses and leaks, the adaptation hook (9.3, 9.4). (5) Fragmentation: faction splits, poaching, mergers, expulsions. (6) Real formation replaces the placeholder after elections and collapses, with the constitutional deadline and fallbacks. (7) The 25-clause library and bills built from clauses; lifecycle stages, amendments from actor goals, speeches, judicial review, implementation fidelity, long-tail effects, the budget bill, emergency decrees, sunsets and repeal (10.1 to 10.4). (8) Client: coalition table and a placeholder Law Workshop. (9) The M5 gate playthrough (passes a budget, loses a partner, rebuilds a coalition), goldens, docs, and vault notes.

## D-056 · Red lines, Banzhaf, and formation scoring

Red lines come in two kinds. A **partner** red line ("will not govern with X") makes any set containing both parties infeasible, which is the spec's U = -infinity; formation never lists such a set, in either direction. A **policy** red line is an axis limit such as `economic>35`: crossing it inside a set counts as a scored conflict (-100 each), so the party can still be bargained in at a price (negotiation, M5 slice 3). Valdoria authors four policy red lines; partner red lines are drawn at world generation for pairs at least 60 apart in ideology (mean absolute distance) with chance 0.6, and any red line starts hidden with chance 0.5. All of these draws use a new `coalition` RNG stream, so the other world-generation draws are unchanged. Formation scoring: `spread` is the largest ideology distance between two members (weight 1), an ego conflict is a pair of leaders whose (vanity + ambition) / 2 both reach 65 (there is no separate ego trait), minimal winning adds 8, and connectedness on the economic axis adds 5. Ties break on fewer parties, then more seats, then member ids. More than 8 seated parties: the 8 largest are enumerated. The Banzhaf index is an exact 2^n integer enumeration (capped at 16 seated parties). `CONTENT_SCHEMA_VERSION` is 5 (new `coalition/` folder, `redLines` in the party pool). Goldens updated intentionally: engine `6268a6a112d22262` (content `72aac0df34affbe2`), replays seed 42 `a8240b601035f3ac` and seed 7 `d270bf0123362d9a`; the math/RNG probe `4427f4ffded9ce85` is unchanged. No state shape changed, so there is no save migration in this slice.

## D-057 · State v5

`STATE_VERSION` is 5. Parties gain `salience` (issue weights w_k per ideology axis, drawn in 0.2..1.0 from the `coalition` stream after red lines) and `origin` (founding, split, merger, or new; for fragmentation). Coalition clauses gain the contract fields `parties` (who agreed; a secret clause excludes the rest), `createdTick`, `status`, and `breaches`. `CoalitionState` gains `formateur` and `ladder`, one reaction-ladder record per partner (step, grievance 0..100, since, and a deadline that only an ultimatum has). A new root `coalitionSys` holds negotiation sessions (the SPEC `NegotiationSession`, plus `purpose`, `status`, `accepted`, `revealed`, `openedTick`; each SPEC move also records its `round` and who made it), the formation process, the player's credibility with every party (starts at 60), and the count of player breaches for the adaptation hook. The hard-coded `NEW_PARTNER_TRUST` moved to `content/coalition` (`partners.initialTrust`, still 60), so `applyGovernment` now takes the content bundle. The v4 → v5 migration uses its own `migration.v5` stream: it seeds red lines only for saves made before slice 1 (all empty), draws salience, takes the formateur to be the member without a trust entry, and starts every partner calm. Fixture `save-v4.json` was captured before the bump; the v3 fixture now migrates through v4 into v5. Coalition invariants live in `core/src/coalition/validate.ts`. Goldens updated intentionally: engine `c975ce6302d0e0ea` (content `6cd70fceed309609`), replays seed 42 `4eed3039210f4231` and seed 7 `0bea87105d563d27`; the math/RNG probe is unchanged.

## D-058 · Negotiation sessions

`core/src/coalition/negotiation.ts` implements section 9's mini-loop. **Utility:** U = sum w_k sat_k x 10 + O_office + L_ego - E_risk + sweeteners. sat_k is 1 at the party's ideal, 0 at 40 points away on that axis, and -1 at 80 or more (budget lines: ideal = -0.2 x economic, span 40; appointments and pardons have fixed values). The first draft used a 100-point span, and parties accepted offers far from their core issue; 40 makes a coalition cost real concessions. O_office = 20 x (portfolio share - Gamson share) x (1 + 0.5 x leader corruption / 100). L_ego rewards an ambitious leader who gets a prestige post (foreign, finance, interior, defense) and costs half as much when snubbed. E_risk grows with approval below 50, with every clause the player has breached, and with media heat (+1 per round). **Reservation:** 2 + 8 x Banzhaf + 4 x (1 - trust/100) + 3 x paranoia/100, where trust is coalition trust for partners and the player's credibility otherwise; time pressure lowers it by up to 3 for parties with less power than seats and raises it by up to 2 for the rest; believed bluffs (-3) and threats (-4) lower it, half on a partial. A crossed red line is checked before U, so no infinity is ever stored. **Party AI**, in sorted order: a partner red line (checked first; it is absolute) walks out of formation talks; a crossed policy red line draws a Counter at the limit and reveals the line; U >= reservation accepts; the last round walks; a strong party far below reservation stalls while rounds remain; otherwise it counters on the largest w_k x shortfall, moving from its ideal toward the offer by 0.6 x clock, and logrolls: if another issue weighs at least 0.35 less, it concedes that one to the player's position in a Package. With policy satisfied it asks for a portfolio, prestige first. **Termination:** a session runs min(maxRounds, patienceRounds = 12) rounds; in the last round every party accepts or walks, so sessions always end, deterministically (test 5). **Player moves:** an Offer (SPEC `{ issue, position }`, to one party or all), Package, Threat, Sweetener, and Bluff each cost one round and 1 Attention; Accept (adopt a party's last counter) and WalkAway are free. Bluffs and threats are checks through the section 5 resolver (skill: negotiation; credibility as a visible modifier; the `bluff_called` flag counts against later bluffs). A called bluff costs 15 credibility with the target and 5 with everyone else at the table; a threat costs a partner 5 trust either way. Money sweeteners are paid in capital (elite first); posts, favors, and pardons go on the favor ledger, due in 8 cycles. **Extensions to SPEC shapes:** moves carry `outcome`, Sweetener and Bluff name their target, Package has `to`, and parties may `Stall`; a new `OpenNegotiation` command opens talks (Agenda or Negotiation phase), while `Negotiate` moves happen in the Negotiation phase. The fogged view lists each session's offers, every party's last word, who accepted, and revealed red lines, and shows hidden red lines as "?"; utilities never appear. The random bot now opens talks and makes up to three random moves per Negotiation phase, so the M1 gate exercises negotiation under full validation. Goldens: replays seed 42 `d40af72913911879` and seed 7 `a8662b2f652a9b17` (content `4aad0920b3b7a3a0`); the engine probe is unchanged.

## D-059 · Clause compliance, the reaction ladder, secret clauses

**Government policy.** Policy clauses need something to be tested against, and the spec has no policy state, so `coalitionSys.policy` (one position per ideology axis) holds the government's policy. A new government starts at the seat-weighted ideology of its members; a continuing one keeps its policy; every enacted bill with a position moves it 25% of the way toward that position. Promises therefore need legislation to be kept. **Clauses from agreements.** When a session is agreed, every issue the player actually put to a coalition partner (offers, packages, adopted counters) becomes a clause owned by that partner: a policy clause holds while policy on that axis is within 15 of the promise; a portfolio clause holds while the office is held by someone from that party; an appointment clause while that actor holds that office. Budget lines and pardons wait for the budget bill and pardon follow-through (slice 7). Severity = round(2 + salience x 7) for policy, 6 for posts; deadline = now + 4 cycles. Deals with parties outside the coalition make no clauses (no contract to break). An offer or package marked `secret` (to one party) makes an invisible clause shared only by the formateur and that partner. **Compliance (Aftermath).** Each active or kept clause past its deadline is tested through the condition language, extended with `coalition.policy.<axis>`, `coalition.trust.<party>`, `coalition.member.<party>`, `coalition.holder.<office>`, `coalition.seats`. Delivered: kept, +4 trust. Failed: breached once, -severity x 3 trust, grievance +severity x 4, a `broke_promise:<party>` flag (it already penalizes persuade and negotiate checks against that party), and the player's breach count rises. Kept or breached clauses retire after 16 cycles. **Ladder.** Rungs at grievance 10/25/45/60/75/90 (private complaint, public warning, ultimatum, boycott, resignation, exit). A breach or leak jumps straight to the rung reached (section 9 test 3); otherwise partners climb one rung a cycle. A proud leader ((vanity + ambition) / 2 >= 70) skips a rung; a timid one (courage < 30) never passes a public warning. Grievance falls 3 a cycle and 8 per successful concede, reward, persuade, or negotiate verb on the party or its leader; a partner steps down a rung once grievance is 8 below it. An ultimatum lasts 2 cycles and then becomes a boycott if grievance has not fallen. Boycotting partners whip against government bills and go free on confidence votes; at resignation the party's ministers leave office; at exit the party leaves the government (seats, trust, ladder, its clauses, its ministers), and if only the formateur remains the coalition record is cleared (single-party minority or majority government). **Secrets.** Each cycle a secret clause leaks with chance 0.04 + 0.02 x parties privy + 0.0006 x media freedom (a fork of the `coalition` stream per tick and clause). A leak makes it visible, costs every excluded partner 15 trust and 20 grievance in the same cycle, and plants the visible flag `ScandalLeak` (section 9 test 4). **Adaptation hook.** After 2 player breaches, parties at the table add an `upfront` premium of 4 to their reservation (money sweeteners pay it), and every new partner agreement adds an exit clause: the partner leaves if its trust falls below 40. The random bot now also makes secret offers. Goldens: replays seed 42 `6ddf51d2dec3507b` and seed 7 `f1859d5dfe0e5928`, engine `c5382c93e4530922` (content `6040224168decec3`).

## D-060 · Fragmentation

`core/src/coalition/fragmentation.ts`, run in Aftermath after coalition upkeep. **Cohesion** moves each cycle by: -0.1 per point a governing party sits beyond 20 from government policy; -2 per visible flag naming the party whose key starts with `scandal`, `broke_promise`, `ScandalLeak`, or `bribery_exposed`; -0.3 per member (not the leader) with ambition >= 75; +1 recovery while below 70. **Splits.** A party below cohesion 35 with at least 6 seats splits with chance 0.3 a cycle (at most one split a cycle, most brittle first). The breakaway takes 20 to 40% of the seats: the rebel's own seat, then the least loyal members (never the leader's or the player's seat). It is led by the party's most ambitious named member, leans 15 further out on the parent's strongest axis, refuses the parent as a partner, starts at cohesion 75, takes a matching share of appeal and vote share, and is named from content patterns (`{name} Renewal`, `True {name}`, `{name} Reform Wing`). The parent regains 15 cohesion. A party whose only named member is its leader cannot split: there is nobody to lead a faction, and inventing new characters mid-run is left to M6 scenarios (the outsider populist). No split once 9 parties exist, which keeps the power indices exact. **Poaching.** A player Reward, Persuade, or Bribe with `params.poach = true`, resolved at success or better on a seated member of another party (not its leader, and not the party's last seat), moves that seat to the player's party: the victim loses 6 trust (if a partner), 8 credibility, and 3 cohesion. Raising the poached member's own electoral risk waits for per-member electoral modelling. **Expulsion.** A new `Expel { actor }` command (Agenda or Negotiation) moves a seated member of the player's party to the ideologically nearest other party, with a known `betrayal` memory (-40) toward the player, so the M4 grudge machinery takes over. **Mergers.** Two opposition parties within 15 of each other, the smaller at most 5% of the chamber, and neither refusing the other, merge with chance 0.02 a cycle. The smaller is folded into the larger: seats, members, appeal, and vote share move; every reference (credibility, observation, motion lines, session seats, red lines) is removed. Governing parties and the player's party never merge. New `PartySplit`, `MemberCrossed`, and `PartiesMerged` events. The random bot sometimes sets `poach` on actor targets. Goldens: replays seed 42 `b9723b723f28572c` and seed 7 `32f7fc1b56677b5b`, engine `8d0130ddcd2b2437` (content `76f6e05e371f7dc8`).

## D-061 · Government formation

The M3 placeholder (`chooseGovernment`: largest party plus nearest partners) is no longer used by the game; `core/src/coalition/government.ts` replaces it. **Formateur:** the largest party (ties: vote share, then id). The constitution has no formateur field yet, so this is the default the spec lists first; the head of state's pick can be added with constitutional reform. **Default terms:** `bestGovernment` takes the top-scored feasible set containing the formateur (D-056 scoring, partner red lines respected), or the formateur alone if none exists. It forms the founding government, NPC-led governments after an election, the government after a fall with `onFall: formation`, and the opposition's successor slate. **Player-led formation:** when the player's party is the formateur after an election, it governs alone as a caretaker for 2 cycles while the player negotiates (`OpenNegotiation` with purpose `formation`; only allowed then). The view lists the top 5 starting sets. An agreed formation session forms the government from the formateur and every party that accepted (unless that pairs refusing parties), then turns the agreement into clauses. While a formation is in progress the opposition tables no confidence motions. **Fallback at the deadline** (content `formation.fallback`, section 9 step 6): `grand` (default: the formateur plus the largest parties that will sit with it, until a majority), `minority` (the caretaker stays), or `election` (a snap election). The game keeps M3's rule that the player is removed when another party is formateur. New `FormationStarted` and `FormationFailed` events. The random bot opens formation talks with the first starting set. The M3 election-plausibility gate now accepts a caretaker or a red-line minority after an election. Goldens: replays seed 42 `762d6b36d178c402` and seed 7 `82c30121fda034af`, engine `dc598ef86a6ff5ee` (content `89d33df6dc810727`).

## D-062 · Clause library, judicial review, fidelity, long-tail effects

**Library.** 25 clauses in `content/clauses/` (grouped by theme: economy, society, state) across 14 policy areas; `fuel_subsidy_cut` is the spec's example verbatim. `CONTENT_SCHEMA_VERSION` is 6 (`clauses`, `law`). Effects are time-phased; `delta` is an arithmetic expression over the clause's parameters, parsed into a tree (`core/src/law/expr.ts`, no eval). Supported metrics: `econ.*`, `society.*`, `security.*` (one-shot deltas, clamped to the economy ranges); `econ.deficit` (also moves the spending lever by the same amount, because the economy recomputes the deficit from flows every month and a one-shot write would vanish); `policy.<lever>` and `sector.<id>.<subsidy|tax>` (persistent, recorded on the bill for a later sunset or repeal); `society.regions.<rural|urban|all>.<unrest|separatism>`. Approval effects with `bloc` scale by that bloc group's share of the electorate. `requires` and `if` use the condition language, the condition is checked when the effect falls due, and a failed condition skips that effect for good. `chance` is a fork of the `law` stream per bill and effect. `startScenario` plants a hidden `scenario_request:<id>` flag until the M6 framework reads it. The content linter checks that deltas read only declared parameters and that metrics are in the vocabulary. **Drafting.** A new `DraftBill` command (Briefing to Negotiation) drafts from up to 6 clauses with validated parameters and an enforcement level; the bill's position is the mean clause ideology, its constitutional risk the riskiest clause plus 10 per risky tag (rights, federalism, retroactivity, delegation). `Propose introduce` starts it through the M3 stages. **Judicial review.** When a bill would become law, it goes to court if review is strong and risk >= 10, or weak and risk >= 40. p_strike follows the spec formula; until courts have members, the court's ideology is the centre (`law.review.courtIdeology`); a packed court subtracts 0.3. An adverse ruling narrows a multi-clause bill (its riskiest clause removed) half the time, else strikes it (Killed). The player's responses (obey, redraft, pack, ignore) are left for later. **Killed bills** stay in the pipeline for 4 cycles and can be re-introduced, but not in the cycle they died (section 10 test 1). **Fidelity** follows the spec product with each factor normalized to a reference (compliance 70, capacity 70, minister competence 60, capped at 1.2): taken raw, four factors near 0.6 multiply to about 0.15 and laws would barely act. It is also multiplied by the clause's own compliance, plus the enforcement boost (-0.1/0/+0.1), minus lobby drag from losing sectors (lobby power x 0.3). The minister is the holder of the bill's ministry (the player for head-of-government bills). Below honesty 40 the minister's report overstates fidelity by up to 0.35 (section 10 test 4); the view shows only the report. Fidelity is refreshed every Briefing, and enforcement costs move the spending lever. **Timing.** Cycle-0 effects apply at enactment; later effects apply at the Briefing `at` cycles after, before the economy runs (section 11 update order). A law moves from Implementation to LongTail once every effect has fallen due. New events `JudicialRuling`, `LawEnacted`, `LawEffect` (with `hidden`). The view gains `laws` (the clause catalogue and the statute book with reported fidelity). The random bot drafts bills from random clauses and introduces drafts. Goldens: replays seed 42 `9331688b77bd8496` and seed 7 `598c4c7ade16f37f` (content `46a7eb453293dcbf`).

## D-063 · Flags outlive their subjects

The M1 gate (seed 408) found a flag naming a killed bill that had since been pruned, which broke the flag-subject invariant. `retargetSubject(store, from, to)` now runs whenever a subject leaves the world: a pruned killed bill and a withdrawn bill are dropped from flag subjects (the flag and its key stay, so what happened is still remembered), and a party absorbed in a merger is replaced by the party it joined. Regression tests cover both paths.

## D-064 · Amendments and speeches

`core/src/law/amendments.ts`. **Amendments** are generated when a bill is introduced (just before committee) from the people around it, standing in for the actor goal engine: a coalition partner whose ideology sits between the support and oppose distances (25 and 45, M3 values now in `content/law`) offers a softening of the most extreme clause (each parameter moves 25% of the way back to its minimum); a member of a governing party with corruption >= 60 asks for pork; any member with corruption >= 45 asks for a carve-out; an opposition leader beyond the oppose distance with ambition >= 60 slips in a poison pill; a moderate party proposes an 8-cycle sunset on a bill of salience >= 40. At most 3 per bill, one per person, chosen by a seeded shuffle. A new `Amend` command accepts or rejects one (Briefing to Negotiation); anything still open when the bill reaches its vote lapses as rejected. **Accepting** gives the amender's party +15 whip leverage; pork and carve-outs add 1 corruption perception; pork costs +0.2 on the spending lever at enactment; each exemption costs its clause 0.05 fidelity; a poison pill adds 20 constitutional risk (toxic to the courts); a sunset sets the bill's sunset tick. **Rejecting** a partner's amendment adds 5 grievance (consultation not honoured), and a refused poison pill leaves the amender a known snub (-15). **Bill position** is now intensity-weighted: each clause's ideology is scaled by how hard its parameters are pushed (value / default, 0.25 to 2), so a softening really moves a bill toward the centre. **Speeches:** a new `Speech` command (Negotiation, bill in Debate, 1 Attention) in one of four tones is a check (skill oratory, public mood as a visible modifier). Success moves public support by 0.08 to 0.18 by tone, partial by half, failure loses 60% of that; partisan successes add 2 cohesion to governing parties, conciliatory ones give opposition parties +5 leverage. Before every bill vote, the leader of the largest opposition party answers (base 45, -0.1 support on success). Public support feeds the whip's constituency term. The random bot answers amendments and sometimes speaks. Goldens: replays seed 42 `d5f5418a72acec20` and seed 7 `460bf66ceb139d3b` (content `dd1afccb056c7c4c`).

## D-065 · Budget, decrees, sunsets, repeal

`core/src/law/special.ts` (exported from the core index, not `law/index`, to avoid an import cycle). **Budget:** every 4 cycles (a year) an `Annual budget` bill is introduced automatically at the current spending, transfers, and tax-adjust levels, positioned at government policy (so it usually passes). The finance minister's revenue forecast is optimistic by up to 8% below honesty 40, and a hidden `optimistic_forecast` flag records it for the bond-market scenarios of M6; the view shows only the forecast. A new `SetBudget` command changes the lines before the debate, and the bill leans left with more spending, transfers, or tax (3 points per point). Enacted, the budget sets the levers (no later reversal: it is next year's baseline). Killed, or still not passed a year after introduction (lapsed), it falls back per `law.budget.fallback`. The constitution schema has no budget fallback yet, so `rollover` is the default (levels stay, -2 approval, a visible `budget_failed` flag); `shutdown` also cuts spending 2 points and approval 5 more; `fall` calls a snap election. **Decrees:** a new `Decree` command, refused unless the constitution enables emergency powers, makes clauses law at once with a sunset at the constitution's duration. Each decree adds 5 slide, costs 3 institutional trust, and plants or strengthens the visible `emergency_powers` flag (the staff begin to expect it). When the constitution lists the court as a check, a reviewable decree faces the court first. Renewal votes are not modelled; a lapsed decree can be decreed again. **Sunsets:** at Briefing, a law past its sunset becomes `Sunset` and its persistent levers are taken back (`revertLevers`). **Repeal:** a new `Repeal` command drafts a repeal bill positioned as the mirror of the law. When enacted, the law becomes `Repealed`, its levers come back, and repealing a law with public support >= 0.2 plants a visible `repealed_popular_law` flag (a dossier signal for M8). Goldens: replays seed 42 `5b074979a31e21f9` and seed 7 `e8335d8cda3157b7`, engine `69d78ba9c239a5a2` (content `31dfeb70a92069e7`).

## D-066 · Mid-term rebuilding and the M5 gate

Section 9 says the player can replace a kingmaker "by courting another partner", but formation talks were only possible right after an election. `canCourtPartners` now allows formation talks whenever no formation is under way and a government led by the player's party has fallen below a majority (a partner left, split, or was poached). An agreed session adds every party that accepted to the current government, and the deal becomes clauses as usual. The view exposes `coalitionDetail.canCourt`, and the client shows an "Invite into government" button then. **The M5 gate** (`packages/testkit/src/m5gate.ts`, `m5-gate.test.ts`) plays seeds 1 to 12 through engine commands with validation on every dispatch. The only setup is an Attention pool of 30, so talks can run several rounds in one phase. On every eligible seed, the annual budget passes (enacted at tick 7). Each cycle the player promises the partner a ministry their own party holds and never hands it over; the breaches cost trust and climb the ladder, after two breaches the partner's next deal carries an exit clause, and low trust triggers it (tick 14). The player then courts the best set of parties outside government (one or two of them) and rebuilds a majority (tick 15). Measured: 11 eligible seeds, 10 with the full story and the player still in office (seed 3 rebuilt with a bare 151 of 300 and fell later). Two things the gate showed about balance: a single broken policy promise only reaches a public warning and then cools off, so partners leave over patterns, not one slip; and bargaining that only took counters and handed out favors still worked, which M9 balancing should revisit.

## D-067 · M6 plan

**Plan.** (1) Sprouts: `content/sprouts/` rules in the spec's shape (conditions over flags with `{var}` bindings, actors, metrics, scenarios, and condition strings; chance with labelled modifiers; delay; cooldown; emissions), shared event templates in `content/events/`, the sprout engine at Aftermath on the `sprouts` stream with probability breakdowns, emissions scheduled as `ScheduledItem`s of kind `sprout`, hidden flags a sprout reads revealed when it fires, and state v6 (sprout, scenario, and systemic-event state in one bump) with a v5 → v6 migration. Sprouts are authored to read every flag M4 and M5 content plants. (2) The scenario framework (roles, states, tripwires with clarity by observation, transitions with chance and delay, player outs, outcomes, overlap) and four scenarios: military coup on the lite military state, coalition betrayal, bank run and debt spiral, and the charismatic outsider (which the fuel subsidy cut requests). (3) The systemic event generator at Briefing (1 to 4 events by volatility, diversity penalty, pileup limit, interrupt events open decisions). (4) The cascade tracker and post-mortem data, and the full content linter (orphan flags become errors, positive-only effect lists, catastrophic scenarios without a tripwire). (5) The gate: golden chain, counterfactual, telegraph over 1,000 runs, and a 2,000-run soak through the CLI.

## D-068 · Sprouts

`core/src/flags/sprouts.ts` and `templates.ts`; content in `content/sprouts/`, `content/events/`, `content/butterfly/`. `CONTENT_SCHEMA_VERSION` 7, `STATE_VERSION` 6: a `butterfly` root (sprout cooldowns and a fired-sprout history of 120 records, scenarios, systemic events) with a v5 → v6 migration tested on a stored v5 fixture. **Rules** follow the spec's shape. Conditions: `flag` (a key pattern whose `{var}` segments bind to the matching flag's key, so one rule fires separately for each subject, at most 8 bindings per rule per cycle), `actor` (a bound actor's trait), `metric`, `scenario`, and any condition string. Chance = base plus labelled modifiers (`perStrength` x flag strength; `add` past a metric bound; `per` x (trait - pivot) / 100), clamped to 0..1, with the breakdown recorded on the `SproutFired` event and in history. The roll is a fork of the `sprouts` stream keyed by tick, rule, and binding, so it never depends on evaluation order. A success sets the cooldown (per rule and binding) and emits after `delay` cycles, either at once or as a `ScheduledItem` of kind `sprout` emitted at a later Aftermath. **Emissions:** an event template (its effects apply; a `SystemicEvent` names the subject, its domain and severity, whether it is a warning, and its clarity = observation of the subject / 4), a flag, a one-shot metric change, or a scenario start. Scenario starts are recorded as hidden `scenario_request:<id>` flags with the roles in the flag data, the same channel clause effects already use, so the scenario framework (slice 2) consumes both and sprouts never import it. **Post-hoc explanation:** hidden flags a rule read become visible when it fires (`FlagRevealed`). **Content:** 33 event templates and 40 sprouts read every flag the M4 verbs, M5 clauses, and M5 coalition and budget code plant; the content linter now counts sprouts, chance modifiers, and `flag:` references in condition strings as readers, and clause, sprout, and template plantings as planted, so orphan-flag warnings are 0 (they become errors in slice 4). The orphan rule is checked for content-planted flags; flags planted in code (`broke_promise`, `ScandalLeak`, `budget_failed`, `emergency_powers`, `optimistic_forecast`, `repealed_popular_law`, `scenario_request:*`) are read by check modifiers, sprouts, or the scenario framework.

## D-069 · Scenario framework

`core/src/scenarios/index.ts`; content in `content/scenarios/` and `content/events/scenarios.yaml`. **Definitions** carry roles (cast from commanders, cabinet, party leaders, the opposition, coalition partners, or anyone, by the highest or lowest trait, seats, or coalition trust, never doubling up), a start state, an optional trigger (condition, chance, cooldown), and states with on-enter effects, an `irreversible` mark, tripwires (warning templates rolled each cycle), ordered transitions (condition, chance with labelled modifiers, minimum cycles in the state), player outs (a successful verb from a list on a role, or on a raw target such as `public:public`), and an optional terminal outcome (an ending event, a partner leaving, or the end of the run). Conditions use the section 6 language with role names in braces, and can read other scenarios through a new `scenario.<id>.state` / `.active` path, so scenarios interact. **Engine (Aftermath, after sprouts):** consume `scenario_request:<id>` flags (from law effects and sprouts; roles in the flag data), then triggers, then step every running instance in id order: a role that left the world ends it as `moot`; outs; tripwires; the first transition that holds and rolls its chance wins, and its breakdown is recorded. One instance per definition, at most 4 running, the 12 most recent ended ones kept. **Telegraph rule:** a transition into an irreversible state goes through only if a warning went out in an earlier cycle; otherwise the engine emits one of the scenario's warning templates now and holds the step. Section 15 test 3 therefore holds by construction, and the test checks it over 1,000 runs. A run-ending outcome (a seized coup) goes to `GameOver` except in the observer sandbox. **Content:** five scenarios. Military coup (catastrophic; Grievance, PlotForming, Recruiting, irreversible Execution, then SeizedPower, Suppressed, or Dissipated); coalition betrayal (Wavering, Courted, then Stays, Defects, or Departed); bank run (catastrophic; Jitters, Run, irreversible Panic, then Bailout or Default, or Contained); charismatic outsider (the scenario the fuel subsidy cut requests); and a protest wave (the one protest restrictions request; the spec's civil coup is larger and later). The coup is built on the lite military state (commanders and the CRI); the spec's three-round execution comparing loyal and rebel power waits for the M10 military model, and until then the outcome is a chance driven by the CRI and approval. The spec's `general_warns_of_coup` sprout is authored, and its `warned:coup:<general>` flag lowers the odds that recruiting turns into execution. With the aide pardoned the warning comes first in at least 90% of coups, and without it never (section 15 test 2). The linter checks every state and template reference, requires tripwires to be warning templates, rejects a catastrophic scenario without tripwires before an irreversible state, and counts scenario conditions as flag readers.

## D-070 · Systemic event generator

`core/src/flags/generator.ts`, called at Briefing right after the economy runs, so conditions see the fresh state. Templates with a `generator` block are candidates when their `requires` holds; weight = base x every multiplier whose condition holds. N = clamp(1 + floor(volatility / 33), 1, 4) events are drawn without replacement from a fork of the `events` stream keyed by tick. Each draw multiplies the remaining weights of its domain by 0.35 (the diversity penalty). A high-severity draw is skipped, and its slot stays free, while 2 high-severity events are open; events stay open for 2 cycles. 21 generator templates cover the spec's examples that fit the current model (currency attack, wildcat and general strikes, mass protest, refugee surge, border incident, leaked treaty annex, foreign election interference, grid cyberattack, assassination attempt, hostage crisis, pandemic wave, natural disaster, corruption expose, oligarch buys outlet, coalition ultimatum, leadership challenge, court defies government, secession referendum call), plus two economic upsides (export boom, investment), because FAFO forbids a world that only punishes. Events that need systems not built yet (bank run as an event, foreign scenarios) live as scenarios or wait. **Interrupts:** four events open a decision with options that carry their own effects; `ResolveDecision` applies the chosen option. An unanswered event decision takes its first option when Resolution begins, so neither the player nor a passive bot can stall the cycle: doing nothing is a choice, and the first option is authored as the do-least one. Adaptive bias from the dossier waits for M8. The linter checks interrupt strings and counts generator conditions as flag readers.

## D-071 · No negative zero in state

The save round-trip test (500 mid-game states) found `-0` in live state: rounding a tiny negative number (a negotiation counter, a bill position, budget positions, government policy) or negating a zero (a repeal's mirrored position) gives `-0`, which JSON writes as `0`, so a reloaded save differed from memory even though the hashes matched. Each source now adds `+ 0`, which turns `-0` into `0`, as do the M4 `round2` helper and probe bands. Hashes and replays are unchanged, since canonical JSON already wrote `-0` as `0`.

## D-072 · Post-mortem data, the full linter, and the M6 gate

**Cascade tracker and post-mortem** (`core/src/scenarios/postmortem.ts`, data only; the screen is M8). The causal graph is reconstructed from state rather than from a separate log: flags remember the event that planted them (`source`), the verb history carries those event ids, laws are named in the subjects of the flags they plant, broken promises are `broke_promise:<party>` flags, and every fired sprout and scenario step stores its probability breakdown. A sprout credits the origin of every flag its conditions required with its whole firing probability, plus each flag term of its breakdown; a scenario step credits the flags its condition terms read. The top 5 origins by total contribution are the pivotal choices, each with the sprouts and scenario steps it fed and the "if you had..." alternatives: the outs of the scenarios that ran (else `negotiate`, `concede`, `delay`). The view carries the post-mortem only once the run has ended. Scenario starts triggered by requests are not yet credited to the law or sprout that asked for them (the request flag is consumed); the scenario's own steps still are. **Linter:** orphan flags are now errors (section 15 rule 3); a verb with no cost and no exposure, or a clause with no losers and no enforcement cost, is an error (`no-free-lunch`, rule 1); a catastrophic scenario without warning tripwires before an irreversible state is an error (rule 2, D-069). Section 15 test 4 checks all three. **Gate.** Section 15 test 1 (golden chain): a scripted run enacts the fuel subsidy cut (cutPct 40) at cycle 2 with approval at 40; over 200 seeds the charismatic outsider starts in 27.5% of runs, always at cycle 5 (the spec's 35% chance in the clause's cycle-3 effect, gated by the hidden rural-anger flag and approval below 45; the band is 25% to 60%). Test 2 (counterfactual) and test 3 (telegraph over 1,000 runs) pass in `scenarios.test.ts`, test 4 in `postmortem.test.ts`. The 2,000-run soak runs through `pnpm sim:soak --runs 2000 --cycles 20` (results in STATUS).

## D-073 · M7 vertical slice (built; the playtest gate is David's)

The M7 scope is in place in the placeholder client. Leader's Desk, Briefing and telemetry terminal, Parliament with the whip count, the Verb Panel, the Law Workshop, the Bargaining table, and the Coalition panel came from M1 to M5; M7 adds the morning papers (the briefing's events, most recent first, warnings marked as rumors, read from a new `news` view that carries text keys, domain, severity, and the warning mark, never the hidden mechanics), decision interrupts (prompt and options; answered through `ResolveDecision`; unanswered ones default at Resolution, D-070), a basic Plan Board (pick verb and target, add steps that each follow the last, commit as one plan with a budget of 1 Attention and 4 capital per step), and the text Post-Mortem (shown once the run ends: cause, the five pivotal choices with their weight, what they led to, and the alternatives). Scope numbers: one country (Valdoria), parliamentary, 5 parties per run, 25 verbs (all 12 core plus the extended ones), 25 clauses, 21 systemic events (spec: 20), 5 scenarios (spec: 3). Verified in the desktop app's browser: 40 Space presses play 8 full cycles with the keyboard only, the papers fill from the world's state, an assassination attempt opens a decision that a click resolves, and there are no console errors. **The gate is a human one:** David plays a full term, reads the Post-Mortem, and writes feedback here before M8 begins. Observed while checking: border incidents come up often (weight 0.8 with no condition, three times in nine cycles); a candidate for the balance pass.

## D-074 · Playtest round 1: the UI redesign

**Feedback (David, first M7 playtest session):** the UI looked bad. The M1 to M7 panels had been stacked on one long page in system fonts, so nothing read as a game. **Response:** the game screen was rebuilt on spec section 18 without touching core or the view. A two-row top bar (title, nation, term, cycle and phase; a phase stepper; Attention pips and public and elite capital meters; Guide, CRT toggle, and the primary Next phase button with its Space hint). A scene rail on the left (Desk, Briefing, Parliament, Negotiation, Law workshop, Actions) with procedural 8x8 pixel icons and a badge when a decision waits. The active scene in the middle (the desk keeps the Pixi scene and adds four glance stats and the front page; Briefing groups the telemetry into Economy and Society with readable labels; Parliament draws the seat bar with the majority tick and a stacked whip bar per motion). An inbox on the right (decisions first, then the papers, then the build hashes folded away). Scene mood colours follow the spec (amber desk, blue parliament, red crisis); whip states are drawn as patterns, not good/bad colours (FAFO). Three SIL OFL fonts are bundled through Fontsource (Silkscreen for pixel labels, VT323 for numbers, IBM Plex Sans for reading; ASSETS.md), so the .exe needs no network. The layout narrows to one column under 1200 px and moves the rail to a bottom tab bar under 720 px; reduced motion is respected. The old raw event-kind log is gone, since it named hidden events. UI preferences (guide dismissed, CRT on) stay in WebView storage as before; they are settings, not saves, so the StorageAdapter rule does not apply. Goldens were regenerated for the new strings (content hash only; replays unchanged). The M7 gate still waits on David finishing the playtest on the new screen.

## D-075 · Playtest round 2: readable scenes

**Feedback (David, after D-074):** the desk was bad and should show the chamber as a half circle with a dot per member; the economy readout was unreadable and should be more comprehensive; advice and the papers needed a different font; Parliament was not readable; Negotiation, Law workshop, and Actions needed the same treatment. **Response (client only; core, the view, and the rules are untouched):**

- **Type.** The pixel font (Silkscreen) is kept only for the title, scene names, and the rail. Everything read is IBM Plex Sans, numbers are IBM Plex Mono with tabular figures, and the papers and advisor quotes are IBM Plex Serif. VT323 is gone. All are SIL OFL 1.1 and bundled (ASSETS.md).
- **Hemicycle.** `ui.tsx` draws the legislature as a half circle with one dot per seat. Rows are sized so dots sit as far apart along a row as rows sit from each other. Parties fill wedges, the opposition from the left and the government bloc ending on the right, with a dashed line at the majority and the government's seats in the middle. Hovering a party (dot or legend) highlights its members. Party colours are fixed identity colours assigned by party id, never good/bad. Empty seats are drawn as outlines.
- **Desk.** The placeholder Pixi desk canvas comes off the Desk scene; the hemicycle is its centrepiece. `desk.ts` and the Pixi dependency stay for the section 18 Pixi scenes and the M11 art pass. Beside it: Today (lead headline, decisions waiting, Attention, cycles to the election) and At a glance (approval, stability, growth, unemployment with change and trend). Below: a card for each scene with what it is for.
- **Briefing.** Each telemetry figure is a card: value and unit, the uncertainty as plus or minus, change since the last reading (a neutral arrow), an SVG trend line, a 0 to 100 scale with the band for society indices, a "reported late" tag, and one line on what the figure is. Units and descriptions are strings. The papers are a front page (masthead with the nation's name, the lead story large, the rest in columns, warnings marked unconfirmed). Advisors are memos (initials, name, office, the claim as a quote, the suggestion, any tell). Rumors name people instead of ids.
- **Parliament.** Hemicycle and legend, motions with a labelled whip bar (counts inside the segments, a key with numbers, a "counted for / needed" line), the last vote, and one card per party: leader, government or opposition, seats, voting power, cohesion, standing with you if a partner, and red lines (hidden ones read "Unknown red line").
- **Negotiation.** Pick a party from cards (seats, side, trust word). An open session shows each side's last word as a speech bubble, a round tracker, "on the table" (each side's position per issue), and a labelled offer form. Formation options show their seat totals. Recent talks are listed. Coalition standing sits alongside.
- **Law workshop.** Area filter chips, a clause list, parameters as labelled sliders with their range, enforcement as a three-way switch. Bills show a stage track (draft, introduced, committee, debate, vote, enacted), budget lines as labelled figures, and amendments as "who wants what". The statute book shows reported delivery as a bar.
- **Actions.** Step 1: actions grouped by category, each with its cost. Step 2: targets valid for that action (the verb's target kinds), grouped and searchable, with each person's office. A confirm bar names the action, the target, and the cost. Below: the queue, what happened (with the outcome tier), readings, and the plan board, which now uses the same choosers and shows names, not ids.
- **Inbox.** Decisions list their options as full-width choices and say that the first option stands if none is chosen (D-070). Headlines are in the serif.

Raw ids no longer reach the screen. Offices, parameters, issue kinds, target kinds, domains, and plan states read from strings, with a humanized fallback. FAFO holds: nothing is coloured or labelled as good or bad, and descriptions define figures without explaining mechanics.

## D-076 · Round 3: target-first play, the tray, settings, the Cabinet

Continuing the UI work toward section 18's MUSTs (client only; core and the view are untouched).

- **Target drawer.** Selecting a target anywhere opens a side drawer: a seat or legend entry in the hemicycle, a party name, an advisor, a person, or a faction. It shows who they are as far as you know: role, party, faction, status, how well you know them, type, traits and leanings once observed. It then lists every action whose target kinds include them, grouped by category with costs, each with Queue. Esc or the backdrop closes it. Anything is reachable in three clicks. Nothing is ranked or recommended (section 1A).
- **Action tray.** The top bar always shows what is queued for Resolution and its total Attention and capital. Clicking it opens Actions.
- **Cabinet scene.** This is a new scene (hotkey 4) with a search box. It shows the cabinet table, the other office holders, faction moods, and everyone else grouped by party. Each person has a procedural 10 x 10 pixel portrait seeded from the name. Its sharpness follows observation (section 18): level 0 is a silhouette with "?", level 1 is blurred, level 2 is soft, and level 3 and up are crisp. Four pips and a word say how well you know them. This is a placeholder until the portrait generator and art pass.
- **Faction moods.** A glyph and a word (calm, restless, angry, furious) from the fogged tension reading, or "?" when unreadable, so colour never carries meaning alone. They appear in Briefing and the Cabinet.
- **Settings** replace the CRT button: interface size 100 to 200% (CSS zoom), high contrast, reduce motion (defaults to the system setting), and CRT. The old `mandate.crt` preference migrates. The dialog lists the keys.
- **Keys.** 1 to 7 switch scenes and are shown in rail tooltips. Esc closes the drawer or settings. Space and Enter still advance, ignored in text fields.
- **Readable refusals.** A refused command shows a sentence from strings, not the engine's English message. Wrong-phase refusals get one line per command (for example "Talks open in Agenda and Negotiation."). The toast closes itself after six seconds or on ✕. Negotiation shows the talks rule up front when talks are shut in the current phase, a public rule of the chamber.
- **Hemicycle hover** reads out the party under the pointer (name, seats, side) and opens it on click.

Deferred: seat-level member cards (seats are not mapped to individual members in the view), the "Buyable" whip state, fogged odds in the drawer, colourblind patterns for party colours, and the Pixi scenes.

## D-077 · The FAFO UI lint (M7)

Section 1A places "UI lint for no value-judging labels" in M7: the UI must not label any option as recommended, best, or optimal, and must not colour options as good or bad. `content/src/ui-lint.ts` has two pure halves.

- **Labels (`fafo-label`, run by `lintContent`).** Every string under the UI prefixes (`ui.`, `verb.`, `plans.`, `law.`, `talks.`, `decisions.`, `formation.`, `coalition.`, `category.`, `tier.`, `error.`, `param.`, `target.`) is checked. So is every decision option label, every verb label, and every clause label. None may contain a value-judging word (recommended, best, optimal, ideal, correct, wise, smart, foolish, mistake, good or bad idea or choice, safe choice, risky, and the like). In-world speech is exempt: advisors, rumors, the papers, and event text may have opinions, because characters judge and lie, and weighing them is the game.
- **Client source (`fafo-ui`, run by `pnpm content:lint` over `packages/client/src`).** CSS selectors and `class` attributes may not use good/bad class names (good, bad, positive, negative, danger, success, failure, recommended, optimal, best, safe, risky, correct, wrong, wise). String literals may not contain value-judging words. Comments and dotted string keys (such as `advice.recommend`, which names in-world speech) are ignored.

`fafo-ui.test.ts` checks that the shipped strings, verbs, clauses, and client pass. It also checks that planted defects fail: a recommending UI label, a "best" decision option, an "optimal" verb, good/bad CSS and class names, and a judging literal. An advisor's opinion passes. The outcome-tier class on the action log (`tier-success` and the like) was removed; outcome words stay as text.

With this, M7's scope is complete. The gate remains David's playtest of a full term with the Post-Mortem; the UI feedback so far is in D-074 to D-076.

## D-078 · M7 gate: playtest verdict

**David, after playing on the redesigned client (2026-11-12):** "Ok it was good, continue." The earlier rounds of this playtest were about readability and layout (D-074 to D-076). This verdict closes the M7 gate: the slice plays, and David asked to proceed to M8. No gameplay balance notes were given this round. The one balance observation from building the slice still stands (border incidents come up often, D-073) and goes to the M11 balance pass. If later sessions bring gameplay notes, they are logged here and folded into M8 and M9 where they touch information and adaptation.

## D-079 · M8 plan: Information Warfare

**Scope (section 21):** observation levels and decay; intel sources and reports; log-odds belief combination; circular reporting; planted intel; rumor spread and self-fulfilling rules; press outlets and framing; the front-page generator; secrets and leaks; advisor lies with tells (M4, kept); portrait tells; Field Manual v1. Hooks from the cross-reference: the Lab Notebook and Hypothesis Board (FAFO), `heat` and `salience` on press events (Y5), and all five probe verbs. **Gate:** section 14 acceptance tests 1 to 4; the UI shows fog for odds, whip counts, and statistics.

**What exists:** the `InfoState` shapes (M0), inline actor observation and records for parties and factions (no decay), rumors from verb exposure (they only fade), secrets seeded and used by verbs (M4), advisor lies with surfaced tells (M4), hash-based fog noise in `view()` (M1), and three probes (poll, sound out, trial balloon).

**State v7 (one bump for the milestone).** Every M8 field lives under `info` or `knowledge`. A single v6 → v7 migration fills defaults and is extended slice by slice; no v7 save ships before the milestone closes. `CONTENT_SCHEMA_VERSION` 8 adds `content/info/` (the sources, report topics, decay, rumor spread, press, leaks, and attention tunables) and `content/outlets/`.

**Slices**

1. **Observation decay; sources, reports, beliefs.**
   - Staleness rises each cycle. A level drops one step after `dropAfter` cycles without a refresh, never below the floor known at the start.
   - Sources are generated per run from content: spies, ministry, journalists, advisors, a foreign agency, and public data. Each has a hidden reliability, an independence group, and a compromised flag.
   - Each Briefing issues reports on hidden claims read from the true state: plots, partner defection, coup preparation, bank stress, secrets. A source asserts the truth with its reliability. Compromised sources plant false claims aimed at provoking an overreaction.
   - Beliefs are combined in log-odds, and later reports from the same independence group are discounted by `overlap`.
   - `VerifyReport` spends Attention to cross-check with an independent source and moves the player's reliability estimate.
   - A hostile verb on the subject of an unverified planted report plants `overreaction:<topic>`.
   - Tests: section 14 tests 1 and 2.
2. **Rumors.**
   - SIR spread: reach grows with contacts and credibility and falls with denial.
   - Mutation: details drift and targets shift.
   - Self-fulfilling rules emit flags or scenario requests. A bank-insolvency rumor past its threshold requests the bank run.
   - Player responses: deny (may backfire if untrue), counter-rumor, investigate the source, leak the truth.
   - Test: section 14 test 3 over 500 runs, with the band documented.
3. **Press and the attention economy (Y5).**
   - Four outlets in content (owner, ideology, circulation, independence, access, credibility, frame bias).
   - The tone function frames each story, and stories live in `info.attention` (heat, decay by topic, novelty, salience).
   - The front page is generated at Aftermath per outlet: the top stories by share, headlines keyed by topic, tone, and severity, and one spun or misreported headline with a hint at high observation.
   - Press actions: grant or deny access, exclusive, threaten, regulate, ignore.
   - Approval by bloc follows the framed story weighted by reach.
   - Y5 acceptance: crowded days soften impact, repeats lose novelty, shares sum to 1, and burials that surface carry `cover_up`.
4. **Secrets and leaks.**
   - Per-holder leak chance = base + grudge + price + streak + press pressure − loyalty − fear.
   - A leak becomes a rumor (low evidence) or a scandal (high evidence) and plants flags.
   - Secrets age.
   - Pre-empt, bury (traceable, feeds `cover_up`), or discredit the source.
   - Attribution of the player's own leaks against `playerPokerFace` plants a dossier signal for M9.
5. **FAFO knowledge.**
   - The Lab Notebook records every action and the outcome the player saw (tallies only).
   - The Hypothesis Board pins beliefs and attaches evidence as supporting, contradicting, or unrelated. Five consistent observations make an entry eligible for player confirmation.
   - Field Manual v1 (`knowledge`) holds archetype, scenario, sprout, and tell notes, written only after the player witnessed them. Notes change visibility only.
   - Probes four and five: pilot program and tabletop exercise.
   - A dev-only truth overlay; section 14 test 4 (fog determinism).
6. **Client and gate.**
   - New screens: intel (reports, belief bars, shared-origin hints, verify), a press room (front pages per outlet and the crowding meter), a rumor board with responses, a secrets ledger, the Lab Notebook, the Hypothesis Board, and the Field Manual.
   - Portrait tells animate on lies with imperfect reliability.
   - Fog shown for check odds in the target drawer (words and bands), for whip counts, and for statistics.
   - Gate review.

**Risks.** Breadth again; rumor and leak volume turning into noise (caps per cycle, merged duplicates); planted intel feeling unfair (the telegraph rule still holds: a planted report is never the only warning of a real catastrophe); performance (per-cycle work bounded by caps).

## D-080 · M8 slice 1: observation decay, sources, reports, beliefs

`core/src/info/index.ts`, `engine/view-intel.ts`; content in `content/info/info.yaml`. `STATE_VERSION` 7 and `CONTENT_SCHEMA_VERSION` 8. The v6 → v7 migration was tested on `fixtures/save-v6.json`, which was captured from the M7 code before the change.

- **Observation decay.** Every observation record (parties, factions, and now one per actor, mirroring the actor's inline level) gains staleness each Aftermath. After `dropAfter` cycles (4) without a refresh, the level drops one step. It never drops below `floor`, which is what was known at the start, so decay erodes only what the player worked for. Raising a level, by a verb or anything else, resets staleness.
- **Sources.** There are seven per run, drawn from content: a spy network, the Interior Ministry, two newsrooms, the Chief of Staff's office, an allied liaison, and public records. Each draws a hidden true reliability from its range. A source may be owned by a rival, a faction or a foreign nation (`compromiseChance`). Independence groups set up the circular-reporting trap: the Herald crime desk shares the eastern network's group, so the two agreeing is one spy, not two. The player sees only their own estimate of each source, which starts at 0.5.
- **Reports.** Each Briefing files 1 to 3 reports from the `intel` stream, forked by tick. Topics are plot (office holders), defection (coalition partners), coup and bank stress (the nation: a running scenario or the rollover flag), and hidden secrets (office holders). A report is about a claim that currently holds with probability `truthBias` (when one does), and asserts the truth with the source's reliability. An owned source plants instead with probability `plantChance`: a false "yes" on a plantable topic (plot, defection, coup) about someone for whom it is false. Reports live for `ttl` cycles toward beliefs; 40 are kept.
- **Beliefs** (section 14 formula). L = logit(prior) + Σ s · w · ln(r / (1 − r)), using the source's true reliability (clamped to 0.01..0.99). w is 1 for the first report from an independence group and (1 − overlap) = 0.15 for later ones. The view shows beliefs in 5% steps.
- **Shared-origin hint.** It appears only once a source on that claim has been checked, or the subject is known at level 3 or higher.
- **Cross-checks.** `VerifyReport` costs 1 Attention, before Resolution. The most reliable source from another group answers, filed as its own report (`checkOf`). The original source's estimate moves 0.1 toward agreement or away, and the source counts as audited.
- **Overreaction** (section 14 test 2). When a player verb from `overreaction.verbs` (arrest, dismiss, isolate, pressure, deploy, investigate) resolves against the subject of an unchecked planted "yes" filed within the last 3 cycles, `overreaction:<subject>` is planted, hidden. The sprout `overreaction_comes_out` reads it: the "wrongly accused" story costs institutional trust and stability. Checking the report first means no flag.
- **Fog.** The view carries claims (topic, subject, assertion, source, stated confidence, tick, checked), beliefs, and the player's estimates. It never carries truth, planting, ownership, or true reliability (asserted in `info.test.ts`).
- **Tests.** `info.test.ts` (10): section 14 test 1 (the numeric ordering one < shared group < independent), denial, source seeding, report counts and determinism, fog, test 2 both ways, the estimate moving and a second check refused, decay with the floor, and the v6 migration.
- **Goldens updated intentionally.** Engine probe `9695a82f80fa767f` (content `4ee90d41919e4712`); replays seed 42 `0a159293d1f3a6e7` and seed 7 `93e51f586eb4c906`; the math/RNG probe `4427f4ffded9ce85` is unchanged.

## D-081 · M8 slice 2: rumors spread, drift, and come true

`core/src/info/rumors.ts`; tunables in `content/info/info.yaml` (`rumors`). Rumors now live in the information system; the M4 fixed fade (×0.8 per cycle) is gone.

- **Spread (Aftermath).** reach' = reach + β · contacts · credibility · reach · (1 − reach) − γ · (1 + denials) − ageFade · age, with β 0.6, γ 0.05, ageFade 0.03, contacts 1. Rumors below 0.12 die out, and 40 are kept. Credibility follows the hidden truth (true 0.7, partial 0.55, false 0.45), so false stories burn out sooner, but nothing on screen says which is which. A fresh rumor grows for a few cycles, peaks under 1, then fades. Outlets will add contacts in slice 3.
- **Drift.** Each cycle there is an 8% chance a rumor about a person shifts to someone else in the same party. It is marked "the story has shifted".
- **The world starts rumors.** Content seeds are rolled at Briefing while their condition holds. An insolvency rumor can start after a failed bond auction (`flag:rollover:shortfall`, 50%) or when bank fragility is above 55 (20%). Its truth is the bank-stress claim's truth.
- **Self-fulfilling rules.** The rule `depositors_queue` applies when an insolvency rumor stands at 0.6 or more at Aftermath. It rolls once at 35% and, unless a bank run is already running, requests the `bank_run` scenario through the usual `scenario_request` channel. The rumor then becomes true. **Section 14 test 3:** with the rumor at 0.75, the bank run started in 187 of 500 seeded runs (37.4%; the band is the rule's chance ± 0.07, the excess being the scenario's own trigger).
- **Responses** (`RespondRumor`, before Resolution, Attention and sometimes capital):
  - **Deny:** −0.25 and adds denial weight to the fade. Denying a true rumor backfires: +0.2, and a hidden `caught_denying` that the sprout `denial_comes_apart` can turn into a public embarrassment.
  - **Change the subject:** −0.15, plus a decoy rumor that the player started.
  - **Find the source:** reveals the origin and raises observation of an actor origin by one.
  - **Put out the evidence:** −0.5 on a false rumor; +0.25 on a true one (you confirmed it).
- **View.** Spread is shown in four bands (whispers, spreading, widespread, everywhere), with the origin once found and the drift mark. Truth and strength are never shown.
- **Tests.** `rumors.test.ts` (10): rise and fade, false dying no later than true, test 3 over 500 runs, nothing below threshold, seeding, drift within the party, deny both ways, find the source and counter, and fog.
- **Goldens updated intentionally.** Engine probe `af4a4137b1920920` (content `9c9df83d162c73df`); replays seed 42 `95f2842186499393` and seed 7 `ced4354e014c9ddb`.

## D-082 · M8 slice 3: the press and the attention economy (Y5)

`core/src/info/press.ts`, `engine/view-press.ts`; content in `content/press/press.yaml`, a new single content type (schema `pressSchema`).

- **Outlets.** There are four: the Courier (independent, liberal centre), the Herald (an oligarch-owned tabloid on the populist right), the State Gazette, and the Workers' Voice (union-owned). Each has ideology, circulation (sums to 1), independence, credibility, starting access, and a standing slant by domain. An owner named by faction kind resolves to this run's faction. The lint checks owners, strings, circulation, and the press-conference template.
- **Stories (Y5 state, `info.attention`).** Every event a template emits, systemic or sprouted, becomes a story: heat by severity (1, 2.5, 6); novelty = 0.6^(earlier stories with the same template and subject within 6 cycles); and a hidden valence. Valence is the template's authored `valence` (a new optional field) or its metric effects weighted by `framing.valence`, squashed to −1..1. Shares = heat^1.5 / Σ heat^1.5, conserved. Impact = base(severity) × min(1, 2.5 × share × novelty). Heat decays by domain half-life after printing, and stories below 0.15 leave the agenda (20 kept).
- **Framing.** tone = 0.6 · valence + 0.5 · ownerStance · (1 − independence) + 0.3 · (fit − 0.5) · 2 + 0.4 · (access − 0.5) · 2 + pressure + frameBias[domain] − neglect, clamped to −1..1.
  - Owner stance: the state paper leans your way as media freedom falls; a faction's paper sours as that faction's tension rises; independents carry no owner stance.
  - Fit: ideological closeness to the government's policy.
  - Neglect: 0.15 once you have not dealt with the press for more than 3 cycles ("they write the story without you").
  - The same fact gets different tones from different outlets, so you can win the facts and lose the story.
- **Front pages (Aftermath).** Each outlet prints the three hottest unburied stories with its own tone. One headline per cycle is spun: the lead of an outlet chosen with weight (1 − credibility) is pushed 0.8 against what the facts say. The spin hint shows only when the owner faction is known at level 3 or more, or your access to that paper is 0.7 or more. Three front pages are kept. Headlines are the event sentence plus a tone kicker from strings.
- **Opinion.** Each voter bloc reads a media diet: outlet weight ∝ circulation × ideological closeness to the bloc, normalised. Its framed mood moves by Σ diet × tone × impact over the printed stories and fades 30% a cycle. National approval moves by Σ bloc size × mood change. Blocs carry no approval of their own yet; per-bloc approval in elections is left for M9 and M11 balance. The view shows each bloc's mood as souring, steady, or warming.
- **Press actions** (`PressAction`, before Resolution):
  - **Give access** (+0.2) and **shut them out** (−0.3).
  - **An exclusive:** +0.3 for one paper, −0.1 for the rest.
  - **Lean on them:** a pliant paper (independence 0.6 or less) gets +0.4 pressure, fading 35% a cycle. An independent one turns on you instead: −0.4 pressure and −0.2 access. Either way media freedom drops 1.
  - **Regulate:** media freedom −4, every outlet's independence −0.05, every foreign nation's trust −2.
  - **Hold a press conference:** feeds the government's own story into the cycle (Y5 "feed" and counter-programming).
  - Any action ends the silence that drives the neglect penalty.
  - Buying an outlet through an oligarch is left to M10 and M11.
- **Fog.** The view carries outlets (owner, access in four bands), the latest front page in tone bands with earned spin hints, a four-step crowding meter (never heat), bloc moods in bands, and cycles of silence. Valence, heat, and shares are never shown.
- **Y5 acceptance in this slice.** Shares sum to 1. The same scandal has less impact on a crowded day. Repeats lose novelty and impact. Deterministic. Burials surfacing with `cover_up` come in slice 4.
- **Tests.** `press.test.ts` (11).
- **Goldens updated intentionally.** Engine probe `d1ead273f6492a51` (content `38710ac24c6e1ce0`); replays seed 42 `0d5e617a640949f3` and seed 7 `e1e952aa2997f407`.

## D-083 · M8 slice 4: secrets and leaks

`core/src/info/secrets.ts`; tunables in `content/info/info.yaml` (`leaks`, `handling`, `attribution`). Secrets gain `heldSince`, `buriedUntil`, `buried`, and `storyId`; `info.leakLog` tracks the whistleblower streak (all filled by the v7 migration).

- **Leak chance** (section 14). Each Aftermath, each holder other than the player rolls: base 0.01 + 0.12 × resentment toward the subject + 0.06 × corruption + 0.03 × leaks in the last 3 cycles + 0.04 × media freedom + 0.006 × cycles held − 0.08 × loyalty − 0.15 if the holder is in it too. A burial multiplies it by 0.25 while it lasts. At most 2 leaks a cycle. A bitter, corrupt holder of a secret about the player leaks within a cycle in roughly a fifth of runs; a loyal, clean one effectively never does.
- **Scandal or rumor.** Evidence of 55 or more makes a scandal: revealed, `scandal:<subject>` planted (visible), and the high-severity `scandal_breaks` story fed into the press. Damage scales with force = max(0.4, 1 − 0.03 × age), so stale secrets lose force: the subject loses power base, and if the subject is the player, approval and institutional trust fall. Weaker evidence only starts the `whispers_about_target` rumor, which is true, with the leaker as its origin.
- **Handling** (`HandleSecret`, secrets the player holds or that are about them, before Resolution):
  - **Release it yourself:** the controlled-disclosure story, half the damage, never a cover-up.
  - **Bury it:** 6 elite, 4 cycles of held-down leaks. A buried secret that surfaces anyway is a cover-up: the story's impact × 1.8 (Y5), `cover_up` planted (the sprout `cover_up_exposed` brings the whispers), and every outlet's access drops 0.2 as the press feels played.
  - **Discredit the leak:** halves the story's heat, but on evidence of 70 or more it backfires (heat × 1.25 and `caught_denying`).
- **Attribution.** When a player Leak succeeds, it is traced to them with chance 0.5 × (1 − poker face / 100) × 2, planting the existing `leaker_identified:<player>` (for the M9 dossier). A perfect poker face is never traced.
- **Ledger in the view** (`intel.secrets`). Topic, subject, evidence in three bands (thin, solid, damning), age, out or buried, whether it is in the news, and how many know (only when you know the subject at level 3 or more, or it is about you). The truth beyond that stays hidden.
- **Deferred.** Y5 "drip versus dump" for the player's own releases waits for the release-scheduling UI. Buying silence (paying a holder) is covered by the existing Reward and Bribe verbs.
- **Tests.** `secrets.test.ts` (9): leak drivers, burial holding leaks down, scandal versus rumor, cover-up (flag and the Y5 multiplier), pre-empt damage, discredit both ways, the ledger, and attribution by poker face.
- **Goldens updated intentionally.** Engine probe `07564775e727c94f` (content `843f51c3515f1d88`); replays seed 42 `cd040f18c1e1b0c2` and seed 7 `3323eea7c316f939`.

## D-084 · M8 slice 5: Lab Notebook, Hypothesis Board, Field Manual v1, probes, fogged odds

`core/src/info/knowledge.ts`, `engine/view-knowledge.ts`, `engine/view-truth.ts`, `engine/odds-preview.ts`; two new probe verbs in `content/verbs/`.

- **Lab Notebook** (section 1A rule 6). Each player verb that resolves writes a line to `info.notebook`, capped at 300: the verb, the target kind, the target's type only if the player knew them at level 3 or more at the time, the observation level, and the outcome tier the player saw. The view groups it into tallies (verb × known type: tries, worked, failed, mixed) and the 12 latest lines. Counts only, never a rule.
- **Hypothesis Board** (rule 7). `PinHypothesis {verb, archetype | null, expect: works | fails}`, `DropHypothesis`, and `ConfirmHypothesis`, at most 8 pinned at once.
  - Matching notebook lines attach as supporting or contradicting. Partial outcomes, and lines whose target type was unknown, count as unrelated.
  - The view shows only the three tallies and whether confirmation is allowed. Nothing says true or false.
  - Confirmation needs 5 supporting lines and no contradicting ones. It writes a Field Manual note.
- **Field Manual v1** (`player.knowledge`, section 17). Notes are written only after the player witnessed something:

  - a known type acting (`archetype:<id>`);
  - a scenario that ran its course after its warnings (`scenario:<id>`);
  - a sprout chain that completed in front of them (`sprout:<id>`, shown with the event it produced);
  - a lie seen through (`tell:<kind>`: the tell surfaced and the advice was not taken);
  - a confirmed hypothesis.

  Each note keeps `seenCount` and `lastRun`. The 12 archetype notes are written from the archetype trait ranges, so they describe what play will bear out. Notes change visibility only. Cross-run persistence waits for the profile store (M9, with the legend prior); notes live in the run for now.

- **Probes 4 and 5** (all five by M8). **Pilot program** (regions): a reaction reading with a wide band, and the region may resent being the test case (`pilot_region` → sprout `pilot_region_resents`). **Tabletop exercise** (institutions; costs donor capital): a wide position reading, and the plans may leak (`plans_leaked` → `exercise_plans_get_out`). Results arrive at once, not late: a reporting delay for probes needs the scheduled-reading channel and is left for M11 tuning.
- **Fogged odds.** `engine.odds(state, verb, target)` prepares the verb on a copy and returns the section 5 display at the target's observation level, after the tier's shift and cap: a word at 0, a band at 1 and 2, a point at 3, exact at 4. It also returns the modifier lines with hidden ones as "?". The noise is hashed, so asking twice gives the same answer.
- **Truth overlay** (`truthOverlay`, dev only). Shown versus true telemetry, report truth and planting, source reliability and ownership, rumor truth and strength, story heat and valence, secret holders. The release client never calls it.
- **Section 14 test 4** passes: `view()` is byte-identical twice at one tick and differs at the next.
- **Negative zero, again.** The save round-trip test found `-0` in bloc opinion and headline tone. Both now add `+ 0` at the source (as in D-071). A scan of 120 random-bot runs finds none left.
- **Tests.** `knowledge.test.ts` (11). The M4 test that pinned three probes now expects five.
- **Goldens updated intentionally.** Engine probe `73111a674cd58565` (content `9bf0c8e27fbf4780`); replays seed 42 `7592481eb7b2e904` and seed 7 `5b380cf863e406c3`. The random bot's seed-7 run now ends at cycle 32 (game over) rather than running 40 cycles, now that probes and press effects shift its approval path.

## D-085 · M8 slice 6: the information screens, and the M8 gate

**Client.** Three new scenes (the rail now has ten; hotkeys 1 to 9 and 0):

- **Intel** (`intel.tsx`):
  - Each claim your sources made, with a striped "how sure you can be" bar in 5% steps (never a verdict) and the "shared origin?" tag when earned.
  - Every report under it: the source, its claim, its stated confidence, and a Cross-check button or the "checked" mark.
  - Your sources with your estimate and how their cross-checks went.
  - The rumor board: spread band, origin once found, the drift mark, and the four responses.
  - The secrets ledger: evidence band, age, who knows (when you can tell), out, buried, or in the news, with release, bury, and discredit.
- **Press room** (`press.tsx`):
  - The crowding meter and cycles of silence.
  - The press conference and regulation.
  - Every paper's front page with its own tone words and kickers, and the spin hint when earned.
  - Each paper's owner, readership, and access, with its actions.
  - Each bloc's mood.
- **Notebook** (`notebook.tsx`): Lab Notebook tallies, the Hypothesis Board (pin, tallies, confirm when allowed, drop), and the Field Manual by category. Sprout notes show the event they produced, and confirmed findings read as sentences.

Tone and mood bands carry a word and a border style, never colour alone.

- **Fogged odds** show on every action in the target drawer: a word for a stranger, a band or a point as you learn more, exact only at full knowledge. The hover lists the modifiers, hidden ones as "?".
- **Portrait tells.** Advisor memos use the pixel portrait. It twitches when a portrait tell surfaced (still evidence, not proof). Reduce motion stops it.

**Gate (section 21: "all section 14 acceptance tests; the UI shows fog for odds, whip counts, and statistics").**

- Test 1 (circular reporting): `info.test.ts`.
- Test 2 (planted intel and overreaction, both ways): `info.test.ts`.
- Test 3 (self-fulfilling bank run): 37.4% of 500 runs, `rumors.test.ts`.
- Test 4 (fog determinism): `knowledge.test.ts`.
- The UI shows fog for:
  - **odds:** words, bands, or points by observation, in the drawer;
  - **whip counts:** the fogged categories, including unknown, in Parliament, from M3;
  - **statistics:** values with ± bands and "reported late", in Briefing.

Section 21's M8 scope is all in place:

- observation decay;
- intel sources and reports;
- log-odds beliefs;
- circular reporting;
- planted intel;
- rumor spread and self-fulfilling rules;
- press outlets and framing;
- the front-page generator;
- secrets and leaks;
- advisor lies with tells (M4);
- portrait tells;
- Field Manual v1.

The cross-reference hooks are done too: the Lab Notebook and Hypothesis Board, `heat` and `salience` (Y5: heat, shares, novelty, cover-up), and all five probes.

**Deferred** (logged in D-081 to D-084):

- **Per-bloc approval in elections:** M9 and M11.
- **Buying an outlet:** M10 and M11.
- **Drip versus dump for your own releases:** waits for the release-scheduling UI.
- **Late probe readings:** M11.
- **Cross-run Field Manual persistence:** M9, with the legend prior and the profile store.

**M8 is done.** Next: M9, Adaptive Opposition and Difficulty.

## D-086 · First Windows build: the game runs as a desktop .exe

The port from the browser harness to the shipped desktop format is done (D-053, D-054). Once the Visual Studio Build Tools install had the Desktop development with C++ workload (MSVC 14.44 x64 tools and the Windows 11 SDK 10.0.26100), `pnpm desktop:build` built in about 3 minutes on the first run: `mandate.exe` (4.2 MB, release profile with LTO, size-optimised, stripped, no console window) and the NSIS installer `Mandate_0.1.0_x64-setup.exe` (2.3 MB, fetches WebView2 only where it is missing). The Rust side stays a bare host; the whole client, simulation core included, runs inside WebView2 unchanged, so determinism and every test still apply to the shipped runtime.

**Smoke test.** The release .exe opens a 1280x800 window titled Mandate, starts a game (Valdoria, Term 1, Cycle 1, Briefing) and renders the full layout at 150% Windows display scaling (top bar, phase stepper, resources, scene rail, Briefing cards, inbox) using about 27 MB of memory for the host process.

**Desktop-only difference found and fixed.** WebView2 draws classic scrollbars that take layout width, unlike the overlay scrollbars of the dev browser. The scene rail's vertical scrollbar pushed its labels wider than the 84 px column and added a horizontal scrollbar. The rail now hides horizontal overflow (the narrow layout, where the rail is a bottom bar, keeps horizontal scrolling), and every scrollbar is thin and drawn in the palette (`scrollbar-width: thin`, `scrollbar-color: var(--line-2) transparent`). UI checks from now on should include the .exe, or a browser with classic scrollbars, not only the dev browser.

**Settings storage.** The client keeps only UI preferences (text size, contrast, motion, CRT) in `localStorage`. WebView2 keeps that in the app's own profile (`%LOCALAPPDATA%\com.mandate.game`), so it survives restarts in the .exe. There is no save game yet; when there is, it goes through `StorageAdapter` with the `TauriFs` implementation (D-053), never `localStorage`.

**Left for the M11 packaging pass:** code signing (the unsigned installer triggers SmartScreen), a strict content security policy, final icon art, and splitting the 547 kB main chunk (a Vite warning, harmless for a local app).

## D-087 · M9 plan: Adaptive Opposition and Difficulty

**Scope (section 21).**

- **Section 16:**
  - the dossier per observer, the 10 axes, and the sequence model;
  - counters (8, then 28) through three capped channels;
  - bait events and rival theory of mind;
  - deception tools: poker face, feint, proxy, breaking pattern, counterintelligence, decoys;
  - the What They Think screen and the Habit Meter.
- **Section 17:**
  - difficulty tiers in full;
  - tension meters and thresholds;
  - escalating quotas and the punishment ladder;
  - permanent losses;
  - anti-save-scum forking;
  - the cross-run `KnowledgeBase` and the legend prior;
  - the full Post-Mortem screen.

**Gate:** all section 16 and 17 acceptance tests; the balance harness prints survival rates per tier and bot, within or near the targets, with gaps documented in `docs/BALANCE.md`.

**What exists.**

- `DossierState` shapes (M0).
- `dossierSignals` on every verb (small integers per axis).
- The witness model, which emits `WitnessReport` per observer: unseen, rumor, or attributed, and whether it was traced to the player.
- `TensionMeter` with neglect bookkeeping.
- Difficulty tiers covering observation, odds, hidden resistance, volatility, and cascade coupling.
- The section 17 fork key for checks: tick, actor, kind, target, `commandSeq`, check id (M1).
- `KnowledgeBase` in the player state, with M8 notes.
- The post-mortem data (M6).

**A deviation, logged now.** The section 16 examples include `metricModifier` (bond markets) and `negotiationTerm` channels. The MUST rule and CLAUDE.md allow three channels only: event weights, NPC action utility, and check modifiers, all capped. Counters use those three. The bond-market example becomes an event-weight counter on a bond sell-off template, and the partner example a check modifier on negotiation checks.

**Slices.**

1. **Dossier core** (`core/src/dossier/`).
   - Views for actors, factions, parties, outlets, foreign nations, the market, and the public.
   - The truth profile updates on every player act. Views update only from what each observer witnessed: attributed and traced acts at high clarity, rumors at low clarity, unseen ones not at all.
   - The section 16 update rule, with α scaled by observer intelligence, the adaptation dial, and confidence.
   - Decay with a half-life of about 6 cycles.
   - The sequence model: situation classes × action classes, Laplace smoothing, 0.9 count decay, the predictability score feeding its axis, and the top-3 playbook.
   - Tests 2 (witness) and 4 (decay).
2. **Counters** (`content/counters/`, 8 first).
   - Eligibility by observer belief, confidence, and means.
   - Event weights in the generator, NPC utility bonuses in the actor loop, and an `A_adapt` check modifier, each capped by tier and scaled by the dial.
   - Every effect is written to breakdowns and modifier lists with the counter's label.
   - Telegraph hints through the press.
   - Tests 1 (the habit bot) and 3 (caps).
3. **Rivals and deception.**
   - Out of Character: the predicted probability under 10% in a rival's view means the counter misfires, the player gets a surprise bonus, and `rival_misread` lowers that rival's confidence.
   - Feint (fake signals to chosen observers; a `liar` signal if exposed).
   - Proxies absorb signals unless traced.
   - Counterintelligence reveals who holds a view of you and how accurate it is.
   - Decoys feed the sequence model.
   - Poker face training.
   - Bait templates: at most 1 per N cycles by tier, only past a confidence threshold, with a visible tell and a non-habitual alternative, severity capped by tier, and a label in the post-mortem.
   - Test 5.
4. **Difficulty.**
   - The full tier table: advisor honesty, rumor false rate, quota growth, intel cost scale, Habit Meter visibility, save policy, curiosity prompts, and the Day 50 start.
   - The tension model ΔT with thresholds at 40, 60, 80, and 100, and breakpoints by faction kind.
   - Quotas per term and the punishment ladder.
   - Successors for permanent losses.
   - Tests 17.1 to 17.3.
5. **Persistence and the Post-Mortem.**
   - Run end writes the `KnowledgeBase`: the final profile, counter notes, runs completed. A new game accepts it, observers start from the legend prior, and the client stores it through a `StorageAdapter`.
   - Post-Mortem data: habits that killed you, what you did not know (true odds at pivotal moments, planted intel, secret goals), and knowledge unlocked.
   - Counters grow to 28.
   - Test 17.4.
6. **Client.** What They Think, the Habit Meter (visibility by tier), the Out of Character tag on actions, the full Post-Mortem screen, the new-game difficulty choice, and a dev Dossier Inspector.
7. **Bots and balance.**
   - Bots: Heuristic Competent, Habitual, and Oracle, alongside Random.
   - `pnpm sim:adapt` (how fast each observer learns, which counters fire).
   - The balance harness (survival by tier and bot) and `docs/BALANCE.md`.
   - Gate review.

**State.** One bump to v8 for the milestone, with the migration extended slice by slice. `CONTENT_SCHEMA_VERSION` 9.

## D-088 · Desktop feel: the action wheel, game scrollbars, no browser behaviour

David's playtest of the first .exe (D-086): it still felt like a website ported into a window. He asked for more game-like interaction (for example, a left click that shows a wheel of actions) and for the scrollbars to be removed or redesigned.

**Action wheel** (`wheel.tsx`, `wheel-geom.ts`). A left click on anyone or anything that can be targeted (a seat in the chamber, a party name, a person card, a faction, a name link) opens a radial menu centred on the click. The inner ring holds one sector per category of action written for that target kind, with an 8x8 pixel glyph each. Categories keep a fixed clockwise order (influence at the top), so a category is always in the same part of the wheel. Hovering or clicking a sector fans out its actions beside it: label, cost, the fogged odds (`engine.odds`, the same words, bands, or points as the drawer), and the irreversible mark. Clicking an action queues it, closes the wheel, and floats a short "Queued: …" note up from where you clicked. The centre disc shows the name and opens the full file (the target drawer). Escape, a right-click, or a click outside closes the wheel. Keyboard: arrows turn the ring, Enter opens a category, arrows move through its actions. Pressing Enter on a name still opens the drawer directly, because a keyboard press has no click point. `select` tells the two apart through the click's `detail`, recorded in the capture phase and cleared after the click. Targets with nothing to aim at them open the drawer as before. The action list measures itself after rendering: it flips to the other side of the wheel when it would leave the window, then slides back inside. The wheel centre is kept 250 x 200 px from the window edges. The drawer and the wheel share one verb filter (`verbsForKind`); it now also offers verbs written for `any` target, which the drawer used to miss (Concede). The FAFO rules hold: no ranking, no good/bad colouring; categories and actions all look the same.

**Game scrollbars** (`scrollbars.ts`). Native scrollbars are hidden everywhere (`scrollbar-width: none`). Each scrolling panel gets the game's own: a dotted track with a pixel thumb (bevel and grip marks, in the scene's mood colour) laid over the panel's right edge. It is dim at rest, bright while scrolling or under the mouse, and absent when there is nothing to scroll. The thumb drags; clicking the track pages. Panels fade out at an edge that has more content beyond it (a CSS mask). Tracks are absolutely positioned siblings of their panel, so dialogs and the drawer still cover them. Panels are found by selector, and any other element is picked up the first time it scrolls. This replaces D-086's thin palette scrollbars.

**No browser behaviour** (`desktop.ts`, CSS). No browser right-click menu; text fields keep theirs, and the dev harness keeps it on Shift + right-click. No text selection outside text fields, no dragging images or links out, no middle-click auto-scroll. In release builds, browser shortcuts are swallowed: reload, find, print, save, view source, history, downloads, new window, caret browsing, page zoom (Ctrl + wheel, Ctrl + plus/minus/0; the game has its own size setting), back/forward, and developer tools. The dev harness keeps them. Name links became dashed name plates instead of underlined web links.

**Tests:** `packages/client/test/desktop-feel.test.ts` (12 tests: sectors, angles, paths, list side, centre clamping, category order, the verb filter, thumb size and offset, browser keys versus game keys). A scripted run in Edge (the same engine as WebView2) checked the rest. Clicking a party opens an 11-sector wheel. Hovering fans out its actions, and the list flips into view near the left edge. Queuing adds to the tray and closes the wheel. A right-click is swallowed. Enter on a name opens the drawer, not the wheel. The centre opens the drawer. A person in the Cabinet scene opens their wheel. Panels scroll with the custom thumb, the edges fade, and native scrollbars take no width.

**Not done, for later:** sound on hover and click (there is no audio system yet), a custom pixel mouse cursor, and right-click as a quick "open file".

## D-089 · M9 slice 1: the Shadow Dossier's views, decay, and pattern memory

`core/src/dossier/index.ts`; tunables in `content/dossier/dossier.yaml`, a new single content type. `STATE_VERSION` 8 and `CONTENT_SCHEMA_VERSION` 9. The v7 → v8 migration is tested on `fixtures/save-v7.json`, captured from the M8 code in a separate worktree (the main checkout is shared with another session, so nothing was stashed).

- **Who learns.**
  - The truth profile (`dossier.truth`, for the Habit Meter and the post-mortem) learns from every player act: a running mean of each axis signal × 25 (verb signals are small integers; one unit is 25 points of −100..100).
  - Observer views learn only from what each observer witnessed, read from the act's `WitnessReport` events. An act attributed to the player, or traced to them, has clarity 1; a rumor 0.3; an unseen act 0.
  - An act attributed to someone else and not traced teaches nobody about the player: the proxy absorbs it (section 16 deception table).
  - The press as a whole teaches every outlet, the public view, the market, and, at reduced clarity, foreign nations. A witnessing person also teaches their party and faction at 0.6 of their clarity (institutional memory).
  - Views are created when an observer first sees something.
- **Update** (section 16 formula). value ← (1 − a) · value + a · signal, with a = 0.3 × dial × wits × clarity × (1 − 0.6 × confidence). Confidence gains 0.15 × clarity, up to 1.
  - Wits: archetype (spymaster 1.5, fixer 1.2, technocrat 1.1, populist 0.9, zealot 0.8) × (1 + 0.5 × (competence − 50) / 100). Non-people have wits 1.
  - The dial: Naive 0, Observant 0.5, Ruthless 1, Paranoid 1.5. Naive learns nothing.
- **Decay.** Each Aftermath every value and confidence keeps 0.5^(1/6) of itself (half-life 6 cycles). Section 16 test 4 holds: after 12 cycles of reversed behavior, every view sits at or below half its peak.
- **Pattern memory.**
  - The situation is the first content rule that holds: a coup rumor (the coup scenario running), unrest above 60, approval below 40, a slump (growth below 0), debt stress (bond yield above 7), otherwise calm.
  - The action class is the verb category × a coarse target group (person, group, state), giving K = 14 × 3 = 42.
  - Counts N[situation][action] are kept per view (weighted by clarity) and for the truth, and decay × 0.9 a cycle.
  - P(a | c) uses Laplace smoothing (λ 1).
  - Predictability = 1 − H(P)/ln K, averaged over situations by weight. It sets the `predictability` axis (×200 − 100), with confidence growing with samples.
  - The playbook is the top 3 (situation, action) predictions.
- **Content.** The pressure verb's `forceReflex` signal, which named no axis, is now `force`. The linter rejects unknown axes and checks that every target kind has a group.
- **Tests.** `dossier.test.ts` (8): section 16 test 2 (unseen never teaches the press; a rumor teaches less, with less confidence), proxies and tracing, institutional memory, the Naive dial, test 4 (decay), predictability and the playbook, and the v7 migration.

## D-090 · M9 slice 2: counters through three capped channels

`core/src/dossier/counters.ts`; content in `content/counters/counters.yaml` (8 counters) and `content/events/counters.yaml` (3 counter templates and 8 telegraph templates). State v8 is unchanged in number; the v7 → v8 migration now also adds `dossier.counters`.

- **Activation.** Each Aftermath, after the views decay, a counter is active while at least one of its observer's views holds the belief (`when`: an axis bound and `minConfidence`). Observers:
  - a faction kind (`faction:<id>` for every faction of that kind);
  - a party role: opposition (not in government), partner (in government, not the player's party), or any;
  - every outlet, every nation, the market, or the public view.
  - The qualifying views are stored on the active counter; their parties' and factions' people carry out its NPC actions.
  - Naive (dial 0) never activates anything.
- **Telegraphs.** A counter that switches on emits its telegraph template once (`SystemicEvent`, source `counter:<id>`). That makes it a press story, so it reaches the next front pages (fairness rule 2). A counter that lapses and comes back telegraphs again. **Deviation:** the spec's `clarity_min` on telegraphs is not modelled. The press attention economy decides how loudly the hint is heard.
- **Channels** (three only; each scaled by the dial and capped by the adaptation setting):
  1. **Event weights.** The product over counters of 1 + (m − 1) × dial, capped at `caps.eventWeight` (1.0, 1.5, 2.2, 3.0). `eventCandidates` returns the factor and the labelled counters behind it, and a drawn template logs a firing.
  2. **NPC utility.** The sum of bonus × dial, capped at `caps.npcBonus` (0, 5, 10, 15). It goes only to members of a qualifying observer and only aimed at the player or their party (unless `target: any`), with an optional `trigger` condition (spec example `unrest>50`). A counter's verb joins the member's options when their role allows it and the target kind fits. **Addition:** the `npcBonus` cap is not in the section 16 table. CLAUDE.md requires every channel to be capped.
  3. **Check modifiers.** Labelled `A` terms (source `counter:<id>`, the counter's label, hidden like other A terms) on the player's matching checks: verb checks in the pipeline and coalition bluff and threat checks. Matching is by spec tag or kind; an empty filter matches every check. The total of |value| × dial is scaled down together to `caps.adapt` (0, 6, 12, 18). Each term is rounded toward zero so the total can never creep over the cap. The old single `adapt` number stays for callers and tests that pass one.
- **Firing log.** `dossier.counters.fired` keeps the last 60 firings: tick, counter, channel, detail, value. They come from drawn templates, queued NPC intents, and resolved checks whose breakdown held a counter term. Probes and odds previews never log.
- **Witnessing.** The `institutionalWitness` rules are now wired: a player act with a `force` or `coercive` tag is always seen by every military faction at attributed clarity, because the army carries it out. This is what lets the army read a deploy habit (test 1).
- **Content changes.** `partners_demand_guarantees` matches the tags `negotiate`, `concede`, and `persuade`, so coalition negotiation checks count too. The army's `pressure` bonus applies only while unrest is above 50. Strings for all 11 templates and 8 counter labels were added. The linter checks counter references (templates drawn by the generator, verbs, tags that some verb carries, label strings, an axis bound) and that institutional-witness tags exist.
- **Goldens.** The determinism probe and both golden replays were regenerated. The random bot's command lists changed this time: counters change which events and decisions it sees, and it chooses from the view.
- **Tests.** `counters.test.ts` (8):
  - section 16 test 1: an always-Deploy bot pushes the army's force belief over 45 within 8 cycles, and `officers_demand_autonomy` reaches 1.6× (≥ 1.5). A five-verb rotation, each verb checked as resolved, keeps every multiplier below 1.2×.
  - test 3 at Ruthless: adversarial content stacks every counter four times with huge channels and an every-check modifier, with every view at its extreme and full confidence. Every event factor stays ≤ 2.2, every check's A total ≥ −12, and NPC bonuses ≤ 10. Real play with all views at their extremes keeps every resolved check's A terms within −12, and counter terms do appear.
  - one-shot telegraphs, labelled check terms on matching verbs only, NPC bonuses for members only with the trigger respected, and the dial (Naive inert; Observant 1.3× where Ruthless gives 1.6×; Observant capped at 1.5×).

## D-091 · Logo and app icon: the Ballot

The placeholder icon (a flat amber capitol) was replaced. Three directions were drawn as 3D pixel art and compared on a design canvas: A Oculus (a capitol whose dome has an eye), B Seal (a wax seal with a gold M), C Ballot (a ballot box with a marked slip half in the slot). David chose **C, Ballot**: the mandate a player is handed, with its contents only half seen.

**Emblem.** A navy ballot box modelled in voxels and rendered in 2:1 isometric, 8 px per voxel, one key light from the top-left, a rim light on exposed top edges, contact shadow, and a 1 px dark outline (never pure black). A paper slip stands in the slot with a red X on it and a folded corner; a gold lock plate is on the front. **Wordmark:** MANDATE in heavy block capitals, paper fronts with a navy extrusion. Lockups keep one pixel scale; nothing is resampled.

**Icons.** Isometric detail turns to mush below about 100 px, so the small icons show the same box front-on (a front face with depth going up-right) and are drawn natively at 16, 24 and 32 px. 48, 64 and 128 are exact 2x or 4x copies, and 256 is the emblem at 2x. `icon.ico` is written by hand with all seven sizes as PNG frames, so Windows picks a sharp size and never blurs one. `pnpm tauri icon` is **not** used, because it would resample everything from the 1024 px image. `app-icon.png` (1024) is the emblem at 10x. **Gotcha:** Cargo does not rerun the build script when only the icon files change, so the first rebuild kept the old icon in the .exe. Touch `src-tauri/build.rs` before rebuilding after an icon change.

**Source.** `art/scripts/logo-ballot.cjs` (plus the shared `art/scripts/pixel.cjs`) regenerates everything; `--install` writes the Tauri files. The concept script and renders are kept in `art/scripts/logo-concepts.cjs` and `art/src/logo/concepts/`. The art rules for this work are in `art/CLAUDE.md`.

**Not done, for later:** a title-screen lockup in the client (it waits for a title screen), an installer banner and sidebar image for NSIS, and the final 32-colour `content/art/palette.json` (the logo's colours are the first candidates).

## D-092 · The command HUD: the game screen stops being a dashboard

David said the screen still looked like a dashboard rather than a game: a top bar, a left rail, a centre column of cards, and an inbox column. Of three directions (a command HUD, a drawn office, a case-file book), he chose the command HUD.

**Layout** (`main.tsx`, the HUD section of `style.css`). Nothing scrolls at page level. The window holds five layers:

- **The stage** (`Stage`) fills the window behind everything. The chamber is drawn large in the middle on an atmospheric backdrop: a lit sky in the scene's mood colour, faint hall columns, a perspective floor grid, and a vignette. Down the left run HUD gauges: approval, stability, growth, unemployment, and the next election. The stage is the Desk, so the old Desk scene, its "where to next" grid, and its glance cards are gone. Seats and party chips still open the action wheel (D-088).
- **The ribbon** (`HudTop`, the `banner` labelled Status) shows the wordmark and where you are, a phase track (diamond nodes on a line, the current one lit), attention and both capitals, the queue tray, the guide, and settings.
- **The dock** (`Dock`) is a centred bar of scene buttons with their hotkeys (1 to 9, 0). The current scene is raised and underlined. A large End Phase button sits at the right, with the next phase under it ("→ Agenda") and the Space key.
- **Event cards** (`.feed`) on the right: decisions waiting (in crisis red), the papers, and build info. They are angled HUD cards that slide in.
- **Scene windows** (`SceneWindow`): every other scene opens as a framed window over the dimmed stage. The frame has a title bar with the scene glyph, mood-coloured corner brackets, and a close button. The stage behind is darkened, blurred slightly, and inert. Esc, the close button, or the scene's own hotkey closes the window and returns to the stage. The scene components themselves did not change. Their own headings are hidden in a window, because the title bar names the scene, and their hint lines show as an italic subtitle. The Parliament window no longer repeats the chamber, which is on the stage.

**Sizes.** The layout targets the .exe at 1280x800 (CSS px at 150% scaling) and holds from 960x600 to 1920x1080. Below 1360 px wide the feed narrows. Below 1240 px the dock tightens and the "where" line and next-phase note hide. Below 1120 px the gauges hide, the feed moves behind an Inbox button in the ribbon (with a count badge), and the dock shows icons with hotkeys only. Below 700 px tall, the ribbon and dock shrink. Game scrollbars (D-088) now attach to the window body and the feed.

**Kept on purpose.** The ribbon keeps the banner role and "Status" label, and the build hashes stay in the DOM (in the feed), so the Playwright determinism check is unchanged. The redesign reuses existing strings ("Inbox", "Close", the phase names, and an arrow for the next phase), so content and its hash do not change and the goldens stand. FAFO holds: the gauges, cards, and dock carry no good or bad colouring.

**Checked** in Edge, the same engine as WebView2, at 1280x800, 1024x640, and 1920x1080: the stage, all nine scene windows opening without errors (Briefing, Parliament, and Actions inspected closely), the narrow layout with the inbox toggle, and phase advance moving the track and the button's next phase. The action-wheel script from D-088 passes unchanged in the new layout (wheel, queue, right-click, keyboard to the drawer, centre to the drawer, window scrolling with edge fades). Client tests, the FAFO UI lint, ESLint, and typecheck are clean.

**Next, for later:** the scene contents inside windows are still panels of cards. A follow-up can give each scene its own centrepiece, such as the press room as a newsstand or intel as a corkboard, and real art can replace the backdrop and glyphs when the art session's assets land.

## D-093 · M9 slice 3: rivals, Out of Character, deception tools, and baits

`core/src/dossier/rivals.ts`, `deception.ts`, `baits.ts`, plus `axes.ts`, a leaf module for the axis list. That module exists because the dossier modules import each other, and a module-level constant read during the cycle broke the dev client at startup (reported by the client session). Tunables are in `dossier.yaml` (`rivals`, `deception`, `caps.baitSeverity`); baits are in `content/baits/baits.yaml`, with their templates in `events/baits.yaml`. Four new player verbs: `feint`, `counterintel`, `decoy`, `composure`. State v8 still; the migration now adds `dossier.intel` and `dossier.baits`.

- **Prediction.** An observer predicts a situation only after it has seen `minSamples` (2, weighted) of your acts there.
  - "Surprised" is the spec's rule: smoothed P(a | c) < 10%.
  - **Deviation.** With K = 42 action classes and the 0.9 count decay, a habit repeated every cycle never gets past about 0.21 smoothed probability. So "the rival expects X" and "you have an established habit" use the share of observed acts (`predictMin` 0.5), not the smoothed P.
- **Out of Character (test 5).** A counter misfires on a player check when every one of its qualifying observers is surprised by the act's action class.
  - Its A_adapt terms drop out, and the player gets a labelled surprise bonus instead: `A` terms with source `surprise:<counter>`, together `surpriseBonus` (6) × dial.
  - When the check resolves, each of those observers plants `rival_misread:<observer>` (4 cycles), keeps half its confidence on every axis, and the firing log records a `misfire`.
  - Coalition bluff and threat checks use the `negotiate` verb's class, so a habit of negotiating is predictable.
- **Breaking your own pattern.** Your true pattern memory (the Habit Meter's source) shows an established habit in this situation, and this act is surprising against it. That act gets a visible −2 "Out of your usual habits" (the spec's short-term efficiency loss). The same test (`outOfCharacter`) will give the client its Out of Character tag in slice 6.
- **Theory of mind.**
  - Key rivals are opposition party leaders. Each predicts from its own view, falling back to its party's view.
  - When it expects a move, the content `answers` table gives that move's verb category answering verbs; for example, force is answered by declare and leak. Those verbs join the rival's options with `answerBonus` (5) × dial utility. This uses channel 2 and shares the `npcBonus` cap, and firings are logged as `theory_of_mind`.
- **Feint.** It fakes signals for the target's own observer view: a person, party, faction, or nation; any other target kind lands on the public view (FAFO).
  - Params `axis` and `lean`. Without them it leans against your most pronounced true habit.
  - Clarity is 0.6, or 1 against an observer counterintelligence mapped in the last 4 cycles.
  - Seen through (failure tiers), it teaches that observer a liar signal (promise −3). A critical failure also costs trust and plants `liar:`, which makes later feints, bluffs, persuasion, and negotiation harder.
- **Counterintelligence.** It maps up to `reach` views by tier (6, 4, 2, 1, 0), the target's own first, then the most confident.
  - Each report gives accuracy: 1 − the confidence-weighted mean |view − truth| / 200. It also gives every axis held with confidence ≥ 0.1, in a band of ± `blur`.
  - Reports are in `dossier.intel` (12 kept) and in the view as `counterintel`. Being caught plants `surveillance:` (it makes spying harder) and, on a critical failure, costs institutional trust.
- **Decoy.** Param `as` (a deployment by default). On a believed tier, witnesses learn the pretended verb's signals and action class at clarity × believed (1, 0.8, 0.5). The truth learns the decoy itself. Seen through, it teaches the decoy's own signals; a critical failure also plants `decoy_exposed:` and costs public capital.
- **Poker face.** `composure` (2 attention) raises it by up to 10, to a maximum of 90. Above the base of 50 it fades 3 points a cycle: the spec's attention cost to maintain. Witness clarity is scaled by 1 − (poker − 50)/100, with a floor of 0.4. Attribution already used it (M4).
- **Proxies.** Unchanged since slice 1: untraced dirty work done by an executor teaches nobody about you.
- **Baits.** There are 4: a tax holiday that is a debt trap, a staged riot, a fast-track offer hiding a rider, and a donor's sting.
  - **Opening.** At Briefing, after the generator, at most one bait per `caps.baitEvery` cycles (Observant 5, Ruthless 3, Paranoid 2; none on Naive). It needs an observer belief past its `minConfidence` and no bait decision still open.
  - **The decision.** It opens its interrupt with `tellKey`, the visible tell in the view. The non-habitual alternative is listed first, so an unanswered bait never springs.
  - **The trap.** Taking the habit option arms the trap. After its delay, its story runs and its metric effects land × `baitSeverity` (Observant 0.5, Ruthless 1, Paranoid 1.3), fixed when taken.
  - **Log and lint.** `dossier.baits.log` records each bait and whether it was taken, for the post-mortem (slice 5). The linter checks for weight-0 templates, the habit option not being first, the tell string, and the trap template.
- **Flags.** New flags are read by flag-driven check modifiers: `liar`, `surveillance`, `decoy_exposed`, `awkward_on_camera`. That satisfies the orphan-flag rule.
- **Goldens.** The determinism probe and both replays were regenerated: the random bot now also tries the four new verbs.
- **Tests.** `rivals.test.ts` (16):
  - test 5: a misfire through the engine with the bonus, the flags, and lost confidence; the in-character act fires; too little data is never surprised.
  - the unpracticed cost.
  - theory of mind for key rivals only, off on Naive.
  - feint direction, its default, liar exposure, and the mapped bonus.
  - counterintel order, accuracy, bands, reach 0, and the view.
  - decoy fooling witnesses but not the truth.
  - poker face clarity and fade.
  - baits: tell and order, Naive and threshold, cooldowns at three settings, the trap scaled by setting, and the unanswered default.

## D-095 · The global palette and the bust style ("lit")

**Palette.** Section 18's one global palette now exists: 32 colours in `packages/content/art/palette.json`, generated by `art/scripts/palette.cjs`. They are ramps from dark to light: ink (five violet-greys; `ink0` is the outline colour, never pure black), violet, paper (four, up to white), navy (five), teal (two), gold (four), red (four), skin (five), green (two). Skin has five steps so every skin tone gets a shadow, mid and light from three neighbours. The Ballot logo (D-091) already uses only palette colours; the script fails if that ever stops being true. The content loader reads only `.yaml`, so the file does not change the content hash. It is generated, so it is in `.prettierignore` like the goldens.

**Scene moods.** Eight subsets of 9 to 10 colours: desk (lamp-lit wood, ambers), briefing (terminal teal on paper), parliament (muted blues), negotiation (green baize, brass), war room (map teal and green, alarm red), press room (newsprint greys, flash white, ink red), back channel (night violet, one sodium lamp), crisis (desaturated reds).

**Colourblind check.** The script simulates protanopia, deuteranopia and tritanopia (Machado 2009, full severity) and reports colours from different ramps that come within 0.045 in OKLab. Fixed before shipping: the war room's alarm red merged with map green under protanopia (it now uses `red3`), and the desk's dark gold sat on top of a wood tone even for normal vision (dropped from the desk set); the desk also lost `paper1`, which merged with `gold3` under tritanopia. **Kept:** dark baize green against mid skin in the negotiation set (protanopia, 0.042); faces are always outlined and neither colour carries meaning.

**Busts.** `art/scripts/busts.cjs` is a seeded, layered 64x64 bust generator in the palette: hair behind, outfit, neck, head, ear, eyes, brows, nose, mouth, facial hair, hair, hats, glasses, tell overlay. The 3/4 view faces the viewer's left, with the light from the top-left. Each of the 12 archetypes has a fixed outfit and expression (the Soldier's peaked cap and medals, the Spymaster's fedora whose brim hides the eyes, the Prelate's violet cassock, and so on). Skin tone, face shape, hair style and colour, beards, stubble and glasses are seeded, so a cast varies between runs and an archetype stays recognisable. Tells are 6-frame overlays (glance at the door, long blink, sweat, eye twitch, tight smile, fidget). Fog states follow observation: 0 a silhouette, 1 blurred into 4 px blocks, 2 greys only, 3 known.

**Style.** Two styles were drawn and compared on the design canvas. David chose **"lit"**: three tones plus a highlight, edges in each material's own shadow colour, and a cool `navy4` rim light on the right, which matches the logo's light. The "inked" style (two tones and black ink lines) is kept only as concept renders in `art/src/busts/concepts/`. After the choice, grey and white hair moved to the warm paper end of the palette (it read as a steel helmet), the hairline got a shadow row and a few irregular fringe strands, and the fedora casts a hard shadow band.

**Not done, for later:** the client still draws the 10x10 placeholder faces in `people.tsx`. Porting the generator to TypeScript and wiring it into `Avatar` (with the tell frames and fog states) is the next step, coordinated with whoever is editing the client. Hand-drawn parts in `content/art/portrait_parts/` can replace generated ones slot by slot later.

## D-094 · Scene centrepieces: the Press room as a newsstand, Intel as a corkboard

After the command HUD (D-092), the insides of the scene windows were still panels of cards. David agreed to give each scene its own centrepiece, starting with the two that gain most. Client only (`press.tsx`, `intel.tsx`, `style.css`); no content, strings, or engine changes, so the goldens stand.

**Press room: a newsstand.** A striped, scalloped awning carries "The papers" and the cycle. Each outlet's front page hangs from a peg on the rack as a cream newsprint sheet: the masthead under a double rule, the lead headline in serif, the kicker in italics, then up to two more stories, each with its tone word. The papers sit at slight fixed angles and straighten when hovered or focused. The lead's tone is a rubber stamp, and the tones differ by the stamp's shape (straight: a single border; friendly: dashed and rounded; hostile: double), never by colour. A spin hint, when earned, is a pencil circle. Under each paper, a price tag gives the owner, readership, and your access, and the four outlet actions sit below it. Under the rack:

- A podium (a drawn lectern and microphone) holds the press conference and regulation, a four-bar news-noise meter for crowding, and the cycles since you last spoke.
- The voter blocs sit as an audience of figures. A figure leans in when its bloc's mood is warming, sits upright when steady, and leans back when souring, with the word and a direction arrow beside it.

**Intel: a corkboard** in a wooden frame, with masking-tape labels:

- **Claims:** each is a pinned, lined index card in typewriter type. "How sure you can be" is a pencil-hatched bar (a measure, never a verdict). Each report is a typed slip with its source, the claim, the cycle, and its stated confidence. "Cross-check" is a rubber-stamp button that becomes a "checked" stamp, and a shared origin is marked with red thread.
- **Rumours:** each is a taped sticky note with its spread, the text, the origin when known, and the four responses.
- **Secrets:** each is a manila folder with a topic tab, the subject, the evidence, age, and holders, stamps for out, buried, or in the news, and its actions.
- **Sources:** each is a clipped ID badge with a silhouette, its kind, your estimate, and its cross-check record.

**Notes.** The newsstand clips its awning with `overflow: clip`, not `hidden`. A box with `overflow: hidden` inside the window's grid can be squashed to its padding when the window holds more than it can show, and that hid the whole rack in the first test. The old press and intel rules (press bar, outlet cards, claim cards, belief bar, rumour rows) are removed; `.tight-row` stays for the notebook. The briefing's own front page keeps the `.paper` styles. Papers, cards, and notes use fixed tilts by position, so nothing is random.

**Checked** in Edge at 1280x800 after six played cycles: 4 papers on the rack, 8 claim cards, 6 rumour notes, and 7 source badges. A cross-check click turned into a "checked" stamp. No console errors. Client tests, the FAFO UI lint, ESLint, and Prettier are clean. Below 1120 px the corkboard stacks into one column, and the podium and audience stack too.

**Next scenes**, in the same spirit: Cabinet as a portrait gallery around the table (with the art session's busts), Negotiation as a bargaining table, Notebook as a notebook, Parliament around the chamber, Law workshop as a drafting desk, Actions as a dossier of options.

## D-096 · Portraits in the game: the "lit" busts replace the placeholder faces

`packages/client/src/portrait.ts` is the TypeScript port of `art/scripts/busts.cjs` (D-095): a pure module that turns a name, an archetype, an observation level and a tell flag into palette pixels. `Avatar` in `people.tsx` draws those pixels into a cached canvas data URL and shows the 64 x 64 bust at 1:1, cropped to the face, so the pixels stay crisp at every avatar size. The 10 x 10 placeholder faces and their CSS blur filters are gone.

**Fog rules (FAFO and section 18).** The archetype is fogged in the view until observation 3, so the portrait must not show it earlier: an outfit like the Soldier's cap or the Spymaster's fedora would give it away. So:

- the **face** (skin, face shape, hair style and colour, beard, stubble, glasses) is seeded from the **name alone**, and never changes when more is learned;
- **outfit, expression and hat** come from the archetype, and only from observation 3; below that everyone wears a plain suit (colour and tie seeded from the name) with a neutral face. `Avatar` gates the archetype itself, so a caller cannot leak it by passing it early. A test checks that levels 0 to 2 render identically with and without an archetype.
- **Observation 0** is a one-colour block silhouette with "?"; **1** is 4 px blocks in the nearest palette colours; **2** is greys only, using the four lighter greys so dark skin still reads on a dark panel (the art script now matches); **3 and up** is the person.

**Tells.** Each person has their own tell, seeded from the name (glance at the door, long blink, sweat, eye twitch, tight smile, fidget), so a player can learn who does what. When a tell surfaces (`tell` on `Avatar`), the portrait plays its six frames as a CSS `steps(6)` sprite animation. When motion is off (the `calm` setting or `prefers-reduced-motion`), it holds the tell's peak frame instead of going still, so the evidence is still visible. A silhouette has no face to read and keeps the old twitch.

**Cost.** About 0.6 ms per portrait and 3 ms for a six-frame tell sheet in Node; sheets are cached by name, archetype shown, level and tell.

**Plumbing.** `@mandate/content` exports `./art/palette.json`. `briefing.tsx`, `drawer.tsx` and `people.tsx` pass `archetype` to `Avatar`. CSS changed in place: `.avatar.px .pt` and the tell rules.

**Tests.** `packages/client/test/portrait.test.ts` (7): determinism; palette-only pixels for every archetype, level and tell; no archetype below observation 3; the archetype shows from 3; the face survives the reveal; six frames per tell, each visibly different; fog levels. Checked in Edge (the WebView2 engine) on the Cabinet scene: greys at observation 2, the player in full colour, silhouettes for strangers, and the computed tell animation, including the held peak frame under `calm`.

**Keep in sync:** `art/scripts/busts.cjs` renders the reference sheets and `portrait.ts` renders the game. A change to one must be made in the other.

## D-097 · M9 slice 4: difficulty tiers, tension meters, quotas, and successors

`core/src/difficulty/` (`tiers.ts`, `tension.ts`, `quotas.ts`, `successors.ts`) and `engine/view-difficulty.ts`. All tunables are in `content/difficulty/difficulty.yaml`; the new templates are in `events/difficulty.yaml`. State v8 still: the migration fills the new `TensionMeter` fields and the new top-level `pressure` (quotas, strikes, vacancies).

- **The tier table (section 17), the rest of it.** Observation, odds, hidden resistance, volatility, and cascade coupling were already wired.
  - **Advisor honesty:** advisors' honesty shifts by +15, 0, −15, or −25 at generation.
  - **The captured advisor:** on Day 50 the first advisor (by office) gets foreign influence past the long-con line and a hidden `serveForeignPatron` goal, added through `adoptGoal` so the goal cap of 4 holds.
  - **Rumor false-rate:** each Briefing, with `baselessRumorChance` (0.10, 0.18, 0.25, 0.30), a false rumor starts on a seed topic whose claim does not hold. **Approximation:** the spec gives a false _share_ (20 to 60%). Rumors with a basis come from facts, so the share is not set directly. These chances are half the spec's rates, and slice 7 will measure the real share.
  - **Quota growth:** see below.
  - **Intel costs:** the capital cost of verbs tagged `information`, `probe`, or `counterintel` scales by 0.7, 1, 1.3, or 1.6, in the queue and in the verb panel. Verification costs attention, a whole number, so it is not scaled.
  - **Habit Meter:** always visible on Observer, from term 2 on Statesman, and on Realpolitik and Day 50 only once counterintelligence has mapped someone.
  - **Save policy and curiosity prompts:** in the view, for the client's `StorageAdapter` to enforce (slice 6).
  - **Day 50:** quotas start at term 3, and `bank_run` and `mass_protest_wave` are live from the start. **Deviation:** the calendar still starts at cycle 1, because elections and terms run off the tick. The spec's "mid-level cast" is not modelled.
- **Tension meters.** For factions; parties already have cohesion and coalition patience.
  - The spec's formula, each Aftermath: dT = 8·neglect + 1.5·Σgrievances + 4·provocations + 2·demands − 8·reliefs − (T − 40)⁺·0.05.
  - **Neglect** ramps from 0 to 1 over 6 cycles. It starts once the faction has gone 3 cycles without attention (an agenda focus, or any player act aimed at it or its people) while it has an unmet demand.
  - **Provocations** are hostile or coercive acts aimed at it; each also adds a grievance, and grievances fade × 0.8 a cycle. **Reliefs** are rewards, concessions, and meetings that did not fail.
  - **Standing demands** come from content, by faction kind: unions want jobs and stable prices, the army order, and so on. A demand is open while its condition holds, and when it stops holding the demand is met, which counts as a relief.
  - The addTension effects from earlier milestones still apply directly.
- **Lines.** Each fires once per crossing, with 5 points of hysteresis.
  - **40:** a hidden "They are restless" penalty on the player's checks against them, 0.1 a point up to 4. The mood icon was already in the view from observation 2.
  - **60:** a warning story, by kind.
  - **80:** an ultimatum story and decision (refuse or meet), plus an ultimatum demand. Its deadline is measured in player actions: 3, counted down by every player action and refused at zero. An ultimatum still open when Resolution begins is refused, like an unanswered event, so play never stalls. Refusing adds 12; meeting takes 30 off and costs 6 elite capital.
  - **100:** the breakpoint by kind. Unions call a general strike; oligarchs, capital flight; the army starts the coup plot scenario; and so on. Tension then vents to 65, with a 4-cycle cooldown.
- **Quotas.** Each term's target is base + perTerm × (quotaGrowth / 1.5) × (term − 1), never past the metric's limit.
  - Statesman reproduces the spec table for approval and stability. Growth, debt, and cohesion follow a straight line close to the table's.
  - **Coalition cohesion** is the seat-weighted cohesion of the governing parties.
  - **Strikes.** A term judged at its last cycle that misses any target is one strike, up to 3. This is a reading of the spec: several misses in one term are still one strike, so the ladder climbs term by term. A successful term takes one strike off.
  - **The ladder.**
    - 1 strike: coalition and press warnings.
    - 2 strikes: a no-confidence motion tabled for next cycle, or a party spill threat where there are no confidence votes.
    - 3 strikes: lenders impose conditions when growth or debt was missed; the generals deliver an ultimatum when only stability was; otherwise a forced early election.
  - The view shows the targets, the strikes, and the history; it does not show the consequences.
- **Successors.** Office holders who are dead, jailed, exiled, or defected lose their office; the jail and exile effect records the vacancy. After 1 cycle, a generated successor takes the office: same party, faction, and role, a different archetype where the cast offers one, a new name, and observation 0 (a new face). An office the player fills meanwhile is left alone. The generator's actor helpers are now exported for this.
- **Anti-save-scumming.** Already in place since M1: checks fork on tick, actor, kind, target, `commandSeq`, and check id. Test 2 now checks it at engine level, through save and reload.
- **Goldens.** The determinism probe and both replays were regenerated.
- **Tests.** `difficulty.test.ts` (19):
  - test 1 over 20 seeds: ignored with a demand, the faction crosses 60 within 8 cycles and breaks by cycle 14; summoned every 3 cycles, it stays under 60.
  - test 2: 200 reloaded commands repeat exactly, and a bumped `commandSeq` changes at least 190 of them.
  - test 3: three missed terms give warnings, then a motion, then lender conditions, in order. A good term removes a strike. Mid-term nothing is judged, Statesman targets match the spec, and a stability-only third strike brings the generals.
  - the tension lines and ultimatums: hint, warning once, ultimatum deadline in actions, refuse and meet, the army's breakpoint, and the cooldown.
  - successors, including an office already filled by appointment.
  - the tier table: honesty, Day 50, intel costs, Habit Meter visibility, policies in the view, and baseless rumors.

## D-099 · M9 slice 5: the KnowledgeBase across runs, the legend prior, the full Post-Mortem, 28 counters

`core/src/dossier/legend.ts`; the Post-Mortem builder in `scenarios/postmortem.ts` is extended. State v8 still: the migration adds `dossier.legend`; `runClosed`, `VerbRecord.p`, `ScenarioInstance.odds`, and `KnowledgeEntry.firstRun` are optional fields. (D-098 is reserved for the client session.)

- **Run end (section 17).** Entering GameOver closes the run, once: every counter that fired and every bait that was set becomes a Field Manual note (once per run), the final true profile becomes `legendProfile`, and `runsCompleted` grows. The view's new `carryOver` gives the client the KnowledgeBase at GameOver, to keep through its `StorageAdapter` (slice 6).
- **A new run.** `NewGameSetup.knowledge` takes the KnowledgeBase; generation copies it, never sharing it. With a legend, `dossier.legend` is { profile, weight 0.5 }, and every view (the public view at once, others when an observer first sees you) starts at value = weight × old axis, confidence 0.15 on the axes the old run had samples on, with `view.legend` = weight. Low confidence means fast learning, so a leader who plays differently overwrites it within a few acts (the spec's "decaying quickly if the new behaviour differs"). Predictability is not carried over (it comes from the sequence model). **Not done:** dialogue and press strings gated on the legend ("the last leader who tried this").
- **The full Post-Mortem.** Added to `buildPostMortem`:
  - **The timeline:** systemic events, scenario steps, and the pivotal choices, by cycle. **Not done:** `causedBy` links; events are not kept in state, and the pivotal choices carry their `via`.
  - **Habits that killed you:** each true axis at least 20 from neutral, with the four most confident observers that learned it (confidence ≥ 0.3), their value, and when they last saw it. Also the counters that fired: label, count, first cycle, and channels.
  - **What you did not know:**
    - for each pivotal choice, its true check chance (`VerbRecord.p`, now recorded for every resolved verb);
    - every scenario's true chances that cycle: `ScenarioInstance.odds`, each cycle's state and the chance of each transition tried, keeping 40 cycles;
    - planted intel reports, hidden goals (top 8), and the baits set for you, with their labels and whether you took them.
  - **Knowledge unlocked:** notes first made this run (`firstRun`).
- **Section 17 test 4.** The coup's Grievance → PlotForming step gains "a pardoned general feels untouchable": +0.2 while `pardoned:{plotter}` is up. The post-mortem walks that flag back to the pardon verb, which is then a top-5 pivotal choice. Its `atChoices` entry shows the pardon's true chance and the coup's true chance of forming a plot that very cycle, equal to the probability the step used.
- **Counters 9 to 28** (`content/counters/more-counters.yaml`). Every axis now has one, and so does every observer kind except foreign governments' parties:
  - **force:** the army charges for deployments; unions strike first; cameras ready for the crackdown; neighbours brace.
  - **speed:** stalling makes the opposition run out the clock.
  - **centralization:** courts check the centre; the regions resist.
  - **delegation:** micromanaging slows the ministries; delegating means nobody owns a task.
  - **allyLoyalty:** dropping allies makes partners hedge; protecting them makes the press expect a cover-up.
  - **risk:** markets price the gambles; rivals call the bluffs.
  - **spending:** austerity makes employers sit on cash; a free hand means everyone wants a share.
  - **dirty:** the Synod preaches; prosecutors follow the money.
  - **predictability:** students mock the script; foreign services map you.
  - **promise:** the papers stop taking your word.
  - **New templates.** They lean on 12 new low-weight templates (`events/more-counters.yaml`, base weights 0.2 to 0.25), so existing event rates do not change, plus 7 new press telegraphs for the axes the first eight did not cover.
  - **Tuning.** `army_names_its_price` needs force ≥ 55, not 60: with decay and confidence damping, a deploy every cycle levels the army's belief at about 59.6.
- **Lint.** A counter's check-modifier tag that no verb carries is now a warning (`unused-tag`), not an error. Removing a verb file must still need no other change (section 6 acceptance 4): the cover-up counter matches `pardon`.
- **Goldens.** The determinism probe and both replays were regenerated. The seed 7 random run now loses at the end of term 2, at cycle 32.
- **Tests.** `legend.test.ts` (7):
  - the run end (legend, counter notes, the run count, written once); nothing carried before the end;
  - the legend prior on a new run and on observers met later; new behaviour overwriting it; the KnowledgeBase not shared with the new run;
  - the Post-Mortem's habits, counters, unlocked knowledge, timeline order, hidden goals, and planted intel;
  - section 17 test 4 (the scripted coup run).
  - `counters.test.ts`'s cap test now counts only the counters an observer can hold, since opposite beliefs on one observer cannot both hold and not every observer exists in every world.

## D-100 · M9 slice 6: the client screens (What They Think, the Habit Meter, Out of Character, the Post-Mortem, the difficulty choice, the Dossier Inspector)

Client work done in the M9 session at the user's request. The client session that owns `packages/client` was offline, and nothing in the client was uncommitted. To avoid collisions, slice 6 adds new files and keeps its edits to existing ones small and additive. **For the client session:**

- **New files:** `storage.ts`, `reputation.tsx`, `postmortem.tsx`, `newgame.tsx`, `inspector.tsx`.
- **Edited:**
  - `main.tsx`: the old `App` is now `Game`; a root `App` shows the new-game screen; the Post-Mortem screen; dev keys F9 and F10.
  - `session.ts`: `RunOptions`, `inspector()`, and `allowDebug` in dev.
  - one line each in `notebook.tsx`, `wheel.tsx`, and `drawer.tsx`.
  - one appended section in `style.css`.
- (D-098 stays reserved for the client session.)

- **Core view data.**
  - **`view.reputation`** (`engine/view-reputation.ts`):
    - **Counterintelligence:** reports are always shown, as reported then, with their age and accuracy.
    - **Watched observers:** only where the tier makes the screen readable, which is the same rule as the Habit Meter. The public, the markets, and the papers show in a ±20 band. Parties, factions (through their leader), and people show only from observation 2, with the band narrowing by level (40, 30, 20, 12, 5 by level 0 to 4). The bands are in `dossier.yaml` `reputation`.
    - Exact values are never shown.
  - **`reputation.outOfCharacter`** lists the `verb:targetKind` pairs that would break your own established habit now, only when you can read your habits (section 16: the tag needs the Habit Meter).
  - **`dossierInspector`** (dev): the true profile against every view, active counters with their effective event-weight factors, bait cooldown and traps, tension, and the last firings.
- **Fix.** The predictability axis was −100 ("Erratic") before any act was seen, both in the truth and in a fresh view: a score of 0 for lack of data. It is now 0 (neutral) until there is data. A new leader no longer shows an "erratic" habit. Goldens were regenerated.
- **Client.**
  - **The new-game screen** comes before every run. You pick the tier from four cards, each with a plain description of what it changes. The adaptation follows the spec table: Observer Naive, Statesman Observant, Realpolitik Ruthless, Day 50 Paranoid. When earlier runs exist, it says the world remembers your last leader, with a clean-slate option.
  - **The Notebook scene** gains the reputation panels.
    - **The Habit Meter:** the ten habits between their two named ends, with no colour for either end, and your most repeated moves by situation. When hidden, the reason is given by tier.
    - **What They Think of You:** one card per observer, with bands and how sure they are, as watched or as reported.
    - Kept out of a new scene: the dock is full at ten scenes on keys 1 to 0.
  - **Out of Character:** a violet "out of character" mark on matching actions in the action wheel and the target drawer.
  - **The Post-Mortem screen** replaces the old panel at game over: how the run ended; pivotal choices with their true odds and every scenario's true chances that cycle; the alternatives; the habits that caught up with you, who worked them out, and how they answered; planted reports (checked or not), hidden goals, and the baits set for you; the timeline; and what you learned. "Begin a new run" saves the KnowledgeBase and returns to the new-game screen.
  - **`storage.ts`** is the client's `StorageAdapter` (CLAUDE.md platform rule): `load`, `save`, and `remove`, with a web-storage default that the desktop shell can replace. It keeps the KnowledgeBase between runs. **Not done:** save games and the tier's save policy (`view.difficulty.savePolicy`), which the client does not have yet.
  - **The dev Dossier Inspector:** F9 in dev builds. F10 in dev builds ends the run (the engine's debug command, which release builds never allow), to reach the Post-Mortem.
- **Checked in Edge** (WebView2's engine), at 1280 × 800: the new-game screen; three cycles; the Notebook with the Habit Meter and What They Think; the inspector; the Post-Mortem; and the new-game screen again with the legend note, after the knowledge was saved. No errors apart from the dev page's missing favicon.
- **Tests.**
  - `reputation.test.ts` (6): bands never exact, people gated by observation and narrowing, hard tiers showing only counterintelligence (and earning the screen), Out of Character tags gated by the Habit Meter, the view, and the inspector.
  - `client/test/storage.test.ts` (3): the KnowledgeBase round trip, unreadable or foreign records ignored, and the clean slate.

## D-101 · M9 slice 7: bots, `sim:adapt`, the balance harness, and the M9 gate review

- **Bots** (`testkit/src/bots.ts`; `makeBot` names `competent`, `habitual[:style]`, `oracle`, alongside `random` and `passive`). They share one skeleton:
  - **Decisions:** meet an ultimatum when elite capital allows; otherwise take the first option, which for a bait is the alternative.
  - **Talks:** form a government after an election by talking to the first workable set and accepting counters.
  - **Then one action a cycle by policy:**
    - **Heuristic Competent** reads the fogged view: it tends the most tense faction (summon and reward, alternating), the public when approval is under 50 (persuade, declare, or poll, at random so it builds no habit), and partners. It puts the most tense factions on the agenda.
    - **Habitual** repeats one style: force deploys and falls back to arrests; dirty bribes and falls back to pressure; also speed and spending.
    - **Oracle** follows the competent policy on the truth: true tension, true approval, and the election date. Only the Oracle reads the true state. `Bot.choose` now receives the true state and content, and `runGame` passes them.
- **`pnpm sim:adapt`.** Scripted habit bots at Ruthless. For each observer it reports the first cycle its view holds the style's axis at 45 or more with confidence 0.5, and its peak belief. It also reports when each counter switches on and which counters fired, on which channel. A force habit is read by the army (about 50) and the press (about 45) by cycle 6, and `price_in_the_army` switches on at cycle 5. The varied competent player is read by nobody.
- **`pnpm sim:balance`.** Survival by tier and bot against the section 17 targets, with the causes of each loss and a JSON option. `runGame` now takes a tier and an adaptation setting.
- **Results** (40 runs per cell; the table and analysis are in `docs/BALANCE.md`). Competent 65% and Oracle 65% on every tier. Random 45 to 50% over 3 terms. Habitual 5 to 10%. Survival is decided by the founding seat margin and the election noise, not by play or tier. The balance gate is not met. The candidate levers are listed in BALANCE.md and are left to a design decision. They change the core rules of losing office, so they are not tuning to apply silently.
- **Gaps found along the way, recorded and not fixed:**
  - military and donor capital have no income, so the force and dirty styles run dry;
  - the post-mortem's true odds for a pivotal verb are `null` once its record falls out of the verb history window (`verbEngine.historyCycles`).
- **Tests.** `bots.test.ts` (4): competent varies and is rarely refused; habitual keeps to its style; the oracle needs the truth; a habit is read and a varied player much less.

### M9 gate review

- **Section 16 acceptance tests:** 1 (the habit bot), 2 (witnesses), 3 (caps), 4 (decay), and 5 (Out of Character) all pass: `counters.test.ts`, `dossier.test.ts`, `rivals.test.ts`.
- **Section 17 acceptance tests:** 1 (tension), 2 (anti-save-scumming), 3 (the quota ladder), and 4 (the Post-Mortem builder) all pass: `difficulty.test.ts`, `legend.test.ts`.
- **Balance harness:** it prints survival per tier and bot, but **not within or near the targets**. The gaps and levers are documented in `docs/BALANCE.md`.
- **Verdict:** M9's systems are complete and tested. The balance part of the gate stays open until a balance pass, which needs the user's call on the levers (the removal rule above all).

## D-102 · Balance pass 1: the removal rule, tiered election noise, incumbency weight, founding swing

The user asked for a balance pass that starts with the removal rule and election noise (the first two levers of D-101). Measured after each change; full tables in `docs/BALANCE.md`.

- **Removal rule (`coalition.formation.formateurRule: incumbentCamp`).** After an election the player leads talks when their party is the largest, **or** when the outgoing government (the parties in it before the vote) still holds a majority together and none refuses another (`campCanGovern` in `politics/procedure.ts`). Otherwise the largest party forms and the run ends (`removed`), as before. `largest` keeps the old rule.
  - **Rejected: "your party can build any clean majority".** In a multi-party chamber that is almost always true. The player survived the first election on 40 of 40 seeds and every bot but the habit bot survived 100%.
- **Election noise scales with the tier** (`runElection` takes a `noiseScale`; `holdElection` passes the tier's `volatilityScale`, 0.8 to 1.5, as checks and the economy already do). The founding vote is not scaled. On its own it changed no outcome on Observer to Realpolitik.
- **`incumbencyApproval` 0.03 → 0.06.** It is the lever that gives play and information weight: Random fell from 65-70% to 30-45%, and the Oracle pulled ahead of Competent.
- **Founding swing by tier (`difficulty.tiers.*.start.foundingSwing`; Observer 0, Statesman 0, Realpolitik 6, Day 50 9).** Vote points move from the founding government to the opposition and the founding vote runs again. It is skipped at 0, so a Statesman world (the reference world for every gate test and golden) is unchanged by it. A diagnostic showed tiers barely change approval drift, so tiers must differ in the starting hand. Observer at -2 (a wider majority) moved Observer the wrong way, because Observer is already too easy, so it is 0. Statesman at +3 brought Competent to 75% but broke section 9 test 2 on one seed (no feasible founding majority) and four seed-fixed tests, so it is left for the user's call.
- **Result (40 seeds):** Competent 88 / 90 / 73 / 53, Random 40 / 30 / 13 / 13, Habitual 0 everywhere, Oracle 95 / 95 / 90 / 88. The fairness gate (Oracle ≥ 70% on Statesman) now passes, and information has a measured value. Competent and Random are still above their bands and Habitual below. **The balance gate stays open.**
- **Knock-ons:**
  - Under the new numbers the random bot is removed at the first election on seeds 42 and 7, so the golden replays moved to seeds 1 (20 cycles) and 2 (40 cycles), which run the full span. `save-replay.test.ts` records seed 1.
  - `knowledge.test.ts` restored an actor's observation to 0, not to its own value; fixed.
  - The Realpolitik and Day 50 descriptions on the new-game screen now mention the thinner majority.
- **Diagnostic:** `packages/cli/src/bin/sim-elect-probe.ts` prints per bot and tier the approval drift and the outgoing camp's seat margin at each election.

## D-103 · The founding majority is luck; the M9 balance gate closes on the user's call

- **The user's call (2026-11-14), on whether Statesman should start with a thinner majority:** "it's entirely rng, if luck is on your side it is, if not it's not". The standard game's founding margin stays whatever the generator rolls (Statesman and Observer `foundingSwing` 0). A close founding election is part of the draw, not a tuned difficulty.
- **The M9 balance gate closes on this call.** That follows the M7 precedent (D-078, a gate passed on the user's verdict). The fairness check (Oracle 70% or more on Statesman) passes. The other bands are not met (Competent and Random high, Habitual low) and carry over to M11, which the spec gives the full balance pass (section 21: "M11 Content, Balance, Art, Audio, Polish").
- **Carried to M11:** military and donor capital income (so the force and dirty styles can be played as styles), and the Competent and Random bands.

## D-104 · M10 plan: Military and Foreign Policy

**Scope (section 21).**

- **Section 12:**
  - the full military state;
  - the operations layer (missions, the Power model, the escalation ladder, war weariness, logistics, intel advantage);
  - procurement, conscription, and doctrine;
  - the civil-military tension model and the CRI from the spec formula;
  - six coup-proofing options, each with its cost;
  - the complete coup state machine with early warnings, interventions by stage, execution in sub-rounds, and the orders-refused check;
  - civil and soft coups.
- **Section 13:**
  - foreign nations on lite engines, and the world update loop (economies, world shocks, goal engine, diplomatic events, grudges, fogged world events);
  - the diplomacy toolbox on `nation` targets;
  - treaties as data, with clauses, ratification at home, and secret annexes;
  - summits and crisis diplomacy;
  - sanctions and contagion;
  - the war room.
- **Section 8:** three more constitution presets (Levant-style, Presidential-republic, Semi-presidential).
- **Section 15 scenarios:** shadow cabinet, foreign asset, outsider (exists), oligarch media, separatism, border crisis, constitutional crisis.

**Gate:** all section 12 and 13 acceptance tests; every scenario fires at least once across 2,000 soak runs.

**What exists.**

- `MilitaryState` and `Branch` (SPEC shapes, generated from the template).
- The `deploy` verb (a lite deployment record, border tension +10).
- A CRI in `telemetry` with `counterintel` and `foreignBacking` stubbed at 0.
- The lite `military_coup` scenario (Grievance → PlotForming → Recruiting → Execution).
- `ForeignNationLite`, `WorldNations`, and lite treaties.
- `NegotiationSession`, the clause engine, the verb engine's `nation` target, and the dossier views for foreign nations (M9).

**Slices.**

1. **Operations layer** (`core/src/military/operations.ts`).
   - Mission types as content.
   - The section 12 Power model and `R → P` as the check base, through a new `operation` check kind.
   - A `mission` verb (params: mission, branch, commander).
   - Tier outcomes that map to objective, casualties, cost, escalation, and fallout.
   - The escalation ladder per nation, and war weariness.
   - Section 12 test 2.
2. **The army as an institution.**
   - Procurement with delivery and kickbacks, conscription, and doctrine.
   - Officer discontent from its weighted drivers, with slow decay.
   - The CRI from the spec, with counterintel wired.
   - The six coup-proofing options, including purge scars and paranoia false positives.
   - Section 12 test 3.
3. **The full coup state machine.**
   - Latent to an outcome of Success, Failure, CivilWar, or Negotiated, replacing the lite scenario.
   - Early-warning artifacts and interventions by stage.
   - Execution over three sub-rounds at key sites, and the orders-refused check.
   - Civil and soft coups.
   - Section 12 tests 1 and 4.
4. **World AI** (`core/src/foreign/`).
   - The full `ForeignNation`, the world update loop, world shocks, the goal engine with archetype behaviour, grudges, contagion, and fogged world events.
   - Section 13 tests 1 and 3.
5. **Diplomacy and treaties.**
   - The diplomacy toolbox.
   - Treaties as data with clauses and secret annexes, ratification through the legislature, defense-pact triggers, and sanctions.
   - Section 13 tests 2 and 4.
6. **Summits, constitutions, scenarios.**
   - Summits and crisis diplomacy on `NegotiationSession`.
   - Three constitution presets.
   - The remaining section 15 scenarios.
7. **Client and gate.**
   - The war room (world map), the military screen, and mission assignment.
   - Scenario coverage over 2,000 soak runs.
   - The gate review.

## D-105 · M10 slice 1: the operations layer

- **Missions are a verb.** `mission` (category force) takes params `mission`, `branch`, and `commander`, and targets a nation or a region. That way a mission pays its costs, is witnessed, feeds the dossier (`force`), and can sit in plans like any act. A missing param takes a default: the first mission that fits the target, the mission's first branch that the nation fields, and the best commander by military skill. Every legal verb-target pair still resolves (FAFO). Only an unknown mission, branch, or commander, or a target the mission cannot reach, is refused (`InvalidPayload`), before anything is paid.
- **The odds come from the forces.** A new check kind, `operation`, takes its base from the section 12 Power model: B = k · logit((P − pMin)/(pMax − pMin)). An unmodified check therefore succeeds with exactly P = 1/(1 + e^(−kWar ln R)), and skill, capital, adaptation, and volatility still apply on top. kWar is 1.6.
- **The opposing side:**
  - a foreign army from the nation's strength and readiness;
  - insurgents that grow with the region's unrest (or with a foreign nation's instability, for peacekeeping and proxy work);
  - a fixed disaster.
- **Logistics:** 1 at home, abroad × 0.85 / (1 + 0.35 (distance − 1)).
- **Intel advantage:** +0.08 per observation level of the target.
- **Outcome table (content).** Each tier gives objective, casualties (a share of the branch, times the mission's multiplier), branch morale, approval (times the mission's weight), border tension, the target's trust, regional unrest, officers' discontent, and cost in billions added to the debt. Debt/GDP moves with it, keeping the debt identity. Harms are scaled by the learning budget. Discontent from a politically driven mission (internal security, show of force, coup suppression) is ×1.5. A failure plants `military_humiliation`, which raises the coup's Grievance → PlotForming odds (the section 12 trigger).
- **The escalation ladder per nation.**
  - **States and thresholds:** none, show of force (20), skirmish (45), limited war (65), full war (85).
  - **Movement:** border tension reaches a rung and the ladder rises to it at once; it falls one rung when tension sits 10 below that rung's threshold. A mission can force a floor: a show of force at least show of force; a strike or a blockade at least a skirmish.
  - **Upkeep:** each rung costs approval, unrest, and money every cycle. Wars feed their own tension. In peace, tension cools by 1 a cycle toward the relation's baseline.
- **War weariness:**
  - per-cycle war costs grow with time at war (+8% a cycle, capped at ×2.5);
  - the army loses 0.2% (limited war) or 0.6% (full war) a cycle;
  - casualties in an 8-cycle window add unrest and cost approval every cycle.
- **Foreign nations exist now.** The template's `neighbors` list (four fictional nations: Kestria the rival, Ostrel a regional power, Morvane a small ally, the Aurelian Concord the hegemon) generates `world.nations` on the lite shape, on its own `world` RNG stream. It also seeds border tension from each relation and adds an observation record per nation. The world AI comes in slice 4.
- **State v9.** New fields: `security.escalation`, `military.casualties`, `military.warCycles`, the mission record on `Deployment` (commander, objective, casualties), and `ForeignNationLite.distance`. The v8 → v9 migration fills the defaults; a v8 world keeps no foreign nations.
- **Tests:** `military.test.ts` (11): the Power product, section 12 test 2 (monotonic over a 50-point table, R = 2 beats R = 1), branch size, distance, and intel, planning and defaults, a show of force through the engine, refusal, the ladder, war weariness and cooling, and the v8 → v9 migration. The 120-run soak has 0 failures.

## D-106 - The Power Map: a visual hub, a hand of action cards, and clear faces (client)

**Date:** 2026-12-11 · **By:** the user's request ("redesign the UI/UX, make it more understandable, don't really keep the blindness as the idea of this game ... more visual and interactive, not just a bunch of text, sliders, a picture ... keep performance demands low").

- **Home is a board, not a chamber.** The always-on hemicycle stage (D-092) is replaced by the Power Map (`powermap.tsx`): you in the middle, the cabinet on a ring around you, parties on the top arc (disc size by seats, the government joined by a band), factions on the bottom arc with a tension ring. Lines run from you to everyone (solid for government parties, dashed for opposition, dotted for factions). Hover anyone for a card; click opens the action wheel (D-088); right-click opens the file. The hemicycle moved into the Parliament room.
- **Lenses ("Show"):** Ties (default), Pressure (cohesion and tension as rings and numbers, line weight by tension), Your moves (who has queued actions, and how the last ones landed). This is where the player chooses what to look at.
- **A hand of action cards** (`hand.tsx`) in the dock replaces the scene rail: every verb as a card with its category glyph, cost as attention pips and a capital coin, who it is for, and marks (irreversible, probe, short of resources, already queued). Click a card to arm it: the map lights up every valid target, hover shows the odds as a bar with the reasons (`odds.tsx`), a click queues it. Targets not on the map (the public, regions, other people) are chips in the armed banner. Esc or right-click puts the card back. Unaffordable cards are dimmed and say "Short" but still play, so the engine's refusal is the one the player sees (section 1A: no greying out ideas).
- **Odds as a picture.** Every odds form maps to one 0-100 bar: a word becomes the range that word covers (from `checks.odds.words`), a band its shaded range, an estimate a point with `pointError`, an exact figure a solid fill. One neutral ink. Factors the player has not uncovered are counted on one line ("+ 2 more you have not uncovered yet") instead of listed as "?".
- **Vitals as ring gauges** (`vitals.tsx`): approval, stability, growth, unemployment, inflation, unrest, with the uncertainty band as a faint arc and the change since last cycle; the election as a pip countdown. Click opens the Briefing.
- **Ten scenes become five rooms:** Map, Country (Briefing, Press room, Intel), People (Cabinet), Parliament (Parliament, Negotiation, Law workshop), Notebook (Notebook, Actions). Keys 1 to 5 open the rooms; a room window has a tab per scene.
- **The ribbon says what the phase is for** (`phase.<X>.now`): a line about the controls in this phase, never advice.
- **Clear faces (less blindness).** Portraits are always drawn crisp (`FACE_FLOOR = 3`); how well you know someone shows in their knowledge pips and file, not as a blurred or hidden face. The archetype costume still waits for observation 3. Numbers keep their fog from the engine (the FoggedView is unchanged); the client now shows uncertainty as ranges on bars and arcs rather than as "?" wherever it has a range.
- **Performance:** the home screen is one SVG with ~20 tokens and flat fills; no blur or backdrop filters (the dimmed-stage blur is gone, a plain overlay dims instead), no looping animations (the end-phase glow loop is removed), odds previews are cached per view because each one copies the world. Measured in Edge: 0 infinite animations, about 2,500 DOM nodes on the home screen.
- **Not changed:** core, the FoggedView, the fog levels, and the difficulty tiers. If "less blindness" should also mean the engine reveals more (for example faction tension at Statesman), that is a core and balance change for a later decision.

## D-107 · M10 slice 2: the army as an institution

(D-106 is the Design session's Power Map.)

- **Four new verbs, all on the `military` institution except the purge.** `procure` (param `item`), `military_reform` (one of `conscription`, `doctrine`, or `budget: up | down`), `coup_proof` (params `measure` and `lower`), and `purge` (an actor). Each has a default for a bare call, so bots and the FAFO rule work without params: `procure` buys for the branch with the worst equipment, `military_reform` raises the defence budget a step, and `coup_proof` raises the lowest measure. They are the government's levers: an NPC who tries one gets a small systemic nudge instead (institutional trust), not an army of its own.
- **Procurement.** An order costs its price on the debt at once and arrives `cycles + delay(tier)` later, worth `value(tier)` of the item (equipment, quality, readiness on the item's branch, capped at 100). The kickback chance is `0.05 + corruption × 0.005 + tier bonus` (failure +0.15, critical failure +0.4). A kickback skims 30% of the value. The serving officer with the highest corruption trait takes it, and it becomes a secret that officer holds (topic `kickback`, evidence 35 to 65). It also plants a hidden `procurement_kickback` flag, which the officers' corruption driver reads, and raises perceived corruption by 1.5. The draws use a new `military` RNG stream.
- **Conscription** moves the army and gendarmerie by size and quality ratios against a volunteer force (selective ×1.35 / ×0.9, universal ×1.8 / ×0.78). It costs approval, unrest, and officer cohesion once, at the change, and money every cycle. The volunteer force costs nothing extra and keeps its cohesion.
- **Doctrine** gives some missions a bonus on our side's terrain term (internal security ×1.3 and coup suppression ×1.25 under `internalSecurity`, for example). It moves the officer corps' politicization toward the doctrine's level at 8% a cycle. It also sets `repression` (0 to 1), which slice 3's orders-refused check reads. A change of doctrine costs 6 readiness on every branch and offends the officers (an interference pulse). Politicization above 20 enters the CRI as a new labelled term (weight 0.15). Today only `internalSecurity` (55) and `counterInsurgency` (30) sit above that.
- **Officers' discontent** drifts each Aftermath toward `rest + Σ weight × driver`, at 12% of the gap. The nine labelled drivers are budget cuts, pay arrears, humiliation, interference, corruption, casualties, purges, perks, and the withdrawal of perks. Budget cuts are measured against an expectation that rises at once and falls 5% a cycle. Pay arrears come from `budget_failed` and `rollover:shortfall`. Humiliation is the `military_humiliation` flag. Interference is a pulse plus the commissar and rotation levels. Corruption is perceived corruption above 30, plus kickbacks. Casualties are those in the window, weighed by how unpopular the government is. Purges are a pulse. Perks pull discontent down, and their withdrawal (perks expected above perks paid) pushes it up. The resting level is set at generation (and at migration) so the founding discontent is an equilibrium: nothing drifts until something changes. Slice 1's direct bumps from missions remain and fade through the same drift.
- **The defence budget** is `GDP × share`, recomputed each Aftermath. Spending above or below the founding share is paid (or saved) on the debt every cycle. The founding budget is now rounded to cents, not to 0.1 bn, so rounding never reads as a cut.
- **The CRI follows the spec.** `coupProofing` is the content-weighted aggregate of counterbalance (0.4), commissars (0.3), and rotation (0.3). `counterintel` is the level of the new measure, not 0. `foreignBacking` stays 0 until slice 4.
- **Coup-proofing: five levels (0 to 100) and the purge, each with its cost (section 15 rule 1).** A `coup_proof` step moves a measure by 15, 12, 8, 5, or 3 by tier; every level costs money every cycle.
  - **Counterbalancing:** cohesion and the other branches' morale fall with each step. It builds `branch:presidential_guard` (60 personnel a point, loyal to the player), which slice 3 can turn into a threat of its own.
  - **Commissars:** officers resent them every cycle (the interference driver), and command slows (a mission's commander skill falls 0.3% a point).
  - **Rotation:** readiness falls 0.35 a point on every branch, and officers resent it every cycle.
  - **Patronage:** perceived corruption rises 0.08 a point. Perks lower discontent, but cutting them back leaves a grievance that fades only as expectations do.
  - **Counterintelligence:** media freedom and approval fall with each step. It is the CRI's w7 term, and it breeds paranoia.
  - **Purge:** the officer leaves the army and any office (a successor fills the office), so their ambition leaves the CRI. Every branch loses 2 quality and 6 morale, cohesion falls 4, the officers fear (a purge pulse of 30), and one purge scar is added. An officer with military skill 60 or more leaves a `martyr:{id}` flag (the existing martyr rally sprout reads it). A non-officer is purged from office instead, with no scar.
- **Paranoia and false positives.** Paranoia is `18 × (scars − 1) + 0.25 × counterintel` (the first scar is free, so it is the second purge that raises it). Scars fade 1% a cycle. At each Briefing, counterintelligence reports through the interior ministry source as `plot` claims. A real plotting officer is found with chance `counterintel × 0.008`, and an innocent one is named with chance `paranoia × 0.006`. These claims are ordinary intel reports, so the M8 overreaction and verification rules apply to them.
- **State v10.** The new fields are `military.institution` (drivers, pulses, resting level, budget expectation, founding share, perks expected, paranoia), `coupProofing.patronage` and `coupProofing.counterintel`, and procurement orders' `item`, `value`, and `kickback`. The v9 → v10 migration fills them and seeds the resting level. `validateState` checks the new ranges and the kickback references.
- **Tests:** `institution.test.ts` (16) covers the equilibrium, humiliation building and fading, budget cuts, delivery, the default item, kickbacks against corruption, conscription, doctrine, the CRI falling under four measures, every measure's cost, patronage dependency, section 12 test 3, false positives growing with scars, the martyr through the engine, the three institution verbs through the engine, and the v9 → v10 migration. Section 12 acceptance test 3 passes.
- **Goldens in a shared checkout.** `loadContent` takes an optional `MANDATE_CONTENT_ROOT`. The goldens for this commit were built from a copy of the content with HEAD's `strings/en.yaml`, because the Design session's uncommitted string edits sat in the same folder. The engine hash does not depend on strings; only the recorded content hash did.

## D-108 · Faster tests: a fast tier and a gate tier, and a JSON-exact clone in dispatch

From `docs/optimalization draft.md` (v3, reviewed by a five-advisor council until all agreed). Steps B1 and A1.

- **Two test tiers.** `pnpm test` is the fast tier: unit, property and integration tests, plus a smoke size of each milestone gate. `pnpm test:gates` (`vitest.gates.config.ts`, which extends `vitest.config.ts` and sets `MANDATE_GATES=full`) runs the same files with every gate at full size. Both tiers collect the same files. The switch lives in `packages/testkit/test/tier.ts` (`FULL_GATES`, `gateSize`, `gateIt`).
  - Smoke sizes: M1 shard 1 runs seeds 26-50 (it includes seed 50, so one replay is still verified); M1 shards 2-4 run only in the gate tier. M4 shard 1 runs 5 seeds with the per-run checks, and the betrayal ratio is judged only at full size; M4 shards 2-4 are gate tier only. The economy fuzz runs 1,000 sequences (10,000 in the gate tier), and the save round-trip 100 states (500).
  - **Statistical band tests are never shrunk**, because a smaller sample makes a band flaky. They run full size in the gate tier and are skipped in the fast tier: the M6 golden chain, the M3 election plausibility runs, the bank-run band, the three tension and baseless-rumor bands, the two leak-rate bands, and the general's-warning band.
- **CI.** The `check` job runs the fast tier on every push and PR (the step is now "Unit, property, integration, smoke gates"), with a 30-minute timeout. A new `gates` job runs `pnpm test:gates` on pushes to main, nightly and on demand (60-minute timeout). So **"CI green" on a PR now means the fast tier plus smoke gates**; the full gates are checked on main and nightly. The local `pnpm ci` script runs the gate tier.
- **`fastClone` in `dispatch`.** The per-dispatch copy of the world was `JSON.parse(JSON.stringify(state))`, about 62% of engine CPU. `fastClone` (`save/canonical.ts`) is a recursive copy with exactly the round-trip's rules. It drops keys holding `undefined`, functions or symbols; turns array holes and those values inside arrays into `null`; turns NaN and ±Infinity into `null` and -0 into 0; keeps key order; and keeps `__proto__` as an own key. Exactness matters because release builds run without validation, so the copy is also what cleans the state, and real states do contain -0. It is used only in `dispatch`; `cloneJson` stays for every other caller.
  - Proof: the final state hash of every seed of one M1 shard (random bot, seeds 1-125, 20 cycles) and one M4 shard (NPC-only, seeds 1-25, 100 cycles) is identical before and after (150 of 150). `fast-clone.test.ts` compares strictly (`Object.is` on every leaf, same key order) against `cloneJson` on edge cases and on mid-game states from long runs.
  - Measured on those shards: average dispatch 4.07 → 2.29 ms; the M1 reference run 87 → 50 s, the M4 run 57 → 27 s.
- **Decided, not yet built: "Skip quiet phases" is on by default** (the user's call, 2026-12-11; draft item D1). The design is in the draft: a phase-aware `isQuiet(view)`, always stopping at Briefing, Agenda and Election, a 6-step cap, and one render per press. When it lands, the browser e2e test that presses Space five times must turn skipping off.

## D-109 · Odds previews without a world copy, and skip quiet phases (on by default)

Steps A3 and D1 of `docs/optimalization draft.md`.

- **The odds preview reads the world in place.** `previewOdds` no longer copies the world. `prepareVerb` and `verbOdds` are pure (the NPC loop already calls them on the live draft). `odds-preview.test.ts` previews every verb against every target kind it accepts, over two seeds, two tiers and several phases, and requires the state to be byte-identical afterwards. A planted one-line write makes it fail. The same previews take about 2 s instead of 79 s. A second test checks that the odds equal those of a preview on a private copy.
- **One odds cache in the client.** `GameSession.odds` caches previews for the current state and clears the cache whenever a command changes the state. So the Power Map, the action wheel and the drawer share one preview per verb and target. The map's own per-view cache is gone; before, the wheel and the drawer had no cache and recomputed on every render.
- **A2 (rejecting commands before the copy) is not done.** With `fastClone` the copy costs about 1 ms, and rejected commands are rare: the random bot had none in 6 seeds. Moving the phase checks above the copy would duplicate every check and its message, so the two could drift apart.
- **Skip quiet phases, on by default (the user's decision).** End Phase now calls `GameSession.advance(skipQuiet)`. It keeps sending `AdvancePhase` while the new phase is quiet, takes at most 6 phases per press, stops on any refused command, and returns one snapshot, so the screen renders once.
  - `isQuiet(view)` (`client/src/quiet.ts`) reads only the fogged view and depends on the phase. Briefing, Agenda and Election always stop. Negotiation stops for a pending decision, an open negotiation, a bill in Debate (the speech window) or an amendment awaiting the player. Resolution and Aftermath stop only for a pending decision. A government in formation or the end of the run always stops. Motions are not checked, because no command acts on them.
  - Skipping Negotiation removes a second window, after Agenda, to queue verbs, press and secret actions in that cycle. That is accepted: Agenda allows the same actions and is never skipped.
  - Measured over 20 cycles on three seeds: 52 presses instead of about 100, at 17-22 ms per press in a dev build with validation on.
  - The setting is a new toggle, `ui.settings.skipQuiet` ("Skip quiet phases"). The new string changes the recorded content hash, so the determinism golden and both golden replays were re-recorded. Their final state hashes are unchanged.
  - The browser e2e test that walks one cycle in exactly five presses now turns skipping off through `mandate.settings`.
  - `quiet.test.ts` covers the rule for every phase and check. It also plays two sessions in step, one pressing with skipping and one pressing once per phase, and checks that they reach the same views.

## D-110 · A faster canonical writer; parallel sim harnesses; shard and fork counts measured

Steps A8, C1 and B4 of `docs/optimalization draft.md`.

- **Canonical JSON is written directly.** The writer no longer builds a sorted copy of every object for `JSON.stringify`. It writes each object in one pass and caches each key's quoted form and each object shape's key order (both caches are bounded at 20,000 entries, because objects keyed by ids make many shapes).
  - The output is byte-identical to the former writer, including its quirk that array-index keys ("9", "10") come first in numeric order, as they do in any JS object. `canonical-writer.test.ts` checks this against the former writer, kept as the reference, on edge cases and on game states from long runs. The 150 per-seed reference hashes from D-108 are unchanged, and so are the goldens and replays.
  - About 1.8-2x faster on 210-345 KB states (5.8 to 3.2 ms). It speeds up every `stateHash`, save, replay checkpoint and full validation.
- **`sim:balance` and `sim:soak` run on a process pool** (`cli/src/pool.ts`). The script forks copies of itself, one game per job, and merges the results by job index, so the report and the `--json` output are byte-identical for any `--jobs N` (checked for 1, 6, 8 and 15).
  - The default is one worker per physical core, taken as half the logical cores. On the 8-core, 16-thread dev laptop, `sim:balance` took 199 s with 1 worker, 81 s with 4, **52 s with 8** and 73 s with 15. `sim:soak` (120 runs) went from 77 s to 36.5 s with 8.
  - The second thread of each core and the lower all-core turbo cost more than they add.
- **B4 measured, nothing changed.** The gate tier took 230 s with Vitest's default forks and 337 s with `maxForks: 8`, because the test files are so uneven. Splitting M1 into 8 shards took 284 s against 230 s with 4. On this machine total CPU throughput is the limit, not idle cores, so both stay as they were.

## D-111 · Content cache for tests, cached conditions, lighter M1 gate, NPC option pruning

Steps B2, A5, A7 and A4 of `docs/optimalization draft.md`. None of them changes an outcome: the 150 per-seed reference hashes from D-108, the goldens and the replays are unchanged.

- **B2: the compiled content is cached on disk for tests.** Each test file runs in its own process and compiled the YAML once (about 0.45 s). `loadContent` now reuses `packages/content/dist/bundle.test-cache.json` (gitignored).
  - The cache is keyed by a SHA-256 of every file in the content package (paths and bytes, except `dist` and `node_modules`) and of `pnpm-lock.yaml`, so an edit to YAML, a schema, the loader or a dependency makes it miss.
  - It holds the bundle with its keys in the original order, not the sorted `dist/bundle.json`, so code that iterates content without sorting sees exactly what a fresh compile gives. `content-cache.test.ts` compares the JSON text of both.
  - A `MANDATE_CONTENT_ROOT` run always compiles. The cache is written atomically, and a failed write only costs a compile.
  - The fast tier went from 48 s to 41 s, with four more test files than when 48 s was measured.
- **A5: parsed conditions are cached.** `parseConditionCached` (bounded at 5,000 texts) is used where a condition is parsed, evaluated and dropped: tension lines, counters, situations, events, rumors, laws, scenarios and sprouts. Plans keep `parseCondition`, because they store the tree in the state. Parsing is pure, so the cache cannot change an outcome.
- **A7: the M1 gate records replays only where it checks them.** Only every 50th seed is replayed, so the others now run a plain engine loop with the same state updates. Before, every seed hashed the whole state at every tick.
- **A4: NPC options that can never be picked are not scored.** An actor picks among its own top k options (k = `topK` below `lowCompetence`, else 1). An option is skipped only when the rounded upper bound of its utility is strictly below the k-th best rounded utility so far:
  - **Gain:** `max(gain × pMax, gain × pMin)`, because p always lies between `pMin` and `pMax`.
  - **Cost, risk and noise:** the exact values.
  - **Counter bonus:** the cap from `npcBonusCap`, plus 1e-4 because the bonus is rounded after capping.
  - **Ties:** a tie can still enter the top k through the verb and target tie-break, so ties are never skipped.
  - **RNG:** the noise is now drawn before scoring, for every option. `prepareVerb` returns null only for unknown verbs, which are already filtered out, so the sequence of RNG draws is the same as before.
  - The M4 reference run (NPC-only, 100 cycles) went from about 27.6 s to 24.4 s.

## D-112 · Enacted bills leave the pipeline (state version 11)

Step A6 of `docs/optimalization draft.md` (state growth). Measuring the state over 100 cycles showed one slice growing without a cap: `laws.pipeline`, which held 34 bills in a random-bot run, most of them in Implementation or LongTail. Each was a stale copy of a law already in `laws.enacted`.

- **Cause.** The vote step moved passed bills to the statute book with `enactLaw`, which sets the status to Implementation (or LongTail). It then dropped bills from the pipeline with a status filter of `!== 'Enacted'`, which no longer matched them. Every law stayed in the pipeline as well, frozen at the moment it passed. (`law/special.ts` filtered by id and was correct.)
- **It was a gameplay bug too, not only size.**
  - `verbs/targets.ts` and `plans/condition.ts` look in the pipeline before the statute book, so verbs and plan conditions aimed at an enacted law read or changed the stale copy, not the live law.
  - The law screen listed every enacted law twice. The pipeline copy showed its old stage and never a sunset or repeal.
  - The vote step re-walked every stale copy every phase.
- **Fix.** The passed set is taken before `enactLaw` runs and removed by identity. `validateState` now flags a bill that is in both lists.
- **Save version 10 to 11.** The migration drops every pipeline bill whose id is on the statute book; the live law keeps its state. A test builds a v10 save with a stale copy, checks that the validator catches it and that the migration removes it, and confirms that the enactment test fails against the old filter.
- **Goldens re-recorded:** determinism engineHash `2de59f0aec609477`; replays seed 1 final `a81ff0487a3eb906`, seed 2 `a0b4caf9ea57d89a`. Outcomes change only where a stale copy was read.
- **Size.** A 100-cycle random-bot game ends at 432 KB instead of 494 KB (−13%).
- **Already capped.** The notebook (`notebookKeep` 300), sprout and event history (`historySize` 120), actor memory (ring buffer plus decay), closed negotiations (`keepClosed` 10), and dossier views (one per entity).
- **Left as is.** The statute book itself grows by about 1.3 KB per law. Sunset and repealed laws stay on it because repeals, flags, postmortems and the law screen read them.

## D-113 · M10 slice 3a: the full military coup state machine and the orders-refused check

Slice 3 is split like M5's slice 7: **3a** (this) is the military coup and the orders-refused check; **3b** is the civil coup (mass uprising) and the soft coup (leadership spill).

- **The coup stays a section 15 scenario, with code hooks.** The `military_coup` scenario now runs the spec's machine: Latent (no instance), Grievance, PlotForming, Recruiting, DecisionPoint, Execution, then Suppressed, Negotiated, SeizedPower (ends the run), or CivilWar, plus Dissipated (it fizzles). The framework still owns states, tripwires, outs, the telegraph rule, and the post-mortem record. Two generic additions to the scenario schema let content hand a state to code:
  - `engine: coupPlot | coupExecution` runs a hook each step before tripwires; an execution hook returns the next state.
  - `herald: <template>` sends an artifact on entering a state. A warning herald counts toward the telegraph rule, and the linter counts it as a tripwire.
- **Latent → Grievance (section 12 test 1).** The trigger is CRI above 40 and a commander with ambition above 55, at a 5% chance a cycle; above CRI 60 it is certain. The old trigger was CRI above 55 at 3% to 11%.
- **Grievance → PlotForming on a trigger.** The base is 10%. Modifiers add CRI above 60, a pardon of the plotter (kept for section 17 test 4), `military_humiliation`, a martyred recruit, a scandal on the plotter, and a running protest wave.
- **Every step heralds itself (section 12: each transition emits an early-warning artifact).**
  - Grievance: officers expect more.
  - PlotForming: a coup rumor.
  - Recruiting: a deployment anomaly.
  - DecisionPoint: officers missing from a ceremony (new).
  - Execution: troops moving on the capital (new, not a warning; the player gets one cycle to answer).
  - The portrait tell waits for the client slice.
- **The plot hook (PlotForming, Recruiting, DecisionPoint).**
  - **Detection:** chance `0.05 + counterintel × 0.008` a cycle. A find adds 40 evidence, files a true `plot` report on the plotter through the interior ministry source, and plants a visible `coup_evidence:{plotter}` flag. That flag counts as evidence for the `arrest` verb's legality, so arresting a found plotter is lawful.
  - **Investigation:** a successful `investigate` on the plotter adds 35 evidence.
  - **Recruitment:** in Recruiting, each branch not yet turned is tried every cycle. The chance is `0.3 + (discontent − 50) × 0.006 + (ambition − 50) × 0.004 − (loyalty to you − 50) × 0.008 − commissars × 0.004`, and ×0.3 for the presidential guard. A turned branch gets loyalty 70 to the plotter. `coup.rebelShare` is the turned share of all branch Power. When the plot falls back to PlotForming, the turned units fall away.
  - **A plotter who no longer serves** (purged, jailed, exiled) ends the plot as Suppressed.
- **The new condition paths** are `coup.rebelShare`, `coup.evidence`, and `coup.detected`.
  - Recruiting → DecisionPoint needs a rebel share of 0.35 or more.
  - At DecisionPoint, the plotter aborts on a share below 0.25 or evidence above 60. The plotter goes at 45%, plus opportunity and a large share, minus the warned recruit. Otherwise the plotter postpones, and after 3 cycles the moment may pass.
- **Interventions by stage (outs).**
  - **Grievance:** reward, concede, persuade, or appoint (share power) the plotter, or a `military_reform` (reform). Each ends it.
  - **PlotForming:** arrest or purge the plotter (suppressed); isolate, dismiss (reassign), or reward them (back to Grievance); investigate (evidence).
  - **Recruiting:** arrest or purge the plotter; reward or coup-proof the military (counter-recruit, back to PlotForming); reward or persuade the recruit.
  - **DecisionPoint:** arrest or purge the plotter (pre-emptive strike); negotiate or concede (a negotiated exit).
  - **Execution:** the player's moves in the cycle the troops move:
    - a mission into a region rallies loyal units (×1.3);
    - a declaration to the public calls the crowd out (+0.3 lean);
    - talks with a foreign nation bring outside help (+0.25).
- **Execution: three sub-rounds over four key sites** (palace, broadcast station, airport, parliament). Each site is a check on R = rebel Power / loyal Power there, using each side's branches with the section 12 Power product (the plotter's skill for the rebels, the best other commander for you) and the war odds P(R).
  - **Site weights:** the palace favours the defenders, and the guard counts ×2 there; the broadcast station favours the attackers.
  - **Surprise:** the rebels get ×1.3 in round 1.
  - **The crowd:** it leans `(legitimacy − 50) × 0.012` toward the side legitimacy favours, and the other side must fire on it. Each round, the orders-refused check runs for that side's largest branch, with legitimacy read as 100 − legitimacy for the rebels. Refusing units fight at 60%.
  - **Foreign recognition:** the hegemon's trust in you, `(trust − 50) × 0.006`.
  - **Result:** the rebels holding the palace and 3 or more sites is Success. Holding 1 or fewer is Failure. A split is a Civil War when the last round's Power ratio is in 0.75 to 1.33, else a Negotiated exit.
  - **Consequences:** a failure jails the plotter and costs the rebel units 10 morale and the corps 5 cohesion. A civil war exiles the plotter, takes half the rebel units out of the state's forces, and costs stability 25, unrest 30, approval 10, and growth 4 points; it plants `civil_war`, which raises the protest wave's odds. A negotiated exit costs 6 institutional trust, half your military capital, 15 politicization, and 20 points of expected perks.
  - Every round is logged on the record (`military.coup.rounds`) and as `CoupRoundResolved` events.
- **The orders-refused check (section 12 test 4).** It is a logistic: `logit = −1 − (loyalty − 50) × 0.03 − (morale − 50) × 0.03 − (legitimacy − 50) × 0.05 − repression × 1.2`, where repression comes from doctrine (D-107). It applies in the coup's execution and to politically driven missions (internal security, show of force, coup suppression) into a region with unrest of 50 or more. A refused mission resolves as a failure (or keeps its critical failure), plants `military_humiliation` (0.5), and emits `OrdersRefused`. Lower legitimacy or morale always raises the chance (property test over 2,000 random inputs).
- **State v12:** `military.coup` (plotter, turned branches, rebel share, detection, evidence, rounds, result). The v11 → v12 migration sets it to null; a coup already running gets its record the first time a hook runs.
- **Tests:** `coup.test.ts` (13).
  - Section 12 test 1: 100 of 100 seeds reach CRI above 60 and start Grievance within 4 cycles; with counterintelligence at 60, at least half of the plots are found in Recruiting, and more than without.
  - Section 12 test 4: the property test, plus repression missions refused more under low legitimacy and morale, and a refusal through the engine.
  - Also covered: heralds on every entry, recruitment, a found plot making an arrest lawful (through the engine), a purged plotter, every outcome across seeds, legitimacy favouring you, jail and exile, and the migration.
  - `scenarios.test.ts` now gives its execution test turned units; the linter test strips heralds as well as tripwires.
- **Balance check** (`sim:balance --runs 40`, 211 s on 8 workers). Survival by tier, Observer / Statesman / Realpolitik / Day 50:
  - Competent: 80 / 78 / 55 / 40% (was 88 / 90 / 73 / 53% at D-102).
  - Random: 25 / 23 / 5 / 10%.
  - Habitual: 0% on every tier.
  - Oracle: 93 / 93 / 78 / 68%.
  - Coups are now a real way to lose: 1 to 7 of 40 runs per cell.
  - The fairness gate (Oracle 70%+ on Statesman) still passes. Competent moved toward its bands but stays above them; the band gaps remain an M11 item (D-103).
- **Checks:** 300 soak runs of 30 cycles had 0 failures and 0 replay mismatches. The gate tier passed: 64 files, 526 tests.

## D-114 · M10 slice 3b: the civil coup (mass uprising) and the soft coup (leadership spill)

Both follow the section 15 specifics on the scenario framework, each with one code hook (`engine: uprising`, `engine: spill`) like the military coup (D-113). Tunables are in `politics/politics.yaml` (`uprising`, `spill`).

**The mass uprising (`mass_uprising`).**

- **States.** Simmering, Organizing, Mobilized, Tipping, then Reform, Crackdown, CivilWar, RegimeChange (ends the run, new cause `uprising`), or Dispersed. Every step heralds itself: chatter online, a union ultimatum, crowds larger every day, streets that answer to no one. The existing `mass_protest_wave` stays as the smaller cousin and raises the uprising's odds.
- **Trigger.** UP above 37 and unrest above 35, at 5% a cycle, plus a price shock (inflation above 6), `police_violence`, or a running protest wave. UP never passed 41 in bot play (probe over 3 bots and 2 tiers), so "high" is set on the scale the game actually has.
- **Mobilization** (0..100) moves each cycle by `1.2 × (UP − 30) × organizers − 3`. Organizers = 1 + 0.6 × unions' tension + 0.5 × students' + 0.3 × church's (each /100). A price shock adds 3; police violence adds 6 × its strength.
- **Tipping points**, each announced once as a warning:
  - elite defections: the strength-weighted share of oligarchs, business, military, press, and regions with loyalty under 40, with low-trust partners at half weight by seat share (tips at 0.33);
  - economic paralysis: grows above 40 mobilization, faster with union tension; it costs `paralysis × 0.4` growth points a cycle (tips at 0.5);
  - army refusal: any refused order to fire.
- **The end.** The leader falls only when `mobilization/100 × eliteSplit × paralysis ≥ 0.08` and the order to clear the streets is refused. In Tipping, a cycle after its herald, every branch takes the orders-refused check (an earlier refusal counts as a precedent: legitimacy −10 for the check). A refusing share of branch Power of 0.5 or more brings down the government; 0.2 or less is a crackdown (approval −8, institutional trust −8, `police_violence`); in between is a civil war (as in the coup).
- **The player's answers.** A concession to the public ends it in reform. Dialogue (negotiate or persuade with the public or an organizer faction) takes 12 off. A called snap election takes 35% off, once. Repression is an internal-security mission into any region: while an uprising runs, the crowds are in every region, so it always takes the orders-refused check. Obeyed, it takes 40% off and plants `police_violence` (which feeds the next uprising). Refused, it adds 15 and sets the army tipping point.
- **Interaction:** a military coup plot that is recruiting makes Organizing → Mobilized likelier (+0.2), as section 15 asks.

**The leadership spill (`leadership_spill`).**

- **States.** Murmurs, Plotting, Challenge, then Survive, Replaced (ends the run, new cause `spill`), or PartySplits. The heralds are a whip count shift, plotting dinners, and cabinet resignations.
- **Trigger.** Approval below 35 and a challenger (new role pool `ownParty`: the highest power base in your party) above 55 power base, at 6%. Caucus trust below 45 (a new `caucus.trust` condition path), approval below 28 (a poll crash), or a scandal add to it. The quota ladder's spill threat now plants a request for it (`quotas.ladder.spillScenario`, checked by the linter).
- **Pledges.** The caucus is the party's seats without yours and the challenger's. Each cycle an undecided member pledges for the challenger at `0.04 + (50 − trust) × 0.004 + (powerBase − 50) × 0.002 + (35 − approval) × 0.004 − (loyalty − 50) × 0.002`, or for you by the mirror formula. Each is capped at 0.5 and halved in Murmurs. Pledges are secret.
- **What the player sees.** `view.crises.spill` gives ranges that always hold the true counts. The half-width is 20% of the caucus at observation 0, down to 2% at 4, and the centre is offset by a hash of the tick.
- **The vote.** It is held in Challenge a cycle after its herald. Challenge comes at 40% pledged, or 30% with a poll crash or a scandal. Pledges hold; each undecided member backs the challenger at `0.45 + (50 − trust) × 0.01 + (35 − approval) × 0.01`. More than half for the challenger ends the run. A beaten challenger whose pledges reach 30% of the caucus walks out with them (`splitParty` now takes a named leader and the seats that go first).
- **Counter-moves.**
  - Summon your own party: a pre-emptive confidence vote now, leaning 0.15 your way.
  - Reward, concede, or bribe your party: the 12% most venal uncommitted or pledged members switch to you.
  - Appoint or dismiss anyone: a reshuffle; each pledge goes at 25%.
  - Leak on the challenger: each pledge goes at 35%.
  - A snap election: each pledge goes at 50%, and the plot steps back to Murmurs.
  - Delay your party: buy time (Challenge → Plotting → Murmurs).
  - Reward, appoint, or concede to the challenger in Murmurs: shared power ends it.
  - Expel the challenger: they walk out with their followers if pledges reach 30%, else you survive.
- **Deferred:** "resign on terms" needs a Resign command the engine does not have; it waits for the client slice (7), with the uprising and spill panels.

**Telegraph.** RegimeChange and Replaced are marked irreversible. Both hooks resolve only a cycle or more after a warning herald, and a test holds each to it.

**State v13:** `politics.uprising` and `politics.spill`, with a v12 → v13 migration that sets both to null. New events: `UprisingTipped`, `StreetsCleared`, `SpillPledgesMoved`, `SpillVoteHeld`.

**Tests.** `civil-coups.test.ts` has 28 tests: mobilization by UP and organizers, dialogue and elections, reform, the elite split, paralysis and its cost, all four uprising endings (the regime falls only with refusal _and_ the split and strike), repression obeyed and refused through the engine, casting, pledges by approval and trust, fog that holds the truth and narrows, the three spill endings, every counter-move, the quota request, the trigger, the migration, and a save round trip.

**Balance** (`sim:balance --runs 40`, 223 s). Survival by tier, Observer / Statesman / Realpolitik / Day 50:

- Competent: 80 / 78 / 55 / 40% (unchanged from D-113).
- Oracle: 93 / 93 / 78 / 68% (unchanged).
- Random: 23 / 20 / 5 / 10% (was 25 / 23 / 5 / 10%; 2 runs lost to a spill).
- Habitual: 0% (2 runs lost to an uprising).

The new endings reach only weak play, as intended. In a probe of 20 seeds × 40 cycles, the uprising fired in 1 random and 3 habitual runs (endings: civil war, regime change); the spill fired in 2.

**Checks.** The gate tier passed: 65 files, 554 tests. 300 soak runs of 30 cycles had 0 failures and 0 replay mismatches.

## D-115 · M10 slice 4: the world AI

The world update loop of section 13 lives in `core/src/foreign/` and runs in Aftermath before the escalation ladder. Tunables are in the new `foreign/foreign.yaml`; nation templates gained `leader` (archetype weights), `goals`, and `blocs`.

**The nations.**

- `ForeignNationLite` became the SPEC `ForeignNation`; the old name stays as an alias. It gained:
  - a leader actor, of the new `foreign_leader` role;
  - goals, from archetype defaults plus template additions;
  - relations with every other nation;
  - intel networks;
  - a domestic status (stable, unrest, crisis, coup, civil war);
  - beliefs about the player (resolve, hostility, reliability);
  - grudges.
- The SPEC `dossierOnPlayer` is not stored a second time: it is `dossier.views['nation:<id>']` (M9), so there is one source of truth.
- **Foreign leaders are real actors with no domestic verbs.** The actor loop skips any role without a table. The generator draws them from a separate stream (`world.ai`), so the domestic cast of every seed is unchanged; they add 4 actors.
- **Starting relations** come from ideology distance, bloc ties, and a hegemon-versus-rival enmity (`foreign.setup`).
- **Valdoria's world:** Kestria (a rival and a commodity producer), Ostrel (a regional power that hedges), and Morvane (a small ally). You start in the Aurelian Concord's bloc with Morvane.

**The loop (sorted by NationId, forks of the `world` stream).**

1. **Economies.**
   - Global demand is now `100 + cycle`, an AR(1) business cycle (rho 0.85). It drives every nation's growth (trend + 2 × cycle/10 − status hit − sanctions) and **the player's exports too**: until now `globalDemand` was a constant 100.
   - Stability pulls toward each nation's own template baseline, plus growth and sanctions, with a 4% chance a cycle of a domestic upset (−10 to −30).
   - Statuses follow stability and growth. A coup replaces the leader (the old one goes into exile).
   - **World shocks** start the economy's own shocks through `startWorldShock`: a global recession when the three largest economies (yours included) all contract; a commodity swing when a producer (exposure ≥ 0.5) enters unrest, crisis, coup, or civil war. Each has a cooldown.
2. **The goal engine.** Each nation takes at most one action a cycle, chosen from 15 actions in content (`foreign.actions`). Utility is `Σ goal weight × serves × fit(target) × success − cost − covert × 0.3`, plus:

   - belief terms for actions aimed at the player (low resolve invites probes; perceived hostility invites hostility);
   - grudges, for hostile actions;
   - a repeat penalty (0.25 per repeat within 4 cycles);
   - war aversion (hostile acts lose 0.8 × (tension − 25)/20).

   The engine adds noise of up to 0.3 and picks the best option, which acts only at a utility of 0.2 or more.
   **Why war aversion:** in the first probe, Kestria probed the border nearly every cycle. Border tension passed 45, where skirmishes feed themselves and stop cooling, and every competent run ended at full war by cycle 11. Probes now stop under tension 38.

3. **Diplomatic events.** A bloc leader's sanctions call its members, who join at `0.3 + (trust in the leader − 50) × 0.01`. Ultimatums are an action with a warning template (`foreign_ultimatum`).
4. **Relations.** Grudges decay (×0.85); trust drifts toward 50 minus 4 per grudge point; nations with a common enemy warm to each other; beliefs drift back toward 50; foreign backing decays.
5. **Fog.** Covert acts are seen with chance `0.15 + observation × 0.12 + counterintelligence × 0.004`. Caught, they cost trust and expose the network. `NationActed` fires only when the act is seen, and `view.world.recent` lists only seen acts. Trust and tension in the view need observation 1.

**Contagion.**

- A neighbour's civil war: border tension +3 and unrest +1 a cycle, plus `refugee_flow`, which makes the refugee surge generator 4 times likelier.
- A neighbour's financial crisis: 3 points of demand drag.
- A coup in a regional ally (a small ally, a regional power, or a bloc partner): `regional_coup_precedent`, read by the CRI's new `precedent` weight (6 points at full strength).
- The CRI's foreign term, stubbed at 0 since slice 2, now reads `world.foreignBacking`, which the `back_plotter` action raises.

**The player's side (`foreignAfterVerb`, after every resolved verb).**

- **Folding:** a successful concession to a sanctioning nation lifts its sanctions, and every nation's view of your resolve drops 15.
- **Hostility:** a hostile verb (mission, pressure, deploy, bluff, feint) on a nation raises its view of your hostility, leaves a grudge, and raises every nation's view of your resolve by 3.
- **Bloc defection:** a successful negotiation with or concession to a nation the bloc leader distrusts (trust under 35), or a hostile verb aimed at the bloc. The leader's blocCohesion goal fits you for 2 cycles.
- **Sanctions on you** drag demand for your exports: `4 × (1 + 0.5 × (size − 1))` each, capped at 15. The economy subtracts `world.demandDrag` from global demand.

**Section 13 acceptance tests.**

- **Test 1:** seed 2 has world shocks in 100 cycles and no invalid state. All 10 of seeds 1 to 10 had a shock (the test asks for at least 6). New `validateState` checks: positive GDP; relations, beliefs, stability, and backing in range; real leaders and sanctioners.
- **Test 3:** the hegemon punished 100 of 100 defections within 2 cycles, and in 0 of 100 control runs (no defection) did it act against you. Over 300 runs the rival made 675 probes after a fold against 480 without one (+41%; the test asks for +15%).
- Tests 2 and 4 (defense pacts, ratification) belong to slice 5.

**State v14.** The v13 → v14 migration runs `seedWorldAI`, which fills whatever a nation or the world lacks: leaders, goals, relations, blocs, and the new world records.

**Fixed along the way.** The successor generator (D-097) and the cast generator could write `-0` into an ideology. Saves have no `-0`, so a round trip failed once the world took a path that reached a successor. Both now add `+ 0`; canonical hashes are unchanged.

**Checks.** The gate tier passed: 66 files, 574 tests. 300 soak runs of 30 cycles had 0 failures and 0 replay mismatches.

**Tests.** `foreign.test.ts` has 20 tests:

- setup, inert leaders, and the hegemon's enmity;
- test 1 on one seed and ten, a forced recession, and a commodity swing;
- test 3, both parts;
- folding, the sanctions drag, hostility and grudges, a defection against the bloc, and beliefs driving probes;
- refugees, the coup precedent raising the CRI (with the leader exiled), fog in the log and the view, and observation gating trust;
- an engine run and the migration.

`world.test.ts` now counts the domestic cast apart from the foreign leaders.

**Balance** (`sim:balance --runs 40`, 317 s). Survival by tier, Observer / Statesman / Realpolitik / Day 50:

- Competent: 90 / 80 / 53 / 40% (was 80 / 78 / 55 / 40%).
- Oracle: 98 / 95 / 68 / 68% (was 93 / 93 / 78 / 68%).
- Random: 30 / 28 / 10 / 3% (was 23 / 20 / 5 / 10%).
- Habitual: 0%.

Most moves are within 40-run noise. The fairness gate (Oracle 70%+ on Statesman) passes. The competent band gap is unchanged in kind and stays an M11 item (D-103).

## D-116 · M10 slice 5: diplomacy and treaties

The player's half of section 13: the diplomacy toolbox on `nation` targets and treaties as data. Tunables live in the new `diplomacy/diplomacy.yaml`. Nation templates gained `treaties` (in force at the start).

**One verb, many acts.**

- The toolbox is a single `diplomacy` verb with an `act` param, mirroring `mission`. There are 11 acts in content: open an embassy, recall the ambassador, share intelligence, espionage, tariffs, sanctions, lift sanctions, aid, proxy support, a show of force, and propose a treaty.
- Acts are cooperative, unilateral, or covert. A new `diplomacy` check kind takes its base from the act:
  - cooperative acts add `perTrust × (the nation's trust in you − 50)`;
  - a treaty proposal adds the template's base, its interest weights over the nation's goals, and an annex's sweetener, minus `perGap ×` the ideology distance between the nation and your leader.
- Below the template's `minTrust` the base is 1: they will not sign.
- Tiers: a partial success applies half the effect, and a treaty is signed without its annex. A covert act that fails quietly does nothing; only a critical failure is caught.
- **Why a default act:** the action wheel sends no params, and section 1A requires every legal verb-target pair to resolve. With no act named, the verb does `defaultAct` (`share_intel`, which needs nothing). Proposing treaties needs the war room UI (slice 7) to pass params.
- Acts carry `hostile` and `court` flags. `foreignAfterVerb` reads them as well as the slice 4 verb lists, so grudges and bloc defections work for diplomacy too: aiding the hegemon's rival is a defection.
- The player can sanction a nation: `SanctionRegime` gained `player`, and the world economy counts it like a nation sanctioner.
- `ForeignNation` gained `embassy` (true everywhere at the start). Opening one raises the observation floor to 1.

**Treaties.**

- The lite record became the SPEC `Treaty`, plus template, player, status, dates, the ratification bill, the vote, the annex and its secret, defense incidents, and breaches. Its clauses are `TreatyClause`: the coalition clause's test (a stored `ConditionAst`) and deadline, plus `breaksOn` (the acts that breach it when aimed at a party) and `trigger: attack`.
- Four templates, all with clauses:
  - trade pact: demand +2 a cycle for your exports, and a test that inflation stays under 15;
  - defense pact;
  - non-aggression: needs no ratification;
  - basing agreement: two thirds of all members to ratify.
- The SPEC's sanctionsRegime, debtRestructuring, and union kinds exist in the type and schema but have no templates: debt and unions need systems that come later.
- In force, each cycle a treaty applies its effects (trust and tension drift, trade dependence, partner growth, border cooling against outsiders, approval), tests the clauses that oblige you, and expires on time.
- A failing test is one breach per fall. Each breach costs every partner 12 trust and leaves a grudge; at 2 breaches the partner walks out and the treaty is broken.
- Trade demand is netted into `world.demandDrag`. To let that cycle's treaties and the AI's tariffs count together, the loop's order is now: economies, contagion, nation actions, treaties, demand drag, relations.

**Ratification (section 13 test 4).**

- A treaty that needs it becomes a bill (`Bill.treaty`), introduced at once, with the template's ideological position and public support. It goes through the ordinary stages; at Debate it votes under `billThreshold` (the treaty's own rule: `passage`, `amendment`, or an explicit rule).
- The tally is stored on the treaty. At the end of Resolution, `settleRatifications` brings enacted treaties into force (`TreatyRatified`). Killed ones are rejected (`TreatyRejected`, with the tally and threshold; the partner loses 8 trust), and their bill leaves the pipeline. A withdrawn bill rejects the treaty too.
- The test pins the bill's position far from every opposition party and checks a seed whose government has under two thirds of the seats. The treaty is rejected, and the event's tally equals the `VoteHeld` record's.
- **Why the pin:** in the first run, opposition parties close to a basing deal voted for it, and it passed, which is correct behaviour but not the test's subject.

**Secret annexes.** An annex (basing rights, arms deal, intel exchange) is an ordinary section 14 secret, so the M8 leak engine, pre-emption, and burial all apply unchanged:

- It is about you and the partner, and held by you and the partner's leader.
- Evidence and damage come from content.
- Each cycle, a nation outside the treaty that is hostile to you (hostility ≥ 55, or a rival or pariah) learns it with chance `0.01 + penetration × 0.004`, and then holds it like any leaker.

**Defense pacts (section 13 test 2).**

- An incident is an aggressor outside the treaty against a party: your escalation with it at `limitedWar` or above, or its tension with a party nation at 70 or above. The trigger fires once per incident (`PactTriggered`). The incident ends when the escalation drops below the line, or the tension falls 15 under it; a new attack is a new incident.
- Every other party gets an `Obligation`:
  - **Nations decide at once:** they honour with chance `0.6 + (trust in the victim − 50) × 0.01 + (their view of your reliability − 50) × 0.005` when you are the victim. Honouring raises their tension with the aggressor (+10) and logs a seen `pact_support` act; when you are the victim it also cools the border (−6), lifts approval (+1.5), and raises trust. Abandoning you costs approval, and every nation's view of your resolve.
  - **You have 2 cycles** to act against the aggressor with any `honouredBy` act. If you don't, the obligation is broken: the victim loses 20 trust and gains a grudge, every nation's view of your reliability drops 12, and the defense clause takes a breach.
- **Why Morvane and the Concord:** you start in their pact (template `treaties`), so pacts are live in every run: a war with Kestria calls on them, and Kestria pressing Morvane calls on you.
- The test sets limitedWar with Kestria and runs three cycles: exactly one trigger, and obligations for the Concord and Morvane only. Ending the incident and attacking again fires a second time. Tension of 90 on Morvane obliges you and the Concord. In 60 seeded trials, allies honoured more often at trust 90 than at trust 20.

**State v15.** The v14 → v15 migration fills `embassy`, `SanctionRegime.player`, `Bill.treaty`, and `world.obligations`. Lite treaties had no clauses and nothing ever wrote one, so it clears them and seeds the template's treaties. `validateState` checks that treaties name real nations, that a signed treaty's bill exists, that an in-force treaty has a date, and that obligations name real treaties. `view.world` gained `treaties` (your annexes included, since you know them) and `obligations`.

**Tests.** `diplomacy.test.ts` has 21 tests:

- the starting pact;
- param refusals through the engine;
- the odds terms;
- a proposal through the engine sending a ratification bill;
- test 4: rejection with the tally, a ratification that passes, a pact with no vote;
- test 2: once per incident, an attack on a partner (honoured and broken), honouring by trust;
- breaches by act and by test, expiry, the trade-demand effect;
- annex secrets learned by rivals, and a partial success dropping the annex;
- sanctions and lifting them, embassies, espionage and getting caught, hostility and defection;
- the migration.

The v8 migration test now clears treaties along with nations, as a real v8 save would.

**Checks.** The gate tier passed: 67 files, 595 tests. 300 soak runs of 30 cycles had 0 failures and 0 replay mismatches.

**Balance** (`sim:balance --runs 40`, 189 s). Survival by tier, Observer / Statesman / Realpolitik / Day 50:

- Competent: 90 / 80 / 53 / 38% (was 90 / 80 / 53 / 40%).
- Oracle: 98 / 95 / 73 / 63%.
- Random: 23 / 20 / 10 / 8%.
- Habitual: 0%.

The bots never propose treaties, so these runs measure only the starting pact and the new loop order. The fairness gate passes, and the competent band gap stays an M11 item (D-103).

**Later.** Nations do not propose treaties to you yet, and alliance cost-of-support and client status are not modelled. Summits (slice 6) are where offers and counter-offers belong.

## D-117 · M10 slice 6a: summits and crisis diplomacy; slice 6 split in three

**The split.** D-104's slice 6 has three parts of very different shape. The politics engine models one lower chamber and no separate president, so the presidential and semi-presidential presets need real procedure work (a second chamber's vote, filibuster and cloture, impeachment, cohabitation). It is split like slice 3:

- **6a (this decision):** summits and crisis diplomacy.
- **6b:** the three constitution presets and the procedure they need.
- **6c:** the remaining section 15 scenarios.

**Summits mirror `NegotiationSession` but have their own AI.**

- A `Summit` (in `world.summits`) carries the session's shape: issues, positions, round and maxRounds, leverage, pressure, a log, and a status. Its moves are the section 13 list: Offer, Package, Concede, Threat, Bluff, plus Accept (adopt their counter) and WalkAway.
- **Why not the coalition AI itself:** it rests on Banzhaf power, red lines, portfolios, and party credibility, none of which a nation has. A summit reuses the move vocabulary and the check machinery, including M9 adaptation and the `CheckResolved` event; the counterpart's evaluation is a small nation AI.
- **Issues:** positions are 0..1 (yes/no issues are 0 or 1). Each issue has a content ideal and weight, and the nation's goals move the ideal. The issues are trade terms, the border, basing rights, a joint statement, and their sanctions (only while they sanction you); basing is offered only while no basing agreement with them is live.
- **Acceptance:** the nation's utility is the weighted closeness of the table to its ideals. It accepts when that reaches `R = 0.75 − 0.004 (trust − 50) + 0.003 (hostility − 50) − 0.15 L − believed threats and bluffs − clock`.
- **Your leverage L** (−1..1, fixed at the opening) sums four terms: military balance from the section 12 Power model (0.4), their trade dependence on you (0.3), a defense pact with a nation stronger than them (0.2), and your majority margin at home (0.3; a thin one counts against you).
- **Otherwise they counter:** their ask on the issue that matters most to them moves 0.35 of the way toward their ideal. They walk away after 3 rounds without a better table, or at the last round.
- **Why base 0.75:** at 0.62 a regional power accepted the player's greediest table on the first move.
- **Concessions:** a leader whose majority margin is under 3% of the seats cannot concede ("a leader with a weak coalition cannot concede").
- **Threats and bluffs:** a threat is a seeded check (base 45) that lowers their reservation by 0.08 when believed; failed, it costs trust and tension and raises their view of your hostility. A bluff (base 50) lowers it by 0.05; called, every nation's view of your resolve drops 6.
- **Agreed:** a photo-op (+1.5 approval), plus each issue's effects scaled by its position. Trade terms bring export demand for 8 cycles; the border lowers border tension; basing signs a basing agreement, which then goes to ratification (D-116); their sanctions are lifted; a joint statement brings approval.
- **Failed or walked out of:** −4 trust, +3 tension.
- Summits are opened by a new `summit` diplomacy act, and moves are a `SummitMove` command in the Negotiation phase, like coalition moves. An ordinary summit lapses after 2 cycles. The view shows the table, their counter, rounds, the deadline, and your leverage to a tenth; their ideals and reservation stay hidden.

**Crisis diplomacy.**

- When your escalation with a nation reaches `skirmish`, a crisis summit (border and a joint statement, 3 rounds) opens by itself, once per crisis. `world.crisisLatch` holds it until the escalation eases below the rung.
- **Threats** come on the table only from round 2: harsher options unlock as it goes.
- **Each failed round** raises border tension by 4 and their tension with you by 4, the harsher options for both sides. The clock lowers their reservation by 0.04 a round.
- **Left unanswered for 2 cycles, or failed**, the crisis hardens: border tension +8.
- The client has no summit screen until the war room (slice 7). In the 40-run balance and the 300-run soak no bot run reached skirmish since slice 4's war aversion (D-115), so no crisis summit opened. Before the war room ships, a lapsed crisis is a cost the player cannot yet answer; the war room must surface `SummitOpened` and `SummitMove`.

**State v16.** The v15 → v16 migration adds `world.summits` and `world.crisisLatch`. `validateState` checks that a summit names a real nation, stays within its rounds, and keeps its positions in 0..1.

**Tests.** `summit.test.ts` has 16 tests:

- opening by the verb, one at a time;
- sanctions on the table only while they sanction you;
- accept versus counter, accepting a counter;
- leverage lowering the reservation;
- every summit ending within its rounds over 20 seeds of mixed moves;
- the thin-majority rule;
- threats lowering the reservation or costing trust;
- an agreement cooling the border, lifting sanctions, and giving a photo-op;
- bases signing a basing agreement for ratification, and walking out costing trust;
- crisis summits: opening once per crisis, threats arriving late, failed rounds escalating, lapsing at the deadline;
- the command through the engine, with no ideals in the view;
- the migration.

**Checks.**

- The gate tier passed: 68 files, 611 tests. 300 soak runs had 0 failures and 0 replay mismatches.
- **Balance** (40 runs): unchanged from D-116 to the run. Competent 90 / 80 / 53 / 38%; Oracle 98 / 95 / 73 / 63%.

## D-118 · M10 slice 6b: the last three constitution presets and the procedure they need

Section 8 lists six presets; three existed (Westminster-style, Rhine-style, parliamentary republic, the Valdoria default). This slice adds the other three as content. A preset is chosen by `NewGameSetup.constitutionId` (and now `sim:soak --constitution <id>`); Valdoria's default is unchanged, so default runs only move through the content hash.

**Levant-style** (`levant_style`): one chamber of 120 (the Majlis), largest remainder at a 1.5% threshold, a simple no-confidence majority, the government falls into new talks, and a failed confidence vote calls the election by itself. New constitution field `fragmentation.extraParties` (default 0) seats that many more parties from the template's pool, up to all of it: Levant-style takes 2, so Valdoria fields its whole pool of 6–7 instead of 5. The pool caps it; a template that wants more micro-parties needs a bigger pool.

**Presidential-republic** (`presidential_republic`): a house of 300 (FPTP, strategic voting 0.4) and a senate of 100 (largest remainder). You are the directly elected president:

- your party governs alone, whatever the chambers hold (divided government); there is no confidence vote (lint now refuses a presidential regime with one), and confidence motions never topple anything without a confidence rule;
- the presidential run-off falls with the house election (both 16 cycles); losing it ends the run (cause `removed`);
- you hold the veto, and a presidential regime never vetoes its own bills; overrides need two thirds of all members in both chambers;
- the senate has a filibuster, broken by cloture at three fifths of all senators;
- executive orders replace decrees: law at once for 4 cycles, slide 2, trust 1 (a decree costs 5 and 3), still reviewed by the courts. They apply only when emergency powers are off and the head of state holds `decree`;
- impeachment is enabled: the house initiates, the senate tries, two thirds of all senators convict.

**Semi-presidential** (`semi_presidential`): an assembly of 300 (FPTP), a senate of 150 (D'Hondt at 5%), confidence by simple majority. You are the prime minister. An elected president (a party's candidate, 20-cycle term, so its run-off drifts against the assembly's 16) holds the veto (overridden by an absolute majority of both chambers), the decree, and the dissolution. **Cohabitation** is when the president's party sits outside your government:

- the president vetoes bills more than 30 from its party (50 otherwise);
- it keeps the decree from you;
- with your approval under 40 it warns, then dissolves the assembly a cycle later if approval is still under 40 (a snap election). A recovery inside the warning stays its hand. The warning is the tripwire.

**The second chamber.** No legislators are seated in it (the section 22 scale limit); `legislature.upper` keeps its seats by party, allocated at every election from the national vote under the chamber's own rule (district, ranked, and college rules fall back to largest remainder, since the upper chamber has no districts). It votes by party bloc:

- government parties whip yes;
- the others vote free: yes when within `upper.freeDistance` (30) of the bill;
- each member holds the line with `upper.lineHold` (0.92), one draw per seat from the `votes` stream, forked by the vote.

The `VoteChamber2` stage is live. Under a filibuster rule a bill short of cloture waits a cycle (`Filibustered`) and dies after `filibusterCycles` (2) waits. A treaty's ratification records the upper vote when it fails there. Overrides now need every chamber, so section 8 test 3 holds at the engine level as well as in the 30-case table. A party merger carries its upper seats and the presidency. A split-off party has no upper seats until the next election.

Free distance was set by a probe: at 40 no upper vote failed in 24 runs; at 30 the senate filibustered 21–26 bills per 12 runs without changing who survived.

**The presidency.** `politics.presidency` (party, next election, last run-off, a pending dissolution, filibustered bills) exists only where the head of state is directly elected outside a parliamentary regime.

- The run-off takes the top two by vote share. Every other party's voters go to the nearer finalist (`transfer` 0.7; the rest stay home).
- The sitting president's party gets `incumbency` 4 points. Without it a competent president lost re-election in 5 of 12 runs, mostly coin-flip run-offs against the second party; with it, 3 of 12.
- The first presidential term counts from cycle 0, like the chambers', so equal terms fall together.
- Between legislative elections the run-off reads a fresh national vote from a fork of the `elections` stream. `holdElection` holds the legislative election unless only the presidency is due.
- **Not modelled:** presidential term limits. `headOfState.termLimit` is data only, and `termLimit` stays a cause the engine does not yet raise.

**Impeachment** applies only outside parliamentary regimes, where the confidence vote does that job.

- **Tabling.** The opposition tables it when your party lacks a majority in the house and either your approval is under 32 or a `scandal:<you>` flag is at least 0.5. Its cooldown is 8 cycles, and the vote comes a cycle later (the warning).
- **The house vote** is the whip's: your side whips no, the rest yes.
- **The trial** follows a cycle later, the next tripwire. A senate tries by party blocs: opposition members cross to you with 0.05 + approval/100 × 0.4. A court convicts with 0.2 + scandal × 0.5.
- **A conviction** ends the run with the new cause `impeached`.

**State v17.** The v16 → v17 migration adds `legislature.upper` (null), `politics.presidency` (null), and `constitution.fragmentation` ({extraParties: 0}). `validateState` checks:

- the upper chamber agrees with the constitution;
- its seats sum to its size, name real parties, and its majority is in sync;
- the president's party is real.

The view shows the upper seats, the presidency (with cohabitation and a pending dissolution, both public), and the filibustered bills. New events: `UpperVoteHeld`, `Filibustered`, `ImpeachmentVoted`, `PresidentialElectionHeld`, `DissolutionWarned`, `AssemblyDissolved`. The client shows none of them yet; the chamber screen should grow a senate and a presidency panel with the war room (slice 7).

**Lint.** New checks:

- the lower chamber comes first, with at most one upper chamber;
- a filibuster needs cloture and an upper chamber;
- impeachment names real chambers;
- a presidential regime has no confidence vote.

**Tests.** `constitutions.test.ts`, 24 tests:

- the presets generate valid worlds, and the default has no upper chamber or presidency;
- a filibuster holds a bill, then kills it; cloture then a party-bloc vote;
- an override fails in the second chamber;
- impeachment: tabling, no impeachment under parliamentary regimes, no confidence votes under presidential ones, senate and court trials, initiation through to conviction ending the run;
- the run-off: transfers and incumbency; a lost presidential run-off ends the run; a dual executive's run-off only changes the president;
- cohabitation: veto, decree, warning then dissolution, and recovery;
- executive orders; mergers; the migration;
- whole random-bot cycles per preset;
- the linter.

**Checks.**

- The gate tier passed: 69 files, 635 tests.
- **Soak:** 300 default runs over 30 cycles, and 100 runs of 40 cycles per new preset, all with 0 failures and 0 replay mismatches.
- **Balance** (40 runs, default constitution): unchanged from D-117 to the run. Competent 90 / 80 / 53 / 38%; Random 23 / 20 / 10 / 8%; Habitual 0; Oracle 98 / 95 / 73 / 63%.
- **Presets** (a 12-seed probe, 40 cycles; not tuned against the section 17 bands, which are measured on the default):
  - Competent survival: Levant 10 of 12, Presidential 8, Semi-presidential 7.
  - Presidential losses come from run-offs and one impeachment. Semi-presidential losses come from FPTP swings and a cohabiting president's dissolution.

## D-119 · Main menu, prologue, How to Play, and run saves

The user asked for a main menu before the game, a prologue, a guide to how to play, and save and load. Built in the client only; core and the engine hash are untouched (the new strings change the content hash).

- **Flow:** the game opens on a main menu (Continue, New game, Load game, How to play, Prologue, Settings, Quit to desktop). New game goes to the tier screen (now with Back), then the prologue (skippable, arrow keys and Esc work), then the run. Esc on the bare map, or the new Menu button in the ribbon, opens a pause menu (Resume, Save, Load, How to play, Settings, Exit to main menu with a confirm). After a Post-Mortem the player returns to the tier screen as before.
- **Prologue:** six short pages of mood, no mechanics and no numbers (section 1A). Day 50 gets its own first page, since that run starts in term 3. It shows on every new run and can be skipped; the menu can replay it.
- **How to Play explains the interface, never the hidden systems** (section 1A outranks other guidance on what to tell the player). Ten pages: the Brief Guide text as page one (it no longer pops up on first launch), the turn (reusing the `phase.*.now` lines), the map and action wheel, the hand of cards, what you spend ("how you earn them back is yours to find out"), the rooms, what you know, when it ends, saving, and keys.
- **Saves (`saves.ts`):** six manual slots and rotating autosaves through the `StorageAdapter`. The payload is core's canonical `serializeSave` text, gzipped with the platform `CompressionStream` and base64-encoded (about 33 KB at the start of a run; 283 KB raw, 40 KB gzipped at tick 40). The payload is written and read back before the index is updated, so a full store fails loudly and never leaves a dangling entry (the key-value stand-in for section 19's temp-file-and-rename). New versioned keys: `mandate.saves.index.v1`, `mandate.saves.data.<id>`.
- **Tier policy (section 17), read from `view.difficulty.savePolicy`:** Observer and Statesman may save manually at any time, and keep an autosave checkpoint at the start of every term plus one when the run begins. Realpolitik autosaves every phase, with no manual saves. Day 50 keeps one autosave, no manual saves, and its saves are deleted when the run ends, so a lost run cannot be reloaded. At most three autosaves are kept overall (section 19). Reading "checkpoint each term" as "manual saves allowed plus a term checkpoint" follows section 17's anti-save-scum note, which disables manual saves only on Realpolitik and Day 50.
- **Loading:** `GameSession.fromSave` runs `deserializeSave` with the content bundle, so old saves migrate. A save from a different content build warns in dev and is refused in release, as section 19 says; the menu shows a plain sentence instead of the raw error. The client may not import `validateState` (lint rule, section 3), so a load is checked by building the fogged view once.
- **Quit to desktop** needs `core:window:allow-close`, added to the capability beside `core:default` (the only new permission). The button shows only inside the Tauri shell.
- **Layout:** the new screens live in `menu.tsx` and `menu.css` (loaded after `style.css`, so other sessions' edits there never collide). They size from the window, not `vh`, because the interface-size setting zooms the root and zoomed `vh` overshoots. The old new-game screen had the same bug at 200% and shares the fix. Checked in Edge at 100% and 200%: menu, guide, new game, prologue, game, pause, save, exit, Continue, and load back to the saved phase.
- **Tests:** `packages/client/test/saves.test.ts` (10): tier policy, slots, overwrite, autosave rotation and the Day 50 single save, a dropped write, an unreadable index, gzip round trip, and a save, load, and play-on that matches the original run byte for byte.

## D-120 · M10 slice 6c: the remaining section 15 scenarios

D-119 is the Design session's (main menu and saves). This slice adds the six section 15 scenarios D-104 left: shadow cabinet, foreign asset, oligarch media capture, regional separatism, border crisis, and constitutional crisis. All twelve section 15 rows now exist as content. Each new scenario is content on the M6 framework (no code hook of its own). The framework gains three generic pieces.

**Framework.**

- **Roles** can be a `region`, a foreign `nation`, or a press `outlet`, picked by a number:

  - regions by their own fields;
  - nations by `border` (border tension), `tension` or `trust` toward you, or `hostility` (what they believe of you);
  - outlets by their fields.

  A new actor source, `domestic`, excludes the inert foreign leaders.

- **Outs.** A region role is hit by a verb on the region or on its governor; a nation role by a verb on the nation.
- **Condition paths:**
  - `region.<id>.<field>`;
  - `nation.<id>.border | escalation | tension | trust | hostility`, where `escalation` is the ladder's rank, 0 to 4;
  - `outlet.<id>.<field>`;
  - `courts.<field>`.
- **The `entity` effect** (`{ ref, field, delta }`) moves a number on a role's entity, the courts, or the player:

  - region: separatism, unrest;
  - nation: border tension, tension, trust;
  - outlet: independence, credibility (0..1);
  - actor: ambition, loyalty, foreignInfluence;
  - courts: independence, packed;
  - player: slide.

  Percent fields clamp to 0..100. Lint checks the field against the role's kind.

- **`court_struck`.** A court that strikes a law (or a decree) plants the visible `court_struck` flag (strength 0.6, half-life 6; `law.review.struckFlag`).
- **New readers.** The flags the new scenarios plant all have readers:
  - `secession` and `autocracy` raise the military coup's odds of moving to PlotForming;
  - `autocracy` raises the mass uprising's trigger;
  - `deputy_power`, `long_con`, and `autonomy` feed back into their own scenarios' triggers.
- **New game-over cause:** `usurped`.

**The scenarios** (states → endings; outs in brackets).

- **Shadow cabinet** (catastrophic).
  - **Trigger:** the most ambitious cabinet member is over 70 ambition, and approval is under 42 or your health under 60.
  - **States:** Ambition (the deputy's media appearances) → Parallel (parallel briefings) → Usurpation, which ends the run.
  - **Outs** [delegate → power-sharing; appoint or reward → loyal; isolate or dismiss → isolated; leak or investigate → exposed].
  - **Not modelled:** health and burnout never change in play, so the health term only matters once something moves them.
- **Foreign asset.**
  - **Trigger:** the domestic actor with the most foreign influence (over 25) and the nation most hostile to you (over 50).
  - **States:** Planted (odd advice) → Active (financial anomalies, a leaked contact; their tension with you +3) → Scandal, or Hidden. Hidden is the long con: it pays out for the patron and makes the next asset likelier.
  - **Outs** [audit, investigate, or arrest → expelled, patron tension +8; counterintel, persuade, or bribe → turned].
- **Oligarch media capture.**
  - **Trigger:** the least independent outlet (under 0.4), with a slump or low institutional trust.
  - **States:** OwnershipChange (new owners; tone shifts) → Captured (independence −0.15, credibility −0.05).
  - **Outs on `institution:press`** [audit or investigate → reform, independence +0.2; reward → contested, budget cost; leak → scandal, outlet credibility −0.2].
- **Regional separatism** (catastrophic).
  - **Trigger:** the most separatist region, over 10 separatism and over 30 unrest.
  - **States:** Grievance (governor rhetoric) → Surge (a regional party; separatism +10) → Referendum → Secession, which needs separatism over 40. Repression can lead to CivilConflict.
  - **Outs** [concede or negotiate → autonomy, separatism −15; reward → fiscal deal; arrest or mission → repression, unrest +15 and separatism +10].
  - **Secession and civil conflict do not end the run.** They are stability, approval, and growth shocks, plus flags the barracks read.
- **Border crisis** (catastrophic).
  - **Trigger:** the most tense border, over 35 and below limited war.
  - **States:** Notes → Brink (troop movements; border +8) → LimitedWar (border +25) → WiderWar (border +25), or Standoff, Deescalation, Ceasefire. The war states raise border tension onto the escalation ladder, so the section 12 machinery (war weariness, casualties, costs, the crisis summit of D-117) takes over.
  - **Outs** [diplomacy, negotiate, or concede → de-escalation or ceasefire; deploy or mission → standoff].
- **Constitutional crisis** (catastrophic).
  - **Trigger:** `court_struck`, likelier with slide over 20 or approval over 55.
  - **States:** Ruling (court leaks) → Defiance (an army statement) → Erosion or Autocracy. Packing and Referendum branch off.
  - **Outs** [concede on the courts → rule of law; appoint or pressure the courts → packing: independence −20, packed, slide +5; declare → a referendum won only with approval of 45 or more].
  - **Autocracy** (courts −30, slide +20, trust −15) does not end the run.

**Tuning.** The first probe (30 seeds, 40 cycles) had media capture in 24 to 28 runs and separatism in none: regional unrest tops out near 40 in bot play. Media capture now needs a slump or low trust, at a lower base. Separatism fires from unrest 30. After tuning, in 30 seeds per bot:

| Bot       | Shadow cabinet | Foreign asset | Media capture | Separatism | Border crisis | Constitutional crisis |
| --------- | -------------- | ------------- | ------------- | ---------- | ------------- | --------------------- |
| Random    | 6              | 9             | 5             | 6          | 3             | 10                    |
| Competent | 0              | 0             | 4             | 8          | 3             | 0                     |

- Random runs ended `usurped` twice.
- Competent survival was unchanged (27 of 30).
- The 2,000-run "every scenario fires" check is slice 7's gate.

**Not done.**

- No state version bump: the scenario framework's state shape did not change.
- The client shows the new scenarios through the existing scenario, event, and post-mortem paths only; the war room (slice 7) is where a border crisis should surface.

**Tests.** `section15-scenarios.test.ts`, 20 tests:

- role casting for regions, nations, outlets, and domestic actors;
- the new condition paths;
- the entity effect on every kind, with clamps;
- the struck-law flag;
- the lint field check;
- each scenario's main outs and endings (usurpation ending the run, power-sharing, expulsion, the long con, reform and capture, autonomy and repression, secession, de-escalation and a limited war on the ladder, packing and obeying the court);
- the telegraph rule for the four catastrophic ones over 60 rigged seeds each.

**Shared checkout.** The Design session had uncommitted `strings/en.yaml` edits. Goldens, replays, gates, soak, and balance ran against a scratch copy of the content with HEAD's strings plus this slice's (content hash 57ca805d76fc190c), and only this slice's string lines were staged.

**Checks.**

- The gate tier passed: 71 files, 665 tests.
- **Soak:** 300 random runs over 30 cycles and 300 competent runs over 40, all with 0 failures and 0 replay mismatches.
- **Performance:** 20.1 against 19.9 ms per cycle, with and without the six scenarios: random bot, 6 seeds, bot and view included, within noise.
- **Balance** (40 runs):

  | Bot       | Before             | After              |
  | --------- | ------------------ | ------------------ |
  | Competent | 90 / 80 / 53 / 38% | 85 / 75 / 48 / 38% |
  | Random    | 23 / 20 / 10 / 8%  | 20 / 13 / 8 / 3%   |
  | Habitual  | 0                  | 0                  |
  | Oracle    | 98 / 95 / 73 / 63% | 95 / 90 / 70 / 65% |

  Every move is toward the section 17 bands. The new cause `usurped` ends 1 of 160 Competent runs, 11 of 160 Random, and 18 of 160 Habitual: a deputy fills the gap a weak leader leaves. Bots never take the outs on purpose, so it is a cost of weakness the player can answer.

## D-121 · Save compatibility across content patches: strings leave the save hash, release warns instead of refusing

**Decided by the user (2026-12-17), after a council review of `CLAUDE.md` and `docs/PRODUCTION.md`. Not built yet.** This changes section 19's rule that a release build refuses a save from a different content build "unless a migration exists".

**Problem.**

- `session.ts` sets `strictContent: import.meta.env.PROD`, and `core/src/save` throws on a content-hash mismatch. Dev builds only warn, so agents never see it.
- The hash covers the whole compiled bundle (`hash64Hex(canonicalJson(bundle))`), `strings/en.yaml` included.
- M11 is mostly YAML tuning, typo fixes, and later translations. Under the current rule, each of those builds would refuse every save from the build before it, testers' saves included.

**Decision.**

1. **Two hashes.**
   - The **rules hash** covers everything in the bundle except strings. It is the content identity for saves and replays.
   - Strings and locale files get their own hash. It is recorded for diagnostics only and never blocks a load.
2. **Release warns on a rules-hash mismatch instead of refusing.**
   - The load runs the state migration chain as today, then the same fogged-view check D-119 uses.
   - If the save passes, it loads and the menu says once, in plain words, that it came from an earlier version.
   - If it fails, the save is refused with the plain sentence D-119 already shows. It is never a crash, and the save is never deleted.
   - A save from a newer state version is still refused.
3. **No removals after the first outside playtest.** Content patches may add and retune, but must not remove or rename an id that a state can hold (verbs, flags, clauses, scenarios, actors, nations). Deprecate the id instead: keep it loadable and stop it spawning. Removing one needs a content migration in `core/src/save`, tested with a fixture save that holds it.
4. **Replays stay exact.** A replay checks the rules hash, so string-only edits no longer stale the goldens. A replay from an older rules hash cannot reproduce. Tester repros therefore need the content archived per build ID (`docs/PRODUCTION.md`, "Reproducible tester bugs").

**When it is built (before any outside playtest, at the latest as M11's first slice with the TauriFs storage work):**

- Update section 19's wording in a note here, not in `DESIGN.md`.
- Drop "UI strings too" from the goldens line in `CLAUDE.md`.
- Mark the "Save compatibility policy" row in `docs/PRODUCTION.md` as Done.
- Test each part:
  - a string edit leaves the rules hash unchanged;
  - a retuned number loads with the warning;
  - a save holding a deprecated id still loads;
  - a newer state version is refused.

## D-122 · M10 slice 7: the World room, senate and presidency panels, Resign, scenario coverage

**Context.** Slice 7 of the M10 plan (D-104): the client surfaces for sections 12 and 13 (the war room, summits, missions), the second chamber and presidency from D-118, a way to step down, and the gate that every section 15 scenario fires in 2,000 soak runs.

**Decision.**

- **Resign.** A new `Resign` command, legal in any phase, ends the run through `enterGameOver` with the cause `resigned` ("resign on terms", section 15). The Situation screen asks once before sending it. No bot sends it.
- **Military view.** The view gains `military` (`engine/view-military.ts`): branches (size, quality, readiness, equipment, morale, station), the budget share, doctrine, service, coup-proofing levels and purge scars, every neighbour's border tension and escalation rung with cycles at war, recent casualties, the last 8 operations, living commanders, and procurement on order. Officers' discontent, politicization, and the CRI are left out on purpose: section 12 has a plot show through warnings, not a meter. No state change, so no version bump.
- **The World room** (sixth room, key 6; `client/src/warroom.tsx`), three scenes:
  - **War room:** a board of the neighbours (distance as the ring, trust as the number and the fill, "?" where trust is fogged, border tension as the line's weight, the rung as its dash pattern and label, a pin for rumours about the nation or its leader numbered by spread). This is the section 13 world map, kept abstract (no geography). Beside it: the diplomacy desk (every act from content, a treaty template and an optional secret annex when proposing), summit tables played move by move (offer or concede per issue, a package, threat, bluff, accept, walk away, with the log), treaties with their status and votes, pact obligations with their deadline, and the world's recent visible actions.
  - **Military:** forces, borders, coup-proofing, operations, and a mission order form (where, which mission fits it, which branch, which commander; blank branch or commander lets the engine choose).
  - **Situation:** the uprising, a leadership spill (pledge ranges), impeachment motions, and Resign.
- **Parliament** gains the second chamber (seats by party, the government's share against the majority, filibustered bills) and the presidency (party, cohabitation, a dissolution warning, the next election, the last run-off), shown only when the constitution has them.
- **Quiet-phase skip fix (bug).** D-109's skip never counted an open summit, so Negotiation was always skipped and summits lapsed without the player ever getting a move. An open summit now stops Negotiation (`quiet.ts`, regression test in `quiet.test.ts`).
- **Scenario coverage.** `sim:soak --coverage` counts the runs that start each scenario and fails when one never fires. The first 2,000-run check found two that could not fire: `bank_run` (bank fragility above 60 and a yield above 7; 20-cycle runs peak near 41 fragility) and `mass_protest_wave` (unrest above 65; runs peak near 45). Both were retuned to the reachable range: bank run above 36 fragility and a 6.5 yield (base 0.15), with its stages scaled (contained below 30, run above 34, contained from the run below 32); protest wave above 38 unrest, dispersing below 28 (below 30 from the wave), wave above 34.
- **Debt identity fix (bug).** With bank runs firing, the Bailout outcome's `econ.debtToGdp +10` broke the invariant debt/GDP = debt / GDP x 100, because it wrote the derived ratio. `applyMetric` on `econ.debtToGdp` now moves the debt stock and recomputes the ratio (regression test in `world-room.test.ts`).
- **Room dock.** The rooms grid sizes to the number of rooms instead of a fixed five columns.

**Gate.** Section 12 acceptance tests 1 to 4 (`coup.test.ts`, `military.test.ts`, `institution.test.ts`) and section 13 tests 1 to 4 (`foreign.test.ts`, `diplomacy.test.ts`) pass in the gate tier. Scenario coverage over 2,000 random-bot runs of 20 cycles: 0 failures, 0 replay mismatches, every scenario started at least once (bank run 78, protest wave 46, uprising 3, leadership spill 13, populist outsider 14; the rest 96 to 351).

**Performance.** No new per-cycle engine work. The view's military section costs 0.009 ms against 1.40 ms for the whole view (seed 42, mean of 3,000 calls).

**Accessibility and text.** Every new string is in `en.yaml` with parameters. The board's nodes are focusable buttons with a spoken summary; the rung shows as a label and a pattern, trust as a number, so colour is never the only signal.

**Consequences.** Every section 12 and 13 system now has a client surface. The client still always starts on the default constitution; a constitution picker for new games is a Design-session item. Content hash `b00315016f7154a3`; replays unchanged (seed 1 `9819d8c85c25d56e`, seed 2 `c593bb1fb7ec07f2`).

**Release check.** `pnpm desktop:build` builds the installer; the World room checked in Edge (Playwright `msedge`) against the release bundle at 100% and 200% zoom. Army sizes are grouped in English, whatever the machine locale.

**Tests.** `world-room.test.ts` (6), `quiet.test.ts` (+1). Gate tier: 72 files, 672 tests.

## D-123 · Alpha gate review: five systems without a client surface, closed

**Context.** The Alpha checklist (`docs/PRODUCTION.md`, end of M10) asks that every system has a client surface. An audit compared every `Command` the engine accepts and every `FoggedView` section with what the client sends and reads. Five gaps: the agenda focus (`SetAgenda`, the Agenda phase's main act in section 4 and one of the two ways to attend a faction's tension meter in section 17), expelling a member of your party (`Expel`, section 9, also a counter in a leadership spill), the favor ledger (`view.favors`, the desk's ledger in section 18), visible flags (`view.visibleFlags`, section 15), and the new-game screen's constitution preset and seed (section 18 lists "Seed input, template, constitution preset, tier, adaptation dial"; only the tier was there, so the D-118 presets and the D-122 senate and presidency panels could not be reached in play). `view.coalition` is unused but superseded by `coalitionDetail`, so it is not a gap.

**Decision.**

- **Agenda focus** in the target drawer (`client/src/ledger.tsx`, `AgendaToggle`): for a faction or another party, "On this cycle's agenda" with its attention cost and a toggle. It sends the whole list (`SetAgenda` replaces it), so taking one off refunds its attention. Outside the Agenda phase it shows the rule and stays disabled.
- **Expel** in the drawer of a member of your own party (`ExpelButton`), with one confirmation; legal in Agenda and Negotiation, as the engine rules.
- **Favor ledger** in the People scene (`FavorLedger`): who owes whom, the weight, and when it falls due.
- **What is in the air** in the Notebook (`FlagsInPlay`): visible flags by strength, each read as its kind, the act it names (a verb's label where there is one), and who it is about. Ids the view cannot name are title-cased, never shown raw.
- **New game:** a constitution choice (the nation's own preset first, then the other five) and an optional world seed (a whole number, blank for a new world). Adaptation stays tied to tier, as the section 17 table sets it. `RunChoice` and `RunOptions` carry `constitution` and `seed` through to `engine.init`.

**Alpha checklist.** Item 1 (sections 12 and 13 acceptance tests; every scenario fires in 2,000 soaks) passed in D-122. Item 2 (every system has a client surface) passes with this entry. Item 4 (save compatibility policy) was decided in D-121. Item 3, a full term played by the user in a release .exe, is the user's to do; M10 closes on it.

**Files shared with the Design session.** `newgame.tsx`, `session.ts`, `main.tsx`, and `en.yaml` carry that session's uncommitted edits, so this commit holds HEAD plus only these changes; the working copies carry both.

**Tests.** `ledger.test.ts` (3). Gate tier: 73 files, 675 tests.

## D-124 · M11 plan (content, balance, art, audio, polish), and slice 1: the performance bench

**Context.** M10 is feature complete (D-122, D-123); alpha closes on the user's release-.exe playtest. M11 (section 21) brings content to the v1 inventory (section 19), tunes balance, replaces placeholder art, adds adaptive audio, and runs the accessibility, localization, and performance passes. Its gate: a clean content linter, soak and balance sign-off per tier, the accessibility checklist, and deliberate visual baselines. `docs/PRODUCTION.md` lists the beta checklist and orders the first production slices.

**Plan.** Slices, in order; infrastructure that every later slice leans on comes first, and client storage work waits for the main-menu session's uncommitted save code to land.

1. **Performance bench** (this entry): `pnpm bench` and a CI step.
2. **Coverage config** with the spec's floors (section 20: `core` lines 85%, branches 75%).
3. **Pseudo-locale** run: accented, ~35% longer strings, checked for clipping.
4. **Content inventory** against the section 19 v1 table: a report from the linter, then content slices to close the gaps.
5. **`ScenarioPack`** content type (Y12, assigned to M11 by section 21).
6. **Balance sign-off** per tier from `sim:balance`.
7. **Storage, crash handling, Run Report** (`TauriFs`, temp-then-rename, crash bundle, local log), together with the Design session, which owns the client save code.
8. **Accessibility pass** and visual baselines; audio; art through the asset manifest (with the art session).

**Slice 1 decision.** `pnpm bench` (`cli/src/bin/bench.ts`) loads content and builds the engine before timing, then plays seeded runs with a bot and times each cycle: the engine's dispatches alone (the budget) and everything including the bot and the view it reads. It runs in the engine's observer sandbox (harness only: removal and the run limit do not end the run), because every real run ends by cycle 80 at the term limit, so no run could reach section 20's 200 cycles. `--play` uses real endings. The heap is measured after a forced GC at cycle 10 and at the end. It exits 1 when the engine's 95th-percentile cycle is over 50 ms (section 20) or heap growth is over 64 MB. The 64 MB is **proposed**: the spec says only "bounded"; it is about 17 times today's growth, generous because CI machines vary (section 20 asks for generous tolerance). CI runs `pnpm bench --seeds 2 --cycles 200` after the gate tier, and the nightly soak now runs with `--coverage`.

**Numbers** (competent bot, 3 seeds x 200 cycles, this machine): engine mean 13.5 ms per cycle, p50 13.3, p95 17.1, worst 40.4; with the bot 23.6 ms p95; heap growth 3.3 to 3.8 MB per run. With real endings, runs last 16 to 80 cycles at similar costs (p95 12 to 19 ms).

**Not done here.** The gap register row in `docs/PRODUCTION.md` (performance budgets: Missing) is in another session's uncommitted file; it should read Partial (simulation budget measured and in CI; the client frame budget is not).

## D-125 · M11 slice 2: coverage floors in CI

**Decision.** `pnpm test:coverage` runs the fast tier with V8 coverage over `packages/core/src` and fails under the section 20 floors: core lines 85%, branches 75%, and 95% of lines in the pure math and rules modules (`core/src/math`, `core/src/checks`). CI runs it after the performance budget. Three type-only files (`state/types.ts`, `engine/events.ts`, `engine/commands.ts`) are left out: they hold no runtime code, but V8 counts their lines as uncovered (2,678 lines, about 10 points of the total).

**Numbers** (this machine): core lines 94.5%, branches 81.6%, functions 98.2%; math lines 96.4% (branches 82.3%), checks lines 100% (branches 93.7%).

**Proposed, not the spec's.** The 95% floor for math and rules applies to lines only. Math branches are at 82%: the uncovered ones are guards for inputs the callers never send (non-finite or empty arrays). Raising them to 95 would mean tests for impossible inputs, so branch coverage keeps the global 75% floor there. The client, cli and content packages have no floors (section 20 names only core).

**Not done here.** The gap register row in `docs/PRODUCTION.md` (test coverage) is in another session's uncommitted file; it should read Done for core.

## D-126 · M11 slice 3: the pseudo-locale scan

**Decision.** A pseudo-locale test build (`vite build --mode pseudo`, `pnpm test:pseudo`): `t()` returns every string accented, in brackets, and 35% longer (`client/src/pseudo.ts`; `{param}` placeholders kept). Release builds never include it: the mode check is a build-time constant. A Playwright scan (`client/e2e/pseudo.spec.ts`, its own config, Edge locally and Chromium in CI) starts a fixed-seed run and walks every room and tab at the first Briefing and again two cycles in, at 100% and 200% interface size, on a 1920 x 1080 window. It fails on any text that is cut off: clipped by a box that hides overflow, spilling sideways out of its own box, or off the edge of the window. Text in a scroller, or wholly outside a clipping box (a panel slid away), is reachable and passes. CI runs it after the browser determinism test.

**Truncation rule (proposed; the spec says "no clipping at 200%").** A one-line ellipsis or a line clamp passes only when the full text is in a `title` on the line or around it, so it stays readable on hover. Plain clipping never passes. The ribbon drops words on purpose as it narrows; with this rule it now carries the full text: the breadcrumb (nation, term, cycle, phase), the phase hint, and the two capital meters have tooltips.

**What the scan found and fixed.**

- At 200%, the capital labels wrapped to three lines and ran off the top of the ribbon: now two lines at most, clamped, with the tooltip. English fits whole.
- The party card squeezed the leader's name into a 45 px column beside a long government tag: the header wraps, and the tag drops below.
- The Inbox toggle shrank below its own word when the action tray filled: it keeps its width.
- A long branch label spilled its 9em gauge column in the Military tab: it breaks.
- **Missing string keys** (the pseudo build records every key `t()` cannot find): 124 keys added to en.yaml for verb categories (14), actor roles (16), law areas (14), every flag kind content plants (75), two target groups, and the World room's tab hints. These used to show English built from ids by `humanize()`. Two of them were bugs: the War Room asked for `branch.branch:army` (ids carry their kind; the keys do not) and for region keys that never existed, which turned "Halvard Highlands" into "Halvard highlands". The view now lists region names (`view.nation.regions`, no save change).
- `testkit/test/string-keys.test.ts` checks, without a browser, that every branch, category, role, law area, and planted flag kind has a key.

**Not done here (gap).** Content still carries English directly in some fields: verb labels and bill and clause titles. Section 19 says content refers to string keys. Moving those to keys changes the content schema and the view, so it is its own slice in the localization pass. Proper names (people, parties, nations, regions) stay as they are. The Silkscreen pixel font has no accented glyphs, so accented text in headings falls back to another font (art and Design: a font with Latin Extended, or a fallback chosen on purpose). The gap register row in `docs/PRODUCTION.md` (localization) is in another session's uncommitted file; it should read Partial.

**Checks.** Seeds 5, 7, 11, 23, 42, and 99 pass at both sizes; undoing one fix makes the scan fail. Release build checked in Edge in English at 100% and 200%.

## D-127 · M11 slice 4a: the content inventory report; archetypes and synergies to v1

**Decision.** `pnpm content:lint` now prints section 19's inventory: each content type, how many ship, and the MVP and v1 targets (`content/src/inventory.ts`; the targets are the spec's numbers, so they live beside the linter, not in YAML). It is a report, not a lint rule: the M11 gate asks for v1, and the gaps close slice by slice. `testkit/test/content-inventory.test.ts` holds every type at its MVP floor, except gaps named in the test with the slice that closes them, so a closed gap must leave the list.

**Where content stands** (have / v1): verbs 37/24, clauses 25/70, bill templates 0/25, systemic events 184/70, sprouts 47/45, scenarios 13/12, synergies 24/24, counters 28/28, archetypes 14/14, constitutions 6/5, nations 1/4; portrait parts are procedural until the art session ships them.

**Bill templates are below the MVP floor (0 of 8).** Section 9's draft screen lets the player "pick a template or start empty", and M5 built only the empty start. This is a gap left over from M5, not new scope; slice 4b builds it (content, schema, the view, and the draft screen).

**Filled here.**

- Two archetypes, the spec's 12 being its examples. **Hawk** is the Dove's opposite: brave, rigid, suspicious, militarily skilled, poor at talks. **Apparatchik** is the party machine's own: very loyal, cautious, a good administrator with little ambition. Cast weights put Hawks at the defence ministry, among the generals, and as a possible leader of the hostile neighbour; Apparatchiks among backbenchers, in the speaker's chair, and at the labour ministry. Over 20 seeds they appear 12 and 15 times in casts of about 30. Strings and Field Manual notes added.
- Two synergies on the M10 verbs, which had none. **guns_then_talks**: a mission against a nation that succeeded within 2 cycles gives the next diplomacy with that nation +6. **reform_whiplash**: a second military reform on the army within 2 cycles takes a hidden -8 (section 6 asks for negative rules too).

**Replays.** The cast changed, so both golden replays were re-recorded with new final hashes (seed 1 eb012d6be92c64e6, seed 2 a36373e2b9a3e1e0).

**CI had been red since run #28 (D-080, 2026-11).** Found while checking this slice; the logs need a GitHub sign-in, so the causes come from the run annotations and a clean local checkout of HEAD run step by step. Three causes, all fixed here:

- **Gates job:** it never ran `pnpm content:build`, and the client tests import the built bundle, so every gate run failed on a fresh machine (since the job split, D-108). It now builds the content first, and so does the nightly soak.
- **Check job, typecheck:** `world-room.test.ts` (D-122) passed the content bundle to `validateState`, which takes options. It ran, but did not type-check.
- **Check job, Prettier:** missing blank lines in D-122 to D-127.

Also, the term-limit test in `engine.test.ts` assumed seed 1 lasts the whole run. With the new cast, that run ends as `usurped`. It now checks six seeds: no run outlives the limit, and a run that reaches it ends with `termLimit` on exactly the last cycle.

The causes of runs #28 to #74 before these are not known; whatever they were, a clean checkout of this commit passes every CI step locally.

**Next (slices 4b to 4d).** Bill templates; clauses from 25 to 70 across tax, spending, labour, energy, security, rights, and federalism; and three more nation templates.

## D-128 · M11 slice 4b: bill templates on the draft screen

**Decision.** Twelve bill templates in `content/bills/templates.yaml` (section 19: MVP 8, v1 25). Each is a pre-made starting point: a title (a string key), clauses with their parameters and enforcement level, and an optional sunset. The draft screen gains "Start from": an empty bill (the old single-clause picker) or a template. A template lays out each clause with its sliders; the player can change any value, then drafts it as one bill under the template's title. A drafted template is an ordinary bill, with no hidden effects. The client reads the templates from the content bundle, as it reads strings and tunables, so neither the view nor the save changes. `CONTENT_SCHEMA_VERSION` 11 (a new content folder; nothing reads the number but the bundle).

**The twelve:** austerity package, green transition, the workers' deal, law and order, security and defence act (sunset after 8 cycles), clean government, fair taxation, growth and investment, rural compact, social security, families first, home rule. They use the 25 existing clauses. The v1 target of 25 waits for the clause library to grow (slice 4c), so the new ones can draw on more than recombinations.

**Lint.** A template's clauses must exist, appear once, number no more than a bill may carry (6), and use only each clause's own parameters, inside its range and on a multiple of its step. That is how the engine rounds a parameter, so the slider and the law agree. The same rule now holds for clause defaults. It found one: `unemployment_benefit` weeks defaulted to 26 on a step of 4, so the slider said 26 and the law said 28. The default is now 28. `billPosition` measures a clause's ideological intensity as value ÷ default, so a 28-week bill had counted as 1.08 times its authored position and now counts as exactly 1. That moved the seed 2 golden replay (final a36373e2b9a3e1e0 → 62e78cbbeb3e391b); seed 1 is unchanged.

**Titles in the save.** A drafted template's title is the English string, as bill titles already are (the first clause's label). Moving titles to keys is part of the content-strings gap in D-126.

**Tests.** `bill-templates.test.ts`: every template drafts through the engine exactly as the draft screen sends it, keeping its title, clauses, parameters, enforcement, and sunset. The content inventory test no longer lists bill templates as a gap below the MVP floor. The pseudo-locale scan opens a template on the draft screen at both sizes.

## D-129 · M11 slice 4c: twenty more clauses; bill templates to v1

**Decision.** Twenty clauses join the library (25 → 45 of the v1 70), spread over the areas section 19 names:

- **Energy:** subsidize renewable power; cap household energy prices.
- **Tax:** raise the sales tax; a tax amnesty; property tax.
- **Finance:** central bank independence; a financial transaction tax.
- **Trade:** a free trade agreement; an export credit agency.
- **Agriculture:** land reform.
- **Welfare:** a basic income pilot.
- **Labour:** a shorter working week; strike limits in essential services.
- **Health:** medicine price controls.
- **Education:** teachers' pay.
- **Housing:** social housing.
- **Security:** border controls.
- **Rights:** anti-discrimination.
- **Federalism:** a regional equalization fund.
- **Defence:** veterans' benefits.

Each one follows the existing format and magnitudes: a cost or a downside (the linter rejects positive-only lists), hidden second-order effects, and metric paths the existing clauses already use. Flags reuse kinds that sprouts already read (land reform angers oligarchs as the wealth tax does; veterans' benefits court the military), so no flag is orphaned. Strike limits can start the protest wave, as protest restrictions do.

**Templates** grow from 12 to 25, the v1 target, by pairing the new clauses with the old: energy relief (sunset 8), budget repair, open markets, industrial strategy, land and the regions, a modern workplace, the essential services act, secure borders, honour their service, housing emergency, health first, schools first, sound money.

**Strings.** Five new parameter names have keys, and `string-keys.test.ts` now requires a key for every clause parameter. Clause names stay English in YAML like the rest (`label`), the content-strings gap of D-126. Moving them to keys is mechanical (`clause.<id>` = the label), so adding them now costs nothing later.

**Replays.** Bots draft from a larger catalog, so both golden replays were re-recorded (seed 1 5c2dd68defd27157, seed 2 0b20b7dca411ad69).

**CI browser job.** It had failed since the new-game screen (D-100): the determinism test looked for the build hashes before a run existed. Both e2e tests now start a run first, by keyboard, passing through a main menu or prologue only if one is there. The pseudo scan was written against a build with the prologue; the committed build opens on the first-run guide instead, a dialog that swallows the room keys, so the scan never reached a room tab. It now scans the guide and closes it when there is one, and presses 1 (the desk, which never toggles) before each room key, since a room key closes its room when that room is already open. The guide then showed a flaw in the pseudo-locale itself: the 35% padding was one unbroken run (about 100 characters on a paragraph), wider than any real word, so a paragraph box always overflowed. The padding now comes in words of at most 8 characters (`pseudo.ts`, with a test). Checked on a clean checkout in Edge.

**Left for v1:** 25 more clauses (slice 4d) and three nation templates (slice 4e).

## D-130 · M11 slice 4d: the clause library at v1 size

**Decision.** Twenty-six more clauses (45 → 71; the v1 target is 70), written in the same format, magnitudes and metric paths as D-129:

- **Energy:** phase out coal; modernize the grid.
- **Tax:** inheritance tax; a tax credit for low earners.
- **Finance:** a bank deposit guarantee.
- **Trade:** buy-national procurement.
- **Agriculture:** rural broadband.
- **Welfare:** raise the pension age; disability support.
- **Labour:** protections for gig workers; a national apprenticeship scheme.
- **Health:** mental health services; private providers in public health.
- **Education:** free school meals; university cuts.
- **Housing:** mortgage relief; looser planning rules.
- **Security:** community policing; special terrorism courts.
- **Rights:** freedom of information; a foreign agents registry.
- **Governance:** regional language rights; civil service reform.
- **Defence:** arms export controls; a larger reserve; a cyber defence command.

Some are cuts or hard choices, not only spending: the pension age, university cuts, private providers, the foreign agents registry. That keeps the library from leaning one way ideologically. Several clauses have a delayed sting. The deposit guarantee slowly raises bank fragility again (moral hazard). Mortgage relief adds fragility. Civil service reform costs trust before it pays. The pension age can start the protest wave. Flags reuse kinds sprouts already read (coal phase-out feeds industry flight; terrorism courts feed police abuse; the reserves court the military). Five new parameter labels (cover, pace, places, size, years).

The 25 templates stay as they are (25 is the v1 target); the new clauses are drafted by hand.

**Replays.** Re-recorded (seed 1 d216ab00863958ec, seed 2 d7e93bcfdc3f3939).

**Left for v1 content:** three nation templates (slice 4e). Section 19 counts portrait parts, but they are the art session's.

## D-131 · M11 slice 4e: three more nations, and a nation picker

**Decision.** Three nation templates join Valdoria, so section 19's count of 4 is met. Each one tests the systems from a different side:

- **Ardesh:** a large, fast-growing presidential republic (its own constitution is the presidential-republic preset). Commodity exports, deep inequality, a weak press, a big army, a rival across the mountains, and a distant patron that holds the defence pact.
- **Lunmark:** a small, rich Rhine-style consensus democracy. Six parties, high trust, low corruption, a pensioners' party, an island party, a revisionist neighbour across the strait, a trade pact with the regional power, and a place in the hegemon's bloc.
- **Sarvenia:** a fragile semi-presidential democracy fifteen years out of one-party rule. Expensive money, a trade deficit, thin trust, deep corruption, strong oligarchs, a restless army, its old patron next door, and no bloc or pact.

All three share Valdoria's offices, cast roles and filler (the engine and every role-based scenario rely on them). They differ in economy, society, regions, the party pool, faction strengths, the military, the bureaucracy, volatility and the neighbourhood. Red lines reuse the existing ids except one new one: `no_secular_state`, Heritage Front's line against a socially liberal government.

**The default is explicit.** Templates load in file-name order, and `content.nations[0]` is the default everywhere (core, client, goldens), so a template whose file name sorted before Valdoria's would have silently changed it. The new optional `default: true` field marks Valdoria, the loader puts the default first, and lint requires exactly one default once there are two or more nations. The schema change is additive, so `CONTENT_SCHEMA_VERSION` stays at 11. Valdoria plays exactly as before: both golden replays end on the same hashes, and only the content hash moved.

**The new-game screen** gets a Nation select above the constitution, with a one-line description for each nation (`nation.<id>.blurb`). The descriptions say what a nation is, not how hard it is (FAFO). Changing the nation resets the constitution to that nation's own, since the preset list leaves the nation's own constitution out. Saves already carry `templateId`, so loading needs nothing new.

**Sims:** `--nation <id>` on `sim:run` and `sim:soak`.

**Tests:** `nations.test.ts` checks that every template generates a valid world under its own constitution with its own neighbours and plays 12 ticks with a bot on two seeds, and that lint enforces a single default. `string-keys.test.ts` requires a description for every nation.

**Checks:** a 300-run, 40-cycle soak of each new nation found 0 failures.

**An engine fix the new nations found.** The economy test runs every template for 100 neutral-policy cycles. Under neutral policy, nominal growth outruns fixed spending, so deficits turn into surpluses (fiscal drag). Valdoria drifts that way too (seed 3: 66% to 28% of GDP over 100 cycles). Sarvenia's higher inflation carried its debt below zero (seed 3: −10%), which section 11 rules out. Debt now has a floor of zero: a surplus beyond the last bond retired is spent (there is no sovereign fund), and the deficit still reports the flow. A regression test pins it. No golden moved: no recorded run reaches zero debt.

**Sarvenia tuning.** Its first ranges (debt 60–85%, deficit 3–5.5, bond yield 7–10%, growth 0–3%) put some seeds in a debt spiral on cycle one, with no choice made (seed 8: 317% after 100 cycles), against the rule that disasters follow choices and are telegraphed. The ranges are now debt 55–75%, deficit 2.5–4.5, yield 6–8.5% and growth 0.5–3%. Over 100 seeds, Sarvenia's neutral-policy debt stays between 0% and 100% of GDP.

**Found, not changed.** The same 100-seed sweep shows Valdoria above the test's 110% debt ceiling on seeds 8 and 62 (133% and 135%); the test samples five seeds, none of them those two. Valdoria's tuning sits under the balance bands, so it is left to the balance sign-off (slice 6).

**Not done.** The balance bands (section 17) are still measured on Valdoria alone. A per-nation survival table belongs in the balance sign-off (slice 6).

## D-132 · M11 slice 5: the ScenarioPack type, two packs, and the fictionality lint

**Decision.** Section 21 puts the `ScenarioPack` content type (Y12) in M11, while scope froze at alpha. A pack is therefore built only from systems that exist:

- **Choices at generation:** a nation template and a constitution. A pack overrides the new-game choices of both.
- **Starting pressure:** scenarios already running on the first day (cast the way the Day 50 tier's crises are), planted flags, and starting metrics moved within their ranges.
- **During play:** event-weight multipliers, and nothing else.

The spec's sketch also lists mutators, a Chronicle voice, per-pack endings, warning-sign sets and quota profiles. Those belong to expansion features (sections 23 and 24) that the game does not have, so the schema leaves them out rather than carrying fields that do nothing. They join it with their systems.

**Packs.**

- **Fragile Republic** (Sarvenia under the Levant-style constitution): a fragmented parliament, a protest wave already running, inflation 4 points higher, trust and press freedom 6 lower. Currency attacks, bond vigilantes, strikes, protests, outlet buy-ups, restive officers and coalition ultimatums are 1.5 to 2 times as likely.
- **Brinkmanship** (Lunmark under its own constitution): a border crisis already running, the arms lobby at the door (`military:courted`), terror threat up 6, a small rally (approval up 3). Border incidents, election interference, grid cyberattacks, leaked treaty annexes, sanctions threats, officer demands and refugee surges are more likely.
- **Decolonization** (the spec's third) waits: it needs a constitution to draft (X11).

**State and saves.** The run remembers its pack as `state.packId` (null outside a pack). That is a save-shape change, so `STATE_VERSION` goes from 17 to 18, with a migration (earlier runs had no pack) and an old-save test. The new field moves every state hash: the engine probe, and both golden replays, which were re-recorded with identical command counts (seed 1 3ac247ab5636a752, seed 2 eac807d6362bc4b2). The bundle gains `packs`, so `CONTENT_SCHEMA_VERSION` goes from 11 to 12.

**Lint.** A pack must name an existing nation, constitution, scenarios and event templates, and its strings. Its metrics must come from the clause vocabulary.

**The fictionality lint.** `content/blocklist.txt` lists real sovereign states, former states and blocs, prominent leaders, and real parties. `compileContent` reads it (it is never shipped in the bundle) and checks every string, key and id in the content, whole-word and case-insensitive, with underscores counting as word breaks. A hit fails both `content:build` and `content:lint`. Three kinds of name are deliberately left off the list: the constitution style labels the spec itself uses (Westminster, Rhine, Levant), which name traditions rather than states; country names that are also common given names (Chad, Jordan, Georgia), which the name pools may draw; and generic party words. Today's content has no hits.

**Client.** A Scenario select heads the new-game setup. Choosing a pack sets the Nation and Constitution selects to its choices and locks them, and shows the pack's description and a note that it sets both. A pack's starting crises stay in the fog until their tripwires telegraph them, as Day 50's do.

**Sims and checks:** `--pack <id>` on `sim:run` and `sim:soak`. `packs.test.ts` covers the start for each pack (nation, constitution, crises, flags, numbers), that its event weights apply exactly and only where named, a 12-tick bot run, the v17 to v18 migration, the pack lint, and the fictionality lint against a fixture (hits in text, keys and ids; whole words only), plus the shipped content against the shipped list. Spec acceptance is a 500-seed soak per pack; the results are below.

**Soak:** 500 runs of 40 cycles per pack, with invariants checked after every dispatch: 0 failures and 0 replay mismatches for both packs.

## D-133 · Code review fixes: save safety, load checks, and repeated work in the engine

The user asked for a review of the whole repo, then for its bugs to be fixed. No game rule, content or state shape changes.

**Saves (`client/src/saves.ts`).** Four faults, each with a regression test:

- Overwriting a slot in a full store deleted the old save. A new payload now goes to a second key (`<id>` or `<id>.b`, whichever the index does not use, recorded as the optional `dataKey`), and the old one is removed only after the index is written and read back. Entries without `dataKey` read from the id's own key, so older saves still load. Overwriting briefly needs room for both copies.
- A dropped index write was reported as saved, after pruned autosaves had already been deleted.
- Two autosaves in flight could finish out of order and prune the newer one. Save work now runs one job at a time.
- A Day 50 run deleted while its last autosave was still packing came back.

**Loading (`core/src/save/shape.ts`).** Release builds skip per-dispatch validation, so a save missing a part could load and break turns later. `deserializeSave` now refuses anything that is not structurally a run, always with a `SaveError`: the root's parts and their kinds (the list is typed, so a new root field must be added), then a walk by `validateState`. A run that only breaks an invariant still loads, because refusing it would cost the player the run (D-121).

**Settings** go through the `StorageAdapter` under the same key, and each field is checked, so a bad value takes its default.

**Repeated work, same results.** A command the phase forbids is refused before the world is copied. The Out of Character tags work out the player's habit once per view instead of once per verb and target. Flag ids are sorted once per check, condition paths are split once, and an actor's options are skipped when they cannot reach this cycle's top intents. In an interleaved comparison with the old engine, views took 37 to 46% less time, odds previews 11 to 21% less, and dispatch 5 to 9% less. States, events, errors, views and odds previews were compared by hash over 27 runs (every tier, nation, pack and constitution; 5,097 steps) and are identical, so no golden moves.

**Client.** The Build panel's engine hash (a ten-cycle run) is worked out when the panel is first opened, not every time a game starts. The scrollbars ignore their own class changes, which made every scroll step rescan the page.

**Left alone.** Copying the world is still the largest cost of a dispatch (about 1 ms late in a run). Other plain-JavaScript copies measured no faster; cutting it needs structural sharing across the engine.

## D-134 · Chaos Mode postponed until after M12; the detailed plan for M11 slices 6 to 8

**Decided by the user (2026-12-23):** Chaos Mode and its Consequence Speed dial (section 1A rule 10, a MUST placed in M9) are postponed until after M12. M9 closed without them and no entry said so; this one does.

- **Why:** scope froze at alpha, and Chaos Mode is a new rule set (no quotas, no ladder, extreme verbs unlocked), not content or tuning.
- **What stays:** `difficulty.chaosMode` and `difficulty.consequenceSpeed` remain in the state as SPEC fields. The client always sends `false` and `1`, and the engine does not read them. The new-game screen shows no switch for them.
- **Time-lapse fast-forward** (the last sentence of the same rule) is covered only in part, by skipping quiet phases (D-109).

**The plan.** `docs/M11-PLAN.md` breaks slices 6 (balance), 7 (storage, crashes, Run Report) and 8 (accessibility, audio, art, baselines) into sub-slices with files, steps, tests and pass conditions. D-121 gets a place in it (7a, first in slice 7). The plan is a proposal wherever it says so, and its section 8 lists eight questions for the user. None of those is decided here.

**Found while planning: two nations and one pack cannot be won.** Measured on a clean copy of `00a07fc`, 20 runs per cell. Ardesh and Sarvenia: Competent, Random and Oracle all survive 0% on every tier. The Fragile Republic pack (built on Sarvenia): the same on Statesman, the only tier measured. Section 17 asks the Oracle for 70% on Statesman. The presidential republic is part of the cause: on Valdoria it takes the Oracle from 88% to 35%. Nothing was changed; the repair is slice 6e. D-131 and D-132 checked these with soaks, which look for errors, not for survival.

**Gaps now written down, not decided:** the Relationship Web, Court Chamber and Dark Alley screens (section 18) were never built; most of section 19's developer tools are missing; the game generates 4 foreign nations against section 22's 8 to 20.

## D-135 · M11 slice 7a: the rules hash, and saves that survive content patches

Builds what D-121 decided. It comes before the balance slices so that tuning stops orphaning saves.

- **Two hashes.** `contentHashes` (core `save/content-id.ts`) returns `rulesHash` (everything but strings), `stringsHash` and `contentHash` (everything, a diagnostic). It is the one place any tool gets them. Saves and replays record both `contentHash` and `rulesHash`. The determinism golden holds the rules hash.
- **Loading.** `strictContent` and `expectedContentHash` are gone. Given the content, `deserializeSave` compares rules hashes and adds one warning on a difference; `onContentMismatch: 'refuse'` is there for tools. The client never refuses for this reason, in dev or release. A save without a recorded rules hash counts as an earlier version.
- **Missing ids.** After the structure check, a save whose live parts name an id the content lacks is refused, with the ids in the message. Live means what the coming cycles read: nation, pack, archetypes, queued and planned verbs, clauses of bills and laws, running scenarios, open events, scheduled sprouts. Old history does not count, because refusing for a lost headline would cost the player the run.
- **Flags are not checked.** They are free-form keys with no table to check against, and an unknown flag does nothing.
- **Deprecated ids.** `deprecated: true` on verbs, clauses, scenarios, events and nations: a save that holds one loads and plays on; the catalogs, the event generator, scenario triggers and the nation picker skip it. The new lint rule `deprecated-ref` refuses packs, bill templates, tier crises, tension breakpoints, and any `startScenario` that point at one.
- **The id lock.** `packages/content/ids.lock.json` lists every id a state can hold. A removed id is a warning today and a lint error once `enforced` is true, which 8g sets at the first outside playtest. A test keeps the file complete.
- **Text left the state.** World generation copied faction names from the strings file into the state, so renaming a faction would have staled every replay under an unchanged rules hash. The state now holds the string key, and views look it up. No version bump: the field is still a string, and a name from an older save is shown as it is. A test edits every sentence in the game and replays a golden to prove no other string gets in. Bill titles and verb labels are still English inside the rules content; they move in 8b.

**Section 19 of the spec** says a release build refuses a save from another content build unless a migration exists. This entry and D-121 replace that rule.

**Tests.** `content-id.test.ts`; both replays and the determinism golden were recorded again, once.

## D-136 · M11 slice 6b: Valdoria's debt no longer runs away on its own

- **The fault.** With neutral policy and no shocks, two of 100 seeds ended above 110% of GDP after 100 cycles (62 at 135%, 8 at 133%); with shocks a third did (53 at 166%). All three start with growth under 1% and a deficit of 2.4 or more, so the interest bill grows faster than the economy, the yield follows the debt, and nothing the player did caused it.
- **Levers tried, one at a time** (worst seed without / with shocks): `bondYield` top 5.5 to 4.8 gives 130 / 159%, `debtToGdp` top 70 to 62 gives 129 / 157%, `gdpGrowth` bottom 0.8 to 1.2 gives 114 / 130%, `deficit` top 3.0 to 2.5 gives 105 / 121%. The yield is a result of the drift, not its start.
- **Kept:** `deficit` [1.0, 2.5], which alone passes the plan's test, and `gdpGrowth` [1.0, 2.6], so it also holds when shocks are on: worst seed 97% / 108%.
- **The test** plays 100 seeds per nation in the gate tier. The fast tier's five now include 8 and 62. `packages/testkit/scripts/debt-sweep.ts` prints the sweep for any nation.
- Every default world changed, so the determinism golden and both replays were recorded again. No seed in any test had to change.

## D-137 · M11 slices 6a and 6e (part 1): why three setups could not be won, and the repairs

The plan puts 6e after 6c and 6d. Its causes turned out to be shared faults, not nation numbers, so they are repaired before the bands are tuned: tuning around a fault would have to be done twice. The evidence is in `docs/BALANCE.md`, "Balance pass 2".

- **Demand lines per nation.** A nation template may set `demandLines`: the condition that opens a standing demand there, where the shared line does not fit. A press that was never free does not march over it; it marches when things get worse. Ardesh and Sarvenia set all six, about as far outside their starting ranges as Valdoria's are. Lint checks the ids. The shared lines are unchanged.
- **A failed budget is not pay arrears.** Last year's levels stay, so the army is paid. The approval cost and the `budget_failed` flag remain.
- **Foreign money fades.** `fund_party` plants a hidden `foreign_money:<party>` flag (half-life 6 cycles) worth at most a quarter more votes, in place of 5% appeal for good. The old effect compounded without limit, could not be answered, and gave no sign, which the telegraph rule forbids. Appeal already raised in an old save stays as it is.
- **Presidential run-off.** Beaten parties' voters split between the finalists by closeness; incumbency is worth 6 points (was 4); and a sitting president in government gains 0.5 points per point of approval over 50.
- **Templates.** Ardesh: calmer officers, more trust, less unrest and separatism, a little less border tension. Sarvenia: the same, plus volatility 30 to 42 and unemployment 8 to 12%. Ardesh keeps the worst inequality, the largest army and a press half free; Sarvenia keeps the least trust, the most corruption and the dearest money.
- **A guard.** `nation-balance-1` to `-3` (gate tier) play up to 40 Oracle runs per nation and pack and fail under 40%. They stop as soon as the verdict is certain.
- **Not changed:** the replays' final hashes on Valdoria, because no golden run meets any of this.

## D-138 · M11 slice 6c: donor and military income, and a force style that can be played

- **Income.** `incomePerCycle` gains donor 3 and military 3 (were 0; caps stay 40). A deployment costs 6 military capital and a bribe 8 donor capital. Over 8 seeds of 32 cycles, a force style deploys in 58% of its cycles and a dirty one bribes in 45%. The plan asked for at least half. Dirty stays under it, because its other act, pressure, is the same style, and donor income is kept equal to military.
- **The force bot was at fault too.** When it could not pay for a deployment it arrested someone: 81% of its acts were arrests, one every cycle. Income alone did not repair that (0 of 60 runs on Statesman at income 3 and at 4). It now waits until it can pay.
- **Respect counts up to half a purse.** Military capital is also the officers' respect in the coup index. With plain income an idle player filled the purse, and coups almost vanished: on Statesman, 200 runs each, from 17 to 1 for Competent, 32 to 1 for Random and 9 to 0 for the Oracle. `cri.militaryRespectMax: 50` stops the count at the starting share, so income only refills what was spent. Competent and the Oracle are then where they were without income (17 and 9 coups).
- **What still moved.** Random spends military capital and now gets it back: 11 coups instead of 32, and it survives 27% of runs instead of 20%. The soak (400 random runs) starts `military_coup` 73 times instead of 152. Random was already over its band; 6d has to bring it down.
- **The section 16 floor** (no style under 25% average chance of success) is measured for the first time. `sim:adapt` prints it, exits 1 below it, and takes `--adaptation all`; a gate test holds it for four styles at four settings. The lowest is dirty, at 74%. Checks are matched to the player's acts by id, because an adviser often carries the act out.
- **Seen, not changed:** the adaptation setting moves a style's average chance by a point at most. Naive and Paranoid give the same figures for dirty, speed and spending, and 81% and 80% for force. The counters act through events and other actors, hardly through the player's own checks.

## D-139 · M11 slice 6d (and Sarvenia again): what decides a run, and the bands

- **Four of the plan's levers do nothing for these bots.** On Valdoria at 100 runs, `neglect` 8 to 10, `relief` 8 to 6, `reservation.outsideBase` 2 to 3.5 and hidden resistance up to 1.6 to 2.4 all left every cell within noise. Most checks a bot makes already succeed (Competent: 92% on average), and most lost runs are lost at an election. Numbers in `docs/BALANCE.md`.
- **Kept 1: approval weighs three times as much at an election** (`incumbencyApproval` 0.06 to 0.18). The Oracle's approval ends above where the run began, Competent's a little below, Random's far below, so this one lever separates them. The plan had it last; the evidence put it first.
- **Kept 2: the weight has a row in the tier table** (`approvalAtPollsScale`: 0.6 / 1.0 / 1.2 / 1.6). No flat number fits: Observer needs a light touch and Day 50 a heavy one, and the tiers were too close together (Competent 77% on Observer, 42% on Day 50). This row is not in the section 17 table; it is an addition.
- **Kept 3: approval returns to its level twice as fast** (`approvalSpeed` 0.03 to 0.06 a month). A speech or a scandal now half fades in about a year instead of two. That costs Competent, who courts the public evenly, helps a habit player recover from their own damage, and leaves the Oracle alone, who campaigns before the vote.
- **A dead number, repaired.** The tier table's cascade coupling (section 17: 0.8 / 1.0 / 1.2 / 1.4) has been in the content since M2 and the code said it was wired. Nothing read it. It now scales every sprout's chance, as a labelled term. A test fails if any number in the tier table has no reader in the engine.
- **Not kept:** lower approval from `declare` (Competent 65% to 58%, but the Oracle 82% to 75%: skill gains nothing).
- **Sarvenia and Fragile Republic**, harder after this, eased in their own files: volatility 24 to 36 and deficit 2.0 to 3.6 for Sarvenia; unrest +4 and trust -3 (were +8 and -6) for the pack.
- **`--key=value`** now works in every sim script. It used to be dropped without a word, so `--pack=x` measured Valdoria.
- **Left for you (Q2):** Competent on Statesman is still over its band, and the Oracle wins Fragile Republic about 59% of the time, under the proposed 70%. The pack is meant to be the hardest setup.

## D-140 · M11 slice 7b: one device behind every save and setting

- **`StorageBackend`** (`client/src/storage.ts`) is the device: named records, asynchronous calls, and a `StorageError` with a code (`full`, `denied`, `missing`, `corrupt`, `unknown`) for every failure. Each code has its own sentence. It replaces the synchronous `StorageAdapter`, whose web version swallowed errors.
- **`Device`** sits on top. It keeps the profile and the save list in memory, so screens still read at once, and sends all writes through one queue in the order they were asked for. `hydrate` fills it before the first screen.
- **Deviation from section 19.** The spec names `WebIndexedDB` for the web build. The game ships only as an .exe (D-053), so the dev browser keeps `localStorage` behind `webBackend`, and slice 7c gives the .exe files.
- **Records:** `profile.json` (settings and the KnowledgeBase), `saves/index.json`, `saves/<id>.sav`. A payload's first line repeats its metadata, so a lost or damaged index is rebuilt from the payloads.
- **Old records** (`mandate.settings`, `mandate.crt`, `mandate.knowledge.v1`, `mandate.saves.*`) are imported at the first start: written, read back, and only then marked done in the profile. The old keys stay for one release. If the device fills up part way, what fitted is kept and the next start finishes.
- **A profile that could not be read is never overwritten unseen.** The next write looks again first and keeps what this session did not set.
- **Failures nobody was waiting for** (settings, knowledge, a deletion) now show in the same toast as save errors. They used to vanish. Quit to desktop waits for the queue.
- **Tests** run on both backends through one table (`client/test/backends.ts`). Playwright's main config now uses Edge locally, as the pseudo scan does.

## D-141 · M11 slice 7c: saves are files

- **Own Rust commands, not the `fs` plugin.** `src-tauri/src/store.rs` has five: read, write, append, remove, list. The page sends a name, never a path. A name must be plain lower case, in the root or one of four folders (`saves`, `logs`, `crash`, `reports`), and not a Windows device. The folder is `%APPDATA%\com.mandate.game`; a development build uses `dev` inside it.
- **A write** goes to `<name>.tmp`, is flushed to the disk, and is renamed over the old file, with three short retries when another program holds it. Leftover `.tmp` files go at the next start. 32 MB per file. Errors are bare codes, so no message holds the Windows user name.
- **Only `profile.json` has a `.bak`.** The plan wanted one for the save index too. A copy of the index would name payloads that a later save removed; rebuilding it from the payloads (D-140) is exact.
- **Payloads the index does not name** are looked at when the game starts. Killing the .exe during autosaves left them behind, and they piled up. A whole one returns to the list, because it may be the newest, and the usual rotation drops the surplus. A Day 50 autosave never returns: its run may be over.
- **Damaged saves** are marked in the list, and Continue passes them over.
- **Closing.** Quit to desktop and the window's X both wait for saves still being written, at most 2 seconds. The page then asks for `shell_close`. Capabilities: the six commands, each allowed by name; `core:window:allow-close` is gone.
- **One copy at a time.** The first copy holds `running.lock` open. A second one shows a sentence and a Quit button and touches no file (`busy`, a new error code).
- **`MANDATE_DATA_DIR`** moves the folder, so the release .exe can be tested without touching real saves. Whoever can set it can already run anything as that user.
- **Import.** The first start takes the 7b build's records from the WebView, or the older keys if there was no 7b build. A save deleted in 7b does not come back.
- **Uninstaller:** Tauri's own asks before it deletes app data, and does not by default. Read in the generated script, not tried.
- **CI:** a `windows-latest` job builds the installer and runs `cargo test` on every push to main. It is the first job that compiles the shell.

## D-142 · M11 slice 7d: build ID, log, and what happens when the game fails

- **Build ID:** version, short commit, and `-dirty` for a tree with changes (`client/scripts/build-id.mjs`). On the main menu, in Settings, and in every save, log line and crash report. `pnpm desktop:build` now ends by keeping the build's content in `archive/<build id>/bundle.json.gz` (not in git), so a report can be played on the rules that made it.
- **Log:** `logs/<start>.jsonl`, one JSON line each, ten files of 5 MB, the last 500 lines in memory. It says what the program did, never what the world hides. Every line passes `scrub`, which removes the user name from any home path. A log that cannot be written stays silent.
- **Events:** `saves/<run>.events.jsonl` holds every event of a run (about 19 KB a cycle). It has the hidden truth and no screen reads it. A load adds an `@loaded` line, because what follows replaces what came after that save. It goes at the next start once the run has no save left.
- **Run record:** `<save>.run` beside each payload has the setup and every accepted command. A loaded run can therefore still be played from its first cycle. It carries the save's time, so a stale one is never used; without one the save loads as before.
- **One crash screen for four sources:** the engine, a screen that cannot be drawn, an uncaught error, an unhandled promise. Only the first error counts. A failed write is not a crash. The screen offers the run's newest save that loads, the main menu, and the report's name. A save that crashes within 10 seconds of its load is not offered again; the one before it is. Day 50's single autosave is never touched by this path.
- **Report:** `crash/<time>.json`, the newest five, plain text and not packed as the plan had it, so a tester can read what they send (about 250 KB). `pnpm crash:replay <file>` repeats the failure on the last good state and from the first cycle.
- **If nothing can be drawn,** `index.html` has a fixed message. CSS alone shows it after 12 seconds of an empty page, so it works when no script runs.
- **A panic in the shell** leaves `logs/panic.txt`; the next start moves it into the log.
- **`pnpm test:crash`** runs a special build (`--mode crashtest`) with keys for each kind of crash. The release bundle has none of them.
- **Not in a report:** nothing the player types is logged. A report's commands can hold a bill title, if one is ever typed; today no screen lets you.

## D-143 · M11 slice 7e: the Run Report, and what counts as a cause

- **The plan's rule would have proved nothing.** It accepted `PhaseAdvanced` as a root cause. Almost every event hangs on it, so every chain "reached a cause" and the count was 0 before any work. The clock now explains only itself.
- **An event is explained** by a command of the player, by a parent that is itself explained, or by an entry in `core/src/report/causes.ts`: it happens on the calendar, it names who chose it or what set it off, or the same subject (a bill, a plot, a crisis) came up before. Every entry has a reason. A missing parent or an empty name does not count. `GameOver` and `GovernmentFell` may never be entries.
- **What it found.** In 16 random runs of up to 40 cycles, 93 events had no cause, 11 of them the end of the run: a vote, the fall it caused and the end of the run all hung side by side on the phase. A fall, a new government, a snap election and a failed formation now point at the vote or election that decided them, and a leaked secret names who leaked it.
- **No outcome changed.** Eight seeds of Competent and Random on all tiers give the same table, and both replays end on the same hash. Their checkpoints were recorded again, because the event log is part of the state.
- **The report** (`reports/<run>.json`, the newest 20, never sent): setup, how it ended, true values for every cycle, crises, counters, quotas, and the FAFO numbers of section 1A. The recorder's totals sit in each save's `.run` file, so a loaded run reports the same as one played through. A save without them gives a report marked `complete: false`.
- **`novelActionRate`** counts a situation as the verb, the kind of target, the phase, and whether a crisis is running. `novelActionRateEarly` is the same over cycles 1 to 3, where section 1A sets its 35%.
- **`sim:soak --explain`** fails on any unexplained event; `--report <folder>` writes a report for each run and a summary. Both run nightly.
- **The pass run:** 1,000 random runs of 40 cycles, 18 events without a cause (17 partners pulling their ministers, one standoff lost), one in each of 18 runs. Both kinds name who did it and are declared now; those 18 seeds were run again and show 0. The other 982 had none.

## D-144 · M11 slice 6f: the balance as it stands, for your sign-off

- **No number changed.** The tunables are those of D-136 to D-139. The full tables are in `docs/BALANCE.md`, "Final measurement".
- **Seeds never used for tuning score higher** (Competent on Statesman 59%, against 52% on the tuned seeds). D-139 quoted the lower kind. The combined figure is 55%.
- **Missed bands on Valdoria:** Competent and Random too strong, force and dirty too weak. One lever moves all four the same way, so closing the first gap widens the second. I stopped here, because the rest is a choice about what the game should reward.
- **Missed on other setups:** the Oracle is under the proposed 70% on Fragile Republic (58%) and on Valdoria under a presidential (59%) or semi-presidential (54%) constitution.
- **Your choice (Q2),** in the order I would take them: accept the bands as measured and widen section 17 to match; give force and dirty play a source of votes, so approval can weigh more without killing them; or leave both for after your playtest.
- **Nightly CI** reports the bands for 100 runs per cell as a file. It does not fail on them (`--check` stays off) until the bands are agreed.

## D-145 · M11 slice 7f (part 1): a strict content security policy

- **Policy** (`tauri.conf.json`): everything from the game itself only. No inline styles or scripts, no code made from text, no network. The exceptions are `data:` for portraits and fonts, `blob:` for pictures and sound, and the shell's own channel. The plan's `'unsafe-inline'` for styles was not needed.
- **Violations** go to the log as errors (`csp`), so a tester's log shows them.
- **Checked in the release .exe:** all 12 screens, fonts, portraits and a save, with no violation. Code made from text and a call to a web address, both tried on purpose, were blocked and logged.
- `devCsp` allows what Vite needs. `pnpm desktop:dev` was not run with it.
- **Open:** the developer tools of 7f wait for Q5 (all seven, or the first three).

## D-146 · M11 slice 8a: text size, your own keys, and party patterns

- **Settings version 2** adds text size, party patterns and keys. A version 1 record loads with nothing lost. Settings now has two tabs, Display and Controls, and Escape closes it everywhere.
- **Text size** (100 to 200%) is apart from interface size. Every text size in the style sheets is multiplied by it, so windows, files, dialogs and the inbox reflow. Three places have fixed room. The header, gauges and dock are magnified as a whole, up to 140%. Labels inside drawings grow up to 130%. The centre of the action wheel stays as it is.
- **Both sizes stop at what the window has room for.** The layout needs 960 by 540 of its own pixels. In the smallest window (960 by 600) 200% interface size used to push the Menu button off the edge; now it gives less, and Settings says so. The two together stop at 300%.
- **Keys** (`keys.ts`): next phase, the six rooms, and the inbox (new: I). Escape and Enter are fixed, so nobody can lock themselves out. A key in use is refused, with the name of what has it. A digit means the key in the digit row, so rooms open on a French keyboard too. The keys of the wheel, menus and prologue (arrows, Enter, Escape) are the fixed kind and are not in the table, which departs from the plan.
- **Party patterns** (`party.tsx`): eight patterns over the eight colours. The ninth party has the first colour with the next pattern, and no pair repeats for 64 parties. They show on the map, faces, seats, bars, dots and tags. The plan expected whip marks on the seats; the whip has its own bar, so a seat only carries its party.
- **Faults found by playing without a mouse.** The faces on the map, the nations in the War room and the sectors of the wheel could not take the focus at all: SVG ignores `tabIndex` and needs `tabindex`. Enter on a face ended the phase instead. A setting changed during a run did not count for the keys until the next run. Every action button in a file was called "Queue" for a screen reader; each is named after its action now.
- **Tests:** a run without a mouse (every room, an action, a save, a changed key, a restart), and the clipped-text scan at five sizes, the smallest window included, which now also opens Settings, the wheel and a file.
- **Not done here:** the plan editor, bill sliders and summit moves use ordinary buttons and inputs, and were not each played by keyboard.

## D-147 · M11 slice 8b: all words live in the strings file

- **Labels.** Where the engine names something it writes `@key`, or `@key|name=value` when the sentence has parts (`core/src/text.ts`). A value can be a label itself: "Repeal of {law}" names a bill that is a sentence too. The client turns every label in a view into words in one place, as it takes the snapshot, so no screen can forget. The plan had views return ids and parameters for each screen to build; this does the same with one rule and no change at the call sites.
- **Content** has no names of actions, clauses, treaties, bills, odds or synergies any more. The key follows from the id (`verb.<id>.label`, `clause.<id>.title`, `mod.synergy.<id>`), and lint asks for each. `CONTENT_SCHEMA_VERSION` is 13. Names of people, parties, nations and regions stay in content, and so does the pattern for a split party ("True {name}").
- **Counts:** `tn(key, n)` picks the form with `Intl.PluralRules`. Every sentence that counts has `.one` and `.other`; lint refuses "(s)". A test runs Polish rules, which have four forms.
- **Saves:** `STATE_VERSION` 19. A bill's title was English in the state and is a label now. The migration recognises every title version 18 could write; a title of the player's own stays. `save-v18.json` is the fixture. Other English in an old save (old log entries) shows as it stands.
- **The pseudo scan now fails** on any text that is not a name and did not come through `t()`, and on any key without a sentence. It also resigns and reads the Post-Mortem, where it found raw ids, goals without words, and Field Manual notes that never had their text.
- **Also found:** in the smallest window the wheel's action list could cover the wheel. A list too tall for above or below now goes beside it.
- **No outcome changed:** eight seeds of Competent and Random on all tiers give the same table. The goldens and both replays were recorded again, once, because titles and labels are in the state and the event log.
- **Left:** Silkscreen, the heading font, has no accented letters and falls back to Courier New. That choice belongs to the art session.

## D-148 · M11 slice 8c: dialogs, announcements and text views

- **One rule for dialogs** (`client/src/dialog.ts`): focus moves in, Tab stays inside, Escape closes, focus returns to the opener. Dialogs stack and only the top one hears the keyboard. The game's keys rest behind every dialog except a file, where they worked before.
- **Announcements** (`say.tsx`): one polite live region tells how your actions went, then the new phase, then what waits in the inbox. It says only what the screen shows, so the fog holds.
- **"Show drawings as text"** in Settings swaps the Power Map with its gauges, the chamber and the War room's board for tables. An unknown figure reads "unknown". The other rooms are text already, so they stay as they are. An action in hand is aimed by choosing a name in the table.
- **Scan:** `@axe-core/playwright` (development only) runs over every room, tab and dialog, as drawings and as text, and fails on anything serious. Another test plays a cycle by roles and names alone and checks what is announced.
- **Found by the scan:** the map's connecting lines and the clickable names shared the class `link`, so every such name in the game was drawn at 45% opacity. The faintest text colour was under 4.5 to 1 on panels; it is `#9c93aa` now. That is no longer the palette's `ink4`, which the art session should know.
- **Also found:** at the largest sizes the Settings window could grow past the top edge, with its tabs out of reach.
- **Not done:** the plan's pass condition is a cycle played with Windows Narrator by a person. No tool here can do that.
- **Q3 is open:** the Relationship Web, Court Chamber and Dark Alley screens of section 18 were never built.

## D-149 · M11 slice 8d: screenshots, and how long the player waits

- **`pnpm test:visual`** compares the desk and Parliament (seed 7, 1920 by 1080, Edge) with stored pictures; at most 0.5% of the pixels may differ. Two screens prove the harness, 20 times each without a difference on the machine that made them. The full set waits for the art (8g). `--update-snapshots` is the only way to change a picture.
- **`pnpm test:perf`** loads a run at cycle 40 (`testkit/scripts/perf-save.ts` plays it) and measures from a key or click to the frame that shows the result. Its limits are loose, because CI has no graphics card.
- **CI** runs both on `windows-latest`. In their first run (#129) the pictures matched all 20 times, so the job blocks since then.
- **In the release .exe** (Intel UHD, 1280 by 800, cycle 40): rooms open in 20 to 40 ms, the wheel in 10, a file in 16, the next phase in 10 to 25, and frames take 7 to 8 ms while the pointer sweeps the map (that last one in Edge). All inside the 50 ms budget, so the engine stays where it is and needs no worker.
- **Repaired:** the first opening of People took 95 ms, because it drew 35 faces at once. They are drawn while the game is idle now: about 40 ms.
- **Open: a stall of about 340 ms,** in 0 to 9% of the inputs of a start, nearly always on opening People. Traces put it in one picture-drawing step of WebView2's graphics process, not in the game's code. It comes with and without the faces, with painting on the graphics card or the processor, and some starts have none. No other program was using the card. I found no cause, and it needs a second machine to tell whether it is this one.

## D-150 · M11 slice 8e: sound that knows only what you can see

- **Your decision (Q6, 2026-12-23):** the music follows visible information only. Section 18 lets the tension layer rise with the coup risk (`CRI`); that number is hidden (D-122), and music driven by it would warn of a coup nobody has heard of.
- **Music** (`client/src/audio/mix.ts`, pure): the base always; tension from shown unrest, an uprising's crowds, the ladder with a neighbour, and printed warnings for two cycles; the crisis layer while a decision is open; a heartbeat when shown stability is low. A figure you do not know adds nothing.
- **Effects** (`cues.ts`, pure): eleven, each from a difference between two views, by a fixed list. At most three at once, the gravest first.
- **The leak test** plays a run and compares it, phase by phase, with a twin whose coup risk, officers' mood, hidden memories, loyalties and goals are pushed to the limit. Both sound the same.
- **Everything is synthesized** (`synth.ts`): oscillators and noise, nothing recorded, nothing licensed.
- **Buses:** Overall, Music, Effects, Buttons, with a limiter last. A bus at 0 makes nothing at all, and with all of them down the sound card is let go. Quiet when another window is in front, unless switched off. Sound starts with the first click or key.
- **Captions** are off until asked for. They have the same source as the sound.
- **Measured, not heard.** The tests render every sound and check that it is loud enough, ends, and does not clip: the loudest mix peaks at 0.67 of full. `SOUND_OUT=<folder>` writes them as files. Whether it sounds good needed your ear; you approved it on 2026-12-23.
- **Dev:** F8 opens a board that plays each effect and layer.

## D-151 · M11 slice 8f, part 1: the asset manifest, faces from 151 shapes, and no PixiJS

- **Manifest.** `packages/content/art/manifest.json` lists every image: id, file, size of one frame, frames, palette subset, source, licence. `content:lint` fails on an image nobody listed, an entry without a file, a wrong size, a colour outside the named palette subset, a half-transparent pixel, or an asset with no row in `docs/ASSETS.md`. JSON and PNG are not part of the content hash.
- **Loader** (`client/src/art.ts`): `art(id)` is null when the image is missing, and the caller draws what it drew before (section 18, test 2).
- **Portrait parts (Q4, your go-ahead 2026-12-23):** counted in the generator, not as files. The count is of shapes only: 151, against the spec's 150. The 32 recolours are listed apart and do not count. Tests hold that every part turns up in real portraits and that no two shapes of a layer look the same.
- **Everyone has a new face**, because the seed now picks from more parts. A face still comes from the name alone, and outfit and expression still wait for observation 3.
- **Hawk and Apparatchik had no look.** They came with D-127, after the portraits; at observation 3 they looked like someone you do not know, which told an attentive player which two they could be. A test now holds one look for each archetype in the content.
- **One generator.** `art/scripts/busts.cjs` had its own copy; it now draws its sheets with `portrait.ts` itself.
- **PixiJS removed**, with `desk.ts`. Section 2's "Scene rendering: PixiJS" is replaced by SVG and DOM since D-106; nothing imported it.
- **The screenshot test was too loose.** Ten new faces on the desk changed 8,911 pixels, and section 18's 0.5% (10,368 pixels at 1920x1080) let them pass. The limit is now 0.05%, about half a face on the map.
- **Newspaper art:** three printing styles of the same pictures and emblems (press photograph, engraving, colour plate) are in `art/src/press/concepts/`, from `art/scripts/press-concepts.cjs`. They wait for your pick; nothing of them ships yet.

## D-152 · M11 slice 8f, part 2: pictures in the papers

- **Your pick (2026-12-23): the colour plate.** The photograph and the engraving stay in `art/src/press/concepts/` for reference.
- **Twelve pictures, two for each event domain**, and an emblem for each of the four papers, from `art/scripts/press.cjs`. All four papers often lead with the same story, so neighbours on the newsstand take different pictures.
- **A picture shows the subject only**, never the event, its severity, or the paper's slant: the domain is already printed under every headline in the Country room. `PressView` stories carry `domain` for this; the state, the rules and the replays do not change.
- **No writing in any picture** (they serve every language), and no cross on any flag or banner: at this size a small charge turned into the emblem of a real country or a real relief organisation.
- **Decoration only:** the pictures have empty alternative text, and the game plays without them. `e2e/noart.spec.ts` builds the game as if there were no image and reads the papers.
- **A tab opens at its top.** A room kept its scroll position when you changed tabs, so the Press room could open at its end.

## D-153 · M11 slice 8f, part 3: decision cards, and the bait's tell that nobody could see

- **Bug.** Section 16 says a bait MUST have a visible tell. The engine has sent one with the decision since M9 (D-093), but the decision card never printed it, so no player could have noticed a bait.
- **Fix.** The card prints one detail under the question. A bait's tell is its detail, and the twelve other decisions got one as well (`<promptKey>.detail`), in the same place and the same type. Printed for baits alone, the line itself would have given them away. Only strings changed, so the rules and the replays are the same.
- **Pictures.** A decision shows only a picture that fits it. The first version used the subject's general picture, and put a protest march over a flood. Five were drawn for this: a flood, a blackout, a telephone, a cathedral and a roadblock.
- **`press.event.<id>`** in the manifest is an event's own picture, and the papers use it too. A new one needs no code.
- **The inbox** shows a picture with its newest headline.
- **Room backdrops (concepts):** the cabinet room and the war room, in three places in the window, wait for your pick (`art/scripts/rooms.cjs`; nothing ships yet). A backdrop shows nothing that could be taken for news: no units, arrows or alarms on the map.
