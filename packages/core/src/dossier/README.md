# dossier

**Status:** M9 slices 1 (views, decay, pattern memory; D-089) and 2 (counters; D-090). Spec: docs/DESIGN.md section 16.

**Purpose.** Per-observer Shadow Dossier, sequence model, counters through three capped channels.

**Inputs.** witnessed events

**Outputs.** axis beliefs, predictions, counter effects

**Invariants.**

- Counters act only via event weights, NPC utility, and check modifiers, all capped by the adaptation setting (`dossier.yaml` caps) and scaled by its dial.
- Every counter effect carries the counter's label: candidates list their counters, A terms use source `counter:<id>`, and `dossier.counters.fired` logs each one that landed.
- Views learn only from what each observer witnessed; Naive learns nothing and never adapts.

**Files.** `index.ts` (views, learning, decay, sequence model, upkeep), `counters.ts` (activation, telegraphs, the three channels, the firing log).
