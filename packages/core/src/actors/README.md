# actors

**Status:** M4. Spec: docs/DESIGN.md.

**Purpose.** Actor loop: perceive, beliefs, goals, act through the same verbs, memory, relationships, advisors.

**Inputs.** state, events

**Outputs.** NPC commands and memory entries

**Invariants.**

- Actors never read hidden state they could not know.
