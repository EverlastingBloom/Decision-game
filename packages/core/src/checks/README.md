# checks

**Status:** M2 (done). Spec: docs/DESIGN.md.

**Purpose.** The single check resolver (section 5): modifiers, pressure score, logistic odds, tiers.

**Inputs.** CheckSpec + state

**Outputs.** CheckResolved events with full modifier breakdown

**Invariants.**

- p is always in [0.03, 0.97]; tiers: crit success, success, partial, failure, crit failure.
- Odds shown to the player are fogged by observation level with hash-based noise.

**API.** `collectModifiers`, `computeOdds`, `tierFor`, `resolveCheck` (forked roll, stable key), `displayOdds` and `displayModifiers` (fog), `effectiveOddsLevel` (tier caps). Tables: content `checks/checks.yaml`, `difficulty/difficulty.yaml`.
