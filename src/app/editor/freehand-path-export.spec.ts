import { ComponentFixture, TestBed } from '@angular/core/testing';
import { mapToScreen, type Point } from '../map/coordinates';
import { createMapProject } from '../map/map-project';
import { ROAD_COLOR, SEA_ROUTE_COLOR, RIVER_COLOR, seaRouteDash } from '../map/path-render';
import { RIVER_SOURCE_WIDTH_RATIO, type PlacedPath } from '../map/paths';
import { EditorStore } from './editor-store';
import { MapCanvas } from './map-canvas/map-canvas';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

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
      expect(callbacks.size, 'W1 export canvas frames drain').toBe(0);
    },
  };
});

interface FreehandExportEditor {
  setFreehandEnabled(enabled: boolean): void;
  beginFreehandPath(map: Point, screen: Point): boolean;
  extendFreehandPath(map: Point, screen: Point): void;
  finishFreehandPath(map: Point, screen: Point): boolean;
}
interface Stroke {
  color: unknown;
  width: number;
  dash: number[];
  offset: number;
  points: Point[];
  curved: boolean;
}
interface CanvasTrace {
  context: CanvasRenderingContext2D;
  strokes: Stroke[];
  transforms: [string, number, number][];
}
function recorder(canvas: HTMLCanvasElement): CanvasTrace {
  const strokes: Stroke[] = [], transforms: [string, number, number][] = [];
  let points: Point[] = [], curved = false;
  let style = { color: undefined as unknown, width: 1, dash: [] as number[], offset: 0 };
  const saved: typeof style[] = [];
  const state: Record<string, unknown> = {
    canvas,
    save: () => saved.push({ ...style, dash: [...style.dash] }),
    restore: () => { style = saved.pop() ?? style; },
    beginPath: () => { points = []; curved = false; },
    moveTo: (x: number, y: number) => points.push({ x, y }),
    lineTo: (x: number, y: number) => points.push({ x, y }),
    bezierCurveTo: () => { curved = true; },
    stroke: () => strokes.push({ ...style, dash: [...style.dash], points: structuredClone(points), curved }),
    setLineDash: (dash: number[]) => { style.dash = [...dash]; },
    getLineDash: () => [...style.dash],
    translate: (x: number, y: number) => transforms.push(['translate', x + 0, y + 0]),
    scale: (x: number, y: number) => transforms.push(['scale', x, y]),
    createImageData: (width: number, height: number) =>
      ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    getImageData: (_x: number, _y: number, width: number, height: number) =>
      ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    measureText: () => ({ width: 8 }),
  };
  const context = new Proxy(state, {
    get: (target, key) => key in target ? target[String(key)] : () => {},
    set(target, key, value) {
      if (key === 'strokeStyle') style.color = value;
      if (key === 'lineWidth') style.width = value;
      if (key === 'lineDashOffset') style.offset = value;
      target[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { context, strokes, transforms };
}
function text(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('W1 SVG read failed'));
    reader.readAsText(blob);
  });
}

describe('W1 committed freehand rendering contract', () => {
  let traces: Map<HTMLCanvasElement, CanvasTrace>, encoded: HTMLCanvasElement[];
  let fixture: ComponentFixture<MapCanvas> | undefined;
  beforeEach(() => {
    traces = new Map();
    encoded = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let trace = traces.get(this);
      if (!trace) { trace = recorder(this); traces.set(this, trace); }
      return trace.context;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
      encoded.push(this);
      callback(new Blob(['W1 PNG recording'], { type: 'image/png' }));
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(4096);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
  });
  afterEach(() => {
    fixture?.destroy();
    fixture = undefined;
    frames.drain();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  it('W1 canvas PNG tiles and SVG preserve linear styles taper and sea-route phase at a seam', async () => {
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    const store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 4096, height: 512 }));
    store.selectTool('draw-path');
    const prefs = store as unknown as FreehandExportEditor;
    expect(typeof prefs.setFreehandEnabled, 'W1 produces ordinary paths for every encoder').toBe('function');
    prefs.setFreehandEnabled(true);
    const road = [{ x: 100, y: 80 }, { x: 2000, y: 130 }, { x: 2200, y: 80 }, { x: 3900, y: 80 }];
    const route = road.map((p) => ({ x: p.x, y: p.y + 100 }));
    const river = [{ x: 100, y: 350 }, { x: 3900, y: 350 }];
    for (const [kind, width, points] of [
      ['road', 8, road], ['sea-route', 4, route], ['river', 10, river],
    ] as const) {
      store.selectPathKind(kind);
      store.setPathWidth(width);
      expect(prefs.beginFreehandPath(points[0], mapToScreen(store.view(), points[0]))).toBe(true);
      for (const p of points.slice(1, -1)) prefs.extendFreehandPath(p, mapToScreen(store.view(), p));
      const last = points.at(-1)!;
      prefs.finishFreehandPath(last, mapToScreen(store.view(), last));
    }
    expect(store.project.paths.length).toBe(3);
    expect(store.project.paths[0].points).toEqual(road);
    expect(store.project.paths[1].points).toEqual(route);
    const riverPath = store.project.paths[2];
    expect(riverPath.points.length).toBeGreaterThanOrEqual(5);
    expect(riverPath.points[0]).toEqual(river[0]);
    expect(riverPath.points.at(-1)).toEqual(river[1]);
    expect(riverPath.points.every((p, i) => p.y === 350 && (i === 0 || p.x > riverPath.points[i - 1].x))).toBe(true);
    const committed = structuredClone(store.project.paths);
    fixture = TestBed.createComponent(MapCanvas);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    frames.drain();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    const canvasStrokes = [...traces.values()].flatMap((t) => t.strokes);
    assertDrawing(canvasStrokes, committed, true);

    // Keep an unrelated preview alive across all export entry points.
    prefs.beginFreehandPath({ x: 250, y: 450 }, { x: 250, y: 450 });
    prefs.extendFreehandPath({ x: 600, y: 480 }, { x: 600, y: 480 });
    await TestBed.inject(PngEncoder).encode(store.project);
    const png = traces.get(encoded.at(-1)!)!;
    assertDrawing(png.strokes, committed);
    const job = await TestBed.inject(TileEncoder).prepareSnapshot(snapshotProject(store.project), undefined, undefined, {
      format: 'png', scale: 1, tileSize: 2048,
    });
    expect(job.grid.tiles.some((tile) => tile.x === 2048)).toBe(true);
    try {
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        const trace = traces.get(encoded.at(-1)!)!;
        expect(trace.transforms).toContainEqual(['translate', -tile.x + 0, -tile.y + 0]);
        assertDrawing(trace.strokes, committed);
      }
    } finally { job.release(); }
    const svg = new DOMParser().parseFromString(await text(await TestBed.inject(SvgEncoder).encode(store.project)), 'image/svg+xml');
    expect(svg.querySelector('parsererror')).toBeNull();
    for (const [kind, color] of [['road', ROAD_COLOR], ['sea-route', SEA_ROUTE_COLOR], ['river', RIVER_COLOR]] as const) {
      const elements = [...svg.querySelectorAll(`path[stroke="${color}"]`)];
      const path = committed.find((p) => p.kind === kind)!;
      if (kind === 'river') {
        expect(elements.length).toBe(path.points.length - 1);
        elements.forEach((element, index) => {
          expectSvgPoints(element, [path.points[index], path.points[index + 1]]);
          expect(Number(element.getAttribute('stroke-width'))).toBeCloseTo(riverWidth(path, index), 2);
        });
      } else {
        expect(elements.length).toBe(1);
        expectSvgPoints(elements[0], kind === 'road' ? road : route);
        expect(Number(elements[0].getAttribute('stroke-width'))).toBe(path.width);
        const dash = elements[0].getAttribute('stroke-dasharray');
        if (kind === 'sea-route') {
          expect(dash!.split(/[ ,]+/).map(Number)).toEqual(seaRouteDash(path.width));
          expect(Number(elements[0].getAttribute('stroke-dashoffset') ?? 0)).toBe(0);
        } else expect(dash === null || dash === 'none').toBe(true);
      }
    }
    expect(store.project.paths).toEqual(committed);
  });
});

function riverWidth(path: PlacedPath, index: number): number {
  return path.width * (RIVER_SOURCE_WIDTH_RATIO + (1 - RIVER_SOURCE_WIDTH_RATIO) * index / (path.points.length - 2));
}
function assertDrawing(strokes: Stroke[], paths: PlacedPath[], repeated = false): void {
  for (const [kind, color] of [['road', ROAD_COLOR], ['sea-route', SEA_ROUTE_COLOR], ['river', RIVER_COLOR]] as const) {
    const path = paths.find((p) => p.kind === kind)!;
    const drawn = strokes.filter((s) => s.color === color);
    const count = kind === 'river' ? path.points.length - 1 : 1;
    if (repeated) expect(drawn.length % count).toBe(0);
    else expect(drawn.length).toBe(count);
    expect(drawn.length).toBeGreaterThanOrEqual(count);
    drawn.forEach((stroke, i) => {
      const index = i % count;
      expect(stroke.curved).toBe(false);
      expect(stroke.points).toEqual(kind === 'river' ? [path.points[index], path.points[index + 1]] : path.points);
      expect(stroke.width).toBeCloseTo(kind === 'river' ? riverWidth(path, index) : path.width, 8);
      expect(stroke.dash).toEqual(kind === 'sea-route' ? seaRouteDash(path.width) : []);
      expect(stroke.offset).toBe(0);
    });
  }
}
function expectSvgPoints(element: Element, points: readonly Point[]): void {
  const data = element.getAttribute('d')!;
  expect(data).not.toMatch(/[CQ]/i);
  const numbers = (data.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  const expected = points.flatMap((p) => [p.x, p.y]);
  expect(numbers.length).toBe(expected.length);
  numbers.forEach((number, i) => expect(number).toBeCloseTo(expected[i], 2));
}
