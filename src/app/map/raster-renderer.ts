import { BiomeCode, TerrainCode } from './catalog';
import { HIDDEN_LAYER_COLOR, type TerrainVisibility } from './layers';
import { CELL_SIZE, type CellRect, type MapProject } from './map-project';
import { DEFAULT_MAP_THEME, MAP_THEMES, greyscaleColor, mapThemePalette, type MapTheme } from './themes';
import { builtInShade, shadeChannel, type BiomeLooks } from './biome-looks';
import { projectWaterColors, type WaterColors } from './water-textures';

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

/** The project settings that change the colour tables: manual biome looks and custom water colours. */
type ColorSettingsHolder = { settings?: { biomeLooks?: BiomeLooks; waterColors?: WaterColors } };

const lookTables = new WeakMap<object, Map<string, RgbTables>>();
// The cache key of projects without biome looks.
const NO_LOOKS = {};

/**
 * The RGB tables of a theme; an omitted or unknown theme uses Coloured. Manual biome looks replace
 * biome colours, shaded Built-in looks lighten or darken them, and custom water colours (used as-is
 * in every theme) the Sea and Water colours.
 */
function tablesFor(theme: MapTheme | undefined, project?: ColorSettingsHolder): RgbTables {
  const base = TABLES.get(theme as MapTheme) ?? (TABLES.get(DEFAULT_MAP_THEME) as RgbTables);
  const looks = project?.settings?.biomeLooks;
  const water = projectWaterColors(project);
  if (!looks && !water) return base;
  let themes = lookTables.get(looks ?? NO_LOOKS);
  if (!themes) lookTables.set(looks ?? NO_LOOKS, themes = new Map());
  const key = `${theme}|${water?.sea ?? ''}|${water?.water ?? ''}`;
  const cached = themes.get(key);
  if (cached) return cached;
  const biome = base.biome.slice();
  for (const [code, look] of Object.entries(looks ?? {})) {
    const color = look.mode === 'manual' ? look.color : look.textureColor;
    if (color) biome[Number(code)] = parseHex(theme === 'monochrome' ? greyscaleColor(color) : color);
    const shade = builtInShade(Number(code), look);
    const rgb = biome[Number(code)];
    if (shade && rgb) biome[Number(code)] = [shadeChannel(rgb[0], shade), shadeChannel(rgb[1], shade), shadeChannel(rgb[2], shade)];
  }
  let terrain = base.terrain;
  if (water) {
    terrain = terrain.slice();
    if (water.sea) terrain[TerrainCode.Sea] = parseHex(water.sea);
    if (water.water) terrain[TerrainCode.Water] = parseHex(water.water);
  }
  const tables = { terrain, biome };
  // Every picked water colour adds an entry, so a long session starts over instead of growing.
  if (themes.size >= 64) themes.clear();
  themes.set(key, tables);
  return tables;
}

function lookup(tables: RgbTables, terrain: number, biome: number): Rgb {
  if (terrain === TerrainCode.Land && biome !== BiomeCode.None) {
    const biomeRgb = tables.biome[biome];
    if (biomeRgb) return biomeRgb;
  }
  return tables.terrain[terrain] ?? FALLBACK_RGB;
}

const HIDDEN_RGB: Rgb = parseHex(HIDDEN_LAYER_COLOR);

/** True when some terrain class is hidden; omitted or all shown takes the unchanged base loops. */
function hidesTerrain(visibility: TerrainVisibility | undefined): visibility is TerrainVisibility {
  return !!visibility && (visibility.land === false || visibility.water === false);
}

/** The colour of a cell under a visibility: Land (any biome) belongs to land, every other cell to water. */
function visibleLookup(tables: RgbTables, terrain: number, biome: number, visibility: TerrainVisibility): Rgb {
  const shown = terrain === TerrainCode.Land ? visibility.land : visibility.water;
  return shown ? lookup(tables, terrain, biome) : HIDDEN_RGB;
}

export function cellColor(terrain: number, biome: number, theme: MapTheme = DEFAULT_MAP_THEME, project?: ColorSettingsHolder): Rgb {
  return lookup(tablesFor(theme, project), terrain, biome);
}

/**
 * Renders the cells inside rect (or all) at 1 pixel per cell. With a visibility that hides Land or
 * Water (P1 LAYERS L1), the cells of a hidden class get HIDDEN_LAYER_COLOR; omitted or all shown
 * writes the same bytes as before.
 */
export function renderCells(
  project: MapProject,
  buffer: PixelBuffer,
  rect?: CellRect,
  theme?: MapTheme,
  visibility?: TerrainVisibility,
): void {
  const tables = tablesFor(theme, project);
  const hiding = hidesTerrain(visibility) ? visibility : null;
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
      const [r, g, b] = hiding
        ? visibleLookup(tables, terrain[idx], biome[idx], hiding)
        : lookup(tables, terrain[idx], biome[idx]);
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
 * A visibility that hides Land or Water paints those cells in HIDDEN_LAYER_COLOR (P1 LAYERS L1).
 */
export function renderMapImage(
  project: MapProject,
  buffer: PixelBuffer,
  theme?: MapTheme,
  visibility?: TerrainVisibility,
): void {
  const tables = tablesFor(theme, project);
  const hiding = hidesTerrain(visibility) ? visibility : null;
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
      const [r, g, b] = hiding
        ? visibleLookup(tables, terrain[idx], biome[idx], hiding)
        : lookup(tables, terrain[idx], biome[idx]);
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

/**
 * The canvas mask of one hidden terrain area (P1 LAYERS L1), at 1 pixel per cell: opaque
 * HIDDEN_LAYER_COLOR on the cells of the area ('land': Land cells; 'water': every other cell) and
 * transparent black elsewhere, inside rect (or all). Drawn over the full-colour raster, it gives the
 * same pixels as renderCells with that area hidden.
 */
export function renderHiddenTerrainMask(
  project: MapProject,
  buffer: PixelBuffer,
  rect: CellRect | undefined,
  area: 'land' | 'water',
): void {
  const { columns, rows, terrain } = project;
  const minCol = Math.max(0, rect ? rect.minCol : 0);
  const minRow = Math.max(0, rect ? rect.minRow : 0);
  const maxCol = Math.min(columns - 1, rect ? rect.maxCol : columns - 1);
  const maxRow = Math.min(rows - 1, rect ? rect.maxRow : rows - 1);
  if (minCol > maxCol || minRow > maxRow) return;
  const [hr, hg, hb] = HIDDEN_RGB;
  const land = area === 'land';
  const data = buffer.data;
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const idx = row * columns + col;
      const inArea = (terrain[idx] === TerrainCode.Land) === land;
      const o = idx * 4;
      if (inArea) {
        data[o] = hr;
        data[o + 1] = hg;
        data[o + 2] = hb;
        data[o + 3] = 255;
      } else {
        data[o] = 0;
        data[o + 1] = 0;
        data[o + 2] = 0;
        data[o + 3] = 0;
      }
    }
  }
}
