import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { EditorStore } from '../editor-store';
import { IconImages } from '../icon-images';
import type { ToolId } from '../tools';
import { MapCanvas } from './map-canvas';

/**
 * Under jsdom the 2D context is null, so MapCanvas builds no stage, layer or group. These specs pin what
 * jsdom can show (D3a): item edits start no raster, coastline, paper look or pattern rebuild, and every
 * store stream is a safe no-op, before and after the canvas is destroyed.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}
const nextMacrotask = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));
const tid = (id: string): ToolId => id as unknown as ToolId;
const REBUILD_NAMES = ['redrawWholeMap', 'rebuildRaster', 'rebuildCoastline', 'refreshCoastline', 'rebuildGrainPattern', 'syncTexturePatterns'];

describe('MapCanvas item edits and streams without a 2D context (D3a)', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    store = TestBed.inject(EditorStore);
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts no raster, coastline or pattern rebuild for symbol, path and label edits', () => {
    const instance = fixture.componentInstance as unknown as Record<string, () => void>;
    const spies = REBUILD_NAMES.filter((n) => typeof instance[n] === 'function').map((n) => ({ n, spy: vi.spyOn(instance, n) }));
    expect(spies.map((s) => s.n)).toContain('redrawWholeMap');

    store.selectTool(tid('place-symbol'));
    store.placeSymbol({ x: 200, y: 200 });
    store.selectTool(tid('select-symbol'));
    store.selectSymbolAt({ x: 200, y: 200 });
    store.dragSymbol({ x: 260, y: 240 });
    store.endSymbolDrag();
    expect(store.project.symbols.length).toBe(1);
    store.setSymbolScale(2);
    store.deleteSelectedSymbol();
    store.selectTool(tid('place-symbol'));
    store.placeSymbol({ x: 300, y: 300 });
    store.selectTool(tid('erase-symbol'));
    store.eraseSymbolAt({ x: 300, y: 300 });

    store.selectTool(tid('draw-path'));
    store.addPathPoint({ x: 100, y: 100 });
    store.addPathPoint({ x: 400, y: 200 });
    store.cancelPath();
    store.addPathPoint({ x: 100, y: 100 });
    store.addPathPoint({ x: 400, y: 200 });
    expect(store.finishPath()).toBe(true);
    expect(store.project.paths.length).toBe(1);

    store.selectTool(tid('add-label'));
    store.placeLabel({ x: 500, y: 500 });
    expect(store.project.labels.length).toBe(1);
    store.selectTool(tid('select-label'));
    store.selectLabelAt({ x: 500, y: 500 });
    store.dragLabel({ x: 520, y: 520 });
    store.endLabelDrag();
    store.setLabelSize(40);
    store.selectTool(tid('erase-label'));
    store.eraseLabelAt({ x: 520, y: 520 });

    for (const { n, spy } of spies) expect(spy.mock.calls.length, n).toBe(0);
  });

  it('survives every stream event and an icon decode, before and after destroy', async () => {
    store.selectTool(tid('place-symbol'));
    store.placeSymbol({ x: 200, y: 200 });
    expect(store.project.symbols.length).toBe(1);
    const images = TestBed.inject(IconImages);
    const streams = [
      store.regionChanged,
      store.symbolsChanged,
      store.pathsChanged,
      store.labelsChanged,
      store.projectReplaced,
      store.themeChanged,
      store.decorationsChanged,
      store.layersChanged,
      store.layerOrderChanged,
      images.changed,
    ];
    expect(streams.every((s) => typeof s.subscribe === 'function')).toBe(true);

    expect(store.setTheme('parchment')).toBe(true);
    expect(store.setBorderFrame(true)).toBe(true);
    store.setLayerVisible('paths', false);
    store.moveLayer('symbols', 'up');
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    await nextMacrotask();
    await settle(fixture);

    fixture.destroy();
    expect(() => {
      store.setTheme('monochrome');
      store.setCompassRose(true);
      store.setLayerVisible('paths', true);
      store.moveLayer('symbols', 'down');
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 50, y: 50 });
      store.loadProject(createMapProject({ width: 256, height: 256 }));
    }).not.toThrow();
    await nextMacrotask();
  });
});
