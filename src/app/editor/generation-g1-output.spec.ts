import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../map/map-project';
import { symbolThumbnail } from '../map/symbol-render';
import {
  SYMBOL_DESIGN_SIZE,
  symbolEntry,
  type PlacedSymbol,
} from '../map/symbols';
import { EditorStore } from './editor-store';
import { MapCanvas } from './map-canvas/map-canvas';
import { PngEncoder } from './png-export';
import { SvgEncoder } from './svg-encoder';

type G1Matrix = [number, number, number, number, number, number];
interface G1Paint {
  path: (string | number)[];
  mode: 'fill' | 'stroke';
  color: string;
  width: number;
}
const identity = (): G1Matrix => [1, 0, 0, 1, 0, 0];

function multiply(a: G1Matrix, b: G1Matrix): G1Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function world(
  path: readonly (string | number)[],
  matrix: G1Matrix,
): (string | number)[] {
  const out: (string | number)[] = [];
  for (let i = 0; i < path.length;) {
    const token = path[i++];
    if (typeof token === 'string') out.push(token);
    else {
      const y = Number(path[i++]);
      out.push(
        matrix[0] * token + matrix[2] * y + matrix[4],
        matrix[1] * token + matrix[3] * y + matrix[5],
      );
    }
  }
  return out;
}

function recording(canvas?: HTMLCanvasElement) {
  const paints: G1Paint[] = [];
  let matrix = identity();
  let path: (string | number)[] = [];
  let state: Record<string, unknown> = {
    canvas,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
  };
  const stack: { matrix: G1Matrix; state: Record<string, unknown> }[] = [];
  const append = (command: string, coordinates: number[]) =>
    path.push(...world([command, ...coordinates], matrix));
  const paint = (mode: 'fill' | 'stroke') =>
    paints.push({
      path: path.slice(),
      mode,
      color: String(state[mode === 'fill' ? 'fillStyle' : 'strokeStyle']),
      width:
        mode === 'fill'
          ? 0
          : Number(state['lineWidth']) * Math.hypot(matrix[0], matrix[1]),
    });
  const buffer = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const methods: Record<string, (...args: number[]) => unknown> = {
    save: () => stack.push({ matrix: [...matrix], state: { ...state } }),
    restore: () => {
      const prior = stack.pop();
      if (!prior) throw new Error('Unbalanced G1 drawing context');
      matrix = prior.matrix;
      state = prior.state;
    },
    translate: (x, y) => {
      matrix = multiply(matrix, [1, 0, 0, 1, x, y]);
    },
    scale: (x, y) => {
      matrix = multiply(matrix, [x, 0, 0, y, 0, 0]);
    },
    rotate: (angle) => {
      matrix = multiply(matrix, [
        Math.cos(angle),
        Math.sin(angle),
        -Math.sin(angle),
        Math.cos(angle),
        0,
        0,
      ]);
    },
    transform: (...values) => {
      matrix = multiply(matrix, values as G1Matrix);
    },
    setTransform: (...values) => {
      matrix = values as G1Matrix;
    },
    resetTransform: () => {
      matrix = identity();
    },
    beginPath: () => {
      path = [];
    },
    moveTo: (...values) => append('M', values),
    lineTo: (...values) => append('L', values),
    quadraticCurveTo: (...values) => append('Q', values),
    bezierCurveTo: (...values) => append('C', values),
    closePath: () => append('Z', []),
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
    createImageData: buffer,
    getImageData: (_x, _y, width, height) => buffer(width, height),
  };
  const ctx = new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key in state) return state[String(key)];
        if (key === 'measureText') return () => ({ width: 8 });
        if (key === 'getLineDash') return () => [];
        if (key === 'createPattern') return () => ({});
        return methods[String(key)] ?? (() => undefined);
      },
      set: (_target, key, value) => {
        state[String(key)] = value;
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return { ctx, paints };
}

function expected(symbols: readonly PlacedSymbol[]): G1Paint[] {
  return [...symbols]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .flatMap((symbol) => {
      const entry = symbolEntry(symbol.kind);
      if (!entry) throw new Error(`Unknown expected artwork ${symbol.kind}`);
      const half = (SYMBOL_DESIGN_SIZE / 2) * symbol.scale;
      const matrix: G1Matrix = [
        symbol.scale,
        0,
        0,
        symbol.scale,
        symbol.x - half,
        symbol.y - half,
      ];
      const thumbnail = symbolThumbnail(entry);
      return entry.art.flatMap((shape, index): G1Paint[] => {
        const path = world(shape.path.flat(), matrix);
        return [
          ...(shape.fill === null
            ? []
            : [{ path, mode: 'fill' as const, color: shape.fill, width: 0 }]),
          ...(shape.stroke === null
            ? []
            : [
                {
                  path,
                  mode: 'stroke' as const,
                  color: shape.stroke,
                  width: thumbnail[index].width * symbol.scale,
                },
              ]),
        ];
      });
    });
}

function compare(
  actual: readonly G1Paint[],
  wanted: readonly G1Paint[],
  tolerance: number,
): void {
  expect(wanted.length).toBeGreaterThan(0);
  expect(actual).toHaveLength(wanted.length);
  actual.forEach((paint, i) => {
    expect([paint.mode, paint.color]).toEqual([
      wanted[i].mode,
      wanted[i].color,
    ]);
    expect(Math.abs(paint.width - wanted[i].width)).toBeLessThanOrEqual(
      tolerance,
    );
    expect(paint.path).toHaveLength(wanted[i].path.length);
    paint.path.forEach((value, j) => {
      const target = wanted[i].path[j];
      if (typeof value === 'number' && typeof target === 'number') {
        expect(Math.abs(value - target)).toBeLessThanOrEqual(tolerance);
      } else expect(value).toBe(target);
    });
  });
}

function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read G1 SVG'));
    reader.readAsText(blob);
  });
}

function svgPaints(text: string): G1Paint[] {
  const document = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(document.documentElement.localName).toBe('svg');
  return Array.from(document.querySelectorAll('path'))
    .filter((p) => !p.closest('defs'))
    .flatMap((p): G1Paint[] => {
      const tokens =
        (p.getAttribute('d') ?? '').match(
          /[MLQCZ]|[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi,
        ) ?? [];
      const path = tokens.map((token) =>
        /^[MLQCZ]$/i.test(token) ? token.toUpperCase() : Number(token),
      );
      const transform = p.getAttribute('transform');
      let matrix = identity();
      if (transform) {
        expect(transform).toMatch(/^matrix\(/);
        const values = transform
          .match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)
          ?.map(Number);
        expect(values).toHaveLength(6);
        matrix = values as G1Matrix;
      }
      const geometry = world(path, matrix);
      const fill = p.getAttribute('fill');
      const stroke = p.getAttribute('stroke');
      return [
        ...(fill && fill !== 'none'
          ? [{ path: geometry, mode: 'fill' as const, color: fill, width: 0 }]
          : []),
        ...(stroke && stroke !== 'none'
          ? [
              {
                path: geometry,
                mode: 'stroke' as const,
                color: stroke,
                width:
                  Number(p.getAttribute('stroke-width')) *
                  Math.hypot(matrix[0], matrix[1]),
              },
            ]
          : []),
      ];
    });
}

describe('G1 generated artwork output contract', () => {
  let fixture: ComponentFixture<MapCanvas>;
  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('G1 generated Land and Sea records keep artwork position scale and depth in the canvas layer PNG and SVG', async () => {
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    const store = TestBed.inject(EditorStore);
    fixture = TestBed.createComponent(MapCanvas);
    fixture.detectChanges();
    await fixture.whenStable();
    const records = new Map<HTMLCanvasElement, ReturnType<typeof recording>>();
    getContext.mockImplementation(function (this: HTMLCanvasElement) {
      let record = records.get(this);
      if (!record) {
        record = recording(this);
        records.set(this, record);
      }
      return record.ctx;
    });
    let png: ReturnType<typeof recording> | undefined;
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        png = records.get(this);
        callback(
          new Blob(['G1 paint recording, not raster pixels'], {
            type: 'image/png',
          }),
        );
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
    const project = createMapProject({ width: 193, height: 145 });
    const symbols: PlacedSymbol[] = [
      { kind: 'sailing-ship', x: 98, y: 74, scale: 0.65 },
      { kind: 'snowy-peak', x: 50, y: 74, scale: 1.1 },
    ];
    store.loadProject(project);
    store.setGenerationClient({
      generate: async () => ({
        columns: project.columns,
        rows: project.rows,
        terrain: project.terrain.slice(),
        biome: project.biome.slice(),
        symbols,
      }),
      dispose: () => undefined,
    });
    expect(
      await store.generateMapFromDialog({ seed: 42, decorate: true }, false),
    ).toBe('applied');
    expect(store.project.symbols).toEqual(symbols);
    const wanted = expected(symbols);
    const [ship, peak] = symbols;
    expect(peak.x + (SYMBOL_DESIGN_SIZE * peak.scale) / 2).toBeGreaterThan(
      ship.x - (SYMBOL_DESIGN_SIZE * ship.scale) / 2,
    );
    const live = recording();
    (
      fixture.componentInstance as unknown as {
        drawSymbolLayer(context: CanvasRenderingContext2D): void;
      }
    ).drawSymbolLayer(live.ctx);
    compare(live.paints, wanted, 0.00001);
    await TestBed.inject(PngEncoder).encode(
      store.project,
      undefined,
      undefined,
      { format: 'png', scale: 1 },
    );
    expect(png).toBeDefined();
    compare(png!.paints.slice(-wanted.length), wanted, 0.00001);
    const svg = svgPaints(
      await blobText(await TestBed.inject(SvgEncoder).encode(store.project)),
    );
    compare(svg.slice(-wanted.length), wanted, 0.15);
    expect(store.project.symbols).toEqual(symbols);
  });
});
