# military

**Status:** M10 slice 1 (operations layer, D-105). Slices 2 and 3 add the army as an institution and the full coup state machine. Spec: docs/DESIGN.md section 12.

**Purpose.** Military state, operations layer, civil-military tension, CRI, coup state machine.

**Inputs.** forces (`nation.military`), commanders (actors), foreign nations (`world.nations`), observation (intel advantage), content `military/military.yaml`.

**Outputs.** mission outcomes (`MissionResolved`), the escalation ladder per nation (`EscalationChanged`), casualties, war weariness, later CRI and coup stages.

**Operations (`operations.ts`).**

- `forcePower` is the section 12 product: size, quality, readiness, equipment, logistics, morale, intel advantage, terrain, and commander skill.
- `warOdds(R)` is `1 / (1 + e^(-kWar ln R))`. `operationBase(p)` inverts the section 5 logistic, so an unmodified check of kind `operation` succeeds with probability P.
- `planMission` reads the `mission` verb's params (mission, branch, commander) with defaults.
- `applyOperation` maps the outcome tier to objective, casualties, morale, approval, border tension, trust, regional unrest, officers' discontent, and cost (added to the debt).
- `militaryUpkeep` (Aftermath) moves the ladder (none, show of force, skirmish, limited war, full war; up at once, down one step below a gap), charges its per-cycle costs, bleeds the army at war, cools tension in peace, and applies war weariness from casualties in the window.

**Invariants.**

- Every coup stage emits an early-warning artifact (slice 3).
- Escalation entries and deployments name real nations, branches, and actors; branch size and morale stay in range (`validateState`).
- No platform-variant math: `detExp` and `detLn` only.
