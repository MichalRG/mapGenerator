import { TerrainCode } from './catalog';
import { CELL_SIZE, type MapProject } from './map-project';
import { createNoise2D } from './noise';
import { hash2 } from './prng';

/**
 * Wilds: a per-cell overlay of dust mottling and grass tufts painted over Land without changing the
 * biome. Pure TypeScript: no DOM, Angular or Konva. Everything is derived from the cell coordinates,
 * so the overlay is the same on every redraw and export.
 */

/** 0 none, 1 tufts and dust, 2 dust only, 3 tufts only. */
export type WildsCode = 0 | 1 | 2 | 3;
/** The non-zero codes, as chosen in the Wilds Style control. */
export type WildsStyle = 1 | 2 | 3;
export type WildsMode = 'add' | 'erase';

export const WILDS_STYLES: readonly { readonly value: WildsStyle; readonly label: string }[] = [
  { value: 1, label: 'Tufts and dust' },
  { value: 2, label: 'Dust only' },
  { value: 3, label: 'Tufts only' },
];
export const DEFAULT_WILDS_STYLE: WildsStyle = 1;
export const MAX_WILDS_CODE = 3;

export function isWildsCode(value: unknown): value is WildsCode {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

export function isWildsStyle(value: unknown): value is WildsStyle {
  return value === 1 || value === 2 || value === 3;
}

export function wildsHasDust(code: number): boolean {
  return code === 1 || code === 2;
}

export function wildsHasTufts(code: number): boolean {
  return code === 1 || code === 3;
}

/** True when the raster holds at least one non-zero cell. */
export function anyWilds(wilds: Uint8Array | undefined): boolean {
  if (!wilds) return false;
  for (let i = 0; i < wilds.length; i++) if (wilds[i] !== 0) return true;
  return false;
}

/** Keeps the invariant that project.wilds is absent while every cell is 0. */
export function pruneWilds(project: Pick<MapProject, 'wilds'>): void {
  if (project.wilds && !anyWilds(project.wilds)) delete project.wilds;
}

/** Rects of one fill: x, y, width, height per rect, in map units, filled with the dust colour at alpha. */
export interface WildsDustBatch {
  readonly alpha: number;
  readonly rects: Float64Array;
}

/**
 * The drawable overlay. `dust` is a stack of nested layers drawn in order, each with the same small
 * alpha: layer k covers every cell whose dust needs at least k layers, so neighbouring strengths blend
 * without seams (a weaker area simply continues under a stronger one). `grit` holds tiny dust specks
 * at a higher alpha. `tufts` holds grass tuft blades (x0, y0, x1, y1, x2, y2 per blade: a base, a
 * bend and a tip) and `specks` ink dots (x, y, width, height per dot).
 */
export interface WildsOverlay {
  readonly dust: readonly WildsDustBatch[];
  readonly grit: readonly WildsDustBatch[];
  readonly tufts: Float64Array;
  readonly specks: Float64Array;
}

type WildsSource = Pick<MapProject, 'width' | 'height' | 'columns' | 'rows' | 'terrain'> & Partial<Pick<MapProject, 'wilds'>>;

export const MIN_DUST_ALPHA = 0.04;
export const MAX_DUST_ALPHA = 0.22;
/** The number of stacked dust layers; together they reach MAX_DUST_ALPHA. */
export const DUST_LAYERS = 12;
/** The alpha of one dust layer: DUST_LAYERS of them composite to MAX_DUST_ALPHA. */
export const DUST_LAYER_ALPHA = 0.0205;
/** The composite alpha of k stacked layers, by index k; multiplication only, so it is exact everywhere. */
const STACKED_ALPHA: readonly number[] = Array.from({ length: DUST_LAYERS + 1 }, (_, k) => {
  let clear = 1;
  for (let i = 0; i < k; i++) clear *= 1 - DUST_LAYER_ALPHA;
  return 1 - clear;
});
/** The width, in cells, over which dust fades in from its (noisy) outline. */
const FADE_CELLS = 3;
const GRIT_ALPHAS = [0.3, 0.4] as const;
const GRIT_SIZE = 1;
const GRIT_CHANCE = 1 / 6;
const GRIT_SEED = 0x67726974;
const TUFT_SEED = 0x74756674;
const TUFT_SHAPE_SEED = 0x626c6164;
const TUFT_CHANCE = 1 / 30;
const SPECK_CHANCE = 1 / 60;
const UINT32_COUNT = 4294967296;
const SPECK_SIZE = 0.9;
// Blotches of roughly 20 to 48 map units (5 to 12 cells), and a finer noise for the ragged edge.
const blotchNoise = createNoise2D(0x64757374);
const detailNoise = createNoise2D(0x6d6f7474);
const edgeNoise = createNoise2D(0x65646765);
const edgeWobble = createNoise2D(0x776f6262);

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** The blotch strength of a cell, from MIN_DUST_ALPHA to MAX_DUST_ALPHA. */
export function dustBlotchAlpha(col: number, row: number): number {
  // Rotated sample grids keep the value-noise lattice from showing as straight horizontal or vertical edges.
  const n = 0.65 * blotchNoise((0.8 * col - 0.6 * row) / 10, (0.6 * col + 0.8 * row) / 10) +
    0.35 * detailNoise((0.28 * col + 0.96 * row) / 4.5, (0.96 * col - 0.28 * row) / 4.5);
  return MIN_DUST_ALPHA + (MAX_DUST_ALPHA - MIN_DUST_ALPHA) * smoothstep(0.3, 0.7, n);
}

/** The number of stacked layers whose composite alpha is closest to alpha. */
function layersFor(alpha: number): number {
  let best = 0;
  for (let k = 1; k <= DUST_LAYERS; k++) {
    if (Math.abs(STACKED_ALPHA[k] - alpha) < Math.abs(STACKED_ALPHA[best] - alpha)) best = k;
  }
  return best;
}

/** The composite dust alpha of a cell drawn with k layers. */
export function stackedDustAlpha(layers: number): number {
  return STACKED_ALPHA[Math.min(DUST_LAYERS, Math.max(0, layers))];
}

/**
 * The 4-neighbour distance (in cells, capped) from each dust cell to the nearest cell without dust;
 * 1 on the border, 0 for cells without dust. Cells beyond the map edge count as dust.
 */
function borderDistance(dust: Uint8Array, columns: number, rows: number, cap: number): Uint8Array {
  const d = new Uint8Array(dust.length);
  for (let i = 0; i < d.length; i++) d[i] = dust[i] ? cap : 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const i = row * columns + col;
      if (!d[i]) continue;
      if (col > 0) d[i] = Math.min(d[i], d[i - 1] + 1);
      if (row > 0) d[i] = Math.min(d[i], d[i - columns] + 1);
    }
  }
  for (let row = rows - 1; row >= 0; row--) {
    for (let col = columns - 1; col >= 0; col--) {
      const i = row * columns + col;
      if (!d[i]) continue;
      if (col < columns - 1) d[i] = Math.min(d[i], d[i + 1] + 1);
      if (row < rows - 1) d[i] = Math.min(d[i], d[i + columns] + 1);
    }
  }
  return d;
}

/**
 * The local depth of each dust cell: the largest border distance reached by climbing to neighbours
 * farther from the border, so a narrow stripe has depth 1 or 2 everywhere and a wide area its ridge.
 */
function localDepth(distance: Uint8Array, columns: number, rows: number): Uint8Array {
  const depth = distance.slice();
  const climb = (i: number, j: number): void => {
    if (distance[j] > distance[i] && depth[j] > depth[i]) depth[i] = depth[j];
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let row = rows - 1; row >= 0; row--) {
      for (let col = columns - 1; col >= 0; col--) {
        const i = row * columns + col;
        if (!distance[i]) continue;
        if (col < columns - 1) climb(i, i + 1);
        if (row < rows - 1) climb(i, i + columns);
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const i = row * columns + col;
        if (!distance[i]) continue;
        if (col > 0) climb(i, i - 1);
        if (row > 0) climb(i, i - columns);
      }
    }
  }
  return depth;
}

/**
 * How much of its blotch alpha a dust cell keeps, from 0 to 1. The fade starts a noisy 0.5 to about 4
 * cells inside the border (so the outline wanders instead of following the brush stroke's edge) and
 * rises over FADE_CELLS cells from there.
 */
function edgeFade(distance: number, depth: number, col: number, row: number): number {
  // A narrow region (local depth up to 2 cells) keeps at least half its dust; from depth 6 the full fade applies.
  const floor = 0.5 * Math.min(1, Math.max(0, (6 - depth) / 4));
  const wobble = smoothstep(0.25, 0.75, edgeWobble((0.6 * col + 0.8 * row) / 7, (0.8 * col - 0.6 * row) / 7));
  const start = 0.5 + 3.2 * wobble + 0.8 * edgeNoise((0.96 * col + 0.28 * row) / 2, (0.28 * col - 0.96 * row) / 2);
  return Math.min(1, Math.max(floor, (distance - start) / FADE_CELLS));
}

/**
 * The overlay of the project's Wilds raster, or null when no Land cell holds a non-zero value (or the
 * raster does not match the grid). Tufts sit on about 1 in 30 tuft cells and specks on about 1 in 60;
 * grit on about 1 in 6 well-faded-in dust cells.
 */
export function buildWildsOverlay(source: WildsSource): WildsOverlay | null {
  const { columns, rows, terrain, wilds } = source;
  if (!wilds || wilds.length !== columns * rows || terrain.length !== wilds.length || !anyWilds(wilds)) return null;
  const cs = CELL_SIZE;
  const dustCells = new Uint8Array(wilds.length);
  let found = false;
  for (let i = 0; i < wilds.length; i++) {
    if (wilds[i] === 0 || terrain[i] !== TerrainCode.Land) continue;
    found = true;
    if (wildsHasDust(wilds[i])) dustCells[i] = 1;
  }
  if (!found) return null;
  const distance = borderDistance(dustCells, columns, rows, 8);
  const depth = localDepth(distance, columns, rows);
  const layers = new Uint8Array(wilds.length);
  const grit: number[][] = GRIT_ALPHAS.map(() => []);
  const tufts: number[] = [];
  const specks: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const index = row * columns + col;
      const code = wilds[index];
      if (code === 0 || terrain[index] !== TerrainCode.Land) continue;
      if (dustCells[index]) {
        const fade = edgeFade(distance[index], depth[index], col, row);
        layers[index] = layersFor(dustBlotchAlpha(col, row) * fade);
        if (fade >= 0.5) addGrit(col, row, grit);
      }
      if (wildsHasTufts(code)) addTuftOrSpeck(col, row, tufts, specks);
    }
  }
  const dust: WildsDustBatch[] = [];
  for (let layer = 1; layer <= DUST_LAYERS; layer++) {
    const rects: number[] = [];
    for (let row = 0; row < rows; row++) {
      let start = -1;
      for (let col = 0; col <= columns; col++) {
        const inside = col < columns && layers[row * columns + col] >= layer;
        if (inside && start < 0) start = col;
        else if (!inside && start >= 0) {
          rects.push(start * cs, row * cs, (col - start) * cs, cs);
          start = -1;
        }
      }
    }
    if (rects.length === 0) break;
    dust.push({ alpha: DUST_LAYER_ALPHA, rects: Float64Array.from(rects) });
  }
  return {
    dust,
    grit: GRIT_ALPHAS.flatMap((alpha, i) => (grit[i].length ? [{ alpha, rects: Float64Array.from(grit[i]) }] : [])),
    tufts: Float64Array.from(tufts),
    specks: Float64Array.from(specks),
  };
}

function addGrit(col: number, row: number, grit: number[][]): void {
  const h = hash2(GRIT_SEED, col, row);
  if (h / UINT32_COUNT >= GRIT_CHANCE) return;
  const cs = CELL_SIZE;
  const x = col * cs + (((h >>> 4) & 0xff) / 255) * (cs - GRIT_SIZE);
  const y = row * cs + (((h >>> 12) & 0xff) / 255) * (cs - GRIT_SIZE);
  grit[(h >>> 20) & 1].push(x, y, GRIT_SIZE, GRIT_SIZE);
}

function addTuftOrSpeck(col: number, row: number, tufts: number[], specks: number[]): void {
  const chance = hash2(TUFT_SEED, col, row) / UINT32_COUNT;
  if (chance >= TUFT_CHANCE + SPECK_CHANCE) return;
  const shape = hash2(TUFT_SHAPE_SEED, col, row) >>> 0;
  const cs = CELL_SIZE;
  const x = (col + 0.5) * cs + ((shape & 0xff) / 255 - 0.5) * cs * 0.8;
  const y = (row + 0.5) * cs + (((shape >>> 8) & 0xff) / 255 - 0.5) * cs * 0.8;
  if (chance >= TUFT_CHANCE) {
    specks.push(x - SPECK_SIZE / 2, y - SPECK_SIZE / 2, SPECK_SIZE, SPECK_SIZE);
    if ((shape >>> 24) & 1) specks.push(x + 1.1, y + 0.4, SPECK_SIZE, SPECK_SIZE);
    return;
  }
  // 5 to 8 map units tall, 3 or 4 blades fanning upward and outward from a narrow base.
  const height = 5 + 3 * (((shape >>> 16) & 0xff) / 255);
  const blades = 3 + ((shape >>> 24) & 1);
  const spread = height * 0.45;
  for (let i = 0; i < blades; i++) {
    const t = (i / (blades - 1)) * 2 - 1;
    const lean = 1 - 0.25 * Math.abs(t);
    const baseX = x + t * 0.6;
    const tipX = x + t * spread;
    tufts.push(baseX, y, baseX + (tipX - baseX) * 0.25, y - height * 0.6 * lean, tipX, y - height * lean);
  }
}
