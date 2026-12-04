import { ComponentFixture, TestBed } from '@angular/core/testing';
import { mapToScreen, type Point } from '../../map/coordinates';
import { EXPORT_TILE_SIZES } from '../../map/export-tile-choices';
import { createMapProject } from '../../map/map-project';
import {
  buildRiverBand,
  pathSegments,
  samplePlacedPath,
} from '../../map/path-geometry';
import {
  defaultPathLineStyle,
  PATH_KINDS,
  type PlacedPath,
} from '../../map/paths';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { mapThemePalette } from '../../map/themes';
import { EditorStore } from '../editor-store';
import { PngEncoder, snapshotProject } from '../png-export';
import { SvgEncoder } from '../svg-encoder';
import { TileEncoder } from '../tile-encoder';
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
      expect(callbacks.size, 'CL2 teardown and draw frames drain').toBe(0);
    },
  };
});

type Matrix = [number, number, number, number, number, number];
type Command = { op: string; values: number[] };
interface Paint {
  mode: 'fill' | 'stroke';
  color: string;
  width: number;
  alpha: number;
  path: Command[];
  matrix: Matrix;
}

function recording(canvas: HTMLCanvasElement) {
  const paints: Paint[] = [];
  let commands: Command[] = [];
  let style = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    globalAlpha: 1,
    lineWidth: 1,
  };
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: { style: typeof style; matrix: Matrix }[] = [];
  const transform = (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ) => {
    const m = matrix;
    matrix = [
      m[0] * a + m[2] * b,
      m[1] * a + m[3] * b,
      m[0] * c + m[2] * d,
      m[1] * c + m[3] * d,
      m[0] * e + m[2] * f + m[4],
      m[1] * e + m[3] * f + m[5],
    ];
  };
  const append = (op: string, values: number[]) =>
    commands.push({ op, values });
  const paint = (mode: Paint['mode']) =>
    paints.push({
      mode,
      color: mode === 'fill' ? style.fillStyle : style.strokeStyle,
      width: style.lineWidth,
      alpha: style.globalAlpha,
      path: structuredClone(commands),
      matrix: [...matrix],
    });
  const buffer = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const pixelWrites: {
    x: number;
    y: number;
    image: ReturnType<typeof buffer>;
  }[] = [];
  const methods: Record<string, unknown> = {
    canvas,
    createLinearGradient: (...axis: number[]) => {
      const stops: [number, string][] = [];
      const gradient = { axis, stops };
      Object.defineProperty(gradient, 'addColorStop', { value: (offset: number, colour: string) => stops.push([offset, colour]) });
      return gradient;
    },
    save: () => stack.push({ style: { ...style }, matrix: [...matrix] }),
    restore: () => {
      const saved = stack.pop();
      if (!saved) throw new Error('Unbalanced CL2 recording restore');
      style = saved.style;
      matrix = saved.matrix;
    },
    transform,
    setTransform: (...values: Matrix) => {
      matrix = values;
    },
    resetTransform: () => {
      matrix = [1, 0, 0, 1, 0, 0];
    },
    translate: (x: number, y: number) => transform(1, 0, 0, 1, x, y),
    scale: (x: number, y: number) => transform(x, 0, 0, y, 0, 0),
    rotate: (angle: number) =>
      transform(
        Math.cos(angle),
        Math.sin(angle),
        -Math.sin(angle),
        Math.cos(angle),
        0,
        0,
      ),
    beginPath: () => {
      commands = [];
    },
    moveTo: (...values: number[]) => append('M', values),
    lineTo: (...values: number[]) => append('L', values),
    quadraticCurveTo: (...values: number[]) => append('Q', values),
    bezierCurveTo: (...values: number[]) => append('C', values),
    closePath: () => append('Z', []),
    arc: (...values: number[]) => append('A', values),
    rect: (x: number, y: number, width: number, height: number) => {
      append('M', [x, y]);
      append('L', [x + width, y]);
      append('L', [x + width, y + height]);
      append('L', [x, y + height]);
      append('Z', []);
    },
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
    clearRect: () => {
      paints.length = 0;
      pixelWrites.length = 0;
    },
    createImageData: buffer,
    putImageData: (image: ImageData, x: number, y: number) => {
      pixelWrites.push({
        x,
        y,
        image: {
          ...image,
          width: image.width,
          height: image.height,
          data: image.data.slice(),
        },
      });
    },
    getImageData: (x: number, y: number, width: number, height: number) => {
      const result = buffer(width, height);
      for (let row = 0; row < height; row++)
        for (let col = 0; col < width; col++) {
          if (
            x + col < 0 ||
            y + row < 0 ||
            x + col >= canvas.width ||
            y + row >= canvas.height
          )
            continue;
          for (let i = pixelWrites.length - 1; i >= 0; i--) {
            const write = pixelWrites[i];
            const sx = x + col - write.x,
              sy = y + row - write.y;
            if (
              sx < 0 ||
              sy < 0 ||
              sx >= write.image.width ||
              sy >= write.image.height
            )
              continue;
            const offset = (sy * write.image.width + sx) * 4;
            result.data.set(
              write.image.data.slice(offset, offset + 4),
              (row * width + col) * 4,
            );
            break;
          }
        }
      return result;
    },
    measureText: () => ({ width: 8 }),
    getLineDash: () => [],
    createPattern: () => null,
  };
  const state: Record<string, unknown> = {};
  const ctx = new Proxy(methods, {
    get: (target, key) =>
      key in style
        ? style[key as keyof typeof style]
        : key in state
          ? state[String(key)]
          : (target[String(key)] ?? (() => {})),
    set: (_target, key, value) => {
      if (key in style) style = { ...style, [key]: value };
      else state[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, paints };
}

const controls = [
  { x: 100, y: 100 },
  { x: 800, y: 100 },
  { x: 800, y: 800 },
  { x: 100, y: 800 },
];
const repeated = [
  controls[0],
  controls[1],
  controls[1],
  controls[2],
  controls[3],
];
const path = (kind: PlacedPath['kind'] = 'road'): PlacedPath => ({
  kind,
  width: 1,
  points: structuredClone(repeated),
});
function curveMidpoint(points: readonly Point[]): Point {
  const s = pathSegments(points)[1];
  return {
    x: (s.from.x + 3 * s.c1.x + 3 * s.c2.x + s.to.x) / 8,
    y: (s.from.y + 3 * s.c1.y + 3 * s.c2.y + s.to.y) / 8,
  };
}
const rendered = curveMidpoint(controls),
  displaced = curveMidpoint(repeated);
const yellow = '#ffd34d';

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read CL2 SVG'));
    reader.readAsText(blob);
  });
}

describe('CL2 mounted duplicate-point paths', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let store: EditorStore, host: HTMLElement;
  let traces: Map<HTMLCanvasElement, ReturnType<typeof recording>>;
  let encoded: HTMLCanvasElement[];
  beforeEach(async () => {
    traces = new Map();
    encoded = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let trace = traces.get(this);
        if (!trace) {
          trace = recording(this);
          traces.set(this, trace);
        }
        return trace.ctx;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        encoded.push(this);
        callback(
          new Blob(['CL2 vector recording, not raster pixels'], {
            type: 'image/png',
          }),
        );
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1024);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(
      1024,
    );
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 1024, height: 1024 }));
  });
  afterEach(() => {
    fixture?.destroy();
    fixture?.nativeElement.remove();
    fixture = undefined;
    frames.drain();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  async function settle() {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
    frames.drain();
  }
  async function mount() {
    fixture = TestBed.createComponent(MapCanvas);
    document.body.appendChild(fixture.nativeElement);
    await settle();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    host = fixture.nativeElement.querySelector('.stage')!;
    expect(host).not.toBeNull();
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 1024, 1024),
    );
  }
  function pointer(type: string, point: Point) {
    const screen = mapToScreen(store.view(), point);
    const event = new MouseEvent(type, {
      clientX: screen.x,
      clientY: screen.y,
      bubbles: true,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
    });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      isPrimary: { value: true },
    });
    host.dispatchEvent(event);
    frames.drain();
  }
  function click(point: Point) {
    pointer('pointerdown', point);
    pointer('pointerup', point);
  }
  function scaleTo(scale: number) {
    store.zoomAt({ x: 0, y: 0 }, scale / store.view().scale);
    expect(store.view().scale).toBeCloseTo(scale);
  }
  function overlay(): Paint[] {
    const matches = [...traces.values()].filter((trace) =>
      trace.paints.some((paint) => paint.color === yellow),
    );
    expect(
      matches.length,
      'selected path has a visible overlay',
    ).toBeGreaterThan(0);
    return matches.at(-1)!.paints;
  }

  it('CL2 mounted Select and Erase hit the rendered omitted-style bend and reject the displaced reach', async () => {
    await mount();
    for (const kind of ['road', 'sea-route'] as const) {
      for (const scale of [0.5, 1]) {
        const project = createMapProject({ width: 1024, height: 1024 });
        project.paths.push(path(kind));
        store.loadProject(project);
        scaleTo(scale);
        store.selectTool('select-path');
        await settle();
        click(displaced);
        expect(
          store.selectedPathIndex(),
          `${kind} rejects old curve at ${scale}`,
        ).toBe(-1);
        click(rendered);
        expect(
          store.selectedPathIndex(),
          `${kind} selects drawn curve at ${scale}`,
        ).toBe(0);
        expect(store.project.paths[0].points).toEqual(repeated);
        store.selectTool('erase-path');
        click(displaced);
        expect(store.project.paths).toHaveLength(1);
        click(rendered);
        expect(store.project.paths).toEqual([]);
        store.undo();
        expect(store.project.paths).toEqual([path(kind)]);
        expect(
          store.canUndo(),
          'selection and one erase create only one history entry',
        ).toBe(false);
        store.redo();
        expect(store.project.paths).toEqual([]);
      }
    }
  });

  it('CL2 mounted selection follows the compacted centreline while every saved handle stays in place', async () => {
    store.project.paths.push(path());
    store.selectTool('select-path');
    await mount();
    scaleTo(1);
    click(controls[0]);
    expect(store.selectedPathIndex()).toBe(0);
    await settle();
    const paints = overlay();
    const centreline = paints.find(
      (paint) => paint.mode === 'stroke' && paint.color === yellow,
    )!;
    expect(centreline).toBeDefined();
    const actual = centreline.path
      .filter((command) => command.op === 'M' || command.op === 'L')
      .map((command) => ({ x: command.values[0], y: command.values[1] }));
    expect(actual).toEqual(samplePlacedPath({ ...path(), points: controls }));
    const handles = paints
      .filter((paint) => paint.mode === 'fill' && paint.color === '#ffffff')
      .flatMap((paint) => paint.path.filter((command) => command.op === 'A'))
      .map((command) => ({ x: command.values[0], y: command.values[1] }));
    expect(handles).toEqual(repeated);
    expect(store.project.paths[0].points).toEqual(repeated);
  });

  it('CL2 layer gates handle priority topmost order and one-step erase history survive duplicate controls', async () => {
    await mount();
    for (const gate of ['hidden', 'locked'] as const) {
      const project = createMapProject({ width: 1024, height: 1024 });
      project.paths.push(path(), path('sea-route'));
      store.loadProject(project);
      scaleTo(1);
      if (gate === 'hidden') store.setLayerVisible('paths', false);
      else store.setLayerLocked('paths', true);
      store.selectTool('select-path');
      await settle();
      click(controls[0]);
      expect(store.selectedPathIndex()).toBe(-1);
      store.selectTool('erase-path');
      click(controls[0]);
      expect(store.project.paths).toHaveLength(2);
    }
    const project = createMapProject({ width: 1024, height: 1024 });
    project.paths.push(path());
    store.loadProject(project);
    scaleTo(1);
    store.selectTool('select-path');
    await settle();
    click(controls[0]);
    expect(store.selectedPathIndex()).toBe(0);
    const crossing: PlacedPath = {
      kind: 'sea-route',
      geometry: 'linear',
      width: 4,
      points: [
        { x: 0, y: 100 },
        { x: 200, y: 100 },
      ],
    };
    project.paths.push(crossing);
    pointer('pointerdown', controls[0]);
    pointer('pointermove', { x: 100, y: 120 });
    pointer('pointerup', { x: 100, y: 120 });
    expect(store.selectedPathIndex()).toBe(0);
    expect(project.paths[0].points[0]).toEqual({ x: 100, y: 120 });
    expect(project.paths[0].points[1]).toEqual(controls[1]);
    expect(project.paths[0].points[2]).toEqual(controls[1]);
    expect(project.paths[1]).toEqual(crossing);
    store.undo();
    const overlapping = createMapProject({ width: 1024, height: 1024 });
    overlapping.paths.push(path(), path('sea-route'));
    store.loadProject(overlapping);
    scaleTo(1);
    store.selectTool('select-path');
    await settle();
    click(controls[0]);
    expect(store.selectedPathIndex()).toBe(1);
    store.selectTool('erase-path');
    click(controls[0]);
    expect(overlapping.paths).toEqual([path()]);
    store.undo();
    expect(overlapping.paths).toEqual([path(), path('sea-route')]);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(overlapping.paths).toEqual([path()]);
  });

  it('CL2 river perimeters revisits and coincident fallbacks retain saved handles', async () => {
    const river = { ...path('river'), width: 24 };
    store.project.paths.push(river);
    store.selectTool('select-path');
    await mount();
    scaleTo(1);
    click(controls[0]);
    await settle();
    expect(store.selectedPathIndex()).toBe(0);
    const paints = overlay();
    const yellowPaths = paints.filter(
      (paint) => paint.mode === 'stroke' && paint.color === yellow,
    );
    const band = buildRiverBand({ ...river, points: controls })!;
    expect(band).not.toBeNull();
    const points = yellowPaths
      .flatMap((paint) =>
        paint.path.filter(
          (command) => command.op === 'M' || command.op === 'L',
        ),
      )
      .map((command) => ({ x: command.values[0], y: command.values[1] }));
    expect(points).toEqual(band.outer.flat());
    const handles = paints
      .filter((paint) => paint.mode === 'fill' && paint.color === '#ffffff')
      .flatMap((paint) => paint.path.filter((command) => command.op === 'A'))
      .map((command) => ({ x: command.values[0], y: command.values[1] }));
    expect(handles).toEqual(repeated);
    const revisiting: PlacedPath = {
      kind: 'road',
      width: 1,
      geometry: 'linear',
      points: [...controls, controls[0], { x: 450, y: 450 }],
    };
    const revisited = createMapProject({ width: 1024, height: 1024 });
    revisited.paths.push(revisiting);
    store.loadProject(revisited);
    store.selectTool('select-path');
    await settle();
    click({ x: 275, y: 275 });
    expect(
      store.selectedPathIndex(),
      'the final reach after a nonconsecutive revisit survives',
    ).toBe(0);
    await settle();
    const revisitHandles = overlay()
      .filter((paint) => paint.mode === 'fill' && paint.color === '#ffffff')
      .flatMap((paint) => paint.path.filter((command) => command.op === 'A'))
      .map((command) => ({ x: command.values[0], y: command.values[1] }));
    expect(revisitHandles).toEqual(revisiting.points);
    for (const kind of PATH_KINDS) {
      const coincident = createMapProject({ width: 1024, height: 1024 });
      coincident.paths.push({
        kind,
        width: 1,
        points: [controls[0], controls[0], controls[0]],
      });
      store.loadProject(coincident);
      store.selectTool('select-path');
      await settle();
      click(rendered);
      expect(
        store.selectedPathIndex(),
        'fully coincident controls add no distant reach',
      ).toBe(-1);
      click(controls[0]);
      expect(
        store.selectedPathIndex(),
        'existing point fallback still selects',
      ).toBe(0);
      store.selectTool('erase-path');
      click(controls[0]);
      expect(store.project.paths).toEqual([]);
      store.undo();
      expect(store.project.paths[0].points).toEqual([
        controls[0],
        controls[0],
        controls[0],
      ]);
    }
  });

  it('CL2 old files retain Bush duplicate controls and default-style normalisation with validation intact', () => {
    const project = createMapProject({ width: 1024, height: 1024 });
    project.symbols.push({ kind: 'bush', x: 200, y: 200, scale: 1.75 });
    for (const kind of PATH_KINDS) {
      const candidate = path(kind);
      const style = defaultPathLineStyle(kind);
      if (style) candidate.lineStyle = style;
      project.paths.push(candidate);
    }
    const file = JSON.parse(serializeProject(project));
    for (const version of [1, 2, 3, 4]) {
      const input = { ...file, version };
      if (version < 3) delete input.regions;
      // Cliffs need version 2 or later.
      if (version === 1) input.paths = file.paths.filter((p: { kind: string }) => p.kind !== 'cliff');
      const result = parseProjectFile(JSON.stringify(input));
      if (!result.ok) throw new Error(result.error);
      expect(result.project.symbols).toEqual(project.symbols);
      for (const candidate of result.project.paths) {
        expect(candidate.points).toEqual(repeated);
        expect(candidate.lineStyle).toBeUndefined();
      }
      const saved = serializeProject(result.project);
      const again = parseProjectFile(saved);
      if (!again.ok) throw new Error(again.error);
      expect(again.project.paths).toEqual(result.project.paths);
      expect(serializeProject(again.project)).toBe(saved);
    }
    for (const patch of [
      { width: 0 },
      { geometry: 'unknown' },
      { lineStyle: 'unknown' },
      {
        points: [
          { x: -1, y: 1 },
          { x: 10, y: 10 },
        ],
      },
    ]) {
      const invalid = parseProjectFile(
        JSON.stringify({ ...file, paths: [{ ...file.paths[0], ...patch }] }),
      );
      expect(invalid.ok).toBe(false);
      if (!invalid.ok) expect(invalid.error).toContain('paths[0]');
    }
  });

  it('CL2 live PNG adjacent tiles and SVG share shrub and compacted path paint without editor marks', async () => {
    const tileSize = EXPORT_TILE_SIZES[0];
    const project = createMapProject({ width: tileSize + 1024, height: 1024 });
    const offset = tileSize - 800;
    const shift = (p: Point) => ({ x: p.x + offset, y: p.y });
    const road: PlacedPath = { ...path(), points: repeated.map(shift) };
    project.paths.push(road);
    project.symbols.push({ kind: 'bush', x: tileSize, y: 550, scale: 1.75 });
    store.loadProject(project);
    store.selectTool('select-path');
    await mount();
    click(road.points[0]);
    await settle();
    expect(store.selectedPathIndex()).toBe(0);
    expect(overlay().some((paint) => paint.color === yellow)).toBe(true);
    const palette = mapThemePalette('coloured');
    const mapPaint = (paints: Paint[]) =>
      paints.filter(
        (paint) =>
          paint.color !== yellow &&
          paint.color !== '#ffffff' &&
          (paint.color === palette.road ||
            paint.path.some((command) => command.op === 'Q')),
      );
    const live = [...traces.values()].flatMap((trace) =>
      mapPaint(trace.paints),
    );
    expect(
      live.some((paint) => paint.mode === 'fill'),
      'live shrub paint exists',
    ).toBe(true);
    const expectedCurve = pathSegments(controls.map(shift)).map((s) => ({
      op: 'C',
      values: [s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.to.x, s.to.y],
    }));
    const check = (paints: Paint[]) => {
      const roadPaint = paints.find(
        (paint) => paint.mode === 'stroke' && paint.color === palette.road,
      )!;
      expect(roadPaint).toBeDefined();
      expect(roadPaint.path.filter((command) => command.op === 'C')).toEqual(
        expectedCurve,
      );
      expect(
        mapPaint(paints).map(({ path, color, mode }) => ({
          path,
          color,
          mode,
        })),
      ).toEqual(live.map(({ path, color, mode }) => ({ path, color, mode })));
      expect(
        paints.some((paint) => paint.color === yellow),
        'editor highlight is excluded from output',
      ).toBe(false);
    };
    await TestBed.inject(PngEncoder).encode(project);
    check(traces.get(encoded.at(-1)!)!.paints);
    const job = await TestBed.inject(TileEncoder).prepareSnapshot(
      snapshotProject(project),
      undefined,
      undefined,
      { format: 'png', scale: 1, tileSize },
    );
    try {
      expect(job.grid.tiles.map((tile) => tile.x)).toEqual([0, tileSize]);
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        const paints = traces.get(encoded.at(-1)!)!.paints;
        check(paints);
        const roadPaint = paints.find((paint) => paint.color === palette.road)!;
        expect(roadPaint.matrix[4]).toBe(0 - tile.x);
        expect(roadPaint.matrix[5]).toBe(0 - tile.y);
      }
    } finally {
      job.release();
    }
    const xml = new DOMParser().parseFromString(
      await readBlob(await TestBed.inject(SvgEncoder).encode(project)),
      'image/svg+xml',
    );
    expect(xml.querySelector('parsererror')).toBeNull();
    const vectorRoad = xml.querySelector(`path[stroke="${palette.road}"]`);
    expect(vectorRoad).not.toBeNull();
    const commands = Array.from(
      vectorRoad!.getAttribute('d')!.matchAll(/([MC])([^MCZ]*)/gi),
    )
      .filter((match) => match[1] === 'C')
      .map((match) => ({
        op: 'C',
        values: match[2].trim().split(/[ ,]+/).map(Number),
      }));
    expect(commands.length).toBe(expectedCurve.length);
    commands.forEach((command, i) =>
      command.values.forEach((value, j) =>
        expect(value).toBeCloseTo(expectedCurve[i].values[j], 3),
      ),
    );
    expect(xml.querySelector('path[stroke="#ffd34d"]')).toBeNull();
    const shrubFills = live
      .filter((paint) => paint.mode === 'fill')
      .map((paint) => paint.color);
    for (const fill of shrubFills)
      expect(xml.querySelector(`path[fill="${fill}"]`)).not.toBeNull();
  });
});
