import { ComponentFixture, TestBed } from '@angular/core/testing';
import { setProjectLayerOrder } from '../../map/layer-order';
import { createMapProject } from '../../map/map-project';
import { EditorStore, type LayerOrdering } from '../editor-store';
import { MapCanvas } from './map-canvas';

/**
 * Under jsdom the 2D context is null, so MapCanvas builds no Konva layers: the real stacking of the
 * paths, symbols, labels, compass, margin paper and frame lines is checked in the browser check. These
 * specs pin what jsdom can show (P1 LAYERS L3, AC25): an order change is a safe no-op that never throws,
 * not even on a later tick, after a project replacement or after destroy, and it never starts a rebuild
 * of the raster, the coastline, the paper look or the texture patterns (a reorder changes no data).
 * Rebuilds are observed by spying on the canvas' own rebuild routines; a routine that a refactor renames
 * is skipped, never faked.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

/** RxJS 7 reports a throwing subscriber on a later macrotask; the run fails on any unhandled error. */
const nextMacrotask = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface SpyRecord {
  name: string;
  spy: { mock: { calls: unknown[][] } };
}

const REBUILDS = ['redrawWholeMap', 'rebuildRaster', 'rebuildCoastline', 'refreshCoastline', 'rebuildGrainPattern', 'syncTexturePatterns'];

const setStoredOrder = setProjectLayerOrder as unknown as (project: unknown, order: readonly string[]) => void;

describe('MapCanvas with a layer order change (jsdom, 2D context forced to null)', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let ord: LayerOrdering;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    store = TestBed.inject(EditorStore);
    ord = store as unknown as LayerOrdering;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function spyOnRebuilds(): SpyRecord[] {
    const instance = fixture.componentInstance as unknown as Record<string, unknown>;
    return REBUILDS.filter((name) => typeof instance[name] === 'function').map((name) => ({
      name,
      spy: vi.spyOn(instance as Record<string, () => void>, name),
    }));
  }

  it('moves every item layer up and down without throwing, synchronously or on a later tick', async () => {
    for (const layer of ['symbols', 'paths', 'paths', 'labels', 'symbols']) {
      expect(() => ord.moveLayer(layer, 'up'), `${layer} up`).not.toThrow();
    }
    for (const layer of ['labels', 'paths', 'symbols', 'symbols']) {
      expect(() => ord.moveLayer(layer, 'down'), `${layer} down`).not.toThrow();
    }
    expect(ord.moveLayer('paths', 'up')).toBeTypeOf('boolean');
    // Anchor: the moves really changed the order, so the canvas had something to react to.
    expect([...ord.layerOrder()]).not.toEqual(['labels', 'symbols', 'paths', 'regions']);
    await nextMacrotask();
    await settle(fixture);
  });

  it('starts no rebuild of the raster, the coastline, the paper look or the texture patterns on a move', () => {
    const spies = spyOnRebuilds();
    // The whole-map redraw is the one routine that every frozen spec already pins, so it is always watched.
    expect(spies.map((s) => s.name)).toContain('redrawWholeMap');
    // Six accepted moves that walk through several orders and end on the default.
    for (const [layer, direction] of [['symbols', 'up'], ['paths', 'up'], ['paths', 'up'], ['paths', 'down'], ['paths', 'down'], ['symbols', 'down']]) {
      expect(ord.moveLayer(layer, direction), `${layer} ${direction}`).toBe(true);
    }
    expect([...ord.layerOrder()]).toEqual(['labels', 'crests', 'resources', 'symbols', 'paths', 'regions']);
    for (const { name, spy } of spies) expect(spy.mock.calls.length, name).toBe(0);
  });

  it('replaces the project with a stored order through the shared whole-map redraw, once, and moves on afterwards', async () => {
    const spies = spyOnRebuilds();
    const redraw = spies.find((s) => s.name === 'redrawWholeMap');
    expect(redraw).toBeDefined();
    expect(ord.moveLayer('symbols', 'up')).toBe(true);
    expect(redraw?.spy.mock.calls.length).toBe(0);

    const ordered = createMapProject({ width: 256, height: 256 });
    setStoredOrder(ordered, ['paths', 'labels', 'symbols']);
    expect(() => store.loadProject(ordered)).not.toThrow();
    expect([...ord.layerOrder()]).toEqual(['paths', 'labels', 'crests', 'resources', 'symbols', 'regions']);
    expect(redraw?.spy.mock.calls.length).toBe(1);
    expect(ord.moveLayer('symbols', 'up')).toBe(true);
    expect(redraw?.spy.mock.calls.length).toBe(1);
    expect(() => store.newProject()).not.toThrow();
    expect([...ord.layerOrder()]).toEqual(['labels', 'crests', 'resources', 'symbols', 'paths', 'regions']);
    expect(redraw?.spy.mock.calls.length).toBe(2);
    await nextMacrotask();
    await settle(fixture);
  });

  it('still moves after a project replacement and after the canvas is destroyed, with no work and no throw', async () => {
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    expect(ord.moveLayer('labels', 'down')).toBe(true);
    const spies = spyOnRebuilds();
    fixture.destroy();
    expect(() => ord.moveLayer('labels', 'up')).not.toThrow();
    expect(() => ord.moveLayer('paths', 'up')).not.toThrow();
    expect([...ord.layerOrder()]).toEqual(['labels', 'crests', 'resources', 'paths', 'symbols', 'regions']);
    for (const { name, spy } of spies) expect(spy.mock.calls.length, name).toBe(0);
    await nextMacrotask();
  });
});
