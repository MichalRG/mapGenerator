import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
  fitView, MAX_ZOOM, MIN_ZOOM, ZOOM_STEP, type Point, type ViewTransform,
} from '../../map/coordinates';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { EditorStore, type GenerateDialogState, type MapGeneration } from '../editor-store';
import { FileDownload } from '../file-download';
import type { GenerationClient } from '../generation-client';
import { MapCanvas } from '../map-canvas/map-canvas';
import { Toolbar } from '../toolbar/toolbar';
import { MapEditor } from './map-editor';

const frames = vi.hoisted(() => {
  const callbacks = new Map<number, FrameRequestCallback>();
  let serial = 0;
  return {
    install() {
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        callbacks.set(++serial, callback);
        return serial;
      });
      vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
    },
    drain() {
      for (let turn = 0; turn < 30 && callbacks.size; turn++) {
        for (const [id, callback] of [...callbacks]) {
          if (callbacks.delete(id)) callback(0);
        }
      }
      expect(callbacks.size, 'NV1 frame queue drains, including teardown').toBe(0);
    },
  };
});

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const state: Record<string, unknown> = { canvas, globalAlpha: 1 };
  return new Proxy(state, {
    get(target, key) {
      if (key in target) return target[String(key)];
      if (key === 'createImageData' || key === 'getImageData') {
        return (...args: number[]) => {
          const [width, height] = args.slice(-2);
          return { width, height, data: new Uint8ClampedArray(width * height * 4) };
        };
      }
      if (key === 'measureText') {
        return (text: string) => ({
          width: text.length * 8, actualBoundingBoxAscent: 16, actualBoundingBoxDescent: 4,
        });
      }
      if (key === 'getLineDash') return () => [];
      if (key === 'createLinearGradient' || key === 'createRadialGradient') {
        return () => ({ addColorStop() {} });
      }
      return () => undefined;
    },
    set(target, key, value) { target[String(key)] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
}

describe('NV1 mounted navigation acceptance', () => {
  let fixture: ComponentFixture<MapEditor> | undefined;
  let root: HTMLElement;
  let host: HTMLElement;
  let store: EditorStore;
  let values: Map<string, string>;
  let storage: Storage;
  let deniedReads: Set<string>;
  let rejectWrites: boolean;
  let unavailable: boolean;
  let downloads: Blob[];
  const viewport = { width: 800, height: 600 };
  const origin = { x: 37, y: 61 };
  const pointer = { x: 213, y: 179 };
  const speeds = [0.25, 0.5, 1, 1.5, 2];

  beforeEach(async () => {
    frames.install();
    values = new Map();
    deniedReads = new Set();
    rejectWrites = false;
    unavailable = false;
    downloads = [];
    storage = {
      get length() { return values.size; },
      clear: () => values.clear(),
      getItem: (key) => {
        if (deniedReads.has(key)) throw new DOMException('Read denied', 'SecurityError');
        return values.get(key) ?? null;
      },
      key: (index) => [...values.keys()][index] ?? null,
      removeItem: (key) => { values.delete(key); },
      setItem: (key, value) => {
        if (rejectWrites) throw new DOMException('Quota exceeded', 'QuotaExceededError');
        values.set(key, value);
      },
    };
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      if (unavailable) throw new DOMException('Storage blocked', 'SecurityError');
      return storage;
    });
    const contexts = new Map<HTMLCanvasElement, CanvasRenderingContext2D>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let result = contexts.get(this);
      if (!result) { result = context(this); contexts.set(this, result); }
      return result;
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(viewport.width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(viewport.height);
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    await mount();
  });

  afterEach(() => {
    destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function mount(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [MapEditor],
      providers: [{ provide: FileDownload, useValue: {
        download: (blob: Blob) => { downloads.push(blob); },
      } }],
    }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    store = fixture.componentInstance.store;
    store.loadProject(createMapProject({ width: 512, height: 384 }));
    await settle();
    const canvas = fixture.debugElement.query(By.directive(MapCanvas)).componentInstance as MapCanvas;
    expect(canvas.unsupported(), 'real canvas listener requires a recording context').toBe(false);
    host = root.querySelector<HTMLElement>('.stage')!;
    expect(host, 'mounted stage').not.toBeNull();
    vi.spyOn(host, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(origin.x, origin.y, viewport.width, viewport.height));
    reset();
  }

  function destroy(): void {
    if (fixture) {
      fixture.destroy();
      root.remove();
      fixture = undefined;
    }
    frames.drain();
    TestBed.resetTestingModule();
    frames.drain();
  }

  async function settle(): Promise<void> {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
    frames.drain();
  }

  function reset(): void {
    store.setViewportSize(viewport.width, viewport.height);
    store.resetView();
    store.panBy(19.5, -23.25);
  }

  function control(label: string): HTMLSelectElement {
    const bar = root.querySelector<HTMLElement>('nav[aria-label="Menu bar"]');
    expect(bar, 'existing menu bar').not.toBeNull();
    const found = [...bar!.querySelectorAll<HTMLSelectElement>('select')].filter((select) =>
      (select.getAttribute('aria-label') ??
        [...(select.labels ?? [])].map((item) => item.textContent?.trim()).join(' ')) === label,
    );
    expect(found.length, `native select labelled ${label}`).toBe(1);
    return found[0];
  }

  async function choose(label: string, text: string): Promise<void> {
    const select = control(label);
    const option = [...select.options].find((item) => item.textContent?.trim() === text);
    expect(option, `${label} offers ${text}`).toBeDefined();
    select.value = option!.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(select.selectedOptions[0]?.textContent?.trim()).toBe(text);
  }

  function wheel(init: WheelEventInit = {}, target: EventTarget = host): WheelEvent {
    const invalidDeltas = (['deltaX', 'deltaY'] as const).filter((key) =>
      init[key] !== undefined && !Number.isFinite(init[key]),
    );
    const constructible = { ...init };
    for (const key of invalidDeltas) constructible[key] = 0;
    const event = new WheelEvent('wheel', {
      bubbles: true, cancelable: true,
      clientX: origin.x + pointer.x, clientY: origin.y + pointer.y,
      ...constructible,
    });
    // WebIDL rejects non-finite constructor deltas; override only those fields to exercise guards.
    for (const key of invalidDeltas) Object.defineProperty(event, key, { value: init[key] });
    target.dispatchEvent(event);
    return event;
  }

  function expectView(expected: ViewTransform): void {
    expect(store.view().scale).toBeCloseTo(expected.scale, 12);
    expect(store.view().x).toBeCloseTo(expected.x, 10);
    expect(store.view().y).toBeCloseTo(expected.y, 10);
  }

  it('uses Command-scroll to resize the current brush without zooming or panning', () => {
    store.selectTool('land');
    store.setBrushRadius(32);
    const view = store.view();
    expect(wheel({ metaKey: true, deltaY: -24 }).defaultPrevented).toBe(true);
    expect(store.brushRadius()).toBe(35);
    wheel({ metaKey: true, deltaMode: 1, deltaY: 2 });
    expect(store.brushRadius()).toBe(31);
    expectView(view);
  });

  it('uses Command-pinch to resize the brush and an unmodified pinch to zoom', () => {
    store.selectTool('land');
    store.setBrushRadius(32);
    const view = store.view();
    wheel({ metaKey: true, ctrlKey: true, deltaY: -24 });
    expect(store.brushRadius()).toBe(35);
    wheel({ metaKey: true, ctrlKey: true, deltaY: 16 });
    expect(store.brushRadius()).toBe(33);
    expectView(view);
    wheel({ ctrlKey: true, deltaY: -24 });
    expect(store.brushRadius()).toBe(33);
    expect(store.view().scale).toBeGreaterThan(view.scale);
  });

  function expectZoom(before: ViewTransform, factor: number, anchor: Point = pointer): void {
    const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, before.scale * factor));
    expectView({
      scale,
      x: anchor.x - ((anchor.x - before.x) / before.scale) * scale,
      y: anchor.y - ((anchor.y - before.y) / before.scale) * scale,
    });
  }

  function button(label: string): HTMLButtonElement {
    const found = [...root.querySelectorAll<HTMLButtonElement>('nav button')]
      .find((item) => item.textContent?.trim() === label);
    expect(found, label).toBeDefined();
    return found!;
  }

  function warning(): string {
    const alert = root.querySelector('[role="alert"]');
    expect(alert, 'visible storage failure warning').not.toBeNull();
    const text = alert!.textContent?.trim() ?? '';
    expect(text).toMatch(/stor|sav|persist|preference|setting/i);
    return text;
  }

  function checkpoint(): unknown {
    return {
      file: serializeProject(store.project),
      revision: store.documentRevision(), dirty: store.documentDirty(),
      undo: store.canUndo(), redo: store.canRedo(),
      selectedSymbol: store.selectedSymbolIndex(),
    };
  }

  it('applies labelled navigation controls on the next wheel event without moving the view on selection', async () => {
    expect(control('Touchpad navigation').selectedOptions[0]?.textContent?.trim()).toBe('On');
    expect(control('Zoom speed').selectedOptions[0]?.textContent?.trim()).toBe('1x');
    const before = { ...store.view() };
    wheel({ deltaX: 12.5, deltaY: -4 });
    expectView({ ...before, x: before.x - 12.5, y: before.y + 4 });
    const panned = { ...store.view() };
    await choose('Zoom speed', '0.5x');
    expectView(panned);
    wheel({ deltaY: -1, ctrlKey: true });
    expectZoom(panned, ZOOM_STEP ** 0.5);
  });

  it('keeps invalid selections displayed and active at their last valid values', async () => {
    await choose('Touchpad navigation', 'On');
    await choose('Zoom speed', '1.5x');
    for (const label of ['Touchpad navigation', 'Zoom speed']) {
      const select = control(label);
      const accepted = select.value;
      const invalid = document.createElement('option');
      invalid.value = 'not-a-navigation-choice';
      invalid.textContent = 'Invalid test input';
      select.appendChild(invalid);
      select.value = invalid.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
      expect(select.value, label).toBe(accepted);
      invalid.remove();
    }
    const before = { ...store.view() };
    wheel({ deltaX: 4, deltaY: 3 });
    expectView({ ...before, x: before.x - 4, y: before.y - 3 });
    const panned = { ...store.view() };
    wheel({ deltaY: -1, ctrlKey: true });
    expectZoom(panned, ZOOM_STEP ** 1.5);
  });

  it('preserves legacy wheel steps with explicit Off across tools modifiers magnitudes and units', async () => {
    await choose('Touchpad navigation', 'Off');
    for (const tool of ['land', 'select-symbol', 'pan'] as const) {
      store.selectTool(tool);
      for (const ctrlKey of [false, true]) {
        for (const deltaMode of [0, 1, 2]) {
          for (const deltaY of [-0.125, -300, 0.125, 300]) {
            reset();
            const before = { ...store.view() };
            wheel({ deltaX: 90, deltaY, deltaMode, ctrlKey });
            expectZoom(before, deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
          }
          const before = { ...store.view() };
          wheel({ deltaX: 40, deltaY: 0, deltaMode, ctrlKey });
          expectView(before);
        }
      }
    }
  });

  it('pans fractional horizontal vertical and diagonal wheel input in every representative tool and unit', async () => {
    for (const speed of ['0.25x', '2x']) {
      await choose('Zoom speed', speed);
      for (const tool of ['land', 'sand', 'wilds', 'place-symbol', 'draw-path', 'draw-region', 'add-label', 'select-symbol', 'pan', 'measure'] as const) {
        store.selectTool(tool);
        for (const deltaMode of [0, 1, 2]) {
          for (const scale of [MIN_ZOOM, 1, MAX_ZOOM]) {
            for (const [deltaX, deltaY] of [[2.25, 0], [-2.25, 0], [0, -1.5], [0, 1.5], [-0.25, 0.5], [0.25, -0.5], [0.25, 0.5], [-0.25, -0.5]]) {
              reset();
              store.zoomAt(pointer, scale / store.view().scale);
              const before = { ...store.view() };
              const unitX = deltaMode === 1 ? 16 : deltaMode === 2 ? host.clientWidth : 1;
              const unitY = deltaMode === 1 ? 16 : deltaMode === 2 ? host.clientHeight : 1;
              wheel({ deltaX, deltaY, deltaMode });
              expectView({
                ...before, x: before.x - deltaX * unitX, y: before.y - deltaY * unitY,
              });
            }
          }
        }
      }
    }
  });

  it('uses every zoom speed for wheel and pinch routes while keeping an off-centre pointer anchored', async () => {
    for (const mode of ['Off', 'On']) {
      await choose('Touchpad navigation', mode);
      for (const speed of speeds) {
        await choose('Zoom speed', `${speed}x`);
        for (const ctrlKey of mode === 'On' ? [true] : [false, true]) {
          for (const deltaY of [-120, 0.25]) {
            reset();
            const before = { ...store.view() };
            wheel({ deltaX: 71, deltaY, ctrlKey, deltaMode: 1 });
            expectZoom(before, ZOOM_STEP ** (deltaY < 0 ? speed : -speed));
          }
        }
      }
    }
  });

  it('clamps both wheel zoom routes at the existing limits without losing the pointer anchor', async () => {
    await choose('Zoom speed', '2x');
    for (const mode of ['Off', 'On']) {
      await choose('Touchpad navigation', mode);
      for (const [near, deltaY, limit] of [
        [MAX_ZOOM / Math.sqrt(ZOOM_STEP), -1, MAX_ZOOM],
        [MIN_ZOOM * Math.sqrt(ZOOM_STEP), 1, MIN_ZOOM],
      ]) {
        reset();
        store.zoomAt(pointer, near / store.view().scale);
        const before = { ...store.view() };
        wheel({ deltaY, ctrlKey: mode === 'On' });
        expectZoom(before, ZOOM_STEP ** (deltaY < 0 ? 2 : -2));
        expect(store.view().scale).toBe(limit);
      }
    }
  });

  it('keeps toolbar zoom steps centre anchored and Reset view fitted at a non-default wheel speed', async () => {
    await choose('Zoom speed', '2x');
    await choose('Touchpad navigation', 'On');
    const centre = { x: viewport.width / 2, y: viewport.height / 2 };
    const before = { ...store.view() };
    button('Zoom in').click();
    await settle();
    expectZoom(before, ZOOM_STEP, centre);
    expect(root.querySelector('[data-testid="zoom"]')?.textContent?.trim())
      .toBe(`${Math.round(store.view().scale * 100)}%`);
    const zoomed = { ...store.view() };
    button('Zoom out').click();
    await settle();
    expectZoom(zoomed, 1 / ZOOM_STEP, centre);
    button('Reset view').click();
    await settle();
    expectView(fitView(store.project.width, store.project.height, viewport.width, viewport.height));
    expect(root.querySelector('[data-testid="zoom"]')?.textContent?.trim()).toBe(store.zoomText());
  });

  it('ignores invalid pan deltas and invalid zoom deltas or pointer positions without partial movement', async () => {
    await choose('Touchpad navigation', 'On');
    for (const [deltaX, deltaY] of [[0, 0], [NaN, 1], [1, Infinity], [-Infinity, 0], [0, NaN]]) {
      const before = { ...store.view() };
      wheel({ deltaX, deltaY });
      expectView(before);
    }
    for (const deltaMode of [3, 99]) {
      const before = { ...store.view() };
      wheel({ deltaX: 4, deltaY: -2, deltaMode });
      expectView(before);
    }
    for (const mode of ['Off', 'On']) {
      await choose('Touchpad navigation', mode);
      for (const deltaY of [0, NaN, Infinity, -Infinity]) {
        const before = { ...store.view() };
        wheel({ deltaY, ctrlKey: true });
        expectView(before);
      }
      for (const field of ['clientX', 'clientY'] as const) {
        for (const value of [NaN, Infinity, -Infinity]) {
          const before = { ...store.view() };
          const event = new WheelEvent('wheel', {
            deltaY: -1, ctrlKey: true, cancelable: true,
            clientX: origin.x + pointer.x, clientY: origin.y + pointer.y,
          });
          Object.defineProperty(event, field, { value });
          host.dispatchEvent(event);
          expectView(before);
        }
      }
    }
  });

  it('blocks both routes in a modal and suppresses canvas defaults without consuming outside wheel events', async () => {
    for (const mode of ['Off', 'On']) {
      await choose('Touchpad navigation', mode);
      store.openExportDialog();
      const before = { ...store.view() };
      for (const ctrlKey of [false, true]) wheel({ deltaX: 4, deltaY: -2, ctrlKey });
      expectView(before);
      store.closeExportDialog();
      expect(wheel({ deltaX: 0, deltaY: 0 }).defaultPrevented).toBe(true);
      const outside = button('Reset view');
      expect(wheel({ deltaX: 4, deltaY: -2 }, outside).defaultPrevented).toBe(false);
      expectView(before);
      wheel({ deltaX: 4, deltaY: -2 });
      if (mode === 'On') expectView({ ...before, x: before.x - 4, y: before.y + 2 });
      else expectZoom(before, ZOOM_STEP);
    }
  });

  it('preserves Space middle-button and Pan drags while ordinary paint-tool drags still paint in both modes', async () => {
    function drag(buttonNumber: number): void {
      for (const [type, x, y] of [
        ['pointerdown', 300, 250], ['pointermove', 330, 270], ['pointerup', 330, 270],
      ] as const) {
        const event = new MouseEvent(type, {
          bubbles: true, cancelable: true, button: buttonNumber,
          clientX: origin.x + x, clientY: origin.y + y,
        });
        Object.defineProperties(event, {
          pointerId: { value: 1 }, isPrimary: { value: true },
        });
        host.dispatchEvent(event);
      }
    }
    for (const mode of ['Off', 'On']) {
      await choose('Touchpad navigation', mode);
      for (const route of ['Space', 'Middle', 'Pan']) {
        reset();
        store.selectTool(route === 'Pan' ? 'pan' : 'land');
        const before = { ...store.view() };
        const documentBefore = checkpoint();
        if (route === 'Space') document.body.dispatchEvent(new KeyboardEvent('keydown', {
          key: ' ', code: 'Space', bubbles: true, cancelable: true,
        }));
        drag(route === 'Middle' ? 1 : 0);
        if (route === 'Space') document.body.dispatchEvent(new KeyboardEvent('keyup', {
          key: ' ', code: 'Space', bubbles: true, cancelable: true,
        }));
        expectView({ ...before, x: before.x + 30, y: before.y + 20 });
        expect(checkpoint()).toEqual(documentBefore);
      }
      reset();
      store.selectTool('land');
      const before = { ...store.view() };
      const revision = store.documentRevision();
      drag(0);
      expectView(before);
      expect(store.documentRevision()).toBeGreaterThan(revision);
      expect(store.project.terrain.some((value) => value !== 0)).toBe(true);
      store.undo();
    }
  });

  it('retains active preferences through New successful legacy Open and size-changing Generate', async () => {
    await choose('Touchpad navigation', 'On');
    await choose('Zoom speed', '0.25x');
    function retained(): void {
      expect(control('Touchpad navigation').selectedOptions[0]?.textContent?.trim()).toBe('On');
      expect(control('Zoom speed').selectedOptions[0]?.textContent?.trim()).toBe('0.25x');
    }
    store.newProject({ width: 256, height: 256 });
    await settle();
    retained();
    const legacy = serializeProject(createMapProject({ width: 320, height: 256 }));
    const file = new Blob([legacy]);
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(legacy) });
    const toolbar = fixture!.debugElement.query(By.directive(Toolbar)).componentInstance as Toolbar;
    await toolbar.openFile(file);
    await settle();
    expect(store.project.width).toBe(320);
    retained();
    const gen = store as unknown as MapGeneration & GenerateDialogState;
    const generated = createMapProject({ width: 384, height: 256 });
    generated.terrain.fill(1);
    const client: GenerationClient = {
      generate: async () => ({
        columns: generated.columns, rows: generated.rows,
        terrain: generated.terrain, biome: generated.biome, symbols: [], paths: [],
      }),
      dispose() {},
    };
    gen.setGenerationClient(client);
    const outcome = await gen.generateMapFromDialog({
      seed: 9, style: 'islands', landAmount: 0.4, decorate: false,
    }, false, { width: generated.width, height: generated.height });
    expect(outcome).toBe('applied');
    await settle();
    expect(store.project.width).toBe(generated.width);
    retained();
    const before = { ...store.view() };
    wheel({ deltaX: 3, deltaY: 0 });
    expectView({ ...before, x: before.x - 3 });
    for (const mode of ['On', 'Off']) {
      await choose('Touchpad navigation', mode);
      destroy();
      await mount();
      expect(control('Touchpad navigation').selectedOptions[0]?.textContent?.trim()).toBe(mode);
      expect(control('Zoom speed').selectedOptions[0]?.textContent?.trim()).toBe('0.25x');
      const restored = { ...store.view() };
      wheel({ deltaX: 3, deltaY: -1 });
      if (mode === 'On') expectView({ ...restored, x: restored.x - 3, y: restored.y + 1 });
      else expectZoom(restored, ZOOM_STEP ** 0.25);
    }
  });

  it('leaves saved project bytes revision dirty state and Undo Redo unchanged after preferences and wheel navigation', async () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 150, y: 150 });
    expect(store.project.symbols.length).toBeGreaterThan(0);
    store.selectTool('land');
    store.beginStroke({ x: 100, y: 100 });
    store.endStroke();
    store.beginStroke({ x: 200, y: 200 });
    store.endStroke();
    store.undo();
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(true);
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 150, y: 150 });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBeGreaterThanOrEqual(0);
    const before = checkpoint();
    const parts = new WeakMap<Blob, BlobPart[]>();
    const OriginalBlob = globalThis.Blob;
    class CapturedBlob extends OriginalBlob {
      constructor(blobParts: BlobPart[] = [], options?: BlobPropertyBag) {
        super(blobParts, options);
        parts.set(this, blobParts);
      }
    }
    vi.stubGlobal('Blob', CapturedBlob);
    button('Save').click();
    expect(downloads.length).toBe(1);
    const savedBefore = parts.get(downloads[0]);
    expect(savedBefore).toEqual([serializeProject(store.project)]);
    await choose('Touchpad navigation', 'On');
    await choose('Zoom speed', '1.5x');
    wheel({ deltaX: 6.5, deltaY: -3.25 });
    wheel({ deltaY: -1, ctrlKey: true });
    await settle();
    expect(checkpoint()).toEqual(before);
    button('Save').click();
    expect(downloads.length).toBe(2);
    expect(parts.get(downloads[1])).toEqual(savedBefore);
    expect(checkpoint()).toEqual(before);
    for (const tool of ['land', 'place-symbol', 'select-symbol'] as const) {
      store.selectTool(tool);
      if (tool === 'select-symbol') {
        store.selectSymbolAt({ x: 150, y: 150 });
        store.endSymbolDrag();
        expect(store.selectedSymbolIndex()).toBeGreaterThanOrEqual(0);
      }
      const unchanged = checkpoint();
      const view = { ...store.view() };
      wheel({ deltaX: -8, deltaY: 6 });
      expectView({ ...view, x: view.x + 8, y: view.y - 6 });
      expect(checkpoint()).toEqual(unchanged);
    }
    const currentFile = serializeProject(store.project);
    store.redo();
    expect(serializeProject(store.project)).not.toBe(currentFile);
    store.undo();
    expect(serializeProject(store.project)).toBe(currentFile);
    store.undo();
    expect(serializeProject(store.project)).not.toBe(currentFile);
    store.redo();
    expect(serializeProject(store.project)).toBe(currentFile);
  });

  it('reports unavailable storage and keeps valid navigation edits usable for the current session', async () => {
    destroy();
    unavailable = true;
    await mount();
    warning();
    expect(control('Touchpad navigation').selectedOptions[0]?.textContent?.trim()).toBe('On');
    const initial = { ...store.view() };
    wheel({ deltaX: 2, deltaY: -3 });
    expectView({ ...initial, x: initial.x - 2, y: initial.y + 3 });
    await choose('Touchpad navigation', 'Off');
    const off = { ...store.view() };
    wheel({ deltaY: -1 });
    expectZoom(off, ZOOM_STEP);
    await choose('Touchpad navigation', 'On');
    await choose('Zoom speed', '0.5x');
    expect(warning()).toMatch(/session|not.*sav|could not.*sav|cannot.*sav|unable.*sav/i);
    const before = { ...store.view() };
    wheel({ deltaX: 2.5, deltaY: 0 });
    expectView({ ...before, x: before.x - 2.5 });
    const panned = { ...store.view() };
    wheel({ deltaY: -1, ctrlKey: true });
    expectZoom(panned, ZOOM_STEP ** 0.5);
  });

  it('reports a rejected preference read and restores the other valid saved choice', async () => {
    await choose('Touchpad navigation', 'On');
    await choose('Zoom speed', '1.5x');
    const modeKey = [...values].find(([, value]) => value === 'true')?.[0];
    const speedKey = [...values].find(([, value]) => value === '1.5')?.[0];
    expect(modeKey).toBeDefined();
    expect(speedKey).toBeDefined();
    destroy();
    deniedReads.add(modeKey!);
    await mount();
    warning();
    expect(control('Touchpad navigation').selectedOptions[0]?.textContent?.trim()).toBe('On');
    expect(control('Zoom speed').selectedOptions[0]?.textContent?.trim()).toBe('1.5x');
    const before = { ...store.view() };
    wheel({ deltaX: 4, deltaY: -1 });
    expectView({ ...before, x: before.x - 4, y: before.y + 1 });
    const panned = { ...store.view() };
    wheel({ deltaY: -1, ctrlKey: true });
    expectZoom(panned, ZOOM_STEP ** 1.5);
    destroy();
    deniedReads.clear();
    deniedReads.add(speedKey!);
    await mount();
    warning();
    expect(control('Touchpad navigation').selectedOptions[0]?.textContent?.trim()).toBe('On');
    expect(control('Zoom speed').selectedOptions[0]?.textContent?.trim()).toBe('1x');
    const restored = { ...store.view() };
    wheel({ deltaX: 5, deltaY: 0 });
    expectView({ ...restored, x: restored.x - 5 });
  });

  it('reports rejected writes without claiming persistence and applies both valid changes immediately', async () => {
    rejectWrites = true;
    await choose('Touchpad navigation', 'Off');
    await choose('Zoom speed', '2x');
    expect(warning()).toMatch(/session|not.*sav|could not.*sav|cannot.*sav|unable.*sav/i);
    const before = { ...store.view() };
    wheel({ deltaX: 3.5, deltaY: -1.25 });
    expectZoom(before, ZOOM_STEP ** 2);
    const panned = { ...store.view() };
    wheel({ deltaY: -1, ctrlKey: true });
    expectZoom(panned, ZOOM_STEP ** 2);
    destroy();
    rejectWrites = false;
    await mount();
    expect(control('Touchpad navigation').selectedOptions[0]?.textContent?.trim()).toBe('On');
    expect(control('Zoom speed').selectedOptions[0]?.textContent?.trim()).toBe('1x');
  });
});
