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
