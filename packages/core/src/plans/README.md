# plans

**Status:** M4. Spec: docs/DESIGN.md.

**Purpose.** Multi-step plans, contingencies, condition language, Plan B tokens.

**Inputs.** CommitPlan

**Outputs.** scheduled steps and contingency firings

**Invariants.**

- Conditions are parsed to an AST at load time; no eval.
