import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { drawSymbols, type SymbolIcon } from '../map/symbol-render';
import { SYMBOL_DESIGN_SIZE, type PlacedSymbol } from '../map/symbols';
import { MAX_SVG_EXPORT_BYTES, SVG_TOO_LARGE } from '../map/svg-export';
import { SvgDocumentWriter } from '../map/svg-writer';
import { EditorStore } from './editor-store';
import { FileDownload } from './file-download';
import { IconImages, type IconSource } from './icon-images';
import { MapCanvas } from './map-canvas/map-canvas';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';
import { Toolbar } from './toolbar/toolbar';

type Matrix = [number, number, number, number, number, number];
type VectorCommand = [string, ...number[]];
interface InkGradient {
  type: string;
  axis: number[];
  stops: { offset: number; color: string }[];
}
interface InkPaint {
  path: VectorCommand[];
  mode: string;
  paint: string | InkGradient;
  alpha: number;
  width: number;
}
interface ImagePaint {
  image: unknown;
  args: number[];
  filter: string;
  alpha: number;
  matrix: Matrix;
}
const identity = (): Matrix => [1, 0, 0, 1, 0, 0];
const importedData =
  'data:image/svg+xml;base64,' +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#24a85a" opacity="0.5"/></svg>',
  );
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
function world(path: VectorCommand[], m: Matrix): VectorCommand[] {
  return path.map(([command, ...values]) => {
    const points: number[] = [];
    for (let i = 0; i < values.length; i += 2)
      points.push(
        m[0] * values[i] + m[2] * values[i + 1] + m[4],
        m[1] * values[i] + m[3] * values[i + 1] + m[5],
      );
    return [command, ...points];
  });
}
function recording(
  canvas: HTMLCanvasElement = document.createElement('canvas'),
) {
  let state: Record<string, unknown> = {
    globalAlpha: 1,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    filter: 'none',
  };
  let matrix = identity(),
    path: VectorCommand[] = [];
  const paints: InkPaint[] = [],
    images: ImagePaint[] = [];
  const stack: { state: Record<string, unknown>; matrix: Matrix }[] = [];
  const transform = (...m: Matrix) => {
    matrix = multiply(matrix, m);
  };
  const gradient = (type: string, axis: number[]) => {
    const value: InkGradient & CanvasGradient = {
      type,
      axis,
      stops: [],
      addColorStop(offset, color) {
        this.stops.push({ offset, color });
      },
    };
    return value;
  };
  const paint = (mode: string) =>
    paints.push({
      path: world(path, matrix),
      mode,
      paint: state[`${mode}Style`] as string | InkGradient,
      width:
        mode === 'stroke'
          ? Number(state['lineWidth']) * Math.hypot(matrix[0], matrix[1])
          : 0,
      alpha: Number(state['globalAlpha']),
    });
  const buffer = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const methods: Record<string, unknown> = {
    canvas,
    save: () => stack.push({ state: { ...state }, matrix: [...matrix] }),
    restore: () => {
      const previous = stack.pop();
      if (!previous) throw new Error('Unbalanced TH1 canvas restore');
      state = previous.state;
      matrix = previous.matrix;
    },
    transform,
    setTransform: (...m: Matrix) => {
      matrix = m;
    },
    resetTransform: () => {
      matrix = identity();
    },
    translate: (x: number, y: number) => transform(1, 0, 0, 1, x, y),
    scale: (x: number, y: number) => transform(x, 0, 0, y, 0, 0),
    rotate: (r: number) =>
      transform(Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0),
    beginPath: () => {
      path = [];
    },
    moveTo: (...v: number[]) => path.push(['M', ...v]),
    lineTo: (...v: number[]) => path.push(['L', ...v]),
    quadraticCurveTo: (...v: number[]) => path.push(['Q', ...v]),
    bezierCurveTo: (...v: number[]) => path.push(['C', ...v]),
    closePath: () => path.push(['Z']),
    rect: (x: number, y: number, w: number, h: number) =>
      path.push(
        ['M', x, y],
        ['L', x + w, y],
        ['L', x + w, y + h],
        ['L', x, y + h],
        ['Z'],
      ),
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
    clearRect: () => {
      paints.length = 0;
      images.length = 0;
    },
    putImageData: () => {
      paints.length = 0;
      images.length = 0;
    },
    drawImage: (image: unknown, ...args: number[]) =>
      images.push({
        image,
        args,
        filter: String(state['filter']),
        alpha: Number(state['globalAlpha']),
        matrix: [...matrix],
      }),
    createLinearGradient: (...axis: number[]) =>
      gradient('linearGradient', axis),
    createRadialGradient: (...axis: number[]) =>
      gradient('radialGradient', axis),
    createImageData: buffer,
    getImageData: (_x: number, _y: number, w: number, h: number) =>
      buffer(w, h),
    createPattern: () => null,
    measureText: () => ({ width: 8 }),
    getLineDash: () => [],
    drawShadedImage: undefined,
  };
  const ctx = new Proxy(
    {},
    {
      get: (_target, key) =>
        key in state
          ? state[String(key)]
          : key in methods
            ? methods[String(key)]
            : () => undefined,
      has: (_target, key) => key in state || key in methods,
      set: (_target, key, value) => {
        state[String(key)] = value;
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return { ctx, paints, images };
}
function channels(color: string): number[] {
  if (/^#[0-9a-f]{6}$/i.test(color))
    return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const values = /^rgba?\(([^)]+)\)$/.exec(color)?.[1].split(',').map(Number);
  if (!values) throw new Error(`Unsupported TH1 output paint ${color}`);
  return values.slice(0, 3);
}
function assertInk(paints: InkPaint[]): void {
  expect(paints.length, 'symbol artwork is present').toBeGreaterThan(0);
  for (const { paint } of paints) {
    const colors =
      typeof paint === 'string'
        ? [paint]
        : paint.stops.map((stop) => stop.color);
    for (const color of colors) {
      const [r, g, b] = channels(color);
      expect(r >= g && g > b, `TH1 sepia output: ${color}`).toBe(true);
      expect(r - b).toBeLessThan(112);
      expect(
        r - g,
        'sepia rather than a saturated red accent',
      ).toBeLessThanOrEqual(2 * (g - b) + 12);
    }
  }
}
function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read TH1 download'));
    reader.readAsText(blob);
  });
}
function round(value: unknown): unknown {
  if (typeof value === 'number') return Math.round(value * 1e4) / 1e4;
  if (Array.isArray(value)) return value.map(round);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => typeof item !== 'function')
        .map(([key, item]) => [key, round(item)]),
    );
  return value;
}
function svgPaints(doc: Document): InkPaint[] {
  return [...doc.querySelectorAll('path')]
    .filter((path) => !path.closest('defs'))
    .flatMap((element) => {
      const tokens =
        (element.getAttribute('d') ?? '').match(/[MLQCZ][^MLQCZ]*/g) ?? [];
      const local: VectorCommand[] = tokens.map((token) => [
        token[0],
        ...token
          .slice(1)
          .trim()
          .split(/[\s,]+/)
          .filter(Boolean)
          .map(Number),
      ]);
      const m = element
        .getAttribute('transform')
        ?.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)
        ?.map(Number) as Matrix | undefined;
      const matrix = m ?? identity();
      return ['fill', 'stroke'].flatMap((mode): InkPaint[] => {
        const value = element.getAttribute(mode);
        if (!value || value === 'none') return [];
        let paint: string | InkGradient = value;
        if (value.startsWith('url(')) {
          const id = /^url\(#([^)]+)\)$/.exec(value)?.[1];
          const gradient = id ? doc.getElementById(id) : null;
          expect(gradient, 'TH1 SVG gradient resolves').not.toBeNull();
          const radial = gradient!.localName === 'radialGradient';
          const attrs = radial ? ['cx', 'cy', 'r'] : ['x1', 'y1', 'x2', 'y2'];
          const axis = attrs.map((name) =>
            Number(gradient!.getAttribute(name)),
          );
          paint = {
            type: gradient!.localName,
            axis: radial ? [axis[0], axis[1], 0, ...axis] : axis,
            stops: [...gradient!.querySelectorAll('stop')].map((stop) => ({
              offset: Number(stop.getAttribute('offset')),
              color: `rgba(${channels(stop.getAttribute('stop-color')!).join(', ')}, ${Number(stop.getAttribute('stop-opacity') ?? 1)})`,
            })),
          };
        }
        return [
          {
            path: world(local, matrix),
            mode,
            paint,
            width:
              mode === 'stroke'
                ? Number(element.getAttribute('stroke-width')) *
                  Math.hypot(matrix[0], matrix[1])
                : 0,
            alpha:
              Number(element.getAttribute('opacity') ?? 1) *
              Number(element.getAttribute(`${mode}-opacity`) ?? 1),
          },
        ];
      });
    });
}

function sameSvgPaints(actual: InkPaint[], expected: InkPaint[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((paint, index) => {
    const wanted = expected[index];
    expect(paint.mode).toBe(wanted.mode);
    expect(round(paint.paint)).toEqual(round(wanted.paint));
    expect(paint.alpha).toBeCloseTo(wanted.alpha, 6);
    expect(paint.width).toBeCloseTo(wanted.width, 2);
    expect(paint.path).toHaveLength(wanted.path.length);
    paint.path.forEach(([command, ...values], commandIndex) => {
      const [wantedCommand, ...coordinates] = wanted.path[commandIndex];
      expect(command).toBe(wantedCommand);
      expect(values).toHaveLength(coordinates.length);
      // The writer serializes local coordinates and transform components to three decimals.
      values.forEach((value, i) =>
        expect(value).toBeCloseTo(coordinates[i], 1),
      );
    });
  });
}

describe('TH1 live and exported placed symbols', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let store: EditorStore;
  let records: Map<HTMLCanvasElement, ReturnType<typeof recording>>;
  let encoded: HTMLCanvasElement[];
  let callbacks: Map<number, FrameRequestCallback>;
  const icon: SymbolIcon = {
    image: document.createElement('img'),
    width: 80,
    height: 40,
  };
  const source: IconSource = { load: async () => icon };
  let serial = 0;
  function drain(): void {
    for (let turn = 0; turn < 30 && callbacks.size; turn++)
      for (const [id, callback] of [...callbacks])
        if (callbacks.delete(id)) callback(0);
    expect(callbacks.size, 'TH1 redraw and teardown frames drain').toBe(0);
  }
  async function settle(): Promise<void> {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
    drain();
  }
  function livePaints(): InkPaint[] {
    const canvases = [
      ...fixture!.nativeElement.querySelectorAll('.konvajs-content canvas'),
    ] as HTMLCanvasElement[];
    expect(canvases.length).toBeGreaterThan(0);
    const view = store.view();
    return canvases
      .filter((canvas) => canvas.style.display !== 'none')
      .flatMap((canvas) => {
        const rec = records.get(canvas);
        expect(rec).toBeDefined();
        const ratio = canvas.width / parseFloat(canvas.style.width);
        return rec!.paints.map((paint) => ({
          ...paint,
          path: world(paint.path, [
            1 / ratio / view.scale,
            0,
            0,
            1 / ratio / view.scale,
            -view.x / view.scale,
            -view.y / view.scale,
          ]),
          width: paint.width / ratio / view.scale,
        }));
      });
  }
  beforeEach(async () => {
    callbacks = new Map();
    records = new Map();
    encoded = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callbacks.set(++serial, callback);
      return serial;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let rec = records.get(this);
        if (!rec) {
          rec = recording(this);
          records.set(this, rec);
        }
        return rec.ctx;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        encoded.push(this);
        callback(
          new Blob(['TH1 vector recording, not raster pixels'], {
            type: 'image/png',
          }),
        );
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1024);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    vi.spyOn(TestBed.inject(IconImages), 'load').mockImplementation(
      source.load,
    );
    vi.spyOn(TestBed.inject(IconImages), 'lookup').mockReturnValue(() => icon);
    fixture = TestBed.createComponent(MapCanvas);
    await settle();
    expect(fixture.componentInstance.unsupported()).toBe(false);
  });
  afterEach(() => {
    fixture?.destroy();
    fixture = undefined;
    drain();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('TH1 theme switching repaints manual and generated records in place and preserves selection and the next undo', async () => {
    const project = createMapProject({ width: 512, height: 256 });
    project.symbols = [{ kind: 'jungle-tree', x: 120, y: 120, scale: 1 }];
    store.loadProject(project);
    store.selectTool('place-symbol');
    store.selectSymbolKind('mountain');
    store.placeSymbol({ x: 220, y: 120 });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 220, y: 120 });
    store.endSymbolDrag();
    await settle();
    const saved = structuredClone(store.project.symbols);
    const selected = store.selectedSymbolIndex();
    expect(selected).toBeGreaterThanOrEqual(0);
    const original = round(livePaints());
    const parchment: InkPaint[][] = [];
    for (const theme of [
      'parchment',
      'monochrome',
      'coloured',
      'parchment',
    ] as const) {
      expect(store.setTheme(theme)).toBe(true);
      await settle();
      const live = livePaints().filter((paint) => paint.alpha === 1);
      if (theme === 'parchment') parchment.push(live);
      if (theme === 'coloured') expect(round(livePaints())).toEqual(original);
      expect(store.project.symbols).toEqual(saved);
      expect(store.selectedSymbolIndex()).toBe(selected);
    }
    store.undo();
    expect(store.project.symbols).toEqual(saved.slice(0, -1));
    expect(store.theme()).toBe('parchment');
    parchment.forEach(assertInk);
  });

  it('TH1 parchment keeps transformed depth picking placement order and symbol layer visibility', async () => {
    const back: PlacedSymbol = {
      kind: 'mountain',
      x: 160,
      y: 120,
      scale: 1.7,
      rotation: 37,
      mirror: true,
    };
    const front: PlacedSymbol = {
      kind: 'deciduous',
      x: 160,
      y: 126,
      scale: 1.3,
      rotation: -17,
    };
    let first: unknown;
    const parchment: InkPaint[][] = [];
    for (const symbols of [
      [back, front],
      [front, back],
    ]) {
      const project = createMapProject({ width: 512, height: 256 });
      project.symbols = symbols;
      store.loadProject(project);
      for (const theme of ['coloured', 'parchment'] as const) {
        store.setTheme(theme);
        await settle();
        const painted = livePaints();
        expect(painted.length).toBeGreaterThan(0);
        if (theme === 'parchment') {
          parchment.push(painted);
          if (first) expect(round(painted)).toEqual(first);
          else first = round(painted);
        }
        store.selectTool('select-symbol');
        store.selectSymbolAt(front);
        store.endSymbolDrag();
        expect(store.project.symbols[store.selectedSymbolIndex()]).toEqual(
          front,
        );
        store.selectTool('place-symbol');
        expect(store.project.symbols).toEqual(symbols);
      }
      store.setLayerVisible('symbols', false);
      await settle();
      expect(livePaints()).toEqual([]);
      store.selectTool('select-symbol');
      store.selectSymbolAt(front);
      store.endSymbolDrag();
      expect(store.selectedSymbolIndex()).toBe(-1);
    }
    parchment.forEach(assertInk);
  });

  it('TH1 editor PNG adjacent tiles and vector SVG agree on transformed ink hatches fades and depth at the seam', async () => {
    const seam = EXPORT_TILE_SIZES[0];
    const project = createMapProject({
      width: seam + SYMBOL_DESIGN_SIZE * 2,
      height: SYMBOL_DESIGN_SIZE * 4,
    });
    project.settings.theme = 'parchment';
    project.symbols = [
      {
        kind: 'deciduous-group',
        x: seam,
        y: 120,
        scale: 1.35,
        rotation: 37,
        mirror: true,
        shade: -0.37,
      },
      { kind: 'blended-peak', x: seam, y: 110, scale: 1.5, shade: 0.61 },
      { kind: 'castle', x: seam + 25, y: 130, scale: 1 },
    ];
    store.loadProject(project);
    await settle();
    const live = livePaints();
    expect(live.length).toBeGreaterThan(0);
    const xs = live.flatMap((paint) =>
      paint.path.flatMap(([, ...values]) =>
        values.filter((_v, i) => i % 2 === 0),
      ),
    );
    expect(Math.min(...xs)).toBeLessThan(seam);
    expect(Math.max(...xs)).toBeGreaterThan(seam);
    await TestBed.inject(PngEncoder).encode(project, undefined, undefined, {
      format: 'png',
      scale: 1,
    });
    const png = records.get(encoded.at(-1)!)!.paints;
    expect(round(png)).toEqual(round(live));
    const job = await TestBed.inject(TileEncoder).prepareSnapshot(
      snapshotProject(project),
      undefined,
      undefined,
      { format: 'png', scale: 1, tileSize: seam },
    );
    try {
      expect(job.grid.tiles.map((tile) => tile.x)).toEqual([0, seam]);
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        const restored = records.get(encoded.at(-1)!)!.paints.map((paint) => ({
          ...paint,
          path: world(paint.path, [1, 0, 0, 1, tile.x, tile.y]),
        }));
        expect(round(restored)).toEqual(round(png));
      }
    } finally {
      job.release();
    }
    const doc = new DOMParser().parseFromString(
      await readBlob(await TestBed.inject(SvgEncoder).encode(project)),
      'image/svg+xml',
    );
    expect(doc.querySelector('parsererror')).toBeNull();
    const vector = svgPaints(doc);
    sameSvgPaints(vector, png);
    assertInk(live);
    assertInk(vector);
  });

  it('TH1 Custom images keep original coloured alpha data and signed brightness in editor PNG tiles and SVG', async () => {
    const project = createMapProject({ width: 256, height: 256 });
    project.settings.theme = 'parchment';
    const data = importedData;
    project.assets = [{ id: 'colored', name: 'Translucent colour', data }];
    for (const shade of [-0.37, 0, 0.61]) {
      project.symbols = [
        {
          kind: 'custom',
          asset: 'colored',
          x: 128,
          y: 128,
          scale: 1.35,
          rotation: 37,
          mirror: true,
          shade,
        },
      ];
      store.loadProject(project);
      await settle();
      const displayed = [
        ...fixture!.nativeElement.querySelectorAll('.konvajs-content canvas'),
      ] as HTMLCanvasElement[];
      const shown = displayed
        .flatMap((canvas) => records.get(canvas)!.images)
        .filter((image) => image.image === icon.image);
      expect(shown.length).toBeGreaterThan(0);
      const slope = 1 - 0.28 * Math.abs(shade),
        offset = shade > 0 ? 0.28 * shade : 0;
      const filter =
        shade < 0
          ? `brightness(${slope})`
          : shade > 0
            ? `invert(1) brightness(${slope}) invert(1)`
            : 'none';
      expect(shown.at(-1)!.filter).toBe(filter);
      expect(shown.at(-1)!.alpha).toBe(1);
      await TestBed.inject(PngEncoder).encode(project, source, undefined, {
        format: 'png',
        scale: 1,
      });
      const png = records
        .get(encoded.at(-1)!)!
        .images.filter((image) => image.image === icon.image);
      expect(png).toHaveLength(1);
      expect(png[0].filter).toBe(filter);
      expect(png[0].alpha).toBe(1);
      const job = await TestBed.inject(TileEncoder).prepareSnapshot(
        snapshotProject(project),
        source,
        undefined,
        { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
      );
      try {
        await job.encodeTile(job.grid.tiles[0]);
        const tile = records
          .get(encoded.at(-1)!)!
          .images.filter((image) => image.image === icon.image);
        expect(round(tile)).toEqual(round(png));
      } finally {
        job.release();
      }
      const doc = new DOMParser().parseFromString(
        await readBlob(
          await TestBed.inject(SvgEncoder).encode(project, source),
        ),
        'image/svg+xml',
      );
      expect(
        [...doc.querySelectorAll('image')].some(
          (image) =>
            (image.getAttribute('href') ?? image.getAttribute('xlink:href')) ===
            data,
        ),
      ).toBe(true);
      const matrices = [...doc.querySelectorAll('feColorMatrix')];
      if (shade === 0) expect(matrices).toEqual([]);
      else {
        expect(matrices).toHaveLength(1);
        const values = matrices[0]
          .getAttribute('values')!
          .split(/[\s,]+/)
          .map(Number);
        expect(values).toHaveLength(20);
        for (const i of [0, 6, 12]) expect(values[i]).toBeCloseTo(slope, 6);
        for (const i of [4, 9, 14]) expect(values[i]).toBeCloseTo(offset, 6);
        expect(values.slice(15)).toEqual([0, 0, 0, 1, 0]);
      }
    }
  });

  it('TH1 undrawable symbols reject PNG tile and SVG exports explicitly', async () => {
    const project = createMapProject({ width: 256, height: 256 });
    project.settings.theme = 'parchment';
    project.symbols = [
      {
        kind: 'unknown-ink',
        x: 128,
        y: 128,
        scale: 1,
      } as unknown as PlacedSymbol,
    ];
    await expect(TestBed.inject(PngEncoder).encode(project)).rejects.toThrow(
      'the symbols could not be drawn',
    );
    expect(encoded).toEqual([]);
    const job = await TestBed.inject(TileEncoder).prepareSnapshot(
      snapshotProject(project),
      undefined,
      undefined,
      { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
    );
    try {
      await expect(job.encodeTile(job.grid.tiles[0])).rejects.toThrow(
        'the symbols could not be drawn',
      );
    } finally {
      job.release();
    }
    expect(encoded).toEqual([]);
    await expect(TestBed.inject(SvgEncoder).encode(project)).rejects.toThrow(
      'the symbols could not be drawn',
    );
  });

  it('TH1 SVG overflow during symbol painting keeps the size-limit diagnostic instead of a partial export', async () => {
    const project = createMapProject({ width: 256, height: 256 });
    project.settings.theme = 'parchment';
    project.symbols = [{ kind: 'conifer', x: 128, y: 128, scale: 1 }];
    const original = SvgDocumentWriter.prototype.addDrawn;
    let reachedSymbol = false;
    vi.spyOn(SvgDocumentWriter.prototype, 'addDrawn').mockImplementation(
      function (this: SvgDocumentWriter, markup, clips) {
        if (!reachedSymbol && markup.startsWith('<path')) {
          reachedSymbol = true;
          this.addDefinition(`<!--${'x'.repeat(MAX_SVG_EXPORT_BYTES)}-->`);
        }
        original.call(this, markup, clips);
      },
    );
    await expect(TestBed.inject(SvgEncoder).encode(project)).rejects.toThrow(
      SVG_TOO_LARGE,
    );
    expect(
      reachedSymbol,
      'the cap was crossed while drawing symbol vectors',
    ).toBe(true);
  });
});

describe('TH1 legacy Parchment file boundary', () => {
  let fixture: ComponentFixture<Toolbar>, store: EditorStore;
  async function open(text: string): Promise<void> {
    const file = new Blob([text], { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => text });
    await fixture.componentInstance.openFile(file);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    vi.spyOn(TestBed.inject(IconImages), 'load').mockResolvedValue({
      image: document.createElement('img'),
      width: 80,
      height: 40,
    });
    store.loadProject(createMapProject({ width: 256, height: 256 }));
  });
  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('TH1 legacy Parchment Open Save and reopen preserve symbol records and file version without a style field', async () => {
    const downloads: Blob[] = [];
    vi.spyOn(TestBed.inject(FileDownload), 'download').mockImplementation(
      (blob) => {
        downloads.push(blob);
      },
    );
    const project = createMapProject({ width: 256, height: 256 });
    project.settings.theme = 'parchment';
    project.symbols = [
      {
        kind: 'conifer',
        x: 120.5,
        y: 140.25,
        scale: 1.35,
        rotation: 37,
        mirror: true,
        shade: -0.37,
        name: 'Old grove',
        description: 'Unmigrated ink',
      },
      {
        kind: 'custom',
        asset: 'colored',
        x: 180.5,
        y: 170.25,
        scale: 1.15,
        rotation: -17,
        mirror: true,
        shade: 0.61,
        name: 'Old coloured icon',
        description: 'Keeps alpha',
      },
    ];
    project.assets = [
      { id: 'colored', name: 'Translucent colour', data: importedData },
    ];
    const legacy = serializeProject(project),
      before = JSON.parse(legacy);
    await open(legacy);
    expect(fixture.componentInstance.message()).toBeNull();
    expect(store.project.symbols).toEqual(project.symbols);
    const rec = recording();
    drawSymbols(rec.ctx, store.project.symbols, store.theme(), () => ({
      image: document.createElement('img'),
      width: 80,
      height: 40,
    }));
    fixture.componentInstance.save();
    expect(downloads).toHaveLength(1);
    const saved = await readBlob(downloads[0]);
    const payload = JSON.parse(saved);
    expect(payload.version).toBe(before.version);
    expect(payload.settings).toEqual(before.settings);
    expect(payload.symbols).toEqual(before.symbols);
    expect(Object.keys(payload).sort()).toEqual(Object.keys(before).sort());
    await open(saved);
    expect(fixture.componentInstance.message()).toBeNull();
    expect(serializeProject(store.project)).toBe(saved);
    assertInk(rec.paints);
  });

  it('TH1 actual Open rejects invalid themes kinds and symbol style fields without replacing project or history', async () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 80, y: 90 });
    store.placeSymbol({ x: 120, y: 130 });
    store.undo();
    const active = store.project,
      saved = serializeProject(active);
    const state = [
      store.canUndo(),
      store.canRedo(),
      store.documentRevision(),
      store.documentDirty(),
    ];
    expect(state.slice(0, 2)).toEqual([true, true]);
    for (const patch of [
      { theme: 'ink' },
      { kind: 'ink-tree' },
      { style: 'parchment' },
    ]) {
      const file = JSON.parse(saved);
      file.settings.theme = 'parchment';
      file.symbols = [{ kind: 'conifer', x: 120, y: 120, scale: 1 }];
      if ('theme' in patch) file.settings.theme = patch.theme;
      else Object.assign(file.symbols[0], patch);
      await open(JSON.stringify(file));
      const alert = fixture.nativeElement.querySelector('[role="alert"]');
      expect(alert).not.toBeNull();
      expect(alert.textContent).toMatch(
        'theme' in patch ? /theme/ : /symbols\[0\]/,
      );
      expect(store.project).toBe(active);
      expect(serializeProject(active)).toBe(saved);
      expect([
        store.canUndo(),
        store.canRedo(),
        store.documentRevision(),
        store.documentDirty(),
      ]).toEqual(state);
    }
    store.redo();
    expect(store.project.symbols).toHaveLength(2);
  });
});
