/**
 * The tiled export choices (P1 EXPORT X2) that the editor store needs: the layouts, the tiled scales and
 * the tile sizes with their guards. Kept apart from export-tiles.ts, which re-exports them, so the grid,
 * name and manifest code stays in the Export dialog's lazy chunk. Pure TypeScript.
 */

export const EXPORT_LAYOUTS = ['single', 'tiles'] as const;
export type ExportLayout = (typeof EXPORT_LAYOUTS)[number];
export const DEFAULT_EXPORT_LAYOUT: ExportLayout = 'single';

/** The scales offered in Tiles layout; 8x is offered only there. */
export const TILED_EXPORT_SCALES = [1, 2, 4, 8] as const;
export type TiledExportScale = (typeof TILED_EXPORT_SCALES)[number];

export const EXPORT_TILE_SIZES = [2048, 4096] as const;
export type ExportTileSize = (typeof EXPORT_TILE_SIZES)[number];
export const DEFAULT_EXPORT_TILE_SIZE: ExportTileSize = 4096;

/** At most this many pixels in a tiled export (2^30, for example 32768 × 32768). */
export const MAX_TILED_EXPORT_PIXELS = 1073741824;
/** At most this many tiles in a tiled export. */
export const MAX_EXPORT_TILES = 256;
/** At most this many bytes in the archive, entry data and headers together (2 GiB). */
export const MAX_TILE_ARCHIVE_BYTES = 2147483648;

export function isExportLayout(value: unknown): value is ExportLayout {
  return value === 'single' || value === 'tiles';
}

export function isTiledExportScale(value: unknown): value is TiledExportScale {
  return value === 1 || value === 2 || value === 4 || value === 8;
}

export function isExportTileSize(value: unknown): value is ExportTileSize {
  return value === 2048 || value === 4096;
}
