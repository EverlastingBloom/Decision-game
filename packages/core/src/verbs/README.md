# verbs

**Status:** M4. Spec: docs/DESIGN.md.

**Purpose.** Data-defined verbs, the Effect union, exposure and witnesses, synergies, contested groups, fallback resolver.

**Inputs.** ApplyVerb commands

**Outputs.** effects, events, flags

**Invariants.**

- Every (verb, target kind) pair resolves to something (FAFO fallback resolver).
