# politics

**Status:** M3 (done). Spec: docs/DESIGN.md.

**Purpose.** Constitutions as data, electoral systems, procedures, whip count, votes, elections.

**Inputs.** constitution + parties + blocs

**Outputs.** seat allocations, vote roll-calls

**Invariants.**

- D'Hondt and Sainte-Lague golden fixtures; allocations sum to seat totals.

**API.** `electoral` (allocators, `thresholdMet`, `overrideSucceeds`), `elections` (`generateBlocs`, `calibrateAppeal`, `runElection`, `chooseGovernment` (M3 placeholder, unused since D-061), `applyGovernment`, `seatLegislators`), `whip` (`supportFor`, `whipCount`, `foggedWhipCount`, `resolveVote`), `procedure` (`processResolution`, `maybeTableOpposition`, `holdElection`, `callSnapElection`, `draftBill`, `proposeBill`). Tables: content `constitutions/`, `politics/politics.yaml`.
