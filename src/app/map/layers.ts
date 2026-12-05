import type { MapProject } from './map-project';

/**
 * Map layers (P1 LAYERS L1): the layers of the Layers list, from top to bottom, their display
 * labels, the colour of a hidden terrain area and own-property helpers for settings.hiddenLayers and
 * settings.lockedLayers (L2).
 * Pure module: no DOM, Angular, Konva, Path2D or Image.
 */

export const MAP_LAYERS = ['labels', 'crests', 'resources', 'symbols', 'paths', 'regions', 'land', 'water'] as const;
export type MapLayer = (typeof MAP_LAYERS)[number];

export interface MapLayerEntry {
  readonly id: MapLayer;
  readonly label: string;
}

export const MAP_LAYER_CATALOG: readonly MapLayerEntry[] = [
  { id: 'labels', label: 'Labels' },
  { id: 'crests', label: 'Crests' },
  { id: 'resources', label: 'Resources' },
  { id: 'symbols', label: 'Symbols' },
  { id: 'paths', label: 'Paths' },
  { id: 'regions', label: 'Regions' },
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

type LayerListKey = 'hiddenLayers' | 'lockedLayers';

/** A fresh canonical copy of the project's own settings array under key; anything else gives []. */
function projectLayerList(project: SettingsHolder, key: LayerListKey): MapLayer[] {
  const settings = (project as { settings?: unknown } | null | undefined)?.settings;
  if (typeof settings !== 'object' || settings === null) return [];
  if (!Object.prototype.hasOwnProperty.call(settings, key)) return [];
  const value = (settings as Record<string, unknown>)[key];
  if (!Array.isArray(value)) return [];
  return canonicalHiddenLayers(value);
}

/** Stores a fresh canonical array under key, or deletes the key when it would be empty. */
function setProjectLayerListed(project: SettingsHolder, key: LayerListKey, layer: MapLayer, listed: boolean): void {
  const current = projectLayerList(project, key).filter((id) => id !== layer);
  const next = canonicalHiddenLayers(listed ? [...current, layer] : current);
  if (next.length > 0) project.settings[key] = next;
  else delete project.settings[key];
}

/** A fresh canonical copy of the project's own settings.hiddenLayers array; anything else gives []. */
export function projectHiddenLayers(project: SettingsHolder): MapLayer[] {
  return projectLayerList(project, 'hiddenLayers');
}

export function isProjectLayerHidden(project: SettingsHolder, layer: MapLayer): boolean {
  return projectHiddenLayers(project).includes(layer);
}

/** Stores a fresh canonical array, or deletes the key when nothing is hidden. Other settings are untouched. */
export function setProjectLayerHidden(project: SettingsHolder, layer: MapLayer, hidden: boolean): void {
  setProjectLayerListed(project, 'hiddenLayers', layer, hidden);
}

/**
 * A fresh canonical copy of the project's own settings.lockedLayers array (P1 LAYERS L2); missing,
 * inherited or malformed values give [].
 */
export function projectLockedLayers(project: SettingsHolder): MapLayer[] {
  return projectLayerList(project, 'lockedLayers');
}

export function isProjectLayerLocked(project: SettingsHolder, layer: MapLayer): boolean {
  return projectLockedLayers(project).includes(layer);
}

/** Stores a fresh canonical array, or deletes the key when nothing is locked. Other settings are untouched. */
export function setProjectLayerLocked(project: SettingsHolder, layer: MapLayer, locked: boolean): void {
  setProjectLayerListed(project, 'lockedLayers', layer, locked);
}
