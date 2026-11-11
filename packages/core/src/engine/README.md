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
