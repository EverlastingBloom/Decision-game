# politics

**Status:** M3 (done); the civil and soft coups added in M10 slice 3b (D-114). Spec: docs/DESIGN.md sections 8 and 15.

**Purpose.** Constitutions as data, electoral systems, procedures, whip count, votes, elections.

**Inputs.** constitution + parties + blocs

**Outputs.** seat allocations, vote roll-calls

**Invariants.**

- D'Hondt and Sainte-Lague golden fixtures; allocations sum to seat totals.
- The uprising ends the run only when mobilization x eliteSplit x paralysis reaches the threshold and the order to clear the streets fails the refusal check; both coups resolve a cycle after a warning.
- Spill pledges are secret; the view shows only ranges that contain the true counts.

**API.** `electoral` (allocators, `thresholdMet`, `overrideSucceeds`), `elections` (`generateBlocs`, `calibrateAppeal`, `runElection`, `chooseGovernment` (M3 placeholder, unused since D-061), `applyGovernment`, `seatLegislators`), `whip` (`supportFor`, `whipCount`, `foggedWhipCount`, `resolveVote`), `procedure` (`processResolution`, `maybeTableOpposition`, `holdElection`, `callSnapElection`, `draftBill`, `proposeBill`), `uprising` (M10 slice 3b: `uprisingHook`, `noteRepression`, `uprisingLive`, `eliteSplitOf`, `organizerMultiplier`), `spill` (M10 slice 3b: `spillHook`, `spillView`, `caucusSeats`, `pledgeChances`). Tables: content `constitutions/`, `politics/politics.yaml` (incl. `uprising` and `spill`).
