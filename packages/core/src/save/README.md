# save

**Status:** M1 (done). Spec: docs/DESIGN.md.

**Purpose.** Canonical serialization, save/load with migrations, replay record/play, event log NDJSON, export shapes.

**Inputs.** WorldState, commands

**Outputs.** save text, replay files, hashes

**Invariants.**

- canonicalJson sorts keys and rejects undefined/NaN/classes.
- Every schema bump adds a pure migration with a fixture test.
- Replays store a checkpoint hash at every cycle start (Y1 hook).
- RunExport and ChronicleEntry shapes are reserved (Y11/X4).
