import { TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { createNoise2D } from './noise';
import { MAX_PATH_POINTS } from './paths';
import { WORLD_MOUNTAIN_MIN } from './world-relief';
import type { WorldRiverGrid } from './world-rivers';

export interface ShapedWorldRiverCourse {
  points: Point[];
  length: number;
  stations: Point[];
}

export function shapeWorldRiverCourse(
  seed: number,
  grid: WorldRiverGrid,
  route: readonly number[],
  end: Point,
): ShapedWorldRiverCourse | null {
  if (route.length < 2) return null;
  const centers = route.map((cell) => {
    const x = (cell % grid.columns) * grid.cellSize;
    const y = Math.floor(cell / grid.columns) * grid.cellSize;
    return {
      x: (x + Math.min(grid.width, x + grid.cellSize)) / 2,
      y: (y + Math.min(grid.height, y + grid.cellSize)) / 2,
    };
  });
  const distances = [0];
  for (let i = 1; i < centers.length; i++) {
    const a = centers[i - 1],
      b = centers[i];
    const dx = (route[i] % grid.columns) - (route[i - 1] % grid.columns);
    const dy =
      Math.floor(route[i] / grid.columns) -
      Math.floor(route[i - 1] / grid.columns);
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== 1) return null;
    if (grid.terrain[route[i - 1]] !== TerrainCode.Land) return null;
    if (
      dx &&
      dy &&
      (grid.terrain[route[i]] !== TerrainCode.Land ||
        grid.terrain[route[i - 1] + dx] !== TerrainCode.Land ||
        grid.terrain[route[i - 1] + dy * grid.columns] !== TerrainCode.Land)
    )
      return null;
    distances.push(distances[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const last = centers.length - 1;
  const wet = grid.terrain[route[last]] !== TerrainCode.Land;
  const fixed = (i: number) => i === 0 || i === last || (wet && i === last - 1);
  let stations = centers.map((p) => ({ ...p }));
  stations[last] = { ...end };
  if (!insideStation(grid, route[last], end, centers[last])) return null;
  for (let pass = 0; pass < 2; pass++) {
    stations = stations.map((p, i) =>
      fixed(i)
        ? p
        : constrain(grid, route[i], centers[i], {
            x: (stations[i - 1].x + 2 * p.x + stations[i + 1].x) / 4,
            y: (stations[i - 1].y + 2 * p.y + stations[i + 1].y) / 4,
          }),
    );
  }
  const noise = createNoise2D(seed);
  stations = stations.map((p, i) => {
    if (fixed(i)) return p;
    const a = centers[i - 1],
      b = centers[i + 1];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const normalLength = Math.hypot(dx, dy);
    if (!normalLength) return p;
    const progress = distances[i] / distances[last];
    const taper = Math.min(1, i / 3, (last - i) / 3);
    const mountain = grid.elevation[route[i]] >= WORLD_MOUNTAIN_MIN ? 0.35 : 1;
    const before = centers[Math.max(0, i - 2)],
      after = centers[Math.min(last, i + 2)];
    const ux = centers[i].x - before.x,
      uy = centers[i].y - before.y;
    const vx = after.x - centers[i].x,
      vy = after.y - centers[i].y;
    const straightness = Math.max(
      0,
      (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy)),
    );
    // Meanders must not undo the rounding of a constrained bend.
    const bendTaper = straightness * straightness * straightness * straightness;
    const amplitude =
      grid.cellSize * (0.1 + 0.28 * progress) * taper * mountain * bendTaper;
    const offset =
      amplitude *
      (2 * noise(distances[i] / (24 * grid.cellSize), route[0] / grid.columns) -
        1);
    return constrain(grid, route[i], centers[i], {
      x: p.x - (dy / normalLength) * offset,
      y: p.y + (dx / normalLength) * offset,
    });
  });
  for (const tolerance of [grid.cellSize / 32, grid.cellSize / 16]) {
    const knots = [0];
    const canonical = stations.map((p) => ({ ...p }));
    let start = 0;
    while (start < last) {
      let chosen = start + 1;
      // Bounded lookahead keeps long, unsimplifiable courses linear in route length.
      for (let stop = start + 2; stop <= Math.min(last, start + 64); stop++) {
        if (wet && stop === last && start < last - 1) break;
        let safe = true;
        for (let i = start + 1; i < stop; i++) {
          const t =
            (distances[i] - distances[start]) /
            (distances[stop] - distances[start]);
          const p = interpolate(stations[start], stations[stop], t);
          if (
            Math.hypot(p.x - stations[i].x, p.y - stations[i].y) > tolerance ||
            !insideStation(grid, route[i], p, centers[i])
          ) {
            safe = false;
            break;
          }
        }
        if (!safe) break;
        chosen = stop;
      }
      for (let i = start + 1; i < chosen; i++) {
        canonical[i] = interpolate(
          stations[start],
          stations[chosen],
          (distances[i] - distances[start]) /
            (distances[chosen] - distances[start]),
        );
      }
      knots.push(chosen);
      start = chosen;
    }
    if (knots.length <= MAX_PATH_POINTS) {
      return {
        points: knots.map((i) => canonical[i]),
        stations: canonical,
        length: distances[last],
      };
    }
  }
  return null;
}

function interpolate(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function insideStation(
  grid: WorldRiverGrid,
  cell: number,
  p: Point,
  center: Point,
): boolean {
  const x = (cell % grid.columns) * grid.cellSize;
  const y = Math.floor(cell / grid.columns) * grid.cellSize;
  return (
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    p.x > x &&
    p.x < Math.min(grid.width, x + grid.cellSize) &&
    p.y > y &&
    p.y < Math.min(grid.height, y + grid.cellSize) &&
    Math.hypot(p.x - center.x, p.y - center.y) <= 0.45 * grid.cellSize
  );
}

function constrain(
  grid: WorldRiverGrid,
  cell: number,
  center: Point,
  p: Point,
): Point {
  const x = (cell % grid.columns) * grid.cellSize;
  const y = Math.floor(cell / grid.columns) * grid.cellSize;
  const margin = grid.cellSize * 1e-6;
  const bounded = {
    x: Math.max(
      x + margin,
      Math.min(Math.min(grid.width, x + grid.cellSize) - margin, p.x),
    ),
    y: Math.max(
      y + margin,
      Math.min(Math.min(grid.height, y + grid.cellSize) - margin, p.y),
    ),
  };
  const distance = Math.hypot(bounded.x - center.x, bounded.y - center.y);
  const scale =
    distance > 0.45 * grid.cellSize ? (0.45 * grid.cellSize) / distance : 1;
  return {
    x: center.x + (bounded.x - center.x) * scale,
    y: center.y + (bounded.y - center.y) * scale,
  };
}
