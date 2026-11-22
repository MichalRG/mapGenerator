import { distanceToSegment, type Point } from '../../map/coordinates';
import { buildPlacedRegionOutline, type RegionOutline } from '../../map/region-geometry';
import type { PlacedRegion } from '../../map/regions';

export class PlaceContainment {
  private readonly geometry = new WeakMap<readonly Point[], { outline: RegionOutline; area?: number }>();

  regionAt(regions: readonly PlacedRegion[], point: Point): PlacedRegion | undefined {
    let winner: PlacedRegion | undefined;
    for (const region of regions) {
      const geometry = this.forRegion(region);
      if (!contains(geometry.outline, point)) continue;
      if (!winner) {
        winner = region;
        continue;
      }
      const area = this.area(region), winnerArea = this.area(winner);
      // Equivalent outlines can accumulate different rounding errors when reversed.
      const tolerance = 1e-12 * Math.max(1, area, winnerArea);
      if (area <= winnerArea + tolerance) winner = region;
    }
    return winner;
  }

  private forRegion(region: PlacedRegion): { outline: RegionOutline; area?: number } {
    let geometry = this.geometry.get(region.points);
    if (!geometry) {
      geometry = { outline: buildPlacedRegionOutline(region) };
      this.geometry.set(region.points, geometry);
    }
    return geometry;
  }

  private area(region: PlacedRegion): number {
    const geometry = this.forRegion(region);
    return geometry.area ??= evenOddArea(geometry.outline.samples, geometry.outline.rings);
  }
}

function contains(outline: RegionOutline, point: Point): boolean {
  const b = outline.bounds;
  if (point.x < b.left || point.x > b.right || point.y < b.top || point.y > b.bottom) return false;
  let inside = false;
  const rings = outline.rings ?? [outline.samples];
  for (const ring of rings) for (let i = 0; i < ring.length - (outline.rings ? 0 : 1); i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    if (distanceToSegment(point, a, b) <= 1e-8) return true;
    if ((a.y > point.y) !== (b.y > point.y) &&
        point.x < a.x + (b.x - a.x) * (point.y - a.y) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}

function evenOddArea(points: readonly Point[], rings?: Point[][]): number {
  const bands = new Set(points.map((point) => point.y));
  const edges = rings ? rings.flatMap((ring) => ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length] }))) :
    points.slice(0, -1).map((a, i) => ({ a, b: points[i + 1] }));
  // Crossing heights split bands where the scanline intersection order changes.
  for (let i = 0; i < edges.length; i++) {
    const { a, b } = edges[i];
    const dx = b.x - a.x, dy = b.y - a.y;
    for (let j = i + 1; j < edges.length; j++) {
      const { a: c, b: d } = edges[j];
      const ex = d.x - c.x, ey = d.y - c.y;
      const determinant = dx * ey - dy * ex;
      if (determinant === 0) continue;
      const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / determinant;
      const u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / determinant;
      if (t > 0 && t < 1 && u > 0 && u < 1) bands.add(a.y + t * dy);
    }
  }
  const heights = [...bands].sort((a, b) => a - b);
  let area = 0;
  for (let i = 1; i < heights.length; i++) {
    const y = (heights[i - 1] + heights[i]) / 2;
    const intersections: number[] = [];
    for (const { a, b } of edges) {
      if ((a.y > y) !== (b.y > y)) intersections.push(a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y));
    }
    intersections.sort((a, b) => a - b);
    let width = 0;
    for (let j = 0; j + 1 < intersections.length; j += 2) width += intersections[j + 1] - intersections[j];
    area += width * (heights[i] - heights[i - 1]);
  }
  return area;
}
