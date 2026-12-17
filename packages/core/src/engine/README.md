# engine

**Status:** M1 (done). Spec: docs/DESIGN.md.

**Purpose.** Engine surface (init, dispatch, view, serialize), Term Cycle phase machine, event bus, fogged view.

**Inputs.** WorldState + Command

**Outputs.** next WorldState, GameEvent[], CommandError[]; FoggedView

**Invariants.**

- dispatch is pure: clone, apply, drain bus, validate; errors return the original state.
- Bus subscriber order: flags, actorMemory, dossier, press, log. Follow-up depth <= 8.
- Entering a phase runs its work (refill at Briefing, flag decay/purge at Aftermath).
- view() noise comes from hash(target, metric, tick, level), never the live RNG.

**M10 slice 7 (D-122).** `Resign` ends the run in any phase (`enterGameOver`, cause `resigned`). The view gains `military` (`view-military.ts`): your branches, budget, doctrine, coup-proofing, each border's tension and escalation rung, war cycles, recent casualties, the last 8 operations, commanders, and procurement on order. Officers' discontent, politicization, and the CRI stay out of the view.

**M11 slice 3 (D-126).** `view.nation.regions` lists each region's id and name (public: the map), sorted by id, so the client names regions by their own names instead of rebuilding them from ids.
