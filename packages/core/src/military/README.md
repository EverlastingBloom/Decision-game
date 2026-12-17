# military

**Status:** M10 slices 1 (operations layer, D-105) and 2 (the army as an institution, D-107). Slice 3a (D-113) adds the full coup state machine; 3b adds the civil and soft coups. Spec: docs/DESIGN.md section 12.

**Purpose.** Military state, operations layer, civil-military tension, CRI, coup state machine.

**Inputs.** forces (`nation.military`), commanders (actors), foreign nations (`world.nations`), observation (intel advantage), content `military/military.yaml`.

**Outputs.** mission outcomes (`MissionResolved`), the escalation ladder per nation (`EscalationChanged`), casualties, war weariness, later CRI and coup stages.

**Operations (`operations.ts`).**

- `forcePower` is the section 12 product: size, quality, readiness, equipment, logistics, morale, intel advantage, terrain, and commander skill.
- `warOdds(R)` is `1 / (1 + e^(-kWar ln R))`. `operationBase(p)` inverts the section 5 logistic, so an unmodified check of kind `operation` succeeds with probability P.
- `planMission` reads the `mission` verb's params (mission, branch, commander) with defaults.
- `applyOperation` maps the outcome tier to objective, casualties, morale, approval, border tension, trust, regional unrest, officers' discontent, and cost (added to the debt).
- `militaryUpkeep` (Aftermath) moves the ladder (none, show of force, skirmish, limited war, full war; up at once, down one step below a gap), charges its per-cycle costs, bleeds the army at war, cools tension in peace, and applies war weariness from casualties in the window.

**The army as an institution (`institution.ts`).**

- `applyProcure`, `applyReform`, `applyCoupProof`, and `applyPurge` carry out the `procure`, `military_reform`, `coup_proof`, and `purge` verbs (the player's government only).
- `institutionUpkeep` (Aftermath) delivers orders, pays the defence budget's difference from the founding share plus conscription and coup-proofing upkeep, updates the officers' budget and perks expectations, recomputes the nine labelled drivers, drifts discontent toward `rest + Σ weight × driver`, moves politicization toward the doctrine's level, and fades purge scars.
- `coupProofingScore` is the CRI's aggregate; `paranoiaOf`, `falsePositiveChance`, and `detectionChance` drive `counterintelReports` (Briefing), which files `plot` claims on officers through the interior ministry source.
- `doctrineBonus` and `commandPenalty` feed the operations layer's Power product; `repressionWillingness` is for slice 3's orders-refused check.

**The coup (`coup.ts`).** The `military_coup` scenario (content) hands two kinds of state to code through the scenario schema's `engine` field:

- `coupPlotHook` (PlotForming, Recruiting, DecisionPoint): detection against counterintelligence and investigations (evidence, a true report, the `coup_evidence` flag that makes an arrest lawful), recruitment of branches in Recruiting (`recruitChance`), and `rebelShare` for the content's conditions (`coup.rebelShare`, `coup.evidence`, `coup.detected`).
- `coupExecutionHook`: three sub-rounds over the palace, broadcast station, airport, and parliament (`branchPower`, war odds), with surprise, the crowd and the orders-refused check, foreign recognition, and the player's last moves; returns Suppressed, Negotiated, SeizedPower, or CivilWar and applies what each does to the plotter and the units.
- `refusalChance` is the orders-refused check; `missionRefusal` applies it to politically driven missions into restless regions.

**Invariants.**

- Every coup stage emits an early-warning artifact (slice 3).
- Escalation entries and deployments name real nations, branches, and actors; branch size and morale stay in range (`validateState`).
- Coup-proofing levels, paranoia, and drivers stay in 0..100; a kickback names a real actor; a new world (and a migrated save) starts with discontent at its equilibrium.
- No platform-variant math: `detExp` and `detLn` only.

**The war room (M10 slice 7, D-122).** `engine/view-military.ts` shows this module to the player: forces, borders (tension and the `escalationOf` rung), operations, coup-proofing. The client's World room (`client/src/warroom.tsx`) sends `mission` with `mission`, `branch`, and `commander` params from its order form.
