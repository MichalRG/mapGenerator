import { BiomeCode, TerrainCode } from './catalog';
import { CELL_SIZE, type CellRect, type MapProject } from './map-project';
import { DEFAULT_MAP_THEME, MAP_THEMES, mapThemePalette, type MapTheme } from './themes';

/** A browser canvas pixel-data object satisfies this shape structurally, so this module stays DOM-free. */
export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

type Rgb = readonly [number, number, number];

// Magenta makes unknown codes obvious on screen instead of failing.
const FALLBACK_RGB: Rgb = [255, 0, 255];

function parseHex(hex: string): Rgb {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function buildTable(colors: readonly string[]): Rgb[] {
  const table: Rgb[] = [];
  colors.forEach((color, code) => (table[code] = parseHex(color)));
  return table;
}

interface RgbTables {
  terrain: Rgb[];
  biome: Rgb[];
}

// One pair of RGB tables per theme, built once at module load from the theme palettes.
const TABLES = new Map<MapTheme, RgbTables>(
  MAP_THEMES.map((theme) => {
    const palette = mapThemePalette(theme);
    return [theme, { terrain: buildTable(palette.terrainColors), biome: buildTable(palette.biomeColors) }];
  }),
);

/** The RGB tables of a theme; an omitted or unknown theme uses Coloured. */
function tablesFor(theme: MapTheme | undefined): RgbTables {
  return TABLES.get(theme as MapTheme) ?? (TABLES.get(DEFAULT_MAP_THEME) as RgbTables);
}

function lookup(tables: RgbTables, terrain: number, biome: number): Rgb {
  if (terrain === TerrainCode.Land && biome !== BiomeCode.None) {
    const biomeRgb = tables.biome[biome];
    if (biomeRgb) return biomeRgb;
  }
  return tables.terrain[terrain] ?? FALLBACK_RGB;
}

export function cellColor(terrain: number, biome: number, theme: MapTheme = DEFAULT_MAP_THEME): Rgb {
  return lookup(tablesFor(theme), terrain, biome);
}

export function renderCells(project: MapProject, buffer: PixelBuffer, rect?: CellRect, theme?: MapTheme): void {
  const tables = tablesFor(theme);
  const { columns, rows, terrain, biome } = project;
  const minCol = Math.max(0, rect ? rect.minCol : 0);
  const minRow = Math.max(0, rect ? rect.minRow : 0);
  const maxCol = Math.min(columns - 1, rect ? rect.maxCol : columns - 1);
  const maxRow = Math.min(rows - 1, rect ? rect.maxRow : rows - 1);
  if (minCol > maxCol || minRow > maxRow) return;

  const data = buffer.data;
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const idx = row * columns + col;
      const [r, g, b] = lookup(tables, terrain[idx], biome[idx]);
      const o = idx * 4;
      // Typed-array writes past the end are silently dropped, so a mismatched buffer cannot throw.
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
}

/**
 * Renders the whole map at 1 pixel per map unit into a width × height buffer, each cell as a sharp
 * CELL_SIZE × CELL_SIZE block. The last cell column and row are cropped when the map size is not a
 * multiple of the cell size. A buffer of the wrong size is left untouched. The theme defaults to Coloured.
 */
export function renderMapImage(project: MapProject, buffer: PixelBuffer, theme?: MapTheme): void {
  const tables = tablesFor(theme);
  const { width, height, columns, terrain, biome } = project;
  const cellSize = CELL_SIZE;
  const data = buffer.data;
  const rowBytes = width * 4;
  if (buffer.width !== width || buffer.height !== height || data.length < rowBytes * height) return;

  for (let y = 0; y < height; y += cellSize) {
    const cellRow = y / cellSize;
    const start = y * rowBytes;
    for (let x = 0; x < width; x++) {
      const idx = cellRow * columns + Math.floor(x / cellSize);
      const [r, g, b] = lookup(tables, terrain[idx], biome[idx]);
      const o = start + x * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
    const lines = Math.min(cellSize, height - y);
    for (let dy = 1; dy < lines; dy++) {
      data.copyWithin(start + dy * rowBytes, start, start + rowBytes);
    }
  }
}
