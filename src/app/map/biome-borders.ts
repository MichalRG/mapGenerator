import { TerrainCode } from './catalog';
import type { CoastRgb, CoastlineGeometry } from './coastline';
import { isPositiveInteger, squareEdgeId } from './contour-geometry';
import { CELL_SIZE, type MapProject } from './map-project';
import { cellColor } from './raster-renderer';
import type { MapTheme } from './themes';

/**
 * Smooth biome borders (P1 DEBT D5): the Land colour classes as smoothed regions that partition the
 * land, shared by the canvas and every export through the coastline geometry. Pure TypeScript: no
 * DOM, Angular, Konva, Path2D or Image, no module-level mutable state and no recursion.
 *
 * Rules:
 * - The class of a Land cell is its biome code when the code has a catalog colour (1..7), else 0
 *   (None and unknown codes share the Land colour). Non-Land cells have no class of their own.
 * - A non-Land cell with an in-map Land 8-neighbour takes the class of largest weight among those
 *   neighbours (2 for up, left, right and down, 1 for the diagonals); ties go to the earliest tied
 *   neighbour in the order up, left, right, down, up-left, up-right, down-left, down-right. This
 *   labels the land-side fringe, so the smoothed land up to the outline shows biome colours only.
 * - Marching squares on the cell centres, with one ring of edge-cell copies and a ring of unlabelled
 *   sentinels, so every ring is closed. A square with two classes in two runs is cut edge midpoint to
 *   edge midpoint; any other mixed square (three or more values, or a saddle) is cut through its
 *   centre, which is a pinned vertex: three-way junctions and saddles meet at the cell corner.
 * - BIOME_BORDER_SMOOTHING_PASSES corner-cutting passes keep the pinned vertices, so a border shared
 *   by two regions has bit-identical points in both. Exactly collinear non-pinned points are then
 *   dropped (decided from their neighbours before the drop, so both regions drop the same points).
 * - Rings are closed, unclipped loops (up to 2 cells outside the map); the even-odd union of a
 *   region's rings is its area. Above MAX_BIOME_BORDER_CELLS border cells nothing is built.
 */

/** Above this many biome-border cells the stepped raster and the fringe squares stay (fallback). */
export const MAX_BIOME_BORDER_CELLS = 131072;
export const BIOME_BORDER_SMOOTHING_PASSES = 2;

export type BiomeBorderSource = Pick<MapProject, 'width' | 'height' | 'columns' | 'rows' | 'terrain' | 'biome'> & Partial<Pick<MapProject, 'settings'>>;

export interface BiomeRegion {
  /** The Land colour class (biome code 1..7, or 0 for None and unknown codes). */
  readonly biome: number;
  readonly rgb: CoastRgb;
  /** Closed interleaved x, y loops; their even-odd union is the region. */
  readonly rings: readonly Float64Array[];
}

export interface BiomeBorders {
  /** In ascending class order. */
  readonly regions: readonly BiomeRegion[];
  readonly transitions?: readonly BiomeTransition[];
}

export interface BiomeTransition {
  readonly a: BiomeRegion;
  readonly b: BiomeRegion;
  /** Shared border segments as x0, y0, x1, y1 groups. */
  readonly segments: readonly number[];
}

const MAX_CLASS = 7;

function validSource(project: BiomeBorderSource): boolean {
  const { width, height, columns, rows, terrain, biome } = project;
  if (!isPositiveInteger(width) || !isPositiveInteger(height) || !isPositiveInteger(columns) || !isPositiveInteger(rows)) {
    return false;
  }
  return !!terrain && !!biome && terrain.length === columns * rows && biome.length === terrain.length;
}

/**
 * The number of Land cells with an in-map 8-neighbour Land cell of another class; 0 for the inputs
 * where buildCoastline returns empty geometry. With stopAbove it returns as soon as the count passes
 * stopAbove (a value above it). Never changes the project.
 */
export function countBiomeBorderCells(project: BiomeBorderSource, stopAbove?: number): number {
  if (!validSource(project)) return 0;
  const { columns, rows } = project;
  const stop = typeof stopAbove === 'number' && !Number.isNaN(stopAbove) ? stopAbove : Infinity;
  const pw = columns + 2;
  return countPaddedBorders(paddedClasses(project), [-pw, -1, 1, pw, -pw - 1, -pw + 1, pw - 1, pw + 1], columns, rows, stop);
}

/**
 * True only when the biome-border count is strictly above the limit. A grid of at most `limit` cells
 * cannot exceed it and its rasters are not read.
 */
export function exceedsBiomeBorderCap(project: BiomeBorderSource, limit: number = MAX_BIOME_BORDER_CELLS): boolean {
  const { columns, rows } = project;
  if (isPositiveInteger(columns) && isPositiveInteger(rows) && columns * rows <= limit) return false;
  return countBiomeBorderCells(project, limit) > limit;
}

/** The geometry with the same contours, fill rings and fringe (by reference) and no biome borders. */
export function withoutBiomeBorders(geometry: CoastlineGeometry): CoastlineGeometry {
  const { biomes, ...coastline } = geometry;
  return coastline;
}

/**
 * The smoothed biome regions of the project, or null for invalid inputs, for land without a Land/Land
 * border between classes, and above `limit` border cells (grids of at most `limit` cells are never
 * counted against it). Deterministic, fresh arrays, never changes the project.
 */
export function buildBiomeBorders(
  project: BiomeBorderSource,
  theme?: MapTheme,
  limit: number = MAX_BIOME_BORDER_CELLS,
): BiomeBorders | null {
  if (!validSource(project)) return null;
  const { columns, rows } = project;
  const pad = paddedClasses(project);
  // Index offsets of the 8 neighbours in the padded grid, in the order of NEIGHBOUR_WEIGHT.
  const pw = columns + 2;
  const offsets = [-pw, -1, 1, pw, -pw - 1, -pw + 1, pw - 1, pw + 1];
  // The same count as countBiomeBorderCells, on the padded classes. A grid of at most `limit` cells
  // only needs the first border cell.
  const count = countPaddedBorders(pad, offsets, columns, rows, columns * rows <= limit ? 0 : limit);
  if (count === 0 || count > limit) return null;
  const labels = sampleLabels(pad, offsets, columns, rows);
  const sx = columns + 4;
  const sy = rows + 4;
  const loops = traceRegions(labels, sx, sy);
  // Sparse by class; forEach visits the classes in ascending order and skips the missing ones.
  const byClass: Float64Array[][] = [];
  for (const loop of loops) {
    const ring = smoothRing(loop.points, loop.pinned);
    if (ring) (byClass[loop.cls] ??= []).push(ring);
  }
  const regions: BiomeRegion[] = [];
  byClass.forEach((rings, k) => regions.push({ biome: k, rgb: [...cellColor(TerrainCode.Land, k, theme, project)], rings }));
  if (project.settings?.smoothBiomeTransitions) {
    const touchesLandPair = (x: number, y: number, a: number, b: number) => {
      const col = Math.floor(x / CELL_SIZE);
      const row = Math.floor(y / CELL_SIZE);
      for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
        for (let c = Math.max(0, col - 1); c <= Math.min(columns - 1, col + 1); c++) {
          const i = (r + 1) * pw + c + 1;
          if (pad[i] === a && offsets.some((offset) => pad[i + offset] === b)) return true;
        }
      }
      return false;
    };
    return { regions, transitions: sharedBorders(regions, touchesLandPair) };
  }
  return { regions };
}

/** Match shared edges and discard any parts generated only by the fringe labels over water. */
function sharedBorders(
  regions: readonly BiomeRegion[],
  touchesLandPair: (x: number, y: number, a: number, b: number) => boolean,
): BiomeTransition[] {
  const owners = new Map<string, BiomeRegion>();
  const pairs = new Map<number, { a: BiomeRegion; b: BiomeRegion; segments: number[] }>();
  for (const region of regions) {
    for (const ring of region.rings) {
      for (let i = 0, prev = ring.length - 2; i < ring.length; prev = i, i += 2) {
        const x0 = ring[prev], y0 = ring[prev + 1];
        const x1 = ring[i], y1 = ring[i + 1];
        const forward = x0 < x1 || (x0 === x1 && y0 < y1);
        const key = forward ? `${x0},${y0}:${x1},${y1}` : `${x1},${y1}:${x0},${y0}`;
        const other = owners.get(key);
        if (!other) {
          owners.set(key, region);
          continue;
        }
        if (other === region) continue;
        owners.delete(key);
        const pairKey = other.biome * (MAX_CLASS + 1) + region.biome;
        let pair = pairs.get(pairKey);
        if (!pair) {
          pair = { a: other, b: region, segments: [] };
          pairs.set(pairKey, pair);
        }
        const dx = x1 - x0, dy = y1 - y0;
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / CELL_SIZE));
        let start = -1;
        for (let step = 0; step <= steps; step++) {
          const t = (step + 0.5) / steps;
          if (step < steps && touchesLandPair(x0 + t * dx, y0 + t * dy, other.biome, region.biome)) {
            if (start < 0) start = step;
          } else if (start >= 0) {
            pair.segments.push(
              x0 + dx * start / steps, y0 + dy * start / steps,
              x0 + dx * step / steps, y0 + dy * step / steps,
            );
            start = -1;
          }
        }
      }
    }
  }
  return [...pairs.values()].filter(({ segments }) => segments.length > 0);
}

// ---- labelling ---------------------------------------------------------------------------------

// Weights of the fringe label rule, in the neighbour order up, left, right, down, up-left, up-right,
// down-left, down-right.
const NEIGHBOUR_WEIGHT = [2, 2, 2, 2, 1, 1, 1, 1];

/**
 * The Land classes ((columns + 2) x (rows + 2)) with -1 for non-Land cells and a -1 border, so
 * neighbour reads need no bounds checks and out-of-map neighbours never count.
 */
function paddedClasses(project: BiomeBorderSource): Int8Array {
  const { columns, rows, terrain, biome } = project;
  const land = TerrainCode.Land;
  const pw = columns + 2;
  const pad = new Int8Array(pw * (rows + 2)).fill(-1);
  for (let row = 0; row < rows; row++) {
    const src = row * columns;
    const dst = (row + 1) * pw + 1;
    for (let col = 0; col < columns; col++) {
      if (terrain[src + col] !== land) continue;
      const code = biome[src + col];
      pad[dst + col] = code >= 1 && code <= MAX_CLASS ? code : 0;
    }
  }
  return pad;
}

/** Land cells with a Land 8-neighbour of another class; returns as soon as the count passes `stop`. */
function countPaddedBorders(pad: Int8Array, offsets: readonly number[], columns: number, rows: number, stop: number): number {
  const pw = columns + 2;
  let count = 0;
  for (let row = 0; row < rows; row++) {
    const base = (row + 1) * pw + 1;
    for (let col = 0; col < columns; col++) {
      const at = base + col;
      const own = pad[at];
      if (own < 0) continue;
      for (let k = 0; k < 8; k++) {
        const n = pad[at + offsets[k]];
        if (n >= 0 && n !== own) {
          if (++count > stop) return count;
          break;
        }
      }
    }
  }
  return count;
}

/**
 * The sample grid ((columns + 4) x (rows + 4)): -1 sentinels around one ring of copies of the
 * nearest edge cell around the cell labels (class, or -1 for a non-Land cell without Land neighbours).
 */
function sampleLabels(pad: Int8Array, offsets: readonly number[], columns: number, rows: number): Int8Array {
  const pw = columns + 2;
  const weight = new Int32Array(MAX_CLASS + 1);
  const first = new Int32Array(MAX_CLASS + 1);

  const sx = columns + 4;
  const sy = rows + 4;
  const samples = new Int8Array(sx * sy).fill(-1);
  for (let row = 0; row < rows; row++) {
    const base = (row + 1) * pw + 1;
    const out = (row + 2) * sx + 2;
    for (let col = 0; col < columns; col++) {
      const at = base + col;
      const own = pad[at];
      if (own >= 0) {
        samples[out + col] = own;
        continue;
      }
      // -1 has every bit set and classes are non-negative, so the AND is negative only when no
      // neighbour is Land (most non-Land cells).
      if ((pad[at - pw - 1] & pad[at - pw] & pad[at - pw + 1] & pad[at - 1] & pad[at + 1] & pad[at + pw - 1] & pad[at + pw] & pad[at + pw + 1]) < 0) {
        continue;
      }
      weight.fill(0);
      first.fill(8);
      for (let k = 0; k < 8; k++) {
        const n = pad[at + offsets[k]];
        if (n < 0) continue;
        weight[n] += NEIGHBOUR_WEIGHT[k];
        if (first[n] > k) first[n] = k;
      }
      let best = -1;
      for (let k = 0; k <= MAX_CLASS; k++) {
        if (weight[k] === 0) continue;
        if (best < 0 || weight[k] > weight[best] || (weight[k] === weight[best] && first[k] < first[best])) best = k;
      }
      samples[out + col] = best;
    }
  }
  // The ring of edge-cell copies (ii or jj equal to 1 or to the last but one).
  for (let jj = 2; jj < sy - 2; jj++) {
    const row = jj * sx;
    samples[row + 1] = samples[row + 2];
    samples[row + sx - 2] = samples[row + sx - 3];
  }
  samples.copyWithin(sx, 2 * sx, 3 * sx);
  samples.copyWithin((sy - 2) * sx, (sy - 3) * sx, (sy - 2) * sx);
  return samples;
}

// ---- tracing -----------------------------------------------------------------------------------

interface RawLoop {
  readonly cls: number;
  readonly points: Float64Array;
  readonly pinned: Uint8Array;
}

/**
 * Pieces of region boundary per lattice square, each oriented with its class on the right (y down):
 * from the midpoint of the edge after a run of same-class corners, optionally through the square
 * centre, to the midpoint of the edge before the run. For one class every border edge midpoint has
 * exactly one outgoing piece, so the pieces link into closed loops by (edge, class).
 */
function traceRegions(samples: Int8Array, sx: number, sy: number): RawLoop[] {
  const hCount = sy * (sx - 1);
  const from: number[] = [];
  const to: number[] = [];
  const cls: number[] = [];
  const centre: number[] = [];
  const byStart = new Map<number, number>();

  for (let jj = 0; jj < sy - 1; jj++) {
    for (let ii = 0; ii < sx - 1; ii++) {
      const t = jj * sx + ii;
      const a = samples[t];
      const b = samples[t + 1];
      const c = samples[t + sx + 1];
      const d = samples[t + sx];
      if (a === b && b === c && c === d) continue;
      // Corners clockwise: TL, TR, BR, BL; the edge after corner k has id k, the edge before it k + 3.
      const q = [a, b, c, d];
      let runs = 0;
      for (let k = 0; k < 4; k++) if (q[k] !== q[(k + 3) % 4]) runs++;
      const throughCentre = runs > 2;
      // Each run starts at a corner i that differs from the corner before it and ends at corner j.
      for (let i = 0; i < 4; i++) {
        const value = q[i];
        if (value < 0 || value === q[(i + 3) % 4]) continue;
        let j = i;
        while (q[(j + 1) % 4] === value) j = (j + 1) % 4;
        const start = squareEdgeId(j, ii, jj, sx, hCount);
        byStart.set(start * 8 + value, from.length);
        from.push(start);
        to.push(squareEdgeId((i + 3) % 4, ii, jj, sx, hCount));
        cls.push(value);
        centre.push(throughCentre ? t : -1);
      }
    }
  }

  const count = from.length;
  const visited = new Uint8Array(count);
  const loops: RawLoop[] = [];
  const coords: number[] = [];
  const pins: number[] = [];
  for (let p0 = 0; p0 < count; p0++) {
    if (visited[p0]) continue;
    const value = cls[p0];
    coords.length = 0;
    pins.length = 0;
    let p = p0;
    let closed = false;
    while (p !== undefined && !visited[p]) {
      visited[p] = 1;
      const id = from[p];
      if (id < hCount) {
        const ii = id % (sx - 1);
        coords.push((ii - 1) * CELL_SIZE, ((id - ii) / (sx - 1) - 1.5) * CELL_SIZE);
      } else {
        const v = id - hCount;
        const ii = v % sx;
        coords.push((ii - 1.5) * CELL_SIZE, ((v - ii) / sx - 1) * CELL_SIZE);
      }
      pins.push(0);
      const square = centre[p];
      if (square >= 0) {
        const ii = square % sx;
        coords.push((ii - 1) * CELL_SIZE, ((square - ii) / sx - 1) * CELL_SIZE);
        pins.push(1);
      }
      const next = byStart.get(to[p] * 8 + value);
      if (next === p0) closed = true;
      p = next as number;
    }
    if (closed && pins.length >= 3) loops.push({ cls: value, points: Float64Array.from(coords), pinned: Uint8Array.from(pins) });
  }
  return loops;
}

// ---- smoothing ---------------------------------------------------------------------------------

/** Corner cutting that keeps pinned vertices, then removal of exactly collinear points. */
function smoothRing(points: Float64Array, pinned: Uint8Array): Float64Array | null {
  let pts = points;
  let pin = pinned;
  for (let pass = 0; pass < BIOME_BORDER_SMOOTHING_PASSES; pass++) {
    const n = pin.length;
    const out = new Float64Array(4 * n);
    const outPin = new Uint8Array(2 * n);
    let o = 0;
    for (let i = 0; i < n; i++) {
      const vx = pts[2 * i];
      const vy = pts[2 * i + 1];
      if (pin[i]) {
        outPin[o] = 1;
        out[2 * o] = vx;
        out[2 * o++ + 1] = vy;
        continue;
      }
      const u = 2 * ((i + n - 1) % n);
      const w = 2 * ((i + 1) % n);
      out[2 * o] = 0.75 * vx + 0.25 * pts[u];
      out[2 * o + 1] = 0.75 * vy + 0.25 * pts[u + 1];
      out[2 * o + 2] = 0.75 * vx + 0.25 * pts[w];
      out[2 * o + 3] = 0.75 * vy + 0.25 * pts[w + 1];
      o += 2;
    }
    pts = out.subarray(0, 2 * o);
    pin = outPin.subarray(0, o);
  }

  // Coordinates are exact multiples of 1/8, so the cross product test is exact; the decision uses
  // the neighbours before the drop, which both regions sharing a border see alike.
  const n = pin.length;
  const ring = new Float64Array(pts.length);
  let o = 0;
  for (let i = 0; i < n; i++) {
    const x = pts[2 * i];
    const y = pts[2 * i + 1];
    if (!pin[i]) {
      const u = 2 * ((i + n - 1) % n);
      const w = 2 * ((i + 1) % n);
      const ax = x - pts[u];
      const ay = y - pts[u + 1];
      const bx = pts[w] - x;
      const by = pts[w + 1] - y;
      if (ax * by - ay * bx === 0 && ax * bx + ay * by > 0) continue;
    }
    ring[o++] = x;
    ring[o++] = y;
  }
  return o < 6 ? null : ring.slice(0, o);
}
