import { TerrainCode } from './catalog';
import { buildCoastline, type CoastlineGeometry } from './coastline';
import { isPositiveInteger } from './contour-geometry';
import type { MapProject } from './map-project';
import { buildPaperLook, type PaperGrain, type PaperLook } from './paper-look';
import type { MapTheme } from './themes';

/**
 * The worst-case coastline cap (P1 DEBT D3b). Pure TypeScript: no DOM, Angular, Konva, Path2D or Image.
 *
 * The measure is the number of coastal cells as buildCoastline's fringe defines them: a cell counts
 * when one of its in-map 8-neighbours differs in Land-ness (out-of-map neighbours are ignored), so the
 * count equals buildCoastline(project).fringe.length. Strictly above MAX_COASTAL_CELLS the coastline
 * and the paper look fall back to nothing (raster only), in every theme; the decision reads only the
 * map size and the terrain, never the theme, hidden layers, locks or textures.
 */

/** 512 x 512: every 2048 x 2048 map, even a full checkerboard, stays at or under the cap. */
export const MAX_COASTAL_CELLS = 262144;

type CapSource = Pick<MapProject, 'width' | 'height' | 'columns' | 'rows' | 'terrain' | 'biome'>;

/**
 * The coastal-cell count of the project; 0 for the inputs that make buildCoastline return empty
 * geometry. With stopAbove it returns as soon as the count passes stopAbove (a value above it).
 * Never changes the project.
 */
export function countCoastalCells(project: CapSource, stopAbove?: number): number {
  const { width, height, columns, rows, terrain, biome } = project;
  if (!isPositiveInteger(width) || !isPositiveInteger(height) || !isPositiveInteger(columns) || !isPositiveInteger(rows)) {
    return 0;
  }
  if (!terrain || !biome || terrain.length !== columns * rows || biome.length !== terrain.length) return 0;
  const stop = typeof stopAbove === 'number' && !Number.isNaN(stopAbove) ? stopAbove : Infinity;
  const land = TerrainCode.Land;
  const lastCol = columns - 1;
  const lastRow = rows - 1;
  let count = 0;
  for (let row = 0; row < rows; row++) {
    const base = row * columns;
    const hasUp = row > 0;
    const hasDown = row < lastRow;
    for (let col = 0; col < columns; col++) {
      const index = base + col;
      const own = terrain[index] === land;
      const hasLeft = col > 0;
      const hasRight = col < lastCol;
      let coastal = false;
      if (hasLeft && (terrain[index - 1] === land) !== own) coastal = true;
      else if (hasRight && (terrain[index + 1] === land) !== own) coastal = true;
      else if (hasUp) {
        const up = index - columns;
        if ((terrain[up] === land) !== own) coastal = true;
        else if (hasLeft && (terrain[up - 1] === land) !== own) coastal = true;
        else if (hasRight && (terrain[up + 1] === land) !== own) coastal = true;
      }
      if (!coastal && hasDown) {
        const down = index + columns;
        if ((terrain[down] === land) !== own) coastal = true;
        else if (hasLeft && (terrain[down - 1] === land) !== own) coastal = true;
        else if (hasRight && (terrain[down + 1] === land) !== own) coastal = true;
      }
      if (coastal && ++count > stop) return count;
    }
  }
  return count;
}

/**
 * True only when the coastal-cell count is strictly above the limit. A grid of at most `limit` cells
 * cannot exceed it and is not scanned, so every grid of at most 262144 cells pays nothing.
 */
export function exceedsCoastlineCap(project: CapSource, limit: number = MAX_COASTAL_CELLS): boolean {
  const { columns, rows } = project;
  if (isPositiveInteger(columns) && isPositiveInteger(rows) && columns * rows <= limit) return false;
  return countCoastalCells(project, limit) > limit;
}

/** A fresh coastline geometry of the map size with no contours, rings or fringe. */
export function emptyCoastline(width: number, height: number): CoastlineGeometry {
  return { width, height, contours: [], fillRings: [], fringe: [] };
}

/** The coastline layers of the canvas and the exports: the geometry, the paper look, and whether capped. */
export interface CoastlineLayers {
  readonly geometry: CoastlineGeometry;
  readonly look: PaperLook | null;
  readonly capped: boolean;
}

/**
 * Above the cap: empty geometry, no look, capped, in every theme. At or under it: exactly
 * buildCoastline(project, theme) and buildPaperLook(project, theme, reuseGrain).
 */
export function buildCoastlineLayers(
  project: MapProject,
  theme: MapTheme,
  reuseGrain?: PaperGrain | null,
  limit: number = MAX_COASTAL_CELLS,
): CoastlineLayers {
  if (exceedsCoastlineCap(project, limit)) {
    return { geometry: emptyCoastline(project.width, project.height), look: null, capped: true };
  }
  const geometry = buildCoastline(project, theme);
  return { geometry, look: buildPaperLook(project, theme, reuseGrain, geometry), capped: false };
}
