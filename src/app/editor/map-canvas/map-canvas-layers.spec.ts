import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAP_LAYERS, setProjectLayerHidden } from '../../map/layers';
import { createMapProject } from '../../map/map-project';
import { EditorStore, type LayerVisibility } from '../editor-store';
import type { ToolId } from '../tools';
import { MapCanvas } from './map-canvas';

/**
 * Under jsdom the 2D context is null, so MapCanvas builds no Konva layers: the pixels, the layer
 * visibility and the hidden-area masks are checked in the browser check. These specs pin what jsdom can
 * show (P1 LAYERS L1, AC22): a visibility change is a safe no-op that never throws, not even on a later
 * tick, after a project replacement or after destroy, and it never starts a rebuild of the raster, the
 * coastline, the paper look or the texture patterns. Rebuilds are observed by spying on the canvas'
 * own rebuild routines; a routine that a refactor renames is skipped, never faked.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

/** RxJS 7 reports a throwing subscriber on a later macrotask; the run fails on any unhandled error. */
const nextMacrotask = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

const tid = (id: string): ToolId => id as unknown as ToolId;

interface SpyRecord {
  name: string;
  spy: { mock: { calls: unknown[][] } };
}

const REBUILDS = ['redrawWholeMap', 'rebuildRaster', 'rebuildCoastline', 'refreshCoastline', 'rebuildGrainPattern', 'syncTexturePatterns'];

describe('MapCanvas with layer visibility (jsdom, 2D context forced to null)', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let vis: LayerVisibility;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    store = TestBed.inject(EditorStore);
    vis = store as unknown as LayerVisibility;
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

  it('hides and shows every layer without throwing, synchronously or on a later tick', async () => {
    for (const id of MAP_LAYERS) {
      expect(() => vis.setLayerVisible(id, false), `hide ${id}`).not.toThrow();
      expect(vis.isLayerHidden(id), `hidden ${id}`).toBe(true);
    }
    for (const id of MAP_LAYERS) {
      expect(() => vis.setLayerVisible(id, true), `show ${id}`).not.toThrow();
      expect(vis.isLayerHidden(id), `shown ${id}`).toBe(false);
    }
    await nextMacrotask();
    await settle(fixture);
  });

  it('starts no rebuild of the raster, the coastline, the paper look or the texture patterns on a toggle', () => {
    const spies = spyOnRebuilds();
    // The whole-map redraw is the one routine that every frozen spec already pins, so it is always watched.
    expect(spies.map((s) => s.name)).toContain('redrawWholeMap');
    for (const id of MAP_LAYERS) {
      expect(vis.setLayerVisible(id, false), `hide ${id}`).toBe(true);
      expect(vis.setLayerVisible(id, true), `show ${id}`).toBe(true);
    }
    for (const { name, spy } of spies) expect(spy.mock.calls.length, name).toBe(0);
  });

  it('toggles while a path draft is open and while a symbol is selected without throwing', async () => {
    store.selectTool(tid('draw-path'));
    store.addPathPoint({ x: 100, y: 100 });
    store.addPathPoint({ x: 300, y: 200 });
    expect(vis.setLayerVisible('paths', false)).toBe(true);
    await nextMacrotask();
    await settle(fixture);
    expect(store.draftPath()).not.toBeNull();
    store.cancelPath();

    store.selectTool(tid('place-symbol'));
    store.placeSymbol({ x: 200, y: 200 });
    store.selectTool(tid('select-symbol'));
    store.selectSymbolAt({ x: 200, y: 200 });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(0);
    expect(() => vis.setLayerVisible('symbols', false)).not.toThrow();
    expect(store.selectedSymbolIndex()).toBe(-1);
    await nextMacrotask();
    await settle(fixture);
  });

  it('replaces the project with and without hidden layers through the shared whole-map redraw, once each', async () => {
    const spies = spyOnRebuilds();
    const redraw = spies.find((s) => s.name === 'redrawWholeMap');
    expect(redraw).toBeDefined();
    expect(vis.setLayerVisible('land', false)).toBe(true);
    expect(redraw?.spy.mock.calls.length).toBe(0);

    const hiding = createMapProject({ width: 256, height: 256 });
    setProjectLayerHidden(hiding, 'water', true);
    expect(() => store.loadProject(hiding)).not.toThrow();
    expect([...vis.hiddenLayers()]).toEqual(['water']);
    expect(redraw?.spy.mock.calls.length).toBe(1);
    expect(() => store.newProject()).not.toThrow();
    expect([...vis.hiddenLayers()]).toEqual([]);
    expect(redraw?.spy.mock.calls.length).toBe(2);
    await nextMacrotask();
    await settle(fixture);
  });

  it('still toggles after a project replacement and after the canvas is destroyed', async () => {
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    expect(vis.setLayerVisible('labels', false)).toBe(true);
    fixture.destroy();
    expect(() => vis.setLayerVisible('labels', true)).not.toThrow();
    expect(() => vis.setLayerVisible('paths', false)).not.toThrow();
    expect(vis.isLayerHidden('labels')).toBe(false);
    expect(vis.isLayerHidden('paths')).toBe(true);
    await nextMacrotask();
  });
});
