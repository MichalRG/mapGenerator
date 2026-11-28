import { TerrainCode } from './catalog';

export interface WorldDrainageGrid {
  readonly columns: number;
  readonly rows: number;
  readonly terrain: Uint8Array;
  readonly elevation: Uint16Array;
}

export function buildWorldDrainage(grid: WorldDrainageGrid): Int32Array {
  const { columns, terrain, elevation } = grid;
  const cells = terrain.length;
  const downstream = new Int32Array(cells).fill(-1);
  const filled = new Uint16Array(cells);
  const visited = new Uint8Array(cells);
  const next = new Int32Array(cells).fill(-1);
  const heads = new Int32Array(65536).fill(-1);
  const tails = new Int32Array(65536).fill(-1);
  const neighbours = new Int32Array(4);
  const push = (i: number, height: number, parent: number): void => {
    visited[i] = 1;
    filled[i] = height;
    downstream[i] = parent;
    if (heads[height] < 0) heads[height] = i;
    else next[tails[height]] = i;
    tails[height] = i;
  };
  for (let i = 0; i < cells; i++) {
    if (terrain[i] !== TerrainCode.Land) continue;
    const count = adjacent(i, columns, cells, neighbours);
    for (let n = 0; n < count; n++) {
      const water = neighbours[n];
      if (terrain[water] === TerrainCode.Land) continue;
      push(i, elevation[i], water);
      break;
    }
  }
  for (let level = 0; level < heads.length; level++) {
    while (heads[level] >= 0) {
      const i = heads[level];
      heads[level] = next[i];
      if (heads[level] < 0) tails[level] = -1;
      const count = adjacent(i, columns, cells, neighbours);
      for (let n = 0; n < count; n++) {
        const j = neighbours[n];
        if (!visited[j] && terrain[j] === TerrainCode.Land)
          push(j, Math.max(level, elevation[j]), i);
      }
    }
  }
  // Strictly lower filled neighbours cannot cycle. Flats retain their earlier flood parent.
  for (let i = 0; i < cells; i++) {
    if (!visited[i]) continue;
    let lowest = elevation[i];
    const count = adjacent(i, columns, cells, neighbours);
    for (let n = 0; n < count; n++) {
      const j = neighbours[n];
      const water = terrain[j] !== TerrainCode.Land;
      if (
        (water || (visited[j] && filled[j] < filled[i])) &&
        elevation[j] < lowest
      ) {
        lowest = elevation[j];
        downstream[i] = j;
      }
    }
  }
  return downstream;
}

function adjacent(
  i: number,
  columns: number,
  cells: number,
  result: Int32Array,
): number {
  let count = 0;
  const c = i % columns;
  if (c > 0) result[count++] = i - 1;
  if (c + 1 < columns) result[count++] = i + 1;
  if (i >= columns) result[count++] = i - columns;
  if (i + columns < cells) result[count++] = i + columns;
  return count;
}
