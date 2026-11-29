import type { Point } from './coordinates';
import { isLandSegment, type LandSegmentGrid } from './land-segment';
import { MAX_PATH_POINTS } from './paths';

export function shapeWorldRoadCourse(
  grid: LandSegmentGrid,
  route: readonly Point[],
  cost: (cell: number) => number,
): Point[][] {
  if (route.length < 2) return [];
  let points = route.map(({ x, y }) => ({ x, y }));
  const at = (p: Point): number =>
    Math.floor(p.y / grid.cellSize) * grid.columns +
    Math.floor(p.x / grid.cellSize);
  for (let pass = 0; pass < 3; pass++) {
    const next = points.map((p) => ({ ...p }));
    for (let i = 1; i < points.length - 1; i++) {
      const a = next[i - 1],
        p = points[i],
        b = points[i + 1];
      const q = { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
      const ceiling = Math.max(cost(at(a)), cost(at(p)), cost(at(b))) + 1e-6;
      const accepts = (cell: number): boolean => cost(cell) <= ceiling;
      if (
        isLandSegment(grid, a, q, accepts) &&
        isLandSegment(grid, q, b, accepts)
      )
        next[i] = q;
    }
    points = next;
  }
  const compact = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = compact[compact.length - 1],
      p = points[i],
      b = points[i + 1];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const deviation = length
      ? Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / length
      : Infinity;
    const ceiling = Math.max(cost(at(a)), cost(at(p)), cost(at(b))) + 1e-6;
    if (
      deviation > grid.cellSize / 8 ||
      !isLandSegment(grid, a, b, (cell) => cost(cell) <= ceiling)
    )
      compact.push(p);
  }
  compact.push(points[points.length - 1]);
  const spans: Point[][] = [];
  for (let start = 0; start < compact.length - 1; start += MAX_PATH_POINTS - 1)
    spans.push(compact.slice(start, start + MAX_PATH_POINTS));
  return spans;
}
