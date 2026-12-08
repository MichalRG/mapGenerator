import { TerrainCode } from './catalog';
import type { Point } from './coordinates';
import type { Rivers } from './generation-options';
import { MAX_PATH_POINTS, type GeneratedRiver } from './paths';
import { hash2 } from './prng';
import { buildWorldDrainage, type WorldDrainageGrid } from './world-drainage';
import {
  shapeWorldRiverCourse,
  type ShapedWorldRiverCourse,
} from './world-river-course';
import { WorldRiverIndex } from './world-river-index';
import { WorldRiverLandIndex } from './world-river-land-index';
import { WORLD_MOUNTAIN_MIN } from './world-relief';

export interface WorldRiverGrid extends WorldDrainageGrid {
  readonly width: number;
  readonly height: number;
  readonly cellSize: number;
  readonly wetness: Uint16Array;
  readonly temperature: Uint16Array;
  /** Grid indices of carved mountain passes. An empty list still allows highland sources. */
  readonly mountainPassCells?: readonly number[];
}

export interface WorldRiverNetwork {
  paths: GeneratedRiver[];
  riverCells?: Uint8Array;
}

export function buildWorldRivers(
  seed: number,
  grid: WorldRiverGrid,
  options: { rivers: Rivers; arid: boolean; preferLakeInlets?: boolean },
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
  const shorter = Math.min(grid.width, grid.height);
  const clearance = Math.max(0.03 * shorter, 6 * grid.cellSize);
  const drainage = buildWorldDrainage(grid, seed);
  const outlets = new Int32Array(terrain.length).fill(-2);
  const distances = new Float64Array(terrain.length);
  for (let i = 0; i < terrain.length; i++)
    if (terrain[i] !== TerrainCode.Land) outlets[i] = i;
  const trail: number[] = [];
  for (let i = 0; i < terrain.length; i++) {
    if (outlets[i] !== -2) continue;
    let cell = i;
    trail.length = 0;
    while (cell >= 0 && outlets[cell] === -2) {
      trail.push(cell);
      cell = drainage[cell];
    }
    const outlet = cell < 0 ? -1 : outlets[cell];
    while (trail.length) {
      const current = trail.pop()!;
      outlets[current] = outlet;
      const next = drainage[current];
      if (next >= 0) {
        const dx = (next % columns) - (current % columns);
        const dy = Math.floor(next / columns) - Math.floor(current / columns);
        distances[current] =
          distances[next] + Math.hypot(dx, dy) * grid.cellSize;
      }
    }
  }
  const block = Math.max(8, Math.ceil(Math.max(columns, rows) / 128));
  const blocksX = Math.ceil(columns / block);
  const shortlist = new Int32Array(blocksX * Math.ceil(rows / block)).fill(-1);
  const scores = new Float64Array(shortlist.length).fill(-Infinity);
  const lakeShortlist = options.preferLakeInlets ? new Int32Array(shortlist.length).fill(-1) : null;
  const lakeScores = options.preferLakeInlets ? new Float64Array(shortlist.length).fill(-Infinity) : null;
  const uplandShortlist = grid.mountainPassCells ? new Int32Array(shortlist.length).fill(-1) : null;
  const uplandScores = grid.mountainPassCells ? new Float64Array(shortlist.length).fill(-Infinity) : null;
  const passVicinity = new Set<number>();
  const passRadius = Math.max(3, Math.min(12, Math.round(shorter / grid.cellSize * 0.024)));
  for (const cell of grid.mountainPassCells ?? []) {
    const col = cell % columns, row = Math.floor(cell / columns);
    for (let dy = -passRadius; dy <= passRadius; dy++) {
      for (let dx = -passRadius; dx <= passRadius; dx++) {
        const x = col + dx, y = row + dy;
        if (x >= 0 && x < columns && y >= 0 && y < rows && dx * dx + dy * dy <= passRadius ** 2) {
          passVicinity.add(y * columns + x);
        }
      }
    }
  }
  const isHighland = (cell: number) => passVicinity.has(cell) || elevation[cell] >= WORLD_MOUNTAIN_MIN;
  for (let i = 0; i < terrain.length; i++) {
    if (
      terrain[i] !== TerrainCode.Land ||
      outlets[i] < 0 ||
      distances[i] < 0.04 * shorter
    )
      continue;
    const c = i % columns,
      r = Math.floor(i / columns);
    const slot = Math.floor(r / block) * blocksX + Math.floor(c / block);
    const score =
      elevation[i] / 64 +
      grid.wetness[i] * 2 +
      (1023 - grid.temperature[i]) +
      (elevation[i] > minimum ? 500 : 0) +
      Math.min(
        clearance,
        c * grid.cellSize,
        (columns - 1 - c) * grid.cellSize,
      ) +
      hash2(seed, c, r) / 4294967296;
    if (score > scores[slot]) {
      scores[slot] = score;
      shortlist[slot] = i;
    }
    if (uplandShortlist && uplandScores && isHighland(i) && distances[i] >= 0.08 * shorter) {
      const sourceScore = score + elevation[i] / 24 + (passVicinity.has(i) ? 6000 : 0);
      if (sourceScore > uplandScores[slot]) {
        uplandScores[slot] = sourceScore;
        uplandShortlist[slot] = i;
      }
    }
    if (lakeShortlist && lakeScores && terrain[outlets[i]] === TerrainCode.Water &&
        distances[i] >= 0.08 * shorter) {
      // Keep mountain-fed routes in the running even if a nearby wetter source drains to sea.
      const lakeScore = score + elevation[i] / 24 +
        (elevation[i] >= WORLD_MOUNTAIN_MIN ? 4000 : 0);
      if (lakeScore > lakeScores[slot]) {
        lakeScores[slot] = lakeScore;
        lakeShortlist[slot] = i;
      }
    }
  }
  const candidates = Array.from(shortlist, (cell, slot) => ({
    cell,
    score: scores[slot],
  }))
    .filter(({ cell }) => cell >= 0)
    .sort((a, b) => b.score - a.score || a.cell - b.cell);
  if (!candidates.length) return { paths: [] };
  const target =
    options.rivers === 'few' ? 3 : options.rivers === 'some' ? 6 : 10;
  const minimumSystems =
    options.rivers === 'few' ? 2 : options.rivers === 'some' ? 4 : 8;
  const owner = new Int32Array(terrain.length).fill(-1);
  const station = new Int32Array(terrain.length).fill(-1);
  const sources = new Set<number>();
  let index = new WorldRiverIndex(clearance);
  const reaches: {
    course: ShapedWorldRiverCourse;
    receiver: number;
    heads: number;
    root: number;
    tributaries: number;
  }[] = [];
  const landIndex = new WorldRiverLandIndex(grid);
  const mouths = new Set<number>();
  const mouthFits = (cell: number) => {
    const p = center(grid, outlets[cell]);
    for (const outlet of mouths) {
      const q = center(grid, outlet);
      if (Math.hypot(p.x - q.x, p.y - q.y) < clearance) return false;
    }
    return true;
  };
  const admit = (cell: number, tributary: boolean): boolean => {
    if (owner[cell] >= 0 || drainage[cell] < 0) return false;
    if (!tributary && !mouthFits(cell)) return false;
    const source = center(grid, cell);
    if (index.conflicts([source, source], null)) return false;
    const route = [cell];
    let current = cell;
    while (
      terrain[current] === TerrainCode.Land &&
      (!tributary || owner[current] < 0) &&
      drainage[current] >= 0
    ) {
      current = drainage[current];
      route.push(current);
    }
    if (route.length < 3 || sources.has(current)) return false;
    const receiver = tributary ? owner[current] : -1;
    if (tributary && receiver < 0) return false;
    if (terrain[current] === TerrainCode.Land && receiver < 0) return false;
    const root = receiver < 0 ? reaches.length : reaches[receiver].root;
    if (receiver >= 0) {
      const main = reaches[root];
      const cap = main.course.finalLength >= 0.5 * shorter ? 4 : 3;
      if (main.tributaries >= cap) return false;
    }
    const receiving = receiver >= 0 ? reaches[receiver].course : null;
    const end = receiving
      ? receiving.stations[station[current]]
      : center(grid, current);
    const junction = receiving ? { receiver, point: end } : null;
    const course = shapeWorldRiverCourse(
      seed,
      grid,
      route,
      end,
      tributary ? (points) => !index.conflicts(points, junction) : undefined,
      landIndex,
    );
    if (!course || index.conflicts(course.points, junction)) return false;
    const split = receiving ? junctionSplit(receiving.points, end) : -1;
    if (receiving && split >= 0 && receiving.points.length >= MAX_PATH_POINTS)
      return false;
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
      root,
      tributaries: 0,
    });
    if (receiver >= 0) reaches[root].tributaries++;
    else mouths.add(current);
    for (let p = receiver; p >= 0; p = reaches[p].receiver) reaches[p].heads++;
    return true;
  };
  const lakeInlets = lakeShortlist && lakeScores
    ? Array.from(lakeShortlist, (cell, slot) => ({ cell, score: lakeScores[slot] }))
        .filter(({ cell }) => cell >= 0)
        .sort((a, b) => b.score - a.score || a.cell - b.cell)
    : [];
  const uplands = uplandShortlist && uplandScores
    ? Array.from(uplandShortlist, (cell, slot) => ({ cell, score: uplandScores[slot] })).filter(({ cell }) => cell >= 0)
    : [];
  const selectFrom = (pool: typeof candidates, limit: number, reverse = false, favorPasses = false) => {
    const remaining = pool.slice();
    while (remaining.length && mouths.size < limit) {
      let best = 0,
        bestScore = -Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const candidate = remaining[i];
        if (!mouthFits(candidate.cell)) continue;
        const mouth = center(grid, outlets[candidate.cell]);
        let separation = shorter;
        for (const outlet of mouths) {
          const other = center(grid, outlet);
          separation = Math.min(
            separation,
            Math.hypot(mouth.x - other.x, mouth.y - other.y),
          );
        }
        const score =
          (reverse ? -candidate.score : candidate.score) +
          (favorPasses && passVicinity.has(candidate.cell) ? shorter * 100 : 0) +
          Math.min(shorter, separation) * 100;
        if (score > bestScore) {
          best = i;
          bestScore = score;
        }
      }
      if (bestScore === -Infinity) break;
      const candidate = remaining.splice(best, 1)[0];
      admit(candidate.cell, false);
    }
  };
  // Keep the lake inlets, favor passes and highlands for most main rivers, then use any viable
  // downhill source to fill the remaining budget. Mouth spacing still applies to every route.
  const selectMains = (reverse: boolean) => {
    const lakeBudget = Math.max(1, Math.floor(target / 3));
    for (const { cell } of lakeInlets) {
      if (mouths.size >= lakeBudget) break;
      admit(cell, false);
    }
    const highlandCount = Array.from(sources).filter(isHighland).length;
    const uplandBudget = Math.max(0, Math.ceil(target * 2 / 3) - highlandCount);
    selectFrom(uplands, Math.min(target, mouths.size + uplandBudget), false, true);
    selectFrom(candidates, target, reverse);
  };
  selectMains(false);
  if (
    mouths.size < minimumSystems &&
    new Set(candidates.map(({ cell }) => outlets[cell])).size > mouths.size
  ) {
    const original = reaches.map((reach) => {
      const p = reach.course.points[0];
      return (
        Math.floor(p.y / grid.cellSize) * columns +
        Math.floor(p.x / grid.cellSize)
      );
    });
    const reset = () => {
      owner.fill(-1);
      station.fill(-1);
      sources.clear();
      mouths.clear();
      reaches.length = 0;
      index = new WorldRiverIndex(clearance);
    };
    reset();
    selectMains(true);
    if (mouths.size < original.length) {
      reset();
      for (const cell of original) admit(cell, false);
    }
  }
  if (mouths.size < minimumSystems) {
    // The block winners are preferences, not a proof of insufficient terrain.
    for (
      let cell = 0;
      cell < terrain.length && mouths.size < minimumSystems;
      cell++
    ) {
      if (
        outlets[cell] < 0 ||
        !mouthFits(cell) ||
        distances[cell] < 0.08 * shorter
      )
        continue;
      admit(cell, false);
    }
  }
  for (const { cell } of candidates) admit(cell, true);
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
