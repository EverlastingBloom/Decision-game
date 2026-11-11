# rng

**Status:** M0 (done). Spec: docs/DESIGN.md.

**Purpose.** Seeded sfc32 PRNG with named streams and stable forks.

**Inputs.** master seed, stream name, fork key

**Outputs.** uniform floats/ints, picks, shuffles; persisted `RngState`

**Invariants.**

- Streams are seeded from hash(master, name); drawing on one never shifts another.
- fork(key) derives from the base seed + key and never advances the parent (anti-save-scum).
- `rng.forced` is test-only (testkit.forceRoll); release code never writes it.
- All state is four uint32 words per stream, plain JSON.
