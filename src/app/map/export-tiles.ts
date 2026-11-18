/**
 * The rules of the tiled export (P1 EXPORT X2): the layouts, the tiled scales and tile sizes, the tile grid
 * with its caps, the refusal reasons, the tile and archive names and the manifest. Pure TypeScript: no DOM,
 * Angular or Konva. The X1 single-image rules in export-options.ts are unchanged.
 */
import { isPositiveInteger } from './contour-geometry';
import { formatExportSize, type ExportFormat } from './export-options';
import {
  MAX_EXPORT_TILES,
  MAX_TILED_EXPORT_PIXELS,
  isTiledExportScale,
  type TiledExportScale,
} from './export-tile-choices';
import { projectFileName } from './project-file';

export {
  DEFAULT_EXPORT_LAYOUT,
  DEFAULT_EXPORT_TILE_SIZE,
  EXPORT_LAYOUTS,
  EXPORT_TILE_SIZES,
  MAX_EXPORT_TILES,
  MAX_TILE_ARCHIVE_BYTES,
  MAX_TILED_EXPORT_PIXELS,
  TILED_EXPORT_SCALES,
  isExportLayout,
  isExportTileSize,
  isTiledExportScale,
  type ExportLayout,
  type ExportTileSize,
  type TiledExportScale,
} from './export-tile-choices';

/** One tile in output pixels; row and column count from 1. */
export interface ExportTile {
  readonly row: number;
  readonly column: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type TileGridResult =
  | { ok: true; width: number; height: number; columns: number; rows: number; tiles: ExportTile[] }
  | { ok: false; reason: string };

/**
 * The grid of a tiled export: the full output size and the tiles in row-major order, edge tiles holding
 * the remainder. The pixel cap is checked first, then the tile count; there is no side cap. Any positive
 * integer tile size is accepted. Never throws.
 */
export function tileGrid(mapWidth: number, mapHeight: number, scale: TiledExportScale, tileSize: number): TileGridResult {
  if (!isTiledExportScale(scale)) return { ok: false, reason: 'the scale must be 1x, 2x, 4x or 8x' };
  if (!isPositiveInteger(mapWidth) || !isPositiveInteger(mapHeight)) return { ok: false, reason: 'the map size is not valid' };
  if (!isPositiveInteger(tileSize)) return { ok: false, reason: 'the tile size is not valid' };
  const width = mapWidth * scale;
  const height = mapHeight * scale;
  if (width * height > MAX_TILED_EXPORT_PIXELS) {
    return {
      ok: false,
      reason: `${scale}x would be ${formatExportSize(width, height)}, more than ${MAX_TILED_EXPORT_PIXELS} pixels`,
    };
  }
  const columns = Math.ceil(width / tileSize);
  const rows = Math.ceil(height / tileSize);
  const count = columns * rows;
  if (count > MAX_EXPORT_TILES) {
    return {
      ok: false,
      reason: `${scale}x in tiles of ${tileSize} px would need ${count} tiles, more than ${MAX_EXPORT_TILES}`,
    };
  }
  const tiles: ExportTile[] = [];
  for (let row = 1; row <= rows; row++) {
    const y = (row - 1) * tileSize;
    for (let column = 1; column <= columns; column++) {
      const x = (column - 1) * tileSize;
      tiles.push({ row, column, x, y, width: Math.min(tileSize, width - x), height: Math.min(tileSize, height - y) });
    }
  }
  return { ok: true, width, height, columns, rows, tiles };
}

/** The reason a scale is refused in Single image layout because it is offered only for tiles, else ''. */
export function singleScaleRefusal(scale: unknown): string {
  return scale === 8 ? '8x is available only for tiles' : '';
}

/** '<C> × <R> tiles of <T> px', or '1 × 1 tile of <T> px'. */
export function formatTileGrid(columns: number, rows: number, tileSize: number): string {
  return `${formatTileCount(columns, rows)} of ${tileSize} px`;
}

/** '<C> × <R> tiles', or '1 × 1 tile'. */
export function formatTileCount(columns: number, rows: number): string {
  return `${columns} × ${rows} ${columns * rows === 1 ? 'tile' : 'tiles'}`;
}

/** The safe project-based base name, as projectFileName makes it. */
function baseName(name: string): string {
  const plain = projectFileName(name, 'png');
  return plain.slice(0, plain.length - '.png'.length);
}

function scaleSuffix(scale: number): string {
  return scale === 1 ? '' : `@${scale}x`;
}

function padded(value: number, total: number): string {
  return String(value).padStart(String(total).length, '0');
}

/** '<base>@<s>x-r<row>c<column>.<png|jpg>' (no '@1x'), zero-padded to the digits of the row and column counts. */
export function tileFileName(
  name: string,
  format: ExportFormat,
  scale: TiledExportScale,
  row: number,
  column: number,
  rows: number,
  columns: number,
): string {
  const extension = format === 'jpeg' ? 'jpg' : 'png';
  return `${baseName(name)}${scaleSuffix(scale)}-r${padded(row, rows)}c${padded(column, columns)}.${extension}`;
}

/** '<base>@<s>x-tiles.zip', or '<base>-tiles.zip' at 1x. */
export function tileArchiveName(name: string, scale: TiledExportScale): string {
  return `${baseName(name)}${scaleSuffix(scale)}-tiles.zip`;
}

export const TILE_MANIFEST_NAME = 'manifest.json';

/** The manifest.json text of a tiled export (pretty-printed JSON with a trailing newline). */
export function tileManifest(
  grid: { width: number; height: number; columns: number; rows: number; tiles: readonly ExportTile[] },
  scale: TiledExportScale,
  tileSize: number,
  format: ExportFormat,
  name: string,
): string {
  const manifest = {
    format: 'fantasy-map-generator/tiles',
    version: 1,
    image: { width: grid.width, height: grid.height },
    scale,
    tileSize,
    columns: grid.columns,
    rows: grid.rows,
    fileFormat: format,
    tiles: grid.tiles.map((t) => ({
      file: tileFileName(name, format, scale, t.row, t.column, grid.rows, grid.columns),
      row: t.row,
      column: t.column,
      x: t.x,
      y: t.y,
      width: t.width,
      height: t.height,
    })),
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
