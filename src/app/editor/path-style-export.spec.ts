import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../map/map-project';
import { drawPath, type PathContext } from '../map/path-render';
import type { PlacedPath } from '../map/paths';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { SvgDocumentWriter } from '../map/svg-writer';
import { EditorStore } from './editor-store';
import { MapCanvas } from './map-canvas/map-canvas';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

const frames = vi.hoisted(() => {
  const pending = new Map<number, FrameRequestCallback>();
  let serial = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { pending.set(++serial, callback); return serial; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id));
  return {
    drain() {
      for (let turn = 0; turn < 30 && pending.size; turn++)
        for (const [id, callback] of [...pending]) if (pending.delete(id)) callback(0);
      expect(pending.size, 'W3 canvas teardown frames drain').toBe(0);
    },
  };
});

interface StyledPath extends PlacedPath {
  color: string;
  lineStyle: 'solid' | 'dashed' | 'dotted' | 'slashes' | 'double';
}
interface Paint {
  color: string;
  width: number;
  dash: number[];
  offset: number;
  cap: string;
  fill: boolean;
  commands: (string | number)[][];
}
interface Trace {
  ctx: CanvasRenderingContext2D;
  paints: Paint[];
  translations: number[][];
}
function recorder(canvas: HTMLCanvasElement): Trace {
  const paints: Paint[] = [], translations: number[][] = [];
  let commands: (string | number)[][] = [];
  let state = { stroke: '', fill: '', width: 1, dash: [] as number[], offset: 0, cap: 'butt' };
  const stack: typeof state[] = [];
  const target: Record<string, unknown> = {
    canvas,
    lineDashOffset: 0,
    save: () => { stack.push({ ...state, dash: [...state.dash] }); },
    restore: () => { state = stack.pop() ?? state; },
    beginPath: () => { commands = []; },
    moveTo: (...xy: number[]) => commands.push(['M', ...xy]),
    lineTo: (...xy: number[]) => commands.push(['L', ...xy]),
    bezierCurveTo: (...xy: number[]) => commands.push(['C', ...xy]),
    quadraticCurveTo: (...xy: number[]) => commands.push(['Q', ...xy]),
    arc: (...xy: number[]) => commands.push(['A', ...xy]),
    closePath: () => commands.push(['Z']),
    stroke: () => paints.push({ color: state.stroke, width: state.width, dash: [...state.dash], offset: state.offset, cap: state.cap,
      fill: false, commands: structuredClone(commands) }),
    fill: () => paints.push({ color: state.fill, width: 0, dash: [], offset: 0, cap: '', fill: true, commands: structuredClone(commands) }),
    setLineDash: (dash: number[]) => { state.dash = [...dash]; },
    getLineDash: () => [...state.dash],
    translate: (x: number, y: number) => translations.push([x + 0, y + 0]),
    createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    getImageData: (_x: number, _y: number, width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    measureText: () => ({ width: 8 }),
  };
  const ctx = new Proxy(target, {
    get: (object, key) => key in object ? object[String(key)] : () => {},
    set(object, key, value) {
      if (key === 'strokeStyle') state.stroke = String(value);
      if (key === 'fillStyle') state.fill = String(value);
      if (key === 'lineWidth') state.width = Number(value);
      if (key === 'lineCap') state.cap = String(value);
      if (key === 'lineDashOffset') state.offset = Number(value);
      object[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, paints, translations };
}
function text(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read W3 SVG'));
    reader.readAsText(blob);
  });
}
function svgPaths(document: Document, color: string): string[] {
  return [...document.querySelectorAll(`path[stroke="${color}"],path[fill="${color}"]`)]
    .map((element) => ['d', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset']
      .map((name) => `${name}=${element.getAttribute(name) ?? ''}`).join(';'));
}
function assertPaint(actual: Paint[], paths: StyledPath[], live = false): void {
  for (const path of paths) {
    const reference = recorder(document.createElement('canvas'));
    drawPath(reference.ctx, path);
    const matching = actual.filter((paint) => paint.color === path.color);
    expect(matching.length, `${path.kind} ${path.lineStyle} uses its custom colour`).toBeGreaterThan(0);
    const expected = reference.paints;
    for (const paint of expected) expect(matching).toContainEqual(paint);
    for (const paint of matching) expect(expected).toContainEqual(paint);
  }
  if (!live) {
    expect(actual.some((paint) => paint.color === '#ffd34d'), 'no selection overlay in output').toBe(false);
    expect(actual.some((paint) => paint.commands.some((command) =>
      (command[0] === 'M' || command[0] === 'L') && command[2] === 490)), 'no click draft in output').toBe(false);
  }
}

describe('W3 shared output contract', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let traces: Map<HTMLCanvasElement, Trace>, encoded: HTMLCanvasElement[];
  beforeEach(() => {
    traces = new Map();
    encoded = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let trace = traces.get(this);
      if (!trace) { trace = recorder(this); traces.set(this, trace); }
      return trace.ctx;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
      encoded.push(this);
      callback(new Blob(['W3 recorded PNG'], { type: 'image/png' }));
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

  it('W3 canvas PNG real adjacent tiles and vector SVG preserve full-path marks and omit editor overlays', async () => {
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    const store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 4096, height: 512 }));
    const paths: StyledPath[] = [];
    for (const kind of ['road', 'sea-route'] as const) {
      for (const lineStyle of ['solid', 'dashed', 'dotted', 'slashes', 'double'] as const) {
        const index = paths.length, y = 40 + index * 40;
        paths.push({ kind, width: 6.5, lineStyle, color: `#${(0x123450 + index).toString(16)}`,
          ...(kind === 'sea-route' ? { geometry: 'linear' as const } : {}),
          points: [{ x: 100, y }, { x: 1997, y: y + 8 }, { x: 2123, y }, { x: 3900, y }] });
      }
    }
    store.project.paths.push(...structuredClone(paths));
    store.selectTool('select-path');
    store.selectPathAt({ x: 1000, y: 44 });
    store.endPathDrag();
    fixture = TestBed.createComponent(MapCanvas);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    frames.drain();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    const livePaint = [...traces.values()].flatMap((trace) => trace.paints);
    assertPaint(livePaint, paths, true);
    expect(livePaint.some((paint) => paint.color === '#ffd34d'), 'selection overlay really exists in the live editor').toBe(true);

    await TestBed.inject(PngEncoder).encode(store.project);
    assertPaint(traces.get(encoded.at(-1)!)!.paints, paths);
    store.selectTool('draw-path');
    store.addPathPoint({ x: 100, y: 490 });
    store.addPathPoint({ x: 3900, y: 490 });
    expect(store.draftPath()).toHaveLength(2);
    await TestBed.inject(PngEncoder).encode(store.project);
    assertPaint(traces.get(encoded.at(-1)!)!.paints, paths);
    const job = await TestBed.inject(TileEncoder).prepareSnapshot(snapshotProject(store.project), undefined, undefined,
      { format: 'png', scale: 1, tileSize: 2048 });
    expect(job.grid.tiles.map((tile) => tile.x)).toEqual([0, 2048]);
    try {
      const tilePaints: Paint[][] = [];
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        const trace = traces.get(encoded.at(-1)!)!;
        expect(trace.translations).toContainEqual([-tile.x + 0, -tile.y + 0]);
        assertPaint(trace.paints, paths);
        tilePaints.push(trace.paints.filter((paint) => paths.some((path) => path.color === paint.color)));
      }
      expect(tilePaints[0]).toEqual(tilePaints[1]);
    } finally { job.release(); }
    const svg = new DOMParser().parseFromString(await text(await TestBed.inject(SvgEncoder).encode(store.project)), 'image/svg+xml');
    expect(svg.querySelector('parsererror')).toBeNull();
    for (const path of paths) {
      const writer = new SvgDocumentWriter(store.project.width, store.project.height, 'Expected committed path');
      const ctx = new SvgRecordingContext(writer, () => null, () => null);
      drawPath(ctx as unknown as PathContext, path);
      const reference = new DOMParser().parseFromString(writer.finish().join(''), 'image/svg+xml');
      const actual = svgPaths(svg, path.color);
      expect(actual.length, `${path.lineStyle} is vector paint, not a raster image`).toBeGreaterThan(0);
      expect(actual).toEqual(svgPaths(reference, path.color));
    }
    expect(svg.querySelector('[stroke="#ffd34d"],[fill="#ffd34d"]')).toBeNull();
    expect([...svg.querySelectorAll('path')].some((element) => /(?:M|L)\s*100[ ,]+490(?:[ ,A-Za-z]|$)/.test(element.getAttribute('d') ?? '')))
      .toBe(false);
  });
});
