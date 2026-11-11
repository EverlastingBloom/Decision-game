/**
 * Stable, platform-independent string hashing.
 *
 * Only integer ops (`Math.imul`, xor, shifts) are used, so results are identical on
 * every JS engine. Used for fog noise, RNG fork keys, content hashes, and state hashes.
 */

/** FNV-1a offset basis (32-bit). */
const FNV_OFFSET = 0x811c9dc5;
/** FNV-1a prime (32-bit). */
const FNV_PRIME = 0x01000193;
/** 2^32, used to map a uint32 to [0, 1). */
const TWO_POW_32 = 4294967296;

/** Murmur3 32-bit finalizer: improves avalanche of a weak hash. */
export function fmix32(h: number): number {
  let x = h >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

/** FNV-1a over UTF-16 code units, finalized with fmix32. Returns a uint32. */
export function hash32(input: string): number {
  let h = FNV_OFFSET;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, FNV_PRIME);
  }
  return fmix32(h);
}

/** Hash an ordered list of parts. Parts are joined with a separator that cannot be confused. */
export function hashParts(...parts: readonly (string | number | boolean | null)[]): number {
  return hash32(parts.map((p) => (p === null ? '∅' : String(p))).join('␟'));
}

/** Map hashed parts to a deterministic float in [0, 1). Used for fog noise (never re-rolls). */
export function hashToUnit(...parts: readonly (string | number | boolean | null)[]): number {
  return hashParts(...parts) / TWO_POW_32;
}

/**
 * 64-bit (two 32-bit lanes) hash rendered as 16 hex chars. Used for state and content hashes.
 * Based on the cyrb53 construction, extended to output both lanes.
 */
export function hash64Hex(input: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return toHex8(h2) + toHex8(h1);
}

function toHex8(n: number): string {
  return (n >>> 0).toString(16).padStart(8, '0');
}
