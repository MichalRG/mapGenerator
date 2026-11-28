import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { COASTLINE_WIDTH } from '../../map/coastline-render';
import {
  distanceToSegment,
  mapToScreen,
  type Point,
} from '../../map/coordinates';
import { createMapProject, type MapProject } from '../../map/map-project';
import { PATH_HIT_TOLERANCE_PX, type PlacedPath } from '../../map/paths';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { mapThemePalette, setProjectTheme } from '../../map/themes';
import { EditorStore, FREEHAND_PATH_SEED_SOURCE } from '../editor-store';
import { PngEncoder } from '../png-export';
import { SvgEncoder } from '../svg-encoder';
import { TileEncoder } from '../tile-encoder';
import { MapCanvas } from './map-canvas';

const confluenceFrames = vi.hoisted(() => {
  const pending = new Map<number, FrameRequestCallback>();
  let serial = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    pending.set(++serial, callback);
    return serial;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id));
  return {
    drain() {
      for (let turn = 0; turn < 40 && pending.size; turn++)
        for (const [id, callback] of [...pending])
          if (pending.delete(id)) callback(0);
      expect(
        pending.size,
        'W5 teardown callbacks drain before globals are restored',
      ).toBe(0);
    },
  };
});

class OutputGradient implements CanvasGradient {
  readonly stops: [number, string][] = [];
  constructor(readonly axis: number[]) {}
  addColorStop(offset: number, color: string): void {
    this.stops.push([offset, color]);
  }
}

interface OutputPaint {
  kind: 'fill' | 'stroke';
  value: unknown;
  rings: Point[][];
  clips: Point[][][];
  clipRules: CanvasFillRule[];
  fillRule: CanvasFillRule;
  arcs: Point[];
  width: number;
  dash: number[];
}

function outputRecorder(canvas: HTMLCanvasElement) {
  const paints: OutputPaint[] = [],
    translations: number[][] = [];
  let rings: Point[][] = [],
    arcs: Point[] = [],
    images = 0;
  let state: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    lineWidth: 1,
    dash: [] as number[],
    clips: [] as Point[][][],
    clipRules: [] as CanvasFillRule[],
  };
  const stack: (typeof state)[] = [];
  let failure: ((paint: OutputPaint) => boolean) | undefined;
  const paint = (kind: OutputPaint['kind'], fillRule: CanvasFillRule = 'nonzero') => {
    const entry: OutputPaint = {
      kind,
      value: state[kind === 'fill' ? 'fillStyle' : 'strokeStyle'],
      rings: structuredClone(rings),
      arcs: [...arcs],
      clips: structuredClone(state['clips'] as Point[][][]),
      clipRules: [...(state['clipRules'] as CanvasFillRule[])],
      fillRule,
      width: Number(state['lineWidth']),
      dash: [...(state['dash'] as number[])],
    };
    if (failure?.(entry)) throw new Error('W5 injected paint failure');
    paints.push(entry);
  };
  const target: Record<string, unknown> = {
    canvas,
    save: () =>
      stack.push({
        ...state,
        dash: [...(state['dash'] as number[])],
        clips: [...(state['clips'] as Point[][][])],
        clipRules: [...(state['clipRules'] as CanvasFillRule[])],
      }),
    restore: () => {
      state = stack.pop()!;
    },
    clearRect: () => {
      paints.length = 0;
    },
    beginPath: () => {
      rings = [];
      arcs = [];
    },
    moveTo: (x: number, y: number) => rings.push([{ x, y }]),
    lineTo: (x: number, y: number) => rings.at(-1)!.push({ x, y }),
    rect: (x: number, y: number, width: number, height: number) =>
      rings.push([{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]),
    closePath: () => {},
    clip: (rule: CanvasFillRule = 'nonzero') => {
      (state['clips'] as Point[][][]).push(structuredClone(rings));
      (state['clipRules'] as CanvasFillRule[]).push(rule);
    },
    arc: (x: number, y: number) => arcs.push({ x, y }),
    fill: (rule: CanvasFillRule = 'nonzero') => paint('fill', rule),
    stroke: () => paint('stroke'),
    setLineDash: (dash: number[]) => {
      state['dash'] = [...dash];
    },
    getLineDash: () => [...(state['dash'] as number[])],
    createLinearGradient: (...axis: number[]) => new OutputGradient(axis),
    createPattern: () => ({ setTransform() {} }),
    translate: (x: number, y: number) => translations.push([x + 0, y + 0]),
    drawImage: () => {
      images++;
    },
    putImageData: () => {
      images++;
    },
    createImageData: (width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    measureText: () => ({ width: 8 }),
  };
  const ctx = new Proxy(target, {
    get: (object, key) =>
      key in state ? state[String(key)] : (object[String(key)] ?? (() => {})),
    set: (_object, key, value) => {
      state[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return {
    ctx,
    paints,
    translations,
    images: () => images,
    depth: () => stack.length,
    state: () => ({ ...state }),
    failWhen: (predicate: typeof failure) => {
      failure = predicate;
    },
  };
}

function inside(rings: Point[][], q: Point, rule: CanvasFillRule = 'nonzero'): boolean {
  let winding = 0;
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      const cross = (b.x - a.x) * (q.y - a.y) - (q.x - a.x) * (b.y - a.y);
      if (a.y <= q.y && b.y > q.y && cross > 0) winding++;
      if (a.y > q.y && b.y <= q.y && cross < 0) winding--;
    }
  return rule === 'evenodd' ? Math.abs(winding) % 2 !== 0 : winding !== 0;
}

function covers(paint: OutputPaint, q: Point): boolean {
  if (!paint.clips.every((clip, i) => inside(clip, q, paint.clipRules[i]))) return false;
  return paint.kind === 'fill'
    ? inside(paint.rings, q, paint.fillRule)
    : paint.rings.some((ring) =>
        ring
          .slice(1)
          .some((b, i) => distanceToSegment(q, ring[i], b) < paint.width / 2),
      );
}

function at(paints: OutputPaint[], q: Point) {
  return paints.filter((paint) => covers(paint, q)).at(-1)?.value ?? null;
}

function river(points: Point[], color = '#2060a0'): PlacedPath {
  return { kind: 'river', width: 32, geometry: 'linear', color, points };
}

function smallProject() {
  const project = createMapProject({ width: 512, height: 512 });
  project.terrain.fill(TerrainCode.Land);
  project.paths = [
    river([
      { x: 40, y: 200 },
      { x: 420, y: 200 },
    ]),
    river(
      [
        { x: 300, y: 80 },
        { x: 300, y: 260 },
      ],
      '#4080b0',
    ),
  ];
  return project;
}

function wideProject() {
  const project = createMapProject({ width: 4096, height: 128 });
  project.terrain.fill(TerrainCode.Land);
  project.paths = [
    {
      kind: 'road',
      width: 2,
      geometry: 'linear',
      lineStyle: 'dotted',
      color: '#aa1100',
      points: [
        { x: 1850, y: 40 },
        { x: 2240, y: 40 },
      ],
    },
    river([
      { x: 1850, y: 64 },
      { x: 2240, y: 64 },
    ]),
    {
      kind: 'sea-route',
      width: 3,
      geometry: 'linear',
      lineStyle: 'solid',
      color: '#00aa11',
      points: [
        { x: 1850, y: 64 },
        { x: 2240, y: 64 },
      ],
    },
    river(
      [
        { x: 2048, y: 16 },
        { x: 2048, y: 112 },
      ],
      '#4080b0',
    ),
    {
      kind: 'road',
      width: 2,
      geometry: 'linear',
      lineStyle: 'dashed',
      color: '#1100aa',
      points: [
        { x: 1850, y: 90 },
        { x: 2240, y: 90 },
      ],
    },
  ];
  for (let row = 0; row < project.rows; row++)
    for (let col = 0; col < project.columns; col++) {
      const x = col * project.cellSize, y = row * project.cellSize;
      if (x >= 2176) project.terrain[row * project.columns + col] = TerrainCode.Sea;
      if (x >= 2016 && x < 2080 && y >= 80)
        project.terrain[row * project.columns + col] = TerrainCode.Water;
    }
  return project;
}

function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read W5 SVG'));
    reader.readAsText(blob);
  });
}

function svgPaints(svg: Document): OutputPaint[] {
  const toMap = (element: Element, point: Point): Point => {
    let result = point;
    for (let node: Element | null = element; node; node = node.parentElement) {
      const transform =
        node.getAttribute('transform') ??
        node.getAttribute('gradientTransform');
      if (!transform) continue;
      const match = /^matrix\(([^)]+)\)$/.exec(transform);
      if (!match)
        throw new Error(`Unsupported recorded SVG transform ${transform}`);
      const values = match[1]
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      if (values.length !== 6 || !values.every(Number.isFinite))
        throw new Error('Invalid recorded SVG matrix');
      const [a, b, c, d, e, f] = values;
      result = {
        x: a * result.x + c * result.y + e,
        y: b * result.x + d * result.y + f,
      };
    }
    return result;
  };
  const ringsOf = (element: Element, reference?: Element): Point[][] => {
    const tokens =
      (element.getAttribute('d') ?? '').match(
        /[MLZ]|[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi,
      ) ?? [];
    const rings: Point[][] = [];
    for (let i = 0; i < tokens.length;) {
      const op = tokens[i++];
      if (op === 'Z') continue;
      if (op !== 'M' && op !== 'L')
        throw new Error(`Unexpected W5 vector command ${op}`);
      let point = toMap(element, {
        x: Number(tokens[i++]),
        y: Number(tokens[i++]),
      });
      if (reference) point = toMap(reference, point);
      if (op === 'M') rings.push([point]);
      else rings.at(-1)!.push(point);
    }
    return rings;
  };
  const resolve = (
    value: string,
    element: Element,
  ): string | OutputGradient => {
    const id = /^url\(#([^)]+)\)$/.exec(value)?.[1];
    if (!id) return value;
    const definition = svg.getElementById(id);
    expect(definition?.localName).toBe('linearGradient');
    expect(definition?.getAttribute('gradientUnits')).toBe('userSpaceOnUse');
    const start = toMap(
      element,
      toMap(definition!, {
        x: Number(definition!.getAttribute('x1')),
        y: Number(definition!.getAttribute('y1')),
      }),
    );
    const end = toMap(
      element,
      toMap(definition!, {
        x: Number(definition!.getAttribute('x2')),
        y: Number(definition!.getAttribute('y2')),
      }),
    );
    const gradient = new OutputGradient([start.x, start.y, end.x, end.y]);
    for (const stop of definition!.querySelectorAll('stop'))
      gradient.addColorStop(
        Number(stop.getAttribute('offset')),
        stop.getAttribute('stop-color')!,
      );
    return gradient;
  };
  return [...svg.querySelectorAll('path')]
    .filter((element) => !element.closest('defs'))
    .map((element) => {
      const fill = element.getAttribute('fill');
      const kind = fill && fill !== 'none' ? 'fill' : 'stroke';
      const clips: Point[][][] = [];
      const clipRules: CanvasFillRule[] = [];
      for (
        let parent: Element | null = element;
        parent;
        parent = parent.parentElement
      ) {
        const id = /^url\(#([^)]+)\)$/.exec(
          parent.getAttribute('clip-path') ?? '',
        )?.[1];
        if (id) {
          const definition = svg.getElementById(id);
          expect(definition?.localName).toBe('clipPath');
          const clipPath = definition!.querySelector('path')!;
          clips.push(ringsOf(clipPath, parent));
          clipRules.push(clipPath.getAttribute('clip-rule') === 'evenodd' ? 'evenodd' : 'nonzero');
        }
      }
      return {
        kind,
        value: resolve(element.getAttribute(kind)!, element),
        rings: ringsOf(element),
        clips,
        clipRules,
        fillRule: element.getAttribute('fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero',
        arcs: [],
        width: Number(element.getAttribute('stroke-width') ?? 1),
        dash: (element.getAttribute('stroke-dasharray') ?? '')
          .split(' ')
          .filter(Boolean)
          .map(Number),
      };
    });
}

describe('W5 mounted editor and output contracts', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let store: EditorStore;
  let traces: Map<HTMLCanvasElement, ReturnType<typeof outputRecorder>>;
  let encoded: HTMLCanvasElement[];
  let failures: ((paint: OutputPaint) => boolean) | undefined;

  beforeEach(async () => {
    traces = new Map();
    encoded = [];
    failures = undefined;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let trace = traces.get(this);
        if (!trace) {
          trace = outputRecorder(this);
          trace.failWhen((paint) => failures?.(paint) ?? false);
          traces.set(this, trace);
        }
        return trace.ctx;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        encoded.push(this);
        callback(new Blob(['W5 recording output'], { type: 'image/png' }));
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
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [
        EditorStore,
        { provide: FREEHAND_PATH_SEED_SOURCE, useValue: () => 918273 },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
  });

  afterEach(() => {
    fixture?.destroy();
    fixture?.nativeElement.remove();
    fixture = undefined;
    confluenceFrames.drain();
    TestBed.resetTestingModule();
    confluenceFrames.drain();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  async function settle() {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
    confluenceFrames.drain();
  }

  async function mount(project: MapProject) {
    store.loadProject(project);
    fixture = TestBed.createComponent(MapCanvas);
    document.body.appendChild(fixture.nativeElement);
    await settle();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    const host = fixture.nativeElement.querySelector('.stage') as HTMLElement;
    expect(host).not.toBeNull();
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 512, 512),
    );
    return host;
  }

  function live() {
    const trace = [...traces.values()].find((candidate) =>
      candidate.paints.some(
        (paint) => paint.kind === 'fill' && paint.value === '#2060a0',
      ),
    );
    expect(
      trace,
      'committed river identifies the visible items canvas',
    ).toBeDefined();
    return trace!;
  }

  async function png(project = store.project) {
    const blob = await TestBed.inject(PngEncoder).encode(project);
    expect(blob.type).toBe('image/png');
    return traces.get(encoded.at(-1)!)!;
  }

  function expectMerged(paints: OutputPaint[]) {
    expect
      .soft(
        at(paints, { x: 314, y: 200 }),
        'second bank lies inside first water',
      )
      .toBe('#2060a0');
    expect(at(paints, { x: 300, y: 200 })).toBe('#4080b0');
    expect(at(paints, { x: 400, y: 215.5 }), 'outer exposed bank remains').toBe(
      mapThemePalette('coloured').ink,
    );
  }

  it('W5 receiving terrain edits refresh only that member mouth without changing saved rivers', async () => {
    const project = smallProject();
    for (const path of project.paths) {
      const end = path.points.at(-1)!;
      for (let row = Math.floor(end.y / project.cellSize) - 1; row <= Math.floor(end.y / project.cellSize) + 1; row++)
        for (let col = Math.floor(end.x / project.cellSize) - 1; col <= Math.floor(end.x / project.cellSize) + 1; col++)
          project.terrain[row * project.columns + col] = TerrainCode.Sea;
    }
    await mount(project);
    const before = structuredClone(store.project.paths);
    store.selectTool('water');
    store.setBrushRadius(8);
    store.beginStroke(project.paths[0].points.at(-1)!);
    store.endStroke();
    await settle();
    const gradients = live()
      .paints.filter(
        (paint) =>
          paint.kind === 'fill' && paint.value instanceof OutputGradient,
      )
      .map((paint) => paint.value as OutputGradient);
    expect(gradients).toHaveLength(2);
    expect(
      gradients
        .find((gradient) => gradient.stops[0][1] === '#2060a0')!
        .stops.at(-1),
    ).toEqual([
      1,
      mapThemePalette('coloured').terrainColors[TerrainCode.Water],
    ]);
    expect(
      gradients
        .find((gradient) => gradient.stops[0][1] === '#4080b0')!
        .stops.at(-1),
    ).toEqual([1, mapThemePalette('coloured').terrainColors[TerrainCode.Sea]]);
    expect(store.project.paths).toEqual(before);
  });

  it('W5 editor PNG adjacent tiles and vector SVG share confluence coverage stacking and mouth axes', async () => {
    const project = wideProject();
    await mount(project);
    const coast = [...traces.values()].find((trace) => trace.paints.some((paint) =>
      paint.kind === 'stroke' && paint.value === mapThemePalette('coloured').ink && paint.width === COASTLINE_WIDTH));
    expect(coast, 'the mounted scene has a visible coastline layer').toBeDefined();
    const canvas = [...coast!.paints, ...live().paints];
    const image = (await png()).paints;
    const tileSize = 2048;
    const job = await TestBed.inject(TileEncoder).prepareSnapshot(
      store.project,
      undefined,
      undefined,
      { format: 'png', scale: 1, tileSize },
    );
    const tilePaints: OutputPaint[][] = [];
    expect(job.grid.tiles.map((tile) => tile.x)).toEqual([0, tileSize]);
    try {
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        const trace = traces.get(encoded.at(-1)!)!;
        expect(trace.translations).toContainEqual([-tile.x + 0, -tile.y + 0]);
        tilePaints.push(trace.paints);
      }
    } finally {
      job.release();
    }
    const svg = new DOMParser().parseFromString(
      await blobText(await TestBed.inject(SvgEncoder).encode(store.project)),
      'image/svg+xml',
    );
    expect(svg.querySelector('parsererror')).toBeNull();
    expect(
      svg.querySelector('image'),
      'SVG includes the terrain underneath vector paths',
    ).not.toBeNull();
    const vector = svgPaints(svg);
    const palette = mapThemePalette('coloured');
    for (const paints of [canvas, image, ...tilePaints, vector]) {
      const water = paints
        .filter(
          (paint) =>
            paint.kind === 'fill' && paint.value instanceof OutputGradient,
        )
        .map((paint) => paint.value as OutputGradient);
      expect(water).toHaveLength(2);
      for (const [index, axis, color, code] of [
        [0, [2176, 64, 2208, 64], '#2060a0', TerrainCode.Sea],
        [1, [2048, 80, 2048, 112], '#4080b0', TerrainCode.Water],
      ] as const) {
        water[index].axis.forEach((value, i) => expect(value).toBeCloseTo(axis[i], 8));
        expect(water[index].stops).toEqual([[0, color], [1, palette.terrainColors[code]]]);
      }
      const bankIndices = paints
        .map((paint, i) =>
          paint.value === palette.ink ||
          (paint.kind === 'stroke' && paint.value instanceof OutputGradient)
            ? i
            : -1,
        )
        .filter((i) => i >= 0);
      const firstWater = paints.findIndex(
        (paint) => paint.kind === 'fill' && paint.value === '#2060a0',
      );
      expect(bankIndices.length).toBeGreaterThan(0);
      expect.soft(Math.max(...bankIndices)).toBeLessThan(firstWater);
      expect.soft(at(paints, { x: 2036, y: 64 })).toBe('#00aa11');
      for (const x of [2047.5, 2048.5]) {
        const visible = at(paints, { x, y: 64 });
        expect(visible).toBe('#4080b0');
      }
      expect(at(paints, { x: 2100, y: 77.7 })).toBe(palette.ink);
      expect(at(paints, { x: 2176, y: 100 }), 'coast ink beside the opening is preserved').toBe(palette.ink);
      expect(at(paints, { x: 2176, y: 64 }), 'later sea route covers the mouth in saved order').toBe('#00aa11');
      expect(at(paints, { x: 2176, y: 66 }), 'water covers the coast ink inside the mouth').toBeInstanceOf(OutputGradient);
      expect(
        paints.some((paint) => paint.value === palette.ink && covers(paint, { x: 2220, y: 79.6 })),
        'offshore probe is well away from coastline ink',
      ).toBe(false);
      const mouthWater = at(paints, { x: 2180, y: 66 });
      expect(mouthWater).toBeInstanceOf(OutputGradient);
      expect((mouthWater as OutputGradient).stops).toEqual([
        [0, '#2060a0'],
        [1, palette.terrainColors[TerrainCode.Sea]],
      ]);
      expect(at(paints, { x: 2042, y: 90 })).toBe('#1100aa');
      expect(
        paints
          .filter(
            (paint) =>
              paint.kind === 'stroke' &&
              ['#aa1100', '#00aa11', '#1100aa'].includes(String(paint.value)),
          )
          .map((paint) => [paint.value, paint.width, paint.dash]),
      ).toEqual([
        ['#aa1100', 2, [0, 4]],
        ['#00aa11', 3, []],
        ['#1100aa', 2, [6, 4]],
      ]);
    }
    store.setLayerVisible('land', false);
    await settle();
    const withoutCoast = (await png()).paints;
    expect(withoutCoast.some((paint) => paint.kind === 'fill' && paint.value === '#2060a0')).toBe(true);
    expect(at(withoutCoast, { x: 2176, y: 100 }), 'estuary does not introduce absent coastline ink').not.toBe(palette.ink);
  });

  it('W5 overlap selection handle priority and erasure preserve independent rivers and redraw exposed banks', async () => {
    const host = await mount(smallProject());
    const before = structuredClone(store.project.paths);
    store.selectTool('select-path');
    const point = mapToScreen(store.view(), { x: 300, y: 200 });
    const event = new MouseEvent('pointerdown', {
      bubbles: true,
      clientX: point.x,
      clientY: point.y,
      button: 0,
      buttons: 1,
    });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      isPrimary: { value: true },
    });
    host.dispatchEvent(event);
    host.dispatchEvent(
      new MouseEvent('pointerup', {
        bubbles: true,
        clientX: point.x,
        clientY: point.y,
        button: 0,
      }),
    );
    store.endPathDrag();
    await settle();
    expect(store.selectedPathIndex()).toBe(1);
    const marks = [...traces.values()].flatMap((trace) => trace.paints);
    expect(
      marks.some(
        (paint) =>
          paint.kind === 'stroke' &&
          paint.value === '#ffd34d' &&
          paint.rings.some((ring) => ring.some((p) => p.x !== 300)),
      ),
    ).toBe(true);
    expect(
      marks
        .filter((paint) => paint.value === '#ffffff')
        .flatMap((paint) => paint.arcs),
    ).toEqual(expect.arrayContaining(before[1].points));
    expectMerged(live().paints);
    store.selectPathAt(before[1].points[1]);
    store.dragPath({ x: 300, y: 200 });
    store.endPathDrag();
    await settle();
    expect(store.project.paths[0]).toEqual(before[0]);
    expect(store.project.paths[1].points[0]).toEqual(before[1].points[0]);
    expect(store.project.paths[1].points[1]).toEqual({ x: 300, y: 200 });
    store.project.paths.push(
      river(
        [
          { x: 260, y: 200 },
          { x: 340, y: 200 },
        ],
        '#a06020',
      ),
    );
    store.selectPathAt({ x: 300, y: 200 });
    store.dragPath({ x: 310, y: 205 });
    store.endPathDrag();
    await settle();
    expect(
      store.selectedPathIndex(),
      'selected handle wins over the newer river hit',
    ).toBe(1);
    expect(store.project.paths[1].points[1]).toEqual({ x: 310, y: 205 });
    expect(store.project.paths[2].points).toEqual([
      { x: 260, y: 200 },
      { x: 340, y: 200 },
    ]);
    store.selectTool('erase-path');
    store.erasePathAt({ x: 300, y: 200 });
    expect(store.project.paths).toHaveLength(2);
    store.erasePathAt({ x: 300, y: 195 });
    await settle();
    expect(store.project.paths).toEqual([before[0]]);
    expect(at(live().paints, { x: 300, y: 214.3 })).toBe(
      mapThemePalette('coloured').ink,
    );
    const tolerance = PATH_HIT_TOLERANCE_PX / store.view().scale;
    store.erasePathAt({ x: 420 + tolerance + 0.1, y: 200 });
    expect(store.project.paths).toEqual([before[0]]);
    store.erasePathAt({ x: 420 + tolerance - 0.1, y: 200 });
    expect(store.project.paths).toEqual([]);
  });

  it('W5 click and freehand previews paint above committed water but exports omit editing overlays', async () => {
    const project = smallProject();
    project.paths.splice(1);
    await mount(project);
    for (const freehand of [false, true]) {
      store.selectTool('draw-path');
      store.selectPathKind('river');
      store.setPathColorMode('custom');
      store.setPathColor('#4080b0');
      store.setPathWidth(32);
      store.setFreehandEnabled(freehand);
      store.setPathWobble('off');
      const start = { x: 300, y: 80 },
        end = { x: 300, y: 260 };
      if (freehand) {
        expect(
          store.beginFreehandPath(start, mapToScreen(store.view(), start)),
        ).toBe(true);
        store.extendFreehandPath(end, mapToScreen(store.view(), end));
      } else {
        store.addPathPoint(start);
        store.addPathPoint(end);
      }
      await settle();
      expect(store.project.paths).toHaveLength(1);
      expect(
        at(live().paints, { x: 314, y: 200 }),
        'standalone preview bank is visible',
      ).toBe(mapThemePalette('coloured').ink);
      const draftExport = await png();
      expect(at(draftExport.paints, { x: 314, y: 200 })).toBe('#2060a0');
      expect(
        draftExport.paints.some((paint) => paint.value === '#4080b0'),
      ).toBe(false);
      if (freehand)
        store.finishFreehandPath(end, mapToScreen(store.view(), end));
      else expect(store.finishPath()).toBe(true);
      await settle();
      expect(store.project.paths).toHaveLength(2);
      expectMerged(live().paints);
      store.selectTool('select-path');
      store.selectPathAt({ x: 300, y: 200 });
      store.endPathDrag();
      await settle();
      const selectedExport = await png();
      expectMerged(selectedExport.paints);
      expect(
        selectedExport.paints.some(
          (paint) => paint.value === '#ffd34d' || paint.arcs.length > 0,
        ),
      ).toBe(false);
      store.selectTool('erase-path');
      store.erasePathAt({ x: 300, y: 200 });
      await settle();
    }
  });

  it('W5 hidden and locked Paths gate editing without changing visible river passes', async () => {
    await mount(smallProject());
    const before = structuredClone(store.project.paths);
    const items = live();
    expectMerged(items.paints);
    store.setLayerLocked('paths', true);
    await settle();
    expectMerged(live().paints);
    expectMerged((await png()).paints);
    store.selectTool('select-path');
    store.selectPathAt({ x: 300, y: 200 });
    expect(store.selectedPathIndex()).toBe(-1);
    store.selectTool('erase-path');
    store.erasePathAt({ x: 300, y: 200 });
    expect(store.project.paths).toEqual(before);
    store.setLayerLocked('paths', false);
    store.setLayerVisible('paths', false);
    await settle();
    const forbidden = (paint: OutputPaint) =>
      paint.value === '#2060a0' ||
      paint.value === '#4080b0' ||
      paint.value === mapThemePalette('coloured').ink ||
      paint.value instanceof OutputGradient;
    expect(items.paints.some(forbidden)).toBe(false);
    const hidden = await png();
    expect(hidden.images(), 'the output still paints terrain').toBeGreaterThan(
      0,
    );
    expect(hidden.paints.some(forbidden)).toBe(false);
    const svg = new DOMParser().parseFromString(
      await blobText(await TestBed.inject(SvgEncoder).encode(store.project)),
      'image/svg+xml',
    );
    expect(svg.querySelector('image')).not.toBeNull();
    expect(svgPaints(svg).some(forbidden)).toBe(false);
    const tiles = await TestBed.inject(TileEncoder).prepareSnapshot(
      store.project,
      undefined,
      undefined,
      { format: 'png', scale: 1, tileSize: 2048 },
    );
    try {
      await tiles.encodeTile(tiles.grid.tiles[0]);
      const tile = traces.get(encoded.at(-1)!)!;
      expect(tile.images()).toBeGreaterThan(0);
      expect(tile.paints.some(forbidden)).toBe(false);
    } finally {
      tiles.release();
    }
    store.selectTool('select-path');
    store.selectPathAt({ x: 300, y: 200 });
    expect(store.selectedPathIndex()).toBe(-1);
    store.selectTool('erase-path');
    store.erasePathAt({ x: 300, y: 200 });
    expect(store.project.paths).toEqual(before);
    store.setLayerVisible('paths', true);
    await settle();
    expectMerged(live().paints);
  });

  it('W5 legacy Save Open preserves ordered independent path fields and rejects invalid path records', () => {
    const project = smallProject();
    delete project.paths[0].geometry;
    delete project.paths[0].color;
    project.paths.push({
      kind: 'sea-route',
      width: 3,
      geometry: 'linear',
      lineStyle: 'double',
      color: '#123456',
      points: [
        { x: 40, y: 200 },
        { x: 420, y: 200 },
      ],
    });
    const legacy = JSON.parse(serializeProject(project)) as {
      version: number;
      paths: Record<string, unknown>[];
    };
    const reopened = parseProjectFile(JSON.stringify(legacy));
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) throw new Error(reopened.error);
    expect(reopened.project.paths).toEqual(project.paths);
    const saved = JSON.parse(
      serializeProject(reopened.project),
    ) as typeof legacy;
    expect(saved.version).toBe(legacy.version);
    expect(saved.paths).toEqual(legacy.paths);
    expect(Object.keys(saved).sort()).toEqual(Object.keys(legacy).sort());
    for (const version of [1, 2]) {
      const old = {
        ...legacy,
        version,
        paths: legacy.paths.slice(0, 2).map((path) => {
          const copy = { ...path };
          delete copy['geometry'];
          return copy;
        }),
      } as Record<string, unknown>;
      delete old['regions'];
      const opened = parseProjectFile(JSON.stringify(old));
      expect(opened.ok).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      expect(opened.project.paths).toEqual(old['paths']);
      const roundTrip = parseProjectFile(serializeProject(opened.project));
      expect(roundTrip.ok).toBe(true);
      if (!roundTrip.ok) throw new Error(roundTrip.error);
      expect(roundTrip.project.paths).toEqual(opened.project.paths);
    }
    for (const bad of [
      { ...legacy.paths[0], confluence: true },
      { ...legacy.paths[0], width: 0 },
      { ...legacy.paths[0], geometry: 'joined' },
      { ...legacy.paths[0], color: 'blue' },
      { ...legacy.paths[0], lineStyle: 'invalid' },
      {
        ...legacy.paths[0],
        points: [
          { x: 0, y: 0 },
          { x: project.width + 1, y: 200 },
        ],
      },
    ])
      expect(
        parseProjectFile(
          JSON.stringify({ ...legacy, paths: [bad, legacy.paths[1]] }),
        ).ok,
      ).toBe(false);
  });

  it('W5 failed wet bank and later water paints restore context and PNG reports the path drawing error', async () => {
    const project = wideProject();
    project.terrain.fill(TerrainCode.Sea);
    for (const phase of ['bank', 'water']) {
      failures = (paint) =>
        paint.value instanceof OutputGradient &&
        (phase === 'bank'
          ? paint.kind === 'stroke'
          : paint.kind === 'fill' && paint.value.stops[0][1] === '#4080b0');
      const encodedBefore = encoded.length;
      await expect(TestBed.inject(PngEncoder).encode(project)).rejects.toThrow(
        'the paths could not be drawn',
      );
      expect(encoded.length).toBe(encodedBefore);
      const output = [...traces.values()].at(-1)!;
      expect(output.depth()).toBe(0);
      expect(output.state()).toEqual({
        fillStyle: '',
        strokeStyle: '',
        globalAlpha: 1,
        lineWidth: 1,
        dash: [],
        clips: [],
        clipRules: [],
      });
    }
    failures = undefined;
    setProjectTheme(project, 'coloured');
    expect((await png(project)).paints.length).toBeGreaterThan(0);
  });
});
