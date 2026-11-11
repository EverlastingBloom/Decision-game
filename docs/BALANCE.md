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
