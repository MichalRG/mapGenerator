import { ComponentFixture, TestBed } from '@angular/core/testing';
import { mapToScreen, type Point } from '../../map/coordinates';
import { createMapProject } from '../../map/map-project';
import { ROAD_COLOR } from '../../map/path-render';
import type { PlacedPath } from '../../map/paths';
import { serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { MapEditor } from '../map-editor/map-editor';
import { MapCanvas } from './map-canvas';

const frames = vi.hoisted(() => {
  const callbacks = new Map<number, FrameRequestCallback>();
  let serial = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callbacks.set(++serial, callback);
    return serial;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
  return {
    drain() {
      for (let turn = 0; turn < 30 && callbacks.size; turn++)
        for (const [id, callback] of [...callbacks]) if (callbacks.delete(id)) callback(0);
      expect(callbacks.size, 'W1 canvas frames drain').toBe(0);
    },
  };
});

interface FreehandCanvasEditor {
  setFreehandEnabled(enabled: boolean): void;
  setPathWobble(mode: 'off' | 'high'): void;
  freehandPathActive(): boolean;
  freehandPathPreview(): PlacedPath | null;
}
type DrawOp = [string, ...unknown[]];
function recording(canvas: HTMLCanvasElement, ops: DrawOp[]): CanvasRenderingContext2D {
  const state: Record<string, unknown> = { canvas };
  return new Proxy(state, {
    get(target, key) {
      if (key in target) return target[String(key)];
      if (key === 'createImageData' || key === 'getImageData')
        return (...args: number[]) => {
          const [width, height] = args.slice(-2);
          return { width, height, data: new Uint8ClampedArray(width * height * 4) };
        };
      if (key === 'measureText') return () => ({ width: 8 });
      if (key === 'getLineDash') return () => [];
      return (...args: unknown[]) => ops.push([String(key), ...args]);
    },
    set(target, key, value) {
      target[String(key)] = value;
      ops.push([`set:${String(key)}`, value]);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

describe('W1 mounted canvas drawing contracts', () => {
  let fixture: ComponentFixture<MapCanvas>, store: EditorStore, root: HTMLElement, host: HTMLElement;
  let contexts: Map<HTMLCanvasElement, CanvasRenderingContext2D>, ops: DrawOp[], keys: MapEditor;
  const from = { x: 100, y: 120 }, bend = { x: 200, y: 180 }, to = { x: 380, y: 120 };

  beforeEach(async () => {
    ops = [];
    contexts = new Map();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let context = contexts.get(this);
      if (!context) { context = recording(this, ops); contexts.set(this, context); }
      return context;
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(512);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    store.selectTool('draw-path');
    store.selectPathKind('road');
    fixture = TestBed.createComponent(MapCanvas);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    await settle();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    host = root.querySelector<HTMLElement>('.stage')!;
    expect(host).not.toBeNull();
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 512, 512));
    keys = TestBed.runInInjectionContext(() => new MapEditor());
    frames.drain();
    ops.length = 0;
  });
  afterEach(() => {
    fixture.destroy();
    root.remove();
    frames.drain();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    frames.drain();
  }
  function freehand(): FreehandCanvasEditor {
    const prefs = store as unknown as FreehandCanvasEditor;
    expect(typeof prefs.setFreehandEnabled, 'W1 offers freehand pointer routing').toBe('function');
    prefs.setFreehandEnabled(true);
    return prefs;
  }
  function pointer(type: string, point: Point, options: {
    id?: number; primary?: boolean; button?: number; buttons?: number;
  } = {}): void {
    const screen = mapToScreen(store.view(), point);
    const event = new MouseEvent(type, {
      clientX: screen.x, clientY: screen.y, bubbles: true,
      button: options.button ?? 0, buttons: options.buttons ?? (type === 'pointerup' ? 0 : 1),
    });
    Object.defineProperties(event, {
      pointerId: { value: options.id ?? 1 }, isPrimary: { value: options.primary ?? true },
    });
    host.dispatchEvent(event);
    frames.drain();
  }
  function key(name: string, target?: HTMLElement): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    if (target) Object.defineProperty(event, 'target', { value: target });
    keys.onKeydown(event);
    frames.drain();
    return event;
  }

  it('W1 click drafts retain release blur finish cancel and mode-switch behavior with retained High', () => {
    const prefs = freehand();
    prefs.setPathWobble('high');
    prefs.setFreehandEnabled(false);
    pointer('pointerdown', from);
    pointer('pointerup', from);
    pointer('pointerdown', to);
    pointer('pointerup', to);
    window.dispatchEvent(new Event('blur'));
    expect(store.project.paths).toEqual([]);
    expect(store.draftPath()).toEqual([from, to]);
    key('Enter');
    expect(store.project.paths).toEqual([{ kind: 'road', width: 4, points: [from, to] }]);
    for (const point of [from, bend]) {
      pointer('pointerdown', point); pointer('pointerup', point);
    }
    host.dispatchEvent(new MouseEvent('dblclick', { button: 0, bubbles: true }));
    expect(store.project.paths.length).toBe(2);
    expect(store.project.paths[1].geometry).toBeUndefined();
    pointer('pointerdown', from); pointer('pointerup', from);
    key('Escape');
    expect(store.draftPath()).toBeNull();
    expect(store.project.paths.length).toBe(2);
    expect(store.activeToolId()).toBe('pan');
    store.selectTool('draw-path');
    for (const point of [from, to]) {
      pointer('pointerdown', point); pointer('pointerup', point);
    }
    prefs.setFreehandEnabled(true);
    expect(store.draftPath()).toBeNull();
    expect(store.project.paths[2]).toEqual({ kind: 'road', width: 4, points: [from, to] });
  });

  it('W1 mounted preview is visible but unsaved and hidden Paths remain drawable', async () => {
    const prefs = freehand();
    pointer('pointerdown', from);
    pointer('pointermove', bend);
    expect(prefs.freehandPathPreview()).toMatchObject({ kind: 'road', geometry: 'linear' });
    expect(ops).toContainEqual(['set:strokeStyle', ROAD_COLOR]);
    expect(ops).toContainEqual(['moveTo', from.x, from.y]);
    expect(ops).toContainEqual(['lineTo', bend.x, bend.y]);
    expect((JSON.parse(serializeProject(store.project)) as { paths: unknown[] }).paths).toEqual([]);
    expect(store.canUndo()).toBe(false);
    expect(store.documentDirty()).toBe(false);
    store.setLayerVisible('paths', false);
    await settle();
    ops.length = 0;
    pointer('pointermove', to);
    expect(ops).not.toContainEqual(['set:strokeStyle', ROAD_COLOR]);
    expect(prefs.freehandPathActive()).toBe(true);
    pointer('pointerup', to);
    expect(store.project.paths).toEqual([{ kind: 'road', width: 4, geometry: 'linear', points: [from, bend, to] }]);
    expect(prefs.freehandPathPreview()).toBeNull();
    store.setLayerVisible('paths', true);
    await settle();
    expect(ops).toContainEqual(['lineTo', bend.x, bend.y]);
  });

  it('W1 only the owning primary release commits and navigation gestures never draw', () => {
    const prefs = freehand();
    for (const options of [{ primary: false }, { button: 2, buttons: 2 }, { button: 1, buttons: 4 }]) {
      pointer('pointerdown', from, options);
      pointer('pointermove', to, options);
      pointer('pointerup', to, options);
    }
    expect(store.project.paths).toEqual([]);
    store.resetView();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
    const beforePan = { ...store.view() };
    pointer('pointerdown', from);
    pointer('pointermove', to);
    pointer('pointerup', to);
    document.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space', bubbles: true }));
    expect(store.view()).not.toEqual(beforePan);
    expect(store.project.paths).toEqual([]);
    store.resetView();
    pointer('pointerdown', from);
    pointer('pointermove', bend);
    pointer('pointerdown', { x: 300, y: 300 }, { id: 2 });
    pointer('pointermove', { x: 400, y: 300 }, { id: 2 });
    pointer('pointerup', { x: 400, y: 300 }, { id: 2 });
    pointer('pointerup', to, { primary: false });
    pointer('pointerup', to, { button: 1, buttons: 1 });
    key('Enter');
    host.dispatchEvent(new MouseEvent('dblclick', { button: 0, bubbles: true }));
    expect(store.project.paths).toEqual([]);
    expect(prefs.freehandPathActive()).toBe(true);
    pointer('pointerup', to);
    expect(store.project.paths.length).toBe(1);
    expect(store.project.paths[0].points).toEqual([from, bend, to]);
    pointer('pointerup', { x: 450, y: 350 });
    expect(store.project.paths.length).toBe(1);
  });

  it('W1 mounted interruptions cancel previews and make late owner events inert', () => {
    const prefs = freehand();
    for (const ending of ['Escape', 'pointercancel', 'pointerleave', 'blur', 'lost-button', 'captured-outside', 'captured-outside-move']) {
      pointer('pointerdown', from);
      pointer('pointermove', bend);
      expect(prefs.freehandPathActive(), ending).toBe(true);
      if (ending === 'Escape') {
        expect(key('Escape', document.createElement('select')).defaultPrevented).toBe(false);
        expect(prefs.freehandPathActive()).toBe(true);
        expect(key('Escape').defaultPrevented).toBe(true);
      } else if (ending === 'blur') window.dispatchEvent(new Event('blur'));
      else if (ending === 'lost-button') pointer('pointermove', bend, { buttons: 0 });
      else if (ending === 'captured-outside') pointer('pointerup', { x: 600, y: 180 });
      else if (ending === 'captured-outside-move') pointer('pointermove', { x: 600, y: 180 });
      else pointer(ending, bend);
      expect(prefs.freehandPathActive(), ending).toBe(false);
      expect(prefs.freehandPathPreview(), ending).toBeNull();
      pointer('pointermove', to);
      pointer('pointerup', to);
      expect(store.project.paths, ending).toEqual([]);
      expect(store.canUndo(), ending).toBe(false);
      expect(store.documentDirty(), ending).toBe(false);
      if (ending === 'Escape') {
        expect(store.activeToolId()).toBe('pan');
        store.selectTool('draw-path');
      }
    }
    pointer('pointerdown', from);
    pointer('pointerup', to);
    expect(store.project.paths.length).toBe(1);
  });
  it('draws a continued river once, as the combined preview in its path order, and the original again after Escape', async () => {
    const river: PlacedPath = { kind: 'river', width: 8, color: '#123456', points: [{ x: 100, y: 300 }, { x: 250, y: 300 }] };
    const road: PlacedPath = { kind: 'road', width: 4, color: '#654321', points: [{ x: 300, y: 200 }, { x: 300, y: 400 }] };
    const project = createMapProject({ width: 512, height: 512 });
    project.terrain.fill(2);
    project.paths = [structuredClone(river), structuredClone(road)];
    store.loadProject(project);
    store.selectTool('draw-path');
    store.selectPathKind('river');
    const prefs = freehand();
    await settle();
    const riverInk = (): number => ops.filter(([op, value]) => op.startsWith('set:') && value === '#123456').length;
    ops.length = 0;
    pointer('pointermove', { x: 400, y: 450 }, { buttons: 0 });
    store.setLayerVisible('paths', false);
    store.setLayerVisible('paths', true);
    await settle();
    const once = riverInk();
    expect(once).toBeGreaterThan(0);
    pointer('pointerdown', { x: 252, y: 300 });
    ops.length = 0;
    pointer('pointermove', { x: 400, y: 300 });
    expect(store.continuedPathIndex()).toBe(0);
    expect(prefs.freehandPathPreview()?.points).toEqual([...river.points, { x: 400, y: 300 }]);
    expect(riverInk()).toBe(once);
    expect(ops).toContainEqual(['moveTo', 100, expect.any(Number)]);
    const lastRiverInk = ops.map(([op, value]) => op.startsWith('set:') && value === '#123456').lastIndexOf(true);
    const firstRoadInk = ops.findIndex(([op, value]) => op.startsWith('set:') && value === '#654321');
    expect(firstRoadInk).toBeGreaterThan(lastRiverInk);
    key('Escape');
    expect(store.project.paths).toEqual([river, road]);
    expect(store.canUndo()).toBe(false);
  });
});
