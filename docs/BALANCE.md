# Balance and Tunables

All tunables live in `packages/content/` (validated by zod). This file records what they mean and how they were tuned.

## Current tunables (M1)

| Tunable                   | Value                                                 | Source                                                         |
| ------------------------- | ----------------------------------------------------- | -------------------------------------------------------------- |
| `engine.cyclesPerTerm`    | 16                                                    | section 3                                                      |
| `engine.economySubsteps`  | 3                                                     | section 3                                                      |
| `engine.eventBusMaxDepth` | 8                                                     | section 3                                                      |
| `engine.eventLogWindow`   | 500                                                   | section 22                                                     |
| `engine.memoryRingSize`   | 64                                                    | section 7                                                      |
| `player.attentionMax`     | 3                                                     | placeholder                                                    |
| `player.capitalCaps`      | public 60, elite 60, donor 40, military 40, foreign 0 | Y6 placeholder                                                 |
| `player.incomePerCycle`   | public 6, elite 5                                     | placeholder (no spending until M4, so caps are hit by cycle 6) |
| `flags.replantGain`       | 0.5                                                   | section 15 (diminishing returns)                               |
| `fog.noiseByLevel`        | 1.0, 0.6, 0.3, 0.1, 0.0                               | section 14                                                     |
| `run.terms`               | 5                                                     | open question 6                                                |

## Balance targets (section 17)

| Tier        | Competent bot survives 5 terms | Random bot survives 3 terms | Habitual bot survives 5 terms |
| ----------- | ------------------------------ | --------------------------- | ----------------------------- |
| Observer    | 55 to 70%                      | 10 to 25%                   | 25 to 45%                     |
| Statesman   | 30 to 45%                      | below 8%                    | 10 to 25%                     |
| Realpolitik | 10 to 25%                      | below 2%                    | 3 to 12%                      |
| Day 50      | 3 to 10%                       | below 1%                    | below 4%                      |

Not measurable yet: there is no failure path until M3 (elections, confidence) and M6 (scenarios).

## Tuning history

- 2026-11-11: initial values. Harness not yet meaningful.

## M2 economy and checks

Coefficients live in `packages/content/economy/economy.yaml` (with units in comments), indices in `telemetry/telemetry.yaml`, check tables in `checks/checks.yaml`.

| Tunable                   | Value                                                 | Note                                                  |
| ------------------------- | ----------------------------------------------------- | ----------------------------------------------------- |
| r\* (`neutralRealRate`)   | 0.75 to 1.25                                          | below potential growth so neutral debt is near-stable |
| template deficit          | 1 to 3%                                               | was 1.5 to 4%: neutral run spiralled                  |
| `bonds.minPremium`        | 0.3                                                   | spread never negative                                 |
| spiral warning            | debt/GDP > 80, yield > nominal growth for 6 sub-steps | cooldown 4 cycles                                     |
| rollover failure          | yield ≥ 14%, after an earlier warning                 | telegraph rule                                        |
| check `k`, `pMin`, `pMax` | 18, 0.03, 0.97                                        | section 5                                             |
| intel by observation      | 0, 1.5, 3, 4.5, 6                                     | level 2 = +3 (worked example)                         |

## Tuning history

- 2026-11-11 (M2): first calibration with r* = 2% took neutral debt/GDP from 47% to 102% in 80 cycles. r* moved to ~1% and deficits trimmed: neutral now 47% → ~60%, inflation converges to target, approval steady.

## M3 politics

Tables live in `packages/content/politics/politics.yaml` and `constitutions/`.

| Tunable                         | Value                                                                | Note                                                                                 |
| ------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| election `noise`                | 0.3 utility at volatility 50                                         | swings of a few points per election                                                  |
| `districtLean` / `regionalLean` | 0.6 / 0.3                                                            | geography; without them FPTP gave one party 297 of 300 seats                         |
| `calibrationIterations`         | 12                                                                   | founding vote matches template popularity                                            |
| incumbency                      | 0.03 per approval point, 0.01 per EHI point, vs the start of the run | neutral play is neutral at the polls                                                 |
| whip weights                    | ideoFit 3, partyWhip 4, constituency 1.5, deal 2, trust 1            | archetype overrides for zealots, fixers, survivors, technocrats, soldiers, reformers |
| opposition                      | approval < 38 (or < 45 vs a minority), 35% of seats, cooldown 6      |                                                                                      |
| CRI discontent weight           | 0.6 (was 0.5)                                                        | discontent 80 → CRI > 60 on every seed                                               |

- 2026-11-11 (M3): first version let the most central party take 42-52% of the vote and, under FPTP, 297/300 seats. Fixed with appeal calibration, district lean, and anchored incumbency. Random-bot runs now lose the first election about 20% of the time.

## M4 verbs and actors

Tables live in `packages/content/verbengine/verbengine.yaml`, `actors/actors.yaml`, `synergies/synergies.yaml`, and the verb files in `verbs/`.

| Tunable                            | Value                                   | Note                                                                   |
| ---------------------------------- | --------------------------------------- | ---------------------------------------------------------------------- |
| exposure: p(seen)                  | E/100 x (0.5 + observer strength/100)   | E = verb base + illegality + synergies + tier shift - poker face       |
| exposure: p(attributed given seen) | 0.25 + 0.006 x strength                 | face-to-face verbs (`targetAware`) are always attributed by the target |
| executor chain to the player       | 0.35                                    | Y3: proxies hide the leader most of the time                           |
| learning budget                    | ticks 1 and 2, harm x 0.5               | first use of each verb class; critical failure capped at failure       |
| contested counter-pressure         | target skill/5 +- 6                     | contested verbs only                                                   |
| plan rigidity / improvisation      | -6 / +3                                 | section 6 range -4 to -8                                               |
| contingency capital discount       | 0.5, no Attention                       | abort refunds 0.5 of unspent capital; a finished plan refunds all      |
| leverage                           | 10 per shiftPosition amount, keep 0.6   | 20 leverage = 1 unit of the whip `pressure` term                       |
| memory decay per cycle             | betrayal 0.01, rescue 0.015, snub 0.08  | sticky above 30; a betrayal of 45 is still ~40 after 12 cycles         |
| grudge in R_hidden                 | 0.15 per point, cap 18                  | section 7 acceptance 2                                                 |
| ripple                             | depth 2, attenuation 0.5                | kin and lovers 1.0, allies 0.8, patrons 0.7, colleagues 0.4            |
| advisor distortion                 | clamp((60 - honesty)/60) x 0.85 (+0.02) | honesty 29 -> 44%; honesty >= 60 -> 2% at most                         |
| NPC actions                        | at most 4 per cycle, utility >= 3       | activity chance 0.25 + ambition/200                                    |
| off-screen plots                   | start 0.35 per cycle, 3 stages, max 3   | rumors 0.5 per stage                                                   |

## Tuning history

- 2026-11-12 (M4): first NPC loop let 6 actors act every cycle (594 NPC actions per 100 cycles, the cap every cycle), with friendly persuasion draining the player's capital and NPC "bribes" of the leader landing on the player's favor ledger. Cap cut to 4, minimum utility raised to 3, friendly pushes on the leader now buy informal influence instead, and NPC favors stay in their own relations. Measured (20 seeds x 100 cycles, passive player): ~390 NPC actions per run, betrayals in 16 of 20 runs, ~17 ms per cycle without validation. Bribery dominates NPC choices (enrichSelf); revisit with the M9 balance harness.

## M9 balance harness (section 17, D-101)

`pnpm sim:balance --runs 40` (seeds 1 to 40; each tier with its own adaptation setting: Observer Naive, Statesman Observant, Realpolitik Ruthless, Day 50 Paranoid). Survival means reaching the end of the judged terms (5; the random bot 3) without a game over. 1,724 s for 640 runs.

| Bot                       | Observer                 | Statesman                | Realpolitik             | Day 50                 |
| ------------------------- | ------------------------ | ------------------------ | ----------------------- | ---------------------- |
| Competent (5 terms)       | **65%** (55 to 70) in    | **65%** (30 to 45) high  | **65%** (10 to 25) high | **63%** (3 to 10) high |
| Random (3 terms)          | **50%** (10 to 25) high  | **45%** (below 8) high   | **48%** (below 2) high  | **50%** (below 1) high |
| Habitual, force (5 terms) | **10%** (25 to 45) low   | **5%** (10 to 25) low    | **8%** (3 to 12) in     | **5%** (below 4) high  |
| Oracle (5 terms)          | **65%** (70 or more) low | **65%** (70 or more) low | 65%                     | 65%                    |

Every loss is "removed" (the player's party stopped being the largest at an election), except one coup per habitual tier.

### What the numbers say

1. **Survival is decided by the electoral structure at generation, not by play or tier.** The Competent and Oracle bots lose the same 14 seeds on every tier. A probe of the Oracle's runs shows every loss comes at an election where the founding lead was razor thin (101 to 100 seats, 108 to 105). The rival overtakes even when the player's approval is high (seed 4 lost at 61 approval).
2. **Play does move approval, but not enough to beat the election noise.** After 15 cycles the Competent bot is 3 to 7 approval points above a passive one, and the Oracle 10 to 15. That is worth +0.1 to +0.45 of party utility (`incumbencyApproval` 0.03 a point). The election noise is 0.3 of utility per party at normal volatility, so a close seed is a coin flip whatever the player does.
3. **Tiers do not reach the decisive mechanism.** They change observation, odds, hidden resistance, adaptation, quotas, tension, advisors, rumours, and intel costs. None of these changes election results enough to show.
4. **Habits are punished:** the force-habit bot (deploy, then arrest) is removed in 90 to 95% of runs, mostly at the second election. The adaptive opposition and the consequences of force do their job.
5. **Information has no measured value yet:** Oracle = Competent. That is the spec's warning sign ("a gap between Oracle and Competent that is too small means information has no value").
6. **Resource gaps found by `sim:adapt`:** military and donor capital have no income (`player.incomePerCycle` has public and elite only). A force or dirty style runs dry after three or so uses, so those habits can only be kept up through weaker fallback verbs.

### Gaps against the targets, and the levers (not applied; a design decision)

The balance gate is **not met**. Candidate levers, in order of how directly they hit the cause:

- **The removal rule.** Today you lose office when your party is not the largest after an election. Losing office only when your camp cannot form a government (the formation rules already exist) would end coin-flip removals of governments that still hold a majority.
- **Election noise by tier.** Scale `politics.election.noise` by the tier's volatility (0.8 to 1.5). Harder tiers get less predictable elections; Observer gets steadier ones.
- **Play's weight at the polls.** Raise `incumbencyApproval` (for example 0.03 to 0.06) so that approval and the economy, which play does move, decide more than noise. That also gives information value, which Oracle versus Competent should show.
- **Founding margin by tier.** Generate the player's starting lead by tier: comfortable on Observer, thin on Day 50.
- **Resource income.** Give military and donor capital small income, or deliberate sources, so every style can be played as a style.

Each lever needs a harness run (about 30 minutes for the full table) after it is applied.

## M10 military operations (D-105)

Tables live in `packages/content/military/military.yaml`.

| Tunable                     | Value                                                        | Note                                               |
| --------------------------- | ------------------------------------------------------------ | -------------------------------------------------- |
| `kWar`                      | 1.6                                                          | R = 2 gives P ≈ 0.75; R = 0.5 gives P ≈ 0.25       |
| logistics abroad            | 0.85 / (1 + 0.35 (distance − 1))                             | the hegemon (distance 3) is reached at ≈ 0.5       |
| intel advantage             | +0.08 per observation level                                  | level 4 is worth +32% power                        |
| ladder thresholds           | show of force 20, skirmish 45, limited war 65, full war 85   | down one rung 10 below its threshold               |
| war costs per cycle         | limited war -0.5 approval +0.6 unrest; full war -1.0 / +1.2  | × (1 + 0.08 × cycles at war), capped at 2.5        |
| war weariness               | per 1,000 casualties in 8 cycles: +0.4 unrest, -0.3 approval | every cycle                                        |
| politically driven missions | discontent × 1.5 on bad outcomes                             | internal security, show of force, coup suppression |

First values, not tuned. Not yet measured: the bots do not fly missions on purpose (the random bot can, with default params).

## Balance pass 1: the removal rule and election noise (D-102)

Three changes, applied in this order and measured after each (20-seed probes, then 40 seeds for the table):

| Tunable                                  | Was               | Now                                              | Where                        |
| ---------------------------------------- | ----------------- | ------------------------------------------------ | ---------------------------- |
| `coalition.formation.formateurRule`      | (always largest)  | `incumbentCamp`                                  | `coalition/coalition.yaml`   |
| election noise                           | 0.3 on every tier | 0.3 x tier `volatilityScale` (0.8-1.5)           | `politics.election.noise`    |
| `politics.election.incumbencyApproval`   | 0.03              | 0.06                                             | `politics/politics.yaml`     |
| `difficulty.tiers.*.start.foundingSwing` | (none)            | Observer 0, Statesman 0, Realpolitik 6, Day 50 9 | `difficulty/difficulty.yaml` |

**The removal rule.** You lose office at an election only when your party is not the largest **and** the outgoing government no longer holds a majority together. A coalition that keeps its majority keeps office even when a rival tops the poll. A looser first version ("your party can build any clean majority") let the player survive every first election on all 40 seeds and gave 100% survival on every tier, so it was dropped. At a neutral first election the strict rule removes 4 of 40 seeds (the old rule removed 11).

**Measured (40 seeds per cell, after all four changes):**

| Bot                       | Observer             | Statesman              | Realpolitik            | Day 50                 |
| ------------------------- | -------------------- | ---------------------- | ---------------------- | ---------------------- |
| Competent (5 terms)       | **88%** (55-70) high | **90%** (30-45) high   | **73%** (10-25) high   | **53%** (3-10) high    |
| Random (3 terms)          | **40%** (10-25) high | **30%** (below 8) high | **13%** (below 2) high | **13%** (below 1) high |
| Habitual, force (5 terms) | **0%** (25-45) low   | **0%** (10-25) low     | **0%** (3-12) low      | **0%** (below 4) in    |
| Oracle (5 terms)          | **95%** (70+) in     | **95%** (70+) in       | 90%                    | 88%                    |

Was (D-101): Competent 65 / 65 / 65 / 63, Random 50 / 45 / 48 / 50, Habitual 10 / 5 / 8 / 5, Oracle 65 on every tier.

### What changed, and what each lever did

1. **The fairness gate now passes.** The Oracle clears Statesman at 95% (was 65%), so the game is winnable with perfect information.
2. **Information has value.** Oracle minus Competent is 7 points on Observer and Statesman, then 17 on Realpolitik and 35 on Day 50 (was 0). Most of it came from `incumbencyApproval` 0.06: the Oracle runs about 9 approval points above the start of the run and the Competent bot about 1.5.
3. **Tiered election noise alone moved nothing.** With the removal rule in place, Competent was 90% on Observer, Statesman and Realpolitik alike (the same two seeds lost). A seat swing of 0.8x to 1.2x noise rarely costs a camp that sits about 26 seats above the majority. It stays because it is consistent with checks and the economy, which already scale by the tier's volatility.
4. **Tiers barely change approval.** A diagnostic (`npx tsx packages/cli/src/bin/sim-elect-probe.ts`) shows the same approval drift on every tier: Competent +1.5, Random -10, Passive -6. So tiers have to differ in the starting hand. The founding swing moves vote points from the founding government to the opposition before the founding vote. It is what separates Realpolitik and Day 50.
5. **Statesman keeps a swing of 0** because it is the reference world that every gate test and golden replay generates. A +3 swing on Statesman took Competent to 75%, but it changed every default world: in one seed the founding left no feasible majority (section 9 test 2), and four other seed-fixed tests failed. Whether the standard game should start with a thinner majority is open (below).
6. **The habit bot is now always removed.** That's 0% everywhere (was 5 to 10%). Its force habit costs approval, and approval now counts double at the polls. It was already below target and it runs out of military capital (no income).

### The user's call (2026-11-14)

The inherited majority is the luck of the draw: "if luck is on your side it is, if not it's not". The standard game gets no designed thinning; on Statesman (and Observer) the founding margin is whatever the generator rolls. The tier swings on Realpolitik and Day 50 stay as tier conditions. The M9 balance gate closes on this call; the remaining band gaps below carry over to M11 (content and balance), where the spec puts the full balance pass.

### Carried to M11

- **Statesman and Observer are too easy for the Competent bot (88-90%, targets 55-70 and 30-45).** The two levers left are a thinner Statesman start (founding swing, with tests rebased and a guard so a founding always has a majority) or a stronger pull of approval at the polls. The Competent bot's approval barely moves (+1.5), so the second hits Random much harder than Competent.
- **Random is still above every band.** Random play loses about 10 approval points, which is real harm but not ruin over 3 terms.
- **Habitual is below its bands on Observer to Realpolitik.** The resource-income lever (military and donor capital) is the natural next step, so a force style can be played as a style.

## Baseline before balance pass 2 (2026-12-23)

The tables for all four nations, both packs and the presidential republic are in [M11-PLAN.md](M11-PLAN.md), section 4. In short, on Valdoria (40 runs per cell, Observer / Statesman / Realpolitik / Day 50): Competent 83 / 78 / 48 / 43%, Random 13 / 10 / 10 / 3%, Habitual 0 on every tier, Oracle 93 / 88 / 68 / 63%. D-120 measured 85 / 75 / 48 / 38, 20 / 13 / 8 / 3, 0, and 95 / 90 / 70 / 65 before the M11 content.

Ardesh, Sarvenia and Fragile Republic: no bot survives, the Oracle included (D-134). Slice 6 of the plan sets the order of work and which levers are allowed.

## Valdoria's debt (2026-12-23, D-136)

`deficit` 1.0 to 3.0 became 1.0 to 2.5 and `gdpGrowth` 0.8 to 2.6 became 1.0 to 2.6. Debt after 100 cycles of neutral policy on 100 seeds: 10 to 97% (was 12 to 135%); with shocks 10 to 108% (was 12 to 166%). Ardesh ends at 0 to 81%, Lunmark 9 to 82%, Sarvenia 0 to 100%.

## Balance pass 2 (M11 slices 6a to 6f)

### Baseline (6a, 2026-12-23)

Commit `9079b3f`, before any change of this pass. Valdoria 400 runs per cell (seeds 1 to 400), the others 100. Brackets are the 95% Wilson interval; `high` and `low` mean the interval lies wholly outside the band, `unsure` that it touches it.

| Setup            | Bot       | Observer           | Statesman        | Realpolitik      | Day 50           |
| ---------------- | --------- | ------------------ | ---------------- | ---------------- | ---------------- |
| Valdoria         | Competent | 72% [68-76] unsure | 70% [65-74] high | 53% [48-58] high | 44% [39-48] high |
|                  | Random    | 20% [17-24]        | 19% [15-23] high | 11% [8-14] high  | 6% [4-9] high    |
|                  | Habitual  | 0% [0-1] low       | 0% [0-1] low     | 0% [0-1] low     | 0% [0-1]         |
|                  | Oracle    | 84% [80-87]        | 83% [79-87]      | 77% [72-80]      | 69% [64-73]      |
| Ardesh           | Competent | 0% [0-4] low       | 2% [1-7] low     | 2% [1-7] low     | 1% [0-5] unsure  |
|                  | Random    | 0% [0-4] low       | 0% [0-4]         | 0% [0-4]         | 0% [0-4]         |
|                  | Habitual  | 0% [0-4] low       | 0% [0-4] low     | 0% [0-4] unsure  | 0% [0-4]         |
|                  | Oracle    | 1% [0-5] low       | 1% [0-5] low     | 0% [0-4]         | 0% [0-4]         |
| Sarvenia         | Competent | 0% [0-4] low       | 1% [0-5] low     | 0% [0-4] low     | 0% [0-4] unsure  |
|                  | Random    | 0% [0-4] low       | 0% [0-4]         | 0% [0-4]         | 0% [0-4]         |
|                  | Habitual  | 0% [0-4] low       | 0% [0-4] low     | 0% [0-4] unsure  | 0% [0-4]         |
|                  | Oracle    | 0% [0-4] low       | 0% [0-4] low     | 0% [0-4]         | 0% [0-4]         |
| Lunmark          | Competent | 83% [74-89] high   | 81% [72-87] high | 61% [51-70] high | 62% [52-71] high |
|                  | Random    | 27% [19-36] unsure | 28% [20-37] high | 23% [16-32] high | 14% [9-22] high  |
|                  | Habitual  | 0% [0-4] low       | 0% [0-4] low     | 0% [0-4] unsure  | 0% [0-4]         |
|                  | Oracle    | 98% [93-99]        | 96% [90-98]      | 85% [77-91]      | 77% [68-84]      |
| Fragile Republic | Competent | 0% [0-4] low       | 1% [0-5] low     | 0% [0-4] low     | 1% [0-5] unsure  |
|                  | Random    | 0% [0-4] low       | 0% [0-4]         | 0% [0-4]         | 0% [0-4]         |
|                  | Habitual  | 0% [0-4] low       | 0% [0-4] low     | 0% [0-4] unsure  | 0% [0-4]         |
|                  | Oracle    | 0% [0-4] low       | 0% [0-4] low     | 0% [0-4]         | 0% [0-4]         |
| Brinkmanship     | Competent | 69% [59-77]        | 65% [55-74] high | 52% [42-62] high | 47% [38-57] high |
|                  | Random    | 19% [13-28]        | 19% [13-28] high | 14% [9-22] high  | 8% [4-15] high   |
|                  | Habitual  | 0% [0-4] low       | 0% [0-4] low     | 0% [0-4] unsure  | 0% [0-4]         |
|                  | Oracle    | 80% [71-87]        | 80% [71-87]      | 68% [58-76]      | 52% [42-62]      |

What the new columns say about Valdoria:

- **Quotas are missed in half to two thirds of terms even by the Oracle (every term on Day 50), and most misses are `gdpGrowth`** (995 of its Statesman strikes, against 75 for approval). No bot can move growth much, so the quota punishes luck, not play.
- **Random loses at the polls, not to pressure:** its approval falls 10 points and its seat margin is negative from the first election.
- **Habitual (force) loses 90% of its runs in the first term**, with approval down 21 points.

### Why Ardesh, Sarvenia and Fragile Republic could not be won (6a step 7)

Found with `pnpm sim:trace` and by giving each nation Valdoria's settings one block at a time, 40 to 100 Oracle runs on Statesman each. Four causes, and only the last is the nations' own numbers:

1. **Demands that were always open.** The standing demands have one line for every nation: a press below 50 is not free, unemployment over 8% is a grievance. In Ardesh and Sarvenia those are the starting conditions, so at cycle 3 an average of 2.9 factions in Ardesh and 4.7 in Sarvenia had an unmet demand (Valdoria: 0.1), and an unmet demand also switches on neglect. The most tense faction sat near 48 (Valdoria: 34), and the Oracle spent every action on it instead of on the public. With no demands at all, Ardesh under the parliamentary republic went from 10% to 40%.
2. **An unpaid army that was paid.** A failed budget counted as 60 points of pay arrears, although `fallback: rollover` keeps last year's levels. Under the presidential republic your party rarely holds the chambers, so the budget failed every year, officers' discontent rose from 26 to 47, and half the Oracle's runs on Valdoria ended in a coup. Without it: 35% to 68%.
3. **Foreign money that never ran out.** A patron's `fund_party` raised the opposition's appeal by 5% for good, every time, unseen. Ardesh and Sarvenia are the two nations with a patron. Without it Sarvenia doubled, 9% to 18%, and Ardesh (with cause 4 repaired) went from 69% to 77%.
4. **Starting numbers.** Officers' discontent, stability, unrest, trust, volatility and border tension were all worse than Valdoria's at once.

A smaller one: in a presidential run-off every beaten party's voters went to the nearer finalist, so one point of ideology could outweigh 25 points of vote.

### The repairs (D-137), Oracle on Statesman, 100 runs

| Setup                           | Before         | After         |
| ------------------------------- | -------------- | ------------- |
| Valdoria                        | 83% (400 runs) | 85%           |
| Ardesh                          | 1%             | 77%           |
| Sarvenia                        | 0%             | 70%           |
| Fragile Republic                | 0%             | 67% (60 runs) |
| Valdoria, presidential republic | 35% (20 runs)  | 68%           |
| Valdoria, semi-presidential     | not measured   | 68%           |
| Valdoria, Levant style          | not measured   | 77%           |
| Valdoria, Rhine style           | not measured   | 84%           |
| Valdoria, Westminster style     | not measured   | 79%           |

These are checked again after 6d, which makes the shared numbers harder.

### 6c: donor and military income (D-138)

Valdoria, Statesman, 60 runs per cell. "Signature" is the share of cycles with the style's own act (deploy, bribe), from `sim:adapt` over 8 seeds of 32 cycles. These probes ran before respect was capped (below).

| Income (both) | Force bot, when it cannot pay | Signature, force / dirty | Force survives | Dirty survives |
| ------------- | ----------------------------- | ------------------------ | -------------- | -------------- |
| 0             | arrests                       | 19% / 8%                 | 0%             | 13%            |
| 2             | arrests                       | 47% / 33%                | not run        | not run        |
| 2             | waits                         | not run                  | 13%            | not run        |
| 3             | arrests                       | 61% / 45%                | 0%             | 13%            |
| **3**         | **waits**                     | **58% / 45%**            | **17%**        | **13%**        |
| 4             | arrests                       | 77% / 58%                | 0%             | 17%            |
| 6             | arrests                       | not run                  | 10%            | not run        |

**Income alone nearly removed coups**, because an idle player's full purse counted as the officers' respect. Respect now counts up to half the cap. Statesman, seeds 1 to 200, survival and coups:

| Bot       | Income 0      | Income 3     | Income 3, respect capped (kept) |
| --------- | ------------- | ------------ | ------------------------------- |
| Competent | 72%, 17 coups | 79%, 1 coup  | 71%, 17 coups                   |
| Random    | 20%, 32 coups | 31%, 1 coup  | 27%, 11 coups                   |
| Oracle    | 88%, 9 coups  | 92%, 0 coups | 88%, 9 coups                    |

The kept setting, all tiers, 100 runs per cell. `low` and `unsure` as in the baseline:

| Style    | Observer | Statesman  | Realpolitik | Day 50    |
| -------- | -------- | ---------- | ----------- | --------- |
| Force    | 15% low  | 14%        | 7%          | 3%        |
| Dirty    | 14% low  | 8% unsure  | 5%          | 0%        |
| Speed    | 25%      | 19%        | 9%          | 4%        |
| Spending | 32%      | 26% unsure | 17% unsure  | 5% unsure |

### 6d: the bands (D-139)

Each row is one probe on Valdoria, seeds from 1. Survival in percent on Observer / Statesman / Realpolitik / Day 50. The rows without `approvalSpeed` or a tier scale are 100 runs per cell; the last three are 60.

| Probe                                                                        | Competent         | Random           | Oracle            | Kept       |
| ---------------------------------------------------------------------------- | ----------------- | ---------------- | ----------------- | ---------- |
| Before 6d                                                                    | 77 / 71 / 47 / 42 | 23 / 24 / 12 / 4 | 87 / 85 / 70 / 70 |            |
| `tension.k.neglect` 8 to 10                                                  | 78 / 73 / 48 / 41 | 23 / 22 / 14 / 3 | 83 / 82 / 68 / 67 | no         |
| `tension.k.relief` 8 to 6                                                    | 76 / 72 / 47 / 43 | 24 / 24 / 12 / 4 | 87 / 85 / 66 / 63 | no         |
| `reservation.outsideBase` 2 to 3.5                                           | 78 / 72 / 49 / 43 | 20 / 19 / 12 / 4 | 87 / 84 / 69 / 70 | no         |
| `incumbencyApproval` 0.06 to 0.09                                            | 72 / 66 / 40 / 32 | 11 / 9 / 5 / 1   | 86 / 84 / 65 / 65 | direction  |
| `incumbencyApproval` 0.12                                                    | 66 / 59 / 37 / 23 | 5 / 3 / 1 / 1    | 87 / 83 / 67 / 62 | direction  |
| 0.09 and hidden resistance 0.8 / 1.6 / 2.0 / 2.4 (was 0.8 / 1.0 / 1.2 / 1.4) | 72 / 66 / 40 / 32 | 11 / 11 / 5 / 0  | 86 / 82 / 68 / 59 | no         |
| 0.09 and `approvalSpeed` 0.03 to 0.06                                        | 75 / 68 / 38 / 35 | 28 / 30 / 18 / 8 | 82 / 83 / 65 / 63 | speed kept |
| 0.14 and `approvalSpeed` 0.06                                                | 70 / 67 / 32 / 22 | 18 / 13 / 8 / 2  | 80 / 82 / 63 / 55 |            |
| 0.15 with a tier scale (0.75 / 1 / 1.3 / 1.9)                                | 70 / 65 / 27 / 7  | 25 / 15 / 2 / 0  | 80 / 82 / 62 / 50 | scale kept |

At a flat 0.12 the habit styles fell to 0 to 7% on Statesman, which is why the drift was raised as well. The last step was checked on Statesman alone, 150 runs per cell:

| Statesman weight | Competent | Random | Oracle | Force | Dirty | Speed | Spending |
| ---------------- | --------- | ------ | ------ | ----- | ----- | ----- | -------- |
| 0.15             | 59        | 16     | 81     | 7     | 9     | 14    | 23       |
| **0.18**         | **53**    | **11** | **78** | **8** | **5** | **9** | **17**   |

The Oracle's lead over Competent, which is what information is worth, went from 14 points to 25.

### Final measurement (6f, 2026-12-23)

The numbers of D-139. Valdoria, 800 runs per cell. Each cell shows seeds 1 to 400, then seeds 1001 to 1400, then **both together** with the 95% interval. The first range includes the seeds the numbers were tuned on; the second had never been played.

| Bot       | Observer                        | Statesman                     | Realpolitik                   | Day 50                         |
| --------- | ------------------------------- | ----------------------------- | ----------------------------- | ------------------------------ |
| Competent | 70 / 71: **70%** [67-73] unsure | 52 / 59: **55%** [52-59] high | 32 / 38: **35%** [32-39] high | 10 / 12: **12%** [9-14] unsure |
| Random    | 26 / 35: **31%** [28-34] high   | 10 / 13: **11%** [9-14] high  | 4 / 4: **4%** [3-6] high      | 0 / 0: **0%** [0-1]            |
| Oracle    | 81 / 82: **81%** [79-84]        | 76 / 78: **77%** [74-80]      | 67 / 67: **67%** [64-70]      | 49 / 56: **53%** [49-56]       |
| Force     | 18 / 20: **19%** [16-22] low    | 7 / 8: **8%** [6-10] low      | 2 / 2: **2%** [1-3] unsure    | 0 / 0: **0%** [0-0]            |
| Dirty     | 20 / 21: **20%** [18-23] low    | 4 / 8: **6%** [5-8] low       | 2 / 2: **2%** [1-3] unsure    | 0 / 0: **0%** [0-0]            |
| Speed     | 29 / 32: **31%** [28-34]        | 10 / 15: **12%** [10-15]      | 5 / 4: **5%** [3-6]           | 0 / 0: **0%** [0-0]            |
| Spending  | 38 / 40: **39%** [36-43]        | 15 / 20: **18%** [15-20]      | 6 / 6: **6%** [5-8]           | 0 / 0: **0%** [0-1]            |

**The tuned seeds flatter the result.** On the unseen ones Competent wins 7 points more on Statesman and Random 9 more on Observer. Use the combined figures.

Outside the section 17 bands, on both ranges together:

- **Competent is too strong** on Statesman (55%, band 30 to 45) and Realpolitik (35%, band 10 to 25).
- **Random is too strong** on Observer (31%, band 10 to 25), Statesman (11%, band under 8) and Realpolitik (4%, band under 2).
- **Force and dirty are too weak** on Observer (19% and 20%, band 25 to 45) and Statesman (8% and 6%, band 10 to 25).

These pull against each other. What costs Competent and Random (approval counting for more at the polls) costs the force and dirty styles more, because they live with low approval.

The other setups, 100 runs per cell, seeds 1 to 100:

| Setup                       | Bot       | Observer           | Statesman          | Realpolitik        | Day 50           |
| --------------------------- | --------- | ------------------ | ------------------ | ------------------ | ---------------- |
| Ardesh                      | Competent | 50% [40-60] unsure | 29% [21-39] unsure | 12% [7-20]         | 8% [4-15]        |
|                             | Random    | 7% [3-14] unsure   | 1% [0-5]           | 1% [0-5]           | 0% [0-4]         |
|                             | Oracle    | 77% [68-84]        | 72% [63-80]        | 68% [58-76]        | 48% [38-58]      |
| Sarvenia                    | Competent | 42% [33-52] low    | 34% [25-44]        | 27% [19-36] unsure | 10% [6-17]       |
|                             | Random    | 8% [4-15] unsure   | 3% [1-8]           | 0% [0-4]           | 0% [0-4]         |
|                             | Oracle    | 79% [70-86]        | 73% [64-81]        | 62% [52-71]        | 55% [45-64]      |
| Lunmark                     | Competent | 80% [71-87] high   | 64% [54-73] high   | 31% [23-41] unsure | 6% [3-12]        |
|                             | Random    | 25% [18-34]        | 7% [3-14]          | 5% [2-11] high     | 0% [0-4]         |
|                             | Oracle    | 94% [88-97]        | 91% [84-95]        | 86% [78-91]        | 75% [66-82]      |
| Fragile Republic            | Competent | 56% [46-65]        | 34% [25-44]        | 36% [27-46] high   | 21% [14-30] high |
|                             | Random    | 11% [6-19]         | 5% [2-11]          | 1% [0-5]           | 0% [0-4]         |
|                             | Oracle    | 62% [52-71] unsure | 58% [48-67] low    | 56% [46-65]        | 44% [35-54]      |
| Brinkmanship                | Competent | 61% [51-70]        | 45% [36-55]        | 27% [19-36] unsure | 5% [2-11]        |
|                             | Random    | 19% [13-28]        | 8% [4-15]          | 0% [0-4]           | 0% [0-4]         |
|                             | Oracle    | 76% [67-83]        | 71% [61-79]        | 62% [52-71]        | 44% [35-54]      |
| Valdoria, presidential      | Competent | 36% [27-46] low    | 24% [17-33] unsure | 14% [9-22]         | 2% [1-7] unsure  |
|                             | Random    | 6% [3-12] unsure   | 0% [0-4]           | 1% [0-5]           | 0% [0-4]         |
|                             | Oracle    | 68% [58-76] unsure | 59% [49-68] low    | 48% [38-58]        | 29% [21-39]      |
| Valdoria, semi-presidential | Competent | 30% [22-40] low    | 20% [13-29] low    | 8% [4-15] unsure   | 1% [0-5] unsure  |
|                             | Random    | 2% [1-7] low       | 0% [0-4]           | 0% [0-4]           | 0% [0-4]         |
|                             | Oracle    | 63% [53-72] unsure | 54% [44-63] low    | 42% [33-52]        | 27% [19-36]      |

- **Every setup can be won.** The Oracle wins 54% or more on Statesman everywhere.
- **Three are under the proposed 70%:** Fragile Republic 58%, the presidential republic on Valdoria 59%, the semi-presidential one 54%.
- **Lunmark is the easy one:** Competent 64% and the Oracle 91% on Statesman.

**Soak:** 2,000 random runs of 40 cycles on Valdoria: 0 failures, 0 replay mismatches, all 13 scenarios fired (the rarest, `leadership_spill`, in 3 runs), and no metric stuck at its clamp.
