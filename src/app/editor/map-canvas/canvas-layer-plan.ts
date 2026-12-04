import { itemDrawSteps, type ItemDrawStep } from '../../map/layer-order';

/**
 * The Konva layer plan of MapCanvas (P1 DEBT D3a), pure: no Konva, DOM or Angular.
 *
 * Four layers, bottom to top: the terrain raster with the hidden-terrain masks (no image smoothing),
 * the coastline with the paper look, the items (one group per item draw step, then the frame lines on
 * top), and the on-screen overlay. No group is cached or isolated (A2), so every zoom draws the same
 * pixels as before. The fifth layer Konva allows without a warning is left free for D3b.
 */

/** Konva logs a layer-count warning once a stage has more layers than this. */
export const MAX_CANVAS_LAYERS = 5;

export type CanvasLayerId = 'terrain' | 'coastline' | 'items' | 'overlay';

/** One Konva group inside the items layer. */
export type ItemGroupId = ItemDrawStep | 'grid' | 'scale-bar' | 'legend' | 'frame';

export type CanvasContent = 'raster' | 'land-mask' | 'water-mask' | 'coastline' | ItemGroupId | 'overlay';

export interface CanvasLayerPlanEntry {
  readonly id: CanvasLayerId;
  readonly imageSmoothing: boolean;
  /** Bottom to top. */
  readonly contents: readonly CanvasContent[];
}

/**
 * The groups of the items layer, bottom to top: the item draw steps, the grid and the scale bar, the
 * legend, then the frame lines. A fresh array.
 */
export function itemGroupOrder(order: unknown): ItemGroupId[] {
  return [...itemDrawSteps(order), 'grid', 'scale-bar', 'legend', 'frame'];
}

/** The layers bottom to top for an item layer order (invalid input gives the default order). Fresh arrays. */
export function canvasLayerPlan(order: unknown): CanvasLayerPlanEntry[] {
  return [
    { id: 'terrain', imageSmoothing: false, contents: ['raster', 'land-mask', 'water-mask'] },
    { id: 'coastline', imageSmoothing: true, contents: ['coastline'] },
    { id: 'items', imageSmoothing: true, contents: itemGroupOrder(order) },
    { id: 'overlay', imageSmoothing: true, contents: ['overlay'] },
  ];
}

/** A kind of change that MapCanvas redraws without rebuilding the whole map. */
export type CanvasChange = 'symbols' | 'paths' | 'labels' | 'regions' | 'icons' | 'region' | 'textures' | 'visibility' | 'order';

export interface CanvasRedraw {
  /** Layers drawn now (batchDraw). */
  readonly now: readonly CanvasLayerId[];
  /** Layers rebuilt and drawn at most once per animation frame. */
  readonly nextFrame: readonly CanvasLayerId[];
}

/** The layers a change redraws. Item changes never touch the terrain or the coastline. Fresh arrays. */
export function canvasRedrawTargets(change: CanvasChange): CanvasRedraw {
  switch (change) {
    case 'symbols':
    case 'paths':
    case 'labels':
    case 'regions':
      return { now: ['items', 'overlay'], nextFrame: [] };
    case 'icons':
    case 'order':
      return { now: ['items'], nextFrame: [] };
    case 'region':
      return { now: ['terrain'], nextFrame: ['coastline'] };
    case 'textures':
      return { now: ['coastline', 'items'], nextFrame: [] };
    case 'visibility':
      return { now: ['terrain', 'coastline', 'items', 'overlay'], nextFrame: [] };
    default:
      return { now: [], nextFrame: [] };
  }
}
