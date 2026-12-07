import { buildBiomeBorders, type BiomeBorders } from './biome-borders';
import { TerrainCode } from './catalog';
import { MARCHING_SEGMENTS, chaikinPass, clipSegment, insideFrame, isPositiveInteger, squareEdgeId } from './contour-geometry';
import { CELL_SIZE, isDefaultSoftCoastStyle, projectCoastlineColor, projectSoftCoast, projectSoftCoastStyle, type MapProject, type SoftCoastStyle } from './map-project';
import { hash2 } from './prng';
import { cellColor } from './raster-renderer';
import type { MapTheme } from './themes';
import { projectWaterColors } from './water-textures';
import { buildCracksOverlay, type CracksOverlay } from './cracks';
import { buildWildsOverlay, type WildsOverlay } from './wilds';

/**
 * Smoothed coastline geometry from the terrain raster, shared by the canvas and the PNG export.
 * Pure TypeScript: no DOM, Angular, Konva, Path2D or Image, and no module-level mutable state.
 *
 * Rules (owner decisions for S5c):
 * - Only TerrainCode.Land is Land; Sea, Water and unknown codes are non-Land.
 * - The Land mask is 8-connected: two Land cells touching only at a corner are joined by a narrow
 *   bridge, and the two non-Land cells on the other diagonal stay outside.
 * - Cells beyond the frame are copies of the nearest edge cell, so a coastline that reaches the
 *   frame is an open outline ending exactly on it, and no ink runs along the frame.
 * - The boundary is traced with marching squares through the cell centres and smoothed with
 *   COASTLINE_SMOOTHING_PASSES closed Chaikin passes: no turn exceeds 45 degrees, every Land cell
 *   centre stays inside and every non-Land centre outside the smoothed edge.
 *
 * All coordinates are map units. Points are interleaved x0, y0, x1, y1, …; a closed contour does
 * not repeat its first point.
 */

export type CoastRgb = readonly [number, number, number];
export type CoastFringeSide = 'outside' | 'inside';

export interface CoastContour {
  readonly closed: boolean;
  readonly points: Float64Array;
}

/**
 * A cell next to the Land/non-Land edge. A Land cell ('outside') is painted, outside the smoothed
 * land, in the colour of its first non-Land neighbour; a non-Land cell ('inside') is painted, inside
 * the smoothed land, in the colour of its first Land neighbour. The neighbour order is up, left,
 * right, down, up-left, up-right, down-left, down-right, counting only in-map neighbours.
 */
export interface CoastFringeCell {
  readonly col: number;
  readonly row: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly side: CoastFringeSide;
  readonly rgb: CoastRgb;
}

export interface CoastlineGeometry {
  readonly width: number;
  readonly height: number;
  /** The ink outline: closed loops, or open pieces ending exactly on the frame. */
  readonly contours: readonly CoastContour[];
  /** Closed rings inside the map whose even-odd union is the smoothed Land region. */
  readonly fillRings: readonly Float64Array[];
  readonly fringe: readonly CoastFringeCell[];
  readonly softCoast?: true;
  /** The soft coast multipliers and glow colours; present only with softCoast and when not the default. */
  readonly softCoastStyle?: SoftCoastStyle;
  /** The custom outline colour ('#rrggbb'); absent means the theme ink. Present only with contours. */
  readonly coastlineColor?: string;
  /**
   * The custom Water (lake) colour ('#rrggbb') the default soft coast water glow is lightened from;
   * absent means the theme's. Present only with softCoast.
   */
  readonly lakeColor?: string;
  /**
   * The smooth biome regions (P1 DEBT D5), present only when a Land cell borders Land of another
   * colour class and the map is under the biome-border cap; drawn over the inside fringe fills.
   */
  readonly biomes?: BiomeBorders;
  /** The Wilds overlay (dust and tufts), present only when some Land cell holds Wilds; drawn over the biomes. */
  readonly wilds?: WildsOverlay;
  readonly cracks?: CracksOverlay;
}

export const COASTLINE_SMOOTHING_PASSES = 2;

type CoastlineSource = Pick<MapProject, 'width' | 'height' | 'columns' | 'rows' | 'terrain' | 'biome'> & Partial<Pick<MapProject, 'settings' | 'wilds' | 'cracks'>>;

// Neighbour order of the fringe colour rule.
const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

function emptyGeometry(width: number, height: number): CoastlineGeometry {
  return { width, height, contours: [], fillRings: [], fringe: [] };
}

/** The geometry is the same in every theme; only the fringe rgb follows the theme (default Coloured). */
export function buildCoastline(project: CoastlineSource, theme?: MapTheme): CoastlineGeometry {
  const { width, height, columns, rows, terrain, biome } = project;
  if (!isPositiveInteger(width) || !isPositiveInteger(height) || !isPositiveInteger(columns) || !isPositiveInteger(rows)) {
    return emptyGeometry(width, height);
  }
  if (!terrain || !biome || terrain.length !== columns * rows || biome.length !== terrain.length) {
    return emptyGeometry(width, height);
  }

  const fringe = buildFringe(width, height, columns, rows, terrain, biome, theme, project);
  const biomes = buildBiomeBorders(project, theme);
  const wilds = buildWildsOverlay(project);
  const cracks = buildCracksOverlay(project);
  if (fringe.length === 0) {
    // An all-Land map (or one without a coast) keeps only its biome borders and Wilds.
    const empty = emptyGeometry(width, height);
    return { ...empty, ...(biomes ? { biomes } : {}), ...(wilds ? { wilds } : {}), ...(cracks ? { cracks } : {}) };
  }

  const loops = traceLoops(columns, rows, terrain);
  const softCoast = projectSoftCoast(project);
  const contours: CoastContour[] = [];
  const fillRings: Float64Array[] = [];
  for (const raw of loops) {
    if (softCoast) roughenStraightRuns(raw, width, height);
    let loop = raw;
    for (let pass = 0; pass < COASTLINE_SMOOTHING_PASSES; pass++) loop = chaikinPass(loop, true);
    const inside = insideFrame(loop, width, height);
    if (inside) {
      contours.push({ closed: true, points: loop });
      fillRings.push(loop);
      continue;
    }
    clipOutline(loop, width, height, contours);
    const ring = clipRing(loop, width, height);
    if (ring) fillRings.push(ring);
  }
  const softCoastStyle = projectSoftCoastStyle(project);
  const coastlineColor = projectCoastlineColor(project);
  const lakeColor = projectWaterColors(project)?.water;
  const geometry: CoastlineGeometry = {
    width, height, contours, fillRings, fringe,
    ...(softCoast && contours.length ? { softCoast: true as const } : {}),
    ...(softCoast && contours.length && !isDefaultSoftCoastStyle(softCoastStyle) ? { softCoastStyle } : {}),
    ...(coastlineColor && contours.length ? { coastlineColor } : {}),
    ...(softCoast && contours.length && lakeColor ? { lakeColor } : {}),
  };
  return { ...geometry, ...(biomes ? { biomes } : {}), ...(wilds ? { wilds } : {}), ...(cracks ? { cracks } : {}) };
}

function roughenStraightRuns(loop: Float64Array, width: number, height: number): void {
  const original = loop.slice();
  const n = loop.length / 2;
  for (let i = 0; i < n; i++) {
    const x = original[2 * i], y = original[2 * i + 1];
    if (x <= CELL_SIZE || y <= CELL_SIZE || x >= width - CELL_SIZE || y >= height - CELL_SIZE) continue;
    let vertical = true, horizontal = true;
    // Pin turns and saddle neighborhoods, including narrow bridges. Move only along the crossing's grid edge.
    for (let offset = -2; offset <= 2; offset++) {
      const j = (i + offset + n) % n;
      vertical &&= original[2 * j] === x;
      horizontal &&= original[2 * j + 1] === y;
    }
    const shift = (hash2(0x534f4654, x, y) / 4294967296 - 0.5) * CELL_SIZE * 0.5;
    if (vertical) loop[2 * i] += shift;
    else if (horizontal) loop[2 * i + 1] += shift;
  }
}

// ---- fringe ------------------------------------------------------------------------------------

function buildFringe(
  width: number,
  height: number,
  columns: number,
  rows: number,
  terrain: Uint8Array,
  biome: Uint8Array,
  theme: MapTheme | undefined,
  project: CoastlineSource,
): CoastFringeCell[] {
  const land = TerrainCode.Land;
  const out: CoastFringeCell[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const index = row * columns + col;
      const own = terrain[index] === land;
      for (const [dx, dy] of NEIGHBOURS) {
        const c = col + dx;
        const r = row + dy;
        if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
        const n = r * columns + c;
        if ((terrain[n] === land) === own) continue;
        const x = col * CELL_SIZE;
        const y = row * CELL_SIZE;
        out.push({
          col,
          row,
          x,
          y,
          width: Math.min(CELL_SIZE, width - x),
          height: Math.min(CELL_SIZE, height - y),
          side: own ? 'outside' : 'inside',
          rgb: cellColor(terrain[n], biome[n], theme, project),
        });
        break;
      }
    }
  }
  return out;
}

// ---- tracing -----------------------------------------------------------------------------------

/**
 * Marching squares over the sample grid: one ring of copies of the nearest edge cell around the
 * map, then one ring of non-Land sentinels, so every loop is closed. Iterative, no recursion.
 */
function traceLoops(columns: number, rows: number, terrain: Uint8Array): Float64Array[] {
  const sx = columns + 4;
  const sy = rows + 4;
  const samples = new Uint8Array(sx * sy);
  for (let jj = 1; jj < sy - 1; jj++) {
    const row = Math.min(rows - 1, Math.max(0, jj - 2));
    for (let ii = 1; ii < sx - 1; ii++) {
      const col = Math.min(columns - 1, Math.max(0, ii - 2));
      samples[jj * sx + ii] = terrain[row * columns + col] === TerrainCode.Land ? 1 : 0;
    }
  }

  // Crack ids: horizontal cracks (between samples (ii, jj) and (ii + 1, jj)) first, then vertical
  // cracks (between (ii, jj) and (ii, jj + 1)).
  const hCount = sy * (sx - 1);
  const vCount = (sy - 1) * sx;
  const next = new Int32Array(hCount + vCount).fill(-1);

  const starts: number[] = [];
  for (let jj = 0; jj < sy - 1; jj++) {
    for (let ii = 0; ii < sx - 1; ii++) {
      const top = jj * sx + ii;
      const bottom = top + sx;
      const c = samples[top] | (samples[top + 1] << 1) | (samples[bottom + 1] << 2) | (samples[bottom] << 3);
      if (c === 0 || c === 15) continue;
      // The Land side is the set side; the centre counts as Land, which joins the Land diagonal.
      for (const [from, to] of MARCHING_SEGMENTS[c * 2 + 1]) {
        const a = squareEdgeId(from, ii, jj, sx, hCount);
        next[a] = squareEdgeId(to, ii, jj, sx, hCount);
        starts.push(a);
      }
    }
  }

  const visited = new Uint8Array(next.length);
  const loops: Float64Array[] = [];
  let buffer = new Float64Array(64);
  for (const start of starts) {
    if (visited[start]) continue;
    let n = 0;
    let id = start;
    while (!visited[id] && id >= 0) {
      visited[id] = 1;
      if (2 * n + 2 > buffer.length) {
        const grown = new Float64Array(buffer.length * 2);
        grown.set(buffer);
        buffer = grown;
      }
      if (id < hCount) {
        const ii = id % (sx - 1);
        const jj = (id - ii) / (sx - 1);
        buffer[2 * n] = (ii - 1) * CELL_SIZE;
        buffer[2 * n + 1] = (jj - 1.5) * CELL_SIZE;
      } else {
        const v = id - hCount;
        const ii = v % sx;
        const jj = (v - ii) / sx;
        buffer[2 * n] = (ii - 1.5) * CELL_SIZE;
        buffer[2 * n + 1] = (jj - 1) * CELL_SIZE;
      }
      n++;
      id = next[id];
    }
    if (n >= 3) loops.push(buffer.slice(0, 2 * n));
  }
  return loops;
}

function clamp(value: number, max: number): number {
  return value < 0 ? 0 : value > max ? max : value;
}

// ---- outline clipping --------------------------------------------------------------------------

/**
 * Cuts a closed loop that leaves the map into open pieces (Liang-Barsky per segment). Crossing
 * points sit exactly on the frame; segments of zero length or lying along one frame side are
 * dropped, so no ink runs along the frame.
 */
function clipOutline(loop: Float64Array, width: number, height: number, out: CoastContour[]): void {
  const n = loop.length / 2;
  // Per segment: kept, start unclipped, end unclipped, and the clipped endpoints.
  const kept = new Uint8Array(n);
  const startFree = new Uint8Array(n);
  const endFree = new Uint8Array(n);
  const ends = new Float64Array(4 * n);
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    const seg = clipSegment(loop[2 * k], loop[2 * k + 1], loop[2 * j], loop[2 * j + 1], width, height);
    if (!seg) continue;
    const { ax, ay, bx, by } = seg;
    if (ax === bx && ay === by) continue;
    if ((ax === 0 && bx === 0) || (ax === width && bx === width) || (ay === 0 && by === 0) || (ay === height && by === height)) {
      continue;
    }
    kept[k] = 1;
    startFree[k] = seg.startSide === -1 ? 1 : 0;
    endFree[k] = seg.endSide === -1 ? 1 : 0;
    ends[4 * k] = ax;
    ends[4 * k + 1] = ay;
    ends[4 * k + 2] = bx;
    ends[4 * k + 3] = by;
  }

  const joined = (k: number): boolean => {
    const j = (k + 1) % n;
    return kept[k] === 1 && endFree[k] === 1 && kept[j] === 1 && startFree[j] === 1;
  };
  // Start right after a break, so every piece is emitted whole. The caller only passes loops with a
  // vertex outside the map, and every segment touching that vertex is cut or dropped, so a break
  // always exists.
  let start = 0;
  for (let k = 0; k < n; k++) {
    if (!joined(k)) {
      start = (k + 1) % n;
      break;
    }
  }
  let chain: number[] = [];
  const flush = (): void => {
    if (chain.length >= 4) out.push({ closed: false, points: Float64Array.from(chain) });
    chain = [];
  };
  for (let s = 0; s < n; s++) {
    const k = (start + s) % n;
    if (!kept[k]) {
      flush();
      continue;
    }
    if (chain.length === 0) chain.push(ends[4 * k], ends[4 * k + 1]);
    chain.push(ends[4 * k + 2], ends[4 * k + 3]);
    if (!joined(k)) flush();
  }
  flush();
}

// ---- fill ring clipping ------------------------------------------------------------------------

/** Sutherland-Hodgman clip of a closed loop to the map rectangle; null when fewer than 3 points remain. */
function clipRing(loop: Float64Array, width: number, height: number): Float64Array | null {
  let pts: number[] = Array.from(loop);
  // Each pass keeps the half-plane: x >= 0, x <= width, y >= 0, y <= height.
  for (let side = 0; side < 4 && pts.length >= 6; side++) {
    const n = pts.length / 2;
    const out: number[] = [];
    const axis = side < 2 ? 0 : 1;
    const limit = side === 0 || side === 2 ? 0 : side === 1 ? width : height;
    const keep = (v: number): boolean => (side === 0 || side === 2 ? v >= limit : v <= limit);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = pts[2 * i];
      const ay = pts[2 * i + 1];
      const bx = pts[2 * j];
      const by = pts[2 * j + 1];
      const av = axis === 0 ? ax : ay;
      const bv = axis === 0 ? bx : by;
      const aIn = keep(av);
      const bIn = keep(bv);
      if (aIn) out.push(ax, ay);
      if (aIn !== bIn) {
        const t = (limit - av) / (bv - av);
        // The x passes run first, so x is already inside [0, width] during the y passes; the clamp
        // only guards against floating-point overshoot.
        if (axis === 0) out.push(limit, ay + t * (by - ay));
        else out.push(clamp(ax + t * (bx - ax), width), limit);
      }
    }
    pts = out;
  }
  // Remove consecutive duplicates, including the wrap from the last point to the first.
  const clean: number[] = [];
  for (let i = 0; i < pts.length; i += 2) {
    const m = clean.length;
    if (m >= 2 && clean[m - 2] === pts[i] && clean[m - 1] === pts[i + 1]) continue;
    clean.push(pts[i], pts[i + 1]);
  }
  while (clean.length >= 4 && clean[0] === clean[clean.length - 2] && clean[1] === clean[clean.length - 1]) {
    clean.length -= 2;
  }
  if (clean.length < 6) return null;
  return Float64Array.from(clean);
}
