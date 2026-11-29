import type { Point } from './coordinates';
import { isLandSegment, type LandSegmentGrid } from './land-segment';
import { MAX_PATH_POINTS } from './paths';
import { hash2 } from './prng';

export function shapeWorldRoadCourse(
  grid: LandSegmentGrid,
  route: readonly Point[],
  cost: (cell: number) => number,
  seed = 0,
): Point[][] {
  const points = finalizeWorldRoadCourse(grid, route, cost, seed);
  const spans: Point[][] = [];
  for (let start = 0; start < points.length - 1; start += MAX_PATH_POINTS - 1)
    spans.push(points.slice(start, start + MAX_PATH_POINTS));
  return spans;
}

export function finalizeWorldRoadCourse(
  grid: LandSegmentGrid,
  route: readonly Point[],
  cost: (cell: number) => number,
  seed: number,
): Point[] {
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
  const shorter = Math.min(grid.width, grid.height);
  const distances = [0];
  for (let i = 1; i < compact.length; i++)
    distances.push(distances[i - 1] + distance(compact[i - 1], compact[i]));
  const total = distances.at(-1)!;
  if (!total) return [];
  const cycles = Math.max(1, Math.ceil(total / (shorter * 0.1)));
  const wavelength = total / cycles;
  const count = Math.max(
    2,
    Math.ceil(total / Math.min(grid.cellSize * 2, wavelength / 12)),
  );
  const samples: Point[] = [],
    ceilings: number[] = [];
  let segment = 1;
  for (let i = 0; i <= count; i++) {
    const d = (total * i) / count;
    while (segment < compact.length - 1 && distances[segment] < d) segment++;
    const a = compact[segment - 1],
      b = compact[segment];
    const t =
      (d - distances[segment - 1]) /
      (distances[segment] - distances[segment - 1]);
    samples.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    ceilings.push(Math.max(cost(at(a)), cost(at(b))) + 1e-6);
  }
  samples[0] = { ...route[0] };
  samples[count] = { ...route.at(-1)! };
  let best = compact;
  let bestScore = roadShapeScore(best, shorter);
  for (let attempt = 0; attempt < 6; attempt++) {
    const phase = (hash2(seed, attempt, 71) / 4294967296) * Math.PI * 2;
    const amplitude = wavelength * (0.12 + 0.01 * (attempt % 3));
    const shaped = samples.map((p) => ({ ...p }));
    for (let i = 1; i < count; i++) {
      const a = samples[i - 1],
        b = samples[i + 1];
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const normal = Math.hypot(dx, dy);
      if (!normal) continue;
      const offset =
        amplitude *
        (Math.sin(phase + (i / count) * cycles * Math.PI * 2) -
          Math.sin(phase));
      const ceiling = Math.max(ceilings[i - 1], ceilings[i], ceilings[i + 1]);
      for (const scale of [1, 0.5, 0.25, 0]) {
        const q = {
          x: samples[i].x - (dy / normal) * offset * scale,
          y: samples[i].y + (dx / normal) * offset * scale,
        };
        if (
          isLandSegment(
            grid,
            shaped[i - 1],
            q,
            (cell) => cost(cell) <= ceiling,
          ) &&
          isLandSegment(
            grid,
            q,
            samples[i + 1],
            (cell) => cost(cell) <= ceiling,
          )
        ) {
          shaped[i] = q;
          break;
        }
      }
    }
    if (shaped.slice(1).some((p, i) => !isLandSegment(grid, shaped[i], p)))
      continue;
    const score = roadShapeScore(shaped, shorter);
    if (score < bestScore) {
      best = shaped;
      bestScore = score;
    }
    if (score === 0) return shaped;
  }
  return best;
}

export function roadShapeScore(
  points: readonly Point[],
  shorter: number,
): number {
  if (points.length < 2) return Infinity;
  let run = 0,
    longest = 0,
    length = 0,
    previous = NaN;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const heading = Math.atan2(b.y - a.y, b.x - a.x);
    if (
      Number.isFinite(previous) &&
      Math.abs(
        Math.atan2(Math.sin(heading - previous), Math.cos(heading - previous)),
      ) >=
        Math.PI / 36
    )
      run = 0;
    const d = distance(a, b);
    run += d;
    length += d;
    longest = Math.max(longest, run);
    previous = heading;
  }
  const chord = distance(points[0], points.at(-1)!);
  return (
    Math.max(0, longest - shorter * 0.05) +
    (chord > shorter * 0.1 ? Math.max(0, chord * 1.05 - length) : 0)
  );
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}
