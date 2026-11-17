import { Injectable } from '@angular/core';
import { MAX_SEED, MIN_SEED, normalizeSeed } from '../map/generation-options';

/** A crypto-like source of random values, or null/undefined for "no crypto available". */
export type RandomValuesSource = Pick<Crypto, 'getRandomValues'> | null | undefined;

/**
 * A random generation seed: an integer in [MIN_SEED, MAX_SEED]. It uses getRandomValues when the
 * crypto source offers a working one and falls back to `random` otherwise. Never throws; every result
 * goes through normalizeSeed, so even a misbehaving fallback yields an integer in range.
 *
 * - `randomSeed()` uses globalThis.crypto and Math.random.
 * - `randomSeed(cryptoLike, random?)` uses the given source; null or undefined means "no crypto
 *   available", so the random fallback is used.
 */
export function randomSeed(): number;
export function randomSeed(cryptoLike: RandomValuesSource, random?: () => number): number;
export function randomSeed(cryptoLike?: RandomValuesSource, random?: () => number): number {
  // The overloads keep an explicit undefined meaning "no crypto", which a default parameter cannot.
  const source = arguments.length === 0 ? globalThis.crypto : cryptoLike;
  return seedFrom(source, typeof random === 'function' ? random : Math.random);
}

function seedFrom(cryptoLike: RandomValuesSource, random: () => number): number {
  try {
    if (cryptoLike && typeof cryptoLike.getRandomValues === 'function') {
      const values = new Uint32Array(1);
      cryptoLike.getRandomValues(values);
      const value = values[0];
      if (Number.isInteger(value)) return normalizeSeed(value, MIN_SEED);
    }
  } catch {
    // Fall back to random below.
  }
  try {
    return normalizeSeed(Math.floor(random() * (MAX_SEED + 1)), MIN_SEED);
  } catch {
    return MIN_SEED;
  }
}

/** Where the Generate dialog takes its fresh seeds from; specs replace it through TestBed providers. */
@Injectable({ providedIn: 'root' })
export class SeedSource {
  next(): number {
    return randomSeed();
  }
}
