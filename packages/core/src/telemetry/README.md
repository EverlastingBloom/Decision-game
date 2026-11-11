# telemetry

**Status:** M2. Spec: docs/DESIGN.md.

**Purpose.** Metrics, derived indices (EHI, UP, CRI, CRED, GOV), and statistics fog.

**Inputs.** nation state

**Outputs.** derived indices on state; fogged readouts

**Invariants.**

- Derived indices are computed at Briefing and stored on state.
- reported = true + lag + bias + noise (section 11).
