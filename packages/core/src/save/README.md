# save

**Status:** M1 (done). Spec: docs/DESIGN.md.

**Purpose.** Canonical serialization, save/load with migrations, replay record/play, event log NDJSON, export shapes.

**Inputs.** WorldState, commands

**Outputs.** save text, replay files, hashes

**Invariants.**

- canonicalJson sorts keys and rejects undefined/NaN/classes.
- Every schema bump adds a pure migration with a fixture test.
- A load refuses anything that is not structurally a run, always with a `SaveError` (`shape.ts`; a new root field must be listed there). A run that only breaks an invariant still loads (D-121).
- Replays store a checkpoint hash at every cycle start (Y1 hook).
- RunExport and ChronicleEntry shapes are reserved (Y11/X4).
