import type { Point } from './coordinates';
import { PATH_HANDLE_RADIUS_PX, PATH_HIT_TOLERANCE_PX, type PlacedPath } from './paths';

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

export const PATH_SAMPLES_PER_SEGMENT = 16;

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
export function samplePath(points: readonly Point[], samplesPerSegment = PATH_SAMPLES_PER_SEGMENT): Point[] {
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

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const dot = (p.x - a.x) * dx + (p.y - a.y) * dy;
  if (dot <= 0) return Math.hypot(p.x - a.x, p.y - a.y);
  if (dot >= len2) return Math.hypot(p.x - b.x, p.y - b.y);
  // The perpendicular distance from the cross product stays exact for axis-aligned segments.
  return Math.abs(dx * (p.y - a.y) - dy * (p.x - a.x)) / Math.sqrt(len2);
}

/** Minimum distance from p to the polyline through samplePath(points). */
export function distanceToPath(points: readonly Point[], p: Point): number {
  const samples = samplePath(points);
  if (samples.length === 0) return Infinity;
  if (samples.length === 1) return Math.hypot(p.x - samples[0].x, p.y - samples[0].y);
  let best = Infinity;
  for (let k = 0; k < samples.length - 1; k++) {
    best = Math.min(best, distanceToSegment(p, samples[k], samples[k + 1]));
  }
  return best;
}

function validQuery(point: Point, viewScale: number): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(viewScale) && viewScale > 0;
}

/**
 * The topmost (highest-index) path within its full width / 2 plus PATH_HIT_TOLERANCE_PX screen
 * pixels of `point`, or -1.
 */
export function hitTestPath(paths: readonly PlacedPath[], point: Point, viewScale: number): number {
  if (!validQuery(point, viewScale)) return -1;
  const tolerance = PATH_HIT_TOLERANCE_PX / viewScale;
  for (let i = paths.length - 1; i >= 0; i--) {
    const path = paths[i];
    if (distanceToPath(path.points, point) <= path.width / 2 + tolerance) return i;
  }
  return -1;
}

/** The control point nearest to `point` within PATH_HANDLE_RADIUS_PX screen pixels, or -1; ties go to the later handle. */
export function hitTestHandle(points: readonly Point[], point: Point, viewScale: number): number {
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
