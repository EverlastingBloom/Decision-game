# economy

**Status:** M2 (done). Spec: docs/DESIGN.md.

**Purpose.** Coupled macro model on monthly sub-steps (section 11).

**Inputs.** policy, shocks, state

**Outputs.** updated econ metrics

**Invariants.**

- Fixed update order; debt identity holds after every sub-step; no NaN.

**API.** `economyCycle(state, content, { shocks })` runs one cycle at Briefing and returns events; `economySubstep` is one month; `calibrateEconomy` makes generation a steady state; `statsLag` and `laggedValue` feed statistics fog. Coefficients: content `economy/economy.yaml`, shocks `shocks/shocks.yaml`.
