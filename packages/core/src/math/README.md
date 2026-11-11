# math

**Status:** M0 (done). Spec: docs/DESIGN.md.

**Purpose.** Deterministic math: exp, ln, pow, logistic lookup table.

**Inputs.** numbers

**Outputs.** numbers identical on every JS engine

**Invariants.**

- Only IEEE basic ops (+ - \* / sqrt floor round) are used; no Math.exp/log/pow/sin.
- logistic(x) is a 1/64-step table on [-16, 16] with linear interpolation.
- Golden values are checked in Node and in the browser (determinism probe).
