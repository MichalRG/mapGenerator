import { BiomeCode, DEFAULT_LAND_BIOME, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import type { MapProject } from './map-project';
import { createNoise2D } from './noise';
import { hash2 } from './prng';
import type { CrackCode } from './cracks';
import type { WildsCode } from './wilds';

/** A Wilds brush writes its code (0 erases) on Land cells only and never changes terrain or biome. */
export type Brush =
  | { kind: 'terrain'; terrain: TerrainCode }
  | { kind: 'biome'; biome: BiomeCode }
  | { kind: 'wilds'; wilds: WildsCode }
  | { kind: 'cracks'; cracks: CrackCode };
export type BrushShape = 'hard' | 'soft' | 'rough';

export const MIN_BRUSH_RADIUS = 4;
export const MAX_BRUSH_RADIUS = 256;
export const DEFAULT_BRUSH_RADIUS = 32;

const roughNoise = createNoise2D(0x726f7567);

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
  if (brush.kind === 'wilds' || brush.kind === 'cracks') return { terrain, biome };
  return terrain === TerrainCode.Land ? { terrain, biome: brush.biome } : { terrain, biome };
}

/**
 * The Wilds value of a cell after the brush, given its resolved terrain: a Wilds brush writes its code
 * on Land; any other brush keeps the value on Land and clears it where the cell is no longer Land.
 */
export function resolveWilds(brush: Brush, nextTerrain: number, wilds: number): number {
  if (nextTerrain !== TerrainCode.Land) return 0;
  return brush.kind === 'wilds' ? brush.wilds : wilds;
}

/** Resolves the independent fissure overlay without modifying dust or tufts. */
export function resolveCracks(brush: Brush, nextTerrain: number, current: number): number {
  if (nextTerrain !== TerrainCode.Land) return 0;
  return brush.kind === 'cracks' ? brush.cracks : current;
}

/**
 * Cells whose centre lies within `radius` of the segment (a capsule), in ascending index order.
 */
export function rasterizeSegment(
  grid: Pick<MapProject, 'columns' | 'rows' | 'cellSize'>,
  from: Point,
  to: Point,
  radius: number,
  shape: BrushShape = 'hard',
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
  const core = Math.min(radius, Math.max(cs * 0.75, radius * 0.45));
  const core2 = core * core;
  const noiseScale = 1 / Math.max(cs, radius * 0.3);
  for (let row = minRow; row <= maxRow; row++) {
    const cy = (row + 0.5) * cs;
    for (let col = minCol; col <= maxCol; col++) {
      const cx = (col + 0.5) * cs;
      let t = len2 === 0 ? 0 : ((cx - from.x) * dx + (cy - from.y) * dy) / len2;
      t = Math.min(1, Math.max(0, t));
      const ex = cx - (from.x + t * dx);
      const ey = cy - (from.y + t * dy);
      const distance2 = ex * ex + ey * ey;
      if (distance2 > r2) continue;
      if (shape !== 'hard' && distance2 > core2) {
        // A fixed reach per map cell makes collinear subdivision and repeated dabs idempotent.
        const sample =
          shape === 'soft'
            ? hash2(0x736f6674, col, row) / 4294967296
            : roughNoise(cx * noiseScale, cy * noiseScale);
        const reach = core + (radius - core) * sample;
        if (distance2 > reach * reach) continue;
      }
      out.push(row * grid.columns + col);
    }
  }
  return out;
}
