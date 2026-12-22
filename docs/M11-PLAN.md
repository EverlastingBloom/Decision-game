# M11 build plan: slices 6, 7 and 8

The detailed plan for the rest of M11 (Content, Balance, Art, Audio, Polish). D-124 holds the short slice list; slices 1 to 5 are done. The spec (`docs/DESIGN.md`) wins on any conflict. `docs/PRODUCTION.md` holds the gap register and the beta checklist this plan closes.

Written 2026-12-23 against commit `00a07fc` and the menu, save and review work that landed the same day as `9079b3f` (D-119, D-133). The balance numbers are from `00a07fc`. Check line-level facts again before you build.

**How to read a sub-slice.** Each has a goal, what exists, files, steps, tests, a pass condition, and risks. A number marked **(proposed)** is mine, not the spec's: confirm it when the sub-slice lands and log it. Size is relative: S (a few files), M (one package), L (several packages).

## 1. Scope and gate

**In scope (section 21, M11):** balance sign-off; final storage, crash handling, logs and Run Report; accessibility and localization pass; audio; final art through an asset manifest; visual baselines; client performance.

**Gate (section 21):**

- The content linter is clean.
- Soak and balance are signed off per tier.
- The accessibility checklist passes.
- Visual baselines are recorded and updated deliberately.

**Out of scope:**

- Chaos Mode and Consequence Speed: postponed until after M12 (D-134).
- Sections 23 and 24.
- Code signing, offline installer, changelog and store text (M12).

## 2. Order

```text
P0  check the menu, save and review work that just landed (D-119, D-133)
 |
 +-- 6a measurement, and why nobody survives -> 6b -> 6c -> 6d -> 6e -> 6f sign-off
 |                                              ^
 +-- 7a rules hash (D-121) ---------------------+   (7a first, so tuning stops orphaning saves)
      |
      +-- 7b storage interface -> 7c desktop files -> 7d build ID, log, crash
                                                       -> 7e Run Report -> 7f CSP, dev tools
                                  |
                                  +-- 8a settings, keys, colourblind
                                       -> 8b strings and plurals -> 8c text views, screen reader
 8d harness (any time after P0) --------------------------------> 8g baselines recorded last
 8e audio (after 8a)      8f art manifest and art (any time)
```

| ID  | Sub-slice                                      | Size | Needs  | Owner session  | Moves goldens    |
| --- | ---------------------------------------------- | ---- | ------ | -------------- | ---------------- |
| P0  | Check the landed menu and save work            | S    | -      | Design, review | no               |
| 6a  | Balance measurement tools, baseline, diagnosis | M    | -      | engine         | no               |
| 6b  | Valdoria debt                                  | S    | 6a, 7a | engine         | yes              |
| 6c  | Military and donor income                      | M    | 6b     | engine         | yes              |
| 6d  | Competent and Random bands                     | L    | 6c     | engine         | yes              |
| 6e  | Unwinnable nations and packs                   | L    | 6d     | engine         | only if Valdoria |
| 6f  | Sign-off and nightly balance run               | S    | 6e     | engine         | no               |
| 7a  | Rules hash and save compatibility              | M    | P0     | engine         | yes, once        |
| 7b  | Storage interface with a memory cache          | M    | 7a     | Design         | no               |
| 7c  | Files on disk in the desktop build             | L    | 7b     | Design         | no               |
| 7d  | Build ID, log and crash handling               | L    | 7c     | Design         | strings only     |
| 7e  | Run Report and the explainability test         | M    | 7d     | engine, Design | no               |
| 7f  | CSP and developer tools                        | M    | 7d     | Design         | no               |
| 8a  | Settings, key remapping, colourblind mode      | L    | 7b     | Design         | strings only     |
| 8b  | String keys for content labels, plural rules   | L    | 7a, 8a | engine, Design | yes              |
| 8c  | Screen reader pass and text views              | M    | 8a, 8b | Design         | strings only     |
| 8d  | Visual test harness and frame budget           | M    | P0     | Design         | no               |
| 8e  | Audio                                          | L    | 8a     | Design         | strings only     |
| 8f  | Asset manifest and final art                   | L    | -      | art, Design    | no               |
| 8g  | Checklist, baselines, beta gate                | M    | all    | Design, engine | no               |

"Strings only" means the content hash moves today but no replay does once 7a is in: another reason to build 7a first.

**Rules while several sessions work:**

- Only one session at a time may hold a change that re-records goldens. Land it, then start the next.
- `main.tsx`, `session.ts`, `style.css` and `strings/en.yaml` are touched by almost every client sub-slice. Land those sub-slices one after another.
- Stage files by path. Read the last D-number right before you write one.

## 3. P0: check the work that just landed

The main menu, prologue, saves and the D-133 fixes were committed on 2026-12-23 as `9079b3f`. Slices 7 and 8 build on those files, so prove them first. The session that committed them reports that `pnpm ci` (728 tests, both replays), `test:coverage`, and the browser and pseudo-locale tests passed before the commit. Nobody has built the .exe from it.

**Steps:**

1. Run `pnpm desktop:build` from PowerShell. The .exe from 2026-12-20 is older than this commit.
2. In the release .exe: save, quit, start again, Continue. Then delete a save.
3. Look at the CI run for the commit. It is already on `origin/main`.
4. Commit `docs/PRODUCTION.md` and this plan. Tracked files already link to the first.

**Pass:** CI is green for `9079b3f`, and an .exe built from it can save and load.

## 4. Slice 6: balance sign-off

### Where balance stands

The section 17 targets, coded in `packages/cli/src/bin/sim-balance.ts` (`TARGETS`):

| Bot and length     | Observer  | Statesman | Realpolitik | Day 50   |
| ------------------ | --------- | --------- | ----------- | -------- |
| Competent, 5 terms | 55 to 70% | 30 to 45% | 10 to 25%   | 3 to 10% |
| Random, 3 terms    | 10 to 25% | below 8%  | below 2%    | below 1% |
| Habitual, 5 terms  | 25 to 45% | 10 to 25% | 3 to 12%    | below 4% |
| Oracle, 5 terms    | -         | over 70%  | -           | -        |

`sim-balance.ts` also holds the Oracle to 70% on Observer. The spec names only Statesman.

**Measured on 2026-12-23** on a clean copy of commit `00a07fc`. The number in brackets is D-120's, from before the M11 content.

Valdoria, 40 runs per cell:

| Bot              | Observer      | Statesman     | Realpolitik   | Day 50        |
| ---------------- | ------------- | ------------- | ------------- | ------------- |
| Competent        | 83% (85) high | 78% (75) high | 48% (48) high | 43% (38) high |
| Random           | 13% (20) in   | 10% (13) high | 10% (8) high  | 3% (3) high   |
| Habitual (force) | 0% (0) low    | 0% (0) low    | 0% (0) low    | 0% (0) in     |
| Oracle           | 93% (95) in   | 88% (90) in   | 68% (70)      | 63% (65)      |

Other nations, packs and one constitution, 20 runs per cell:

| Setup                                   | Tier        | Competent | Random | Oracle |
| --------------------------------------- | ----------- | --------- | ------ | ------ |
| **Ardesh**                              | every tier  | **0%**    | 0%     | **0%** |
| **Sarvenia**                            | every tier  | **0%**    | 0%     | **0%** |
| **Fragile Republic** (pack)             | Statesman   | **0%**    | 0%     | **0%** |
| Lunmark                                 | Observer    | 85%       | 35%    | 100%   |
| Lunmark                                 | Statesman   | 80%       | 35%    | 100%   |
| Lunmark                                 | Realpolitik | 50%       | 35%    | 80%    |
| Lunmark                                 | Day 50      | 65%       | 15%    | 75%    |
| Brinkmanship (pack, on Lunmark)         | Statesman   | 70%       | 25%    | 80%    |
| Ardesh with the parliamentary republic  | Statesman   | 15%       | 0%     | 5%     |
| Valdoria with the presidential republic | Statesman   | 30%       | 10%    | 35%    |

What this says:

1. **Two of the four nations and one of the two packs cannot be won by any bot, not even the Oracle, which sees the truth.** Section 17 calls that unfair: the Oracle must clear Statesman at 70%. Even at 20 runs this is certain; 0 of 20 puts the true rate below about 16%. It was not visible before, because the soaks check for errors, not for survival.
2. For Ardesh, both the nation and its constitution are at fault. The nation alone gives the Oracle 5%. The presidential republic alone cuts the Oracle on Valdoria from 88% to 35%, and half of those runs (10 of 20) end in a coup.
3. Lunmark is too easy, and its Day 50 looks easier than its Realpolitik (65% against 50%; 20 runs cannot settle that).
4. Valdoria has the same gaps as before: Competent is high on every tier and Habitual is at zero.
5. A person may do better than the bots, which use only a few of the 37 verbs. The bots are still the spec's measure.

**What is already known (do not re-learn it):**

- Tiered election noise alone moved nothing (D-102).
- Tiers barely change approval drift: Competent +1.5, Random -10, Passive -6 points (D-102).
- `incumbencyApproval` hits Random much harder than Competent (D-102).
- The habit bot loses because force costs approval, and because military capital has no income (D-102).
- **Your ruling (D-103):** the founding majority is luck. `foundingSwing` stays 0 on Observer and Statesman. No sub-slice below may change that.

### 6a. Measurement tools, baseline and diagnosis (M)

**Goal.** Numbers precise enough to sign off, for every nation and pack, with the reason each run was lost.

**What exists.** `sim-balance.ts` takes `--runs --start --bots --tiers --json --jobs`. `runGame` in `packages/cli/src/run.ts` already accepts `nation`, `pack` and `constitution`; `sim-balance` does not pass them. `sim-elect-probe.ts` shows seat and approval drift. `sim-soak.ts` has no check for stuck metrics.

**Why 40 runs are not enough.** At a 50% survival rate, 40 runs give a 95% interval of about 15 points either way: twice the width of a typical band. 400 runs give about 5 points. For "below 1%", 400 runs with no survivor still allow up to about 0.9%.

**Files:**

- `packages/cli/src/bin/sim-balance.ts`: new flags, intervals, extra columns.
- `packages/cli/src/stats.ts` (new): Wilson interval, pure.
- `packages/cli/src/bin/sim-soak.ts`: the anomaly check.
- `packages/testkit/test/balance-stats.test.ts` (new).
- `docs/BALANCE.md`: a "Balance pass 2" section.

**Steps:**

1. Add `--nation <id>`, `--pack <id>` and `--constitution <id>`; reject an unknown id with the list of valid ones.
2. Print the 95% Wilson interval beside each rate. Verdicts:
   - `in`: the rate is inside the band.
   - `low` or `high`: the rate is outside and the interval does not touch the band.
   - `unsure`: the rate is outside but the interval touches the band. Run more seeds.
3. For each cell add: mean approval change from the start, seat margin at each election, quota strikes, and the share of losses by cause and by term. These say which lever to pull.
4. Add `--check`: exit 1 when any cell is `low` or `high`.
5. Add the anomaly check section 20 requires (MUST, missing today) to `sim:soak --anomalies`: list every metric that sits at its clamp for more than 10 cycles in a row in more than 5% of runs, and exit 1 if there is one.
6. Record the baseline: 400 runs per cell on Valdoria; 100 per cell for the other three nations and both packs.
7. **Diagnose the zero-survival setups now**, before any tuning. For Ardesh, Sarvenia, Fragile Republic and Valdoria with the presidential republic, write down for 20 Oracle runs: the cycle of the loss, what ended it, and approval, stability, unrest, officers' discontent and seat margin for each cycle up to it. The repair belongs in 6e, but 6b to 6d must know which shared numbers those setups depend on.

**Commands** (the 40-run table took 202 seconds on 8 workers on 2026-12-23, so 400 runs take about 35 minutes):

```powershell
pnpm sim:balance --runs 400 --json runs/balance-valdoria.json
```

```powershell
pnpm sim:soak --runs 2000 --cycles 40 --coverage --anomalies
```

**Tests:** Wilson interval against known values (0 of 400, 200 of 400, 400 of 400); each verdict; a fixture where a metric sticks at its clamp is caught, and one that sticks for exactly 10 cycles is not.

**Pass:** the baseline table is in `BALANCE.md` with intervals and causes. No content has changed.

**Risk:** the anomaly check may flag several metrics at once. List them, then sort them into "broken" (fix in 6b to 6d) and "expected" (an allowlist in the script with a reason each).

### 6b. Valdoria debt (S)

**Goal.** The default nation never drifts into a debt crisis that no choice caused (section 15 telegraph rule).

**What exists.** D-131's 100-seed sweep with neutral policy found Valdoria over the test's 110% ceiling on seeds 8 (133%) and 62 (135%) after 100 cycles. `packages/testkit/test/economy.test.ts:86` samples five seeds and misses both. Sarvenia had the same fault and was fixed by narrowing its ranges.

**Files:** `packages/content/nations/valdoria.yaml`, `packages/testkit/test/economy.test.ts`, `docs/BALANCE.md`.

**Steps:**

1. Print seeds 8 and 62 cycle by cycle: debt, deficit, bond yield, growth. Find the cycle where interest cost overtakes growth.
2. Narrow the range that starts it. Candidates, in order: the top of `bondYield` (now 5.5), the top of `deficit` (3.0), the bottom of `gdpGrowth` (0.8), the top of `debtToGdp` (70). Change one at a time.
3. Widen the test: 100 seeds for each nation in the gate tier, five in the fast tier.
4. Re-record the goldens (section 7).

**Pass:** every nation stays between 0% and 110% on 100 seeds of neutral policy.

**Risk:** a changed range changes the starting world of every default seed. Seed-fixed tests may need new seeds. Change the seed, never the assertion, and say so in the D-entry.

### 6c. Military and donor income (M)

**Goal.** A force style and a dirty style can be played for a whole run. Today they stop when the starting capital is spent, and the force bot is gone after one term.

**What exists.** `packages/content/tunables/tunables.yaml`: `incomePerCycle: { public: 6, elite: 5, donor: 0, military: 0, foreign: 0 }`, start 20, cap 40. `phases.ts:103` already adds income for all five kinds, so this needs no engine code. Prices: `deploy` 6 military, `mission` and `purge` 4, `coup_proof` and `procure` 2, `bribe` 8 donor. The habitual bot falls back to `arrest` when it cannot pay (`bots.ts`). In the 2026-12-23 baseline it lasted 16 to 17 cycles on every tier, and a term is 16 cycles: most runs end at the first election. So income is probably not the main cause.

**Steps:**

1. Probe, 100 runs a cell, `--bots habitual:force,habitual:dirty,habitual:speed,habitual:spending,competent`: military income 1, 2, 3; donor income 1, 2, 3.
2. Choose the smallest income that lets each style act in at least half of its cycles **(proposed)**.
3. If Habitual is still at 0%, read the approval column from 6a for cycles 1 to 16. The next lever is the approval cost of the style's own verbs (`deploy`, `arrest`), one verb file at a time, until some runs pass the first election.
4. Update the bot's comment in `bots.ts`, which says there is no military income.
5. Check the section 16 rule: no style may fall below 25% average base success over a run. Nothing tests it today. Add it to `sim:adapt` as a printed column and an exit code.

**Files:** `tunables/tunables.yaml`, possibly `verbs/*.yaml`, `packages/testkit/src/bots.ts` (comment), `packages/cli/src/bin/sim-adapt.ts`, `docs/BALANCE.md`.

**Tests:** income is added and stops at the cap for all five kinds; the 25% floor at every adaptation setting.

**Pass:** Habitual (force) inside its band on Observer, Statesman and Realpolitik, or the closest reachable point with the reason written down for your decision in 6f.

**Risk:** more military capital also helps coup-proofing, so coups may become too rare. Compare the soak's coverage counts for `military_coup` before and after.

### 6d. Competent and Random bands (L)

**Goal.** Competent play fails more often on Observer and Statesman, and random play fails on every tier, without touching the founding draw.

**What exists.** The levers, all in YAML:

| Lever                                                  | Now                                | Expected to hit                      |
| ------------------------------------------------------ | ---------------------------------- | ------------------------------------ |
| `quotas.metrics[].base`, `perTerm`                     | approval 40 +2, stability 50 +2... | Both; judged once per term           |
| `tension.k` (`neglect` 8, `unmetDemand` 2, `relief` 8) | same on every tier                 | Random first (it ignores factions)   |
| `hiddenResistanceScale`                                | 0.8 / 1.0 / 1.2 / 1.4              | Both, through every check            |
| `cascadeCoupling`                                      | 0.8 / 1.0 / 1.2 / 1.4              | Both, late in a run                  |
| `politics.election.incumbencyApproval`                 | 0.06                               | Random far more than Competent       |
| Negotiation satisfaction and reservation               | `coalition/coalition.yaml`         | Competent (it always finds partners) |

**Order of attack.** Each step is one lever, one probe (100 runs, Competent, Random and Oracle, all tiers), and one line in `BALANCE.md`, kept or not:

1. **Tension.** Raise `neglect`, lower `relief`. Random ignores factions, so it should fall most.
2. **Negotiation.** The M5 gate showed that a bot that only accepts counters can still rebuild a majority. Raise what partners ask for (`reservation` in `coalition.yaml`).
3. **Quotas.** Raise the term 2 to 5 targets. First check in 6a's columns how often strikes happen at all: if Competent never misses, small rises do nothing.
4. **`incumbencyApproval`.** Last, and only if Random is still high.

**Stop rules:**

- Oracle must stay at 70% or higher on Statesman after every step. If it falls below, undo the step.
- Oracle minus Competent must not shrink on Statesman. A small gap means information has no value (section 17).
- After six kept levers without reaching a band, stop and bring you the table. The band or the bot may be wrong: the Competent bot is a script, not a person.

**Files:** `difficulty/difficulty.yaml`, `coalition/coalition.yaml`, `politics/politics.yaml`, `docs/BALANCE.md`.

**Tests that will move:** `difficulty.test.ts` (section 17 test 1 pins tension: 60 crossed by cycle 8 in at least 80% of runs, and under 60 in at least 90% when met every 3 cycles), `m5-gate.test.ts`, `m6-gate.test.ts`. These are spec bands, so tune inside them and never loosen them.

**Pass:** Competent and Random are `in` or `unsure` on all four tiers at 400 runs, or you accept the remaining distance in 6f.

### 6e. Unwinnable nations and packs (L)

**Goal.** No nation or pack is unwinnable or trivial by accident. Today Ardesh, Sarvenia and Fragile Republic are unwinnable for every bot, and Lunmark is close to trivial.

**What exists.** Until 2026-12-23 survival was only ever measured on Valdoria (D-131). The nation picker says what a nation is, not how hard it is (FAFO), so large differences would surprise the player.

**Rule (proposed, your decision Q2):** Valdoria must meet the bands. Every other nation and pack must have:

- Oracle at 70% or higher on Statesman;
- Competent on Statesman within 20 points of Valdoria;
- the tiers in order: Observer is easiest, Day 50 hardest.

**Steps:**

1. **Constitutions first**, because nations inherit them. Run each preset on Valdoria, 100 runs on Statesman, with the Oracle. The presidential republic is the known problem: find out why half of the Oracle's runs end in a coup. Not yet checked: what raises the officers' discontent there. The Competent and Oracle bots never use `coup_proof` or `purge`, so also test an Oracle that does; if that repairs it, the bot is at fault, not the preset.
2. **Ardesh.** Retest with the repaired constitution, then change its template. Suspects from its ranges: inflation 4 to 7, unemployment 7 to 11, a Gini of 40 to 47, corruption 45 to 60, and institutional trust of 30 to 45, all worse than Valdoria's.
3. **Sarvenia.** Oracle runs end after about 20 cycles, mostly by removal, so the first election and the cycles just after it decide it. Run it with the parliamentary republic, as was done for Ardesh, to split the nation from the semi-presidential preset. Its file calls it "the hardest of the four to keep"; hard is fine, impossible is not.
4. **Fragile Republic** is Sarvenia with the Levant preset, a protest wave already running, and worse starting numbers (`packs/fragile_republic.yaml`), so it cannot be repaired before Sarvenia. Then test three steps: Sarvenia with the Levant preset, plus the starting changes, plus the event weights. Uprisings end 30 to 40% of its Oracle and Competent runs.
5. **Lunmark.** Raise its difficulty through its own template: neighbours, party spread, the pensioners' demands.
6. After each change run 100 Oracle runs on Statesman. Do the full 200-run table only once a setup passes that.
7. Change a nation's own template or the pack, never a shared tunable. A shared change goes back to 6d and re-runs Valdoria.
8. Add a guard so this cannot return unseen: the gate tier plays 40 Oracle runs on Statesman for each nation and pack and fails under 40% survival **(proposed)**.

**Files:** `packages/content/nations/*.yaml`, `packages/content/constitutions/*.yaml`, `packages/content/packs/*.yaml`, `packages/testkit/test/nation-balance.test.ts` (new, the guard), `docs/BALANCE.md`.

**Tests:** the guard in step 8; `nations.test.ts` and `packs.test.ts` still pass. Changing a nation other than Valdoria moves the content hash but not the replays' final hashes.

**Pass:** a table with one row for each nation, pack and constitution, all inside the rule.

**Until this lands,** Ardesh, Sarvenia and Fragile Republic can be chosen on the new-game screen. Play the alpha playtest on Valdoria. Whether to hide the three until they are repaired is decision Q1.

### 6f. Sign-off and the nightly run (S)

**Steps:**

1. Final table: 400 runs per cell, seeds 1 to 400. Then a check on seeds 1001 to 1400, which were never used for tuning, to show the numbers were not fitted to the seeds.
2. `pnpm sim:soak --runs 2000 --cycles 40 --coverage --anomalies`: 0 failures, every scenario fires, no stuck metric.
3. Add `sim:balance` to the nightly CI job with `--json`, and upload the result as an artifact. Section 19 asks for this (CI step 7). `--check` stays off at night until one week of runs shows the verdicts are stable.
4. Write the D-entry: the final tunables, the table, every band missed and why.
5. **You sign off.** The gate says "balance sign-off per tier", so a band that is missed needs your decision, not mine.

**Files:** `.github/workflows/ci.yml`, `docs/BALANCE.md`, `docs/DECISIONS.md`, `docs/STATUS.md`, `docs/PRODUCTION.md` (soak and balance row).

**Pass:** the beta box "balance signed off" can be ticked with a D-number beside it.

## 5. Slice 7: storage, crashes, logs, Run Report

### 7a. Rules hash and save compatibility (M)

**Goal.** Build D-121. A text fix or a retuned number must never cost a player their save.

**What exists.** One `contentHash` over the whole bundle, strings included, built in `packages/testkit/src/index.ts:47` and `:56` as `hash64Hex(canonicalJson(bundle))`. Users: `serializeSave` and `deserializeSave` (`core/src/save/index.ts`), `recordReplay` and replay checking, `replay-verify.ts`, `determinism-golden.ts`, `sim-run.ts`, `main.tsx` (save summary and Build panel), `e2e/determinism.spec.ts`. `session.ts` passes `strictContent: import.meta.env.PROD`, which refuses.

**Files:**

- `packages/core/src/save/content-hash.ts` (new): `contentHashes(data): { rulesHash, stringsHash }`, pure. One function for every caller.
- `packages/content/schema/index.ts`: `ContentBundle` gains `rulesHash` and `stringsHash`. `contentHash` stays as the hash of everything, for diagnostics.
- `packages/testkit/src/index.ts`, the content cache, and the content build command.
- `packages/core/src/save/index.ts`, `packages/client/src/session.ts`, `menu.tsx` (the notice).
- `packages/cli/src/bin/replay-verify.ts`, `replay-record.ts`, `determinism-golden.ts`.

**Steps:**

1. Split the hash: take `strings` out of the data, hash the rest as `rulesHash`, hash `strings` as `stringsHash`.
2. New saves and replays write `rulesHash` **beside** `contentHash`. A save without `rulesHash` is an older save: treat it as "from an earlier version", so it warns and loads.
3. In `deserializeSave`, replace `strictContent` with `onContentMismatch: 'warn' | 'refuse'`. The client always passes `warn`. The replay tools always refuse.
4. Keep the order D-133 set: migrate, compare hashes, `structuralFault`, then the client's view check.
5. Add the missing-id check. A save can name a verb, flag, clause, scenario, sprout, event or nation that the bundle no longer has. Return a `SaveError` that lists the ids. This makes D-121 rule 3 visible in tests before a player meets it.
6. Support `deprecated: true` on verbs, clauses, scenarios, events and nations: it still loads and resolves, but it is never offered or spawned. Lint: a deprecated id may not appear in a template, pack or `request`.
7. Add `packages/content/ids.lock.json`: every id a state can hold. Lint fails when an id in the lock is missing from the content. Start enforcing it at the first outside playtest; until then it only prints. (It is JSON, so it does not change the hash.)
8. Re-record the goldens once.

**Tests (D-121 names the first four):**

- A changed string leaves `rulesHash` the same and changes `stringsHash`.
- A save made before a retuned number loads with one warning, and the next cycle plays.
- A save that holds a deprecated id loads.
- A save from a newer `STATE_VERSION` is refused.
- A save with no `rulesHash` loads with the warning.
- A save that names a removed id is refused with that id in the message.
- `replay:verify` passes after a string edit and fails after a tunable edit.

**Pass:** build a release .exe, save, change one string and one tunable, rebuild, and load the save. It must open with the plain notice.

**After it lands:** note the section 19 change in the D-entry (not in `DESIGN.md`), drop "UI strings too" from the goldens line in `CLAUDE.md`, and mark the policy row in `PRODUCTION.md` Done.

### 7b. Storage interface with a memory cache (M)

**Goal.** One interface that a browser store and a file store can both implement, with every failure reported.

**What exists.** `StorageAdapter` (`client/src/storage.ts`) is synchronous: `load`, `save`, `remove`. `webStorage.save` swallows every error. `saves.ts` works around that by reading back. `listSaves`, `latestSave`, `loadKnowledge` and `loadSettings` are called while components first render, so making them `async` would touch every screen.

**Design.** Keep reads synchronous and make writes asynchronous:

```ts
/** The device. Every write either lands completely or throws; it never half-writes. */
export interface StorageBackend {
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>; // throws StorageError
  append(name: string, line: string): Promise<void>;
  remove(name: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

export type StorageErrorCode = 'full' | 'denied' | 'missing' | 'corrupt' | 'unknown';
```

- `hydrate(backend)` runs once before `render(<App />, root)`. It loads the `profile` record and the save index into memory.
- `loadSettings`, `loadKnowledge` and `listSaves` read that memory, so component code stays the same.
- Save payloads are read only when a run is loaded.
- Every write goes through the existing `inOrder` queue, moved from `saves.ts` to `storage.ts` so profile and save writes share one order.

**Names on the device:**

| Name                          | Holds                                                              | Replaces                                   |
| ----------------------------- | ------------------------------------------------------------------ | ------------------------------------------ |
| `profile.json`                | `{ v: 1, settings, knowledge }` (section 19: one `profile` record) | `mandate.settings`, `mandate.knowledge.v1` |
| `saves/index.json`            | The save list, `{ v: 2, saves }`                                   | `mandate.saves.index.v1`                   |
| `saves/<id>.sav`              | The packed payload                                                 | `mandate.saves.data.<id>`                  |
| `saves/<id>.run`              | Setup and commands so far, packed; optional                        | new (7d)                                   |
| `logs/`, `crash/`, `reports/` | See 7d and 7e                                                      | new                                        |

**Steps:**

1. Add the interface, `memoryBackend` (tests) and `webBackend` (dev browser). The spec names `WebIndexedDB` for the web build; the game ships only as an .exe (D-053), so the dev browser keeps `localStorage` behind `webBackend`. Log that deviation.
2. Import the old keys on first start: read, write the new record, read it back, and only then set `importedFrom` in the profile. Leave the old keys in place for one release.
3. Move `saves.ts` to the backend. Keep `commit`'s order: new payload, index, then remove the old payload.
4. Rebuild a lost index. If `index.json` is missing or unreadable, list `saves/`, read each payload's header, and write a new index. Store the metadata inside each payload as well, so this works.
5. Show profile write failures in the same toast the save errors use. Today they vanish.
6. Update `saves.test.ts`, `settings.test.ts`, `storage.test.ts`, `determinism.spec.ts` and `pseudo.spec.ts`. The two e2e specs set `mandate.settings` in `localStorage` directly; the import in step 2 keeps them working, but move them to a helper.

**Tests:** each `StorageErrorCode` reaches the player as a sentence; import from every old key; import runs once; a crash between payload and index leaves the old save readable; a deleted index is rebuilt; two writes at once finish in order.

**Pass:** all existing save tests pass against `memoryBackend` and `webBackend` through one shared test table.

### 7c. Files on disk in the desktop build (L)

**Goal.** Section 19: saves are files, written to a temporary file and renamed, with the last three autosaves kept.

**What exists.** `main.rs` is a bare Tauri builder. `Cargo.toml` has only `tauri`. The client has no `@tauri-apps/api`; `menu.tsx:55` calls `window.__TAURI_INTERNALS__.invoke` directly. Capabilities: `core:default` and `core:window:allow-close`.

**Decision to log: own Rust commands, not the `fs` plugin (recommended).** The plugin would give the web side general file access that must be scoped, and I found no flush-to-disk step in the write calls we would use (check its current docs). Five small commands limited to one folder are easier to secure and can flush before the rename.

**Files:**

- `packages/client/src-tauri/src/store.rs` (new): `store_read`, `store_write`, `store_append`, `store_remove`, `store_list`.
- `src-tauri/src/main.rs`, `build.rs`, `capabilities/default.json`: register the commands and allow exactly these five.
- `packages/client/src/tauri.ts` (new): one typed `invoke` wrapper and `isDesktop()`. `menu.tsx` uses it as well.
- `packages/client/src/storage-tauri.ts` (new): `tauriBackend`.

**Rules for `store.rs`:**

1. The root is Tauri's app data folder, `%APPDATA%\com.mandate.game`. The web side sends a name, never a path.
2. A name must match `[a-z0-9_-]+(\.[a-z0-9]+)*`, with at most one folder from a fixed list (`saves`, `logs`, `crash`, `reports`). Refuse `..`, drive letters, back slashes, and Windows device names such as `con` and `nul`.
3. A write goes to `<name>.tmp` in the same folder, then `write_all`, `sync_all`, and a rename over the target. A rename within one folder replaces the old file in one step.
4. Before the rename, copy the old `profile.json` and `index.json` to `<name>.bak`. A read that finds a bad main file tries the `.bak`.
5. At start, delete leftover `.tmp` files.
6. Return error kinds that match `StorageErrorCode`; never return a full path, because it holds the Windows user name.
7. Limits: 32 MB for each file **(proposed)**.

**Steps:**

1. Write `store.rs` with Rust unit tests on a temporary folder.
2. Choose the backend at start: `isDesktop() ? tauriBackend : webBackend`.
3. Import from the WebView's `localStorage` through 7b's import. This is what carries over saves from builds you already played.
4. Finish pending saves before closing. Quit to desktop waits for the queue. The window's X button needs the same: handle the close request, wait for the queue for at most 2 seconds **(proposed)**, then close. This may need one more window permission; if so, put it in the same D-entry.
5. Check the uninstaller: saves must stay unless the player chooses to delete app data.
6. Allow only one running copy of the game. Two copies would write the same index. The simplest form is a lock file held open by the Rust side; the second copy shows a sentence and exits.

**Tests:**

- Rust: every bad name in rule 2 is refused; a write replaced halfway leaves the old file; a leftover `.tmp` is ignored; a bad main file falls back to `.bak`.
- TypeScript: `tauriBackend` against a fake `invoke`, through the shared table from 7b.
- By hand in the release .exe, recorded in `STATUS.md`: save; end the process from Task Manager during a Realpolitik autosave; restart; the newest or the one before it loads. Then a save file filled with zeros: the list shows it as unreadable and the game goes on. Then a read-only folder: the player sees the error.

**Pass:** the beta box for storage: files, temp-then-rename, three rotating autosaves, and a damaged file is skipped.

**Risks:**

- `cargo test` does not run in CI today (all jobs are Linux and never build the shell). Add a `windows-latest` job that runs `cargo test` and `pnpm desktop:build`. It also catches a broken desktop build early.
- Antivirus programs and cloud sync can hold a file open for a moment. Retry the rename three times with a short wait before reporting an error.

### 7d. Build ID, log and crash handling (L)

**Goal.** No failure ends in a frozen or blank window, and every failure can be reproduced from one file.

**What exists.** Nothing catches errors: no `window.onerror`, no `unhandledrejection`, no error boundary. `dispatch` is pure and returns a new state, so when it throws, `GameSession.state` still holds the last good one. `recordReplay` (`core/src/save/index.ts:495`) records commands from a fresh start only, and the client does not use it. Rust is built with `panic = "abort"`.

**Files:** `packages/client/src/build-id.ts`, `log.ts`, `crash.ts`, `crash-screen.tsx` (all new); `session.ts`; `main.tsx`; `vite.config.ts`; `src-tauri/src/main.rs`; `strings/en.yaml`; `packages/cli/src/bin/crash-replay.ts` (new); `packages/cli/src/bin/build-archive.ts` (new).

**Build ID:**

1. `vite.config.ts` defines `__BUILD_ID__` as version, short commit, and `-dirty` when the tree has changes. It is `dev` when git is not available.
2. Show it on the main menu and in Settings. Write it into save metadata, logs, reports and crash bundles.
3. `build-archive.ts` stores the compiled bundle for each release build at `archive/<buildId>/bundle.json.gz` (ignored by git). This closes "Reproducible tester bugs" in `PRODUCTION.md`.

**Log (section 19, MUST):**

- JSON lines: `{ t, level, kind, build, run, tick, data }`.
- A ring of the last 500 lines in memory; written to `logs/<start time>.jsonl` every 2 seconds, and at once on an error. Keep 10 files, 5 MB each **(proposed)**.
- Kinds: `boot`, `build`, `run.start`, `run.load`, `run.end`, `save.ok`, `save.fail`, `cmd.refused`, `longtask`, `error`.
- Never log the Windows user name, a full path, or text the player typed (manual notes).
- The event log (section 19: NDJSON beside the save) goes to `saves/<runId>.events.jsonl`, one line per game event. It holds hidden truth, so no screen may read it before the run ends.

**Commands beside the save.** `GameSession` keeps the setup and every accepted command. When it writes a save it also writes `<id>.run`. A load reads it back, so a loaded run can still produce a full replay. If `<id>.run` is missing, the save still loads and the log says the replay is partial.

**Crash handling:**

1. Catch four sources: an exception from the engine in `session.ts`, a Preact error boundary around `<App />`, `window.onerror`, and `unhandledrejection`.
2. A failed save write is not a crash. It keeps its toast.
3. In dev: stop, show the error, and offer the state dump and replay as files.
4. In release: the crash screen, in plain words from `t()`:
   - what happened, in one sentence, and that the report stays on this computer;
   - **Load the last save** (the newest save of this run that loads);
   - **Main menu**;
   - the report's file name and a button that copies it.
5. The bundle, `crash/<time>.json.gz`: build ID, rules hash, error and stack, the last 200 log lines, settings, setup and commands, and the last good state. Keep the newest five.
6. If the crash screen itself fails, show a fixed HTML message that needs no Preact and no strings from the bundle.
7. If the game crashes twice within 10 seconds of starting **(proposed)**, start at the main menu and do not load a run.
8. Rust: a panic hook writes `logs/panic.txt` before the abort.
9. `pnpm crash:replay <file> [--bundle <archived bundle>]` replays the commands and prints whether the same error comes back.

**Day 50 rule.** A crash must not cost the single life. The autosave is deleted only at `GameOver`, never by the crash path.

**Tests:**

- Each of the four sources reaches the crash screen once, not in a loop.
- The bundle from a forced engine error replays to the same error.
- A bundle contains no user name (test with a fake path in the stack).
- The state after a caught engine error equals the state before the command.
- A special build, `vite build --mode crashtest`, has a key that throws. Like the pseudo build, it is compiled out of release.

**Pass:** in a `crashtest` .exe, force each kind of crash, load the last save from the crash screen, and reproduce it with `crash:replay`.

### 7e. Run Report and the explainability test (M)

**Goal.** Section 19's Run Report, and section 1A test 3: `unexplainedOutcomes` is 0 over 1,000 soak runs. Neither exists today.

**Files:** `packages/core/src/report/run-report.ts` (new, pure); `packages/core/src/index.ts`; `packages/cli/src/run.ts`; `sim-soak.ts`; `session.ts`; `packages/testkit/test/run-report.test.ts` (new).

**Shape:**

```ts
interface RunReport {
  format: 'mandate-run-report';
  v: 1;
  build: string;
  rulesHash: string;
  setup: {
    seed: number;
    tier: string;
    adaptation: string;
    nation: string;
    constitution: string;
    pack: string | null;
  };
  end: { cause: string | null; tick: number; term: number };
  cycles: { tick: number; metrics: Record<string, number> }[]; // true values, one row per cycle
  scenarios: { def: string; outcome: string | null }[];
  counters: { id: string; fired: number }[]; // the ten that fired most
  quotas: { term: number; missed: string[]; strikes: number }[];
  fafo: {
    novelActionRate: number;
    learningYield: boolean;
    unexplainedOutcomes: number;
    probeUsedByCycle6: boolean;
    repeatFailures: number;
  };
}
```

**The five FAFO numbers (section 1A):**

| Metric                | How to compute it                                                                                                                                      | Target               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| `novelActionRate`     | Share of cycles with a verb, target kind and context not used before in this run. Context is the phase plus whether a crisis is running **(proposed)** | 35% in cycles 1 to 3 |
| `learningYield`       | `postMortem.knowledgeUnlocked` is not empty                                                                                                            | 80% of game-overs    |
| `unexplainedOutcomes` | Events whose `causedBy` chain does not reach a player command, an NPC action, or a declared root                                                       | exactly 0            |
| `probeUsedByCycle6`   | A verb tagged `probe` with `side: 'player'` by the sixth cycle                                                                                         | 60% of runs          |
| `repeatFailures`      | Three failures in a row with the same verb, target archetype and context                                                                               | falling over runs    |

**Steps:**

1. Write a recorder that takes each dispatch's events and keeps small totals. The state keeps only the last 500 events, so the report cannot be built from the state at the end.
2. Declare root causes in one list: `PhaseAdvanced`, `CycleStarted`, systemic events, world shocks, elections on the calendar. Each needs a one-line reason.
3. Run it, and expect failures at first. Fix each by passing the cause at the place that emits the event, not by adding to the list.
4. The client writes `reports/<runId>.json` at `GameOver` or `Resign`. After a load, the recorder is rebuilt from `<id>.run` by replaying it.
5. The CLI: `sim:soak --report <folder>` writes one report for each run and a summary.
6. Add the explainability check to the nightly soak.

**Tests:** a hand-built chain with one missing cause gives exactly 1; the report is identical for two runs of the same seed; a report from a loaded run equals the report from the same run played without loading.

**Pass:** 1,000 soak runs with `unexplainedOutcomes` at 0.

**Risk:** rebuilding the recorder replays the whole run at about 15 to 20 ms per cycle, so an 80-cycle run needs one to two seconds. Do it after the run is on screen, or store the recorder's totals in `<id>.run` and skip the replay. Prefer the second.

### 7f. CSP and developer tools (M)

**CSP (release blocker).** `tauri.conf.json` has `"csp": null`. Start from this and loosen it only when something breaks:

```text
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:;
connect-src 'self' ipc: http://ipc.localhost; object-src 'none'; base-uri 'none'
```

- `img-src data:` is needed: `people.tsx:48` turns portraits into data URLs.
- Try it without `'unsafe-inline'`: Preact sets styles through the DOM, which CSP allows, and nothing in `client/src` uses `innerHTML` or `eval`.
- `pixi.js` builds functions from text, which a strict `script-src` blocks. It is unused, so removing it (8f) also removes the problem.
- Put Vite's dev server exceptions in `devCsp`, not in the release policy.

**Test:** a release .exe with the policy opens every room, draws portraits and fonts, saves and loads, with no CSP errors in the log.

**Developer tools (section 19: MUST in dev builds, stripped from release).** Built today: the Dossier Inspector (F9), the end-run key (F10), and nine `Debug` operations in `core/src/engine/debug.ts`. Still missing, in the order they help slices 6 to 8:

| Tool                 | What it needs                                                                           | Status now      |
| -------------------- | --------------------------------------------------------------------------------------- | --------------- |
| Debug console        | A panel over `Debug` operations; new ones: `skip`, `plant`, `trigger`, `reveal`, `give` | Operations only |
| Check inspector      | Keep the last 50 checks with their terms and the RNG key                                | Missing         |
| Event log viewer     | The recorder from 7e; filter by actor, kind and domain; follow `causedBy`               | Missing         |
| State inspector      | A tree with search, and a difference between two cycles                                 | Missing         |
| Time travel          | `<id>.run` from 7d: replay to the chosen cycle                                          | Missing         |
| Truth overlay        | True values beside the fogged ones                                                      | Missing         |
| RNG stream inspector | Counts and last draws for each stream                                                   | Missing         |

All go in `packages/client/src/dev/`, loaded with a dynamic import behind `import.meta.env.DEV`. **Test:** the release bundle contains no text from `src/dev`.

Your decision Q5: build all seven, or only the first three now.

## 6. Slice 8: accessibility, localization, audio, art, baselines

### 8a. Settings, key remapping, colourblind mode (L)

**What exists.** `Settings` in `settings.tsx`: `scale` (100 to 200), `contrast`, `calm`, `crt`, `skipQuiet`. Keys are written into `onKey` in `main.tsx`: 1 to 6 for rooms, Space and Enter to end the phase, Escape to go back. Party colours come from `PARTY_PALETTE` in `ui.tsx`, eight colours by party id. `PartyDot` is a plain coloured dot. The chamber already draws whip states as patterns.

**Settings the spec requires (section 18):**

| Setting             | Today           | Work                                                                                             |
| ------------------- | --------------- | ------------------------------------------------------------------------------------------------ |
| UI scale            | Yes             | -                                                                                                |
| Text size, 100-200% | No              | A root font-size factor, separate from scale. Convert fixed `px` text sizes in `style.css` first |
| `reduceMotion`      | Yes (`calm`)    | -                                                                                                |
| `highContrast`      | Yes             | Check every screen, menus included                                                               |
| CRT off             | Yes             | -                                                                                                |
| Screen shake off    | No shake exists | Add the setting only if a shake is added; `calm` must always stop it                             |
| `colorblind`        | No              | Below                                                                                            |
| Audio captions      | No audio        | With 8e                                                                                          |
| Keyboard-only play  | One cycle       | Below                                                                                            |

**Colourblind mode:**

1. Give each party index a pattern as well as a colour: solid, stripes in two directions, dots, crosshatch, checks, horizontal bars, vertical bars. One `partyStyle(id)` returns both; `partyColours` becomes a wrapper around it.
2. Use the pattern in every place that shows a party colour: `PartyDot`, chamber seats, the Power Map (three places), coalition bars, law and vote panels.
3. A chamber seat already carries a whip pattern, so party and whip need two channels: party on the seat's fill, whip on its border or glyph.
4. More than eight parties repeat colours today. The pattern index must shift for the ninth party on, so no two parties look the same. The Levant preset adds two extra parties (`fragmentation.extraParties: 2`), so check whether it reaches nine.
5. Test the palette with the simulator in `art/scripts/palette.cjs`.

**Key remapping:**

1. `packages/client/src/keys.ts` (new): a table of actions with default keys, and `actionFor(event)`. Section 18 calls this `InputMap`.
2. `onKey`, the prologue, menus and the action wheel ask the table. Hotkey hints in tooltips and How to Play read it as well.
3. A Controls tab in Settings: press a key to assign it, refuse a key that is already used, and a reset button. Escape stays fixed so nobody can lock themselves out.

**Keyboard reach.** List every action in the game and do each without a mouse: the action wheel, map targets, plan editor, bill sliders, summit moves, save slots. Fix what cannot be done. Extend `determinism.spec.ts` with a keyboard-only test that opens each room, uses a verb from the wheel, and saves.

**Tests:** settings version 1 loads into version 2 with nothing lost; every action has a key and no two share one; `partyStyle` never repeats for 16 parties; a remapped key works after a restart.

**Pass:** `test:pseudo` passes with text size and scale both at 200%. If that is not reachable on a 960 x 600 window, set a maximum for the two combined and log it.

### 8b. String keys for content labels, plural rules (L)

**What exists.** All interface text is in `strings/en.yaml`. Verb labels and bill and clause titles are written in English inside the content files (D-126), against section 19 ("content references string keys"). Counts use forms such as `{n} decision(s)` and `{n} people know`, which are wrong for 1 or cannot be translated.

**Steps:**

1. **Plurals.** Add `tn(key, n, vars)`, which picks `key.one`, `key.other` and so on with `Intl.PluralRules`. Lint: a key used with `tn` has at least `one` and `other`. Convert each `{n}` string that counts things.
2. **Content labels.** Derive the key from the id: `verb.<id>.label`, `clause.<id>.title`, `template.<id>.title`. Move the English into `en.yaml` with a script, and remove the fields from the YAML. Lint: every id has its key.
3. The view and the post-mortem return ids and parameters, not finished sentences. `originOf` in `scenarios/postmortem.ts` builds sentences such as `` `${verb} on ${target}` ``; return the parts and let the client build the text.
4. Bump `CONTENT_SCHEMA_VERSION` to 13.
5. The pseudo build's report of plain text (`PSEUDO_PLAIN=<file>`) must list only names of people, parties, nations and regions. Make that an assertion.
6. Silkscreen has no accented letters. Choose a fallback for headings on purpose (art session).

**State change.** `Bill.title` is a string in the state (`state/types.ts:880`), so saves hold English text. Store the template or clause ids and work the title out when it is shown. That is a shape change: bump `STATE_VERSION`, add a migration, and test it with an old save.

**Tests:** `tn` for 0, 1, 2 and 5 in English, and with Polish rules as a harder case; the label lint; the migration; both goldens are re-recorded once, for the `Bill` change.

**Pass:** no English in `packages/content` outside `strings/`, except names and comments.

**Risk:** this touches 37 verb files, 71 clauses and 25 templates. Do it when no other session has content edits open.

### 8c. Screen reader pass and text views (M)

**What exists.** Dialog roles on the drawer, menus, settings and post-mortem; live regions for toasts, the shock line and the save chip. The Power Map is an SVG, and the chamber is seats.

**Steps:**

1. **Announce** each phase change, each verb outcome and each new decision in one polite live region, in the order they happen. Today a screen reader hears only toasts and shocks.
2. **Focus:** when a dialog opens, focus moves into it, stays there, and returns to the control that opened it. Write one `useDialog` hook and use it in every dialog.
3. **Text views** (section 18: "a text-only version of key screens"). A setting, "Show screens as text", swaps in lists and tables for the Power Map, Parliament, Negotiation, and the telemetry terminal. Build them from the same view data. The fog rules apply: an unknown number reads "unknown".
4. Every icon button has a name from `t()`.

**Tests:** add `@axe-core/playwright` (dev only) and scan every room, tab and dialog: no serious or critical findings. A test plays one cycle using only roles and names.

**Pass:** one full cycle with Windows Narrator in the .exe, done by a person and written up in `STATUS.md`.

### 8d. Visual test harness and frame budget (M)

**Harness:**

1. `packages/client/playwright.visual.config.ts` and `e2e/visual.spec.ts`; `pnpm test:visual`.
2. Fixed seed 7, `calm: true`, fonts loaded, 1920 x 1080, a frozen clock for save dates. Limit: `maxDiffPixelRatio: 0.005` (section 18: under 0.5%).
3. Screens the spec names: Desk (the Power Map), Parliament, Negotiation, Telemetry. Add: main menu, new game, World room, Post-Mortem, and Desk at 200% and in high contrast **(proposed)**.
4. **Run it on `windows-latest` with `channel: 'msedge'`.** Text draws differently on Linux, and players use WebView2 on Windows. Baselines made on Linux would test the wrong thing.
5. Baselines are PNG files in git (`*.png binary` is already set). `pnpm test:visual --update-snapshots` is the only way to change them, in a commit that says why.
6. Build the harness now with two screens to prove it is stable. Record the full set only in 8g, after the art lands.

**Frame budget (section 18: 60 fps at 1080p; proposed: no input handler over 50 ms):**

1. `pnpm test:perf`: in Edge, open every room of a cycle-40 save, open the wheel, drag the map. Record frame times and long tasks.
2. Report the 95th percentile frame time and the slowest input.
3. In CI, compare only against a loose limit, because CI machines have no real graphics card. The true check is on the dev laptop, by hand, once for each beta build.
4. Known costs: `dispatch` copies the world (about 1 ms late in a run, D-133), and one phase can take up to the worst bench cycle. If End Phase passes 50 ms, move the engine into a Web Worker. That is a large change, so measure first.

**Pass:** two baselines are stable over 20 runs in CI; the frame table is in `STATUS.md`.

### 8e. Audio (L)

**What exists.** Nothing. The spec marks audio SHOULD and allows procedural WebAudio for v1. `PRODUCTION.md` asks for Master, Music, SFX and UI volume, and a mute when the window loses focus.

**Rule: sound must not leak what the player cannot know.** Section 18 lets the tension layer rise with `UP` and `CRI`. The CRI is hidden in the view (D-122), so music driven by it would tell the player about a coup nobody has warned them of. The mixer reads only `FoggedView`. Log this change from the spec (your decision Q6).

**Files:** `packages/client/src/audio/bus.ts` (volumes), `mix.ts` (pure: view to layer levels), `synth.ts` (procedural instruments), `cues.ts` (event to sound and caption), `captions.tsx`; `settings.tsx`; `strings/en.yaml`; `docs/ASSETS.md`.

**Music layers:**

| Layer     | Plays when                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------- |
| Base      | Always                                                                                                    |
| Tension   | Shown unrest, a visible uprising's crowds, the escalation rung, and warnings already printed in the press |
| Crisis    | A decision with a deadline is open                                                                        |
| Heartbeat | Shown stability is low                                                                                    |

**Sound effects (section 18):** phone, stamp, gavel, camera flash, door, paper, typewriter, crowd murmur and chant, siren, distant gunfire. Map each to an event the player can already see. An effect for a hidden event is a leak, so the map is a fixed list, and anything not on it is silent.

**Steps:**

1. The bus: Master into Music, SFX and UI, with a limiter at the end so sounds cannot clip.
2. Start audio on the first click or key; browsers block it before that. Fade out on blur when the mute setting is on.
3. `mix.ts` with tests, before any sound exists.
4. The instruments and effects, one at a time, with a dev page that plays each.
5. Captions: a short line for each effect and each change of music layer ("Crowd chanting outside"), off by default. They come from the same visible event, so they leak nothing either.
6. Volume 0 on Music and SFX must stop the work, not only silence it.

**Tests:** `mixFor(view)` gives the same result for two states that differ only in hidden values (the leak test); every cue has a caption key; every mapped event is visible to the player; volumes save and load.

**Pass:** you play one term with sound and approve it. The game is fully playable with sound off.

### 8f. Asset manifest and final art (L)

**What exists.** Busts are drawn by code (`portrait.ts`, checked against `art/scripts/busts.cjs`). Icons, map and rooms are SVG and CSS. There is no manifest. `desk.ts` (109 lines, PixiJS) is imported by nothing, and `pixi.js` is an unused dependency.

**Manifest:**

1. `packages/content/art/manifest.json`: `{ id, file, w, h, frames?, palette, source, licence }`. It is JSON, so it does not change the content hash.
2. `packages/client/src/art.ts`: `art(id)` returns the image or `null`; a caller that gets `null` draws what it draws today. This keeps section 18 test 2: the game runs with no art files at all.
3. A check in `content:lint`: every file is in the manifest and the reverse, the size matches, every pixel is in the 32-colour palette, and every entry is in `docs/ASSETS.md`.

**Art, in order of what the player sees most:** newspaper mastheads (one for each outlet) and front-page pictures; room backdrops; the menu and prologue; event card pictures by domain; faction and nation emblems.

**Workflow** is in `art/CLAUDE.md`: brief, 2 to 4 concepts for you to pick from, final, check in the .exe, record in `ASSETS.md`.

**Portrait parts (0 of 150).** The inventory counts files in `portrait_parts/`, but the game composes busts from parts in code. Your decision Q4. I recommend counting the distinct parts in `portrait.ts`, reporting that number in `content:lint`, and adding parts until it reaches 150, instead of redrawing them as files.

**PixiJS.** The redesign (D-106) replaced the Pixi canvas with SVG and DOM. I recommend removing `desk.ts` and `pixi.js` in this slice and logging that section 2's "Scene rendering: PixiJS" is replaced. It also makes the strict CSP simpler (7f).

**Tests:** delete `packages/content/art/*.png` in a scratch copy and run `test:browser`: it passes. The manifest lint fails on a wrong size, a stray colour and a missing record.

### 8g. Checklist, baselines, beta gate (M)

1. Fix what the earlier sub-slices left open. No new features.
2. Accessibility checklist: each line of section 18's list and the Game Accessibility Guidelines "basic" tier, with pass or fail and how it was checked, in `docs/ACCESSIBILITY.md` (new).
3. Record the full set of visual baselines on the final art. Look at every image before you commit it.
4. Run the beta list in `PRODUCTION.md` on a release .exe and record each result in `STATUS.md`.
5. Play one full term on each tier in the .exe, or have testers do it. This is also the first outside playtest, so 7a and 7c must be in it, and `ids.lock.json` starts to be enforced here.

**Pass:** every beta box is ticked, or has a D-number that says why not.

## 7. Every slice: the closing routine

1. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`.
2. After any `.yaml` edit under `packages/content` (after 7a, not for strings):

   ```powershell
   pnpm determinism:golden
   ```

   ```powershell
   pnpm replay:record --seed 1 --cycles 20
   ```

   ```powershell
   pnpm replay:record --seed 2 --cycles 40
   ```

3. `pnpm ci`. For client work also `pnpm test:browser`, `pnpm test:pseudo`, and `pnpm desktop:build` from PowerShell, then try the change in the .exe.
4. Write the D-entry, update `STATUS.md`, the `PRODUCTION.md` rows and the package README in the same commit.

## 8. Decisions I need from you

None of these is decided. Each lists what I recommend and when the answer is needed.

| #   | Question                                                                                                                                                             | Recommendation                                                                                                                                                        | Needed before        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Q1  | Hide Ardesh, Sarvenia and Fragile Republic from the new-game screen until 6e repairs them?                                                                           | Yes, before anyone else plays. For your own test, just use Valdoria                                                                                                   | Any outside playtest |
| Q2  | How close must the other nations and packs be to Valdoria?                                                                                                           | The rule in 6e                                                                                                                                                        | 6e                   |
| Q3  | Three screens from section 18 were never built and never logged: **Relationship Web**, **Court Chamber**, **Dark Alley / Back Channel**. Build, replace or postpone? | The Power Map's ties lens may already cover the Relationship Web, so accept it after a check. Postpone the other two: scope is frozen, and their verbs work elsewhere | 8c                   |
| Q4  | What counts as a portrait part?                                                                                                                                      | Parts in code (8f)                                                                                                                                                    | 8f                   |
| Q5  | Which developer tools now?                                                                                                                                           | Console, check inspector and event log viewer; the rest in M12                                                                                                        | 7f                   |
| Q6  | May the music ignore the hidden coup risk?                                                                                                                           | Yes: visible information only                                                                                                                                         | 8e                   |
| Q7  | Section 22 suggests 8 to 20 foreign nations; the game generates 4. Keep 4?                                                                                           | Keep 4 for v1 and log it. More nations cost time in each cycle and add little on screen                                                                               | 6e                   |
| Q8  | Controller and Steam Deck support?                                                                                                                                   | Not in v1. `keys.ts` keeps it possible later                                                                                                                          | 8a                   |

Two smaller gaps from M7 also have no decision: seat-level member cards in the chamber, and the "Buyable" whip state, which core computes (`politics/whip.ts`) but the client does not show. I would build both in 8a, because the chamber's seats change there anyway.

## 9. Main risks

| Risk                                                      | What to do                                                                                  |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| The landed menu and save work has a fault nobody has seen | P0 first; nothing in slice 7 or 8a starts before it                                         |
| Balance tuning never ends                                 | One lever per probe, the stop rules in 6d, and your sign-off in 6f                          |
| Tuning fits the seeds, not the game                       | The check on unused seeds in 6f                                                             |
| Making Valdoria harder (6d) makes the weak nations worse  | 6a finds the shared numbers first; 6e comes after 6d and works in each nation's own file    |
| Bots pass the bands but the game is not fun               | Your playtest, and Run Reports from testers (7e). The bands are a floor, not proof          |
| Moving saves to files loses a save                        | Import, read back, and keep the old keys for one release (7b, 7c)                           |
| Two sessions edit `main.tsx` or `en.yaml` at once         | The one-at-a-time rule in section 2                                                         |
| Screenshots fail at random                                | Windows and Edge only, fixed seed, no motion, and 20 stable runs before they block a commit |
| The desktop build breaks without anyone noticing          | The new Windows CI job in 7c                                                                |
