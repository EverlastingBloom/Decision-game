# actors

**Status:** M4 (done). Spec: docs/DESIGN.md section 7 (plus Y2, Y3, Y9 hooks).

**Purpose.** The actor loop (perceive, beliefs, goals, act through the same verbs, remember), the memory ring, derived relations, the relationship graph and `ripple`, advisors who distort, off-screen plots, the favor ledger, and world seeding for secrets and rivalries.

**Inputs.** State, `Witnessed` events, phase hooks (Briefing: advice; Aftermath: upkeep, plots, advice review, the long con, the loop).

**Outputs.** Memory entries, relation caches, goals, queued NPC verbs (`ActorIntent`), rumors, plot events, advice items.

**Invariants.**

- Actors never read hidden state they could not know; memory arrives only through `Witnessed` events.
- Memory is a bounded ring; betrayal and rescue entries above the sticky threshold are never evicted.
- Relation fields are derived caches: edges + memory + fading offsets, clamped to 0..100.
- `ripple` visits each actor once, attenuating with every hop.
- At most `maxOffscreenPlots` plots run at once; at most `loop.maxActionsPerCycle` NPC actions per cycle.

**Files.** `memory.ts`, `graph.ts`, `notes.ts`, `loop.ts`, `advisors.ts`, `upkeep.ts` (subscriber, decay, favors, plots), `seed.ts`.

**Content.** `content/actors/actors.yaml`, `content/archetypes/archetypes.yaml`.
