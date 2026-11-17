/**
 * Marching-squares, smoothing and frame-clipping helpers shared by the coastline (coastline.ts) and
 * the ripple isolines (distance-field.ts), so both trace, smooth and clip their lines the same way.
 * Pure TypeScript: no DOM, Angular, Konva, Path2D or Image, no module-level mutable state and no
 * recursion. Points are interleaved x0, y0, x1, y1, …; a closed line does not repeat its first point.
 */

// Square edges and corners in a unit square: the midpoints of the edges, and the corners.
export const EDGE_TOP = 0;
export const EDGE_RIGHT = 1;
export const EDGE_BOTTOM = 2;
export const EDGE_LEFT = 3;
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

/** Oriented segments [fromEdge, toEdge] of one marching-squares case. */
export type MarchingSegments = readonly (readonly [number, number])[];

/**
 * The marching-squares segment table, indexed by `code * 2 + centreSet`, where `code` has the corner
 * bits TL 1, TR 2, BR 4, BL 8 of the set corners and `centreSet` (0 or 1) tells whether the square's
 * centre counts as set, which only matters for the two saddles. With the centre set the set diagonal
 * is joined and the two unset corners are cut off; otherwise the unset diagonal is joined. Every
 * segment is oriented with the set side on its right (y pointing down), so segments link into
 * consistently oriented lines.
 */
export const MARCHING_SEGMENTS: readonly MarchingSegments[] = buildMarchingSegments();

function buildMarchingSegments(): MarchingSegments[] {
  const table: MarchingSegments[] = [];
  for (let c = 0; c < 16; c++) {
    const set = (corner: number): boolean => (c & (1 << corner)) !== 0;
    const tl = set(0);
    const tr = set(1);
    const br = set(2);
    const bl = set(3);
    for (let centre = 0; centre < 2; centre++) {
      const pairs: [number, number, number][] = []; // [edgeA, edgeB, cornerToTest]
      if (tl && br && !tr && !bl) {
        if (centre) pairs.push([EDGE_TOP, EDGE_RIGHT, 1], [EDGE_LEFT, EDGE_BOTTOM, 3]);
        else pairs.push([EDGE_TOP, EDGE_LEFT, 0], [EDGE_RIGHT, EDGE_BOTTOM, 2]);
      } else if (tr && bl && !tl && !br) {
        if (centre) pairs.push([EDGE_TOP, EDGE_LEFT, 0], [EDGE_RIGHT, EDGE_BOTTOM, 2]);
        else pairs.push([EDGE_TOP, EDGE_RIGHT, 1], [EDGE_LEFT, EDGE_BOTTOM, 3]);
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
        // The set side must be on the right: cross > 0 for a set corner, < 0 for an unset corner.
        const setOnRight = set(corner) ? cross > 0 : cross < 0;
        segments.push(setOnRight ? [a, b] : [b, a]);
      }
      table.push(segments);
    }
  }
  return table;
}

/**
 * The id of an edge of lattice square (i, j) on a lattice with `nodesPerRow` nodes per row:
 * horizontal edges (between nodes (i, j) and (i + 1, j)) come first, numbered j * (nodesPerRow - 1) + i,
 * then vertical edges (between (i, j) and (i, j + 1)), numbered horizontalCount + j * nodesPerRow + i.
 */
export function squareEdgeId(edge: number, i: number, j: number, nodesPerRow: number, horizontalCount: number): number {
  switch (edge) {
    case EDGE_TOP:
      return j * (nodesPerRow - 1) + i;
    case EDGE_BOTTOM:
      return (j + 1) * (nodesPerRow - 1) + i;
    case EDGE_LEFT:
      return horizontalCount + j * nodesPerRow + i;
    default:
      return horizontalCount + j * nodesPerRow + i + 1;
  }
}

export function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/**
 * One Chaikin pass: the points at 1/4 and 3/4 of every edge. A closed line wraps; an open line keeps
 * its two endpoints (and lines of fewer than 3 points are returned unchanged).
 */
export function chaikinPass(points: Float64Array, closed: boolean): Float64Array {
  const n = points.length / 2;
  if (closed) {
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
  if (n < 3) return points;
  const out = new Float64Array(4 * (n - 1));
  out[0] = points[0];
  out[1] = points[1];
  let o = 2;
  for (let i = 0; i + 1 < n; i++) {
    const ax = points[2 * i];
    const ay = points[2 * i + 1];
    const bx = points[2 * i + 2];
    const by = points[2 * i + 3];
    if (i > 0) {
      out[o++] = 0.75 * ax + 0.25 * bx;
      out[o++] = 0.75 * ay + 0.25 * by;
    }
    if (i + 2 < n) {
      out[o++] = 0.25 * ax + 0.75 * bx;
      out[o++] = 0.25 * ay + 0.75 * by;
    }
  }
  out[o++] = points[2 * n - 2];
  out[o++] = points[2 * n - 1];
  return out.slice(0, o);
}

/** True when every point lies inside [0, width] x [0, height]. */
export function insideFrame(points: Float64Array, width: number, height: number): boolean {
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

/** Frame sides: 0 left, 1 right, 2 top, 3 bottom; -1 means the endpoint was not clipped. */
export type FrameSide = -1 | 0 | 1 | 2 | 3;

/** The part of one segment inside the frame, with exact crossing points on the frame. */
export interface ClippedSegment {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly startSide: FrameSide;
  readonly endSide: FrameSide;
}

/**
 * Liang-Barsky clip of the segment (x0, y0)-(x1, y1) to [0, width] x [0, height]; null when nothing
 * of it is inside. A clipped endpoint is clamped into the frame and snapped exactly onto the frame
 * side that cut it; an unclipped endpoint is returned unchanged.
 */
export function clipSegment(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  height: number,
): ClippedSegment | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  let side0: FrameSide = -1;
  let side1: FrameSide = -1;
  const checks: [number, number, FrameSide][] = [
    [-dx, x0, 0],
    [dx, width - x0, 1],
    [-dy, y0, 2],
    [dy, height - y0, 3],
  ];
  for (const [p, q, side] of checks) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return null;
      if (r > t0) {
        t0 = r;
        side0 = side;
      }
    } else {
      if (r < t0) return null;
      if (r < t1) {
        t1 = r;
        side1 = side;
      }
    }
  }
  if (t0 >= t1) return null;
  let ax = x0;
  let ay = y0;
  let bx = x1;
  let by = y1;
  if (side0 !== -1) {
    ax = snapX(side0, clamp(x0 + t0 * dx, width), width);
    ay = snapY(side0, clamp(y0 + t0 * dy, height), height);
  }
  if (side1 !== -1) {
    bx = snapX(side1, clamp(x0 + t1 * dx, width), width);
    by = snapY(side1, clamp(y0 + t1 * dy, height), height);
  }
  return { ax, ay, bx, by, startSide: side0, endSide: side1 };
}

function snapX(side: FrameSide, x: number, width: number): number {
  return side === 0 ? 0 : side === 1 ? width : x;
}

function snapY(side: FrameSide, y: number, height: number): number {
  return side === 2 ? 0 : side === 3 ? height : y;
}
