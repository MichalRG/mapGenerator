import { TerrainCode } from './catalog';
import type { MapProject } from './map-project';
import { mapThemePalette, type MapTheme } from './themes';

/**
 * Built-in procedural textures for the Sea and the Water (lake) terrain. Pure TypeScript: no DOM,
 * Angular, Konva, Path2D or Image. settings.waterTextures = { sea?, water? } holds at least one key and
 * exists only while some water area is textured. Tiles are seamless, deterministic 96 x 96 RGBA,
 * coloured from the Sea or Water colour (custom, else the theme's) with a darker and a lighter low-contrast shade, so labels
 * and symbols stay readable.
 */

export const WATER_TEXTURE_VARIANTS = ['waves', 'ripples', 'currents', 'stipple'] as const;
export type WaterTextureVariant = (typeof WATER_TEXTURE_VARIANTS)[number];
export type WaterTextureTerrain = 'sea' | 'water';

/** The variant of each textured water area; an absent key leaves that area plain. Never empty. */
export interface WaterTextures {
  readonly sea?: WaterTextureVariant;
  readonly water?: WaterTextureVariant;
}

export const WATER_TEXTURE_CATALOG: readonly { readonly id: WaterTextureVariant; readonly label: string }[] = [
  { id: 'waves', label: 'Waves' },
  { id: 'ripples', label: 'Ripples' },
  { id: 'currents', label: 'Currents' },
  { id: 'stipple', label: 'Stipple' },
];

type SettingsHolder = Pick<MapProject, 'settings'>;

export function isWaterTextureVariant(value: unknown): value is WaterTextureVariant {
  return typeof value === 'string' && (WATER_TEXTURE_VARIANTS as readonly string[]).includes(value);
}

/**
 * A fresh { sea?, water? } with at least one key, only the keys sea and water and only valid variants,
 * or null for anything else.
 */
export function normalizeWaterTextures(input: unknown): WaterTextures | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const keys = Object.keys(input);
  if (keys.length === 0 || keys.some((key) => key !== 'sea' && key !== 'water')) return null;
  const sea = (input as { sea?: unknown }).sea;
  const water = (input as { water?: unknown }).water;
  if (keys.includes('sea') && !isWaterTextureVariant(sea)) return null;
  if (keys.includes('water') && !isWaterTextureVariant(water)) return null;
  return {
    ...(isWaterTextureVariant(sea) ? { sea } : {}),
    ...(isWaterTextureVariant(water) ? { water } : {}),
  };
}

/** The textures with one area's variant replaced, or that area removed for null; null when none remain. */
export function withWaterTexture(
  current: WaterTextures | null,
  terrain: WaterTextureTerrain,
  variant: WaterTextureVariant | null,
): WaterTextures | null {
  const next: { sea?: WaterTextureVariant; water?: WaterTextureVariant } = { ...current };
  if (variant === null) delete next[terrain];
  else next[terrain] = variant;
  return next.sea || next.water ? next : null;
}

/** The project's own valid settings.waterTextures, or null. */
export function projectWaterTextures(project: SettingsHolder | null | undefined): WaterTextures | null {
  const settings = (project as { settings?: unknown } | null | undefined)?.settings;
  if (typeof settings !== 'object' || settings === null || !Object.hasOwn(settings, 'waterTextures')) return null;
  return normalizeWaterTextures((settings as Record<string, unknown>)['waterTextures']);
}

/** Stores a copy of valid water textures; null (or anything invalid) removes the key. */
export function setProjectWaterTextures(project: SettingsHolder, value: WaterTextures | null): void {
  const valid = normalizeWaterTextures(value);
  if (valid) project.settings.waterTextures = valid;
  else delete project.settings.waterTextures;
}

/**
 * Which water textures are randomised (drawn without a visible repeat, see
 * water-texture-randomisation.ts). settings.waterTextureRandomise holds only true values and exists
 * only while some area is randomised; it is kept while that area has no texture.
 */
export interface WaterTextureRandomise {
  readonly sea?: true;
  readonly water?: true;
}

/**
 * A fresh { sea?: true, water?: true } from an object with only the keys sea and water and boolean
 * values (false values dropped), null when none is true, or undefined for anything invalid.
 */
export function normalizeWaterTextureRandomise(input: unknown): WaterTextureRandomise | null | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return undefined;
  const record = input as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.some((key) => (key !== 'sea' && key !== 'water') || typeof record[key] !== 'boolean')) return undefined;
  const next = { ...(record['sea'] === true ? { sea: true as const } : {}), ...(record['water'] === true ? { water: true as const } : {}) };
  return next.sea || next.water ? next : null;
}

/** The randomise flags with one area switched on or off; null when none remain. */
export function withWaterTextureRandomise(
  current: WaterTextureRandomise | null,
  terrain: WaterTextureTerrain,
  enabled: boolean,
): WaterTextureRandomise | null {
  const next: { sea?: true; water?: true } = { ...current };
  if (enabled) next[terrain] = true;
  else delete next[terrain];
  return next.sea || next.water ? next : null;
}

/** The project's own valid settings.waterTextureRandomise, or null. */
export function projectWaterTextureRandomise(project: { settings?: unknown } | null | undefined): WaterTextureRandomise | null {
  const settings = project?.settings;
  if (typeof settings !== 'object' || settings === null || !Object.hasOwn(settings, 'waterTextureRandomise')) return null;
  return normalizeWaterTextureRandomise((settings as Record<string, unknown>)['waterTextureRandomise']) ?? null;
}

/** Stores a copy of the valid randomise flags; null (or anything invalid or all off) removes the key. */
export function setProjectWaterTextureRandomise(project: SettingsHolder, value: WaterTextureRandomise | null): void {
  const valid = normalizeWaterTextureRandomise(value);
  if (valid) project.settings.waterTextureRandomise = valid;
  else delete project.settings.waterTextureRandomise;
}

/**
 * Custom Sea and Water (lake) colours, lowercase '#rrggbb'; an absent key uses the theme colour.
 * settings.waterColors holds at least one key and exists only while some colour is custom.
 */
export interface WaterColors {
  readonly sea?: string;
  readonly water?: string;
}

export function isWaterColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

/**
 * A fresh { sea?, water? } with at least one key, only the keys sea and water and only valid colours
 * (lowercased), or null for anything else.
 */
export function normalizeWaterColors(input: unknown): WaterColors | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const keys = Object.keys(input);
  if (keys.length === 0 || keys.some((key) => key !== 'sea' && key !== 'water')) return null;
  const sea = (input as { sea?: unknown }).sea;
  const water = (input as { water?: unknown }).water;
  if (keys.includes('sea') && !isWaterColor(sea)) return null;
  if (keys.includes('water') && !isWaterColor(water)) return null;
  return {
    ...(isWaterColor(sea) ? { sea: sea.toLowerCase() } : {}),
    ...(isWaterColor(water) ? { water: water.toLowerCase() } : {}),
  };
}

/** The colours with one area's colour replaced, or that area removed for null; null when none remain. */
export function withWaterColor(current: WaterColors | null, terrain: WaterTextureTerrain, color: string | null): WaterColors | null {
  const next: { sea?: string; water?: string } = { ...current };
  if (color === null) delete next[terrain];
  else next[terrain] = color.toLowerCase();
  return next.sea || next.water ? next : null;
}

/** The project's own valid settings.waterColors, or null. */
export function projectWaterColors(project: { settings?: unknown } | null | undefined): WaterColors | null {
  const settings = project?.settings;
  if (typeof settings !== 'object' || settings === null || !Object.hasOwn(settings, 'waterColors')) return null;
  return normalizeWaterColors((settings as Record<string, unknown>)['waterColors']);
}

/** Stores a copy of valid water colours; null (or anything invalid) removes the key. */
export function setProjectWaterColors(project: SettingsHolder, value: WaterColors | null): void {
  const valid = normalizeWaterColors(value);
  if (valid) project.settings.waterColors = valid;
  else delete project.settings.waterColors;
}

/** The theme's Sea or Water terrain colour, lowercase '#rrggbb'. */
export function themeWaterColor(theme: MapTheme | undefined, terrain: WaterTextureTerrain): string {
  return mapThemePalette(theme).terrainColors[terrain === 'sea' ? TerrainCode.Sea : TerrainCode.Water].toLowerCase();
}

/** The colour a water area is drawn in: the project's custom colour, else the theme's. */
export function waterColor(theme: MapTheme | undefined, terrain: WaterTextureTerrain, project?: { settings?: unknown } | null): string {
  return projectWaterColors(project)?.[terrain] ?? themeWaterColor(theme, terrain);
}

export interface WaterTextureTile {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export const WATER_TEXTURE_TILE_SIZE = 96;
const SIZE = WATER_TEXTURE_TILE_SIZE;
const TAU = Math.PI * 2;
const DARK = -20;
const LIGHT = 11;

/** Hash noise in 0..1 that wraps at the tile size, so the tile stays seamless. */
function noise(x: number, y: number, seed: number): number {
  let n =
    Math.imul((((x % SIZE) + SIZE) % SIZE) + seed * 101, 374761393) ^
    Math.imul(((y % SIZE) + SIZE) % SIZE, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Brightness offset of one pixel. Every term repeats with the tile size, so the tile is seamless. */
function shadeAt(variant: WaterTextureVariant, x: number, y: number): number {
  const u = (x * TAU) / SIZE,
    v = (y * TAU) / SIZE;
  switch (variant) {
    case 'waves': {
      // 4 crests per row, 6 rows, odd rows shifted by half a crest.
      const row = Math.floor(y / 16);
      const lx = (x + (row % 2) * 12) % 24,
        ly = y % 16;
      const d = Math.hypot(lx - 12, ly - 11);
      const grain = (noise(x, y, 11) - 0.5) * 3;
      if (ly <= 11 && Math.abs(d - 6) < 0.9) return DARK + grain;
      if (ly <= 11 && Math.abs(d - 4.4) < 0.6) return LIGHT * 0.7 + grain;
      return grain;
    }
    case 'ripples': {
      const line = Math.sin(v * 14 + Math.sin(u * 3) * 0.9 + Math.sin(u * 5 + v * 2) * 0.3);
      const grain = (noise(x, y, 23) - 0.5) * 2;
      if (line > 0.9) return (DARK * (line - 0.9)) / 0.1 + grain;
      if (line < -0.94) return (LIGHT * (-0.94 - line)) / 0.06 + grain;
      return grain;
    }
    case 'currents': {
      const swirl = Math.sin(u * 3 + v * 2 + 1.4 * Math.sin(u * 2 - v));
      const segment = Math.sin(u + v * 2) > -0.35;
      const mottle = 4 * Math.sin(u + Math.cos(v * 2)) * Math.cos(v * 2 - u);
      if (segment && Math.abs(swirl) < 0.08) return DARK * 0.9 + mottle;
      if (segment && swirl > 0.985) return LIGHT * 0.8 + mottle;
      return mottle;
    }
    case 'stipple': {
      // Dots are 2x2 pixels (the tile size is even, so cells never straddle the seam) so they survive
      // downscaled exports.
      const density = 0.08 + 0.06 * Math.sin(u * 2 + Math.cos(v)) * Math.cos(v * 2 + Math.sin(u));
      const dot = noise(Math.floor(x / 2), Math.floor(y / 2), 37);
      if (dot < density) return DARK * 1.4;
      if (dot > 1 - density * 0.35) return LIGHT;
      return 0;
    }
  }
}

/**
 * One seamless tile of a variant in the given colour ('#rrggbb'), by default the theme's Sea or Water
 * terrain colour. Same input, same bytes.
 */
export function buildWaterTextureTile(
  theme: MapTheme,
  terrain: WaterTextureTerrain,
  variant: WaterTextureVariant,
  color: string = themeWaterColor(theme, terrain),
): WaterTextureTile {
  const base = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const shade = shadeAt(variant, x, y);
      const i = (y * SIZE + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = Math.max(0, Math.min(255, Math.round(base[c] + shade)));
      data[i + 3] = 255;
    }
  }
  return { width: SIZE, height: SIZE, data };
}

/**
 * The water areas of a project: whether it has Sea and Land cells, the lake rectangles (Water cells
 * grown by one cell) and the rectangles of the Water cells themselves.
 */
export interface WaterTextureAreas {
  readonly hasSea: boolean;
  readonly hasLand: boolean;
  readonly lakes: readonly WaterRect[];
  readonly waterCells: readonly WaterRect[];
}

export function waterTextureAreas(project: Pick<MapProject, 'columns' | 'rows' | 'cellSize' | 'terrain'>): WaterTextureAreas {
  const { terrain } = project;
  return {
    hasSea: terrain.includes(TerrainCode.Sea),
    hasLand: terrain.includes(TerrainCode.Land),
    lakes: waterLakeRects(project),
    waterCells: waterCellRects(project),
  };
}

/** A rectangle in map units. */
export interface WaterRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The lake area: every Water cell grown by one cell into non-Sea cells (so the lake texture reaches
 * the smoothed coastline without spilling onto the sea), as row runs merged with identical runs of the
 * rows below. Empty without Water cells.
 */
export function waterLakeRects(project: Pick<MapProject, 'columns' | 'rows' | 'cellSize' | 'terrain'>): WaterRect[] {
  const { columns, rows, cellSize, terrain } = project;
  const grown = new Uint8Array(columns * rows);
  let any = false;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      if (terrain[row * columns + col] !== TerrainCode.Water) continue;
      any = true;
      for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
        for (let c = Math.max(0, col - 1); c <= Math.min(columns - 1, col + 1); c++) {
          if (terrain[r * columns + c] !== TerrainCode.Sea) grown[r * columns + c] = 1;
        }
      }
    }
  }
  return any ? maskRects(grown, columns, rows, cellSize) : [];
}

/** The Water cells as row runs merged with identical runs of the rows below. Empty without Water cells. */
export function waterCellRects(project: Pick<MapProject, 'columns' | 'rows' | 'cellSize' | 'terrain'>): WaterRect[] {
  const { columns, rows, cellSize, terrain } = project;
  const mask = new Uint8Array(columns * rows);
  for (let i = 0; i < mask.length; i++) mask[i] = terrain[i] === TerrainCode.Water ? 1 : 0;
  return maskRects(mask, columns, rows, cellSize);
}

/** The set cells of a mask as non-overlapping rectangles: row runs merged with identical runs below. */
function maskRects(mask: Uint8Array, columns: number, rows: number, cellSize: number): WaterRect[] {
  const rects: { x: number; y: number; width: number; height: number }[] = [];
  // Runs still open from the row above, keyed by start and end column.
  let open = new Map<string, { x: number; y: number; width: number; height: number }>();
  for (let row = 0; row < rows; row++) {
    const next = new Map<string, { x: number; y: number; width: number; height: number }>();
    for (let col = 0; col < columns; ) {
      if (!mask[row * columns + col]) {
        col++;
        continue;
      }
      const start = col;
      while (col < columns && mask[row * columns + col]) col++;
      const key = `${start}:${col}`;
      const above = open.get(key);
      if (above) {
        above.height += cellSize;
        next.set(key, above);
      } else {
        const rect = { x: start * cellSize, y: row * cellSize, width: (col - start) * cellSize, height: cellSize };
        rects.push(rect);
        next.set(key, rect);
      }
    }
    open = next;
  }
  return rects;
}
