# verbs

**Status:** M4 (done). Spec: docs/DESIGN.md sections 6 and 1A.

**Purpose.** Data-defined verbs, the Effect union, exposure and witnesses, executors (Y3), synergies, contested groups, and the generic fallback resolver.

**Inputs.** `ApplyVerb` commands, plan steps, NPC intents (all through `queueVerb`).

**Outputs.** `VerbApplied`, `CheckResolved`, `EffectApplied`, `WitnessReport`, `Witnessed` (memory notes for the actorMemory subscriber), `Betrayal`, `ComplicityRecorded`, rumors, flags.

**Invariants.**

- Every (verb, target kind) pair resolves to a non-empty outcome in every tier (FAFO fallback resolver; tested over the full matrix).
- Costs are paid at queue time; refunds only through explicit effects.
- Illegal-but-possible verbs resolve; they are priced (trust cost, exposure bonus), never blocked.
- Rolls come from forks of named streams keyed by stable inputs (tick, seq, commandSeq, observer).
- The queue resolves in (priority desc, queuedTick asc, actorId asc, seq) order; opposing sides on one target share one roll.

**Files.** `targets.ts` (keys, existence, related bodies, observation), `effects.ts` (the executor), `exposure.ts` (observers and attribution), `synergy.ts` (combo rules), `pipeline.ts` (queue, check, effects, exposure, events, contested groups, fallback).

**Content.** `content/verbs/*.yaml` (one file per verb), `content/verbengine/verbengine.yaml`, `content/synergies/synergies.yaml`.
