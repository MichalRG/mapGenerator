import type { Point } from './coordinates';
import { buildRegionOutline, hitTestRegion } from './region-geometry';
import { drawRegion, type RegionContext } from './region-render';
import type { PlacedRegion } from './regions';

function square(): PlacedRegion {
  return {
    kind: 'kingdom', color: 'violet', borderStyle: 'dashed',
    points: [{ x: 20, y: 20 }, { x: 100, y: 20 }, { x: 100, y: 100 }, { x: 20, y: 100 }],
  };
}

interface GeometryCubicCall {
  from: Point;
  c1: Point;
  c2: Point;
  to: Point;
}

describe('M2 closed region geometry', () => {
  it('M2 closes a smooth curve through every control point including the curved seam', () => {
    const region = square();
    const segments: GeometryCubicCall[] = [];
    let cursor: Point = { x: 0, y: 0 };
    const context = new Proxy({} as Record<string, unknown>, {
      get: (_target, key) => {
        if (key === 'moveTo') return (x: number, y: number): void => { cursor = { x, y }; };
        if (key === 'bezierCurveTo') return (x1: number, y1: number, x2: number, y2: number, x: number, y: number): void => {
          segments.push({ from: cursor, c1: { x: x1, y: y1 }, c2: { x: x2, y: y2 }, to: { x, y } });
          cursor = { x, y };
        };
        return (): void => undefined;
      },
      set: () => true,
    });
    drawRegion(context as unknown as RegionContext, region, buildRegionOutline(region.points), 'coloured');
    expect(segments.length).toBeGreaterThanOrEqual(region.points.length);
    for (const point of region.points) expect(segments.some((s) => s.from.x === point.x && s.from.y === point.y)).toBe(true);
    const seam = segments.findIndex((s) => s.to.x === region.points[0].x && s.to.y === region.points[0].y);
    expect(seam).toBeGreaterThanOrEqual(0);
    const last = segments[seam];
    const first = segments[(seam + 1) % segments.length];
    const incoming = { x: last.to.x - last.c2.x, y: last.to.y - last.c2.y };
    const outgoing = { x: first.c1.x - first.from.x, y: first.c1.y - first.from.y };
    expect(Math.hypot(incoming.x, incoming.y)).toBeGreaterThan(0);
    expect(incoming.x * outgoing.y - incoming.y * outgoing.x).toBeCloseTo(0, 8);
    expect(incoming.x * outgoing.x + incoming.y * outgoing.y).toBeGreaterThan(0);
    expect(region.points).toEqual(square().points);
  });

  it('M2 picks curved interiors and dashed closing borders with screen-space tolerance and topmost priority', () => {
    const region = square();
    const top = { ...square(), color: 'berry' } as PlacedRegion;
    expect(hitTestRegion([region, top], { x: 60, y: 60 }, 1)).toBe(1);
    // The cyclic square bows out 10 units at the middle of its closing side.
    expect(hitTestRegion([region], { x: 12, y: 60 }, 1)).toBe(0);
    expect(hitTestRegion([region], { x: 7, y: 60 }, 1)).toBe(0);
    expect(hitTestRegion([region], { x: 4, y: 60 }, 0.5)).toBe(0);
    expect(hitTestRegion([region], { x: 4, y: 60 }, 2)).toBe(-1);
    expect(hitTestRegion([region], { x: 160, y: 160 }, 1)).toBe(-1);
    expect(hitTestRegion([region], { x: NaN, y: 60 }, 1)).toBe(-1);
    expect(hitTestRegion([region], { x: 60, y: 60 }, 0)).toBe(-1);
  });
});
