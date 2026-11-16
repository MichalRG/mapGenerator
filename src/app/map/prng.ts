/**
 * Seeded pseudo-random numbers for map generation. Pure TypeScript: no DOM, Angular, Konva or
 * Worker globals, so the main thread and a Web Worker share it.
 *
 * Determinism rule: every value comes from 32-bit integer arithmetic (Math.imul, >>>, ^, |, +)
 * and the only float operation is the final division by 2^32, which is exact. The same seed
 * therefore gives the same sequence, bit for bit, in every JavaScript engine.
 */

export interface Prng {
  /** A float in [0, 1): nextUint32() / 4294967296. */
  next(): number;
  /** An integer in [0, 4294967295]. */
  nextUint32(): number;
}

const UINT32_COUNT = 4294967296;

/** mulberry32: a small, fast 32-bit generator with a full 2^32 period over its state. */
export function createPrng(seed: number): Prng {
  let state = seed >>> 0;
  const nextUint32 = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  return {
    nextUint32,
    next: () => nextUint32() / UINT32_COUNT,
  };
}

/**
 * A deterministic uint32 hash of the integer lattice point (x, y) under a seed. x and y are
 * coerced with `| 0` and the seed with `>>> 0`. x and y use different multipliers, so swapping
 * them gives a different point.
 */
export function hash2(seed: number, x: number, y: number): number {
  let h = Math.imul(seed >>> 0, 0x27d4eb2f);
  h ^= Math.imul(x | 0, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= Math.imul(y | 0, 0xc2b2ae3d);
  h = (h + 0x165667b1) | 0;
  // fmix32 avalanche (MurmurHash3 finalizer).
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
