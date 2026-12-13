# foreign

**Status:** M10 slice 4 (D-115): the world AI. Diplomacy toolbox, treaties, summits, and the war room come in slices 5 to 7. Spec: docs/DESIGN.md section 13.

**Purpose.** Foreign nations as lite engines with their own leaders, goals, economies, and domestic politics; the world update loop; contagion into the player's country.

**Inputs.** `world.nations`, `world.blocs`, sanctions, the player's verbs on nations, the dossier, content `foreign/foreign.yaml` and the nation template's `neighbors` and `blocs`.

**Outputs.** `NationActed` (when seen), `NationStatusChanged`, `WorldShock`, `SanctionsImposed` / `SanctionsLifted`, `PlayerFolded`, `BlocDefection` events; the economy's shocks (global recession, commodity swing); `world.demandDrag` (read by the economy); `world.foreignBacking` and `regional_coup_precedent` (read by the CRI); `refugee_flow` (read by the refugee surge generator); `view.world`.

**API.** `foreignUpkeep` (Aftermath, before the escalation ladder), `foreignAfterVerb` (after each resolved verb), `seedWorldAI` (generation and the v13 -> v14 migration), `scoreActions` / `chooseAction` (the goal engine), `sanctionersOf`, `liftSanction`, `grudgeOf`, `addGrudge`, `makeForeignLeader`.

**Files.** `setup.ts` (leaders, goals, relations, blocs), `world.ts` (steps 1 and 4: economies, statuses, world shocks, contagion, demand drag, relations), `ai.ts` (steps 2, 3, 5: the goal engine, actions, sanction packages, fog; the player's visible acts).

**Invariants.**

- Nations react only to the player's visible behaviour: beliefs (resolve, hostility, reliability) move on folds, hostile acts, and bloc defections, never on the true dossier.
- Sorted by NationId; every draw is a fork of the `world` stream keyed by tick and nation.
- At most one action per nation per cycle. Covert acts are logged with `seen`; the view shows only seen ones.
- GDP stays positive; relations, beliefs, stability, and foreign backing stay in 0..100 (`validateState`).
- Foreign leaders have the `foreign_leader` role and no domestic verbs.
