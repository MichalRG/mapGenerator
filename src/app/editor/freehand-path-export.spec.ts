import { ComponentFixture, TestBed } from '@angular/core/testing';
import { mapToScreen, type Point } from '../map/coordinates';
import { createMapProject } from '../map/map-project';
import { ROAD_COLOR, SEA_ROUTE_COLOR, seaRouteDash } from '../map/path-render';
import type { PlacedPath } from '../map/paths';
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
  let style = { color: undefined as unknown, width: 1, dash: [] as number[], offset: 0, globalAlpha: 1 };
  const saved: typeof style[] = [];
  const state: Record<string, unknown> = {
    canvas,
    createLinearGradient: (...axis: number[]) => {
      const stops: [number, string][] = [];
      const gradient = { axis, stops };
      Object.defineProperty(gradient, 'addColorStop', { value: (offset: number, colour: string) => stops.push([offset, colour]) });
      return gradient;
    },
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
    get: (target, key) => key === 'globalAlpha' ? style.globalAlpha : key in target ? target[String(key)] : () => {},
    set(target, key, value) {
      if (key === 'strokeStyle') style.color = value;
      if (key === 'lineWidth') style.width = value;
      if (key === 'lineDashOffset') style.offset = value;
      if (key === 'globalAlpha') style.globalAlpha = Number(value);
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

  it('W1 canvas PNG tiles and SVG preserve linear road styles and sea-route phase at a seam', async () => {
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
    for (const [kind, color] of [['road', ROAD_COLOR], ['sea-route', SEA_ROUTE_COLOR]] as const) {
      const path = committed.find((p) => p.kind === kind)!;
      expectSvgRoute(svg, color, kind === 'road' ? road : route, path.width,
        kind === 'sea-route' ? seaRouteDash(path.width) : []);
    }
    expect(store.project.paths).toEqual(committed);
  });
});

function assertDrawing(strokes: Stroke[], paths: PlacedPath[], repeated = false): void {
  for (const [kind, color] of [['road', ROAD_COLOR], ['sea-route', SEA_ROUTE_COLOR]] as const) {
    const path = paths.find((p) => p.kind === kind)!;
    const drawn = strokes.filter((s) => s.color === color);
    if (!repeated) expect(drawn.length).toBe(1);
    expect(drawn.length).toBeGreaterThanOrEqual(1);
    drawn.forEach((stroke) => {
      expect(stroke.curved).toBe(false);
      expect(stroke.points).toEqual(path.points);
      expect(stroke.width).toBeCloseTo(path.width, 8);
      expect(stroke.dash).toEqual(kind === 'sea-route' ? seaRouteDash(path.width) : []);
      expect(stroke.offset).toBe(0);
    });
  }
}
function expectSvgRoute(
  svg: Document,
  color: string,
  expected: readonly Point[],
  width: number,
  dash: number[],
): void {
  const paint = (
    element: Element,
    property: string,
    fallback: string,
  ): string => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = node
        .getAttribute('style')
        ?.split(';')
        .map((item) => item.split(':').map((part) => part.trim()))
        .find(([key]) => key === property)?.[1];
      const value = style ?? node.getAttribute(property);
      if (value && value !== 'inherit') return value;
    }
    return fallback;
  };
  const numbers = (value: string) =>
    (value.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  type Matrix = [number, number, number, number, number, number];
  const multiply = (a: Matrix, b: Matrix): Matrix => [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
  const matrixFor = (element: Element): Matrix => {
    let matrix: Matrix = [1, 0, 0, 1, 0, 0];
    const ancestors: Element[] = [];
    for (let node: Element | null = element; node; node = node.parentElement)
      ancestors.unshift(node);
    for (const node of ancestors) {
      const transform = node.getAttribute('transform') ?? '';
      const operations = [...transform.matchAll(/([a-z]+)\s*\(([^)]*)\)/gi)];
      expect(transform.replace(/([a-z]+)\s*\(([^)]*)\)/gi, '').trim()).toBe('');
      for (const operation of operations) {
        const n = numbers(operation[2]);
        let next: Matrix;
        switch (operation[1]) {
          case 'matrix':
            expect(n.length).toBe(6);
            next = n as Matrix;
            break;
          case 'translate':
            next = [1, 0, 0, 1, n[0], n[1] ?? 0];
            break;
          case 'scale':
            next = [n[0], 0, 0, n[1] ?? n[0], 0, 0];
            break;
          case 'rotate': {
            const angle = (n[0] * Math.PI) / 180,
              c = Math.cos(angle),
              s = Math.sin(angle);
            const x = n[1] ?? 0,
              y = n[2] ?? 0;
            next = [c, s, -s, c, x - c * x + s * y, y - s * x - c * y];
            break;
          }
          default:
            throw new Error(`Unsupported route transform ${operation[1]}`);
        }
        matrix = multiply(matrix, next);
      }
    }
    return matrix;
  };
  const geometry = (element: Element): Point[][] => {
    if (element.localName === 'line')
      return [
        [
          {
            x: Number(element.getAttribute('x1') ?? 0),
            y: Number(element.getAttribute('y1') ?? 0),
          },
          {
            x: Number(element.getAttribute('x2') ?? 0),
            y: Number(element.getAttribute('y2') ?? 0),
          },
        ],
      ];
    if (element.localName === 'polyline') {
      const n = numbers(element.getAttribute('points') ?? '');
      expect(n.length % 2).toBe(0);
      return [
        n.filter((_, i) => i % 2 === 0).map((x, i) => ({ x, y: n[2 * i + 1] })),
      ];
    }
    const tokens =
      (element.getAttribute('d') ?? '').match(
        /[a-z]|[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi,
      ) ?? [];
    const runs: Point[][] = [];
    let point: Point = { x: 0, y: 0 },
      command = '',
      i = 0;
    while (i < tokens.length) {
      if (/^[a-z]$/i.test(tokens[i])) command = tokens[i++];
      expect(['M', 'L', 'H', 'V']).toContain(command.toUpperCase());
      const relative = command === command.toLowerCase(),
        op = command.toUpperCase();
      const x = Number(tokens[i++]);
      expect(Number.isFinite(x)).toBe(true);
      const y = op === 'H' || op === 'V' ? 0 : Number(tokens[i++]);
      expect(Number.isFinite(y)).toBe(true);
      point = {
        x: op === 'V' ? point.x : x + (relative ? point.x : 0),
        y:
          op === 'H'
            ? point.y
            : (op === 'V' ? x : y) + (relative ? point.y : 0),
      };
      if (op === 'M') {
        runs.push([]);
        command = relative ? 'l' : 'L';
      }
      expect(runs.length).toBeGreaterThan(0);
      runs.at(-1)!.push(point);
    }
    return runs;
  };
  const normalizeColor = (value: string) => {
    const style = document.createElement('span').style;
    style.color = value;
    return style.color;
  };
  const elements = [...svg.querySelectorAll('path, polyline, line')].filter(
    (el) =>
      normalizeColor(paint(el, 'stroke', 'none')) === normalizeColor(color),
  );
  expect(
    elements.length,
    `${color} has rendered route geometry`,
  ).toBeGreaterThan(0);
  const actual: Point[] = [];
  let distance = 0;
  for (const element of elements) {
    const matrix = matrixFor(element);
    const scale = Math.hypot(matrix[0], matrix[1]);
    expect(Math.hypot(matrix[2], matrix[3])).toBeCloseTo(scale, 6);
    expect(Number(paint(element, 'stroke-width', '1')) * scale).toBeCloseTo(
      width,
      6,
    );
    const array = paint(element, 'stroke-dasharray', 'none');
    expect(
      array === 'none' ? [] : numbers(array).map((value) => value * scale),
    ).toEqual(dash);
    const offset = Number(paint(element, 'stroke-dashoffset', '0')) * scale;
    for (const run of geometry(element)) {
      expect(run.length).toBeGreaterThanOrEqual(2);
      if (dash.length) {
        const period = dash.reduce((sum, value) => sum + value, 0);
        const phase = (((offset - distance) % period) + period) % period;
        expect(Math.min(phase, period - phase)).toBeCloseTo(0, 5);
      }
      const points = run.map(({ x, y }) => ({
        x: matrix[0] * x + matrix[2] * y + matrix[4],
        y: matrix[1] * x + matrix[3] * y + matrix[5],
      }));
      if (actual.length) {
        expect(points[0].x).toBeCloseTo(actual.at(-1)!.x, 2);
        expect(points[0].y).toBeCloseTo(actual.at(-1)!.y, 2);
      } else actual.push(points[0]);
      for (let i = 1; i < points.length; i++) {
        distance += Math.hypot(
          points[i].x - points[i - 1].x,
          points[i].y - points[i - 1].y,
        );
        actual.push(points[i]);
      }
    }
  }
  const simplify = (points: readonly Point[]) =>
    points.filter((p, i) => {
      if (!i || i === points.length - 1) return true;
      const a = points[i - 1],
        b = points[i + 1];
      return (
        Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) >
          0.01 || (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y) < 0
      );
    });
  const normalized = simplify(actual),
    target = simplify(expected);
  expect(normalized.length).toBe(target.length);
  normalized.forEach((point, i) => {
    expect(point.x).toBeCloseTo(target[i].x, 2);
    expect(point.y).toBeCloseTo(target[i].y, 2);
  });
}
