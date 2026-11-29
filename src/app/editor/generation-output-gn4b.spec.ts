import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { validateGenerationOptions } from '../map/generation-options';
import { createMapProject } from '../map/map-project';
import { drawPath } from '../map/path-render';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { SvgDocumentWriter } from '../map/svg-writer';
import { drawSymbols } from '../map/symbol-render';
import { compareSymbolDepth } from '../map/symbols';
import { EditorStore } from './editor-store';
import type { GenerationResult } from './generation-protocol';
import { MapCanvas } from './map-canvas/map-canvas';
import { PngEncoder } from './png-export';
import { SvgEncoder } from './svg-encoder';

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
      expect(
        callbacks.size,
        'destroyed fixture callbacks drain before globals are restored',
      ).toBe(0);
    },
  };
});

type Matrix = [number, number, number, number, number, number];
interface Paint {
  commands: (string | number)[][];
  color: string;
  width: number;
  dash: number[];
  alpha: number;
}
interface TextPaint {
  text: string;
  x: number;
  y: number;
}
interface Recording {
  ctx: CanvasRenderingContext2D;
  paints: Paint[];
  texts: TextPaint[];
}

function mapped(command: (string | number)[], m: Matrix): (string | number)[] {
  const output = [...command];
  const end = command[0] === 'A' ? 2 : command.length - 1;
  for (let i = 1; i <= end; i += 2) {
    const x = Number(command[i]),
      y = Number(command[i + 1]);
    output[i] = m[0] * x + m[2] * y + m[4];
    output[i + 1] = m[1] * x + m[3] * y + m[5];
  }
  if (command[0] === 'A')
    output[3] = Number(command[3]) * Math.hypot(m[0], m[1]);
  return output;
}

function recording(canvas: HTMLCanvasElement): Recording {
  const paints: Paint[] = [],
    texts: TextPaint[] = [];
  let commands: (string | number)[][] = [];
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  let state = { color: '', width: 1, dash: [] as number[], alpha: 1 };
  const stack: { matrix: Matrix; state: typeof state }[] = [];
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
  const append = (name: string, values: number[]) =>
    commands.push(mapped([name, ...values], matrix));
  const image = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const methods: Record<string, unknown> = {
    canvas,
    save: () =>
      stack.push({
        matrix: [...matrix],
        state: { ...state, dash: [...state.dash] },
      }),
    restore: () => {
      const previous = stack.pop();
      if (!previous) throw new Error('Unbalanced recording context');
      matrix = previous.matrix;
      state = previous.state;
    },
    beginPath: () => {
      commands = [];
    },
    moveTo: (...p: number[]) => append('M', p),
    lineTo: (...p: number[]) => append('L', p),
    bezierCurveTo: (...p: number[]) => append('C', p),
    quadraticCurveTo: (...p: number[]) => append('Q', p),
    arc: (...p: number[]) => append('A', p),
    closePath: () => commands.push(['Z']),
    rect: (x: number, y: number, w: number, h: number) => {
      for (const command of [
        ['M', x, y],
        ['L', x + w, y],
        ['L', x + w, y + h],
        ['L', x, y + h],
        ['Z'],
      ])
        commands.push(mapped(command, matrix));
    },
    stroke: () =>
      paints.push({
        commands: structuredClone(commands),
        color: state.color,
        width: state.width * Math.hypot(matrix[0], matrix[1]),
        dash: state.dash.map((n) => n * Math.hypot(matrix[0], matrix[1])),
        alpha: state.alpha,
      }),
    setLineDash: (dash: number[]) => {
      state.dash = [...dash];
    },
    getLineDash: () => [...state.dash],
    transform,
    setTransform: (...m: Matrix) => {
      matrix = m;
    },
    resetTransform: () => {
      matrix = [1, 0, 0, 1, 0, 0];
    },
    translate: (x: number, y: number) => transform(1, 0, 0, 1, x, y),
    scale: (x: number, y: number) => transform(x, 0, 0, y, 0, 0),
    rotate: (a: number) =>
      transform(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0),
    clearRect: () => {
      paints.length = 0;
      texts.length = 0;
    },
    putImageData: () => {
      paints.length = 0;
      texts.length = 0;
    },
    fillText: (text: string, x: number, y: number) => {
      const point = mapped(['M', x, y], matrix);
      texts.push({ text, x: Number(point[1]), y: Number(point[2]) });
    },
    measureText: (text: string) => ({
      width: text.length * 8,
      actualBoundingBoxLeft: text.length * 4,
      actualBoundingBoxRight: text.length * 4,
      actualBoundingBoxAscent: 8,
      actualBoundingBoxDescent: 8,
      alphabeticBaseline: 0,
    }),
    createImageData: image,
    getImageData: (_x: number, _y: number, w: number, h: number) => image(w, h),
    createPattern: () => null,
    createLinearGradient: () => ({ addColorStop: () => undefined }),
  };
  const ctx = new Proxy(methods, {
    get: (object, key) =>
      key === 'globalAlpha'
        ? state.alpha
        : key in object
          ? object[String(key)]
          : () => undefined,
    set: (object, key, value) => {
      if (key === 'strokeStyle') state.color = String(value);
      if (key === 'lineWidth') state.width = Number(value);
      if (key === 'globalAlpha') state.alpha = Number(value);
      object[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, paints, texts };
}

function same(actual: Paint, expected: Paint): boolean {
  return (
    actual.color === expected.color &&
    Math.abs(actual.width - expected.width) < 1e-5 &&
    Math.abs(actual.alpha - expected.alpha) < 1e-6 &&
    actual.dash.length === expected.dash.length &&
    actual.dash.every((v, i) => Math.abs(v - expected.dash[i]) < 1e-5) &&
    actual.commands.length === expected.commands.length &&
    actual.commands.every(
      (c, i) =>
        c.length === expected.commands[i].length &&
        c.every((v, j) => {
          const wanted = expected.commands[i][j];
          return typeof v === 'number' && typeof wanted === 'number'
            ? Math.abs(v - wanted) < 1e-5
            : v === wanted;
        }),
    )
  );
}

function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('SVG read failed'));
    reader.readAsText(blob);
  });
}

function signature(element: Element): string {
  return [
    'd',
    'transform',
    'fill',
    'stroke',
    'stroke-width',
    'stroke-dasharray',
    'stroke-linecap',
  ]
    .map((name) => `${name}=${element.getAttribute(name) ?? ''}`)
    .join(';');
}

function generated(dimensions = { width: 512, height: 512 }) {
  const p = createMapProject(dimensions);
  p.terrain.fill(TerrainCode.Land);
  p.biome.fill(BiomeCode.Grass);
  return {
    columns: p.columns,
    rows: p.rows,
    terrain: p.terrain,
    biome: p.biome,
    symbols: [
      { kind: 'star-circle' as const, x: 66, y: 258, scale: 1.6 },
      { kind: 'big-dot' as const, x: 450, y: 194, scale: 1 },
      { kind: 'big-dot' as const, x: 450, y: 322, scale: 1 },
      { kind: 'dot' as const, x: 418, y: 386, scale: 0.75 },
    ],
    settlementCount: 4,
    paths: [
      {
        kind: 'road' as const,
        geometry: 'linear' as const,
        width: 3,
        points: [
          { x: 66, y: 258 },
          { x: 162, y: 242 },
          { x: 258, y: 258 },
        ],
      },
      {
        kind: 'road' as const,
        geometry: 'linear' as const,
        width: 3,
        points: [
          { x: 258, y: 258 },
          { x: 354, y: 210 },
          { x: 450, y: 194 },
        ],
      },
      {
        kind: 'road' as const,
        geometry: 'linear' as const,
        width: 3,
        points: [
          { x: 258, y: 258 },
          { x: 354, y: 306 },
          { x: 450, y: 322 },
        ],
      },
      {
        kind: 'road' as const,
        geometry: 'linear' as const,
        width: 2,
        lineStyle: 'dashed' as const,
        points: [
          { x: 418, y: 386 },
          { x: 450, y: 322 },
        ],
      },
    ],
    labels: ['Aelwick', 'Dunmere', 'Thalwyn', 'Oakfen'].map((text, i) => ({
      text,
      x: [80, 450, 450, 418][i],
      y: [322, 150, 366, 426][i],
      size: 14,
      font: 'serif' as const,
      bold: false,
      italic: false,
      color: 'ink' as const,
      halo: true,
      letterSpacing: 0,
    })),
    roadLinks: [
      {
        fromSettlement: 0,
        toSettlement: 1,
        mode: 'main',
        legs: [
          { pathIndex: 0, startVertex: 0, endVertex: 2 },
          { pathIndex: 1, startVertex: 0, endVertex: 2 },
        ],
      },
      {
        fromSettlement: 0,
        toSettlement: 2,
        mode: 'main',
        legs: [
          { pathIndex: 0, startVertex: 0, endVertex: 2 },
          { pathIndex: 2, startVertex: 0, endVertex: 2 },
        ],
      },
      {
        fromSettlement: 3,
        toSettlement: 2,
        mode: 'track',
        legs: [{ pathIndex: 3, startVertex: 0, endVertex: 1 }],
      },
    ],
  };
}

describe('GN4b shared document lifecycle and rendering', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let traces: Map<HTMLCanvasElement, Recording>;
  let encoded: HTMLCanvasElement[];
  beforeEach(() => {
    traces = new Map();
    encoded = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        if (!traces.has(this)) traces.set(this, recording(this));
        return traces.get(this)!.ctx;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        encoded.push(this);
        callback(new Blob(['recorded PNG'], { type: 'image/png' }));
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
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
  });
  afterEach(() => {
    fixture?.destroy();
    fixture = undefined;
    TestBed.resetTestingModule();
    frames.drain();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  it('GN4b shared roads and names undo resize edit and round trip with one matching trunk in mounted Canvas PNG and SVG', async () => {
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    const store = TestBed.inject(EditorStore);
    const size = { width: 512, height: 512 };
    const valid = validateGenerationOptions({
      seed: 42,
      generator: 'world',
      style: 'pangaea',
      landAmount: 0.7,
      decorate: false,
      rivers: 'none',
      roads: 'all',
      settlementStyle: 'markers',
    });
    if (!valid.ok) throw new Error(valid.reason);
    let output = generated();
    store.setGenerationClient({
      generate: async () => output as GenerationResult,
      dispose: () => undefined,
    });
    try {
      store.loadProject(createMapProject(size));
      const before = serializeProject(store.project);
      expect(await store.generateMapFromDialog(valid.options, false)).toBe(
        'applied',
      );
      const after = serializeProject(store.project);
      expect(store.project.paths).toEqual(output.paths);
      expect(store.project.labels).toEqual(output.labels);
      store.undo();
      expect(serializeProject(store.project)).toBe(before);
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect(serializeProject(store.project)).toBe(after);
      const larger = { width: 768, height: 512 };
      output = generated(larger);
      expect(
        await store.generateMapFromDialog(valid.options, true, larger),
      ).toBe('applied');
      expect(store.project.width).toBe(larger.width);
      expect(store.project.paths).toEqual(output.paths);
      expect(store.project.labels).toEqual(output.labels);
      expect(store.canUndo()).toBe(false);
      store.selectTool('select-symbol');
      store.selectSymbolAt(store.project.symbols[0]);
      store.endSymbolDrag();
      expect(store.setSelectedSymbolShade(0.6)).toBe(true);
      expect(
        store.project.symbols[store.selectedSymbolIndex()].shade,
      ).toBeCloseTo(0.6, 6);
      store.selectTool('select-path');
      store.selectPathAt(store.project.paths[0].points[1]);
      store.endPathDrag();
      store.setPathColor('#3a4b5c');
      expect(store.project.paths[store.selectedPathIndex()].color).toBe(
        '#3a4b5c',
      );
      store.selectTool('select-label');
      store.selectLabelAt(store.project.labels[0]);
      store.endLabelDrag();
      store.setLabelText('Edited Aelwick');
      expect(store.project.labels[store.selectedLabelIndex()].text).toBe(
        'Edited Aelwick',
      );
      const saved = serializeProject(store.project);
      const parsed = parseProjectFile(saved);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) throw new Error(parsed.error);
      expect(serializeProject(parsed.project)).toBe(saved);
      expect(
        JSON.stringify(JSON.parse(saved)),
        'no transient junction identity is saved',
      ).not.toContain('roadLinks');
      const legacy = createMapProject(size);
      legacy.paths.push({
        kind: 'road',
        width: 2,
        points: [
          { x: 18, y: 18 },
          { x: 42, y: 18 },
        ],
      });
      expect(parseProjectFile(serializeProject(legacy)).ok).toBe(true);
      store.loadProject(parsed.project);
      store.selectTool('land');
      fixture = TestBed.createComponent(MapCanvas);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      frames.drain();
      expect(fixture.componentInstance.unsupported()).toBe(false);
      const view = store.view();
      const surfaces = [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll('canvas'),
      ];
      expect(surfaces.length).toBeGreaterThan(0);
      const live = surfaces.map((canvas) => {
        const trace = traces.get(canvas);
        expect(trace).toBeDefined();
        const ratio = canvas.width / parseFloat(canvas.style.width);
        expect(ratio).toBeGreaterThan(0);
        const factor = ratio * view.scale;
        const inverse: Matrix = [
          1 / factor,
          0,
          0,
          1 / factor,
          -view.x / view.scale,
          -view.y / view.scale,
        ];
        return {
          paints: trace!.paints.map((paint) => ({
            ...paint,
            commands: paint.commands.map((c) => mapped(c, inverse)),
            width: paint.width / factor,
            dash: paint.dash.map((v) => v / factor),
          })),
          texts: trace!.texts.map((p) => ({
            ...p,
            x: (p.x / ratio - view.x) / view.scale,
            y: (p.y / ratio - view.y) / view.scale,
          })),
        };
      });
      await TestBed.inject(PngEncoder).encode(store.project);
      const png = traces.get(encoded.at(-1)!);
      expect(png).toBeDefined();
      for (const path of store.project.paths) {
        const reference = recording(document.createElement('canvas'));
        drawPath(reference.ctx, path);
        expect(reference.paints.length).toBeGreaterThan(0);
        for (const paint of reference.paints) {
          expect(
            live.flatMap((t) => t.paints).filter((p) => same(p, paint)),
            'live map paints each saved road range once',
          ).toHaveLength(1);
          expect(
            png!.paints.filter((p) => same(p, paint)),
            'PNG paints each shared range once',
          ).toHaveLength(1);
        }
      }
      const svg = new DOMParser().parseFromString(
        await blobText(await TestBed.inject(SvgEncoder).encode(store.project)),
        'image/svg+xml',
      );
      expect(svg.querySelector('parsererror')).toBeNull();
      const actual = [...svg.querySelectorAll('path')].map(signature);
      const sortedSymbols = [...store.project.symbols].sort(compareSymbolDepth);
      const symbolReference = recording(document.createElement('canvas'));
      drawSymbols(symbolReference.ctx, sortedSymbols);
      expect(symbolReference.paints.length).toBeGreaterThan(0);
      for (const paint of symbolReference.paints) {
        expect(live.flatMap((t) => t.paints).some((p) => same(p, paint))).toBe(
          true,
        );
        expect(png!.paints.some((p) => same(p, paint))).toBe(true);
      }
      const symbolWriter = new SvgDocumentWriter(
        larger.width,
        larger.height,
        'Symbols',
      );
      drawSymbols(
        new SvgRecordingContext(
          symbolWriter,
          () => null,
          () => null,
        ),
        sortedSymbols,
      );
      const symbolSvg = new DOMParser().parseFromString(
        symbolWriter.finish().join(''),
        'image/svg+xml',
      );
      const symbolPaths = [...symbolSvg.querySelectorAll('path')];
      expect(symbolPaths.length).toBeGreaterThan(0);
      for (const p of symbolPaths) expect(actual).toContain(signature(p));
      for (const path of store.project.paths) {
        const writer = new SvgDocumentWriter(
          larger.width,
          larger.height,
          'Road reference',
        );
        drawPath(
          new SvgRecordingContext(
            writer,
            () => null,
            () => null,
          ),
          path,
        );
        const reference = new DOMParser().parseFromString(
          writer.finish().join(''),
          'image/svg+xml',
        );
        const paths = [...reference.querySelectorAll('path')];
        expect(paths.length).toBeGreaterThan(0);
        for (const p of paths)
          expect(
            actual.filter((s) => s === signature(p)),
            'SVG emits each shared range only once',
          ).toHaveLength(1);
      }
      for (const label of store.project.labels) {
        for (const texts of [live.flatMap((t) => t.texts), png!.texts]) {
          const painted = texts.find((p) => p.text === label.text);
          expect(painted).toBeDefined();
          expect(painted!.x).toBeCloseTo(label.x, 6);
          expect(painted!.y).toBeCloseTo(label.y, 6);
        }
        const text = [...svg.querySelectorAll('text')].find(
          (p) => p.textContent === label.text,
        );
        expect(text).toBeDefined();
        expect(Number(text!.getAttribute('x'))).toBeCloseTo(label.x, 4);
        expect(Number(text!.getAttribute('y'))).toBeCloseTo(label.y, 4);
      }
    } finally {
      store.setGenerationClient(null);
    }
  }, 120000);
});
