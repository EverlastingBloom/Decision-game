# foreign

**Status:** M10 slice 4 (D-115): the world AI. Slice 5 (D-116): the diplomacy toolbox and treaties. Slice 6a (D-117): summits and crisis diplomacy. The war room comes in slice 7. Spec: docs/DESIGN.md section 13.

**Purpose.** Foreign nations as lite engines with their own leaders, goals, economies, and domestic politics; the world update loop; contagion into the player's country.

**Inputs.** `world.nations`, `world.blocs`, sanctions, treaties, the player's verbs on nations, the dossier, content `foreign/foreign.yaml`, `diplomacy/diplomacy.yaml`, and the nation template's `neighbors`, `blocs`, and `treaties`.

**Outputs.** `NationActed` (when seen), `NationStatusChanged`, `WorldShock`, `SanctionsImposed` / `SanctionsLifted`, `PlayerFolded`, `BlocDefection` events; slice 5: `DiplomacyResolved`, `TreatySigned`, `TreatyRatified` / `TreatyRejected` (with the tally), `TreatyBreached`, `TreatyBroken`, `TreatyExpired`, `PactTriggered`, `PactHonoured` / `PactAbandoned`, `ObligationIncurred` / `Honoured` / `Broken`; ratification bills in the legislature; annex secrets; the economy's shocks (global recession, commodity swing); `world.demandDrag` (read by the economy); `world.foreignBacking` and `regional_coup_precedent` (read by the CRI); `refugee_flow` (read by the refugee surge generator); `view.world`.

**API.** `foreignUpkeep` (Aftermath, before the escalation ladder), `foreignAfterVerb` (after each resolved verb), `seedWorldAI` (generation and the v13 -> v14 migration), `scoreActions` / `chooseAction` (the goal engine), `sanctionersOf`, `liftSanction`, `grudgeOf`, `addGrudge`, `makeForeignLeader`.

**Files.** `setup.ts` (leaders, goals, relations, blocs), `world.ts` (steps 1 and 4: economies, statuses, world shocks, contagion, demand drag, relations), `ai.ts` (steps 2, 3, 5: the goal engine, actions, sanction packages, fog; the player's visible acts), `diplomacy.ts` (the `diplomacy` verb: `planDiplomacy`, `diplomacyOdds`, `applyDiplomacy`), `treaties.ts` (`signTreaty`, ratification hooks for the procedure, `treatyUpkeep`, `treatyAfterVerb`, `seedTreaties`), `summit.ts` (`openSummit`, `summitMove` for the `SummitMove` command, `summitLeverage`, `summitUtility`, `summitReservation`, `summitUpkeep`: crisis summits and lapses).

**Invariants.**

- Nations react only to the player's visible behaviour: beliefs (resolve, hostility, reliability) move on folds, hostile acts, and bloc defections, never on the true dossier.
- Sorted by NationId; every draw is a fork of the `world` stream keyed by tick and nation.
- At most one action per nation per cycle. Covert acts are logged with `seen`; the view shows only seen ones.
- GDP stays positive; relations, beliefs, stability, and foreign backing stay in 0..100 (`validateState`).
- What a foreign act does to you fades or can be answered: party funding is a `foreign_money:<party>` flag with a half-life, never lasting appeal (D-137).
- Foreign leaders have the `foreign_leader` role and no domestic verbs.
- A defense trigger fires once per incident (an aggressor outside the treaty against one party); the incident ends when the attack does.
- A treaty awaiting ratification has its bill in the pipeline; killed or withdrawn, the treaty is rejected and the bill leaves.
- A secret annex is an ordinary secret (section 14): only the leak engine reveals it.
- Every summit ends within its rounds or lapses at its deadline; a crisis summit opens once per crisis (`crisisLatch`). The view never shows a nation's ideals or reservation.
