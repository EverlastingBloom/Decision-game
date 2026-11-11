# plans

**Status:** M4 (done). Spec: docs/DESIGN.md section 6.

**Purpose.** Multi-step plans, contingencies, Plan B tokens, and the condition language.

**Inputs.** `CommitPlan` (Briefing to Negotiation); Resolution and Aftermath hooks.

**Outputs.** Plan steps queued as verbs, `PlanCommitted`, `PlanStepQueued`, `PlanStepResolved`, `ContingencyFired`, `PlanBUsed`, `PlanAborted`, `PlanFinished`.

**Invariants.**

- Conditions are parsed to an AST at commit time; there is no eval. `explain()` shows why a condition did or did not hold.
- A plan pays one Attention per cycle with steps to run (a step group), within its Attention budget; capital is reserved at commit.
- A contingency fires at most once per cycle, at the capital discount, with no Attention, carrying the rigidity penalty.
- Aborting refunds half the unspent capital; finishing refunds all of it.

**Files.** `condition.ts` (tokenizer, parser, evaluator, explain), `index.ts` (commit, schedule, step bookkeeping, contingencies).
