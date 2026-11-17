import { TerrainCode } from './catalog';
import { COASTLINE_SMOOTHING_PASSES } from './coastline';
import { MARCHING_SEGMENTS, chaikinPass, clipSegment, insideFrame, isPositiveInteger, squareEdgeId } from './contour-geometry';
import { CELL_SIZE } from './map-project';

/**
 * The land distance field behind the paper look's ripple lines (P1 THEME T2). Pure TypeScript: no
 * DOM, Angular, Konva, Path2D or Image, no module-level mutable state and no recursion, and no large
 * array is spread into a call, so very large maps cannot overflow the call stack.
 *
 * - buildLandDistance gives every cell the exact Euclidean distance, in map units, from its centre
 *   to the nearest TerrainCode.Land cell centre (Felzenszwalb-Huttenlocher separable transform).
 *   Only in-map cells count, so cells beyond the frame behave as copies of the edge cell (S5c).
 * - traceIsolines traces the lines of equal distance with marching squares over the cell-centre
 *   lattice, smooths them with Chaikin passes and clips them to the map rectangle.
 *
 * Points are interleaved x0, y0, x1, y1, … in map units; a closed line does not repeat its first point.
 */

export interface IsoLine {
  readonly closed: boolean;
  readonly points: Float64Array;
}

/** Squared distances in cells along one line of samples (lower envelope of parabolas). */
function transform1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    d[q] = dq * dq + f[v[k]];
  }
}

/**
 * The distance in map units from every cell centre to the nearest Land cell centre: 0 on Land and
 * Infinity everywhere when the map has no Land. A raster that does not match the size gives an empty field.
 */
export function buildLandDistance(columns: number, rows: number, terrain: Uint8Array): Float32Array {
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns <= 0 || rows <= 0) return new Float32Array(0);
  const count = columns * rows;
  if (!terrain || terrain.length !== count) return new Float32Array(0);
  const out = new Float32Array(count);
  let anyLand = false;
  for (let i = 0; i < count; i++) {
    if (terrain[i] === TerrainCode.Land) {
      anyLand = true;
      break;
    }
  }
  if (!anyLand) return out.fill(Infinity);

  // A finite "far" value larger than any real squared distance keeps the parabola maths exact.
  const far = columns * columns + rows * rows + 1;
  const grid = new Float64Array(count);
  for (let i = 0; i < count; i++) grid[i] = terrain[i] === TerrainCode.Land ? 0 : far;

  const n = Math.max(columns, rows);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  // Columns first, then rows.
  for (let col = 0; col < columns; col++) {
    for (let row = 0; row < rows; row++) f[row] = grid[row * columns + col];
    transform1d(f, rows, d, v, z);
    for (let row = 0; row < rows; row++) grid[row * columns + col] = d[row];
  }
  for (let row = 0; row < rows; row++) {
    const base = row * columns;
    for (let col = 0; col < columns; col++) f[col] = grid[base + col];
    transform1d(f, columns, d, v, z);
    for (let col = 0; col < columns; col++) out[base + col] = Math.sqrt(d[col]) * CELL_SIZE;
  }
  return out;
}

// ---- isolines ------------------------------------------------------------------------------------

/** Cuts a polyline into the pieces inside [0, width] x [0, height], with exact frame crossings. */
function clipLine(points: Float64Array, closed: boolean, width: number, height: number, out: IsoLine[]): void {
  const n = points.length / 2;
  const segments = closed ? n : n - 1;
  let chain: number[] = [];
  const flush = (): void => {
    if (chain.length >= 4) out.push({ closed: false, points: Float64Array.from(chain) });
    chain = [];
  };
  for (let k = 0; k < segments; k++) {
    const j = (k + 1) % n;
    const seg = clipSegment(points[2 * k], points[2 * k + 1], points[2 * j], points[2 * j + 1], width, height);
    if (!seg) {
      flush();
      continue;
    }
    if (seg.startSide !== -1) flush();
    if (chain.length === 0) chain.push(seg.ax, seg.ay);
    chain.push(seg.bx, seg.by);
    if (seg.endSide !== -1) flush();
  }
  flush();
}

/**
 * The lines where the field equals `level`, in map units, smoothed like the coastline and clipped to
 * the map. Lines of different levels never cross; non-finite samples never produce points. Invalid
 * sizes or a field of the wrong length give no lines.
 */
export function traceIsolines(
  field: Float32Array,
  columns: number,
  rows: number,
  level: number,
  width: number,
  height: number,
): IsoLine[] {
  if (!isPositiveInteger(columns) || !isPositiveInteger(rows) || !isPositiveInteger(width) || !isPositiveInteger(height)) {
    return [];
  }
  if (!field || field.length !== columns * rows || !Number.isFinite(level)) return [];
  if (columns < 2 || rows < 2) return [];

  // Lattice edge ids: horizontal edges (between nodes (i, j) and (i + 1, j)) first, then vertical
  // edges (between (i, j) and (i, j + 1)).
  const hCount = rows * (columns - 1);
  const vCount = (rows - 1) * columns;
  const next = new Int32Array(hCount + vCount).fill(-1);
  const hasPrev = new Uint8Array(hCount + vCount);
  const starts: number[] = [];

  for (let j = 0; j + 1 < rows; j++) {
    for (let i = 0; i + 1 < columns; i++) {
      const a = field[j * columns + i];
      const b = field[j * columns + i + 1];
      const c = field[(j + 1) * columns + i + 1];
      const d = field[(j + 1) * columns + i];
      if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c) || !Number.isFinite(d)) continue;
      const code = (a < level ? 1 : 0) | (b < level ? 2 : 0) | (c < level ? 4 : 0) | (d < level ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const centre = (a + b + c + d) / 4 < level ? 1 : 0;
      // The below-level side is the set side; saddles follow the mean of the four corners.
      for (const [from, to] of MARCHING_SEGMENTS[code * 2 + centre]) {
        const s = squareEdgeId(from, i, j, columns, hCount);
        const t = squareEdgeId(to, i, j, columns, hCount);
        next[s] = t;
        hasPrev[t] = 1;
        starts.push(s);
      }
    }
  }
  if (starts.length === 0) return [];

  const point = (id: number, buffer: Float64Array, n: number): void => {
    let x0: number;
    let y0: number;
    let va: number;
    let vb: number;
    let horizontal: boolean;
    if (id < hCount) {
      const i = id % (columns - 1);
      const j = (id - i) / (columns - 1);
      x0 = i;
      y0 = j;
      va = field[j * columns + i];
      vb = field[j * columns + i + 1];
      horizontal = true;
    } else {
      const k = id - hCount;
      const i = k % columns;
      const j = (k - i) / columns;
      x0 = i;
      y0 = j;
      va = field[j * columns + i];
      vb = field[(j + 1) * columns + i];
      horizontal = false;
    }
    const t = vb === va ? 0.5 : Math.min(1, Math.max(0, (level - va) / (vb - va)));
    const x = horizontal ? x0 + t : x0;
    const y = horizontal ? y0 : y0 + t;
    buffer[2 * n] = (x + 0.5) * CELL_SIZE;
    buffer[2 * n + 1] = (y + 0.5) * CELL_SIZE;
  };

  const visited = new Uint8Array(next.length);
  const raw: IsoLine[] = [];
  let buffer = new Float64Array(64);
  const trace = (start: number): void => {
    let n = 0;
    let id = start;
    let closed = false;
    while (id >= 0) {
      if (visited[id]) {
        closed = id === start;
        break;
      }
      visited[id] = 1;
      if (2 * n + 2 > buffer.length) {
        const grown = new Float64Array(buffer.length * 2);
        grown.set(buffer);
        buffer = grown;
      }
      point(id, buffer, n);
      n++;
      id = next[id];
    }
    if (closed ? n >= 3 : n >= 2) raw.push({ closed, points: buffer.slice(0, 2 * n) });
  };
  // Open lines start on the lattice border at an edge that no segment leads into.
  for (const start of starts) if (!visited[start] && !hasPrev[start]) trace(start);
  for (const start of starts) if (!visited[start]) trace(start);

  const out: IsoLine[] = [];
  for (const line of raw) {
    let points = line.points;
    for (let pass = 0; pass < COASTLINE_SMOOTHING_PASSES; pass++) points = chaikinPass(points, line.closed);
    if (insideFrame(points, width, height)) out.push({ closed: line.closed, points });
    else clipLine(points, line.closed, width, height, out);
  }
  return out;
}
