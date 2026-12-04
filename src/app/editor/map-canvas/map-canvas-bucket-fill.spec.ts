import { ComponentFixture, TestBed } from '@angular/core/testing';
import { rasterizeSegment } from '../../map/brush';
import { BiomeCode as B, TerrainCode as T } from '../../map/catalog';
import {
  buildCoastlineLayers,
  countCoastalCells,
  MAX_COASTAL_CELLS,
} from '../../map/coastline-cap';
import { drawCoastline } from '../../map/coastline-render';
import { mapToCellIndex, mapToScreen, type Point } from '../../map/coordinates';
import {
  CELL_SIZE,
  createMapProject,
  type MapProject,
} from '../../map/map-project';
import { renderCells } from '../../map/raster-renderer';
import { LIVE_COASTLINE_MAX_CELLS } from '../coastline-schedule';
import { EditorStore } from '../editor-store';
import { buildMapLayers } from '../png-export';
import { MapCanvas } from './map-canvas';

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
      for (const [id, callback] of [...pending])
        if (pending.delete(id)) callback(0);
    },
  };
});

interface BucketInput {
  setPaintMode(value: 'brush' | 'bucket'): void;
  fillAt(point: Point): void;
}
interface CoastProbe {
  rebuildCoastline(): void;
  drawCoastlineLayer(context: CanvasRenderingContext2D): void;
}
type DrawOp = [string, ...unknown[]];
interface PaintRecord {
  kind: string;
  path: DrawOp[];
  fill: unknown;
  stroke: unknown;
  width: unknown;
  alpha: unknown;
}
interface ContextRecord {
  context: CanvasRenderingContext2D;
  pixels: ImageData | null;
}

function imageData(width: number, height: number): ImageData {
  return {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
    colorSpace: 'srgb',
  };
}

function contextFor(
  canvas: HTMLCanvasElement,
  paints: PaintRecord[] = [],
): ContextRecord {
  const record: ContextRecord = {
    context: null as unknown as CanvasRenderingContext2D,
    pixels: null,
  };
  let path: DrawOp[] = [];
  const state: Record<string, unknown> = {
    canvas,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
  };
  const stack: Record<string, unknown>[] = [];
  const methods: Record<string, (...args: unknown[]) => unknown> = {
    save: () => {
      stack.push({ ...state });
    },
    restore: () => {
      Object.assign(state, stack.pop());
    },
    beginPath: () => {
      path = [];
    },
    createImageData: (w, h) => imageData(Number(w), Number(h)),
    getImageData: (_x, _y, w, h) => imageData(Number(w), Number(h)),
    putImageData: (image) => {
      const data = image as ImageData;
      record.pixels = { ...data, data: data.data.slice() };
    },
    measureText: (text) => ({ width: String(text).length * 8 }),
    createPattern: () => ({}),
    getLineDash: () => [],
    isPointInPath: () => false,
  };
  for (const kind of ['fill', 'stroke']) {
    methods[kind] = () => {
      paints.push({
        kind,
        path: path.slice(),
        fill: state['fillStyle'],
        stroke: state['strokeStyle'],
        width: state['lineWidth'],
        alpha: state['globalAlpha'],
      });
    };
  }
  for (const kind of [
    'moveTo',
    'lineTo',
    'rect',
    'closePath',
    'bezierCurveTo',
    'quadraticCurveTo',
    'arc',
  ]) {
    methods[kind] = (...args) => {
      path.push([kind, ...args]);
    };
  }
  record.context = new Proxy(state, {
    get: (target, key) =>
      key in target
        ? target[String(key)]
        : (methods[String(key)] ?? (() => undefined)),
    set: (target, key, value) => {
      target[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return record;
}

function regionFixture(): MapProject {
  const p = createMapProject({ width: 65, height: 49 });
  const last = p.terrain.length - 1;
  p.terrain[last] = T.Water;
  p.terrain[0] = T.Water;
  return p;
}

function shoreFixture(): MapProject {
  const p = createMapProject({ width: 128, height: 96 });
  p.settings.softCoast = true;
  for (let r = 3; r < p.rows - 3; r++) {
    for (let c = 3; c < p.columns - 3; c++) {
      const i = r * p.columns + c;
      p.terrain[i] = T.Land;
      p.biome[i] = c < p.columns / 2 ? B.Forest : B.Sand;
    }
  }
  for (let r = 8; r < 11; r++) {
    for (let c = 8; c < 11; c++) {
      const i = r * p.columns + c;
      p.terrain[i] = T.Sea;
      p.biome[i] = B.None;
    }
  }
  return p;
}

describe('F1 mounted Bucket input and rendering contracts', () => {
  let fixture: ComponentFixture<MapCanvas>,
    store: EditorStore,
    host: HTMLElement;
  let records: Map<HTMLCanvasElement, ContextRecord>, seam: CoastProbe;

  function drain(): void {
    for (let n = 0; n < 20 && frames.pending.size; n++) frames.fire();
    expect(frames.pending.size, 'F1 mounted canvas frame queue settles').toBe(
      0,
    );
  }

  function bucket(): BucketInput {
    const api = store as unknown as BucketInput;
    expect(
      typeof api.setPaintMode,
      'F1 exposes paint mode for registered pointer routing',
    ).toBe('function');
    expect(typeof api.fillAt).toBe('function');
    api.setPaintMode('bucket');
    return api;
  }

  function pointer(
    type: string,
    point: Point,
    options: { button?: number; id?: number; primary?: boolean } = {},
  ): void {
    const screen = mapToScreen(store.view(), point);
    const event = new Event(type, { bubbles: true, cancelable: true });
    const values: Record<string, unknown> = {
      clientX: screen.x + 11,
      clientY: screen.y + 17,
      button: options.button ?? 0,
      pointerId: options.id ?? 1,
      isPrimary: options.primary ?? true,
      pointerType: 'mouse',
    };
    for (const [name, value] of Object.entries(values))
      Object.defineProperty(event, name, { value });
    host.dispatchEvent(event);
  }

  function click(
    point: Point,
    options?: { button?: number; id?: number; primary?: boolean },
  ): void {
    pointer('pointerdown', point, options);
    pointer('pointerup', point, options);
  }

  function drawing(): PaintRecord[] {
    const paints: PaintRecord[] = [];
    seam.drawCoastlineLayer(
      contextFor(document.createElement('canvas'), paints).context,
    );
    return paints;
  }

  function expectedDrawing(project: MapProject): PaintRecord[] {
    const paints: PaintRecord[] = [];
    const layers = buildMapLayers(project, 'coloured');
    drawCoastline(
      contextFor(document.createElement('canvas'), paints).context,
      layers.geometry,
      'coloured',
    );
    return paints;
  }

  beforeEach(async () => {
    frames.pending.clear();
    records = new Map();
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
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(480);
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
      providers: [EditorStore],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(regionFixture());
    fixture = TestBed.createComponent(MapCanvas);
    seam = fixture.componentInstance as unknown as CoastProbe;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    const content = (fixture.nativeElement as HTMLElement).querySelector(
      '.konvajs-content',
    );
    expect(content, 'the real mounted Konva stage exists').not.toBeNull();
    host = content!.parentElement!;
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({
      x: 11,
      y: 17,
      left: 11,
      top: 17,
      right: 651,
      bottom: 497,
      width: 640,
      height: 480,
      toJSON: () => ({}),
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

  it('F1 a transformed primary press fills a partial edge cell once without drag or release fills', () => {
    bucket();
    store.selectTool('land');
    store.zoomAt({ x: 50, y: 50 }, 0.75);
    store.panBy(23, -13);
    const p = store.project,
      last = p.terrain.length - 1;
    expect(p.width % CELL_SIZE).not.toBe(0);
    expect(p.height % CELL_SIZE).not.toBe(0);
    expect(store.view().scale).not.toBe(1);
    const changed = vi.fn(),
      subscription = store.regionChanged.subscribe(changed);
    try {
      pointer('pointerdown', { x: p.width - 0.25, y: p.height - 0.25 });
      expect(p.terrain[last]).toBe(T.Land);
      expect(p.biome[last]).toBe(B.Grass);
      expect(store.strokeActive()).toBe(false);
      pointer('pointermove', { x: 1, y: 1 });
      pointer('pointerup', { x: 1, y: 1 });
      expect(p.terrain[0]).toBe(T.Water);
      expect(p.terrain[1]).toBe(T.Sea);
      expect(changed).toHaveBeenCalledTimes(1);
      store.undo();
      expect(p.terrain[last]).toBe(T.Water);
      expect(store.canUndo()).toBe(false);
    } finally {
      subscription.unsubscribe();
    }
  });

  it('F1 secondary nonprimary blocked modal and invalid input cannot fill while Space and middle still pan', () => {
    bucket();
    const p = store.project;
    const original = p.terrain.slice(),
      revision = store.documentRevision();
    for (const options of [{ button: 2 }, { button: 3 }, { primary: false }])
      click({ x: 1, y: 1 }, options);
    for (const point of [
      { x: -1, y: 1 },
      { x: p.width, y: 1 },
      { x: 1, y: p.height },
      { x: NaN, y: 1 },
      { x: 1, y: Infinity },
    ])
      click(point);
    store.openExportDialog();
    expect(store.modalDialogOpen()).toBe(true);
    click({ x: 1, y: 1 });
    store.closeExportDialog();
    pointer('pointerdown', { x: 10, y: 10 }, { id: 11, button: 1 });
    click({ x: 1, y: 1 }, { id: 22 });
    pointer('pointerup', { x: 10, y: 10 }, { id: 11, button: 1 });
    for (const space of [false, true]) {
      const before = store.view();
      if (space)
        document.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: ' ',
            code: 'Space',
            bubbles: true,
          }),
        );
      // Keep screen displacement fixed even though panning changes the map transform.
      const start = mapToScreen(store.view(), { x: 10, y: 10 });
      pointer('pointerdown', { x: 10, y: 10 }, { button: space ? 0 : 1 });
      pointer('pointermove', { x: 12, y: 13 }, { button: space ? 0 : 1 });
      expect(store.view().x).toBeCloseTo(before.x + 2 * before.scale);
      expect(store.view().y).toBeCloseTo(before.y + 3 * before.scale);
      expect(mapToScreen(store.view(), { x: 10, y: 10 })).not.toEqual(start);
      pointer('pointerup', { x: 12, y: 13 }, { button: space ? 0 : 1 });
      if (space)
        document.dispatchEvent(
          new KeyboardEvent('keyup', {
            key: ' ',
            code: 'Space',
            bubbles: true,
          }),
        );
    }
    expect(p.terrain).toEqual(original);
    expect(p.biome.every((b) => b === B.None)).toBe(true);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canUndo()).toBe(false);
  });

  it('F1 Bucket hides the footprint and returning to Brush restores retained preview and continuous drag painting', () => {
    const api = bucket();
    store.setBrushRadius(CELL_SIZE);
    store.setBrushShape('rough');
    pointer('pointermove', { x: 20, y: 20 });
    expect(fixture.componentInstance.brushPreview()).toBeNull();
    api.setPaintMode('brush');
    const preview = fixture.componentInstance.brushPreview();
    expect(preview).not.toBeNull();
    expect(preview!.shape).toBe('rough');
    expect(preview!.diameter).toBe(2 * CELL_SIZE * store.view().scale);
    const p = store.project,
      before = p.terrain.slice();
    const from = { x: 16, y: 20 },
      to = { x: 48, y: 20 };
    const dab = rasterizeSegment(
      p,
      from,
      from,
      store.brushRadius(),
      store.brushShape(),
    );
    const drag = new Set([
      ...dab,
      ...rasterizeSegment(p, from, to, store.brushRadius(), store.brushShape()),
    ]);
    expect(drag.size).toBeGreaterThan(dab.length);
    pointer('pointerdown', from);
    pointer('pointermove', to);
    pointer('pointerup', to);
    expect(
      p.terrain.every((t, i) => t === (drag.has(i) ? T.Land : before[i])),
    ).toBe(true);
    expect(
      p.biome.every((b, i) => b === (drag.has(i) ? B.Grass : B.None)),
    ).toBe(true);
    expect(store.brushShape()).toBe('rough');
    expect(store.brushRadius()).toBe(CELL_SIZE);
    expect(store.canUndo()).toBe(true);
  });

  it('Wilds keep brush painting and the preview while Paint mode is Bucket fill', () => {
    bucket();
    store.loadProject(shoreFixture());
    drain();
    store.selectTool('wilds');
    store.setBrushRadius(2 * CELL_SIZE);
    pointer('pointermove', { x: 40, y: 60 });
    expect(fixture.componentInstance.brushPreview()).not.toBeNull();
    const p = store.project,
      terrain = p.terrain.slice(),
      biome = p.biome.slice();
    const from = { x: 40, y: 60 },
      to = { x: 80, y: 60 };
    const drag = new Set([
      ...rasterizeSegment(p, from, from, store.brushRadius(), store.brushShape()),
      ...rasterizeSegment(p, from, to, store.brushRadius(), store.brushShape()),
    ]);
    pointer('pointerdown', from);
    pointer('pointermove', to);
    pointer('pointerup', to);
    expect(p.wilds).toBeDefined();
    expect(
      Array.from(p.wilds!).every((w, i) => w === (drag.has(i) && p.terrain[i] === T.Land ? 1 : 0)),
    ).toBe(true);
    expect(p.terrain).toEqual(terrain);
    expect(p.biome).toEqual(biome);
    expect(store.canUndo()).toBe(true);
  });

  it('F1 fill rebuilds the mounted coastline once on the final raster next frame and small-grid edits coalesce', () => {
    const api = bucket(),
      side = Math.floor(Math.sqrt(LIVE_COASTLINE_MAX_CELLS));
    for (const columns of [side - 1, side, side + 1]) {
      const p = createMapProject({
        width: columns * CELL_SIZE,
        height: side * CELL_SIZE,
      });
      const island = 5 * p.columns + 5;
      p.terrain[island] = T.Land;
      p.biome[island] = B.Forest;
      store.loadProject(p);
      drain();
      const original = seam.rebuildCoastline.bind(fixture.componentInstance);
      const built: Array<{ terrain: Uint8Array; biome: Uint8Array }> = [];
      const rebuild = vi
        .spyOn(seam, 'rebuildCoastline')
        .mockImplementation(() => {
          built.push({ terrain: p.terrain.slice(), biome: p.biome.slice() });
          original();
        });
      try {
        store.selectTool('land');
        api.fillAt({ x: 1, y: 1 });
        expect(p.terrain.every((t) => t === T.Land)).toBe(true);
        expect(rebuild).not.toHaveBeenCalled();
        if (p.terrain.length <= LIVE_COASTLINE_MAX_CELLS) {
          store.selectTool('snow');
          api.fillAt({ x: 5 * CELL_SIZE + 1, y: 5 * CELL_SIZE + 1 });
          expect(rebuild).not.toHaveBeenCalled();
        }
        frames.fire();
        expect(rebuild).toHaveBeenCalledTimes(1);
        expect(built[0].terrain).toEqual(p.terrain);
        expect(built[0].biome).toEqual(p.biome);
        drain();
        expect(rebuild).toHaveBeenCalledTimes(1);
        expect(drawing()).toEqual(expectedDrawing(p));
      } finally {
        rebuild.mockRestore();
      }
    }
  }, 30000);

  it('F1 a filled raster above the coastal cap keeps the raster-only canvas and export fallback', () => {
    const api = bucket(),
      side = Math.floor(Math.sqrt(MAX_COASTAL_CELLS));
    const p = createMapProject({
      width: (side + 1) * CELL_SIZE,
      height: side * CELL_SIZE,
    });
    for (let r = 0; r < p.rows; r++) {
      for (let c = 0; c < p.columns; c++) {
        if ((r + c) % 2) {
          const i = r * p.columns + c;
          p.terrain[i] = T.Land;
          p.biome[i] = B.Grass;
        }
      }
    }
    p.settings.softCoast = true;
    store.loadProject(p);
    drain();
    expect(countCoastalCells(p)).toBeGreaterThan(MAX_COASTAL_CELLS);
    store.selectTool('water');
    api.fillAt({ x: 1, y: 1 });
    expect(p.terrain[0]).toBe(T.Water);
    drain();
    const canvasLayers = buildCoastlineLayers(p, 'coloured');
    expect(canvasLayers.capped).toBe(true);
    expect(drawing()).toEqual([]);
    expect(buildMapLayers(p, 'coloured').geometry.contours).toEqual([]);
    const raster = imageData(p.columns, p.rows);
    renderCells(p, raster);
    expect(
      [...records.values()].some(
        (record) =>
          record.pixels?.width === raster.width &&
          record.pixels.height === raster.height &&
          record.pixels.data.every((byte, i) => byte === raster.data[i]),
      ),
    ).toBe(true);
  }, 30000);

  it('F1 committed terrain and biome fills refresh mounted raster and Soft coast drawing to the shared export result', () => {
    const api = bucket(),
      p = shoreFixture();
    store.loadProject(p);
    drain();
    const original = drawing();
    expect(original.length).toBeGreaterThan(0);
    expect(original).toEqual(expectedDrawing(p));
    for (const [tool, point] of [
      ['land', { x: 9 * CELL_SIZE + 1, y: 9 * CELL_SIZE + 1 }],
      ['snow', { x: 5 * CELL_SIZE + 1, y: 5 * CELL_SIZE + 1 }],
    ] as const) {
      const before = drawing(),
        beforeTerrain = p.terrain.slice(),
        beforeBiome = p.biome.slice();
      store.selectTool(tool);
      api.fillAt(point);
      drain();
      const after = drawing(),
        expected = expectedDrawing(p);
      expect(after).not.toEqual(before);
      expect(after).toEqual(expected);
      const seed = mapToCellIndex(p, point.x, point.y);
      expect(p.terrain[seed]).toBe(T.Land);
      expect(p.biome[seed]).toBe(tool === 'land' ? B.Grass : B.Snow);
      expect(p.terrain[0]).toBe(beforeTerrain[0]);
      expect(p.biome[0]).toBe(beforeBiome[0]);
      const unchanged = 5 * p.columns + p.columns - 5;
      expect(p.terrain[unchanged]).toBe(beforeTerrain[unchanged]);
      expect(p.biome[unchanged]).toBe(beforeBiome[unchanged]);
      const raster = imageData(p.columns, p.rows);
      renderCells(p, raster);
      expect(
        [...records.values()].some(
          (record) =>
            record.pixels?.width === raster.width &&
            record.pixels.height === raster.height &&
            record.pixels.data.every((byte, i) => byte === raster.data[i]),
        ),
      ).toBe(true);
    }
  });
});
