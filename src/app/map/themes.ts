import { BIOME_TYPES, TERRAIN_TYPES } from './catalog';
import type { MapProject, MapSettings } from './map-project';
import { CLIFF_FACE_COLOR, RIVER_COLOR, ROAD_COLOR, SEA_ROUTE_COLOR } from './path-colors';
import { INK } from './symbol-ink';
import type { PathKind } from './paths';

/**
 * Map themes: palettes that recolour the map drawing (terrain raster,
 * biomes, coastline fringe and outline, paths and built-in symbols) on the canvas and in Export PNG.
 * Tinted Parchment also mutes chromatic label presets. On-screen highlights, brush swatches and
 * palette thumbnails retain their existing preview policy.
 * Pure module: no DOM, Angular, Konva, Path2D or Image.
 */

export const MAP_THEMES = ['coloured', 'parchment', 'parchment-tinted', 'monochrome'] as const;
export type MapTheme = (typeof MAP_THEMES)[number];
export const DEFAULT_MAP_THEME: MapTheme = 'coloured';

export interface MapThemeEntry {
  readonly id: MapTheme;
  readonly label: string;
}

export const MAP_THEME_CATALOG: readonly MapThemeEntry[] = [
  { id: 'coloured', label: 'Coloured' },
  { id: 'parchment', label: 'Parchment' },
  { id: 'parchment-tinted', label: 'Parchment (tinted)' },
  { id: 'monochrome', label: 'Monochrome' },
];

// A Map lookup is prototype-safe: 'toString', '__proto__' and friends are simply absent.
const ENTRY_BY_ID: ReadonlyMap<string, MapThemeEntry> = new Map(MAP_THEME_CATALOG.map((e) => [e.id, e]));

export function mapThemeEntry(id: unknown): MapThemeEntry | undefined {
  return typeof id === 'string' ? ENTRY_BY_ID.get(id) : undefined;
}

export function isMapTheme(value: unknown): value is MapTheme {
  return typeof value === 'string' && ENTRY_BY_ID.has(value);
}

export interface MapThemePalette {
  /** Indexed by TerrainCode. */
  readonly terrainColors: readonly string[];
  /** Indexed by BiomeCode; the None colour is never rendered (Land + None uses the Land colour). */
  readonly biomeColors: readonly string[];
  readonly ink: string;
  readonly parchment: string;
  readonly parchmentFold: string;
  readonly river: string;
  readonly road: string;
  readonly seaRoute: string;
  /** The shaded drop face of a cliff. */
  readonly cliff: string;
}

function byCode(entries: readonly { code: number; color: string }[]): string[] {
  const out: string[] = [];
  for (const entry of entries) out[entry.code] = entry.color;
  return out;
}

// Coloured is today's values: the catalog colours, INK and the shared path-colors constants.
const COLOURED: MapThemePalette = {
  terrainColors: byCode(TERRAIN_TYPES),
  biomeColors: byCode(BIOME_TYPES),
  ink: INK,
  parchment: '#f4ecd8',
  parchmentFold: '#c9b68c',
  river: RIVER_COLOR,
  road: ROAD_COLOR,
  seaRoute: SEA_ROUTE_COLOR,
  cliff: CLIFF_FACE_COLOR,
};

// Index order: TerrainCode Sea, Water, Land; BiomeCode None, Grass, Sand, Rocks, Forest, Snow, Swamp, Hills.
const PARCHMENT: MapThemePalette = {
  terrainColors: ['#7d8f9c', '#a3b4bd', '#e3d3ad'],
  biomeColors: ['#e3d3ad', '#cbbd8a', '#ead9a6', '#b3a48c', '#9c8f5f', '#f3ece0', '#8f8460', '#c2a77a'],
  ink: '#3b2a1a',
  parchment: '#ead9b5',
  parchmentFold: '#b8a17b',
  river: '#5f7f96',
  road: '#3b2a1a',
  seaRoute: '#4a5e70',
  cliff: '#6f5537',
};

const MONOCHROME: MapThemePalette = {
  terrainColors: ['#5a5a5a', '#8c8c8c', '#d6d6d6'],
  biomeColors: ['#d6d6d6', '#bdbdbd', '#e8e8e8', '#a0a0a0', '#6e6e6e', '#f7f7f7', '#7d7d7d', '#b0b0b0'],
  ink: '#000000',
  parchment: '#e8e8e8',
  parchmentFold: '#b0b0b0',
  river: '#808080',
  road: '#000000',
  seaRoute: '#404040',
  cliff: '#6e6e6e',
};

const PALETTES: ReadonlyMap<MapTheme, MapThemePalette> = new Map<MapTheme, MapThemePalette>([
  ['coloured', COLOURED],
  ['parchment', PARCHMENT],
  ['parchment-tinted', { ...PARCHMENT, river: '#526f68', cliff: '#64584c' }],
  ['monochrome', MONOCHROME],
]);

/** The palette of a theme; an unknown theme (or none) gives the Coloured palette. */
export function mapThemePalette(theme: unknown): MapThemePalette {
  return isMapTheme(theme) ? (PALETTES.get(theme) as MapThemePalette) : COLOURED;
}

export function pathThemeColor(kind: PathKind, theme?: MapTheme): string {
  const palette = mapThemePalette(theme);
  return kind === 'sea-route' ? palette.seaRoute : palette[kind];
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** A deterministic, darker wash that retains the source hue with reduced saturation. */
export function mutedColor(hex: string): string {
  if (!HEX.test(hex)) return hex;
  const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  const light = 0.299 * channels[0] + 0.587 * channels[1] + 0.114 * channels[2];
  return '#' + channels.map((channel) =>
    Math.round((0.55 * channel + 0.45 * light) * 0.78).toString(16).padStart(2, '0')).join('');
}

/** Rec. 601 luminance grey as '#rrggbb' (lower case). A string that is not '#rrggbb' is returned unchanged. */
export function greyscaleColor(hex: string): string {
  if (!HEX.test(hex)) return hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const y = Math.min(255, Math.max(0, Math.round(0.299 * r + 0.587 * g + 0.114 * b)));
  const part = y.toString(16).padStart(2, '0');
  return `#${part}${part}${part}`;
}

const INK_LOWER = INK.toLowerCase();

/**
 * The colour a built-in symbol art colour is drawn in. Coloured: unchanged. Parchment and Monochrome:
 * INK (fill or stroke) becomes the theme ink; otherwise Parchment keeps the colour and Monochrome
 * draws its luminance grey.
 */
export function themeSymbolColor(theme: unknown, color: string): string {
  if (!isMapTheme(theme) || theme === 'coloured') return color;
  if (color.toLowerCase() === INK_LOWER) return mapThemePalette(theme).ink;
  return theme === 'monochrome' ? greyscaleColor(color) : color;
}

/** The theme of a project: its own settings.theme when valid, else Coloured. */
export function projectTheme(project: Pick<MapProject, 'settings'>): MapTheme {
  const settings = project.settings as MapSettings | undefined;
  if (!settings || !Object.prototype.hasOwnProperty.call(settings, 'theme')) return DEFAULT_MAP_THEME;
  const theme = (settings as { theme?: unknown }).theme;
  return isMapTheme(theme) ? theme : DEFAULT_MAP_THEME;
}

/** Stores a theme in the project settings. Coloured is never stored: the key is removed instead. */
export function setProjectTheme(project: Pick<MapProject, 'settings'>, theme: MapTheme): void {
  if (theme === DEFAULT_MAP_THEME) delete project.settings.theme;
  else project.settings.theme = theme;
}
