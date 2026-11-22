import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { buildCoastlineLayers } from '../../map/coastline-cap';
import { COASTLINE_WIDTH, drawVisibleCoastline } from '../../map/coastline-render';
import type { Point } from '../../map/coordinates';
import { CELL_SIZE, createMapProject, type MapProject } from '../../map/map-project';
import { renderCells, renderHiddenTerrainMask, type PixelBuffer } from '../../map/raster-renderer';
import { mapThemePalette } from '../../map/themes';
import { defersStrokeCoastline, LIVE_COASTLINE_MAX_CELLS } from '../coastline-schedule';
import { prepareDetailRender } from '../detail-render-data';
import { EditorStore } from '../editor-store';
import { MapCanvas } from './map-canvas';

const installFrames = vi.hoisted(() => {
  let nextId = 0;
  const queued = new Map<number, FrameRequestCallback>();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback): number => {
    const id = ++nextId;
    queued.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number): void => { queued.delete(id); });
  return {
    queued,
    frame(): void {
      const batch = [...queued];
      for (const [id, callback] of batch) {
        if (!queued.delete(id)) continue;
        callback(0);
      }
    },
  };
});

type InstallPathCommand = (string | number)[];
interface InstallCanvasRecord {
  context: CanvasRenderingContext2D;
  pixels: PixelBuffer | null;
}
interface InstallStrokeRecord {
  path: InstallPathCommand[];
  width: number;
  color: unknown;
}

function installImageData(width: number, height: number): ImageData {
  return { width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: 'srgb' };
}

function installContext(
  canvas: HTMLCanvasElement,
  strokes: InstallStrokeRecord[],
  sources: Set<HTMLCanvasElement>,
): InstallCanvasRecord {
  const record: InstallCanvasRecord = { context: null as unknown as CanvasRenderingContext2D, pixels: null };
  let path: InstallPathCommand[] = [];
  const saved: { lineWidth: number; strokeStyle: unknown; fillStyle: unknown; globalAlpha: number }[] = [];
  const state: Record<string, unknown> = {
    canvas, lineWidth: 1, strokeStyle: '#000000', fillStyle: '#000000', globalAlpha: 1,
    save: () => saved.push({
      lineWidth: Number(state['lineWidth']), strokeStyle: state['strokeStyle'],
      fillStyle: state['fillStyle'], globalAlpha: Number(state['globalAlpha']),
    }),
    restore: () => { const prior = saved.pop(); if (prior) Object.assign(state, prior); },
    beginPath: () => { path = []; },
    moveTo: (x: number, y: number) => path.push(['move', x, y]),
    lineTo: (x: number, y: number) => path.push(['line', x, y]),
    closePath: () => path.push(['close']),
    stroke: () => strokes.push({
      path: path.map((command) => [...command]),
      width: Number(state['lineWidth']), color: state['strokeStyle'],
    }),
    createImageData: installImageData,
    getImageData: (_x: number, _y: number, width: number, height: number) => installImageData(width, height),
    putImageData: (pixels: ImageData) => {
      record.pixels = { width: pixels.width, height: pixels.height, data: pixels.data.slice() };
    },
    drawImage: (source: CanvasImageSource) => {
      if (source instanceof HTMLCanvasElement) sources.add(source);
    },
    measureText: (text: string) => ({ width: text.length * 8 }),
    getLineDash: () => [],
    createPattern: () => null,
    isPointInPath: () => false,
  };
  record.context = new Proxy(state, {
    get: (target, key) => typeof key === 'string' && key in target ? target[key] : () => undefined,
    set: (target, key, value) => { target[String(key)] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return record;
}

function installBuffer(project: MapProject): PixelBuffer {
  return { width: project.columns, height: project.rows, data: new Uint8ClampedArray(project.columns * project.rows * 4) };
}

function installDetailProject(large: boolean): MapProject {
  const side = Math.floor(Math.sqrt(LIVE_COASTLINE_MAX_CELLS));
  const project = createMapProject(large
    ? { width: (side + 1) * CELL_SIZE, height: side * CELL_SIZE }
    : { width: 128, height: 128 });
  expect(defersStrokeCoastline(project.columns, project.rows)).toBe(large);
  project.settings.detailOf = {
    parentTitle: 'World', x: 0, y: 0, width: project.width / 2, height: project.height / 2, scale: 2,
  };
  project.settings.hiddenLayers = ['water'];
  const seed = 6 * project.columns + 6;
  project.terrain[seed] = TerrainCode.Land;
  project.biome[seed] = BiomeCode.Grass;
  return project;
}

describe('CL1 real canvas staged detail installation', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let strokes: InstallStrokeRecord[];
  let sources: Set<HTMLCanvasElement>;
  let contexts: Map<HTMLCanvasElement, InstallCanvasRecord>;
  const firstPaint: Point = { x: (20 + 0.5) * CELL_SIZE, y: (20 + 0.5) * CELL_SIZE };
  const secondPaint: Point = { x: (24 + 0.5) * CELL_SIZE, y: firstPaint.y };

  beforeEach(async () => {
    installFrames.queued.clear();
    strokes = [];
    sources = new Set();
    contexts = new Map();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let record = contexts.get(this);
      if (!record) {
        record = installContext(this, strokes, sources);
        contexts.set(this, record);
      }
      return record.context;
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(480);
    vi.stubGlobal('ResizeObserver', class InstallResizeObserver {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 64, height: 64 }));
    fixture = TestBed.createComponent(MapCanvas);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    drain();
    sources.clear();
    strokes.length = 0;
  });

  afterEach(() => {
    fixture?.destroy();
    drain();
    vi.restoreAllMocks();
  });

  afterAll(() => vi.unstubAllGlobals());

  function drain(): void {
    for (let count = 0; count < 20 && installFrames.queued.size; count++) installFrames.frame();
    expect(installFrames.queued.size).toBe(0);
  }

  function open(large = false): MapProject {
    const project = installDetailProject(large);
    const raster = installBuffer(project), mask = installBuffer(project);
    renderCells(project, raster);
    renderHiddenTerrainMask(project, mask, undefined, 'water');
    prepareDetailRender(project, {
      raster, coastline: buildCoastlineLayers(project, 'coloured'), masks: { water: mask },
    });
    store.loadProject(project);
    store.selectTool('land');
    store.setBrushRadius(CELL_SIZE);
    expect(installFrames.queued.size).toBeGreaterThan(0);
    return project;
  }

  function expectedOutline(project: MapProject): InstallPathCommand[] {
    const expected: InstallStrokeRecord[] = [];
    const record = installContext(document.createElement('canvas'), expected, new Set());
    const coastline = buildCoastlineLayers(project, 'coloured');
    expect(coastline.capped).toBe(false);
    drawVisibleCoastline(record.context, coastline.geometry, { land: true, water: false }, 'coloured');
    const outline = expected.find((stroke) => stroke.width === COASTLINE_WIDTH && stroke.color === mapThemePalette('coloured').ink);
    if (!outline) throw new Error('CL1 fixture must have a drawable outline');
    return outline.path;
  }

  function latestOutline(): InstallPathCommand[] {
    const outlines = strokes.filter((stroke) => stroke.width === COASTLINE_WIDTH && stroke.color === mapThemePalette('coloured').ink);
    const last = outlines[outlines.length - 1];
    if (!last) throw new Error('CL1 canvas did not draw an outline');
    return last.path;
  }

  function assertPixels(project: MapProject, points: Point[]): void {
    const displayed = [...sources]
      .filter((canvas) => canvas.width === project.columns && canvas.height === project.rows)
      .map((canvas) => contexts.get(canvas)?.pixels)
      .filter((pixels): pixels is PixelBuffer => !!pixels);
    const seedOffset = (6 * project.columns + 6) * 4;
    const raster = displayed.find((pixels) => pixels.data[seedOffset + 3] === 255);
    const mask = displayed.find((pixels) => pixels.data[seedOffset + 3] === 0);
    if (!raster || !mask) throw new Error('CL1 displayed raster and hidden-water mask must both exist');
    const expectedRaster = installBuffer(project), expectedMask = installBuffer(project);
    renderCells(project, expectedRaster);
    renderHiddenTerrainMask(project, expectedMask, undefined, 'water');
    for (const point of points) {
      const index = Math.floor(point.y / CELL_SIZE) * project.columns + Math.floor(point.x / CELL_SIZE);
      expect(project.terrain[index]).toBe(TerrainCode.Land);
      expect(Array.from(raster.data.subarray(index * 4, index * 4 + 4)))
        .toEqual(Array.from(expectedRaster.data.subarray(index * 4, index * 4 + 4)));
      expect(Array.from(mask.data.subarray(index * 4, index * 4 + 4)))
        .toEqual(Array.from(expectedMask.data.subarray(index * 4, index * 4 + 4)));
    }
    expect(store.canvasMessage()).toBe('');
  }

  it('CL1 preserves pixels masks and a live outline when painting before the first detail raster frame', () => {
    const project = open();
    const preparedOutline = expectedOutline(project);
    store.beginStroke(firstPaint);
    installFrames.frame();
    const editedOutline = expectedOutline(project);
    expect(editedOutline).not.toEqual(preparedOutline);
    expect(latestOutline()).toEqual(editedOutline);
    drain();
    assertPixels(project, [firstPaint]);
    expect(latestOutline()).toEqual(editedOutline);
    store.endStroke();
    drain();
    expect(latestOutline()).toEqual(editedOutline);
  });

  it('CL1 keeps both live terrain updates between raster and coastline installation on a nondeferring grid', () => {
    const project = open();
    installFrames.frame();
    store.beginStroke(firstPaint);
    store.extendStroke(secondPaint);
    expect(store.strokeActive()).toBe(true);
    installFrames.frame();
    const editedOutline = expectedOutline(project);
    expect(latestOutline()).toEqual(editedOutline);
    drain();
    assertPixels(project, [firstPaint, secondPaint]);
    expect(latestOutline()).toEqual(editedOutline);
    store.endStroke();
    drain();
    expect(latestOutline()).toEqual(editedOutline);
  });

  it('CL1 preserves stroke-end coastline deferral across staged installation on a large detail grid', () => {
    const project = open(true);
    installFrames.frame();
    const preparedOutline = expectedOutline(project);
    store.beginStroke(firstPaint);
    drain();
    expect(store.strokeActive()).toBe(true);
    const editedOutline = expectedOutline(project);
    expect(editedOutline).not.toEqual(preparedOutline);
    const duringStroke = strokes.filter((stroke) => stroke.width === COASTLINE_WIDTH && stroke.color === mapThemePalette('coloured').ink);
    for (const stroke of duringStroke) expect(stroke.path).not.toEqual(editedOutline);
    assertPixels(project, [firstPaint]);
    store.endStroke();
    installFrames.frame();
    expect(latestOutline()).toEqual(editedOutline);
    drain();
    expect(latestOutline()).toEqual(editedOutline);
  }, 60000);
});
