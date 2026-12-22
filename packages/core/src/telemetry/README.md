# telemetry

**Status:** M2 (done). Spec: docs/DESIGN.md.

**Purpose.** Metrics, derived indices (EHI, UP, CRI, CRED, GOV), and statistics fog.

**Inputs.** nation state

**Outputs.** derived indices on state; fogged readouts

**Invariants.**

- Derived indices are computed at Briefing and stored on state.
- reported = true + lag + bias + noise (section 11).

**API.** `readMetric` / `writeMetric` over `econ.*`, `society.*`, `security.*`, `derived.*`, `player.*`; `curveValue`; `computeEhi`, `computeUp`, `computeCri`, `computeGov`, `computeLegitimacy`; `computeDerived(state, content, advanceCred)`. Weights: content `telemetry/telemetry.yaml`. Officers' respect lowers the CRI only up to `cri.militaryRespectMax`, so unspent military income buys nothing (D-138).
