# Status

**Date:** 2026-11-11 · **Milestone:** M3 gate passed (M0, M1, M2 done) · **Next:** M4 (Verbs and Actors)

## What is done

**M3: Parliament and Voting**

- **Constitutions as data:** the full section 8 schema (head of state and government, chambers, electoral rules, confidence, veto, amendment, impeachment, emergency powers, courts, referendum, federalism, snap elections, procedure). Three presets: `parliamentary_republic` (Valdoria's default, D'Hondt 3%), `westminster_style` (first-past-the-post), `rhine_style` (Sainte-Lague 5%, constructive no-confidence). The constitution lives in state.
- **Electoral systems** (pure, golden-tested): FPTP, D'Hondt, Sainte-Lague, largest remainder, MMP (compensating or keeping overhang), IRV, electoral college; threshold rules and veto overrides.
- **Voter-bloc elections:** 14 blocs with ideology, size, turnout, and rural share; party utility from distance, appeal, incumbency vs the start of the run, leader oratory, regional and district lean, and election noise; softmax shares; strategic voting under plurality rules. The founding election at world generation uses the same model, with party appeal fitted to template popularity.
- **Legislature:** 300 lightweight legislator records, reseated after each election (actors and seniority first); district assignment for district systems.
- **Whip count and votes:** support score with archetype weights, five categories plus Buyable and Unknown (fogged by party observation), one draw per legislator, full roll call in `VoteHeld`.
- **Procedure:** confidence votes, no-confidence and constructive no-confidence, bills through committee, debate, vote, executive action, and override, confidence-tied bills, opposition motions with a cycle of warning, snap elections with cooldowns, scheduled elections, government formation (placeholder until M5).
- **First failure paths:** losing an election (`removed`) and losing a no-confidence vote (`noConfidence`). The random bot loses the first election in roughly one run in five.
- **Commands and tools:** the SPEC `Propose` command (introduce, withdraw, tie to confidence); debug ops `draftBill`, `callSnapElection`, `tableNoConfidence`, `tableConfidence`.
- **State v3** with a v2 → v3 migration, tested on a stored v2 fixture (the v1 fixture still migrates through the chain).
- **Client:** a Parliament panel (constitution, electoral clock, seat bar, motions with the fogged whip count, last vote, bills).

## Test results (actual output, 2026-11-11, Node 18.16, Windows 11)

| Check               | Command                                           | Result                                                                                                                                                           |
| ------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck           | `tsc --noEmit` in each package and `core/test`    | clean (verified per package, see D-032)                                                                                                                          |
| Lint                | `pnpm lint`                                       | clean                                                                                                                                                            |
| Format              | `pnpm format:check`                               | all files formatted                                                                                                                                              |
| Content             | `pnpm content:lint`                               | 0 errors, 2 warnings (orphan flags, D-011)                                                                                                                       |
| Tests               | `pnpm test`                                       | 19 files, 165 tests passed, 86 s wall                                                                                                                            |
| Section 8 test 1    | `electoral.test.ts`                               | D'Hondt A4 B3 C1 D0, Sainte-Lague A3 B3 C1 D1, 10% threshold A4 B3 C1 D0, 5% unchanged, sums hold (property)                                                     |
| Section 8 test 2    | `politics.test.ts`                                | constructive no-confidence fails with a 120-seat successor although 200 seats oppose the government; succeeds with a 200-seat successor                          |
| Section 8 test 3    | `electoral.test.ts`                               | 30-case two-chamber 2/3 override table, cross-checked by an integer oracle                                                                                       |
| Section 8 test 4    | `politics.test.ts`                                | whip preview identical and RNG-free; a vote draws exactly 300 times                                                                                              |
| M3 gate             | `elections.test.ts`                               | 200 seeds × 3 constitutions: valid states; PR seat shares within 3 points of qualifying vote shares; thresholds respected; FPTP winner's bonus in > 95% of seeds |
| M1 gate             | `m1-gate-1..4.test.ts`                            | 500 seeds × 20 cycles, 0 failures (runs that lose office end early, legitimately)                                                                                |
| Soak                | `pnpm sim:soak --runs 500 --cycles 20`            | failures=0, replayMismatches=0, 166.5 s (~14 ms per cycle)                                                                                                       |
| Golden replays      | `pnpm replay:verify`                              | 2/2 ok (hashes intentionally updated)                                                                                                                            |
| Browser determinism | client page in the desktop app's Chromium browser | engine `9964979c85d39334`: identical to Node; first election ran at cycle 16                                                                                     |
| Playwright          | `pnpm test:browser`                               | not run locally; runs in CI                                                                                                                                      |

## Risks and surprises

- **The M2 typecheck claim was wrong.** Three test-only type errors shipped with M2 because `pnpm -s typecheck | tail` hid failures. Fixed, and verified per package now (D-032). CI on the M2 commits likely failed at typecheck.
- **State size and speed.** Legislators more than doubled the state (52 KB → 137 KB). A cycle still costs ~14 ms, but cloning dominates; structural sharing may be needed before M6 adds scenarios.
- **Placeholder government formation.** The largest party always governs with its nearest partners. Coalition bargaining (M5) will replace it, and with it the "removed if not largest" rule.
- **First elections are dangerous.** About 20% of random-bot runs lose the first election. Expected for now (no campaigning tools yet), but it shapes early balance.
- **CI still unobserved** (private repo).

## Next three tasks

1. M4 verb definition loader, the 12 core verbs plus extended verbs, the Effect union executor, exposure and witnesses, and the generic fallback resolver.
2. Actor loop: goals, price and fears, memory ring with sticky entries, relationship graph and `ripple`, advisors with distortions and tells.
3. Plans, the condition language, contingencies, Plan B tokens, contested groups, and 20 synergy rules.

## Questions for David

1. Is losing the very first election about one time in five (with no campaigning tools yet) acceptable for now?
2. Should Valdoria default to the proportional republic (coalitions likely) or Westminster (single-party majorities likely)?
3. Should snap elections stay a head-of-government power in the default republic?
4. Upgrade local Node to 20+ before M4?
