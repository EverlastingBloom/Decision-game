# economy

**Status:** M2. Spec: docs/DESIGN.md.

**Purpose.** Coupled macro model on monthly sub-steps (section 11).

**Inputs.** policy, shocks, state

**Outputs.** updated econ metrics

**Invariants.**

- Fixed update order; debt identity holds after every sub-step; no NaN.
