import { BiomeCode, TerrainCode } from './catalog';
import type { WildsAmount } from './generation-options';
import { createNoise2D, fractalNoise2D } from './noise';
import { hash2 } from './prng';

/**
 * Generated Wilds: organic noise patches of the Wilds overlay on Land (never on Snow), with the
 * style codes mixed by a second noise. Pure TypeScript: no DOM, Angular, Konva or Worker globals.
 * Uses its own noise seeds, so it never changes any other generated output.
 */

export const WILDS_PATCH_SALT = 92;
export const WILDS_STYLE_SALT = 93;
/** Target share of all Land cells that get a non-zero Wilds code. */
export const WILDS_LAND_SHARE: Readonly<Record<Exclude<WildsAmount, 'none'>, number>> = { light: 0.1, heavy: 0.25 };
/** Shares of the Wilds cells, ranked by the style noise, for code 1 (tufts and dust) and code 2 (dust only); the rest get 3. */
const TUFTS_AND_DUST_SHARE = 0.65;
const DUST_ONLY_SHARE = 0.2;
const LEVELS = 4096;
/** Noise frequencies across the longer map side. */
const PATCH_FREQUENCY = 9;
const STYLE_FREQUENCY = 5;

/**
 * The Wilds raster (codes 0..3, row-major, columns * rows long) for the amount, or undefined when
 * the amount is 'none' or no cell would be non-zero (the project keeps no all-zero raster).
 */
export function generateWilds(
  seed: number,
  grid: { columns: number; rows: number; terrain: Uint8Array; biome: Uint8Array },
  amount: WildsAmount,
): Uint8Array | undefined {
  if (amount === 'none') return undefined;
  const { columns, rows, terrain, biome } = grid;
  const cells = columns * rows;
  const longer = Math.max(columns, rows);
  const patches = createNoise2D(hash2(seed, WILDS_PATCH_SALT, 0));
  const styles = createNoise2D(hash2(seed, WILDS_STYLE_SALT, 0));
  const level = new Uint16Array(cells);
  const histogram = new Uint32Array(LEVELS);
  let land = 0;
  for (let i = 0; i < cells; i++) {
    if (terrain[i] !== TerrainCode.Land) continue;
    land++;
    if (biome[i] === BiomeCode.Snow) continue;
    const c = i % columns;
    const r = (i - c) / columns;
    const u = ((c + 0.5) / longer) * PATCH_FREQUENCY;
    const v = ((r + 0.5) / longer) * PATCH_FREQUENCY;
    // Level 0 marks a cell that cannot be chosen, so eligible cells start at 1.
    level[i] = 1 + Math.min(LEVELS - 2, Math.floor(fractalNoise2D(patches, u, v, 4, 0.5) * (LEVELS - 1)));
    histogram[level[i]]++;
  }
  if (land === 0) return undefined;
  const threshold = Math.max(1, topShareLevel(histogram, land, WILDS_LAND_SHARE[amount]));
  const wilds = new Uint8Array(cells);
  const styleLevel = new Uint16Array(cells);
  const styleHistogram = new Uint32Array(LEVELS);
  let chosen = 0;
  for (let i = 0; i < cells; i++) {
    if (level[i] < threshold) continue;
    const c = i % columns;
    const r = (i - c) / columns;
    const u = ((c + 0.5) / longer) * STYLE_FREQUENCY;
    const v = ((r + 0.5) / longer) * STYLE_FREQUENCY;
    styleLevel[i] = Math.min(LEVELS - 1, Math.floor(fractalNoise2D(styles, u, v, 3, 0.5) * (LEVELS - 1)));
    styleHistogram[styleLevel[i]]++;
    wilds[i] = 1;
    chosen++;
  }
  if (chosen === 0) return undefined;
  const dustOnly = bottomShareLevel(styleHistogram, chosen, TUFTS_AND_DUST_SHARE);
  const tuftsOnly = bottomShareLevel(styleHistogram, chosen, TUFTS_AND_DUST_SHARE + DUST_ONLY_SHARE);
  for (let i = 0; i < cells; i++) {
    if (!wilds[i]) continue;
    wilds[i] = styleLevel[i] >= tuftsOnly ? 3 : styleLevel[i] >= dustOnly ? 2 : 1;
  }
  return wilds;
}

/** Lowest level L such that the cells at or above L hold at most `share` of `total`. */
function topShareLevel(histogram: Uint32Array, total: number, share: number): number {
  const limit = share * total;
  let above = 0;
  for (let level = histogram.length - 1; level >= 0; level--) {
    above += histogram[level];
    if (above > limit) return level + 1;
  }
  return 0;
}

/** Level L such that the cells below L hold about `share` of `total`. */
function bottomShareLevel(histogram: Uint32Array, total: number, share: number): number {
  const limit = share * total;
  let below = 0;
  for (let level = 0; level < histogram.length; level++) {
    below += histogram[level];
    if (below > limit) return level;
  }
  return histogram.length;
}
