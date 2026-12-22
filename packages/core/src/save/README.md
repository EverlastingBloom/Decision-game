# save

**Status:** M1 (done). Spec: docs/DESIGN.md.

**Purpose.** Canonical serialization, save/load with migrations, replay record/play, event log NDJSON, export shapes.

**Inputs.** WorldState, commands

**Outputs.** save text, replay files, hashes

**Invariants.**

- canonicalJson sorts keys and rejects undefined/NaN/classes.
- Every schema bump adds a pure migration with a fixture test.
- A load refuses anything that is not structurally a run, always with a `SaveError` (`shape.ts`; a new root field must be listed there). A run that only breaks an invariant still loads (D-121).
- Content has two hashes (`content-id.ts`, D-121): `rulesHash` (everything but strings) is what saves and replays check, `contentHash` (everything) is only recorded. A save made under other rules loads with one warning; a replay made under other rules is refused by `replay:verify`.
- A save that needs a content id the build no longer has is refused, and the message names the id. Only live parts of the run count (`missingContentIds`: a new kind of live reference must be added there). Never remove an id: mark it `deprecated: true`, so old saves keep it and nothing new uses it. `packages/content/ids.lock.json` records every id; `pnpm content:lint --lock-ids` adds new ones.
- No text from `strings/` may enter the state, or a wording change would stale replays. Store the key and look it up when it is shown.
- Replays store a checkpoint hash at every cycle start (Y1 hook).
- RunExport and ChronicleEntry shapes are reserved (Y11/X4).
