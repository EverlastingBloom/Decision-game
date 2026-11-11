# hash

**Status:** M0 (done). Spec: docs/DESIGN.md.

**Purpose.** Stable string hashing for fog noise, RNG fork keys, content and state hashes.

**Inputs.** strings / ordered parts

**Outputs.** uint32, unit floats, 16-hex 64-bit hashes

**Invariants.**

- Integer-only operations (Math.imul, xor, shifts): identical everywhere.
- hashToUnit drives deterministic fog noise (no re-roll on screen refresh).
