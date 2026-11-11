# Status

**Date:** 2026-11-11 · **Milestone:** M2 gate passed (M0, M1 done) · **Next:** M3 (Parliament and Voting)

## What is done

**M2: Checks, Telemetry, Economy v1**

- **Check resolver** (`core/checks`, section 5): CheckSpec, labelled modifiers by term (telemetry curves, skill, capital `8 ln(1 + spent/10)`, intel by observation, flag effects, hidden resistance scaled by tier, difficulty class, adaptation, volatility), pressure score, logistic odds clamped to [3%, 97%], five outcome tiers, `CheckResolved` with the full breakdown. Rolls fork from stable inputs (anti-save-scum).
- **Fog of odds:** words, 30-point and 15-point bands, point estimates, exact odds by observation level; tier generosity and caps (Observer +1, Realpolitik bands at best, Day 50 words only); hidden modifiers shown as "?" until level 4; noise from a hash, bands always contain the truth.
- **Y7:** burnout and health modify the leader's checks.
- **Telemetry** (`core/telemetry`): piecewise-linear curves; EHI, UP, CRI (with the Y6 military-respect term), CRED (rolling average), GOV, legitimacy, coalition cohesion, computed at Briefing and stored on state.
- **Economy v1** (`core/economy`, section 11): monthly sub-steps in the documented order: sector growth, Okun, Phillips, Taylor rule blended by central-bank independence, fiscal flows, debt identity, bond yield with the 1.5-power debt term, effective rate, spiral warnings, rollover failures (only after a warning), currency and trade, bank fragility, society drift, range clamps, per-cycle change caps. Six shock templates (commodity swing, global recession, banking crisis, pandemic, natural disaster, grid cyberattack).
- **Statistics fog:** official numbers lag by agency quality and are massaged by a dishonest finance minister; markets and polls are current; sparkline series in the view.
- **Content:** `economy`, `shocks`, `telemetry`, `checks`, `difficulty` folders with zod schemas and lint rules. Starting observation now comes from the difficulty table.
- **State v2** with a v1 → v2 migration tested against a stored v1 fixture.
- **Dev tools:** `Debug` ops `setPolicy`, `set`, `setCredInputs`, `check`.
- **Client:** terminal shows sparklines, reporting lag, and active shocks.

## Test results (actual output, 2026-11-11, Node 18.16, Windows 11)

| Check                  | Command                                           | Result                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck              | `pnpm typecheck`                                  | clean                                                                                                                                                                  |
| Lint                   | `pnpm lint`                                       | clean                                                                                                                                                                  |
| Format                 | `pnpm format:check`                               | all files formatted                                                                                                                                                    |
| Content                | `pnpm content:lint`                               | 0 errors, 2 warnings (orphan flags from the reference verb; D-011)                                                                                                     |
| Tests                  | `pnpm test`                                       | 13 files, 104 tests passed, 85 s                                                                                                                                       |
| Worked example         | `checks.test.ts`                                  | nine modifiers with correct signs, P = 23.8, p = 0.773, level-2 band of 15 points containing p                                                                         |
| Section 11 acceptance  | `economy.test.ts`                                 | steady state (100 cycles × 5 seeds), sign tests (rate, taxes, devaluation), debt identity every sub-step, spiral warning before every rollover failure (5/5 runs warn) |
| Economy fuzz (M2 gate) | `economy-fuzz.test.ts`                            | 10,000 random policy sequences × 40 cycles, 0 failures, ~25 s                                                                                                          |
| FAFO consistency       | `checks.test.ts`                                  | success rate after a failure vs after a success differs by < 5 points over 5,000 draws                                                                                 |
| M1 gate                | `m1-gate.test.ts`                                 | still green with the economy running every Briefing                                                                                                                    |
| Soak                   | `pnpm sim:soak --runs 500 --cycles 20`            | failures=0, replayMismatches=0, 76.5 s (~7.6 ms per cycle)                                                                                                             |
| Golden replays         | `pnpm replay:verify`                              | 2/2 ok (hashes intentionally updated, D-023)                                                                                                                           |
| Browser determinism    | client page in the desktop app's Chromium browser | probe `4427f4ffded9ce85`, engine `424522c2c1f16630`: identical to Node                                                                                                 |
| Playwright             | `pnpm test:browser`                               | not run locally; runs in CI                                                                                                                                            |

## Risks and surprises

- **First calibration spiralled.** With r* = 2%, neutral play doubled debt in 80 cycles. Fixed by moving r*, the inflation target, and the world rate into the template (D-018). Balance will need another pass once players can spend.
- **Policy levers have no player-facing path yet.** They change only through debug commands until clauses (M5) and verbs (M4).
- **Events carry true values.** `CheckResolved` and economy events hold truth for the post-mortem; the client must render through `FoggedView` helpers (`displayOdds`, `displayModifiers`), not raw events.
- **CI still unobserved** (private repo).

## Next three tasks

1. M3 constitution schema and the Westminster and Rhine presets; electoral functions (FPTP, D'Hondt, Sainte-Laguë) with the golden fixtures.
2. Legislative procedure engine (readings, committee, confidence, constructive no-confidence, veto and override) and the whip count with fog.
3. Voter-bloc election model replacing the placeholder election, with plausible seat ranges across 200 seeds.

## Questions for David

1. Is a gentle neutral debt drift (about +10 points of GDP over a full run) the pressure you want, or should neutral play be perfectly flat?
2. Should health below 40 hurt checks (our addition to Y7), or only burnout as the spec states?
3. Final title: _Mandate_ or _Decision-game_?
4. Upgrade local Node to 20+ before M3?
