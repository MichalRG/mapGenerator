import { distanceToSegment } from './coordinates';
import type { CubicSegment } from './path-geometry';
import { buildRegionOutline, hitTestRegion } from './region-geometry';
import type { PlacedRegion } from './regions';

interface Cl2BorderPoint {
  x: number;
  y: number;
}

function cubicPoint(segment: CubicSegment, t: number): Cl2BorderPoint {
  const u = 1 - t;
  const coordinate = (a: number, b: number, c: number, d: number): number =>
    u ** 3 * a + 3 * u ** 2 * t * b + 3 * u * t ** 2 * c + t ** 3 * d;
  return {
    x: coordinate(segment.from.x, segment.c1.x, segment.c2.x, segment.to.x),
    y: coordinate(segment.from.y, segment.c1.y, segment.c2.y, segment.to.y),
  };
}

function outsideBorder(segment: CubicSegment, t: number, screenGap: number, scale: number): Cl2BorderPoint {
  const u = 1 - t;
  const derivative = (a: number, b: number, c: number, d: number): number =>
    3 * u ** 2 * (b - a) + 6 * u * t * (c - b) + 3 * t ** 2 * (d - c);
  const dx = derivative(segment.from.x, segment.c1.x, segment.c2.x, segment.to.x);
  const dy = derivative(segment.from.y, segment.c1.y, segment.c2.y, segment.to.y);
  const length = Math.hypot(dx, dy);
  const point = cubicPoint(segment, t);
  const distance = 1 + screenGap / scale; // Region borders have a 2-map-unit stroke.
  return { x: point.x + distance * dy / length, y: point.y - distance * dx / length };
}

function insideCurve(segments: readonly CubicSegment[], point: Cl2BorderPoint): boolean {
  let inside = false;
  for (const segment of segments) {
    let a = segment.from;
    for (let i = 1; i <= 256; i++) {
      const b = cubicPoint(segment, i / 256);
      if ((a.y > point.y) !== (b.y > point.y) &&
          point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
      a = b;
    }
  }
  return inside;
}

describe('CL2 high-zoom region border picking', () => {
  it('CL2 picks a curved region border within screen tolerance at 1600% zoom', () => {
    const region: PlacedRegion = {
      kind: 'kingdom', color: 'gold', borderStyle: 'dashed',
      points: [{ x: 20, y: 20 }, { x: 100, y: 20 }, { x: 100, y: 100 }, { x: 20, y: 100 }],
    };
    const outline = buildRegionOutline(region.points);
    const closing = outline.segments[outline.segments.length - 1];
    const scale = 16;
    const near = outsideBorder(closing, 0.37, 4, scale);
    const far = outsideBorder(closing, 0.37, 8, scale);
    expect(insideCurve(outline.segments, near)).toBe(false);
    expect(insideCurve(outline.segments, far)).toBe(false);
    expect(distanceToSegment(near, closing.from, closing.to)).toBeGreaterThan(1 + 6 / scale);
    for (const vertex of region.points) {
      expect(Math.hypot(near.x - vertex.x, near.y - vertex.y)).toBeGreaterThan(1 + 6 / scale);
    }
    expect(hitTestRegion([region], near, scale)).toBe(0);
    expect(hitTestRegion([region], far, scale)).toBe(-1);
  });
});
