# flags

**Status:** M1 store (done) / M6 sprouts. Spec: docs/DESIGN.md.

**Purpose.** Flag store: plant, strengthen on re-plant, decay by half-life, purge.

**Inputs.** plant args, tick

**Outputs.** flags in stable id order; purged list

**Invariants.**

- Re-planting a key strengthens it with diminishing returns instead of duplicating.
- Expired flags are purged at Aftermath; validateState asserts none remain.
- Keys follow domain:what:subject. M6 adds sprout rules and the orphan-flag error.
