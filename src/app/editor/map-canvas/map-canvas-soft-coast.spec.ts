import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { buildCoastlineLayers, MAX_COASTAL_CELLS } from '../../map/coastline-cap';
import { COASTLINE_WIDTH, drawCoastline } from '../../map/coastline-render';
import { buildDetailProject } from '../../map/detail-project';
import { CELL_SIZE, createMapProject, type MapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { renderCells, type PixelBuffer } from '../../map/raster-renderer';
import { MAP_THEMES, projectTheme } from '../../map/themes';
import { LIVE_COASTLINE_MAX_CELLS } from '../coastline-schedule';
import { prepareDetailRender } from '../detail-render-data';
import { EditorStore } from '../editor-store';
import { MapCanvas } from './map-canvas';

const frames = vi.hoisted(() => {
  const queued = new Map<number, FrameRequestCallback>();
  let next = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = ++next;
    queued.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queued.delete(id); });
  return {
    queued,
    fire() {
      for (const [id, callback] of [...queued]) if (queued.delete(id)) callback(0);
    },
  };
});

type CanvasOp = [string, ...unknown[]];
interface CanvasPaint {
  path: CanvasOp[];
  width: unknown;
  color: unknown;
  alpha: unknown;
}
interface CanvasProbe {
  rebuildCoastline(): void;
  drawCoastlineLayer(context: CanvasRenderingContext2D): void;
}
interface SoftChoice {
  softCoast(): boolean;
  setSoftCoast(input: unknown): boolean;
}
interface CanvasRecord {
  context: CanvasRenderingContext2D;
  pixels: PixelBuffer | null;
}

function buffer(width: number, height: number): ImageData {
  return { width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: 'srgb' };
}

function contextFor(canvas: HTMLCanvasElement, paints: CanvasPaint[], sources?: Set<HTMLCanvasElement>): CanvasRecord {
  const record: CanvasRecord = { context: null as unknown as CanvasRenderingContext2D, pixels: null };
  let path: CanvasOp[] = [];
  const stack: Record<string, unknown>[] = [];
  const state: Record<string, unknown> = {
    canvas, lineWidth: 1, strokeStyle: '#000000', globalAlpha: 1,
  };
  const methods: Record<string, (...args: unknown[]) => unknown> = {
    save: () => { stack.push({ lineWidth: state['lineWidth'], strokeStyle: state['strokeStyle'], globalAlpha: state['globalAlpha'] }); },
    restore: () => { Object.assign(state, stack.pop()); },
    beginPath: () => { path = []; },
    stroke: () => { paints.push({ path: path.slice(), width: state['lineWidth'], color: state['strokeStyle'], alpha: state['globalAlpha'] }); },
    createImageData: (w, h) => buffer(Number(w), Number(h)),
    getImageData: (_x, _y, w, h) => buffer(Number(w), Number(h)),
    putImageData: (image) => {
      const pixels = image as ImageData;
      record.pixels = { width: pixels.width, height: pixels.height, data: pixels.data.slice() };
    },
    drawImage: (source) => { if (source instanceof HTMLCanvasElement) sources?.add(source); },
    measureText: (text) => ({ width: String(text).length * 8 }),
    createPattern: () => ({}),
    getLineDash: () => [],
    isPointInPath: () => false,
  };
  for (const name of ['moveTo', 'lineTo', 'closePath', 'rect']) {
    methods[name] = (...args) => { path.push([name, ...args]); };
  }
  record.context = new Proxy(state, {
    get: (target, key) => key in target ? target[String(key)] : methods[String(key)] ?? (() => undefined),
    set: (target, key, value) => { target[String(key)] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return record;
}

function shore(): MapProject {
  const project = createMapProject({ width: 256, height: 256 });
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns / 2; col++) {
      const i = row * project.columns + col;
      project.terrain[i] = TerrainCode.Land;
      project.biome[i] = BiomeCode.Grass;
    }
  }
  return project;
}

describe('B2 mounted canvas Soft coast integration', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let seam: CanvasProbe;
  let paints: CanvasPaint[];
  let records: Map<HTMLCanvasElement, CanvasRecord>;
  let sources: Set<HTMLCanvasElement>;

  beforeEach(async () => {
    frames.queued.clear();
    paints = [];
    records = new Map();
    sources = new Set();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let record = records.get(this);
      if (!record) { record = contextFor(this, paints, sources); records.set(this, record); }
      return record.context;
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
    store.loadProject(shore());
    fixture = TestBed.createComponent(MapCanvas);
    seam = fixture.componentInstance as unknown as CanvasProbe;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    drain();
    paints.length = 0;
  });

  afterEach(() => {
    fixture?.destroy();
    drain();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  function drain(): void {
    for (let i = 0; i < 20 && frames.queued.size; i++) frames.fire();
    expect(frames.queued.size, 'B2 canvas frames finish').toBe(0);
  }

  function soft(): SoftChoice {
    const result = store as unknown as SoftChoice;
    expect(typeof result.setSoftCoast, 'B2 exposes its map-setting toggle').toBe('function');
    return result;
  }

  function cachedDrawing(): CanvasPaint[] {
    const result: CanvasPaint[] = [];
    seam.drawCoastlineLayer(contextFor(document.createElement('canvas'), result).context);
    return result;
  }

  function prebuild(project: MapProject): void {
    const raster = buffer(project.columns, project.rows);
    renderCells(project, raster, undefined, projectTheme(project));
    prepareDetailRender(project, { raster, coastline: buildCoastlineLayers(project, projectTheme(project)) });
  }

  it('B2 accepted toggles immediately refresh cached and displayed coasts and restore each theme when disabled', async () => {
    const setting = soft();
    for (const theme of MAP_THEMES) {
      store.setTheme(theme);
      drain();
      const off = cachedDrawing();
      expect(off.length).toBeGreaterThan(0);
      paints.length = 0;
      expect(setting.setSoftCoast(true)).toBe(true);
      drain();
      const on = cachedDrawing();
      expect(on).not.toEqual(off);
      expect(on.some((s) => Number(s.width) > COASTLINE_WIDTH)).toBe(true);
      for (const stroke of on) expect(paints, `${theme}: the mounted renderer painted the new cache`).toContainEqual(stroke);
      expect(setting.setSoftCoast(false)).toBe(true);
      drain();
      expect(cachedDrawing()).toEqual(off);
    }
    fixture.destroy();
    const rebuild = vi.spyOn(seam, 'rebuildCoastline');
    expect(setting.setSoftCoast(true)).toBe(true);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(rebuild).not.toHaveBeenCalled();
  });

  it('strength and width changes immediately refresh the cached and displayed coast', () => {
    expect(soft().setSoftCoast(true)).toBe(true);
    drain();
    const plain = cachedDrawing();
    paints.length = 0;
    expect(store.setSoftCoastWidth(1.5)).toBe(true);
    drain();
    const wider = cachedDrawing();
    expect(wider).not.toEqual(plain);
    expect(Math.max(...wider.map((s) => Number(s.width)))).toBe(36);
    for (const stroke of wider) expect(paints, 'the mounted renderer painted the new cache').toContainEqual(stroke);
    expect(store.setSoftCoastWidth(1)).toBe(true);
    drain();
    expect(cachedDrawing()).toEqual(plain);
  });

  it('coast colour changes immediately refresh the cached and displayed coast', () => {
    const plain = cachedDrawing();
    paints.length = 0;
    expect(store.setCoastlineColor('#8b4513')).toBe(true);
    drain();
    const outlined = cachedDrawing();
    expect(outlined.map((s) => s.color)).toContain('#8b4513');
    for (const stroke of outlined) expect(paints, 'the mounted renderer painted the new cache').toContainEqual(stroke);
    expect(soft().setSoftCoast(true)).toBe(true);
    expect(store.setSoftCoastWaterColor('#40e0d0')).toBe(true);
    drain();
    expect(cachedDrawing().some((s) => String(s.color).startsWith('rgba(64,224,208,'))).toBe(true);
    expect(soft().setSoftCoast(false)).toBe(true);
    expect(store.setCoastlineColor(null)).toBe(true);
    drain();
    expect(cachedDrawing()).toEqual(plain);
  });

  it('B2 inherited detail settings persist and prebuilt first drawing matches a saved v4 reopen', () => {
    const source = shore();
    Object.assign(source.settings, { softCoast: true });
    const detail = buildDetailProject(source, {
      area: { x: 64, y: 32, width: 128, height: 128 }, scale: 2,
      name: 'Soft detail', addCoastlineDetail: false,
    });
    expect(Reflect.get(detail.settings, 'softCoast')).toBe(true);
    const text = serializeProject(detail), file = JSON.parse(text);
    expect(file.version).toBe(4);
    prebuild(detail);
    store.loadProject(detail);
    drain();
    const first = cachedDrawing();
    const parsed = parseProjectFile(text);
    expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    store.loadProject(parsed.project);
    drain();
    expect(cachedDrawing()).toEqual(first);
    expect(file.settings.softCoast).toBe(true);
    expect(first.some((s) => Number(s.width) > COASTLINE_WIDTH)).toBe(true);
    expect(soft().softCoast()).toBe(true);
  });

  it('B2 a toggle during staged detail installation wins over prebuilt rendering without losing raster data', () => {
    const detail = shore();
    detail.settings.detailOf = { parentTitle: 'World', x: 0, y: 0, width: 128, height: 128, scale: 2 };
    store.loadProject(detail);
    drain();
    const enabled = shore();
    const island = 50 * enabled.columns + 50;
    enabled.terrain[island] = TerrainCode.Land;
    enabled.biome[island] = BiomeCode.Forest;
    enabled.settings.detailOf = { ...detail.settings.detailOf };
    const off: CanvasPaint[] = [];
    drawCoastline(contextFor(document.createElement('canvas'), off).context,
      buildCoastlineLayers(enabled, 'coloured').geometry, 'coloured');
    Object.assign(enabled.settings, { softCoast: true });
    prebuild(enabled);
    sources.clear();
    store.loadProject(enabled);
    expect(frames.queued.size).toBeGreaterThan(0);
    expect(soft().setSoftCoast(false)).toBe(true);
    drain();
    expect(cachedDrawing()).toEqual(off);
    const expected = buffer(enabled.columns, enabled.rows);
    renderCells(enabled, expected);
    expect([...sources].some((canvas) => {
      const pixels = records.get(canvas)?.pixels;
      return pixels?.width === expected.width && pixels.height === expected.height &&
        pixels.data.every((byte, i) => byte === expected.data[i]);
    })).toBe(true);
    expect(store.canvasMessage()).toBe('');
  });

  it('B2 enabled strokes preserve live frame coalescing large-grid raster streaming and view cache reuse', async () => {
    const side = Math.floor(Math.sqrt(LIVE_COASTLINE_MAX_CELLS));
    const enabledDrawings: CanvasPaint[][] = [];
    for (const columns of [side, side + 1]) {
      const project = createMapProject({ width: columns * CELL_SIZE, height: side * CELL_SIZE });
      for (let row = 5; row < 20; row++) {
        for (let col = 5; col < 20; col++) {
          const i = row * project.columns + col;
          project.terrain[i] = TerrainCode.Land;
          project.biome[i] = BiomeCode.Grass;
        }
      }
      Object.assign(project.settings, { softCoast: true });
      store.loadProject(project);
      drain();
      enabledDrawings.push(cachedDrawing());
      const original = seam.rebuildCoastline.bind(fixture.componentInstance);
      const build = vi.spyOn(seam, 'rebuildCoastline');
      const builtTerrain: Uint8Array[] = [];
      // Capture the input at the real build boundary, without replacing the mounted scheduler.
      build.mockImplementation(() => { builtTerrain.push(store.project.terrain.slice()); original(); });
      store.selectTool('land');
      store.setBrushRadius(CELL_SIZE * 2);
      const rasterBytes = () => [...records.values()].filter((r) =>
        r.pixels?.width === project.columns && r.pixels.height === project.rows).map((r) => Array.from(r.pixels!.data));
      const before = rasterBytes();
      const deferred = project.terrain.length > LIVE_COASTLINE_MAX_CELLS;
      sources.clear();
      store.beginStroke({ x: 140, y: 140 });
      store.extendStroke({ x: 160, y: 140 });
      expect(rasterBytes()).not.toEqual(before);
      expect(build).not.toHaveBeenCalled();
      frames.fire();
      expect(build).toHaveBeenCalledTimes(deferred ? 0 : 1);
      const painted = Math.floor(140 / CELL_SIZE) * project.columns + Math.floor(140 / CELL_SIZE);
      expect(project.terrain[painted]).toBe(TerrainCode.Land);
      const expectedRaster = buffer(project.columns, project.rows);
      renderCells(project, expectedRaster);
      expect([...sources].some((canvas) => {
        const pixels = records.get(canvas)?.pixels;
        return pixels?.width === project.columns && pixels.height === project.rows &&
          [0, 1, 2, 3].every((channel) =>
            pixels.data[painted * 4 + channel] === expectedRaster.data[painted * 4 + channel]);
      }), 'a terrain raster is displayed during the changed stroke').toBe(true);
      store.extendStroke({ x: 180, y: 140 });
      store.extendStroke({ x: 200, y: 140 });
      frames.fire();
      expect(build).toHaveBeenCalledTimes(deferred ? 0 : 2);
      store.endStroke();
      expect(build).toHaveBeenCalledTimes(deferred ? 0 : 2);
      frames.fire();
      expect(build).toHaveBeenCalledTimes(deferred ? 1 : 2);
      expect(builtTerrain.at(-1)).toEqual(project.terrain);
      drain();
      const count = build.mock.calls.length, drawing = cachedDrawing();
      store.panBy(20, -10);
      store.zoomIn();
      fixture.detectChanges();
      await fixture.whenStable();
      drain();
      expect(build).toHaveBeenCalledTimes(count);
      expect(cachedDrawing()).toEqual(drawing);
      build.mockRestore();
    }
    for (const drawing of enabledDrawings) expect(drawing.some((s) => Number(s.width) > COASTLINE_WIDTH)).toBe(true);
  }, 30000);

  it('B2 capped canvas keeps the saved toggle without repeating the cap notice or drawing paper effects', () => {
    const side = Math.floor(Math.sqrt(MAX_COASTAL_CELLS));
    const project = createMapProject({ width: (side + 1) * CELL_SIZE, height: side * CELL_SIZE });
    for (let row = 0; row < project.rows; row++) {
      for (let col = 0; col < project.columns; col++) {
        const i = row * project.columns + col;
        if ((row + col) % 2) { project.terrain[i] = TerrainCode.Land; project.biome[i] = BiomeCode.Grass; }
      }
    }
    project.settings.theme = 'parchment';
    const report = vi.spyOn(store, 'reportCanvasProblem');
    store.loadProject(project);
    drain();
    expect(report).toHaveBeenCalledTimes(1);
    expect(store.canvasMessage()).not.toBe('');
    expect(cachedDrawing()).toEqual([]);
    const setting = soft();
    setting.setSoftCoast(true);
    drain();
    expect(cachedDrawing()).toEqual([]);
    expect(JSON.parse(serializeProject(project)).settings.softCoast).toBe(true);
    setting.setSoftCoast(false);
    drain();
    expect(cachedDrawing()).toEqual([]);
    expect(report).toHaveBeenCalledTimes(1);
  }, 30000);
});
