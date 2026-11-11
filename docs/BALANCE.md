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
