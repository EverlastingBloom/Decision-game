# state

**Status:** M1 (done). Spec: docs/DESIGN.md.

**Purpose.** WorldState types (section 4), the nation generator, and validateState.

**Inputs.** content bundle + NewGameSetup

**Outputs.** a valid WorldState; violation lists

**Invariants.**

- All persisted data is JSON: null instead of undefined, no classes or functions.
- SPEC fields are never removed or renamed (see docs/DECISIONS.md D-003, D-004).
- generateWorld uses the worldgen stream for structure and npc.<id> streams for traits.
- validateState covers section 4 invariants 1-6 plus capitals and phase consistency.
