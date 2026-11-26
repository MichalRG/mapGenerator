import { BiomeCode, TerrainCode } from './catalog';
import { CELL_SIZE, type MapProject } from './map-project';
import type { SymbolKind } from './symbols';

export function selectLandDecorationKind(
  biome: number,
  chance: number,
  variant: number,
): SymbolKind | null {
  switch (biome) {
    case BiomeCode.Snow:
      return chance < 0.75 ? (variant < 0.7 ? 'snowy-peak' : 'mountain') : null;
    case BiomeCode.Hills:
      return chance < 0.75 ? (variant < 0.7 ? 'hill' : 'mountain') : null;
    case BiomeCode.Rocks:
      if (chance >= 0.75) return null;
      return variant < 0.55
        ? 'mountain'
        : variant < 0.9
          ? 'mountain-trio'
          : 'mountain-range';
    case BiomeCode.Forest:
      if (chance >= 0.6) return null;
      if (variant < 0.3) return 'conifer';
      if (variant < 0.6) return 'deciduous';
      if (variant < 0.775) return 'conifer-group';
      return variant < 0.95 ? 'deciduous-group' : 'dead-tree';
    case BiomeCode.Swamp:
      return chance < 0.05 ? 'dead-tree' : null;
    case BiomeCode.Sand:
      return chance < 0.05 ? 'desert-bush' : null;
    default:
      return null;
  }
}

export function qualifiesForOasis(
  grid: Pick<
    MapProject,
    'width' | 'height' | 'columns' | 'rows' | 'terrain' | 'biome'
  >,
  column: number,
  row: number,
  sample: number,
  totalSquares: number,
): boolean {
  if (
    sample >= Math.min(0.005, 0.5 / totalSquares) ||
    column < 8 ||
    row < 8 ||
    (column + 9) * CELL_SIZE > grid.width ||
    (row + 9) * CELL_SIZE > grid.height
  )
    return false;
  for (let y = row - 8; y <= row + 8; y++) {
    for (let x = column - 8; x <= column + 8; x++) {
      const i = y * grid.columns + x;
      if (
        grid.terrain[i] !== TerrainCode.Land ||
        grid.biome[i] !== BiomeCode.Sand
      )
        return false;
    }
  }
  return true;
}

export function hasOpenSeaClearance(
  terrain: Uint8Array,
  columns: number,
  rows: number,
  col: number,
  row: number,
): boolean {
  if (
    col < 0 ||
    col >= columns ||
    row < 0 ||
    row >= rows ||
    terrain[row * columns + col] !== TerrainCode.Sea
  ) {
    return false;
  }
  const radius = 48 / CELL_SIZE;
  for (
    let y = Math.max(0, row - radius + 1);
    y <= Math.min(rows - 1, row + radius - 1);
    y++
  ) {
    for (
      let x = Math.max(0, col - radius + 1);
      x <= Math.min(columns - 1, col + radius - 1);
      x++
    ) {
      if ((x - col) ** 2 + (y - row) ** 2 >= radius * radius) continue;
      if (terrain[y * columns + x] === TerrainCode.Land) return false;
    }
  }
  return true;
}
