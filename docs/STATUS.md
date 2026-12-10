# Status

**Date:** 2026-12-11 · **Milestone:** M10 Military and Foreign Policy: slices 1 and 2 of 7 done (plan D-104). M9 done; its balance gate closed on the user's call (D-102, D-103).

## M10: Military and Foreign Policy (plan: D-104)

- **Slice 1 done:** the operations layer. A `mission` verb sends a branch under a commander against a nation or into a region. The odds come from the section 12 Power model (R → P as the check base, through a new `operation` check kind). Outcome tiers map to objective, casualties, morale, approval, border tension, trust, unrest, discontent, and cost. The escalation ladder runs per nation with hysteresis and per-cycle costs, and war weariness comes from casualties and time at war. Four neighbour nations are generated. State v9 (D-105). Section 12 test 2 passes (`military.test.ts`, 11 tests).
- **Slice 2 done:** the army as an institution. Four verbs: `procure` (delivery after some cycles, kickbacks by corruption that become secrets), `military_reform` (conscription, doctrine, the defence budget), `coup_proof` (counterbalancing with a presidential guard, commissars, rotation, patronage, counterintelligence), and `purge`. Officers' discontent drifts slowly toward a resting level plus nine labelled drivers. The CRI follows the spec, with counterintelligence wired and a politicization term from doctrine. Purge scars and counterintelligence breed paranoia, which names innocent officers in the intel reports. State v10 (D-107). Section 12 test 3 passes (`institution.test.ts`, 16 tests).
- **Next:** slice 3, the full coup state machine (Latent to Success, Failure, CivilWar, or Negotiated; early warnings; interventions by stage; three sub-rounds at key sites; the orders-refused check; civil and soft coups).

## M9: Adaptive Opposition and Difficulty (plan: D-087)

- **Slice 1 done:** the Shadow Dossier: a truth profile from every act, per-observer views from what each observer witnessed (proxies absorb untraced acts; parties and factions remember what their people saw), the adaptation dial, decay with a 6-cycle half-life, pattern memory with predictability and a playbook; state v8 with a v7 migration (D-089). Section 16 tests 2 and 4 pass (`dossier.test.ts`, 8 tests).
- **Slice 2 done:** counters (8): switched on when an observer's view believes a habit with enough confidence, telegraphed once through the press, acting only through event weights, NPC utility for the observer's own people, and labelled A_adapt terms on the player's checks, each scaled by the dial and capped by the adaptation setting; a firing log for the post-mortem; the army always witnesses force (D-090). Section 16 tests 1 and 3 pass (`counters.test.ts`, 8 tests).
- **Slice 3 done:** rivals and deception: Out of Character (a counter whose observers did not see the act coming misfires into a surprise bonus and plants `rival_misread`), key rivals answering the move they expect, a small cost for breaking your own habit, feint, counterintelligence, decoys, a trainable poker face that fades, and four baits with tells, cooldowns by setting, and traps scaled by setting (D-093). Section 16 test 5 passes (`rivals.test.ts`, 16 tests).
- **Slice 4 done:** the rest of the tier table (advisor honesty, a captured advisor on Day 50, the rumor false-rate, intel costs, Habit Meter visibility, save and curiosity policies, the Day 50 start); faction tension meters with neglect, demands, grievances, provocation, relief, and lines at 40, 60, 80, and 100 (hint, warning, an ultimatum with a deadline in actions, a breakpoint by faction kind); quotas per term and the punishment ladder; successors for permanent losses (D-097). Section 17 tests 1 to 3 pass (`difficulty.test.ts`, 19 tests).
- **Slice 5 done:** the run end writes the KnowledgeBase (legend profile, counter and bait notes, runs completed) and the view carries it out at GameOver; a new run takes it and starts its observers from the legend prior; the full Post-Mortem data (timeline, habits and who learned them, counters fired, true odds at each pivotal choice and every scenario's true chances that cycle, planted intel, hidden goals, baits, knowledge unlocked); counters grow to 28 (D-099). Section 17 test 4 passes (`legend.test.ts`, 7 tests).
- **Slice 6 done:** the client screens: a new-game screen with the difficulty choice (and the legend note, or a clean slate), the Habit Meter and What They Think of You in the Notebook (gated by tier and intel), the Out of Character mark on actions, the full Post-Mortem screen that saves the KnowledgeBase through a new `StorageAdapter`, and a dev Dossier Inspector (D-100). `reputation.test.ts` (6) and `client/test/storage.test.ts` (3).
- **Slice 7 done:** the Heuristic Competent, Habitual, and Oracle bots; `pnpm sim:adapt` (how fast the world reads a habit, which counters fire); `pnpm sim:balance` (survival by tier and bot) (D-101). `bots.test.ts` (4).
- **Gate review:** section 16 tests 1 to 5 and section 17 tests 1 to 4 pass. The balance harness runs but is **not within the targets**. Survival is decided by the founding seat margin and the election noise, not by play or tier (Competent = Oracle = 65% on every tier). The levers are in `docs/BALANCE.md` and await a design decision.
- **Balance pass 1 done (D-102):** you now lose office only when your party is not the largest and the outgoing government has lost its majority; election noise scales with the tier; approval counts double at the polls; Realpolitik and Day 50 start with a thinner inherited majority. 40 seeds: Competent 88 / 90 / 73 / 53, Random 40 / 30 / 13 / 13, Habitual 0, Oracle 95 / 95 / 90 / 88. The fairness gate (Oracle 70%+ on Statesman) passes and information has value; Competent and Random are still high, Habitual low. Next calls: a thinner Statesman start, and military/donor income for the habit styles.
- **Gate closed (D-103):** the user ruled the founding majority is the luck of the draw (no designed thinning on Statesman). The M9 gate closes on that call; the band gaps and military/donor income carry over to M11.

## M8: Information Warfare (plan: D-079) · done (D-085)

- **Slice 1 done:** observation decay with floors; seven intel sources with hidden reliability, ownership, and independence groups; 1 to 3 reports per Briefing on plots, defection, coups, bank stress, and secrets, some planted; beliefs in log-odds with the circular-reporting discount; `VerifyReport` cross-checks; overreaction to unchecked planted intel; state v7 with a v6 migration (D-080). Section 14 tests 1 and 2 pass (`info.test.ts`, 10 tests).
- **Slice 2 done:** rumors spread SIR-style and fade with age and denials, drift between party colleagues, start from the world's state (insolvency talk after a failed auction), and can make themselves true (a strong insolvency rumor requests the bank run: 37.4% of 500 runs at 0.75 strength); player responses: deny (backfires if true), change the subject, find the source, put out the evidence (D-081). Section 14 test 3 passes (`rumors.test.ts`, 10 tests).
- **Slice 3 done:** four outlets with owners, ideology, independence, and access; every event becomes a story competing for a conserved share of attention (heat, novelty, hidden valence); each outlet frames each story (same fact, different headline); Aftermath front pages with one spun headline and earned spin hints; voter blocs read a media diet and move national approval; press actions including the press conference and regulation (D-082). Y5 acceptance (shares, crowding, novelty) passes (`press.test.ts`, 11 tests).
- **Slice 4 done:** secrets leak by holder temperament (grudge, price, streak, press freedom, age, loyalty, fear); strong evidence makes scandals, weak evidence rumors; release it yourself, bury it (a surfacing burial is a cover-up with the Y5 multiplier and a press backlash), or discredit the leak; your own leaks are traced against your poker face; a secrets ledger in the view (D-083). `secrets.test.ts`, 9 tests.
- **Slice 5 done:** the Lab Notebook (every action and the outcome seen, as tallies), the Hypothesis Board (pin, evidence as counts, confirm after 5 consistent cases), Field Manual v1 notes from what you witnessed, probes four and five (pilot program, tabletop exercise), fogged odds through `engine.odds`, and a dev truth overlay (D-084). Section 14 test 4 passes (`knowledge.test.ts`, 11 tests).
- **Slice 6 done:** the Intel, Press room, and Notebook scenes; fogged odds on every action in the target drawer; portrait tells on advisor memos (D-085).
- **Gate passed:** section 14 tests 1 to 4; the UI shows fog for odds (words, bands, points), whip counts, and statistics.

## M7: Vertical Slice (D-073) · gate passed (D-078)

- **Built:** the morning papers, decision interrupts, a basic Plan Board, and the text Post-Mortem join the M1 to M5 panels; the keyboard-only cycle works (verified in the desktop app browser, no console errors).
- **Playtest round 1 (D-074):** first feedback was that the UI looked bad; the game screen was redesigned (pixel theme with bundled OFL fonts, scene rail, two-row top bar with phase stepper and resources, inbox column, scene mood colours, optional CRT overlay). Round 2 (D-075): the desk, briefing, parliament, negotiation, law workshop, and actions were rebuilt for readability (a hemicycle with a dot per member, metric cards, a newspaper front page, party cards, guided choosers). Round 3 (D-076): target drawer (select anyone, see what you know, queue an action), an always-visible action tray, a Cabinet scene with observation-sharpened portraits, faction moods, settings (size, contrast, motion, CRT), scene hotkeys, and readable refusal messages. Playtest resumes on the new screen.
- **FAFO UI lint (D-077):** label strings, decision options, verb and clause names, and the client source are linted for value-judging words and good/bad styling (`pnpm content:lint`; `fafo-ui.test.ts`, 7 tests). M7 scope is complete.
- **Gate (human):** David plays a full term in the browser client (`pnpm dev`), reads the Post-Mortem, and writes feedback into `docs/DECISIONS.md` before M8 begins.

## M6: Flags, Scenarios, Systemic Events (plan: D-067)

- **Slice 1 done:** sprout rules with variable binding, labelled probability breakdowns, delays, cooldowns, and post-hoc reveals; 33 event templates and 40 sprouts that read every flag M4 and M5 content plants (content lint: 0 orphan warnings); state v6 with a v5 → v6 migration (D-068); `sprouts.test.ts` (7 tests).
- **Slice 2 done:** the scenario framework with roles, triggers, tripwires, ordered transitions, player outs, endings, and the telegraph rule enforced by the engine; five scenarios (military coup, coalition betrayal, bank run, charismatic outsider, protest wave); the general who warns of the coup (D-069). Section 15 tests 2 and 3 pass (`scenarios.test.ts`, 7 tests).
- **Slice 3 done:** the systemic event generator: 1 to 4 events a Briefing by volatility, diversity penalty, pileup limit, 21 templates, interrupt decisions that default to their first option at Resolution (D-070); `generator.test.ts` (6 tests).
- **Slice 4 done:** the cascade tracker and post-mortem data (pivotal choices traced from flags and probability breakdowns back to verbs, laws, and broken promises), the full linter (orphan flags and free lunches are errors) (D-072).
- **Gate passed:** section 15 tests 1 to 4 (golden chain: the outsider starts in 27.5% of 200 runs, always at cycle 5; counterfactual: the warning comes first in >= 90% of coups with the pardon, never without; telegraph: 0 violations in 1,000 runs; linter catches all three defects). Soak: 2,000 runs x 20 cycles, 0 failures, 0 replay mismatches, 1,248 s.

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

- The game ships as a Windows .exe, not a website. The Tauri v2 shell is in `packages/client/src-tauri` with `pnpm desktop:dev` and `pnpm desktop:build` (Rust 1.99.1, VS Build Tools 2022 with the C++ workload, WebView2). Build from PowerShell or cmd: Git Bash shadows MSVC `link.exe` with its own `link`.
- **Desktop port done (D-086, 2026-11-12):** `pnpm desktop:build` produces `target/release/mandate.exe` (4.2 MB) and `bundle/nsis/Mandate_0.1.0_x64-setup.exe` (2.3 MB). The .exe opens the game window and renders the full layout at 150% display scaling. WebView2's classic scrollbars made the scene rail overflow sideways; fixed with thin, palette-coloured scrollbars and no horizontal overflow on the rail. Signing, a strict CSP, and final icon art wait for M11.
- **Desktop feel (D-088):** a left click on any target opens an action wheel (categories in a ring, actions with cost and fogged odds beside it, the centre opens the file); native scrollbars are replaced by the game's own pixel thumbs with edge fades; the browser right-click menu, text selection, dragging, and (in release) browser shortcuts are off. `packages/client/test/desktop-feel.test.ts` (12 tests).
- **Command HUD (D-092):** the game screen is a stage (the chamber, large, with gauges) under a ribbon (phase track, resources) and a dock (scenes, End Phase), with event cards on the right; every other scene opens as a framed window over the dimmed stage, and Esc returns to it.
- **Scene centrepieces (D-094):** the Press room is a newsstand (papers on a rack with tone stamps, a podium, the voter blocs as an audience) and Intel is a corkboard (claims as pinned index cards with report slips, rumours as sticky notes, secrets as folders, sources as ID badges).

## Test results (actual output, 2026-11-12, Node 18.16, Windows 11)

| Check                     | Command                                       | Result                                                                                                                                                                             |
| ------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck / lint / format | per package, `pnpm lint`, `pnpm format:check` | clean                                                                                                                                                                              |
| Content                   | `pnpm content:lint`                           | 0 errors, 0 warnings (orphan flags are now errors, and there are none)                                                                                                             |
| Tests                     | `pnpm test`                                   | 40 files, 305 tests passed, 145 s wall                                                                                                                                             |
| Section 15 tests 1 to 4   | `m6-gate`, `scenarios`, `postmortem`          | golden chain 27.5% (band 25 to 60%), never before cycle 5; counterfactual >= 90% vs 0%; telegraph 0 violations in 1,000 runs; linter fails on orphan, free lunch, missing tripwire |
| Soak                      | `pnpm sim:soak --runs 2000 --cycles 20`       | failures=0, replayMismatches=0, 1,248 s                                                                                                                                            |
| M5 gate                   | `m5-gate.test.ts`                             | budget passed, partner lost, majority rebuilt (10 of 11 eligible seeds)                                                                                                            |
| M4 gate                   | `m4-gate-1..4`                                | 100 seeds x 100 cycles NPC-only, with sprouts, scenarios, and systemic events live: 0 failures                                                                                     |
| M1 gate                   | `m1-gate-1..4`                                | 500 seeds x 20 cycles with the full random bot: 0 failures                                                                                                                         |
| Golden replays            | `pnpm replay:verify`                          | 2/2 ok (seed 42 `ff224bb535721a20`, seed 7 `373982f7fff0a4e4`)                                                                                                                     |
| Desktop .exe              | `pnpm desktop:build`                          | not built (VS C++ workload missing; parked)                                                                                                                                        |

## Risks and surprises

- **The world is busier now.** Every Briefing draws 1 to 4 systemic events and every Aftermath runs 42 sprouts and up to 4 scenarios. Gates stay at 0 failures, but nobody has played it yet; M7 playtesting decides whether it reads as a living country or as noise.
- **Post-mortem gaps.** A scenario started by a request (a law or a sprout asking for it) is not yet credited to the choice that asked (D-072).

- **Balance is untested.** Many M5 weights are first guesses (D-058 to D-065). Parties were far too easy to please until the satisfaction span went from 100 to 40, and the gate shows a bot that only takes counters and hands out favors can still rebuild a majority. M9 balancing should look hard at negotiation.
- **One slip does not end a coalition; patterns do.** A single broken policy promise peaks at a public warning and cools off. Intended, but worth a playtest check in M7.
- **Law effects lean on fidelity normalization** (D-062). The spec formula taken raw makes laws about 15% effective; the reference levels are a design call to confirm.
- **Speed.** The full suite takes about 130 s locally; the gate shards dominate.
- **CI still unobserved** (private repo).

## Next three tasks

1. David's M7 playtest: a full term in the browser client, then feedback in `docs/DECISIONS.md` (the M7 gate).
2. A balance pass from that feedback (negotiation weights, sprout odds, generator weights such as the frequent border incidents).
3. M8 Information Warfare (section 14) once the feedback is in.

## Questions for David

1. NPCs currently act about four times per cycle. Is that the right amount of off-screen noise, or should the world be quieter?
2. Should the honeymoon (learning budget) line show in the Briefing at every difficulty, or only on Observer and Statesman?
3. Is a promised post due in 8 cycles (2 years of game time) the right horizon before it counts as a broken promise?
4. Upgrade local Node to 20+ (still pinned to Node 18 tooling)?
5. M5 defaults to confirm: a failed budget rolls over (could be shutdown or a fall); after a missed formation deadline a grand coalition forms (could be minority or a new election); a party with no named member besides its leader cannot split.
