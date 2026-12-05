import { itemDrawSteps } from '../../map/layer-order';
import {
  MAX_CANVAS_LAYERS,
  canvasLayerPlan,
  canvasRedrawTargets,
  itemGroupOrder,
  type CanvasChange,
  type CanvasLayerPlanEntry,
} from './canvas-layer-plan';

const VALID_ORDERS: readonly (readonly string[])[] = [
  ['labels', 'symbols', 'paths', 'regions'],
  ['labels', 'paths', 'symbols', 'regions'],
  ['symbols', 'labels', 'paths', 'regions'],
  ['symbols', 'paths', 'labels', 'regions'],
  ['paths', 'labels', 'symbols', 'regions'],
  ['paths', 'symbols', 'labels', 'regions'],
  ['labels', 'symbols', 'regions', 'paths'],
  ['labels', 'paths', 'regions', 'symbols'],
  ['labels', 'regions', 'symbols', 'paths'],
  ['labels', 'regions', 'paths', 'symbols'],
  ['symbols', 'labels', 'regions', 'paths'],
  ['symbols', 'paths', 'regions', 'labels'],
  ['symbols', 'regions', 'labels', 'paths'],
  ['symbols', 'regions', 'paths', 'labels'],
  ['paths', 'labels', 'regions', 'symbols'],
  ['paths', 'symbols', 'regions', 'labels'],
  ['paths', 'regions', 'labels', 'symbols'],
  ['paths', 'regions', 'symbols', 'labels'],
  ['regions', 'labels', 'symbols', 'paths'],
  ['regions', 'labels', 'paths', 'symbols'],
  ['regions', 'symbols', 'labels', 'paths'],
  ['regions', 'symbols', 'paths', 'labels'],
  ['regions', 'paths', 'labels', 'symbols'],
  ['regions', 'paths', 'symbols', 'labels'],
];
const INVALID_ORDERS: readonly unknown[] = [undefined, ['labels', 'labels', 'paths'], ['labels', 'symbols', 'rivers']];
const DEFAULT_ITEMS = ['regions', 'paths', 'symbols', 'resources', 'crests', 'compass', 'margin', 'labels', 'grid', 'scale-bar', 'legend', 'frame'];

const plan = (order: unknown): CanvasLayerPlanEntry[] => canvasLayerPlan(order);
const layerIds = (order: unknown): string[] => plan(order).map((entry) => entry.id);
const itemsContents = (order: unknown): string[] => {
  const entry = plan(order).find((e) => e.id === 'items');
  return entry ? [...entry.contents] : [];
};
const targets = (change: string): { now: string[]; nextFrame: string[] } => {
  const redraw = canvasRedrawTargets(change as CanvasChange);
  return { now: [...redraw.now], nextFrame: [...redraw.nextFrame] };
};

describe('canvas layer plan', () => {
  it('allows at most five layers, for every valid and invalid item order', () => {
    expect(MAX_CANVAS_LAYERS).toBe(5);
    for (const order of [...VALID_ORDERS, ...INVALID_ORDERS]) {
      const count = plan(order).length;
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(5);
    }
  });

  it('stacks terrain, coastline, items and overlay, bottom to top', () => {
    expect(layerIds(undefined)).toEqual(['terrain', 'coastline', 'items', 'overlay']);
    const entries = plan(undefined);
    expect([...entries[0].contents]).toEqual(['raster', 'land-mask', 'water-mask']);
    expect([...entries[1].contents]).toEqual(['coastline']);
    expect([...entries[3].contents]).toEqual(['overlay']);
  });

  it('turns image smoothing off only on the terrain layer', () => {
    for (const entry of plan(undefined)) {
      expect(entry.imageSmoothing, entry.id).toBe(entry.id !== 'terrain');
    }
  });

  it('stacks the items for the order labels, symbols, paths', () => {
    expect(itemsContents(VALID_ORDERS[0])).toEqual([...itemDrawSteps(VALID_ORDERS[0]), 'grid', 'scale-bar', 'legend', 'frame']);
    expect(itemGroupOrder(VALID_ORDERS[0])).toEqual([...itemDrawSteps(VALID_ORDERS[0]), 'grid', 'scale-bar', 'legend', 'frame']);
  });
  it('stacks the items for the order labels, paths, symbols', () => {
    expect(itemsContents(VALID_ORDERS[1])).toEqual([...itemDrawSteps(VALID_ORDERS[1]), 'grid', 'scale-bar', 'legend', 'frame']);
    expect(itemGroupOrder(VALID_ORDERS[1])).toEqual([...itemDrawSteps(VALID_ORDERS[1]), 'grid', 'scale-bar', 'legend', 'frame']);
  });
  it('stacks the items for the order symbols, labels, paths', () => {
    expect(itemsContents(VALID_ORDERS[2])).toEqual([...itemDrawSteps(VALID_ORDERS[2]), 'grid', 'scale-bar', 'legend', 'frame']);
    expect(itemGroupOrder(VALID_ORDERS[2])).toEqual([...itemDrawSteps(VALID_ORDERS[2]), 'grid', 'scale-bar', 'legend', 'frame']);
  });
  it('stacks the items for the order symbols, paths, labels', () => {
    expect(itemsContents(VALID_ORDERS[3])).toEqual([...itemDrawSteps(VALID_ORDERS[3]), 'grid', 'scale-bar', 'legend', 'frame']);
    expect(itemGroupOrder(VALID_ORDERS[3])).toEqual([...itemDrawSteps(VALID_ORDERS[3]), 'grid', 'scale-bar', 'legend', 'frame']);
  });
  it('stacks the items for the order paths, labels, symbols', () => {
    expect(itemsContents(VALID_ORDERS[4])).toEqual([...itemDrawSteps(VALID_ORDERS[4]), 'grid', 'scale-bar', 'legend', 'frame']);
    expect(itemGroupOrder(VALID_ORDERS[4])).toEqual([...itemDrawSteps(VALID_ORDERS[4]), 'grid', 'scale-bar', 'legend', 'frame']);
  });
  it('stacks the items for the order paths, symbols, labels', () => {
    expect(itemsContents(VALID_ORDERS[5])).toEqual([...itemDrawSteps(VALID_ORDERS[5]), 'grid', 'scale-bar', 'legend', 'frame']);
    expect(itemGroupOrder(VALID_ORDERS[5])).toEqual([...itemDrawSteps(VALID_ORDERS[5]), 'grid', 'scale-bar', 'legend', 'frame']);
  });

  it('gives the default item stacking for an undefined order', () => {
    expect(itemsContents(undefined)).toEqual(DEFAULT_ITEMS);
    expect(itemGroupOrder(undefined)).toEqual(DEFAULT_ITEMS);
  });
  it('gives the default item stacking for an order with a duplicate entry', () => {
    expect(itemsContents(INVALID_ORDERS[1])).toEqual(DEFAULT_ITEMS);
    expect(itemGroupOrder(INVALID_ORDERS[1])).toEqual(DEFAULT_ITEMS);
  });
  it('gives the default item stacking for an order with an unknown id', () => {
    expect(itemsContents(INVALID_ORDERS[2])).toEqual(DEFAULT_ITEMS);
    expect(itemGroupOrder(INVALID_ORDERS[2])).toEqual(DEFAULT_ITEMS);
  });

  it('holds every item step and the frame exactly once, only in the items layer', () => {
    for (const order of VALID_ORDERS) {
      const all = plan(order).flatMap((entry) => entry.contents.map((content) => `${entry.id}:${content}`));
      for (const step of ['regions', 'paths', 'symbols', 'labels', 'compass', 'margin', 'grid', 'scale-bar', 'legend', 'frame']) {
        expect(all.filter((c) => c.endsWith(`:${step}`)), step).toEqual([`items:${step}`]);
      }
    }
  });

  it('draws the same sequence as Export PNG: raster, coastline, the item steps, the frame lines', () => {
    for (const order of VALID_ORDERS) {
      const sequence = plan(order)
        .filter((entry) => entry.id !== 'overlay')
        .flatMap((entry) => [...entry.contents])
        .filter((content) => content !== 'land-mask' && content !== 'water-mask');
      expect(sequence, order.join()).toEqual(['raster', 'coastline', ...itemDrawSteps(order), 'grid', 'scale-bar', 'legend', 'frame']);
    }
  });

  it('returns fresh arrays on every call', () => {
    const first = plan(undefined);
    (first as unknown[]).length = 0;
    expect(plan(undefined).length).toBeGreaterThan(0);
    const group = itemGroupOrder(undefined);
    group.length = 0;
    expect(itemGroupOrder(undefined)).toEqual(DEFAULT_ITEMS);
  });

  it('redraws the items and the overlay for a symbol change', () => {
    expect(targets('symbols')).toEqual({ now: ['items', 'overlay'], nextFrame: [] });
  });
  it('redraws the items and the overlay for a path change', () => {
    expect(targets('paths')).toEqual({ now: ['items', 'overlay'], nextFrame: [] });
  });
  it('redraws the items and the overlay for a label change', () => {
    expect(targets('labels')).toEqual({ now: ['items', 'overlay'], nextFrame: [] });
  });
  it('redraws only the items for an icon decode', () => {
    expect(targets('icons')).toEqual({ now: ['items'], nextFrame: [] });
  });
  it('redraws the terrain now and the coastline once per frame for a terrain region change', () => {
    expect(targets('region')).toEqual({ now: ['terrain'], nextFrame: ['coastline'] });
  });
  it('redraws the coastline and the items for a texture change', () => {
    expect(targets('textures')).toEqual({ now: ['coastline', 'items'], nextFrame: [] });
  });
  it('redraws every layer for a visibility change', () => {
    const redraw = targets('visibility');
    expect([...redraw.now].sort()).toEqual(['coastline', 'items', 'overlay', 'terrain']);
    expect(redraw.nextFrame).toEqual([]);
  });
  it('redraws only the items for a layer move', () => {
    expect(targets('order')).toEqual({ now: ['items'], nextFrame: [] });
  });
  it('never redraws the terrain or the coastline for an item change', () => {
    for (const change of ['symbols', 'paths', 'labels', 'icons']) {
      const redraw = targets(change);
      expect([...redraw.now, ...redraw.nextFrame], change).not.toContain('terrain');
      expect([...redraw.now, ...redraw.nextFrame], change).not.toContain('coastline');
    }
  });
});
