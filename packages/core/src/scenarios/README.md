# scenarios

**Status:** M6, framework done (D-069); code hooks (M10, D-113, D-114); region, nation, and outlet roles and the entity effect, with the last six section 15 scenarios (M10 slice 6c, D-120). Spec: docs/DESIGN.md section 15.

**Purpose.** Scenario state machines with roles, tripwires, transitions, player outs, and endings.

**API.** `scenarioUpkeep` (Aftermath: requests, triggers, steps), `startScenario`, `castRoles`, `scenarioDef`.

**Inputs.** content `scenarios/`, `scenario_request:<id>` flags, flags, telemetry, actors, verb history (outs)

**Outputs.** ScenarioStarted / ScenarioAdvanced (with probability breakdowns) / ScenarioEnded events, warning events, endings (a partner leaves, GameOver)

**Invariants.**

- Telegraph rule: an irreversible state is entered only after a warning at least one cycle earlier.
- One instance per definition; at most `maxActive` running.
- Roles are actors, parties (M6), or regions, foreign nations, and press outlets (M10 slice 6c); a region role is hit by a verb on the region or its governor, a nation role by one on the nation. An `entity` effect moves a role's numbers (`applyEntity` in flags/templates).
- A state may hand over to a code hook (`engine`): `coupPlot`, `coupExecution` (military/coup), `uprising`, `spill` (politics/). The table is `SCENARIO_HOOKS` here.

**Scenario packs** (`packs.ts`, M11 slice 5, D-132): a pack (`content/packs/`) picks the nation and constitution at generation, then, after the tier's start, starts its scenarios (cast like Day 50's crises), plants its flags and moves its starting metrics. During play it only multiplies event weights (`packEventFactor`, applied in `eventCandidates`). The run remembers it as `state.packId` (state v18).
