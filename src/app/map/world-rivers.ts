import { TerrainCode } from './catalog';
import type { Rivers } from './generation-options';
import { MAX_PATH_POINTS, MAX_PATHS, type GeneratedRiver } from './paths';
import { hash2 } from './prng';
import { buildWorldDrainage, type WorldDrainageGrid } from './world-drainage';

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
  const drainage = buildWorldDrainage(grid);
  const density =
    options.rivers === 'few' ? 1 : options.rivers === 'some' ? 2 : 4;
  const target = Math.min(
    MAX_PATHS,
    Math.max(1, Math.ceil((land / 3000) * density * (options.arid ? 0.45 : 1))),
  );
  const owner = new Int32Array(terrain.length).fill(-1);
  const sources = new Set<number>();
  const reaches: {
    cells: number[];
    pins: Set<number>;
    receiver: number;
    heads: number;
    length: number;
  }[] = [];
  let work = 0;
  const workLimit = terrain.length * 8;
  for (const { cell } of candidates) {
    if (reaches.length >= target || work >= workLimit) break;
    if (owner[cell] >= 0 || drainage[cell] < 0) continue;
    if (
      Array.from(sources).some(
        (other) =>
          Math.hypot(
            (other % columns) - (cell % columns),
            Math.floor(other / columns) - Math.floor(cell / columns),
          ) < block,
      )
    )
      continue;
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
    const pins = new Set([cell, current]);
    const points = simplify(grid, route, pins);
    if (points.length > MAX_PATH_POINTS) continue;
    if (receiver >= 0) {
      const receiving = reaches[receiver];
      const updatedPins = new Set(receiving.pins).add(current);
      if (simplify(grid, receiving.cells, updatedPins).length > MAX_PATH_POINTS)
        continue;
      receiving.pins.add(current);
    }
    const id = reaches.length;
    for (let n = 0; n < route.length - 1; n++) owner[route[n]] = id;
    sources.add(cell);
    reaches.push({
      cells: route,
      pins,
      receiver,
      heads: 1,
      length: (route.length - 1) * grid.cellSize,
    });
    for (let p = receiver; p >= 0; p = reaches[p].receiver) reaches[p].heads++;
  }
  if (!reaches.length) return { paths: [] };
  const riverCells = new Uint8Array(terrain.length);
  const paths = reaches.map((reach): GeneratedRiver => {
    for (const cell of reach.cells) riverCells[cell] = 1;
    return {
      kind: 'river',
      geometry: 'linear',
      width: Math.min(
        32,
        2 + reach.length / 400 + Math.sqrt(reach.heads - 1) * 1.5,
      ),
      points: simplify(grid, reach.cells, reach.pins),
    };
  });
  return { paths, riverCells };
}

// Only collinear runs are collapsed: the saved centreline traverses exactly the routed cells.
function simplify(
  grid: WorldRiverGrid,
  cells: number[],
  pins: ReadonlySet<number>,
): { x: number; y: number }[] {
  const point = (i: number): { x: number; y: number } => {
    const x = (i % grid.columns) * grid.cellSize;
    const y = Math.floor(i / grid.columns) * grid.cellSize;
    return {
      x: (x + Math.min(grid.width, x + grid.cellSize)) / 2,
      y: (y + Math.min(grid.height, y + grid.cellSize)) / 2,
    };
  };
  const result = [point(cells[0])];
  for (let n = 1; n < cells.length - 1; n++) {
    const a = cells[n - 1],
      b = cells[n],
      c = cells[n + 1];
    if (pins.has(b) || b - a !== c - b) result.push(point(b));
  }
  result.push(point(cells[cells.length - 1]));
  return result;
}
