import type { MapLayer } from './layers';
import type { MapProject } from './map-project';

/**
 * The item-layer order: Labels, Resources, Symbols, Paths and Regions, listed top
 * first. Land and Water never move and stay at the bottom of the Layers list. The order is the drawing
 * order: the top entry is drawn last (in front). itemDrawSteps is the one shared drawing sequence of the
 * canvas and Export PNG, so the two cannot differ. Pure: no DOM, Angular, Konva, Path2D or Image.
 */

export const ITEM_LAYERS = ['labels', 'resources', 'symbols', 'paths', 'regions'] as const;
export type ItemLayer = (typeof ITEM_LAYERS)[number];
export type LayerOrder = readonly ItemLayer[];
export type LayerMoveDirection = 'up' | 'down';

/** Top first, matching the item entries of MAP_LAYERS. */
export const DEFAULT_LAYER_ORDER: LayerOrder = Object.freeze([...ITEM_LAYERS]);

export function isItemLayer(value: unknown): value is ItemLayer {
  return ITEM_LAYERS.some((id) => id === value);
}

/**
 * Five distinct item IDs, or a legacy order: four IDs without Resources, or the three IDs without
 * Resources and Regions. normalizeLayerOrder fills in what a legacy order lacks.
 */
export function isLayerOrder(value: unknown): value is LayerOrder {
  if (!Array.isArray(value) || value.length < 3 || value.length > ITEM_LAYERS.length) return false;
  const seen = new Set<ItemLayer>();
  for (let i = 0; i < value.length; i++) {
    const id: unknown = value[i];
    if (!isItemLayer(id) || seen.has(id)) return false;
    seen.add(id);
  }
  if (value.length === ITEM_LAYERS.length) return true;
  return !seen.has('resources') && (value.length === 4 || !seen.has('regions'));
}

/**
 * The full order of a valid order: a legacy order gets Regions at the bottom and Resources directly
 * above Symbols. A fresh array.
 */
export function normalizeLayerOrder(order: LayerOrder): ItemLayer[] {
  const next = order.includes('regions') ? [...order] : [...order, 'regions' as const];
  if (!next.includes('resources')) next.splice(next.indexOf('symbols'), 0, 'resources');
  return next;
}

/**
 * The shortest order that normalises back to the order: without Resources while it sits directly above
 * Symbols, so a project without a moved Resources layer keeps writing the order of earlier versions.
 * A fresh array.
 */
export function compactLayerOrder(order: LayerOrder): ItemLayer[] {
  const full = normalizeLayerOrder(order);
  const resources = full.indexOf('resources');
  return full[resources + 1] === 'symbols' ? full.filter((id) => id !== 'resources') : full;
}

/**
 * True only when the order lists exactly the default ids in the default positions. The one shared
 * default check of the store setter and the project file, so files with the default order stay unchanged.
 */
export function isDefaultLayerOrder(order: readonly unknown[]): boolean {
  return isLayerOrder(order) && normalizeLayerOrder(order).every((id, i) => id === DEFAULT_LAYER_ORDER[i]);
}

/** The order of a project's own, valid settings.layerOrder as a fresh array; anything else gives the default. */
export function projectLayerOrder(project: Pick<MapProject, 'settings'> | null | undefined): ItemLayer[] {
  try {
    const settings = (project as { settings?: unknown } | null | undefined)?.settings;
    if (typeof settings === 'object' && settings !== null && Object.prototype.hasOwnProperty.call(settings, 'layerOrder')) {
      const value = (settings as Record<string, unknown>)['layerOrder'];
      if (isLayerOrder(value)) return normalizeLayerOrder(value);
    }
  } catch {
    // A hostile getter falls back to the default.
  }
  return [...DEFAULT_LAYER_ORDER];
}

/**
 * Stores a fresh compact copy (compactLayerOrder) of a valid non-default order, deletes the key for the default and ignores invalid
 * input. No other setting is touched.
 */
export function setProjectLayerOrder(project: Pick<MapProject, 'settings'>, order: unknown): void {
  if (!isLayerOrder(order)) return;
  if (isDefaultLayerOrder(order)) delete project.settings.layerOrder;
  else project.settings.layerOrder = compactLayerOrder(order);
}

/**
 * The order with the layer swapped with its neighbour in the direction ('up' is towards the top), as a
 * fresh array. Null for any no-op or invalid input: up at the top, down at the bottom, a layer that is
 * not an item layer, an unknown direction or an invalid order. Never mutates the input.
 */
export function moveLayerInOrder(order: unknown, layer: unknown, direction: unknown): ItemLayer[] | null {
  if (!isLayerOrder(order) || !isItemLayer(layer)) return null;
  if (direction !== 'up' && direction !== 'down') return null;
  const next = normalizeLayerOrder(order);
  const index = next.indexOf(layer);
  const other = direction === 'up' ? index - 1 : index + 1;
  if (other < 0 || other >= next.length) return null;
  [next[index], next[other]] = [next[other], next[index]];
  return next;
}

/** The Layers list rows top to bottom: the item order, then Land and Water. Invalid input gives the default. */
export function layerListOrder(order: unknown): MapLayer[] {
  const items = isLayerOrder(order) ? normalizeLayerOrder(order) : DEFAULT_LAYER_ORDER;
  return [...items, 'land', 'water'];
}

/** One step of the shared drawing sequence between the coastline and the frame lines. */
export type ItemDrawStep = ItemLayer | 'compass' | 'margin';

/**
 * The bottom-to-top drawing sequence between the coastline (drawn before) and the frame lines (drawn
 * after): the item layers in reverse order, the compass rose directly under the topmost item layer and
 * the margin paper directly under the labels. With Labels on top this gives compass, margin, labels, as
 * in T3. Resources is left out when placing the compass and is then drawn directly above the layer under
 * it, so a map whose Resources layer sits above Symbols keeps every other step where it was before the
 * layer existed. Invalid input gives the default sequence. A fresh array.
 */
export function itemDrawSteps(order: unknown): ItemDrawStep[] {
  const full = isLayerOrder(order) ? normalizeLayerOrder(order) : [...DEFAULT_LAYER_ORDER];
  const items = full.filter((id) => id !== 'resources');
  const steps: ItemDrawStep[] = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const layer = items[i];
    if (i === 0) steps.push('compass');
    if (layer === 'labels') steps.push('margin');
    steps.push(layer);
  }
  const below = full[full.indexOf('resources') + 1];
  steps.splice(below === undefined ? 0 : steps.indexOf(below) + 1, 0, 'resources');
  return steps;
}
