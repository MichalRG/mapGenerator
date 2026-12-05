import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { mapToScreen, type Point } from '../../map/coordinates';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import type { SymbolIcon } from '../../map/symbol-render';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import { IconImages } from '../icon-images';
import { PngEncoder } from '../png-export';
import { SvgEncoder } from '../svg-encoder';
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
        for (const [id, callback] of [...callbacks])
          if (callbacks.delete(id)) callback(0);
      expect(callbacks.size, 'P1 mounted canvas frame queue drains').toBe(0);
    },
  };
});

interface ScatterCanvasStore {
  setSymbolRandomisation(effect: 'size' | 'rotation' | 'mirror' | 'variant', enabled: boolean): void;
  setSymbolPlacementMode(mode: 'single' | 'scatter'): void;
  setScatterRadius(value: number): void;
  setScatterDensity(value: number): void;
  setScatterOnlyOnLand(value: boolean): void;
}
type DrawOp = [string, ...unknown[]];
interface CanvasRecord {
  context: CanvasRenderingContext2D;
  ops: DrawOp[];
}

function contextFor(canvas: HTMLCanvasElement): CanvasRecord {
  const ops: DrawOp[] = [];
  // A real 2D context starts fully opaque.
  const state: Record<string, unknown> = { canvas, globalAlpha: 1 };
  const context = new Proxy(state, {
    get: (target, key) => {
      if (key in target) return target[String(key)];
      if (key === 'createImageData' || key === 'getImageData')
        return (...args: number[]) => {
          const [width, height] = args.slice(-2);
          return {
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4),
          };
        };
      if (key === 'measureText') return () => ({ width: 8 });
      if (key === 'getLineDash') return () => [];
      return (...args: unknown[]) => ops.push([String(key), ...args]);
    },
    set: (target, key, value) => {
      target[String(key)] = value;
      ops.push([`set:${String(key)}`, value]);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { context, ops };
}

function landMap() {
  const map = createMapProject({ width: 512, height: 512 });
  map.terrain.fill(TerrainCode.Land);
  map.biome.fill(BiomeCode.Forest);
  return map;
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('P1 could not read exported SVG'));
    reader.readAsText(blob);
  });
}

describe('P1 mounted scatter pointer contracts', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let root: HTMLElement;
  let host: HTMLElement;
  let records: Map<HTMLCanvasElement, CanvasRecord>;
  let encoded: HTMLCanvasElement[];
  let icons: Map<string, SymbolIcon>;

  beforeEach(async () => {
    records = new Map();
    encoded = [];
    icons = new Map();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let record = records.get(this);
        if (!record) {
          record = contextFor(this);
          records.set(this, record);
        }
        return record.context;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        encoded.push(this);
        callback(new Blob(['P1 raster recording'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(512);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [
        EditorStore,
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 },
        {
          provide: IconDecoder,
          useValue: {
            decode: async (data: string) => {
              let icon = icons.get(data);
              if (!icon) {
                icon = {
                  image: document.createElement('img'),
                  width: 8,
                  height: 4,
                };
                icons.set(data, icon);
              }
              return icon;
            },
          },
        },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(landMap());
    store.selectTool('place-symbol');
    store.selectSymbolKind('conifer');
    store.setSymbolScale(0.5);
    fixture = TestBed.createComponent(MapCanvas);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    await settle();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    host = root.querySelector<HTMLElement>('.stage')!;
    expect(host).not.toBeNull();
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 512, 512),
    );
    frames.drain();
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

  function scatter(): ScatterCanvasStore {
    const api = store as unknown as ScatterCanvasStore;
    expect(
      typeof api.setSymbolPlacementMode,
      'P1 offers explicit Scatter pointer routing',
    ).toBe('function');
    api.setSymbolPlacementMode('scatter');
    return api;
  }

  function pointer(
    type: string,
    point: Point,
    options: {
      id?: number;
      primary?: boolean;
      button?: number;
      buttons?: number;
    } = {},
  ): void {
    const screen = mapToScreen(store.view(), point);
    const event = new MouseEvent(type, {
      clientX: screen.x,
      clientY: screen.y,
      bubbles: true,
      button: options.button ?? 0,
      buttons: options.buttons ?? (type === 'pointerup' ? 0 : 1),
    });
    Object.defineProperties(event, {
      pointerId: { value: options.id ?? 1 },
      isPrimary: { value: options.primary ?? true },
    });
    host.dispatchEvent(event);
    frames.drain();
  }

  it('P1 Single mounted press drag release retains one-symbol placement by default', () => {
    pointer('pointerdown', { x: 100, y: 120 });
    pointer('pointermove', { x: 220, y: 200 });
    pointer('pointerup', { x: 400, y: 300 });
    expect(store.project.symbols).toEqual([
      { kind: 'conifer', x: 100, y: 120, scale: 0.5 },
    ]);
    store.undo();
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('P1 held primary Scatter fills sparse gaps but ignores stationary hover secondary pan and outside input', () => {
    const api = scatter();
    api.setScatterRadius(32);
    api.setScatterDensity(4);
    pointer('pointermove', { x: 128, y: 128 }, { buttons: 0 });
    pointer('pointerdown', { x: -64, y: 128 });
    pointer('pointerup', { x: 128, y: 128 });
    pointer('pointerdown', { x: 128, y: 128 }, { id: 2, primary: false });
    pointer('pointermove', { x: 384, y: 128 }, { id: 2, primary: false });
    pointer('pointerup', { x: 384, y: 128 }, { id: 2, primary: false });
    pointer('pointerdown', { x: 128, y: 128 }, { button: 1, buttons: 4 });
    pointer('pointermove', { x: 160, y: 128 }, { buttons: 4 });
    pointer('pointerup', { x: 160, y: 128 }, { button: 1 });
    expect(store.project.symbols).toEqual([]);
    pointer('pointerdown', { x: 128, y: 128 });
    const initial = store.project.symbols.map((symbol) => ({ ...symbol }));
    expect(initial.length).toBeGreaterThan(0);
    pointer('pointermove', { x: 128, y: 128 });
    pointer('pointermove', { x: 300, y: 200 }, { id: 2, primary: false });
    pointer('pointerup', { x: 300, y: 200 }, { id: 2, primary: false });
    expect(store.project.symbols).toEqual(initial);
    pointer('pointermove', { x: 384, y: 128 });
    const painted = store.project.symbols.map((symbol) => ({ ...symbol }));
    expect(painted.length).toBeGreaterThan(initial.length);
    expect(painted.some((symbol) => symbol.x > 192 && symbol.x < 320)).toBe(
      true,
    );
    for (const symbol of painted) {
      const nearestX = Math.max(128, Math.min(384, symbol.x));
      expect(
        Math.hypot(symbol.x - nearestX, symbol.y - 128),
      ).toBeLessThanOrEqual(32);
    }
    pointer('pointerup', { x: 450, y: 450 });
    pointer('pointermove', { x: 450, y: 450 }, { buttons: 0 });
    expect(store.project.symbols).toEqual(painted);
    store.undo();
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(store.project.symbols).toEqual(painted);
  });

  it('P1 mounted termination finalizes once and stale pointer events cannot resurrect a stroke', async () => {
    for (const ending of [
      'pointerup',
      'pointercancel',
      'pointerleave',
      'blur',
      'lost-button',
      'modal',
      'lock',
      'tool',
      'mode',
      'undo',
      'redo',
      'replace',
    ]) {
      store.loadProject(landMap());
      store.selectTool('place-symbol');
      const api = scatter();
      pointer('pointerdown', { x: 128, y: 128 });
      const prefix = store.project.symbols.map((symbol) => ({ ...symbol }));
      expect(prefix.length).toBeGreaterThan(0);
      switch (ending) {
        case 'pointerup':
        case 'pointercancel':
        case 'pointerleave':
          pointer(ending, { x: 384, y: 256 });
          break;
        case 'blur':
          window.dispatchEvent(new Event('blur'));
          break;
        case 'lost-button':
          pointer('pointermove', { x: 384, y: 256 }, { buttons: 0 });
          break;
        case 'modal':
          store.openNewDialog();
          await settle();
          store.closeNewDialog();
          break;
        case 'lock':
          store.setLayerLocked('symbols', true);
          store.setLayerLocked('symbols', false);
          break;
        case 'tool':
          store.selectTool('land');
          store.selectTool('place-symbol');
          break;
        case 'mode':
          api.setSymbolPlacementMode('single');
          api.setSymbolPlacementMode('scatter');
          break;
        case 'undo':
          store.undo();
          break;
        case 'redo':
          store.redo();
          break;
        case 'replace':
          store.loadProject(landMap());
          break;
      }
      await settle();
      pointer('pointermove', { x: 384, y: 256 });
      pointer('pointerup', { x: 384, y: 256 });
      if (ending === 'replace') {
        expect(store.project.symbols).toEqual([]);
        expect(store.canUndo()).toBe(false);
      } else if (ending === 'undo') {
        expect(store.project.symbols).toEqual([]);
        store.redo();
        expect(store.project.symbols).toEqual(prefix);
      } else {
        expect(store.project.symbols, ending).toEqual(prefix);
        store.undo();
        expect(store.project.symbols, ending).toEqual([]);
        expect(store.canUndo(), ending).toBe(false);
      }
    }
  });

  it('P1 circular Scatter preview scales with zoom independently of terrain and hides during interruptions', async () => {
    const point = { x: 200, y: 220 };
    pointer('pointermove', point, { buttons: 0 });
    expect(fixture.componentInstance.brushPreview()).toBeNull();
    const api = scatter();
    api.setScatterRadius(48);
    store.setBrushRadius(7);
    store.setBrushShape('rough');
    store.setPaintMode('bucket');
    for (const factor of [1, 1.5]) {
      if (factor !== 1) store.zoomAt({ x: 256, y: 256 }, factor);
      pointer('pointermove', point, { buttons: 0 });
      await settle();
      const screen = mapToScreen(store.view(), point);
      expect(fixture.componentInstance.brushPreview()).toMatchObject({
        x: screen.x,
        y: screen.y,
        shape: 'hard',
        diameter: 2 * 48 * store.view().scale,
      });
    }
    pointer('pointerdown', point);
    api.setScatterRadius(96);
    pointer('pointermove', point);
    expect(fixture.componentInstance.brushPreview()?.diameter).toBe(
      2 * 48 * store.view().scale,
    );
    pointer('pointerup', point);
    expect(fixture.componentInstance.brushPreview()?.diameter).toBe(
      2 * 96 * store.view().scale,
    );
    pointer('pointerdown', point, { button: 1, buttons: 4 });
    expect(fixture.componentInstance.brushPreview()).toBeNull();
    pointer('pointerup', point, { button: 1 });
    pointer('pointermove', point, { buttons: 0 });
    expect(fixture.componentInstance.brushPreview()).not.toBeNull();
    store.openExportDialog();
    await settle();
    expect(fixture.componentInstance.brushPreview()).toBeNull();
    store.closeExportDialog();
    pointer('pointermove', point, { buttons: 0 });
    expect(fixture.componentInstance.brushPreview()).not.toBeNull();
    pointer('pointerleave', point);
    expect(fixture.componentInstance.brushPreview()).toBeNull();
  });

  it('P1 ordinary scattered records reach canvas PNG and SVG in depth order without reordering storage', async () => {
    const api = scatter();
    api.setScatterRadius(32);
    for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
      api.setSymbolRandomisation(effect, true);
    pointer('pointerdown', { x: 128, y: 128 });
    pointer('pointermove', { x: 384, y: 256 });
    pointer('pointerup', { x: 384, y: 256 });
    for (const name of ['First tie', 'Last tie']) {
      const data =
        'data:image/svg+xml;base64,' +
        btoa(
          `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"><title>${name}</title><path d="M0 0L8 4L0 4Z"/></svg>`,
        );
      store.addIcons(store.project, [{ name, data }]);
    }
    const assets = store.project.assets!;
    store.project.symbols.unshift(
      { kind: 'custom', asset: assets[0].id, x: 128, y: 128, scale: 1 },
      { kind: 'custom', asset: assets[1].id, x: 128, y: 128, scale: 1 },
    );
    pointer('pointerdown', { x: 256, y: 384 });
    pointer('pointerup', { x: 256, y: 384 });
    const images = TestBed.inject(IconImages);
    await Promise.all(assets.map((asset) => images.load(asset)));
    await settle();
    const saved = serializeProject(store.project);
    const live = contextFor(document.createElement('canvas'));
    (
      fixture.componentInstance as unknown as {
        drawSymbolLayer(context: CanvasRenderingContext2D): void;
      }
    ).drawSymbolLayer(live.context);
    expect(live.ops.length).toBeGreaterThan(0);
    await TestBed.inject(PngEncoder).encode(store.project, images);
    const png = records.get(encoded.at(-1)!)!;
    expect(png, 'PNG output was captured at encoding').toBeDefined();
    const matches = png.ops.some((_op, index) =>
      live.ops.every((operation, offset) => {
        const actual = png.ops[index + offset];
        return (
          actual?.length === operation.length &&
          operation.every((argument, position) =>
            Object.is(actual[position], argument),
          )
        );
      }),
    );
    expect(
      matches,
      'PNG contains the same complete symbol paint sequence as the live layer',
    ).toBe(true);
    const xml = new DOMParser().parseFromString(
      await readBlob(
        await TestBed.inject(SvgEncoder).encode(store.project, images),
      ),
      'image/svg+xml',
    );
    expect(xml.documentElement.localName).toBe('svg');
    const paintedAssets = Array.from(xml.querySelectorAll('use, image'))
      .filter((element) => !element.closest('defs, pattern, clipPath'))
      .map((element) => {
        let href =
          element.getAttribute('href') ?? element.getAttribute('xlink:href');
        if (href?.startsWith('#')) {
          const definition = xml.getElementById(href.slice(1));
          expect(definition).not.toBeNull();
          href =
            definition!.getAttribute('href') ??
            definition!.getAttribute('xlink:href');
        }
        return assets.find((asset) => asset.data === href)?.id;
      })
      .filter((id) => id !== undefined);
    const expectedAssets = [...store.project.symbols]
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .filter((symbol) => symbol.kind === 'custom')
      .map((symbol) => symbol.asset);
    expect(paintedAssets).toEqual(expectedAssets);
    expect(serializeProject(store.project)).toBe(saved);
  });
});
