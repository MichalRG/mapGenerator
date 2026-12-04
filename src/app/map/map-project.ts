import type { MapAsset } from './assets';
import { BiomeCode, TerrainCode } from './catalog';
import type { PlacedLabel } from './labels';
import type { ItemLayer } from './layer-order';
import type { MapLayer } from './layers';
import type { PlacedPath } from './paths';
import type { PlacedRegion } from './regions';
import type { PlacedSymbol } from './symbols';
import type { ProjectTextures } from './textures';
import type { MapTheme } from './themes';

export const MAP_PROJECT_VERSION = 1;
export const DEFAULT_MAP_WIDTH = 2048;
export const DEFAULT_MAP_HEIGHT = 2048;
export const MAX_MAP_DIMENSION = 8192;
export const CELL_SIZE = 4;

export interface MapSettings {
  detailOf?: import('./detail-provenance').DetailOf;
  detailSeed?: number;
  name: string;
  description?: string;
  /** The map theme. Absent means Coloured; 'coloured' is never stored (see setProjectTheme in themes.ts). */
  theme?: MapTheme;
  /** The border frame (P1 THEME T3). The key exists only while true (see setProjectBorderFrame in map-decorations.ts). */
  borderFrame?: true;
  /** The compass rose (P1 THEME T3). The key exists only while true (see setProjectCompassRose in map-decorations.ts). */
  compassRose?: true;
  /** The map scale: the full map width spans distance unit (see setProjectMapScale in map-scale.ts). */
  mapScale?: import('./map-scale').MapScale;
  /** The scale bar. The key exists only while true (see setProjectScaleBar in map-scale.ts). */
  scaleBar?: true;
  /** The square or hex grid overlay (see setProjectGrid in map-grid.ts). */
  grid?: import('./map-grid').MapGrid;
  softCoast?: true;
  /**
   * Soft coast strength and width multipliers. The key exists only while softCoast is on and at least
   * one value differs from 1 (see setProjectSoftCoastStyle).
   */
  softCoastStyle?: SoftCoastStyle;
  biomeTextures?: true;
  biomeLooks?: import('./biome-looks').BiomeLooks;
  /** Built-in Sea and lake textures. The key exists only while on (see setProjectWaterTextures in water-textures.ts). */
  waterTextures?: import('./water-textures').WaterTextures;
  /**
   * The hidden layers (P1 LAYERS L1), in the canonical order of MAP_LAYERS. The key exists only while
   * at least one layer is hidden (see setProjectLayerHidden in layers.ts).
   */
  hiddenLayers?: MapLayer[];
  /**
   * The locked layers (P1 LAYERS L2), in the canonical order of MAP_LAYERS. The key exists only while
   * at least one layer is locked (see setProjectLayerLocked in layers.ts).
   */
  lockedLayers?: MapLayer[];
  /**
   * The item-layer order (P1 LAYERS L3), top first. The key exists only while the order differs from
   * the default Labels, Symbols, Paths, Regions (see setProjectLayerOrder in layer-order.ts).
   */
  layerOrder?: ItemLayer[];
  /** How the map was last generated from the Generate dialog or generateMap; kept through later edits. */
  generation?: import('./generation-provenance').GenerationProvenance;
}

export interface MapProject {
  legend?: import('./map-legend').MapLegend;
  version: 1;
  width: number;
  height: number;
  cellSize: number;
  columns: number;
  rows: number;
  // 1 byte per cell keeps a 2048 map at 256 KB per layer; S2 serializes these rasters.
  terrain: Uint8Array;
  biome: Uint8Array;
  /** Imported icons (A1), in order. The key exists only while the project has at least one icon. */
  assets?: MapAsset[];
  /** Imported textures (A2), land then sea. The key exists only while the project has at least one texture. */
  textures?: ProjectTextures;
  symbols: PlacedSymbol[];
  paths: PlacedPath[];
  labels: PlacedLabel[];
  regions: PlacedRegion[];
  settings: MapSettings;
}

/** Inclusive cell bounds. */
export interface CellRect {
  minCol: number;
  minRow: number;
  maxCol: number;
  maxRow: number;
}

export function projectDescription(project: MapProject): string {
  return project.settings.description ?? '';
}

export function projectSoftCoast(project: { settings?: MapSettings }): boolean {
  const settings = project.settings;
  return !!settings && Object.prototype.hasOwnProperty.call(settings, 'softCoast') && settings.softCoast === true;
}

export function setProjectSoftCoast(project: Pick<MapProject, 'settings'>, enabled: boolean): void {
  if (enabled) project.settings.softCoast = true;
  else {
    delete project.settings.softCoast;
    delete project.settings.softCoastStyle;
  }
}

/** Soft coast multipliers: strength scales the stroke opacities, width the stroke widths. */
export interface SoftCoastStyle {
  readonly strength: number;
  readonly width: number;
}

export const MIN_SOFT_COAST_MULTIPLIER = 0.25;
export const MAX_SOFT_COAST_MULTIPLIER = 3;
export const DEFAULT_SOFT_COAST_STYLE: SoftCoastStyle = Object.freeze({ strength: 1, width: 1 });

/** A finite multiplier from 0.25 to 3 with at most two decimals. */
export function isSoftCoastMultiplier(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) &&
    value >= MIN_SOFT_COAST_MULTIPLIER && value <= MAX_SOFT_COAST_MULTIPLIER &&
    Math.round(value * 100) / 100 === value;
}

export function isDefaultSoftCoastStyle(style: SoftCoastStyle): boolean {
  return style.strength === 1 && style.width === 1;
}

/** The project's valid soft coast style, or the default while soft coast is off or the key is absent or invalid. */
export function projectSoftCoastStyle(project: { settings?: MapSettings }): SoftCoastStyle {
  if (!projectSoftCoast(project)) return DEFAULT_SOFT_COAST_STYLE;
  const raw = Object.hasOwn(project.settings!, 'softCoastStyle') ? project.settings!.softCoastStyle : undefined;
  if (!raw || !isSoftCoastMultiplier(raw.strength) || !isSoftCoastMultiplier(raw.width)) return DEFAULT_SOFT_COAST_STYLE;
  return { strength: raw.strength, width: raw.width };
}

/** Stores a copy of the style while soft coast is on and the style is valid and not the default; otherwise removes the key. */
export function setProjectSoftCoastStyle(project: Pick<MapProject, 'settings'>, style: SoftCoastStyle): void {
  if (projectSoftCoast(project) && isSoftCoastMultiplier(style.strength) && isSoftCoastMultiplier(style.width) &&
      !isDefaultSoftCoastStyle(style)) {
    project.settings.softCoastStyle = { strength: style.strength, width: style.width };
  } else {
    delete project.settings.softCoastStyle;
  }
}

export function projectBiomeTextures(project: { settings?: MapSettings }): boolean {
  return !!project.settings && Object.prototype.hasOwnProperty.call(project.settings, 'biomeTextures') && project.settings.biomeTextures === true;
}

export function setProjectBiomeTextures(project: Pick<MapProject, 'settings'>, enabled: boolean): void {
  if (enabled) project.settings.biomeTextures = true;
  else delete project.settings.biomeTextures;
}

export function setProjectDescription(project: MapProject, text: string): void {
  if (text === '') delete project.settings.description;
  else project.settings.description = text;
}

function checkDimension(name: 'width' | 'height', value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value <= 0 ||
    value > MAX_MAP_DIMENSION
  ) {
    throw new RangeError(
      `Invalid map ${name}: ${String(value)} (expected an integer from 1 to ${MAX_MAP_DIMENSION})`,
    );
  }
  return value;
}

export function createMapProject(options: { width?: number; height?: number } = {}): MapProject {
  const width = checkDimension('width', options.width ?? DEFAULT_MAP_WIDTH);
  const height = checkDimension('height', options.height ?? DEFAULT_MAP_HEIGHT);
  const columns = Math.ceil(width / CELL_SIZE);
  const rows = Math.ceil(height / CELL_SIZE);
  // Explicit fills make it clear that a new map is all Sea/None, independent of the codes being 0.
  const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Sea);
  const biome = new Uint8Array(columns * rows).fill(BiomeCode.None);
  return {
    version: MAP_PROJECT_VERSION,
    width,
    height,
    cellSize: CELL_SIZE,
    columns,
    rows,
    terrain,
    biome,
    symbols: [],
    paths: [],
    labels: [],
    regions: [],
    settings: { name: 'Untitled map' },
  };
}

export function unionRect(a: CellRect | null, b: CellRect): CellRect {
  if (!a) {
    return { minCol: b.minCol, minRow: b.minRow, maxCol: b.maxCol, maxRow: b.maxRow };
  }
  return {
    minCol: Math.min(a.minCol, b.minCol),
    minRow: Math.min(a.minRow, b.minRow),
    maxCol: Math.max(a.maxCol, b.maxCol),
    maxRow: Math.max(a.maxRow, b.maxRow),
  };
}
