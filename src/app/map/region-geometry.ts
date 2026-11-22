import { distanceToSegment, type Point } from './coordinates';
import type { CubicSegment } from './path-geometry';
import { MAX_REGION_POINTS, MIN_REGION_POINTS, type PlacedRegion } from './regions';

export interface RegionOutline {
  segments: CubicSegment[];
  samples: Point[];
  bounds: { left: number; top: number; right: number; bottom: number };
  rings?: Point[][];
}

export function buildPlacedRegionOutline(region: PlacedRegion): RegionOutline {
  if (!region.ringStarts) return buildRegionOutline(region.points);
  const rings = region.ringStarts.map((start, i) =>
    region.points.slice(start, region.ringStarts![i + 1] ?? region.points.length).map((p) => ({ ...p })));
  const segments: CubicSegment[] = [];
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const from = ring[i], to = ring[(i + 1) % ring.length];
    segments.push({ from, to, c1: from, c2: to });
  }
  return { segments, samples: rings.flat(), rings, bounds: {
    left: Math.min(...region.points.map((p) => p.x)), top: Math.min(...region.points.map((p) => p.y)),
    right: Math.max(...region.points.map((p) => p.x)), bottom: Math.max(...region.points.map((p) => p.y)),
  } };
}

export function buildRegionOutline(points: readonly Point[]): RegionOutline {
  const { segments, samples, bounds } = buildOutline(points, 0.2);
  return { segments, samples, bounds };
}

function buildOutline(points: readonly Point[], precision: number): RegionOutline & { sampleError: number } {
  if (points.length < MIN_REGION_POINTS || points.length > MAX_REGION_POINTS ||
      points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) {
    throw new RangeError('Invalid region control points');
  }
  const segments: CubicSegment[] = [];
  const samples: Point[] = [];
  let sampleError = 0;
  const n = points.length;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i + n - 1) % n], p1 = points[i];
    const p2 = points[(i + 1) % n], p3 = points[(i + 2) % n];
    const seg = {
      from: { ...p1 }, to: { ...p2 },
      c1: { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 },
      c2: { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 },
    };
    segments.push(seg);
    for (const p of [seg.from, seg.c1, seg.c2, seg.to]) {
      left = Math.min(left, p.x); top = Math.min(top, p.y);
      right = Math.max(right, p.x); bottom = Math.max(bottom, p.y);
    }
    sampleError = Math.max(sampleError, subdivide(seg, samples, 0, precision));
  }
  samples.push({ ...points[0] });
  return { segments, samples, bounds: { left, top, right, bottom }, sampleError };
}

export function hitTestRegion(
  regions: readonly PlacedRegion[],
  point: Point,
  viewScale: number,
  boundsFor?: (points: readonly Point[]) => RegionOutline['bounds'],
): number {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(viewScale) || viewScale <= 0) return -1;
  const tolerance = 6 / viewScale + 1;
  for (let i = regions.length - 1; i >= 0; i--) {
    if (regions[i].ringStarts) {
      const outline = buildPlacedRegionOutline(regions[i]);
      let inside = false;
      for (const ring of outline.rings!) for (let j = 0; j < ring.length; j++) {
        const a = ring[j], b = ring[(j + 1) % ring.length];
        if (distanceToSegment(point, a, b) <= tolerance) return i;
        if ((a.y > point.y) !== (b.y > point.y) &&
            point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
      }
      if (inside) return i;
      continue;
    }
    const cachedBounds = boundsFor?.(regions[i].points);
    if (cachedBounds && (point.x < cachedBounds.left - tolerance || point.x > cachedBounds.right + tolerance ||
        point.y < cachedBounds.top - tolerance || point.y > cachedBounds.bottom + tolerance)) continue;
    const outline = buildOutline(regions[i].points, 0.2 / Math.max(1, viewScale));
    const b = outline.bounds;
    if (point.x < b.left - tolerance || point.x > b.right + tolerance ||
        point.y < b.top - tolerance || point.y > b.bottom + tolerance) continue;
    let inside = false;
    for (let j = 0; j < outline.samples.length - 1; j++) {
      const a = outline.samples[j], b = outline.samples[j + 1];
      // Cubics lie within the control hull; include the chord approximation's error bound.
      if (distanceToSegment(point, a, b) <= tolerance + outline.sampleError) return i;
      if ((a.y > point.y) !== (b.y > point.y) &&
          point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    if (inside) return i;
  }
  return -1;
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function subdivide(seg: CubicSegment, samples: Point[], depth: number, precision: number): number {
  const error = Math.max(distanceToSegment(seg.c1, seg.from, seg.to), distanceToSegment(seg.c2, seg.from, seg.to));
  if (depth === 8 || error <= precision) {
    samples.push(seg.from);
    return error;
  }
  const a = midpoint(seg.from, seg.c1), b = midpoint(seg.c1, seg.c2), c = midpoint(seg.c2, seg.to);
  const d = midpoint(a, b), e = midpoint(b, c), m = midpoint(d, e);
  return Math.max(
    subdivide({ from: seg.from, c1: a, c2: d, to: m }, samples, depth + 1, precision),
    subdivide({ from: m, c1: e, c2: c, to: seg.to }, samples, depth + 1, precision),
  );
}
