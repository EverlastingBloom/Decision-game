# difficulty

**Status:** M9 slice 4 (D-097). Spec: docs/DESIGN.md section 17.

**Purpose.** The tier table, tension meters, quotas and the punishment ladder, successors for permanent losses. The Field Manual is in `info/knowledge.ts` (M8); the Post-Mortem builder in `scenarios/postmortem.ts` (M6, completed in slice 5).

**Files.**

- `tiers.ts`: generation-time tier effects (advisor honesty, the captured advisor, Day 50 crises, first quotas), intel cost scale, Habit Meter visibility, baseless rumors.
- `tension.ts`: the dT formula, demands, grievances, lines at 40, 60, 80, 100, ultimatums with a deadline in player actions, breakpoints by faction kind. A nation may move the line at which a demand opens (`demandLines`, D-137).
- `quotas.ts`: targets per term, judging a term, strikes, and the ladder.
- `successors.ts`: vacancies from permanent losses and generated successors.

**Inputs.** State, content (`difficulty.yaml`), the player's acts.

**Outputs.** Tension changes and their events, ultimatum decisions, quota records, successors, the difficulty view.

**Invariants.**

- Unlocks change UI visibility only, never numeric power.
- Every line, ladder rung, and breakpoint is announced by a story or a decision first (the telegraph rule). The lines below a breakpoint are its tripwires.
- An ultimatum never stalls play: unanswered at Resolution, it is refused.
