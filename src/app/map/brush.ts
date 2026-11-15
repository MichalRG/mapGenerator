import { BiomeCode, DEFAULT_LAND_BIOME, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import type { MapProject } from './map-project';

export type Brush = { kind: 'terrain'; terrain: TerrainCode } | { kind: 'biome'; biome: BiomeCode };

export const MIN_BRUSH_RADIUS = 4;
export const MAX_BRUSH_RADIUS = 256;
export const DEFAULT_BRUSH_RADIUS = 32;

export function normalizeBrushRadius(
  input: number | string | null | undefined,
  previous: number,
): number {
  if (typeof input === 'string') {
    if (input.trim() === '') return previous;
  } else if (typeof input !== 'number') {
    return previous;
  }
  const n = Number(input);
  if (!Number.isFinite(n)) return previous;
  return Math.min(MAX_BRUSH_RADIUS, Math.max(MIN_BRUSH_RADIUS, Math.round(n)));
}

export function resolveCell(
  brush: Brush,
  terrain: number,
  biome: number,
): { terrain: number; biome: number } {
  if (brush.kind === 'terrain') {
    if (brush.terrain === TerrainCode.Land) {
      return terrain === TerrainCode.Land
        ? { terrain, biome }
        : { terrain: TerrainCode.Land, biome: DEFAULT_LAND_BIOME };
    }
    return { terrain: brush.terrain, biome: BiomeCode.None };
  }
  return terrain === TerrainCode.Land ? { terrain, biome: brush.biome } : { terrain, biome };
}

/**
 * Cells whose centre lies within `radius` of the segment (a capsule), in ascending index order.
 */
export function rasterizeSegment(
  grid: Pick<MapProject, 'columns' | 'rows' | 'cellSize'>,
  from: Point,
  to: Point,
  radius: number,
): number[] {
  if (
    !Number.isFinite(from.x) ||
    !Number.isFinite(from.y) ||
    !Number.isFinite(to.x) ||
    !Number.isFinite(to.y) ||
    !Number.isFinite(radius) ||
    radius < 0
  ) {
    return [];
  }
  const cs = grid.cellSize;
  // One extra cell on each side keeps floor rounding from dropping boundary cells.
  const minCol = Math.max(0, Math.floor((Math.min(from.x, to.x) - radius) / cs) - 1);
  const maxCol = Math.min(grid.columns - 1, Math.floor((Math.max(from.x, to.x) + radius) / cs) + 1);
  const minRow = Math.max(0, Math.floor((Math.min(from.y, to.y) - radius) / cs) - 1);
  const maxRow = Math.min(grid.rows - 1, Math.floor((Math.max(from.y, to.y) + radius) / cs) + 1);
  const out: number[] = [];
  if (minCol > maxCol || minRow > maxRow) return out;

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len2 = dx * dx + dy * dy;
  const r2 = radius * radius;
  for (let row = minRow; row <= maxRow; row++) {
    const cy = (row + 0.5) * cs;
    for (let col = minCol; col <= maxCol; col++) {
      const cx = (col + 0.5) * cs;
      let t = len2 === 0 ? 0 : ((cx - from.x) * dx + (cy - from.y) * dy) / len2;
      t = Math.min(1, Math.max(0, t));
      const ex = cx - (from.x + t * dx);
      const ey = cy - (from.y + t * dy);
      if (ex * ex + ey * ey <= r2) {
        out.push(row * grid.columns + col);
      }
    }
  }
  return out;
}
