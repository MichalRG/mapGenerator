import { TerrainCode } from './catalog';
import { CELL_SIZE, type MapProject } from './map-project';
import { cellColor } from './raster-renderer';
import type { MapTheme } from './themes';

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
}

export const COASTLINE_SMOOTHING_PASSES = 2;

type CoastlineSource = Pick<MapProject, 'width' | 'height' | 'columns' | 'rows' | 'terrain' | 'biome'>;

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

// Dual-square edges and corners in a unit square: midpoints of the edges, and the corners.
const EDGE_TOP = 0;
const EDGE_RIGHT = 1;
const EDGE_BOTTOM = 2;
const EDGE_LEFT = 3;
const EDGE_MID: readonly (readonly [number, number])[] = [
  [0.5, 0],
  [1, 0.5],
  [0.5, 1],
  [0, 0.5],
];
// Corner bits: TL 1, TR 2, BR 4, BL 8.
const CORNER_POS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

/**
 * For each of the 16 corner cases, the oriented segments [fromEdge, toEdge] with Land on the right
 * (y pointing down). Saddles cut off the two non-Land corners, which joins the Land diagonal.
 */
const SEGMENTS: readonly (readonly (readonly [number, number])[])[] = buildSegmentTable();

function buildSegmentTable(): (readonly [number, number])[][] {
  const table: (readonly [number, number])[][] = [];
  for (let c = 0; c < 16; c++) {
    const land = (corner: number): boolean => (c & (1 << corner)) !== 0;
    const pairs: [number, number, number][] = []; // [edgeA, edgeB, cornerToTest]
    const tl = land(0);
    const tr = land(1);
    const br = land(2);
    const bl = land(3);
    if (tl && br && !tr && !bl) {
      pairs.push([EDGE_TOP, EDGE_RIGHT, 1], [EDGE_LEFT, EDGE_BOTTOM, 3]);
    } else if (tr && bl && !tl && !br) {
      pairs.push([EDGE_TOP, EDGE_LEFT, 0], [EDGE_RIGHT, EDGE_BOTTOM, 2]);
    } else {
      const edges: number[] = [];
      if (tl !== tr) edges.push(EDGE_TOP);
      if (tr !== br) edges.push(EDGE_RIGHT);
      if (bl !== br) edges.push(EDGE_BOTTOM);
      if (tl !== bl) edges.push(EDGE_LEFT);
      if (edges.length === 2) pairs.push([edges[0], edges[1], 0]);
    }
    const segments: (readonly [number, number])[] = [];
    for (const [a, b, corner] of pairs) {
      const [ax, ay] = EDGE_MID[a];
      const [bx, by] = EDGE_MID[b];
      const [px, py] = CORNER_POS[corner];
      const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
      // Land must be on the right: cross > 0 for a Land corner, < 0 for a non-Land corner.
      const landOnRight = land(corner) ? cross > 0 : cross < 0;
      segments.push(landOnRight ? [a, b] : [b, a]);
    }
    table.push(segments);
  }
  return table;
}

function emptyGeometry(width: number, height: number): CoastlineGeometry {
  return { width, height, contours: [], fillRings: [], fringe: [] };
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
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

  const fringe = buildFringe(width, height, columns, rows, terrain, biome, theme);
  if (fringe.length === 0) return emptyGeometry(width, height);

  const loops = traceLoops(columns, rows, terrain);
  const contours: CoastContour[] = [];
  const fillRings: Float64Array[] = [];
  for (const raw of loops) {
    let loop = raw;
    for (let pass = 0; pass < COASTLINE_SMOOTHING_PASSES; pass++) loop = chaikin(loop);
    const inside = fullyInside(loop, width, height);
    if (inside) {
      contours.push({ closed: true, points: loop });
      fillRings.push(loop);
      continue;
    }
    clipOutline(loop, width, height, contours);
    const ring = clipRing(loop, width, height);
    if (ring) fillRings.push(ring);
  }
  return { width, height, contours, fillRings, fringe };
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
          rgb: cellColor(terrain[n], biome[n], theme),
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
  const hId = (ii: number, jj: number): number => jj * (sx - 1) + ii;
  const vId = (ii: number, jj: number): number => hCount + jj * sx + ii;

  const starts: number[] = [];
  for (let jj = 0; jj < sy - 1; jj++) {
    for (let ii = 0; ii < sx - 1; ii++) {
      const top = jj * sx + ii;
      const bottom = top + sx;
      const c = samples[top] | (samples[top + 1] << 1) | (samples[bottom + 1] << 2) | (samples[bottom] << 3);
      if (c === 0 || c === 15) continue;
      const edgeId = (edge: number): number => {
        switch (edge) {
          case EDGE_TOP:
            return hId(ii, jj);
          case EDGE_BOTTOM:
            return hId(ii, jj + 1);
          case EDGE_LEFT:
            return vId(ii, jj);
          default:
            return vId(ii + 1, jj);
        }
      };
      for (const [from, to] of SEGMENTS[c]) {
        const a = edgeId(from);
        next[a] = edgeId(to);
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

/** One closed Chaikin pass: the points at 1/4 and 3/4 of every edge. */
function chaikin(points: Float64Array): Float64Array {
  const n = points.length / 2;
  const out = new Float64Array(points.length * 2);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = points[2 * i];
    const ay = points[2 * i + 1];
    const bx = points[2 * j];
    const by = points[2 * j + 1];
    out[4 * i] = 0.75 * ax + 0.25 * bx;
    out[4 * i + 1] = 0.75 * ay + 0.25 * by;
    out[4 * i + 2] = 0.25 * ax + 0.75 * bx;
    out[4 * i + 3] = 0.25 * ay + 0.75 * by;
  }
  return out;
}

function fullyInside(points: Float64Array, width: number, height: number): boolean {
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i];
    const y = points[i + 1];
    if (x < 0 || y < 0 || x > width || y > height) return false;
  }
  return true;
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
    const x0 = loop[2 * k];
    const y0 = loop[2 * k + 1];
    const x1 = loop[2 * j];
    const y1 = loop[2 * j + 1];
    const dx = x1 - x0;
    const dy = y1 - y0;
    let t0 = 0;
    let t1 = 1;
    // Which frame line bounds t0 and t1: 0 left, 1 right, 2 top, 3 bottom, -1 none.
    let side0 = -1;
    let side1 = -1;
    let ok = true;
    const checks: [number, number, number][] = [
      [-dx, x0, 0],
      [dx, width - x0, 1],
      [-dy, y0, 2],
      [dy, height - y0, 3],
    ];
    for (const [p, q, side] of checks) {
      if (p === 0) {
        if (q < 0) {
          ok = false;
          break;
        }
        continue;
      }
      const r = q / p;
      if (p < 0) {
        if (r > t1) {
          ok = false;
          break;
        }
        if (r > t0) {
          t0 = r;
          side0 = side;
        }
      } else {
        if (r < t0) {
          ok = false;
          break;
        }
        if (r < t1) {
          t1 = r;
          side1 = side;
        }
      }
    }
    if (!ok || t0 >= t1) continue;
    let ax = x0;
    let ay = y0;
    let bx = x1;
    let by = y1;
    if (side0 !== -1) {
      ax = clamp(x0 + t0 * dx, width);
      ay = clamp(y0 + t0 * dy, height);
      snap(side0, width, height, (x, y) => {
        if (x !== null) ax = x;
        if (y !== null) ay = y;
      });
    }
    if (side1 !== -1) {
      bx = clamp(x0 + t1 * dx, width);
      by = clamp(y0 + t1 * dy, height);
      snap(side1, width, height, (x, y) => {
        if (x !== null) bx = x;
        if (y !== null) by = y;
      });
    }
    if (ax === bx && ay === by) continue;
    if ((ax === 0 && bx === 0) || (ax === width && bx === width) || (ay === 0 && by === 0) || (ay === height && by === height)) {
      continue;
    }
    kept[k] = 1;
    startFree[k] = side0 === -1 ? 1 : 0;
    endFree[k] = side1 === -1 ? 1 : 0;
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

function snap(side: number, width: number, height: number, set: (x: number | null, y: number | null) => void): void {
  switch (side) {
    case 0:
      set(0, null);
      break;
    case 1:
      set(width, null);
      break;
    case 2:
      set(null, 0);
      break;
    default:
      set(null, height);
  }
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
