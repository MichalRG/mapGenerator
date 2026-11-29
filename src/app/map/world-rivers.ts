import { TerrainCode } from './catalog';
import type { Point } from './coordinates';
import type { Rivers } from './generation-options';
import { MAX_PATH_POINTS, MAX_PATHS, type GeneratedRiver } from './paths';
import { hash2 } from './prng';
import { buildWorldDrainage, type WorldDrainageGrid } from './world-drainage';
import {
  shapeWorldRiverCourse,
  type ShapedWorldRiverCourse,
} from './world-river-course';
import { WorldRiverIndex } from './world-river-index';

export interface WorldRiverGrid extends WorldDrainageGrid {
  readonly width: number;
  readonly height: number;
  readonly cellSize: number;
  readonly wetness: Uint16Array;
  readonly temperature: Uint16Array;
}

export interface WorldRiverNetwork {
  paths: GeneratedRiver[];
  riverCells?: Uint8Array;
}

export function buildWorldRivers(
  seed: number,
  grid: WorldRiverGrid,
  options: { rivers: Rivers; arid: boolean },
): WorldRiverNetwork {
  if (options.rivers === 'none') return { paths: [] };
  const { terrain, elevation, columns, rows } = grid;
  let land = 0,
    totalHeight = 0;
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] !== TerrainCode.Land) continue;
    land++;
    totalHeight += elevation[i];
  }
  if (!land) return { paths: [] };
  const minimum = Math.max(12000, totalHeight / land);
  const block = Math.max(8, Math.ceil(Math.max(columns, rows) / 128));
  const blocksX = Math.ceil(columns / block);
  const shortlist = new Int32Array(blocksX * Math.ceil(rows / block)).fill(-1);
  const scores = new Float64Array(shortlist.length).fill(-Infinity);
  for (let i = 0; i < terrain.length; i++) {
    if (
      terrain[i] !== TerrainCode.Land ||
      elevation[i] <= minimum ||
      grid.wetness[i] < 300
    )
      continue;
    const c = i % columns,
      r = Math.floor(i / columns);
    const slot = Math.floor(r / block) * blocksX + Math.floor(c / block);
    const score =
      elevation[i] / 64 +
      grid.wetness[i] * 2 +
      (1023 - grid.temperature[i]) +
      hash2(seed, c, r) / 4294967296;
    if (score > scores[slot]) {
      scores[slot] = score;
      shortlist[slot] = i;
    }
  }
  const candidates = Array.from(shortlist, (cell, slot) => ({
    cell,
    score: scores[slot],
  }))
    .filter(({ cell }) => cell >= 0)
    .sort((a, b) => b.score - a.score || a.cell - b.cell);
  if (!candidates.length) return { paths: [] };
  const drainage = buildWorldDrainage(grid, seed);
  const density =
    options.rivers === 'few' ? 1 : options.rivers === 'some' ? 2 : 4;
  const target = Math.min(
    MAX_PATHS,
    Math.max(1, Math.ceil((land / 3000) * density * (options.arid ? 0.45 : 1))),
  );
  const owner = new Int32Array(terrain.length).fill(-1);
  const station = new Int32Array(terrain.length).fill(-1);
  const sources = new Set<number>();
  const index = new WorldRiverIndex(grid.cellSize);
  const reaches: {
    course: ShapedWorldRiverCourse;
    receiver: number;
    heads: number;
  }[] = [];
  let work = 0;
  const workLimit = terrain.length * 8;
  for (const { cell } of candidates) {
    if (reaches.length >= target || work >= workLimit) break;
    if (owner[cell] >= 0 || drainage[cell] < 0) continue;
    const route = [cell];
    let current = cell;
    while (
      terrain[current] === TerrainCode.Land &&
      owner[current] < 0 &&
      drainage[current] >= 0 &&
      work++ < workLimit
    ) {
      current = drainage[current];
      route.push(current);
    }
    if (route.length < 3 || sources.has(current)) continue;
    const receiver = owner[current];
    if (terrain[current] === TerrainCode.Land && receiver < 0) continue;
    const receiving = receiver >= 0 ? reaches[receiver].course : null;
    const end = receiving
      ? receiving.stations[station[current]]
      : center(grid, current);
    const junction = receiving ? { receiver, point: end } : null;
    const course = shapeWorldRiverCourse(seed, grid, route, end);
    if (!course || index.conflicts(course.points, junction)) continue;
    const split = receiving ? junctionSplit(receiving.points, end) : -1;
    if (receiving && split >= 0 && receiving.points.length >= MAX_PATH_POINTS)
      continue;
    if (receiving && split >= 0) receiving.points.splice(split, 0, end);
    const id = reaches.length;
    for (let n = 0; n < route.length - 1; n++) {
      owner[route[n]] = id;
      station[route[n]] = n;
    }
    sources.add(cell);
    index.add(id, course.points, junction);
    reaches.push({
      course,
      receiver,
      heads: 1,
    });
    for (let p = receiver; p >= 0; p = reaches[p].receiver) reaches[p].heads++;
  }
  if (!reaches.length) return { paths: [] };
  const riverCells = new Uint8Array(terrain.length);
  const paths = reaches.map((reach): GeneratedRiver => {
    markCourse(grid, riverCells, reach.course.points);
    return {
      kind: 'river',
      geometry: 'linear',
      width: Math.min(
        32,
        2 + reach.course.length / 400 + Math.sqrt(reach.heads - 1) * 1.5,
      ),
      points: reach.course.points,
    };
  });
  return { paths, riverCells };
}

function center(grid: WorldRiverGrid, cell: number): Point {
  const x = (cell % grid.columns) * grid.cellSize;
  const y = Math.floor(cell / grid.columns) * grid.cellSize;
  return {
    x: (x + Math.min(grid.width, x + grid.cellSize)) / 2,
    y: (y + Math.min(grid.height, y + grid.cellSize)) / 2,
  };
}

function junctionSplit(points: readonly Point[], point: Point): number {
  if (points.some((p) => p.x === point.x && p.y === point.y)) return -1;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const t =
      ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
    if (
      t > 0 &&
      t < 1 &&
      Math.hypot(a.x + t * dx - point.x, a.y + t * dy - point.y) < 1e-7
    )
      return i;
  }
  throw new Error('Generated river junction is not on its receiving course');
}

function markCourse(
  grid: WorldRiverGrid,
  mask: Uint8Array,
  points: readonly Point[],
): void {
  const mark = (x: number, y: number) => {
    const c = Math.min(
      grid.columns - 1,
      Math.max(0, Math.floor(x / grid.cellSize)),
    );
    const r = Math.min(
      grid.rows - 1,
      Math.max(0, Math.floor(y / grid.cellSize)),
    );
    mask[r * grid.columns + c] = 1;
  };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const step = (v: number, delta: number) => {
      if (!delta) return Infinity;
      const cell = v / grid.cellSize;
      const edge = delta > 0 ? Math.floor(cell) + 1 : Math.ceil(cell) - 1;
      return (edge * grid.cellSize - v) / delta;
    };
    let tx = step(a.x, dx),
      ty = step(a.y, dy),
      t = 0;
    const sx = dx ? grid.cellSize / Math.abs(dx) : Infinity;
    const sy = dy ? grid.cellSize / Math.abs(dy) : Infinity;
    mark(a.x, a.y);
    while (t < 1) {
      const end = Math.min(1, tx, ty);
      if (end > t) mark(a.x + (dx * (t + end)) / 2, a.y + (dy * (t + end)) / 2);
      const x = a.x + dx * end,
        y = a.y + dy * end;
      mark(
        Math.abs(tx - end) <= 1e-12
          ? Math.round(x / grid.cellSize) * grid.cellSize
          : x,
        Math.abs(ty - end) <= 1e-12
          ? Math.round(y / grid.cellSize) * grid.cellSize
          : y,
      );
      t = end;
      if (tx <= end + 1e-12) tx += sx;
      if (ty <= end + 1e-12) ty += sy;
    }
  }
}
