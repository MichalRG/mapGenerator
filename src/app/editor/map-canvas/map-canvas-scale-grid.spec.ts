import { ComponentFixture, TestBed } from '@angular/core/testing';
import { mapToScreen, type Point } from '../../map/coordinates';
import { MAP_LAYERS } from '../../map/layers';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { EditorStore, type MapScaleGridChoice } from '../editor-store';
import { MapCanvas } from './map-canvas';

/**
 * The Measure tool and the grid on a mounted canvas (a recording 2D context is forced, so Konva builds
 * its layers under jsdom): measuring never changes the document, and no layer toggle hides the grid.
 */

const frames = vi.hoisted(() => {
  const pending = new Map<number, FrameRequestCallback>();
  let next = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = ++next;
    pending.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    pending.delete(id);
  });
  return {
    pending,
    fire() {
      for (const [id, callback] of [...pending]) if (pending.delete(id)) callback(0);
    },
  };
});

type LoggedOp = [string, ...unknown[]];
const logs = new Map<HTMLCanvasElement, LoggedOp[]>();

function contextFor(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const log: LoggedOp[] = [];
  logs.set(canvas, log);
  const state: Record<string, unknown> = { canvas, fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, globalAlpha: 1 };
  const image = (w: unknown, h: unknown) => ({ width: Number(w), height: Number(h), data: new Uint8ClampedArray(Number(w) * Number(h) * 4), colorSpace: 'srgb' });
  const methods: Record<string, (...args: unknown[]) => unknown> = {
    createImageData: image,
    getImageData: (_x, _y, w, h) => image(w, h),
    measureText: (text) => ({ width: String(text).length * 8 }),
    createPattern: () => ({}),
    getLineDash: () => [],
    isPointInPath: () => false,
  };
  return new Proxy(state, {
    get: (target, key) => {
      if (key in target) return target[String(key)];
      const name = String(key);
      const method = methods[name];
      return (...args: unknown[]) => {
        log.push([name, ...args]);
        return method?.(...args);
      };
    },
    set: (target, key, value) => {
      log.push([`set:${String(key)}`, value]);
      target[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

interface LayerProbe {
  getCanvas(): { _canvas: HTMLCanvasElement };
}
interface GroupProbe {
  itemGroups: Record<string, { visible(): boolean } | null>;
  itemLayer: LayerProbe | null;
  overlayLayer: LayerProbe | null;
}

describe('MapCanvas Measure tool and grid', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let choice: MapScaleGridChoice;
  let host: HTMLElement;

  function drain(): void {
    for (let n = 0; n < 20 && frames.pending.size; n++) frames.fire();
  }

  function pointer(type: string, point: Point): void {
    const screen = mapToScreen(store.view(), point);
    const event = new Event(type, { bubbles: true, cancelable: true });
    const values: Record<string, unknown> = {
      clientX: screen.x, clientY: screen.y, button: 0, buttons: type === 'pointerup' ? 0 : 1,
      pointerId: 1, isPrimary: true, pointerType: 'mouse',
    };
    for (const [name, value] of Object.entries(values)) Object.defineProperty(event, name, { value });
    host.dispatchEvent(event);
  }

  beforeEach(async () => {
    frames.pending.clear();
    logs.clear();
    const contexts = new Map<HTMLCanvasElement, CanvasRenderingContext2D>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let context = contexts.get(this);
      if (!context) {
        context = contextFor(this);
        contexts.set(this, context);
      }
      return context as never;
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(480);
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    choice = store as unknown as MapScaleGridChoice;
    store.loadProject(createMapProject({ width: 2048, height: 1024 }));
    fixture = TestBed.createComponent(MapCanvas);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    host = (fixture.nativeElement as HTMLElement).querySelector('.konvajs-content')!.parentElement!;
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 480, width: 640, height: 480, toJSON: () => ({}),
    });
    drain();
  });

  afterEach(() => {
    fixture?.destroy();
    drain();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });
  afterAll(() => vi.unstubAllGlobals());

  it('shows the dragged distance and changes no symbol, path, label, region or terrain, nor the dirty flag', () => {
    choice.setMapScale({ distance: 512, unit: 'km' });
    store.markDocumentSaved(store.documentRevision());
    const before = serializeProject(store.project);
    store.selectTool('measure');
    pointer('pointerdown', { x: 100, y: 100 });
    pointer('pointermove', { x: 400, y: 500 });
    expect(store.statusText()).toBe('Measure: 125 km');
    pointer('pointerup', { x: 400, y: 500 });
    expect(choice.measurement()?.text).toBe('125 km');
    expect(serializeProject(store.project)).toBe(before);
    expect(store.documentDirty()).toBe(false);
    expect(store.canUndo()).toBe(false);
    // The measurement stays after the release, and a later move does not stretch it.
    pointer('pointermove', { x: 900, y: 900 });
    expect(choice.measurement()?.text).toBe('125 km');
  });

  it('draws the grid and the scale bar on the items layer and the measurement on the overlay', () => {
    const probe = fixture.componentInstance as unknown as GroupProbe;
    const itemLog = logs.get(probe.itemLayer!.getCanvas()._canvas)!;
    const overlayLog = logs.get(probe.overlayLayer!.getCanvas()._canvas)!;
    choice.setMapScale({ distance: 512, unit: 'km' });
    choice.setScaleBar(true);
    choice.setGrid({ shape: 'square', size: 100 });
    itemLog.length = 0;
    store.setLayerVisible('labels', false);
    drain();
    const alphaAt = itemLog.findIndex((op) => op[0] === 'set:globalAlpha' && op[1] === 0.35);
    expect(alphaAt).toBeGreaterThanOrEqual(0);
    expect(itemLog.slice(alphaAt).filter((op) => op[0] === 'moveTo').length).toBeGreaterThanOrEqual(21 + 11);
    expect(itemLog.slice(alphaAt).some((op) => op[0] === 'stroke')).toBe(true);
    expect(itemLog.some((op) => op[0] === 'fillText' && op[1] === '100 km')).toBe(true);
    store.selectTool('measure');
    overlayLog.length = 0;
    pointer('pointerdown', { x: 100, y: 100 });
    pointer('pointermove', { x: 400, y: 500 });
    drain();
    expect(overlayLog.some((op) => op[0] === 'fillText' && op[1] === '125 km')).toBe(true);
  });

  it('keeps the grid group visible while any layer is hidden', () => {
    choice.setGrid({ shape: 'square', size: 100 });
    const groups = (fixture.componentInstance as unknown as GroupProbe).itemGroups;
    expect(groups['grid']).not.toBeNull();
    for (const layer of MAP_LAYERS) {
      store.setLayerVisible(layer, false);
      expect(groups['grid']?.visible(), layer).toBe(true);
    }
    for (const layer of MAP_LAYERS) store.setLayerVisible(layer, true);
    expect(groups['grid']?.visible()).toBe(true);
  });
});
