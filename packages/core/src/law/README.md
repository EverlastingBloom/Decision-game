# law

**Status:** M5, in progress. Spec: docs/DESIGN.md section 10. Decisions: D-062.

**Purpose.** Bill lifecycle, clauses, amendments, judicial review, implementation fidelity, long-tail effects.

**Done (slice 7a).**

- `expr.ts`: clause delta expressions (`parseExpr`, `evalExpr`, `exprVars`), no eval.
- `index.ts`: `draftFromClauses`, `billRisk`, `strikeProbability`, `reviewable`, `reviewBill`, `clauseFidelity` (with the minister's report), `applyMetricDelta`, `applyDueEffects`, `enactLaw`, `lawUpkeep` (Briefing).
- Stage flow (in `politics/procedure.ts`): Draft, Introduced, Committee, Debate (vote), [VoteChamber2], ExecutiveAction, [Override], JudicialReview (when reviewable), Enacted, Implementation, LongTail. Killed bills stay for 4 cycles.

**Done (slice 7b, D-064).**

- `clauses.ts`: `clauseDef`, `billPosition` (intensity-weighted), `billRisk`.
- `amendments.ts`: `generateAmendments`, `resolveAmendment`, `closeAmendments`, `giveSpeech`.

**Next.** The budget bill, emergency decrees, sunsets, and repeal (7c).

**Inputs.** clause instances, content `clauses/` and `law/law.yaml`, bureaucracy, courts, minister traits

**Outputs.** stage transitions, rulings, effects (telemetry deltas, persistent levers), planted flags

**Invariants.**

- Effective effect = nominal x fidelity; hidden effects are simulated, never previewed.
- Fidelity and reports are in 0..1; the view shows only the report.
