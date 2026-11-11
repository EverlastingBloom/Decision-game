# law

**Status:** M5, section 10 complete (simulation). Spec: docs/DESIGN.md section 10. Decisions: D-062.

**Purpose.** Bill lifecycle, clauses, amendments, judicial review, implementation fidelity, long-tail effects.

**Done (slice 7a).**

- `expr.ts`: clause delta expressions (`parseExpr`, `evalExpr`, `exprVars`), no eval.
- `index.ts`: `draftFromClauses`, `billRisk`, `strikeProbability`, `reviewable`, `reviewBill`, `clauseFidelity` (with the minister's report), `applyMetricDelta`, `applyDueEffects`, `enactLaw`, `lawUpkeep` (Briefing).
- Stage flow (in `politics/procedure.ts`): Draft, Introduced, Committee, Debate (vote), [VoteChamber2], ExecutiveAction, [Override], JudicialReview (when reviewable), Enacted, Implementation, LongTail. Killed bills stay for 4 cycles.

**Done (slice 7b, D-064).**

- `clauses.ts`: `clauseDef`, `billPosition` (intensity-weighted), `billRisk`.
- `amendments.ts`: `generateAmendments`, `resolveAmendment`, `closeAmendments`, `giveSpeech`.

**Done (slice 7c, D-065).**

- `special.ts`: `introduceBudget`, `setBudgetLines`, `budgetUpkeep`, `enactBudget`, `decree`, `sunsetUpkeep`, `revertLevers`, `draftRepeal`, `enactRepeal`.

Section 10 is complete in the simulation; the Law Workshop panel arrives in M5 slice 8.

**Inputs.** clause instances, content `clauses/` and `law/law.yaml`, bureaucracy, courts, minister traits

**Outputs.** stage transitions, rulings, effects (telemetry deltas, persistent levers), planted flags

**Invariants.**

- Effective effect = nominal x fidelity; hidden effects are simulated, never previewed.
- Fidelity and reports are in 0..1; the view shows only the report.
