# scenarios

**Status:** M6, framework done (D-069). Spec: docs/DESIGN.md section 15.

**Purpose.** Scenario state machines with roles, tripwires, transitions, player outs, and endings.

**API.** `scenarioUpkeep` (Aftermath: requests, triggers, steps), `startScenario`, `castRoles`, `scenarioDef`.

**Inputs.** content `scenarios/`, `scenario_request:<id>` flags, flags, telemetry, actors, verb history (outs)

**Outputs.** ScenarioStarted / ScenarioAdvanced (with probability breakdowns) / ScenarioEnded events, warning events, endings (a partner leaves, GameOver)

**Invariants.**

- Telegraph rule: an irreversible state is entered only after a warning at least one cycle earlier.
- One instance per definition; at most `maxActive` running.
