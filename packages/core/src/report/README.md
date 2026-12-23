# report

The Run Report (section 19) and the explainability check (section 1A test 3). D-143.

- `run-report.ts`: `RunRecorder` follows a run, one accepted command at a time, and keeps small plain-JSON totals (`tally()`), because the state holds only its last events. `report()` turns them into a `RunReport`.
- `causes.ts`: which events may hang on the clock, each with a reason. A kind that is missing there is an unexplained outcome. Pass the cause along where the event is emitted before you add a kind.

Checked by `packages/testkit/test/run-report.test.ts` and nightly by `sim:soak --explain`.
