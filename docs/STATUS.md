# Status

**Date:** 2026-11-12 · **Milestone:** M6 in progress (M0 to M5 done) · **Next:** M6 slice 4 (cascade tracker, post-mortem data)

## M6 in progress (plan: D-067)

- **Slice 1 done:** sprout rules with variable binding, labelled probability breakdowns, delays, cooldowns, and post-hoc reveals; 33 event templates and 40 sprouts that read every flag M4 and M5 content plants (content lint: 0 orphan warnings); state v6 with a v5 → v6 migration (D-068); `sprouts.test.ts` (7 tests).
- **Slice 2 done:** the scenario framework with roles, triggers, tripwires, ordered transitions, player outs, endings, and the telegraph rule enforced by the engine; five scenarios (military coup, coalition betrayal, bank run, charismatic outsider, protest wave); the general who warns of the coup (D-069). Section 15 tests 2 and 3 pass (`scenarios.test.ts`, 7 tests).
- **Slice 3 done:** the systemic event generator: 1 to 4 events a Briefing by volatility, diversity penalty, pileup limit, 21 templates, interrupt decisions that default to their first option at Resolution (D-070); `generator.test.ts` (6 tests).
- **Next:** the cascade tracker and post-mortem data, the full linter (orphans as errors, positive-only effects), then the gate.

## M5: Coalition and Lawmaking (plan: D-055)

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
- **Slice 9 done (gate):** minority governments can court new partners mid-term (D-066). The M5 gate playthrough passes a budget, loses a partner over broken promises, and rebuilds a majority on 10 of 11 eligible seeds (`m5-gate.test.ts`).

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

| Check                   | Command                                                          | Result                                                                                                                                                                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck               | `tsc --noEmit` per package                                       | clean                                                                                                                                                                                                                                                                        |
| Lint / format           | `pnpm lint`, `pnpm format:check`                                 | clean                                                                                                                                                                                                                                                                        |
| Content                 | `pnpm content:lint`                                              | 0 errors, 17 warnings (orphan flags; they become errors in M6)                                                                                                                                                                                                               |
| Tests                   | `pnpm test`                                                      | 35 files, 278 tests passed, 131 s wall                                                                                                                                                                                                                                       |
| Section 9 tests 1 to 5  | `coalition`, `compliance`, `negotiation`                         | Banzhaf fixture exact; formation never breaks a mutual red line (300 seeds); a severity 8 breach costs >= 20 trust and starts at a public warning; a leak hits every excluded partner and plants `ScandalLeak`; talks always end (unlimited rounds, 30 seeds x 3 strategies) |
| Section 10 tests 1 to 4 | `law`                                                            | killed bills wait a cycle; `fuel_subsidy_cut` at 40 matches the documented +0 and +1 effects with a hidden flag; strike rate within 0.035 of p over 2,000 rulings; f = 0.5 halves the effect and a dishonest minister overstates                                             |
| Slice tests             | `fragmentation`, `formation-flow`, `amendments`, `special-bills` | splits, poaching, mergers, expulsion; caretaker formation and fallbacks; amendments and speeches; budget, decrees, sunsets, repeal                                                                                                                                           |
| M5 gate                 | `m5-gate.test.ts`                                                | budget passed, partner lost, majority rebuilt on 10 of 11 eligible seeds; deterministic                                                                                                                                                                                      |
| M4 gate                 | `m4-gate-1..4`                                                   | 100 seeds x 100 cycles NPC-only: 0 failures                                                                                                                                                                                                                                  |
| M1 gate                 | `m1-gate-1..4`                                                   | 500 seeds x 20 cycles with a bot that negotiates, drafts, amends, and speaks: 0 failures                                                                                                                                                                                     |
| Golden replays          | `pnpm replay:verify`                                             | 2/2 ok (seed 42 `5b074979a31e21f9`, seed 7 `e8335d8cda3157b7`)                                                                                                                                                                                                               |
| Client                  | desktop app browser                                              | coalition, bargaining table, and law workshop panels render; drafting, talks, and amendments work; no console errors                                                                                                                                                         |
| Desktop .exe            | `pnpm desktop:build`                                             | not built: VS Build Tools need the C++ workload (parked by David)                                                                                                                                                                                                            |

## Risks and surprises

- **Balance is untested.** Many M5 weights are first guesses (D-058 to D-065). Parties were far too easy to please until the satisfaction span went from 100 to 40, and the gate shows a bot that only takes counters and hands out favors can still rebuild a majority. M9 balancing should look hard at negotiation.
- **One slip does not end a coalition; patterns do.** A single broken policy promise peaks at a public warning and cools off. Intended, but worth a playtest check in M7.
- **Law effects lean on fidelity normalization** (D-062). The spec formula taken raw makes laws about 15% effective; the reference levels are a design call to confirm.
- **Speed.** The full suite takes about 130 s locally; the gate shards dominate.
- **CI still unobserved** (private repo).

## Next three tasks

1. M6 slice 1: sprout rules (content `sprouts/`), the sprout engine with delays, cooldowns, and probability breakdowns, per-key flag half-lives, and the orphan-flag rule as an error.
2. M6 slice 2: the scenario framework (state machines with roles, tripwires, transitions, player outs, outcomes) and its first scenarios (military coup on a lite military state, coalition betrayal, bank run, the outsider rise the fuel subsidy cut requests).
3. M6 slice 3: the systemic event generator, the cascade tracker and post-mortem data, the full content linter, and the M6 gate (golden chain, counterfactual, telegraph over 1,000 runs, 2,000-run soak).

## Questions for David

1. NPCs currently act about four times per cycle. Is that the right amount of off-screen noise, or should the world be quieter?
2. Should the honeymoon (learning budget) line show in the Briefing at every difficulty, or only on Observer and Statesman?
3. Is a promised post due in 8 cycles (2 years of game time) the right horizon before it counts as a broken promise?
4. Upgrade local Node to 20+ (still pinned to Node 18 tooling)?
5. M5 defaults to confirm: a failed budget rolls over (could be shutdown or a fall); after a missed formation deadline a grand coalition forms (could be minority or a new election); a party with no named member besides its leader cannot split.
