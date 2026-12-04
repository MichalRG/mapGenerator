import { distanceToSegment, type Point } from './coordinates';
import { TerrainCode } from './catalog';
import {
  findRiverShorelineCrossing,
  riverMouthCell,
  type RiverMouthTerrain,
} from './river-mouth';
import {
  PATH_HANDLE_RADIUS_PX,
  PATH_HIT_TOLERANCE_PX,
  RIVER_SOURCE_WIDTH_RATIO,
  type PlacedPath,
} from './paths';

/**
 * Curve geometry for paths: uniform Catmull-Rom through the control points, as cubic Bezier
 * segments, plus sampling and hit-testing. Pure TypeScript: no DOM, Angular or Konva.
 */

export interface CubicSegment {
  from: Point;
  c1: Point;
  c2: Point;
  to: Point;
}

/** Same-winding polygon components, filled together with the nonzero rule. */
export interface RiverBand {
  readonly outer: readonly (readonly Point[])[];
  readonly water: readonly (readonly Point[])[];
}

/** Builds the distance-tapered footprint without changing the saved centreline. */
export function buildRiverBand(path: PlacedPath): RiverBand | null {
  const samples = riverBandSamples(path);
  return samples ? bandFromSamples(samples.points, samples.radii) : null;
}

export interface RiverMouthBand {
  readonly body: RiverBand;
  readonly terminal: RiverBand;
  readonly centreline: readonly Point[];
  readonly start: Point;
  readonly end: Point;
}

export interface RiverEstuaryBand {
  readonly outer: readonly (readonly Point[])[];
  readonly water: readonly (readonly Point[])[];
  readonly receiving: typeof TerrainCode.Sea | typeof TerrainCode.Water;
  readonly fade?: {
    readonly rings: readonly (readonly Point[])[];
    readonly start: Point;
    readonly end: Point;
  };
  readonly cover: readonly {
    readonly rings: readonly (readonly Point[])[];
    readonly alpha: number;
    readonly progress?: number;
  }[];
}

/** Uses the existing taper and a bounded local grid fit; saved hit geometry is unchanged. */
export function buildRiverEstuaryBand(
  path: PlacedPath,
  terrain: RiverMouthTerrain,
): RiverEstuaryBand | null {
  if (path.width < 2) return null;
  const samples = riverBandSamples(path);
  if (!samples) return null;
  const crossing = findRiverShorelineCrossing(terrain, samples.points);
  if (!crossing) return null;
  const { points, radii, along } = samples;
  const index = crossing.segmentIndex;
  const cut =
    along[index] + (along[index + 1] - along[index]) * crossing.fraction;
  const total = along[along.length - 1];
  const startIndex = insertRiverSample(
    samples,
    Math.max(0, cut - Math.min(path.width, terrain.cellSize * 2)),
  );
  const shoreIndex = insertRiverSample(samples, cut);
  const endIndex = insertRiverSample(
    samples,
    Math.min(total, cut + path.width),
  );
  const start = points[shoreIndex],
    end = points[endIndex];
  const approach = points[startIndex];
  const normal = segmentNormal(points[shoreIndex - 1], start);
  const direction = { x: normal.y, y: -normal.x };
  const shoreNormal = localShoreNormal(
    terrain,
    start,
    direction,
    crossing.face,
  );
  const radius = radii[shoreIndex] * 1.18;
  const bank = Math.min(1, radius * 0.24);
  const offset = (point: Point, r: number): Point => ({
    x: point.x + normal.x * r,
    y: point.y + normal.y * r,
  });
  const join = (r: number): Point => {
    const point = offset(start, r);
    const denominator =
      direction.x * shoreNormal.x + direction.y * shoreNormal.y;
    const distance =
      -(
        (point.x - start.x) * shoreNormal.x +
        (point.y - start.y) * shoreNormal.y
      ) / denominator;
    return {
      x: point.x + direction.x * distance,
      y: point.y + direction.y * distance,
    };
  };
  const section = (r: number, beginningRadius: number): Point[] => [
    offset(approach, beginningRadius),
    offset(approach, -beginningRadius),
    join(-r),
    join(r),
  ];
  const body = bandFromSamples(
    points.slice(0, startIndex + 1),
    radii.slice(0, startIndex + 1),
  );
  const outer = [...body.outer, section(radius, radii[startIndex])];
  const water = [
    ...body.water,
    section(
      radius - bank,
      radii[startIndex] - Math.min(1, radii[startIndex] * 0.24),
    ),
  ];
  const left = join(radius - bank),
    right = join(-radius + bank);
  const mid = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  const halfOpening = Math.hypot(left.x - mid.x, left.y - mid.y);
  const cap = Math.hypot(join(radius).x - left.x, join(radius).y - left.y) / 2;
  // A short rounded cover hides the 1.5-unit coast stroke, including its roughened local edge.
  const cover: RiverEstuaryBand['cover'][number][] = [];
  for (let layer = 8; layer >= 1; layer--) {
    const reach = 0.75 + (terrain.cellSize * 0.25 * layer) / 8;
    const ring: Point[] = [];
    for (let k = 0; k < 24; k++) {
      const angle = (Math.PI * 2 * k) / 24;
      const side = Math.sin(angle);
      const centre = side > 0 ? left : right;
      // Cover the full opening; round into only the inner half of each bank.
      const span = 1 + (cap * Math.abs(side)) / halfOpening;
      ring.push({
        x:
          mid.x +
          (centre.x - mid.x) * span +
          shoreNormal.x * reach * Math.cos(angle),
        y:
          mid.y +
          (centre.y - mid.y) * span +
          shoreNormal.y * reach * Math.cos(angle),
      });
    }
    // Cover winding must agree with the river's quadrilaterals.
    if (normal.x * direction.y - normal.y * direction.x < 0) ring.reverse();
    cover.push({ rings: [ring], alpha: layer === 1 ? 1 : 0.12 });
  }
  let fade: RiverEstuaryBand['fade'];
  if (
    endIndex > shoreIndex &&
    Math.hypot(end.x - start.x, end.y - start.y) > 1e-10
  ) {
    // The outer reach feathers to the actual underlay without transparent gradient stops.
    const length = along[endIndex] - cut;
    const wetPoint = (progress: number, side: number): Point => {
      const distance = cut + length * progress;
      let i = shoreIndex;
      while (along[i + 1] < distance) i++;
      const t = (distance - along[i]) / (along[i + 1] - along[i]);
      const endpoint = join(
        side * (radius - bank) * Math.sqrt(1 - progress * progress),
      );
      return {
        x:
          points[i].x +
          (points[i + 1].x - points[i].x) * t +
          endpoint.x -
          start.x,
        y:
          points[i].y +
          (points[i + 1].y - points[i].y) * t +
          endpoint.y -
          start.y,
      };
    };
    const ring = [left, right];
    for (const side of [-1, 1])
      for (let k = side < 0 ? 1 : 0; k <= 12; k++) {
        ring.push(
          wetPoint(side < 0 ? (0.9 * k) / 12 : 0.9 * (1 - k / 12), side),
        );
      }
    for (let k = 0; k < 16; k++) {
      const a = 0.9 + (0.1 * k) / 16,
        b = 0.9 + (0.1 * (k + 1)) / 16;
      const progress = (a + b) / 2;
      const centre = wetPoint(progress, 0);
      const dx = end.x - start.x,
        dy = end.y - start.y;
      cover.push({
        rings: [
          [wetPoint(a, 1), wetPoint(a, -1), wetPoint(b, -1), wetPoint(b, 1)],
        ],
        alpha: 0.02 * ((1 - progress) / 0.1) ** 2,
        progress: Math.max(
          0,
          Math.min(
            1,
            ((centre.x - start.x) * dx + (centre.y - start.y) * dy) /
              (dx * dx + dy * dy),
          ),
        ),
      });
    }
    fade = { rings: [ring], start, end };
  }
  return { outer, water, receiving: crossing.receiving, fade, cover };
}

function insertRiverSample(
  samples: { points: Point[]; radii: number[]; along: number[] },
  distance: number,
): number {
  const { points, radii, along } = samples;
  let i = 0;
  while (along[i] < distance) i++;
  if (along[i] === distance) return i;
  const t = (distance - along[i - 1]) / (along[i] - along[i - 1]);
  points.splice(i, 0, {
    x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
    y: points[i - 1].y + (points[i].y - points[i - 1].y) * t,
  });
  radii.splice(i, 0, radii[i - 1] + (radii[i] - radii[i - 1]) * t);
  along.splice(i, 0, distance);
  return i;
}

/** At most 196 terrain reads, independent of map area and saved tail length. */
function localShoreNormal(
  terrain: RiverMouthTerrain,
  point: Point,
  direction: Point,
  face: 'x' | 'y',
): Point {
  let x = 0,
    y = 0;
  const size = terrain.cellSize;
  const col = Math.floor(point.x / size),
    row = Math.floor(point.y / size);
  for (let r = row - 3; r <= row + 3; r++) {
    for (let c = col - 3; c <= col + 3; c++) {
      const p = { x: (c + 0.5) * size, y: (r + 0.5) * size };
      const cell = riverMouthCell(terrain, p);
      if (cell < 0) continue;
      const land = terrain.terrain[cell] === TerrainCode.Land ? 1 : 0;
      const weight = 1 / (1 + Math.hypot(p.x - point.x, p.y - point.y) / size);
      const east = riverMouthCell(terrain, { x: p.x + size, y: p.y });
      const south = riverMouthCell(terrain, { x: p.x, y: p.y + size });
      if (east >= 0)
        x +=
          (land - (terrain.terrain[east] === TerrainCode.Land ? 1 : 0)) *
          weight;
      if (south >= 0)
        y +=
          (land - (terrain.terrain[south] === TerrainCode.Land ? 1 : 0)) *
          weight;
    }
  }
  const length = Math.hypot(x, y);
  if (length > 0 && (x * direction.x + y * direction.y) / length > 0.25)
    return { x: x / length, y: y / length };
  const fallback =
    face === 'x'
      ? { x: Math.sign(direction.x), y: 0 }
      : { x: 0, y: Math.sign(direction.y) };
  return fallback.x * direction.x + fallback.y * direction.y >= 0.25
    ? fallback
    : direction;
}

export function buildRiverMouthBand(
  path: PlacedPath,
  reach: number,
): RiverMouthBand | null {
  const samples = riverBandSamples(path);
  if (!samples || !Number.isFinite(reach) || reach <= 0) return null;
  const { points, radii, along } = samples;
  const waterRadii = radii.map((r) => r - Math.min(1, r * 0.24));
  const total = along[along.length - 1];
  const cut = Math.max(0, total - reach);
  let index = 0;
  while (along[index] < cut) index++;
  if (along[index] !== cut) {
    const t = (cut - along[index - 1]) / (along[index] - along[index - 1]);
    points.splice(index, 0, {
      x: points[index - 1].x + (points[index].x - points[index - 1].x) * t,
      y: points[index - 1].y + (points[index].y - points[index - 1].y) * t,
    });
    radii.splice(
      index,
      0,
      radii[index - 1] + (radii[index] - radii[index - 1]) * t,
    );
    waterRadii.splice(
      index,
      0,
      waterRadii[index - 1] + (waterRadii[index] - waterRadii[index - 1]) * t,
    );
    along.splice(index, 0, cut);
  }
  const terminalPoints = points.slice(index);
  const terminalRadii = radii.slice(index);
  const previous =
    index > 0 ? segmentNormal(points[index - 1], points[index]) : undefined;
  const terminal = bandFromSamples(
    terminalPoints,
    terminalRadii,
    previous,
    terminalRadii.map((r, i) => {
      const progress = (along[index + i] - cut) / (total - cut);
      return waterRadii[index + i] + (r - waterRadii[index + i]) * progress;
    }),
  );
  const end = points[points.length - 1];
  let start = points[index];
  if (start.x === end.x && start.y === end.y) {
    const approach = points[points.length - 2];
    const length = Math.hypot(end.x - approach.x, end.y - approach.y);
    start = {
      x: end.x - ((end.x - approach.x) / length) * (total - cut),
      y: end.y - ((end.y - approach.y) / length) * (total - cut),
    };
  }
  return {
    body: bandFromSamples(
      points.slice(0, index + 1),
      radii.slice(0, index + 1),
      undefined,
      waterRadii.slice(0, index + 1),
    ),
    terminal,
    centreline: terminalPoints,
    start,
    end,
  };
}

function riverBandSamples(
  path: PlacedPath,
): { points: Point[]; radii: number[]; along: number[] } | null {
  const controls = compactConsecutivePoints(path.points);
  const samples = compactConsecutivePoints(
    path.geometry === 'linear' ? controls : samplePath(controls),
  );
  if (samples.length < 2) return null;
  const distances = [0];
  for (let i = 1; i < samples.length; i++) {
    distances.push(
      distances[i - 1] +
        Math.hypot(
          samples[i].x - samples[i - 1].x,
          samples[i].y - samples[i - 1].y,
        ),
    );
  }
  const total = distances[distances.length - 1];
  const points = [samples[0]];
  const along = [0];
  let knot = 1;
  for (let i = 1; i < samples.length; i++) {
    while (knot < 16 && (total * knot) / 16 < distances[i]) {
      const distance = (total * knot++) / 16;
      if (distance <= distances[i - 1]) continue;
      const t =
        (distance - distances[i - 1]) / (distances[i] - distances[i - 1]);
      const point = {
        x: samples[i - 1].x + (samples[i].x - samples[i - 1].x) * t,
        y: samples[i - 1].y + (samples[i].y - samples[i - 1].y) * t,
      };
      const previous = points[points.length - 1];
      // Subdivision can round onto an endpoint on sub-pixel reaches.
      if (
        (point.x === previous.x && point.y === previous.y) ||
        (point.x === samples[i].x && point.y === samples[i].y)
      )
        continue;
      points.push(point);
      along.push(distance);
    }
    points.push(samples[i]);
    along.push(distances[i]);
  }
  const radii = along.map(
    (distance) =>
      (path.width *
        (1 - (1 - RIVER_SOURCE_WIDTH_RATIO) * (1 - distance / total) ** 2)) /
      2,
  );
  return { points, radii, along };
}

function segmentNormal(a: Point, b: Point): Point {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
}

function bandFromSamples(
  points: readonly Point[],
  radii: readonly number[],
  previous?: Point,
  waterRadii = radii.map((r) => r - Math.min(1, r * 0.24)),
): RiverBand {
  const normals = points.slice(1).map((b, i) => segmentNormal(points[i], b));
  return {
    outer: riverFootprint(points, normals, radii, previous),
    water: riverFootprint(points, normals, waterRadii, previous),
  };
}

export const PATH_SAMPLES_PER_SEGMENT = 16;

export function compactConsecutivePoints(points: readonly Point[]): Point[] {
  return points.filter(
    (p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y,
  );
}

export function samplePlacedPath(path: PlacedPath): Point[] {
  const points = compactConsecutivePoints(path.points);
  return path.geometry === 'linear'
    ? points.map((p) => ({ ...p }))
    : samplePath(points);
}

/** Bounded cubic flattening for narrow styled strokes and their centreline hits. */
export function sampleStyledPath(path: PlacedPath): Point[] {
  const points = compactConsecutivePoints(path.points);
  if (path.geometry === 'linear' || points.length < 2) return points;
  const samples = [points[0]];
  const flatten = (s: CubicSegment, depth: number): void => {
    if (
      depth === 10 ||
      Math.max(
        distanceToSegment(s.c1, s.from, s.to),
        distanceToSegment(s.c2, s.from, s.to),
      ) <= 0.02
    ) {
      samples.push(s.to);
      return;
    }
    const midpoint = (a: Point, b: Point): Point => ({
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    });
    const a = midpoint(s.from, s.c1),
      b = midpoint(s.c1, s.c2),
      c = midpoint(s.c2, s.to);
    const d = midpoint(a, b),
      e = midpoint(b, c),
      middle = midpoint(d, e);
    flatten({ from: s.from, c1: a, c2: d, to: middle }, depth + 1);
    flatten({ from: middle, c1: e, c2: c, to: s.to }, depth + 1);
  };
  for (const segment of pathSegments(points)) flatten(segment, 0);
  return compactConsecutivePoints(samples);
}

/** One Bezier segment per pair of consecutive points; the end points are duplicated. */
export function pathSegments(points: readonly Point[]): CubicSegment[] {
  const n = points.length;
  const segments: CubicSegment[] = [];
  if (n < 2) return segments;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(n - 1, i + 2)];
    segments.push({
      from: { x: p1.x, y: p1.y },
      c1: { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
      c2: { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
      to: { x: p2.x, y: p2.y },
    });
  }
  return segments;
}

/**
 * Points along the curve: the first point, then samplesPerSegment points per segment, the last of
 * which is exactly the segment's end. Control point i is at index i * samplesPerSegment.
 */
export function samplePath(
  points: readonly Point[],
  samplesPerSegment = PATH_SAMPLES_PER_SEGMENT,
): Point[] {
  if (points.length === 0) return [];
  const s = Number.isFinite(samplesPerSegment)
    ? Math.max(1, Math.floor(samplesPerSegment))
    : PATH_SAMPLES_PER_SEGMENT;
  const samples: Point[] = [{ x: points[0].x, y: points[0].y }];
  for (const seg of pathSegments(points)) {
    for (let k = 1; k < s; k++) {
      const t = k / s;
      const u = 1 - t;
      const a = u * u * u;
      const b = 3 * u * u * t;
      const c = 3 * u * t * t;
      const d = t * t * t;
      samples.push({
        x: a * seg.from.x + b * seg.c1.x + c * seg.c2.x + d * seg.to.x,
        y: a * seg.from.y + b * seg.c1.y + c * seg.c2.y + d * seg.to.y,
      });
    }
    samples.push({ x: seg.to.x, y: seg.to.y });
  }
  return samples;
}

/** Minimum distance from p to the polyline through samplePath(points). */
export function distanceToPath(points: readonly Point[], p: Point): number {
  const samples = samplePath(points);
  if (samples.length === 0) return Infinity;
  if (samples.length === 1)
    return Math.hypot(p.x - samples[0].x, p.y - samples[0].y);
  let best = Infinity;
  for (let k = 0; k < samples.length - 1; k++) {
    best = Math.min(best, distanceToSegment(p, samples[k], samples[k + 1]));
  }
  return best;
}

function validQuery(point: Point, viewScale: number): boolean {
  return (
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    Number.isFinite(viewScale) &&
    viewScale > 0
  );
}

/**
 * The topmost path within its visible footprint plus PATH_HIT_TOLERANCE_PX screen pixels, or -1.
 */
export function hitTestPath(
  paths: readonly PlacedPath[],
  point: Point,
  viewScale: number,
): number {
  if (!validQuery(point, viewScale)) return -1;
  const tolerance = PATH_HIT_TOLERANCE_PX / viewScale;
  for (let i = paths.length - 1; i >= 0; i--) {
    const path = paths[i];
    if (path.kind === 'river') {
      const band = buildRiverBand(path);
      if (
        band
          ? band.outer.some((ring) => hitsRing(ring, point, tolerance))
          : path.points.length > 0 &&
            Math.hypot(
              point.x - path.points[0].x,
              point.y - path.points[0].y,
            ) <= tolerance
      )
        return i;
      continue;
    }
    if (path.kind === 'cliff') {
      if (hitsCliff(path, point, tolerance)) return i;
      continue;
    }
    const samples =
      path.lineStyle || viewScale > 1
        ? sampleStyledPath(path)
        : samplePlacedPath(path);
    if (
      samples.length === 1 &&
      Math.hypot(point.x - samples[0].x, point.y - samples[0].y) <=
        path.width / 2 + tolerance
    )
      return i;
    for (let j = 1; j < samples.length; j++) {
      if (
        distanceToSegment(point, samples[j - 1], samples[j]) <=
        path.width / 2 + tolerance
      )
        return i;
    }
  }
  return -1;
}

/** The control point nearest to `point` within PATH_HANDLE_RADIUS_PX screen pixels, or -1; ties go to the later handle. */
export function hitTestHandle(
  points: readonly Point[],
  point: Point,
  viewScale: number,
): number {
  if (!validQuery(point, viewScale)) return -1;
  const radius = PATH_HANDLE_RADIUS_PX / viewScale;
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < points.length; i++) {
    const d = Math.hypot(points[i].x - point.x, points[i].y - point.y);
    if (d <= radius && d <= bestDistance) {
      best = i;
      bestDistance = d;
    }
  }
  return best;
}

function riverFootprint(
  points: readonly Point[],
  normals: readonly Point[],
  radii: readonly number[],
  previousNormal?: Point,
): Point[][] {
  const rings: Point[][] = [];
  const offset = (p: Point, n: Point, r: number): Point => ({
    x: p.x + n.x * r,
    y: p.y + n.y * r,
  });
  for (let i = 0; i < normals.length; i++) {
    const n = normals[i],
      a = points[i],
      b = points[i + 1];
    rings.push([
      offset(a, n, radii[i]),
      offset(a, n, -radii[i]),
      offset(b, n, -radii[i + 1]),
      offset(b, n, radii[i + 1]),
    ]);
    const previous = i === 0 ? previousNormal : normals[i - 1];
    if (!previous) continue;
    const turn = Math.atan2(
      previous.x * n.y - previous.y * n.x,
      previous.x * n.x + previous.y * n.y,
    );
    if (turn === 0) continue;
    // Only the outside of a turn needs a sector; the inside quadrilaterals already overlap.
    const side = turn > 0 ? -1 : 1;
    const steps = Math.ceil(Math.abs(turn) / (Math.PI / 8));
    const angle = Math.atan2(previous.y * side, previous.x * side);
    const sector = [a, offset(a, previous, radii[i] * side)];
    for (let k = 1; k < steps; k++) {
      const theta = angle + (turn * k) / steps;
      sector.push({
        x: a.x + Math.cos(theta) * radii[i],
        y: a.y + Math.sin(theta) * radii[i],
      });
    }
    sector.push(offset(a, n, radii[i] * side));
    if (turn < 0) sector.reverse();
    rings.push(sector);
  }
  return rings;
}

/** A cliff's footprint: the band from its edge to the foot of its face on the drop side. */
function hitsCliff(path: PlacedPath, point: Point, tolerance: number): boolean {
  const width = Number.isFinite(path.width) ? Math.max(1, path.width) : 1;
  const samples = sampleStyledPath(path);
  if (samples.length === 1) {
    return Math.hypot(point.x - samples[0].x, point.y - samples[0].y) <= width / 2 + tolerance;
  }
  if (samples.length < 2) return false;
  const side = path.cliffSide === 'left' ? -1 : 1;
  // The face spans from about 0.35 × width behind the centreline (edge jitter) to 1.65 × width ahead
  // (jitter plus a face up to 1.3 × width deep); test the band around its middle, 0.65 × width ahead.
  const half = width * 0.65;
  const centre = samples.map((p, i) => {
    let a = samples[Math.max(0, i - 1)];
    let b = samples[Math.min(samples.length - 1, i + 1)];
    // A path doubling back gives a zero central difference; fall back to the adjacent segment,
    // which is never zero-length because the samples are compacted.
    if (a.x === b.x && a.y === b.y) [a, b] = i > 0 ? [samples[i - 1], p] : [p, samples[i + 1]];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    return {
      x: p.x - ((b.y - a.y) / length) * half * side,
      y: p.y + ((b.x - a.x) / length) * half * side,
    };
  });
  const reach = width + tolerance;
  for (let j = 1; j < centre.length; j++) {
    if (distanceToSegment(point, centre[j - 1], centre[j]) <= reach) return true;
  }
  return false;
}

function hitsRing(
  ring: readonly Point[],
  point: Point,
  tolerance: number,
): boolean {
  let inside = false;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    if (distanceToSegment(point, a, b) <= tolerance) return true;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}
