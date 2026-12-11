/**
 * Canonical JSON (section 19): sorted keys, no `undefined`, no NaN/Infinity, `-0` normalized.
 * Number formatting uses the ECMAScript shortest round-trip algorithm, which is specified
 * exactly and therefore identical across engines.
 */
import { hash64Hex } from '../hash';

export class CanonicalJsonError extends Error {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(`${message} at ${path || '<root>'}`);
    this.name = 'CanonicalJsonError';
  }
}

function write(value: unknown, path: string, out: string[]): void {
  if (value === null) {
    out.push('null');
    return;
  }
  switch (typeof value) {
    case 'number': {
      if (!Number.isFinite(value)) throw new CanonicalJsonError(`non-finite number ${value}`, path);
      out.push(Object.is(value, -0) ? '0' : JSON.stringify(value));
      return;
    }
    case 'string':
      out.push(JSON.stringify(value));
      return;
    case 'boolean':
      out.push(value ? 'true' : 'false');
      return;
    case 'undefined':
      throw new CanonicalJsonError('undefined is not allowed in persisted data (use null)', path);
    case 'object': {
      if (Array.isArray(value)) {
        out.push('[');
        for (let i = 0; i < value.length; i++) {
          if (i > 0) out.push(',');
          write(value[i], `${path}[${i}]`, out);
        }
        out.push(']');
        return;
      }
      const proto = Object.getPrototypeOf(value) as unknown;
      if (proto !== Object.prototype && proto !== null) {
        throw new CanonicalJsonError('only plain objects and arrays are allowed', path);
      }
      const rec = value as Record<string, unknown>;
      const keys = Object.keys(rec).sort();
      out.push('{');
      keys.forEach((k, i) => {
        if (i > 0) out.push(',');
        out.push(JSON.stringify(k), ':');
        write(rec[k], path ? `${path}.${k}` : k, out);
      });
      out.push('}');
      return;
    }
    default:
      throw new CanonicalJsonError(`unsupported type ${typeof value}`, path);
  }
}

/**
 * Find the first non-JSON value (undefined, NaN/Infinity, function, class instance, symbol,
 * bigint). Data that passes always round-trips through JSON to a deep-equal value, so this is
 * the cheap form of invariant 6. Returns null when the value is plain JSON.
 */
export function findNonJson(value: unknown, path = ''): { path: string; message: string } | null {
  if (value === null) return null;
  switch (typeof value) {
    case 'number':
      return Number.isFinite(value) ? null : { path, message: `non-finite number ${value}` };
    case 'string':
    case 'boolean':
      return null;
    case 'object': {
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
          const r = findNonJson(value[i], `${path}[${i}]`);
          if (r) return r;
        }
        return null;
      }
      const proto = Object.getPrototypeOf(value) as unknown;
      if (proto !== Object.prototype && proto !== null)
        return { path, message: 'only plain objects and arrays are allowed' };
      for (const k in value as Record<string, unknown>) {
        const r = findNonJson((value as Record<string, unknown>)[k], path ? `${path}.${k}` : k);
        if (r) return r;
      }
      return null;
    }
    default:
      return { path, message: `${typeof value} is not allowed in persisted data (use null)` };
  }
}

/** Thrown inside the fast path; the slow writer then locates the exact path for the message. */
class NotJson extends Error {}

/** Canonical array-index keys ("0" to "4294967294"), which JS objects always list first. */
const INDEX_KEY = /^(?:0|[1-9]\d*)$/;
const isIndexKey = (k: string): boolean => INDEX_KEY.test(k) && Number(k) < 4294967295;

/**
 * The key order of an object built by inserting `keys` in sorted order, which is what the
 * format has always emitted: array-index keys first in numeric order, then the rest sorted.
 */
function canonicalKeyOrder(keys: string[]): string[] {
  keys.sort();
  const ints = keys.filter(isIndexKey);
  if (ints.length === 0) return keys;
  ints.sort((a, b) => Number(a) - Number(b));
  return [...ints, ...keys.filter((k) => !isIndexKey(k))];
}

/**
 * Caches for the fast writer (D-110): the canonical key order per object shape, and each key's
 * quoted form. Bounded, because objects keyed by ids (actors, flags) make many shapes.
 */
const CACHE_LIMIT = 20_000;
const orderByShape = new Map<string, string[]>();
const quotedKey = new Map<string, string>();

function keyOrder(rec: Record<string, unknown>): string[] {
  const raw = Object.keys(rec);
  const shape = raw.join('\u0001');
  let order = orderByShape.get(shape);
  if (order === undefined) {
    if (orderByShape.size >= CACHE_LIMIT) orderByShape.clear();
    order = canonicalKeyOrder(raw);
    orderByShape.set(shape, order);
  }
  return order;
}

function quoteKey(k: string): string {
  let q = quotedKey.get(k);
  if (q === undefined) {
    if (quotedKey.size >= CACHE_LIMIT) quotedKey.clear();
    q = `${JSON.stringify(k)}:`;
    quotedKey.set(k, q);
  }
  return q;
}

/** The fast writer: one pass, no sorted copies of objects. Throws NotJson on non-JSON data. */
function fastWrite(v: unknown): string {
  switch (typeof v) {
    case 'number':
      if (!Number.isFinite(v)) throw new NotJson();
      return v === 0 ? '0' : String(v); // -0 prints as 0; String matches JSON for finite numbers
    case 'string':
      return JSON.stringify(v);
    case 'boolean':
      return v ? 'true' : 'false';
    case 'object': {
      if (v === null) return 'null';
      if (Array.isArray(v)) {
        let out = '[';
        for (let i = 0; i < v.length; i++) {
          if (i > 0) out += ',';
          out += fastWrite(v[i]);
        }
        return `${out}]`;
      }
      const proto = Object.getPrototypeOf(v) as unknown;
      if (proto !== Object.prototype && proto !== null) throw new NotJson();
      const rec = v as Record<string, unknown>;
      const keys = keyOrder(rec);
      let out = '{';
      let first = true;
      for (const k of keys) {
        if (!first) out += ',';
        first = false;
        out += quoteKey(k) + fastWrite(rec[k]);
      }
      return `${out}}`;
    }
    default:
      throw new NotJson();
  }
}

/**
 * Serialize any JSON value canonically. Throws `CanonicalJsonError` on non-JSON data.
 * Fast path (D-110): a direct writer with cached key orders, about twice as fast as the former
 * key-sorting JSON.stringify replacer and byte-identical to it (canonical-writer.test.ts).
 */
export function canonicalJson(value: unknown): string {
  try {
    return fastWrite(value);
  } catch (e) {
    if (!(e instanceof NotJson)) throw e;
    const out: string[] = [];
    write(value, '', out); // throws CanonicalJsonError with the precise path
    throw new CanonicalJsonError('non-JSON value', '<unknown>');
  }
}

/**
 * Deep clone of JSON data. Uses native JSON for speed; JSON-ness is asserted separately by
 * `validateState` (which runs canonicalJson) after every dispatch in dev builds and tests.
 */
export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Deep clone with exactly the semantics of `cloneJson` (a JSON round-trip), about four times
 * faster on a world state because it builds no string (D-108). The engine copies the world on
 * every dispatch, and release builds run without validation, so the round-trip is also what
 * cleans the state; this keeps every one of its rules:
 * - object keys holding `undefined`, a function or a symbol are dropped;
 * - inside arrays, holes, `undefined`, functions and symbols become `null`;
 * - `NaN` and `±Infinity` become `null`, and `-0` becomes `0`;
 * - keys keep their insertion order, and a `__proto__` key stays an own property.
 * Callers pass JSON-shaped data (plain objects, arrays, primitives): no Dates, Maps or toJSON.
 */
export function fastClone<T>(value: T): T {
  return cloneValue(value) as T;
}

function cloneValue(v: unknown): unknown {
  if (typeof v !== 'object' || v === null) {
    if (typeof v === 'number') return Number.isFinite(v) ? (v === 0 ? 0 : v) : null;
    return v;
  }
  if (Array.isArray(v)) {
    const n = v.length;
    const out: unknown[] = new Array<unknown>(n);
    for (let i = 0; i < n; i++) {
      const x: unknown = v[i];
      const t = typeof x;
      out[i] = x === undefined || t === 'function' || t === 'symbol' ? null : cloneValue(x);
    }
    return out;
  }
  const src = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(src)) {
    const x = src[k];
    const t = typeof x;
    if (x === undefined || t === 'function' || t === 'symbol') continue;
    if (k === '__proto__')
      Object.defineProperty(out, k, {
        value: cloneValue(x),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    else out[k] = cloneValue(x);
  }
  return out;
}

/** Stable 64-bit hex hash of any JSON value. */
export function hashJson(value: unknown): string {
  return hash64Hex(canonicalJson(value));
}
