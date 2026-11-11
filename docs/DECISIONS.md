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
