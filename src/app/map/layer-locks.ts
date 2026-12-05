import { resolveCell, type Brush } from './brush';
import { TerrainCode } from './catalog';
import { MAP_LAYERS, mapLayerEntry, type MapLayer } from './layers';
import { crestsModeOf, type GenerationOptions } from './generation-options';

/**
 * Layer lock rules (P1 LAYERS L2): which terrain cells a brush may change while Land or Water is
 * locked, which locked layers block a generation, and the Generate message that names them.
 * Pure module: no DOM, Angular, Konva, Path2D or Image.
 */

/** Which terrain areas are locked; true means locked. */
export interface TerrainLocks {
  readonly land: boolean;
  readonly water: boolean;
}

export function terrainLocks(locked: readonly MapLayer[]): TerrainLocks {
  return { land: locked.includes('land'), water: locked.includes('water') };
}

/** The terrain area of a cell: Land cells belong to 'land', Water and Sea cells to 'water'. */
function terrainCellLayer(terrain: number): 'land' | 'water' {
  return terrain === TerrainCode.Land ? 'land' : 'water';
}

/**
 * Whether a brush may paint a cell: false when the cell's current area or the area of the brush
 * result is locked, also for a cell that the brush would not change (it stays as it is either way).
 */
export function isCellPaintAllowed(brush: Brush, terrain: number, biome: number, locks: TerrainLocks): boolean {
  if (!locks.land && !locks.water) return true;
  if (locks[terrainCellLayer(terrain)]) return false;
  return !locks[terrainCellLayer(resolveCell(brush, terrain, biome).terrain)];
}

/** What a generation request would change besides the terrain. */
export interface GenerationLockRequest {
  readonly rivers?: boolean;
  readonly settlements?: boolean;
  readonly roads?: boolean;
  readonly names?: boolean;
  /** The request adds decoration symbols. */
  readonly decorate: boolean;
  /** The request adds resources (the Resources layer). */
  readonly resources?: boolean;
  /** The request adds crests (the Crests layer): by the largest settlements, or per region or landmass. */
  readonly crests?: boolean;
  /** The request removes every symbol, path and label (a keep-off dialog generation). */
  readonly clearItems: boolean;
}

export function generationIntent(options: GenerationOptions, clearItems: boolean): GenerationLockRequest {
  const world = options.generator === 'world';
  const settlements = world && options.settlements !== 'none';
  const crests = crestsModeOf(options);
  return {
    decorate: options.decorate,
    clearItems,
    ...(options.resources !== undefined && options.resources !== 'none' &&
      (options.resourcePlacement !== 'settlements' || settlements) ? { resources: true } : {}),
    ...((settlements && crests === 'cities') || crests === 'regions' ? { crests: true } : {}),
    rivers: world && options.rivers !== 'none',
    settlements,
    roads: settlements && options.roads !== 'none',
    names: settlements && options.nameSettlements !== false,
  };
}

/**
 * The locked layers that block a generation, in MAP_LAYERS order: Land and Water always, Symbols when
 * the request decorates or clears items, Resources and Crests when it adds them or clears items, Paths and
 * Labels only when it clears items.
 */
export function generationBlockingLayers(locked: readonly MapLayer[], request: GenerationLockRequest): MapLayer[] {
  return MAP_LAYERS.filter((id) => {
    if (!locked.includes(id)) return false;
    if (id === 'land' || id === 'water') return true;
    if (id === 'symbols') return request.decorate || request.settlements === true || request.clearItems;
    if (id === 'resources') return request.resources === true || request.clearItems;
    if (id === 'crests') return request.crests === true || request.clearItems;
    if (id === 'paths') return request.rivers === true || request.roads === true || request.clearItems;
    return request.names === true || request.clearItems;
  });
}

/**
 * 'Map not generated: the Land layer is locked.' for one layer, '… the A and B layers are locked.' for
 * two and '… the A, B and C layers are locked.' for more, with the catalog labels; '' for none.
 */
export function generationLockedMessage(blocking: readonly MapLayer[]): string {
  const names = blocking.map((id) => mapLayerEntry(id)?.label ?? id);
  if (names.length === 0) return '';
  if (names.length === 1) return `Map not generated: the ${names[0]} layer is locked.`;
  const list = `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `Map not generated: the ${list} layers are locked.`;
}
