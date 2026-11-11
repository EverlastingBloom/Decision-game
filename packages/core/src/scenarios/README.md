# scenarios

**Status:** M6. Spec: docs/DESIGN.md.

**Purpose.** Scenario state machines with tripwires, player outs, and endings (section 15).

**Inputs.** flags, telemetry, actors

**Outputs.** scenario transitions with probability breakdowns

**Invariants.**

- Telegraph rule: a warning artifact at least one cycle before anything irreversible.
