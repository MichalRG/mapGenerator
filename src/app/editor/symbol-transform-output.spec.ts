import { ComponentFixture, TestBed } from '@angular/core/testing';
import { iconDataUrl } from '../map/assets';
import { createMapProject, type MapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { type SymbolIcon } from '../map/symbol-render';
import { hitTestSymbol, SYMBOL_DESIGN_SIZE, symbolEntry, type PlacedSymbol } from '../map/symbols';
import { EditorStore } from './editor-store';
import { IconDecoder } from './icon-decoder';
import { IconImages } from './icon-images';
import { MapCanvas } from './map-canvas/map-canvas';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

type Matrix = [number, number, number, number, number, number];
type OrientedSymbol = PlacedSymbol & { rotation?: number; mirror?: boolean };
interface Paint {
  id: string;
  points: number[];
  colour: unknown;
}
interface Recording {
  context: CanvasRenderingContext2D;
  paints: Paint[];
}
const identity = (): Matrix => [1, 0, 0, 1, 0, 0];
function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
function apply(m: Matrix, x: number, y: number): number[] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function record(
  canvas: HTMLCanvasElement,
  iconFor: (image: unknown) => { id: string; width: number; height: number } | undefined,
): Recording {
  let matrix = identity(),
    path: number[] = [];
  let state: Record<string, unknown> = { canvas };
  const stack: { matrix: Matrix; state: Record<string, unknown> }[] = [];
  const paints: Paint[] = [];
  const transform = (...values: number[]) => {
    matrix = multiply(matrix, values as Matrix);
  };
  const points = (...values: number[]) => {
    for (let i = 0; i < values.length; i += 2)
      path.push(...apply(matrix, values[i], values[i + 1]));
  };
  const methods: Record<string, (...args: unknown[]) => unknown> = {
    save: () => stack.push({ matrix: [...matrix], state: { ...state } }),
    restore: () => {
      const previous = stack.pop();
      if (previous) {
        matrix = previous.matrix;
        state = previous.state;
      }
    },
    translate: (x, y) => transform(1, 0, 0, 1, Number(x), Number(y)),
    scale: (x, y) => transform(Number(x), 0, 0, Number(y), 0, 0),
    rotate: (angle) =>
      transform(
        Math.cos(Number(angle)),
        Math.sin(Number(angle)),
        -Math.sin(Number(angle)),
        Math.cos(Number(angle)),
        0,
        0,
      ),
    transform: (...values) => transform(...values.map(Number)),
    setTransform: (...values) => {
      matrix = values.map(Number) as Matrix;
    },
    resetTransform: () => {
      matrix = identity();
    },
    beginPath: () => {
      path = [];
    },
    moveTo: (...values) => points(...values.map(Number)),
    lineTo: (...values) => points(...values.map(Number)),
    quadraticCurveTo: (...values) => points(...values.map(Number)),
    bezierCurveTo: (...values) => points(...values.map(Number)),
    fill: () => paints.push({ id: 'mountain', points: path.slice(), colour: state['fillStyle'] }),
    stroke: () =>
      paints.push({ id: 'mountain', points: path.slice(), colour: state['strokeStyle'] }),
    strokeRect: (x, y, w, h) =>
      paints.push({
        id: 'outline',
        colour: state['strokeStyle'],
        points: [
          ...apply(matrix, Number(x), Number(y)),
          ...apply(matrix, Number(x) + Number(w), Number(y) + Number(h)),
        ],
      }),
    drawImage: (image, ...args) => {
      const icon = iconFor(image);
      if (!icon) return;
      const values = args.map(Number);
      const [x, y, width = icon.width, height = icon.height] =
        values.length === 8 ? values.slice(4) : values;
      paints.push({
        id: icon.id,
        colour: null,
        points: [
          ...apply(matrix, x, y),
          ...apply(matrix, x + width, y),
          ...apply(matrix, x + width, y + height),
          ...apply(matrix, x, y + height),
        ],
      });
    },
    createImageData: (w, h) => ({
      width: Number(w),
      height: Number(h),
      data: new Uint8ClampedArray(Number(w) * Number(h) * 4),
    }),
    measureText: () => ({ width: 8 }),
    getLineDash: () => [],
  };
  const context = new Proxy(
    {},
    {
      get: (_target, key) =>
        key in state ? state[String(key)] : (methods[String(key)] ?? (() => undefined)),
      set: (_target, key, value) => {
        state[String(key)] = value;
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return { context, paints };
}

function world(symbol: OrientedSymbol, x: number, y: number): number[] {
  const angle = ((symbol.rotation ?? 0) * Math.PI) / 180;
  const dx = x * symbol.scale * (symbol.mirror ? -1 : 1),
    dy = y * symbol.scale;
  return [
    symbol.x + dx * Math.cos(angle) - dy * Math.sin(angle),
    symbol.y + dx * Math.sin(angle) + dy * Math.cos(angle),
  ];
}

function expectedPaints(project: MapProject): Paint[] {
  const result: Paint[] = [];
  const half = SYMBOL_DESIGN_SIZE / 2;
  for (const symbol of [...project.symbols].sort(
    (a, b) => a.y - b.y || a.x - b.x,
  ) as OrientedSymbol[]) {
    if (symbol.kind === 'custom') {
      result.push({
        id: symbol.asset!,
        colour: null,
        points: [
          ...world(symbol, -half, -half / 2),
          ...world(symbol, half, -half / 2),
          ...world(symbol, half, half / 2),
          ...world(symbol, -half, half / 2),
        ],
      });
    } else {
      const entry = symbolEntry(symbol.kind);
      if (!entry) throw new Error('R1 fixture kind is registered');
      for (const shape of entry.art) {
        const points: number[] = [];
        for (const command of shape.path) {
          const values = command.slice(1) as number[];
          for (let i = 0; i < values.length; i += 2)
            points.push(...world(symbol, values[i] - half, values[i + 1] - half));
        }
        if (shape.fill !== null) result.push({ id: 'mountain', points, colour: shape.fill });
        if (shape.stroke !== null) result.push({ id: 'mountain', points, colour: shape.stroke });
      }
    }
  }
  return result;
}

function assertPaints(
  actual: Paint[],
  expected: Paint[],
  factor = 1,
  origin = { x: 0, y: 0 },
  tolerance = 1e-8,
): void {
  expect(actual.map((paint) => paint.id)).toEqual(expected.map((paint) => paint.id));
  actual.forEach((paint, index) => {
    expect(paint.points).toHaveLength(expected[index].points.length);
    paint.points.forEach((value, coordinate) => {
      const target =
        expected[index].points[coordinate] * factor - (coordinate % 2 ? origin.y : origin.x);
      expect(
        Math.abs(value - target),
        `paint ${index}, coordinate ${coordinate}`,
      ).toBeLessThanOrEqual(tolerance);
    });
    if (expected[index].colour !== null) expect(paint.colour).toBe(expected[index].colour);
  });
}

function asset(id: string) {
  return {
    id,
    name: id,
    data: iconDataUrl(
      'svg',
      new TextEncoder().encode(
        `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><path fill="#f54242" d="M0 0L80 20L0 40Z"/><rect fill="#1267ab" x="5" y="5" width="10" height="10"/><title>${id}</title></svg>`,
      ),
    ),
  };
}

function fixtureProject(): MapProject {
  const project = createMapProject({ width: 256, height: 128 });
  project.assets = [asset('arrow')];
  const symbols: OrientedSymbol[] = [
    { kind: 'mountain', x: 128, y: 40, scale: 1.35, rotation: 30, mirror: true },
    { kind: 'custom', asset: 'arrow', x: 128, y: 90, scale: 1.35, rotation: 30, mirror: true },
  ];
  project.symbols.push(...symbols);
  return project;
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('R1 exported SVG could not be read'));
    reader.readAsText(blob);
  });
}

function svgPaints(text: string, project: MapProject): Paint[] {
  const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(xml.querySelector('parsererror')).toBeNull();
  const numbers = (value: string) =>
    (value.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
  const elementMatrix = (element: Element): Matrix => {
    let matrix = identity();
    const chain: Element[] = [];
    for (let current: Element | null = element; current; current = current.parentElement)
      chain.unshift(current);
    for (const node of chain) {
      for (const match of (node.getAttribute('transform') ?? '').matchAll(
        /(matrix|translate|scale|rotate)\(([^)]+)\)/g,
      )) {
        const values = numbers(match[2]);
        let next = identity();
        if (match[1] === 'matrix') next = values as Matrix;
        if (match[1] === 'translate') next = [1, 0, 0, 1, values[0], values[1] ?? 0];
        if (match[1] === 'scale') next = [values[0], 0, 0, values[1] ?? values[0], 0, 0];
        if (match[1] === 'rotate') {
          const angle = (values[0] * Math.PI) / 180;
          next = [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0];
          if (values.length > 1)
            next = multiply(multiply([1, 0, 0, 1, values[1], values[2]], next), [
              1,
              0,
              0,
              1,
              -values[1],
              -values[2],
            ]);
        }
        matrix = multiply(matrix, next);
      }
    }
    return matrix;
  };
  const result: Paint[] = [];
  for (const element of Array.from(xml.querySelectorAll('path, use, image'))) {
    if (element.closest('defs, pattern, clipPath')) continue;
    const matrix = elementMatrix(element);
    if (element.localName === 'path') {
      const values = numbers(element.getAttribute('d') ?? '');
      const points: number[] = [];
      for (let i = 0; i < values.length; i += 2)
        points.push(...apply(matrix, values[i], values[i + 1]));
      const fill = element.getAttribute('fill'),
        stroke = element.getAttribute('stroke');
      if (fill && fill !== 'none') result.push({ id: 'mountain', points, colour: fill });
      if (stroke && stroke !== 'none') result.push({ id: 'mountain', points, colour: stroke });
    } else {
      let href = element.getAttribute('href') ?? element.getAttribute('xlink:href');
      let definition = element;
      if (href?.startsWith('#')) {
        definition = xml.getElementById(href.slice(1))!;
        expect(definition, 'SVG image use resolves').not.toBeNull();
        href = definition.getAttribute('href') ?? definition.getAttribute('xlink:href');
      }
      const source = project.assets?.find((candidate) => candidate.data === href);
      if (!source) continue;
      const x = Number(definition.getAttribute('x') ?? 0),
        y = Number(definition.getAttribute('y') ?? 0);
      const width = Number(definition.getAttribute('width')),
        height = Number(definition.getAttribute('height'));
      result.push({
        id: source.id,
        colour: null,
        points: [
          ...apply(matrix, x, y),
          ...apply(matrix, x + width, y),
          ...apply(matrix, x + width, y + height),
          ...apply(matrix, x, y + height),
        ],
      });
    }
  }
  return result;
}

describe('R1 independent output geometry', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let records: Map<HTMLCanvasElement, Recording>;
  let encoded: HTMLCanvasElement[];
  let icons: Map<string, SymbolIcon>;
  let images: IconImages;

  beforeEach(async () => {
    icons = new Map();
    records = new Map();
    encoded = [];
    const icon = (data: string): SymbolIcon => {
      let ready = icons.get(data);
      if (!ready) {
        ready = { image: document.createElement('img'), width: 80, height: 40 };
        icons.set(data, ready);
      }
      return ready;
    };
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [
        EditorStore,
        { provide: IconDecoder, useValue: { decode: async (data: string) => icon(data) } },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    fixture = TestBed.createComponent(MapCanvas);
    fixture.detectChanges();
    await fixture.whenStable();
    images = TestBed.inject(IconImages);
    getContext.mockImplementation(function (this: HTMLCanvasElement) {
      let recording = records.get(this);
      if (!recording) {
        recording = record(this, (image) => {
          for (const source of store.project.assets ?? []) {
            const ready = icons.get(source.data);
            if (ready && ready.image === image)
              return { id: source.id, width: ready.width, height: ready.height };
          }
          return undefined;
        });
        records.set(this, recording);
      }
      return recording.context;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      callback,
    ) {
      encoded.push(this);
      callback(new Blob(['R1 encoded image'], { type: 'image/png' }));
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
  });

  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  function encodedPaints(): Paint[] {
    const output = records.get(encoded.at(-1)!);
    if (!output) throw new Error('R1 encoded canvas must have a recording');
    return output.paints;
  }

  async function live(project: MapProject): Promise<Paint[]> {
    store.loadProject(project);
    await Promise.all((project.assets ?? []).map((source) => images.load(source)));
    store.selectTool('select-symbol');
    store.selectSymbolAt(project.symbols[0]);
    store.endSymbolDrag();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d')!;
    (
      fixture.componentInstance as unknown as {
        drawSymbolLayer(context: CanvasRenderingContext2D): void;
      }
    ).drawSymbolLayer(context);
    return records.get(canvas)!.paints;
  }

  it('R1 live PNG tiles and SVG independently apply local mirror then clockwise centre rotation', async () => {
    const project = fixtureProject();
    const expected = expectedPaints(project);
    const livePaints = await live(project);
    expect(store.selectedSymbolIndex()).toBe(0);
    await TestBed.inject(PngEncoder).encode(project, images, undefined, {
      format: 'png',
      scale: 2,
    });
    const pngPaints = encodedPaints();
    const tilePaints: { paints: Paint[]; origin: { x: number; y: number } }[] = [];
    const job = await TestBed.inject(TileEncoder).prepareSnapshot(
      snapshotProject(project),
      images,
      undefined,
      {
        format: 'png',
        scale: 1,
        tileSize: 128,
      },
    );
    try {
      expect(job.grid.tiles.map((tile) => tile.x)).toEqual([0, 128]);
      for (const symbol of project.symbols) {
        expect(hitTestSymbol([symbol], { x: 127.99, y: symbol.y })).toBe(0);
        expect(hitTestSymbol([symbol], { x: 128.01, y: symbol.y })).toBe(0);
      }
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        tilePaints.push({ paints: encodedPaints(), origin: tile });
      }
    } finally {
      job.release();
    }
    const svg = svgPaints(
      await readBlob(await TestBed.inject(SvgEncoder).encode(project, images)),
      project,
    );
    assertPaints(livePaints, expected);
    assertPaints(pngPaints, expected, 2);
    for (const tile of tilePaints) assertPaints(tile.paints, expected, 1, tile.origin);
    assertPaints(svg, expected, 1, { x: 0, y: 0 }, 0.08);
    expect(encodedPaints().every((paint) => paint.colour !== '#ffd34d')).toBe(true);
    expect(svg.every((paint) => paint.colour !== '#ffd34d')).toBe(true);
  });

  it('R1 transformed overlap drawing and hits keep centre depth ties and stored order', async () => {
    const project = createMapProject({ width: 256, height: 128 });
    project.assets = ['tie-first', 'tie-last', 'upper', 'left'].map(asset);
    const symbols: OrientedSymbol[] = [
      { kind: 'custom', asset: 'tie-first', x: 128, y: 100, scale: 1, rotation: 45, mirror: true },
      { kind: 'mountain', x: 120, y: 90, scale: 2, rotation: -75 },
      { kind: 'custom', asset: 'tie-last', x: 128, y: 100, scale: 1 },
      { kind: 'custom', asset: 'upper', x: 128, y: 80, scale: 2, rotation: 180, mirror: true },
      { kind: 'custom', asset: 'left', x: 110, y: 100, scale: 1, rotation: 30 },
    ];
    project.symbols.push(...symbols);
    const stored = project.symbols.slice(),
      before = serializeProject(project);
    const paints = await live(project);
    assertPaints(paints, expectedPaints(project));
    const sequence = paints
      .map((paint) => paint.id)
      .filter((id, index, list) => index === 0 || id !== list[index - 1]);
    expect(sequence).toEqual(['upper', 'mountain', 'left', 'tie-first', 'tie-last']);
    const at = { x: 120, y: 95 };
    expect(hitTestSymbol(symbols, at)).toBe(2);
    expect(hitTestSymbol([symbols[0], symbols[1], symbols[3], symbols[4]], at)).toBe(0);
    expect(hitTestSymbol([symbols[1], symbols[3], symbols[4]], at)).toBe(2);
    expect(hitTestSymbol([symbols[1], symbols[3]], at)).toBe(0);
    project.symbols.forEach((symbol, index) => expect(symbol).toBe(stored[index]));
    expect(serializeProject(project)).toBe(before);
  });
});
