# Optimization draft: shorter tests, faster turns

Status: **draft v3, being built.**

- **Done (D-108):** step 0, B1 (test tiers) and A1 option 1 (`fastClone`). The fast tier takes 48 s; the gate tier 187 s, down from 294 s; dispatch went from 4.07 to 2.29 ms.
- **Done (D-109):** A3 (odds previews without a copy, ~35x faster, with one shared cache in the client) and D1/D2 (skip quiet phases, on by default: 52 presses instead of ~100 over 20 cycles).
- **Done (D-110):** A8 (the canonical writer, ~2x faster, byte-identical) and C1 (`sim:balance` and `sim:soak` on a process pool, defaulting to one worker per physical core: `sim:balance` 3.8x faster on 8 workers, `sim:soak` 2.1x).
- **Done (D-111):** B2 (an on-disk content cache for tests, keyed by a hash of every content source file; fast tier 48 s to 41 s), A5 (cached parsing for conditions that are evaluated and dropped), A7 (the M1 gate records replays only for the seeds it replays) and A4 (NPC options that can never be picked are skipped, with the noise drawn first so the RNG is unchanged; M4 reference run -12%).
- **Not done:** B3. The save round-trip test costs per state (serialize, parse, compare), not per run setup, so sharing fixtures would save little; A8 already sped it up.
- **Done (D-112):** A6. The one uncapped slice was a bug: enacted bills stayed in the pipeline as stale copies, which verbs and plan conditions could read in place of the live law. Fixed with a save migration (v11); a 100-cycle game is 13% smaller. Every other growing list was already capped.
- **Measured and left as is:** B4. Lowering `maxForks` to 8 made the gate tier slower (337 s against 230 s), and so did 8 M1 shards (284 s). On this laptop total CPU throughput is the limit.
- **Skipped:** A2. With `fastClone` the gain is tiny, and the phase checks would be duplicated.
- Everything else is still a proposal. v1 was written 2026-12-11 at M10 slice 2. v2 applied
  the corrections from a five-advisor council review (peer-reviewed, then chairman synthesis) and
  re-measured on an idle machine. v3 applies the council's round-2 objections: the M1-tail
  concurrency finding, the A4 rounding rule, the phase-aware D1 quiet rule, and the gates config
  extending the base config. The scratch scripts are in the session scratchpad and are not in
  the repo.

**How to read the numbers:** **[measured]** = measured on an idle machine (16 logical cores, Node
18.16). **[estimate]** = derived or extrapolated, not measured. **[contaminated]** = measured while
another session was committing to this checkout; kept only for comparison.

The aim is to cut work that makes `pnpm test`, the sim harnesses and End Phase slower than they
need to be, **without changing a single game outcome** unless a step says so. A step that changes
outcomes needs a DECISIONS.md entry and regenerated goldens.

---

## 0. Before anything: a clean baseline

1. Do the timing and implementation work in a **separate git worktree**, because another session
   commits to this checkout. The first timed run overlapped three of its commits.
2. Confirm the baseline is green. In the first run, `determinism-engine` (golden content hash) and
   `economy > save migration v1 -> v2` **failed once, in a run that overlapped other work. They
   passed on re-run and in the idle full run.** Their cause is unknown, so re-check both in the
   worktree before trusting any "unchanged".
3. Record the **reference hashes for A1**: the final `stateHash` of every seed of one M1 shard and
   one M4 shard, written to a file before any engine change.

## 1. What is slow today

### 1.1 The test suite

| Measure                            | Value                                                                 |
| ---------------------------------- | --------------------------------------------------------------------- |
| Wall time, full `vitest run`, idle | **294 s (4.9 min), all 481 tests green** [measured]                   |
| Wall time, first run               | 585 s [contaminated]                                                  |
| CLAUDE.md says                     | "~3 min". The idle figure is ~5 min, so update it after B1 lands (B6) |
| Test files / tests                 | 58 / 481                                                              |

Heaviest files in the idle run, all running at the same time [measured]. The top 11 files are 84%
of file time:

| File           | Time           | What it does                                                  |
| -------------- | -------------- | ------------------------------------------------------------- |
| `m1-gate-1..4` | 245-258 s each | random bot, 125 seeds x 20 cycles per shard (500 seeds total) |
| `m4-gate-1..4` | 175-177 s each | NPC-only, 25 seeds x 100 cycles, validated every dispatch     |
| `economy-fuzz` | 119 s          | 10,000 policy sequences x 40 economy cycles                   |
| `m6-gate`      | 114 s          | 200 runs of the fuel-subsidy golden chain                     |
| `save-replay`  | 105 s          | 500 round-tripped states built from fresh runs                |
| `difficulty`   | 69 s           | statistical tension and quota bands                           |
| `secrets`      | 52 s           | leak statistics                                               |
| `rumors`       | 41 s           | bank-run band                                                 |
| `elections`    | 37 s           | 200 seeds per constitution                                    |
| `m5-gate`      | 24 s           | one budget/partner/majority scenario                          |

**The wall time is set by the M1 tail, not by CPU saturation** [measured]:

- File time sums to 2,450 s over a 294 s wall, an **average of 8.3 files at once on 16 logical
  cores**.
- 11-12 files run during the first ~2 minutes.
- The last non-M1 file ends at ~204 s. After that **only the four M1 shards run, for ~90 s**, with
  12 of 16 cores idle.

One M1 shard run alone takes about **206 s** [estimate: 125 seeds x 1.65 s/seed, extrapolated from
6 seeds], so in the idle suite each shard is only ~1.2x slower than alone. **More, smaller M1
shards should shorten the gate tier** (see B4).

### 1.2 Where the engine spends its time

CPU profile of 4 seeds x 60 cycles of passive `AdvancePhase`, validation off [contaminated window;
shares only]:

| Function                                                                              | Share of all CPU |
| ------------------------------------------------------------------------------------- | ---------------- |
| **`cloneJson` (full-world copy at the top of every `dispatch`, engine/index.ts:217)** | **61.9%**        |
| `enterAftermath` (inclusive)                                                          | 15.1%            |
| `runActorLoop` / `chooseIntent` (NPC decisions)                                       | 10.0%            |
| `collectModifiers` + `verbOdds`                                                       | ~5-9%            |
| `parseCondition` + `tokenize` (condition strings re-parsed on every call)             | ~2%              |

This is the most clone-heavy workload there is (passive play, validation off). The gates also
build a view per command, validate, and hash every tick, so the clone's share there is lower.
**The gate-level breakdown has not been measured on an idle machine.**

Per-call costs as the run goes on [measured]:

| At cycle | State size | Clone  | Validate (walk) | Validate (full) | **stateHash** | view   | odds preview |
| -------- | ---------- | ------ | --------------- | --------------- | ------------- | ------ | ------------ |
| 1        | 163 KB     | 2.0 ms | 2.0 ms          | 8.8 ms          | **4.6 ms**    | 1.5 ms | 2.5 ms       |
| 20       | 248 KB     | 2.8 ms | 1.0 ms          | 11.0 ms         | **4.8 ms**    | 3.9 ms | 3.6 ms       |
| 60       | 303 KB     | 3.5 ms | 1.0 ms          | 13.9 ms         | **5.2 ms**    | 2.2 ms | 3.8 ms       |
| 100      | 334 KB     | 3.8 ms | 0.9 ms          | 14.1 ms         | **6.5 ms**    | 3.5 ms | 4.8 ms       |

- A passive dispatch takes **4.8 ms with validation off and 6.0 ms with it on** [measured].
- **`stateHash` costs more per call than the clone.** It runs at every replay checkpoint, every
  save and every `replay:verify`, and full validation runs `canonicalJson` twice
  (`state/validate.ts:389`).
- **Raw game states contain `-0`**: 9 occurrences in 236 random-bot states [measured]. There was
  no `undefined` and no NaN. `cloneJson` normalises `-0` to `0` on every dispatch today.

Average cost of entering each phase [contaminated]: Agenda 5.5 ms, Negotiation 5.3, Resolution 6.7
(max 20), Aftermath 12.1 (max 28), Briefing 6.9, Election 7.8. Entering Agenda or Negotiation does
almost no game work, so most of that cost is the fixed per-dispatch copy.

**State growth in a passive game over 60 cycles:**

| Slice                                                 | Start -> cycle 60 |
| ----------------------------------------------------- | ----------------- |
| `laws.pipeline`                                       | 0 -> 20.9 KB      |
| `laws.enacted`                                        | 0 -> 19.7 KB      |
| `info` (reports 9 KB, rumors, front pages, attention) | 10 -> 31 KB       |
| `butterfly` (events 8 KB, sprouts)                    | 0 -> 10.8 KB      |
| `flags`                                               | 0 -> 9.9 KB       |
| `verbs`                                               | 0 -> 8.7 KB       |

Every byte of growth is paid on each clone, hash, view and save.

---

## 2. Proposals

"Outcome-neutral" means every golden (determinism, replays, M-gates) stays byte-identical **and**
the per-seed reference hashes from step 0.3 match.

### Tier A: engine hot path

#### A1. A cheap, JSON-exact per-dispatch copy _(approved to build)_

`dispatch` copies the world with `JSON.parse(JSON.stringify(state))` on every command.

**Option 1, building now: `fastClone`.** A recursive copy of arrays and plain objects that
reproduces the JSON round-trip **exactly**:

- drops keys whose value is `undefined`, a function or a symbol;
- turns array holes, `undefined`, functions and symbols inside arrays into `null`;
- turns `NaN` and `±Infinity` into `null`;
- **turns `-0` into `0`** (real states contain `-0`, see 1.2);
- keeps key insertion order;
- is `__proto__`-safe (`defineProperty` for that key).

Why exactness matters: release builds run with validation off (`client/src/session.ts:49`), so
today the round-trip is the only thing that cleans the state. A plain copy would let a stray
`undefined` or NaN survive, and `canonicalJson` throws on both (`save/canonical.ts:25,108`), so
every later save would fail. It would also keep `-0`. The hash prints `-0` as `0`, so the goldens
stay green, but `Object.is`, `1/x` or `Math.sign` could split outcomes unnoticed.

- **Scope:** a new export `fastClone` in `save/canonical.ts`, used only at `engine/index.ts:217`.
  `cloneJson` stays as it is for its other callers (tests, legend, and odds preview until A3
  removes that clone).
- **Measured gain of the copy itself: 3.7-4.1x faster** (3.4-4.6 ms -> 0.8-1.2 ms on 273-361 KB
  states).
- **Per-dispatch gain [estimate]:** about 35-50% for passive dispatch. **Not stated for the gates**
  until it is measured after the change.
- **Proof:**
  1. The per-seed final `stateHash` of the M1 and M4 reference shards (step 0.3) matches.
  2. Strict structural equality with `cloneJson` (`Object.is` on every leaf, same key order, same
     own keys) on 20-50 mid-game states taken from long runs, plus hand-made states containing
     NaN, ±Infinity, `-0`, `undefined`, sparse arrays, functions and a `__proto__` key. Use
     `toStrictEqual` or a custom walk, never `toEqual` (it ignores `undefined`) or `JSON.stringify`
     equality (it hides `-0`).
  3. The determinism golden and `replay:verify` are unchanged.
  4. A DECISIONS.md entry.
- A prototype (`clone-bench2.ts`) already passes item 2 on 236 random-bot states and on the edge
  cases.

**Option 2, later: copy-on-write per slice.** Clone only the top-level slices a command writes, and
share the rest. Bigger win, but each handler must declare its writes, and a missed declaration is a
silent aliasing bug. Build it only behind a dev-mode guard that diffs against a full copy. It must
be outcome-neutral.

**Not recommended:** Immer or proxies (adds a dependency, slower writes in sim-heavy phases).

#### A2. Reject commands before copying the world

The GameOver check already sits above the copy (`engine/index.ts:215`). The phase and payload
checks (`WrongPhase`, `InsufficientAttention`, unknown bill, ...) run on the draft after the copy,
so a rejected command still costs a full copy. Move the read-only checks above it. Small gain in
tests (the random bot was rejected 0 times in 6 seeds). Every misclick in the client saves one
copy. Outcome-neutral if the error codes and messages stay the same.

#### A3. Odds preview without a world copy, and cached in the client

- **Engine (the largest player-facing win, cheap):** `previewOdds` clones the whole world
  (`engine/odds-preview.ts:32`, 2.5-4.8 ms). `prepareVerb` is documented as pure
  (`verbs/pipeline.ts:297`), and the NPC loop already calls `prepareVerb` and `verbOdds` on the
  live draft with no copy (`actors/loop.ts:174-176`). So drop the clone, and add a test that
  `stateHash` is unchanged after previews across verbs and targets. The test must cover the
  player-only branches the NPC path never reaches: `checkAdaptation`, `tensionHint`,
  `outOfCharacter` and `planMission`.
- **Client:** `powermap.tsx` caches odds per view, but `wheel.tsx:223` and `OddsChip`
  (`drawer.tsx:307`) call `ui.odds` on every render. Move the cache into `GameSession.odds`, cleared
  on `send`.
- Outcome-neutral: previews never change state. Check that the displayed odds are identical.

#### A4. Prune the NPC decision loop (10% of CPU)

Each active actor scores every verb x target with `prepareVerb` + `verbOdds`, then **keeps its own
top 1, or its top `topK` if its competence is below `lowCompetence`, and picks at random among
those** (`actors/loop.ts:203-205`). There is no cross-actor "4th best".

- **Bound per actor:** skip `prepareVerb`/`verbOdds` for an option only when
  **`round2(bound) < kthBest`**.
  - `bound = max(gain, 0) - cost - risk + noise + adaptCap`, and `kthBest` is that actor's k-th
    best **rounded** utility so far (k = `topK` or 1).
  - `max(gain, 0)`: `fit = 1 - 0.15*vi` goes negative from verb index 7.
  - Round the bound: utilities are stored as `round2(utility)` and ties are broken by verb and
    target key (`actors/loop.ts:197-201`). A raw bound just below `kthBest` can round up into a
    tie that sorts inside the top k, so comparing the raw bound changes picks.
  - `adaptCap` is the state-dependent cap `capsOf(s, content).npcBonus`
    (`dossier/counters.ts:229`), not a content constant. `npcBonus` draws no RNG, so skipping it
    is safe.
  - **Test:** compare each actor's full top-k ranking with and without pruning, not only the
    final pick, plus the reference hashes.
- **Draw order:** draw the noise for every option _before_ the bound check. `prepareVerb` returns
  null only for unknown verbs (`verbs/pipeline.ts:304`), which the loop has already filtered out
  (`actors/loop.ts:151`), so this keeps the RNG draw order and the step is outcome-neutral.
- Also hoist per-actor work out of the inner loop: `extraVerbs.includes`, and the
  `reformSystem` target scan, which sorts all actors and scans all secrets for each actor.

#### A5. Parse condition strings once

`parseCondition(...)` runs on every evaluation (`difficulty/tension.ts:98`,
`dossier/counters.ts:209`, `dossier/index.ts`). Memoize parsed conditions by string, or parse them
at content compile time. Outcome-neutral, ~2%.

#### A6. Stop unbounded state growth

Audit the slices that grew in a passive game: dead bills left in `laws.pipeline`, full copies in
`laws.enacted`, `info.reports`/`frontPages`/`rumors` (keep N cycles, as a YAML tunable), and the
uncapped `butterfly.events`, `scenarios[*].history` (`scenarios/index.ts:216`) and
`quota.history`. **Not outcome-neutral by construction:** state hashes change, so this needs
regenerated goldens, a DECISIONS.md entry and a save migration (state version bump). It is the
only item that limits growth; A1 only cuts the constant per-dispatch cost.

#### A7. Skip replay recording for seeds that are not replayed

The M1 gate replays only seeds where `seed % 50 === 0` (`testkit/src/gate.ts:33`), yet it calls
`recordReplay` (which hashes at every tick) for all of them. Use a plain engine loop for the other
seeds. In `findNonJson`, build the path string only when there is a failure.

#### A8. A faster canonical writer (new)

`stateHash` (4.6-6.5 ms) costs more than the clone. `sortingReplacer` builds a new sorted object at
every node (`save/canonical.ts:120-123`). A direct writer that caches sorted key lists makes every
hash, save, `replay:verify` and full validation faster. **Proof:** byte-identical output against
`canonicalJson` on many states. If the bytes match, the goldens do not change.

### Tier B: test suite layout

#### B1. A fast tier and a gate tier _(approved to build)_

- **Commands:**
  - `pnpm test` = fast tier.
  - `pnpm test:gates` = full tier: `vitest run -c vitest.gates.config.ts`.
  - The gates config **must extend the base config**, or it loses `include`, `pool: 'forks'` and
    the 120 s timeouts. Without `include`, Vitest's default include would also collect the
    Playwright files in `packages/client/e2e/`. Write it as
    `mergeConfig(baseConfig, defineConfig({ test: { env: { MANDATE_GATES: 'full' } } }))`,
    importing `./vitest.config`.
  - Check that both tiers collect the same 58 files, for example by comparing
    `vitest list --filesOnly` output for each config.
  - Do not use an inline `MANDATE_GATES=full vitest run`: pnpm runs scripts through cmd.exe on
    local Windows, and cross-env is not installed.
- **Size switch:** a helper `gateSize(full, smoke)` in testkit, which reads
  `process.env.MANDATE_GATES`.

| File                                                                                  | Fast tier (`pnpm test`)                                                                                                   | Gate tier (`pnpm test:gates`)                                         |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `m1-gate-1..4`                                                                        | shard 1 only, **seeds 26-50** (25 seeds, **includes seed 50, so one replay is verified**)                                 | all M1 shards, 500 seeds in total (4 x 125 today, 8 x 62-63 after B4) |
| `m4-gate-1..4`                                                                        | shard 1 only, 5 seeds x 100 cycles; per-run invariants only; **betrayal ratio check skipped** (`m4-gate-1.test.ts:19-20`) | all 4 shards, ratio checked                                           |
| `m5-gate`                                                                             | full (one scenario, 24 s idle, shorter than the smoke M1 shard)                                                           | full                                                                  |
| `m6-gate`                                                                             | skipped (statistical band, 200 runs)                                                                                      | full                                                                  |
| `economy-fuzz`                                                                        | 1,000 sequences                                                                                                           | 10,000 sequences                                                      |
| `save-replay`                                                                         | 100 states, from a few long runs                                                                                          | 500 states                                                            |
| statistical band tests in `difficulty`, `secrets`, `rumors`, `scenarios`, `elections` | **those single tests** skipped with `it.skipIf(!FULL)`; the unit tests in the same files still run                        | full                                                                  |
| everything else                                                                       | full                                                                                                                      | full                                                                  |

- **Never shrink a band test.** It is either full-size or skipped, otherwise it goes flaky.
- **CI changes ship in the same commit as B1** (`.github/workflows/ci.yml`):
  - Rename the `check` step "Unit, property, integration, M1 gate" to "Unit, property,
    integration, smoke gates". It runs `pnpm test` on every push and PR.
  - Add a `gates` job running `pnpm test:gates` on pushes to `main`, the nightly `schedule` and
    `workflow_dispatch` (same pattern as the existing `soak` job), with `timeout-minutes`. Hosted
    runners have 2-4 vCPU, so expect a long job.
  - Add `timeout-minutes` to `check`.
  - Update the `ci` script in package.json if it should mean the full gate run.
- **DECISIONS.md entry:** PR CI no longer runs the full gates, so "CI green" in the Definition of
  Done now means smoke gates on PRs and full gates on main and nightly.
- **Expected effect:** the local `pnpm test` gets much shorter [estimate; measure after building].
  The full gate run is unchanged until Tier A lands.

#### B2. Compile content once per test run

`loadContent()` caches per process, but `pool: 'forks'` isolates the files, so the YAML is
compiled once per file (~0.4-0.5 s each [measured], ~25 CPU-seconds in total [estimate]).
`@mandate/content` already builds and exports `dist/bundle.json` (`packages/content/package.json`,
`"./bundle.json"`). Have `loadContent` read it when it is fresh. Decide freshness by a **hash of
the YAML bytes** stored next to the bundle, **not by file mtimes**: in a shared checkout an mtime
check can serve a stale bundle. Keep honouring `MANDATE_CONTENT_ROOT`.

#### B3. Build shared fixtures once per file

Several files rebuild worlds or whole runs for each test. Examples: `save-replay` produces 500
states from fresh runs, and `elections` re-inits 200 worlds per constitution. Build them once in a
`beforeAll`, and for save-replay take several states from each of a few long runs.

#### B4. Shorten the M1 tail

In the gate tier, split M1 into **8 shards of 62-63 seeds**, keeping a multiple of 50 in each
shard's range, or always replaying the last seed, so every shard verifies at least one replay.
Then measure. The idle run leaves 12 cores free for the last ~90 s. **Do not lower `maxForks`**
unless an idle measurement shows a gain: with 8 forks, fuzz, m6, save-replay and the other files
would queue behind the gates.

#### B5. A tight local loop

`pnpm test` _is_ the fast tier, so there is no separate `test:fast`. Document `vitest --changed`
and `vitest related <file>` in CLAUDE.md.

#### B6. Update the docs

Replace "~3 min" in CLAUDE.md with the idle figures for both tiers, after B1 lands. Note the
pattern: every new system makes each dispatch heavier, and the gates replay the full engine, so
the gate tier slows down with every milestone even when no tests are added.

### Tier C: sim harnesses

#### C1. Parallel `sim:balance` / `sim:soak` by default

`sim:balance` runs games one after another (~30 min). A throwaway 16-process split brought 40
seeds to ~10 min, only 3x from 16 processes. The likely limits are uneven work per bot and tier,
and contention. Build it in: `worker_threads`, one engine per worker, seeds split across
`os.availableParallelism() - 1`, and results merged in seed order so the report stays
deterministic. Do the same for `sim:soak`. **No combined figure is claimed**; measure after A1.

### Tier D: gameplay (what the player feels)

#### D1. Skip quiet phases: **on by default** (user decision, 2026-12-11)

A cycle takes 5 End Phase presses. With skipping on, End Phase keeps advancing while the new phase
is **quiet**.

- **Quiet rule:** a pure, unit-tested `isQuiet(view)` built only from real `FoggedView` fields,
  and **dependent on `view.phase`**. Each check applies only in a phase where the player can act on
  it: `Speech` and `Negotiate` work only in Negotiation (`engine/index.ts:411`, `:487`), `Amend`
  only before Resolution (`:388`), and no command acts on motions.
  - **Briefing, Agenda, Election:** never quiet (always stop).
  - **Negotiation:** not quiet if `pendingDecisions.length > 0`, `negotiations` has an open
    session, `formation !== null`, a bill in `legislature.bills` is in `Debate` (the speech
    window), or a bill has an amendment awaiting the player.
  - **Resolution, Aftermath:** not quiet only if `pendingDecisions.length > 0` (this covers
    ultimatums, which live in `pendingDecisions`).
  - **Any phase:** not quiet if `gameOver !== null`.
  - Do not check `legislature.motions`: no player command acts on them, so the check would block
    almost every skip.
- Agenda is the guaranteed window to act. Skipping Negotiation removes a second window to queue verbs, press and
  secret actions in that cycle. That is acceptable because Agenda allows the same, but the
  DECISIONS entry must say so.
- **Safety:**
  - Stop on any command error (`DecisionPending` at `engine/index.ts:230`, `GameOver`).
  - Cap the loop at 6 steps per press.
  - When leaving Negotiation, the engine auto-resolves unanswered decisions and refuses ultimatums
    (`engine/phases.ts:312-315`), so the "no pending decision" check must run before _every_
    AdvancePhase.
- **Shape:** `GameSession.advanceQuiet()` loops: dispatch, build a view, check `isQuiet`. It
  returns one snapshot, so the UI calls `setSnap` and renders once.
  - A step that fails mid-batch ends the loop, and its `lastErrors` are returned, so the error
    toast still shows (`main.tsx:480-488`).
  - The client never reads `lastEvents` today (`main.tsx:480-491`). If it ever does, concatenate
    the events of the batch.
- **Settings:** a toggle, on by default.
- **Tests:**
  - `e2e/determinism.spec.ts:29-33` expects exactly 5 Space presses to reach "Cycle 2", and the CI
    `browser` job runs it on every PR. Turn skipping off in that test, and add a separate e2e test
    with skipping on.
  - Settings are stored under `mandate.settings` (`settings.tsx:16`), so the test can preset them
    with `page.addInitScript`.
  - Unit-test `isQuiet` and the loop cap.
- Replays, saves and determinism are untouched: skipping is ordinary `AdvancePhase` commands.
- **DECISIONS.md entry now** (the default is already decided), not when D1 is built.

#### D2. Keep End Phase fast

One dispatch plus a view costs ~5-12 ms (worst case ~33 ms) in Node [contaminated], before Preact
renders, and WebView2 may be slower. With D1 on by default, one press runs **3-4 dispatch+view
steps** on the UI thread. `isQuiet` needs a view after each step. At 5-12 ms per dispatch plus
1.5-4 ms per view, that is about 20-60 ms per press [estimate], which can be felt.

- Build a view per step for the `isQuiet` check, but render once (one `setSnap`).
- If the measured cost matters, add a cheap core export `isQuietPhase(state)` that
  `GameSession` calls on its opaque state, so no full view is needed per step. The client still
  never imports `WorldState`. Unit-test that it agrees with `isQuiet(view)`.
- A1 cuts the constant cost of each dispatch. Only A6 limits growth over long runs.
- Measure End Phase in the .exe after D1. Move the engine to a Web Worker only if that measurement
  shows a felt delay.

#### D3. Odds in the wheel and drawer

See A3. Today this is the one place a player can feel the copying (opening a wheel category of
~8 verbs means ~8 world copies on the UI thread [estimate ~20-40 ms]).

---

## 3. Order

| Step | Item                                                            | Effort | Outcome-neutral?                    | Expected effect                                              |
| ---- | --------------------------------------------------------------- | ------ | ----------------------------------- | ------------------------------------------------------------ |
| 0    | Clean baseline in a worktree; reference hashes                  | S      | n/a                                 | trustworthy before/after                                     |
| 1    | B1 fast/gate tiers + CI job + DECISIONS entry                   | S      | yes                                 | short local `pnpm test` [measure]                            |
| 2    | A1 `fastClone` (JSON-exact)                                     | S      | yes, proven by reference hashes     | copy 3.7-4.1x faster [measured]; dispatch ~35-50% [estimate] |
| 3    | A3 odds preview without a clone + client cache; A2 early reject | S      | yes                                 | instant wheel and drawer odds                                |
| 4    | D1 skip quiet phases (on by default) + D2 single render         | M      | yes (client only)                   | fewer presses per cycle                                      |
| 5    | B2 + B3 content bundle reuse, shared fixtures                   | S-M    | yes                                 | less per-file setup                                          |
| 6    | A8 canonical writer                                             | M      | yes (byte-identical)                | faster hash, save, replay:verify                             |
| 7    | C1 parallel sims                                                | M      | yes (merge in seed order)           | shorter `sim:balance` [measure]                              |
| 8    | A5, A7 small items                                              | S      | yes                                 | a few %                                                      |
| 9    | A4 NPC loop bound                                               | M      | yes, if done as described           | up to ~10%                                                   |
| 10   | A6 state pruning                                                | M-L    | **no**: new goldens, save migration | slower state growth                                          |
| 11   | A1 option 2 copy-on-write                                       | L      | yes (aliasing guard required)       | further dispatch cut                                         |

For every step: before and after timings with the same script on an idle machine, the reference
hashes and goldens unchanged (**only step 10 is exempt**, and it gets a DECISIONS entry), and one
`pnpm test:gates` run before the commit.

## 4. Not worth doing

- **Turning validation off in tests.** It costs ~1.2 ms per passive dispatch (4.8 vs 6.0 ms)
  [measured] and catches real bugs. Its share at gate level is not measured on an idle machine.
- **Shrinking statistical band tests.** They go flaky; skip them in the fast tier instead.
- **Immer or persistent data structures.** They touch the whole core for less gain than A1 + A6.
- **A Web Worker now.** Revisit only if the D2 measurement shows a felt delay.
