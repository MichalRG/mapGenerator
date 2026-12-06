import type { MapLayer } from './layers';
import { RESOURCE_KIND_IDS } from './symbol-categories';
import { isCrestItem } from './crests';

/**
 * The Resources layer's kinds (wood, stone, iron …): small round badge symbols stored in
 * project.symbols like every other built-in kind, but drawn, hidden and locked with their own map layer.
 * Also the per-item layer helpers shared with the Crests layer (crests.ts).
 * Pure TypeScript: no DOM, Angular or Konva; imports no runtime symbol module, so symbols.ts and
 * symbol-art.ts can import it.
 */

/** The fifteen resource kinds, in picker order (listed in symbol-categories.ts, which must stay import-free). */
export const RESOURCE_KINDS = RESOURCE_KIND_IDS;

export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export const RESOURCE_LABELS: Readonly<Record<ResourceKind, string>> = {
  'resource-wood': 'Wood',
  'resource-stone': 'Stone',
  'resource-iron': 'Iron',
  'resource-gold': 'Gold',
  'resource-coal': 'Coal',
  'resource-diamond': 'Diamond',
  'resource-wheat': 'Wheat',
  'resource-rice': 'Rice',
  'resource-fish': 'Fish',
  'resource-salt': 'Salt',
  'resource-grapes': 'Grapes',
  'resource-horses': 'Horses',
  'resource-pigs': 'Pigs',
  'resource-cattle': 'Cattle',
  'resource-sheep': 'Sheep',
};

export const DEFAULT_RESOURCE_KIND: ResourceKind = 'resource-wood';

/** Radius of the round badge in design units (the 64-unit symbol box), its ink ring included. */
export const RESOURCE_BADGE_RADIUS = 13;

const KIND_SET: ReadonlySet<string> = new Set(RESOURCE_KINDS);

export function isResourceKind(value: unknown): value is ResourceKind {
  return typeof value === 'string' && KIND_SET.has(value);
}

/** The item layers that draw placed symbols: Symbols, Resources and Crests. */
export type SymbolItemLayer = Extract<MapLayer, 'symbols' | 'resources' | 'crests'>;

/** The map layer that draws, hides and locks a placed item: Crests, Resources or Symbols. */
export function symbolItemLayer(symbol: { readonly kind: string; readonly crest?: boolean }): SymbolItemLayer {
  return isCrestItem(symbol) ? 'crests' : isResourceKind(symbol.kind) ? 'resources' : 'symbols';
}

/**
 * Whether a point in design units relative to the badge centre (unscaled, unrotated) hits a resource
 * badge; undefined for any other kind, which keeps its own hit test.
 */
export function resourceContainsPoint(kind: string, x: number, y: number, tolerance: number): boolean | undefined {
  if (!isResourceKind(kind)) return undefined;
  return Math.hypot(x, y) <= RESOURCE_BADGE_RADIUS + tolerance;
}

/**
 * The items one layer draws: the resources for Resources, the crests for Crests, every other symbol for
 * Symbols. For Symbols the list itself is returned while it holds no resource or crest, so maps without
 * them draw as before.
 */
export function layerSymbols<T extends { readonly kind: string; readonly crest?: boolean }>(symbols: readonly T[], layer: SymbolItemLayer): readonly T[] {
  if (layer !== 'symbols') return symbols.filter((s) => symbolItemLayer(s) === layer);
  return symbols.some((s) => symbolItemLayer(s) !== 'symbols') ? symbols.filter((s) => symbolItemLayer(s) === 'symbols') : symbols;
}
