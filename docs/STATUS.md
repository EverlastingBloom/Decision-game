# Status

**Date:** 2026-11-11 · **Milestone:** M0 complete, M1 gate passed · **Next:** M2 (Checks, Telemetry, Economy v1)

## What is done

**M0: Bootstrap**

- pnpm monorepo (`core`, `content`, `client`, `cli`, `testkit`), strict TypeScript (`strict`, `noUncheckedIndexedAccess`), ESLint 9 with import-boundary rules (core imports only `content/schema` types; client cannot import `WorldState` or core internals) and banned-globals rules, Prettier, Vitest, fast-check.
- `core/rng`: sfc32, lazily seeded named streams, `fork(key)` from stable inputs (anti-save-scum), test-only forced rolls.
- `core/math`: deterministic `exp`, `ln`, `pow`, `pow15`, logistic lookup table; `core/hash`: FNV-1a + fmix32, 64-bit hex hash.
- Content pipeline: zod schemas (unknown keys are errors), YAML compiler with reference checks, `content:build` (bundle + content hash), `content:lint` (duplicate ids, dangling refs, missing strings, Brief Guide limits, orphan flags as warnings).
- Determinism harness: committed golden probe; same values verified in a browser.
- CI workflow (GitHub Actions): typecheck, lint, format, tests, golden replays, determinism double-run, Playwright browser job, nightly 2,000-run soak.
- Docs: `DESIGN.md` (verbatim spec), `DECISIONS.md`, `BALANCE.md`, `ASSETS.md`, `CLAUDE.md`, per-system READMEs.

**M1: State and the Term Cycle**

- `WorldState` and every section 4 shape (plus reserved shapes for sections 7-17 and Y6 capitals), `validateState` (invariants 1-6 plus capitals and phase checks).
- `Engine.init / dispatch / view / serialize`; pure dispatch with command validation; Term Cycle phase machine with Election at term end and GameOver at the term limit; ordered event bus (flags, actorMemory, dossier, press, log) with a depth cap of 8.
- Procedural nation generator: Valdoria template, 5 parties from a pool of 7, 300-seat assembly, a 30-actor cast from 8 archetypes, 6 factions, regions, sectors, offices, a sparse typed relationship graph, a governing majority.
- Fogged view with deterministic hash noise; actor details gated by observation level.
- Canonical save/load with migration chain and content-hash checks; replay recorder and player with per-cycle checkpoints (Y1 hook); reserved run-export and Chronicle shapes (Y11).
- CLI: `sim:run`, `sim:soak`, `replay:record`, `replay:verify`, `content:build`, `content:lint`, `determinism:golden`.
- Placeholder client: Pixi 480x270 integer-scaled desk, Brief Guide (first launch, dismissible), telemetry terminal with fog markers, keyboard-only phase advance, in-browser determinism probe.

## Test results (actual output, 2026-11-11, Node 18.16, Windows 11)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `pnpm typecheck` | clean (5 packages + core tests) |
| Lint | `pnpm lint` | clean |
| Format | `pnpm format:check` | all files formatted |
| Content | `pnpm content:lint` | 0 errors, 2 warnings (orphan flags from the reference verb; see D-011) |
| Tests | `pnpm test` | 10 files, 62 tests passed, 61 s |
| M1 gate | `m1-gate.test.ts` | random bot, 20 cycles x 500 seeds, 0 failures, replays reproduce |
| Soak | `pnpm sim:soak --runs 500 --cycles 20` | failures=0, replayMismatches=0, 60.0 s |
| Smoke | `pnpm sim:run --seed 42 --cycles 20 --bot random` | 118 commands, 220 events, final hash `29520eb5606e4595` |
| Golden replays | `pnpm replay:verify` | 2/2 ok (seed 42 x 20 cycles, seed 7 x 40 cycles) |
| Save round trip | `save-replay.test.ts` | 500 mid-game states deep-equal after serialize/deserialize |
| Browser determinism | client page in the desktop app's Chromium browser | probe `4427f4ffded9ce85`, engine `19ce1b8f73d2de94`: identical to Node |
| Playwright | `pnpm test:browser` | **not run locally** (would download browsers); runs in CI |

## Decisions made

See `docs/DECISIONS.md` D-001 to D-015. The ones David may care about: toolchain pinned for Node 18 (D-002), optional SPEC fields stored as `T | null` (D-003), capitals in M1 with `capital` derived (D-004), placeholder election and government formation until M3 and M5 (D-010).

## Risks and surprises

- **Validation cost.** Full canonical round-trip after every dispatch tripled soak time; replaced by an equivalent JSON-ness walk (D-008). Watch per-dispatch cost as state grows (target: a cycle under 50 ms).
- **No failure path yet.** Until elections (M3) and scenarios (M6) exist, every run survives to the term limit, so balance numbers are meaningless for now.
- **Old local Node.** Several dev dependencies are a major version behind because of Node 18.16.
- **CI not yet observed.** The workflow is committed but its first run on GitHub has not been checked.

## Next three tasks

1. M2 check resolver exactly as section 5, with the worked-example fixture (nine modifiers, p = 0.773), outcome tiers, and fog-of-odds display.
2. M2 economy v1 (section 11): sector growth, Okun, Phillips, Taylor rule, fiscal/debt identity, bond yield, statistics fog; neutral-policy steady-state and 10,000-sequence fuzz.
3. Derived indices (EHI, UP, CRED, GOV) computed at Briefing, plus `health`/`burnout` check modifiers (Y7 hook).

## Questions for David

1. Is *Mandate* still the working title, or should the repo name (*Decision-game*) win?
2. Should the local machine move to Node 20+ now, so the toolchain can be upgraded before M2?
3. The Brief Guide uses the suggested text verbatim. Any wording changes (length and no-mechanics rules stay)?
4. Starting attention is 3 per cycle. Is that the feel you want for the first playable slice?
5. Should the Obsidian design vault be mirrored into the repo (e.g. `docs/design-graph/`), or stay private to your vault?
