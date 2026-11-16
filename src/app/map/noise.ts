import { hash2 } from './prng';

/**
 * Seeded 2D value noise for map generation. Pure TypeScript: no DOM, Angular, Konva or Worker
 * globals.
 *
 * Determinism rule: only integer hashing, + - * /, Math.floor, Math.min and Math.max (all
 * IEEE correctly rounded), and no Math.sin, cos, exp, pow or log, so the same seed and point
 * give the same value, bit for bit, in every engine.
 */

/** Step used by the continuity contract: |f(x + d, y) - f(x, y)| < NOISE_CONTINUITY_BOUND. */
export const NOISE_CONTINUITY_DISTANCE = 0.001;
/** Bound of the continuity contract (the noise slope is at most 1.5 per unit). */
export const NOISE_CONTINUITY_BOUND = 0.01;

/** A noise function: finite input gives a value in [0, 1]; non-finite input gives 0. */
export type Noise2D = (x: number, y: number) => number;

const UINT32_COUNT = 4294967296;

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** Value noise: lattice values from hash2, smoothstep-weighted bilinear interpolation. */
export function createNoise2D(seed: number): Noise2D {
  const s = seed >>> 0;
  return (x: number, y: number): number => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return 0;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const v00 = hash2(s, xi, yi) / UINT32_COUNT;
    const v10 = hash2(s, xi + 1, yi) / UINT32_COUNT;
    const v01 = hash2(s, xi, yi + 1) / UINT32_COUNT;
    const v11 = hash2(s, xi + 1, yi + 1) / UINT32_COUNT;
    const tx = fx * fx * (3 - 2 * fx);
    const ty = fy * fy * (3 - 2 * fy);
    const top = v00 + (v10 - v00) * tx;
    const bottom = v01 + (v11 - v01) * tx;
    return clamp01(top + (bottom - top) * ty);
  };
}

const MAX_OCTAVES = 16;
// Later octaves are shifted so their lattices do not line up with the first one.
const OCTAVE_OFFSET_X = 17.31;
const OCTAVE_OFFSET_Y = 41.73;

/**
 * Fractal sum of `octaves` noise layers at doubling frequency, each weighted by `persistence`
 * times the previous one, normalized by the weight sum so the result stays in [0, 1].
 * octaves is floored and clamped to 1..16 (non-finite gives 1); persistence outside (0, 1]
 * gives 0.5. With one octave the result equals noise(x, y).
 */
export function fractalNoise2D(
  noise: Noise2D,
  x: number,
  y: number,
  octaves: number,
  persistence: number,
): number {
  const count = Number.isFinite(octaves) ? Math.min(MAX_OCTAVES, Math.max(1, Math.floor(octaves))) : 1;
  const p = Number.isFinite(persistence) && persistence > 0 && persistence <= 1 ? persistence : 0.5;
  let sum = 0;
  let weight = 0;
  let frequency = 1;
  let amplitude = 1;
  for (let o = 0; o < count; o++) {
    sum += amplitude * noise(x * frequency + o * OCTAVE_OFFSET_X, y * frequency + o * OCTAVE_OFFSET_Y);
    weight += amplitude;
    frequency *= 2;
    amplitude *= p;
  }
  return clamp01(sum / weight);
}
