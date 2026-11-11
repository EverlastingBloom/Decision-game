/**
 * Deterministic math helpers (determinism rule 5).
 *
 * Built-in transcendental functions may differ in the last ulp between JS engines, so the
 * simulation never calls them. Everything here uses only IEEE-754 basic operations
 * (+, -, *, /, sqrt, floor, round), which are correctly rounded and therefore identical
 * on every platform. Tables are built at module load from these functions.
 */

/** ln(2), correctly rounded double. */
export const LN2 = 0.6931471805599453;
/** sqrt(2), correctly rounded double. */
const SQRT2 = 1.4142135623730951;
/** Input clamp for detExp: beyond this the result over/underflows a double anyway. */
const EXP_INPUT_LIMIT = 700;
/** Taylor terms for exp on |r| <= ln2/2 (error far below 1 ulp). */
const EXP_TAYLOR_TERMS = 22;
/** Odd-power terms for the atanh series used by detLn on m in [1/sqrt2, sqrt2]. */
const LN_SERIES_TERMS = 30;

/** Exact 2^k for integer k (repeated doubling/halving is exact in binary floating point). */
export function pow2Int(k: number): number {
  let r = 1;
  if (k >= 0) for (let i = 0; i < k; i++) r *= 2;
  else for (let i = 0; i < -k; i++) r /= 2;
  return r;
}

/** Deterministic e^x. */
export function detExp(x: number): number {
  if (Number.isNaN(x)) return Number.NaN;
  const cx = x > EXP_INPUT_LIMIT ? EXP_INPUT_LIMIT : x < -EXP_INPUT_LIMIT ? -EXP_INPUT_LIMIT : x;
  const k = Math.round(cx / LN2);
  const r = cx - k * LN2;
  // Horner evaluation of sum r^n / n!
  let sum = 1;
  for (let n = EXP_TAYLOR_TERMS; n >= 1; n--) sum = 1 + (r * sum) / n;
  return sum * pow2Int(k);
}

/** Deterministic natural log. Returns NaN for x < 0 and -Infinity for 0. */
export function detLn(x: number): number {
  if (Number.isNaN(x) || x < 0) return Number.NaN;
  if (x === 0) return Number.NEGATIVE_INFINITY;
  if (x === Number.POSITIVE_INFINITY) return x;
  let m = x;
  let e = 0;
  while (m >= 2) {
    m /= 2;
    e++;
  }
  while (m < 1) {
    m *= 2;
    e--;
  }
  if (m > SQRT2) {
    m /= 2;
    e++;
  }
  // ln(m) = 2 * atanh(s), s = (m - 1) / (m + 1), |s| <= 0.1716
  const s = (m - 1) / (m + 1);
  const s2 = s * s;
  let term = s;
  let acc = 0;
  for (let n = 0; n < LN_SERIES_TERMS; n++) {
    acc += term / (2 * n + 1);
    term *= s2;
  }
  return e * LN2 + 2 * acc;
}

/** ln(1 + x) for x > -1. */
export function detLn1p(x: number): number {
  return detLn(1 + x);
}

/** x^n for integer n by repeated squaring (exact sequence of basic ops). */
export function powInt(x: number, n: number): number {
  if (!Number.isInteger(n)) throw new RangeError(`powInt: n must be an integer, got ${n}`);
  let base = n < 0 ? 1 / x : x;
  let e = Math.abs(n);
  let r = 1;
  while (e > 0) {
    if (e & 1) r *= base;
    base *= base;
    e >>>= 1;
  }
  return r;
}

/** x^1.5 for x >= 0 (used by the bond-yield debt term, section 11). sqrt is correctly rounded. */
export function pow15(x: number): number {
  if (x <= 0) return 0;
  return x * Math.sqrt(x);
}

/** Deterministic x^y for x > 0 and any real y. */
export function detPow(x: number, y: number): number {
  if (Number.isInteger(y)) return powInt(x, y);
  if (x <= 0) return x === 0 && y > 0 ? 0 : Number.NaN;
  return detExp(y * detLn(x));
}

/** Clamp to [lo, hi]. */
export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Linear interpolation. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Logistic lookup-table domain and resolution. Outside the domain the curve is clamped. */
export const LOGISTIC_TABLE_MIN = -16;
export const LOGISTIC_TABLE_MAX = 16;
/** Table step 1/64: linear interpolation error < 2e-5, far below displayed precision. */
export const LOGISTIC_TABLE_STEPS_PER_UNIT = 64;

function buildLogisticTable(): Float64Array {
  const n = (LOGISTIC_TABLE_MAX - LOGISTIC_TABLE_MIN) * LOGISTIC_TABLE_STEPS_PER_UNIT + 1;
  const t = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = LOGISTIC_TABLE_MIN + i / LOGISTIC_TABLE_STEPS_PER_UNIT;
    t[i] = 1 / (1 + detExp(-x));
  }
  return t;
}

const LOGISTIC_TABLE = buildLogisticTable();

/** Read-only view of the logistic table (golden tests hash it). */
export function logisticTable(): readonly number[] {
  return Array.from(LOGISTIC_TABLE);
}

/** 1 / (1 + e^-x) via lookup table with linear interpolation (section 5). */
export function logistic(x: number): number {
  if (x <= LOGISTIC_TABLE_MIN) return LOGISTIC_TABLE[0] ?? 0;
  if (x >= LOGISTIC_TABLE_MAX) return LOGISTIC_TABLE[LOGISTIC_TABLE.length - 1] ?? 1;
  const pos = (x - LOGISTIC_TABLE_MIN) * LOGISTIC_TABLE_STEPS_PER_UNIT;
  const i = Math.floor(pos);
  const frac = pos - i;
  const a = LOGISTIC_TABLE[i] ?? 0;
  const b = LOGISTIC_TABLE[i + 1] ?? a;
  return a + (b - a) * frac;
}

/** Throw if a value is NaN or infinite (numerical safety, section 11). */
export function assertFinite(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new RangeError(`non-finite value at ${label}: ${value}`);
  return value;
}

/** Round to a fixed number of decimals deterministically (for display and canonical output). */
export function roundTo(x: number, decimals: number): number {
  const f = powInt(10, decimals);
  return Math.round(x * f) / f;
}
