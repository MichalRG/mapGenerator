import { resolveCell, type Brush } from './brush';
import { TerrainCode } from './catalog';
import type { EditPatch } from './history';
import { isCellPaintAllowed, type TerrainLocks } from './layer-locks';
import type { MapProject } from './map-project';

export function prepareBucketFill(
  project: MapProject,
  seedIndex: number,
  brush: Brush,
  locks: TerrainLocks,
): EditPatch | null {
  const { terrain, biome, columns } = project;
  const cells = terrain.length;
  if (!Number.isInteger(seedIndex) || seedIndex < 0 || seedIndex >= cells)
    return null;
  const sourceTerrain = terrain[seedIndex];
  const sourceBiome = biome[seedIndex];
  // Wilds paint with the brush only; Bucket fill is not offered for them.
  if (brush.kind === 'wilds' || brush.kind === 'cracks') return null;
  if (brush.kind === 'biome' && sourceTerrain !== TerrainCode.Land) return null;
  const next = resolveCell(brush, sourceTerrain, sourceBiome);
  if (next.terrain === sourceTerrain && next.biome === sourceBiome) return null;
  if (!isCellPaintAllowed(brush, sourceTerrain, sourceBiome, locks))
    return null;

  const queue = new Uint32Array(cells);
  const visited = new Uint8Array(Math.ceil(cells / 8));
  let head = 0,
    tail = 0;
  let minCol = columns,
    maxCol = 0,
    minRow = project.rows,
    maxRow = 0;
  const visit = (index: number): void => {
    const byte = index >>> 3,
      bit = 1 << (index & 7);
    if (visited[byte] & bit) return;
    visited[byte] |= bit;
    if (
      terrain[index] !== sourceTerrain ||
      (brush.kind === 'biome' && biome[index] !== sourceBiome)
    )
      return;
    queue[tail++] = index;
  };
  visit(seedIndex);
  while (head < tail) {
    const index = queue[head++];
    const col = index % columns,
      row = Math.floor(index / columns);
    minCol = Math.min(minCol, col);
    maxCol = Math.max(maxCol, col);
    minRow = Math.min(minRow, row);
    maxRow = Math.max(maxRow, row);
    if (col > 0) visit(index - 1);
    if (col < columns - 1) visit(index + 1);
    if (index >= columns) visit(index - columns);
    if (index < cells - columns) visit(index + columns);
  }

  const indices = tail === cells ? queue : queue.slice(0, tail);
  const terrainBefore = new Uint8Array(tail);
  const biomeBefore = new Uint8Array(tail);
  for (let i = 0; i < tail; i++) {
    terrainBefore[i] = terrain[indices[i]];
    biomeBefore[i] = biome[indices[i]];
  }
  // Cells that stop being Land lose their Wilds in the same step.
  let wildsBefore: Uint8Array | null = null;
  const wilds = project.wilds;
  if (wilds && next.terrain !== TerrainCode.Land) {
    const values = new Uint8Array(tail);
    let any = false;
    for (let i = 0; i < tail; i++) {
      values[i] = wilds[indices[i]];
      if (values[i] !== 0) any = true;
    }
    if (any) wildsBefore = values;
  }
  const cracksBefore = project.cracks && next.terrain !== TerrainCode.Land
    ? Uint8Array.from(indices, i => project.cracks![i]) : undefined;
  return {
    ...(cracksBefore?.some(Boolean) ? { cracksBefore, cracksAfter: new Uint8Array(tail) } : {}),
    indices,
    terrainBefore,
    terrainAfter: new Uint8Array(tail).fill(next.terrain),
    biomeBefore,
    biomeAfter: new Uint8Array(tail).fill(next.biome),
    ...(wildsBefore ? { wildsBefore, wildsAfter: new Uint8Array(tail) } : {}),
    bounds: { minCol, minRow, maxCol, maxRow },
  };
}
