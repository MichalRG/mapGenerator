import type { MapProject } from './map-project';

/**
 * Map layers (P1 LAYERS L1): the five layers of the Layers list, from top to bottom, their display
 * labels, the colour of a hidden terrain area and own-property helpers for settings.hiddenLayers.
 * Pure module: no DOM, Angular, Konva, Path2D or Image.
 */

export const MAP_LAYERS = ['labels', 'symbols', 'paths', 'land', 'water'] as const;
export type MapLayer = (typeof MAP_LAYERS)[number];

export interface MapLayerEntry {
  readonly id: MapLayer;
  readonly label: string;
}

export const MAP_LAYER_CATALOG: readonly MapLayerEntry[] = [
  { id: 'labels', label: 'Labels' },
  { id: 'symbols', label: 'Symbols' },
  { id: 'paths', label: 'Paths' },
  { id: 'land', label: 'Land' },
  { id: 'water', label: 'Water' },
];

// A Map lookup is prototype-safe: 'toString', '__proto__' and friends are simply absent.
const ENTRY_BY_ID: ReadonlyMap<string, MapLayerEntry> = new Map(MAP_LAYER_CATALOG.map((e) => [e.id, e]));

export function mapLayerEntry(id: unknown): MapLayerEntry | undefined {
  return typeof id === 'string' ? ENTRY_BY_ID.get(id) : undefined;
}

export function isMapLayer(value: unknown): value is MapLayer {
  return typeof value === 'string' && ENTRY_BY_ID.has(value);
}

/**
 * The opaque, theme-independent neutral grey of a hidden Land or Water area, on the canvas and in
 * Export PNG. It equals no terrain or biome colour of any theme.
 */
export const HIDDEN_LAYER_COLOR = '#c4c4c4';

/** Which terrain areas are drawn; true means shown. */
export interface TerrainVisibility {
  readonly land: boolean;
  readonly water: boolean;
}

export const ALL_TERRAIN_VISIBLE: TerrainVisibility = Object.freeze({ land: true, water: true });

export function terrainVisibility(hidden: readonly MapLayer[]): TerrainVisibility {
  return { land: !hidden.includes('land'), water: !hidden.includes('water') };
}

/** Known layer ids of the list, without duplicates, in the canonical top-to-bottom order. */
export function canonicalHiddenLayers(list: readonly unknown[]): MapLayer[] {
  return MAP_LAYERS.filter((id) => list.includes(id));
}

type SettingsHolder = Pick<MapProject, 'settings'>;

/** A fresh canonical copy of the project's own settings.hiddenLayers array; anything else gives []. */
export function projectHiddenLayers(project: SettingsHolder): MapLayer[] {
  const settings = (project as { settings?: unknown } | null | undefined)?.settings;
  if (typeof settings !== 'object' || settings === null) return [];
  if (!Object.prototype.hasOwnProperty.call(settings, 'hiddenLayers')) return [];
  const value = (settings as Record<string, unknown>)['hiddenLayers'];
  if (!Array.isArray(value)) return [];
  return canonicalHiddenLayers(value);
}

export function isProjectLayerHidden(project: SettingsHolder, layer: MapLayer): boolean {
  return projectHiddenLayers(project).includes(layer);
}

/** Stores a fresh canonical array, or deletes the key when nothing is hidden. Other settings are untouched. */
export function setProjectLayerHidden(project: SettingsHolder, layer: MapLayer, hidden: boolean): void {
  const current = projectHiddenLayers(project).filter((id) => id !== layer);
  const next = canonicalHiddenLayers(hidden ? [...current, layer] : current);
  if (next.length > 0) project.settings.hiddenLayers = next;
  else delete project.settings.hiddenLayers;
}
