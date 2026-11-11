# Status

**Date:** 2026-11-12 · **Milestone:** M5 in progress (M0 to M4 done) · **Next:** M5 slice 9 (gate playthrough)

## M5 in progress (plan: D-055)

- **Slice 1 done:** `content/coalition` tunables; party red lines (authored policy lines, generated partner lines, some hidden); the exact Banzhaf index and kingmaker ratio; the formation enumerator and scoring (D-056). Section 9 acceptance tests 1 and 2 pass (`coalition.test.ts`, 7 tests). Goldens updated intentionally.
- **Slice 2 done:** state v5 (party salience and origin, clause contract fields, formateur and reaction ladder, the `coalitionSys` root with negotiation sessions and credibility) with a v4 → v5 migration tested on a stored v4 fixture; coalition invariants in `validateState` (D-057).
- **Slice 3 done:** negotiation sessions (D-058): party utility and reservation with labelled terms, party AI (accept, counter, logroll, stall, walk out, hard refusals that reveal hidden red lines), bluffs and threats as checks, sweeteners on the favor ledger, the `OpenNegotiation` and `Negotiate` commands, a fogged negotiation view, and a random bot that negotiates. Section 9 test 5 passes (`negotiation.test.ts`, 14 tests).
- **Slice 4 done:** clauses from agreements, government policy, the compliance engine, trust, the reaction ladder in motion (with boycotts, resignations, and exits), secret clauses and leaks, the adaptation hook (D-059). Section 9 tests 3 and 4 pass (`compliance.test.ts`, 12 tests). A 30-game random-bot soak: 46 clauses agreed, 29 breached, no invariant failures.
- **Slice 5 done:** fragmentation (D-060): cohesion dynamics, faction splits, poaching through verbs, the `Expel` command, mergers; `fragmentation.test.ts` (9 tests), including an election right after a split.
- **Slice 6 done:** real government formation (D-061): the largest party is formateur; the founding, NPC-led, and post-collapse governments respect red lines; the player governs as caretaker and negotiates after an election; fallbacks at the deadline (`formation-flow.test.ts`, 8 tests). The section 9 coalition work is complete.
- **Slice 7a done:** the 25-clause library with time-phased effects, drafting from clauses (`DraftBill`), judicial review, implementation fidelity with the minister report, long-tail effects, killed-bill retention (D-062). Section 10 tests 1 to 4 pass (`law.test.ts`, 9 tests).
- **Slice 7b done:** committee amendments from the people around a bill (softening, pork, carve-out, poison pill, sunset) with the `Amend` command, intensity-weighted bill positions, debate speeches (`Speech`) and the opposition reply (D-064); `amendments.test.ts` (7 tests).
- **Slice 7c done:** the annual budget (forecasts, `SetBudget`, fallbacks), emergency decrees (`Decree`), sunsets, repeal (`Repeal`) (D-065); `special-bills.test.ts` (9 tests). Section 10 is complete in the simulation.
- **Slice 8 done:** placeholder client panels: Coalition (Banzhaf power, red lines with "?", partners on the ladder, trust as a word, promises in force), Bargaining table (formation options, offers, secret offers, taking counters, bluffs, walking out), Law workshop (draft or decree from clauses, amendments, speeches, budget lines, statute book with reported delivery, repeal). Verified in the desktop app browser: drafting, introducing, talks, and committee amendments all work, no console errors.
- **Next:** slice 9, the M5 gate playthrough (passes a budget, loses a partner, rebuilds a coalition), the full test run, and the M5 docs pass. Then M6.

## What is done (M4)

**M4: Verbs and Actors**

- **Verbs as data:** 25 verb files: the 12 core verbs, the 10 extended verbs, and the first three probes (Trial balloon, Sound out, Poll). Each declares targets, costs, a check, legal powers, all five outcome tiers, exposure, what the target remembers, and dossier signals. Removing a verb file removes it from the game and the UI.
- **The Effect union** (26 effects, D-033), executed by one typed switch; every effect does something on every target kind.
- **Generic fallback resolver:** every (verb, target kind) pair resolves in every tier (D-034). The linter and a full-matrix test check it.
- **Pipeline:** validate, pay at queue time, check (contested checks roll the target's counter-pressure), effects, exposure and witnesses (target, press, rival intelligence, graph neighbours), events with a causal chain. Illegal-but-possible verbs are priced, never blocked (D-051).
- **Executors (Y3 hooks):** dirty work by the player is done by the most willing staff member, who keeps a secret and a complicity memory (D-039).
- **Synergies:** 22 rules, positive and negative (fatigue, backlash, a source hunt).
- **Contested groups:** the player's side and NPCs on one target share one roll (D-036).
- **Leverage:** persuading or pressuring a party now moves its members' votes (the whip `pressure` term, D-040).
- **Plans:** step groups, `after` and delays, requirements, contingencies (once per cycle, discounted, with a rigidity penalty), Plan B tokens, abort refunds, and a condition language with `explain()` (D-041).
- **Actors:** the loop (beliefs, goal triggers, role-filtered verb choice by utility, at most four NPC actions per cycle), a 64-entry memory ring with sticky betrayals and rescues, relations as derived caches, the relationship graph (`neighbors`, `shortestPath`, `ripple`), betrayals, a favor ledger, secrets for the corrupt and the foreign-funded, off-screen plots (at most three, rumors first), and advisors who distort by honesty and interest, with tells and the long con (D-037 to D-047).
- **FAFO hooks:** the learning budget (an in-world honeymoon in cycles 1 and 2), cheap noisy probes that always leave a trace, irreversibility markers only. Y2 (`scars`, `comeback`) and Y9 (`informalInfluence`, `gatekeeper`) fields exist.
- **Content:** 12 archetypes (Populist, Spymaster, Dove, Dynast added), verb engine and actor tables, 26 check modifiers reading M4 flags.
- **State v4** with a v3 → v4 migration, tested on a stored v3 fixture (v1 and v2 fixtures still migrate through the chain).
- **Client:** a placeholder Verb Panel (any verb, any target, cost, queue, outcomes, probe readings) and an Advice and Rumors panel. Verified in the desktop app's browser: Sound out on a party resolved and showed a fogged reading.
- **Tools:** the random bot now tries verbs; a passive bot; `runNpcSeeds` (the M4 gate runner); scripts in `packages/testkit/scripts` to capture fixtures and measure NPC behavior.

**Platform (D-053, D-054)**

- The game ships as a Windows .exe, not a website. The Tauri v2 shell is scaffolded in `packages/client/src-tauri` with `pnpm desktop:dev` and `pnpm desktop:build`. `tauri info` reads the config and finds WebView2 and VS Build Tools 2022; Rust 1.99.1 is installed. The first `pnpm desktop:build` stopped at linking: the Visual Studio Build Tools install is incomplete (no MSVC x64 linker, no Windows SDK) and needs the Desktop development with C++ workload. Git Bash also shadows MSVC `link.exe` with its own `link`, so build from PowerShell or cmd.

## Test results (actual output, 2026-11-12, Node 18.16, Windows 11)

| Check            | Command                                        | Result                                                                                                                                                             |
| ---------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Typecheck        | `tsc --noEmit` in each package and `core/test` | clean (verified per package)                                                                                                                                       |
| Lint             | `pnpm lint`                                    | clean                                                                                                                                                              |
| Format           | `pnpm format:check`                            | all files formatted                                                                                                                                                |
| Content          | `pnpm content:lint`                            | 0 errors, 17 warnings (orphan flags until M6 sprouts, D-011)                                                                                                       |
| Tests            | `pnpm test`                                    | 26 files, 197 tests passed, 199 s wall                                                                                                                             |
| Section 6 test 1 | `verbs.test.ts`                                | all 25 verbs show all five tiers in 1,000 seeded resolutions at mid-range P                                                                                        |
| Section 6 test 2 | `verbs.test.ts`                                | the contingency stays silent while its condition is false, fires once in the cycle it holds, at half capital and no Attention, with -6 rigidity                    |
| Section 6 test 3 | `verbs.test.ts`                                | opposing verbs on one party: one `ContestedGroupResolved`, one `CheckResolved`, mirrored tiers                                                                     |
| Section 6 test 4 | `verbs.test.ts`                                | content compiled without `pardon.yaml`: the catalog drops it, no code change                                                                                       |
| Section 7 test 1 | `actors.test.ts`                               | an avenger acts against the slighter within 3 cycles on every tested seed and remembers it                                                                         |
| Section 7 test 2 | `actors.test.ts`                               | dismissing an ally leaves a betrayal that ripples to their kin; 12 cycles later a hidden `memory:betrayal` term is in the R breakdown                              |
| Section 7 test 3 | `actors.test.ts`                               | 200 seeds: honesty < 30 distorts at least 40% of items, honesty >= 70 below 5%                                                                                     |
| Section 7 test 4 | `actors.test.ts`                               | `ripple` never revisits and attenuates with distance (30 seeds x 10 origins)                                                                                       |
| Section 1A tests | `fafo.test.ts`                                 | 1: 25 verbs x 9 target kinds x 5 tiers non-empty; 2: no rubber-banding (5,000 draws); 4: probes in band with a trace; 7: learning budget caps cycle 1, not cycle 3 |
| M4 gate          | `m4-gate-1..4.test.ts`                         | 100 seeds x 100 cycles, passive player, validated every dispatch: 0 failures, off-screen events in every run, betrayals in at least 40% (measured ~80%)            |
| M1 gate          | `m1-gate-1..4.test.ts`                         | 500 seeds x 20 cycles with a verb-using random bot: 0 failures                                                                                                     |
| Soak             | `pnpm sim:soak --runs 500 --cycles 20`         | failures=0, replayMismatches=0, 341.3 s (~34 ms per cycle with full validation and replay checks)                                                                  |
| Golden replays   | `pnpm replay:verify`                           | 2/2 ok (hashes intentionally updated, D-050)                                                                                                                       |
| Playwright       | `pnpm test:browser`                            | not run locally; runs in CI                                                                                                                                        |

## Risks and surprises

- **Speed.** A cycle now costs ~17 ms without validation (~24 ms with), up from ~14 ms: the actor loop scores options for every motivated NPC. The M1 gate shards take ~150 s each locally (were ~70 s). CI runners with two cores may approach the 600 s per-test timeout; watch it.
- **NPC behavior is coarse.** Bribery and persuasion dominate NPC choices, and NPC success rates are high (they pick likely moves). Fine for the gate; needs the M9 balance harness.
- **The first NPC loop was unfair to the player** (friendly persuasion drained the player's capital; NPC "bribes" put debts on the player's ledger that later broke as promises the player never made). Fixed before the gate (D-045, D-046), but it shows how easily the world can punish the player for things they did not do; M7 playtesting should look for more of this.
- **Bills have no clauses yet.** Legislate drafts a bill positioned by its author; clauses and the Law Workshop are M5.
- **CI still unobserved** (private repo).

## Next three tasks

1. M5 coalition bargaining: formation, negotiation sessions with party AI, clause contracts, trust and the reaction ladder, secret clauses, the Banzhaf index (replaces the placeholder government formation).
2. M5 lawmaking: the 25-clause library, amendments, judicial review, implementation fidelity, the budget bill, emergency decrees; Legislate and Negotiate become full verbs.
3. The remaining two probes (Pilot program, Tabletop exercise) and the Y3 treatment options for executors.

## Questions for David

1. NPCs currently act about four times per cycle. Is that the right amount of off-screen noise, or should the world be quieter?
2. Should the honeymoon (learning budget) line show in the Briefing at every difficulty, or only on Observer and Statesman?
3. Is a promised post due in 8 cycles (2 years of game time) the right horizon before it counts as a broken promise?
4. Upgrade local Node to 20+ before M5 (still pinned to Node 18 tooling)?
