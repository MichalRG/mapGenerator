import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { createMapProject } from '../map/map-project';
import { INK } from '../map/symbol-art';
import { drawSymbol, drawSymbols } from '../map/symbol-render';
import {
  SYMBOL_DESIGN_SIZE,
  isSymbolKind,
  symbolEntry,
  type PlacedSymbol,
} from '../map/symbols';
import { MAP_THEMES, type MapTheme } from '../map/themes';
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
        for (const [id, callback] of [...callbacks])
          if (callbacks.delete(id)) callback(0);
      expect(callbacks.size, 'S6 frame queue including teardown drains').toBe(
        0,
      );
    },
  };
});

type Matrix = [number, number, number, number, number, number];
interface SettlementPaint {
  sepia?: boolean;
  path: (string | number)[];
  mode: string;
  color: string;
  width: number;
  alpha: number;
}
const kinds = [
  'walled-town',
  'castle-town',
  'cathedral-city',
  'market-town',
  'manor',
  'harbour-town',
];
const identity = (): Matrix => [1, 0, 0, 1, 0, 0];

function world(
  path: readonly (string | number)[],
  matrix: Matrix,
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

function recording(canvas: HTMLCanvasElement) {
  const paints: SettlementPaint[] = [];
  let path: (string | number)[] = [];
  let matrix = identity();
  let state: Record<string, unknown> = {
    canvas,
    globalAlpha: 1,
    lineWidth: 1,
    fillStyle: '#000000',
    strokeStyle: '#000000',
  };
  const stack: { matrix: Matrix; state: Record<string, unknown> }[] = [];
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
  const append = (command: string, values: number[]) =>
    path.push(...world([command, ...values], matrix));
  const paint = (mode: 'fill' | 'stroke') =>
    paints.push({
      path: path.slice(),
      mode,
      color: String(state[`${mode}Style`]),
      width:
        mode === 'fill'
          ? 0
          : Number(state['lineWidth']) * Math.hypot(matrix[0], matrix[1]),
      alpha: Number(state['globalAlpha']),
    });
  const buffer = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const methods: Record<string, unknown> = {
    save: () => stack.push({ matrix: [...matrix], state: { ...state } }),
    restore: () => {
      const previous = stack.pop();
      if (!previous) throw new Error('Unbalanced settlement recording context');
      matrix = previous.matrix;
      state = previous.state;
    },
    transform,
    setTransform: (...values: Matrix) => {
      matrix = values;
    },
    resetTransform: () => {
      matrix = identity();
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
      path = [];
    },
    moveTo: (...values: number[]) => append('M', values),
    lineTo: (...values: number[]) => append('L', values),
    quadraticCurveTo: (...values: number[]) => append('Q', values),
    bezierCurveTo: (...values: number[]) => append('C', values),
    closePath: () => append('Z', []),
    rect: (x: number, y: number, w: number, h: number) => {
      append('M', [x, y]);
      append('L', [x + w, y]);
      append('L', [x + w, y + h]);
      append('L', [x, y + h]);
      append('Z', []);
    },
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
    clearRect: () => {
      paints.length = 0;
    },
    // The exported background replaces the previous tile; it does not blend over its vectors.
    putImageData: () => {
      paints.length = 0;
    },
    drawImage: () => undefined,
    fillRect: () => undefined,
    strokeRect: () => undefined,
    createImageData: buffer,
    getImageData: (_x: number, _y: number, width: number, height: number) =>
      buffer(width, height),
    measureText: () => ({ width: 8 }),
    createPattern: () => null,
    getLineDash: () => [],
    setLineDash: () => undefined,
    clip: () => undefined,
  };
  const ctx = new Proxy(
    {},
    {
      get: (_target, key) =>
        key in state ? state[String(key)] : methods[String(key)],
      set: (_target, key, value) => {
        state[String(key)] = value;
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, paints: () => paints.slice() };
}

function settlement(kind: string, x: number, y: number): PlacedSymbol {
  expect(isSymbolKind(kind), `registered output settlement ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing output settlement ${kind}`);
  return { kind, x, y, scale: 1.35, rotation: 37, mirror: true };
}
function rgb(color: string): number[] {
  if (/^#[0-9a-f]{6}$/i.test(color))
    return [1, 3, 5].map((start) =>
      parseInt(color.slice(start, start + 2), 16),
    );
  const parts = /^rgb\(([^)]+)\)$/
    .exec(color)?.[1]
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  if (
    !parts ||
    parts.length !== 3 ||
    parts.some((value) => !Number.isFinite(value))
  )
    throw new Error(`Unsupported S6 paint ${color}`);
  return parts;
}
function themed(color: string, theme: MapTheme): number[] {
  if (color.toLowerCase() === INK)
    return rgb(
      theme === 'parchment'
        ? '#3b2a1a'
        : theme === 'monochrome'
          ? '#000000'
          : INK,
    );
  const channels = rgb(color);
  if (theme !== 'monochrome') return channels;
  const grey = Math.round(
    channels[0] * 0.299 + channels[1] * 0.587 + channels[2] * 0.114,
  );
  return [grey, grey, grey];
}
function expected(
  symbols: readonly PlacedSymbol[],
  theme: MapTheme,
  scale = 1,
  origin = { x: 0, y: 0 },
): SettlementPaint[] {
  return symbols.flatMap((symbol) => {
    const angle = ((symbol.rotation ?? 0) * Math.PI) / 180;
    const s = symbol.scale * scale;
    const a = Math.cos(angle) * s * (symbol.mirror ? -1 : 1);
    const b = Math.sin(angle) * s * (symbol.mirror ? -1 : 1);
    const c = -Math.sin(angle) * s,
      d = Math.cos(angle) * s;
    const half = SYMBOL_DESIGN_SIZE / 2;
    const matrix: Matrix = [
      a,
      b,
      c,
      d,
      symbol.x * scale - origin.x - half * (a + c),
      symbol.y * scale - origin.y - half * (b + d),
    ];
    return symbolEntry(symbol.kind)!.art.flatMap((shape) =>
      (['fill', 'stroke'] as const).flatMap((mode) => {
        if (shape[mode] === null) return [];
        const shade = mode === 'fill' ? (symbol.shade ?? 0) : 0;
        const channels = themed(shape[mode]!, theme).map((value) =>
          shade < 0
            ? value * (1 + 0.28 * shade)
            : value + (255 - value) * 0.28 * shade,
        );
        return [
          {
            path: world(shape.path.flat(), matrix),
            sepia: theme === 'parchment',
            mode,
            color: `rgb(${channels.join(', ')})`,
            width: mode === 'fill' ? 0 : (shape.width ?? 2) * s,
            alpha: shape.opacity ?? 1,
          },
        ];
      }),
    );
  });
}
function same(actual: SettlementPaint[], wanted: SettlementPaint[]): void {
  expect(actual).toHaveLength(wanted.length);
  if (wanted.some((paint) => paint.sepia))
    expect(actual.some((paint) => rgb(paint.color)[0] > rgb(paint.color)[2]), 'parchment includes warm brown ink').toBe(true);
  actual.forEach((paint, i) => {
    const target = wanted[i];
    expect(paint.mode).toBe(target.mode);
    if (target.sepia) {
      const [r, g, b] = rgb(paint.color);
      expect(r).toBeGreaterThanOrEqual(g);
      expect(g).toBeGreaterThanOrEqual(b);
      expect(r - g).toBeLessThanOrEqual(2 * (g - b) + 12);
      if (Math.max(...rgb(target.color)) < 96) expect(r).toBeLessThan(128);
    } else rgb(paint.color).forEach((value, channel) =>
      expect(value).toBeCloseTo(rgb(target.color)[channel], 2),
    );
    expect(paint.alpha).toBeCloseTo(target.alpha, 3);
    expect(paint.width).toBeCloseTo(target.width, 2);
    expect(paint.path).toHaveLength(target.path.length);
    paint.path.forEach((token, j) => {
      const value = target.path[j];
      if (typeof token === 'number' && typeof value === 'number')
        expect(Math.abs(token - value)).toBeLessThan(0.15);
      else expect(token).toBe(value);
    });
  });
}
function svgPaints(text: string): SettlementPaint[] {
  const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(xml.documentElement.localName).toBe('svg');
  expect(xml.querySelector('parsererror')).toBeNull();
  expect(
    xml.querySelector('path:not(defs path)'),
    'SVG contains observable vector artwork',
  ).not.toBeNull();
  return Array.from(xml.querySelectorAll('path'))
    .filter((element) => !element.closest('defs'))
    .flatMap((element) => {
      const tokens =
        (element.getAttribute('d') ?? '').match(
          /[MLQCZ]|[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi,
        ) ?? [];
      const matrix = element
        .getAttribute('transform')
        ?.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)
        ?.map(Number) as Matrix | undefined;
      const m = matrix ?? identity();
      const path = world(
        tokens.map((token) =>
          /^[MLQCZ]$/i.test(token) ? token.toUpperCase() : Number(token),
        ),
        m,
      );
      return ['fill', 'stroke'].flatMap((mode) => {
        const color = element.getAttribute(mode);
        return !color || color === 'none'
          ? []
          : [
              {
                path,
                mode,
                color,
                width:
                  mode === 'fill'
                    ? 0
                    : Number(element.getAttribute('stroke-width')) *
                      Math.hypot(m[0], m[1]),
                alpha:
                  Number(element.getAttribute('opacity') ?? 1) *
                  Number(element.getAttribute(`${mode}-opacity`) ?? 1),
              },
            ];
      });
    });
}
function text(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read S6 SVG'));
    reader.readAsText(blob);
  });
}

afterAll(() => vi.unstubAllGlobals());

describe('S6 themed vector output and pictorial depth', () => {
  it('S6 neutral and signed shade retain themed architectural fills while preserving ink and path geometry', () => {
    for (const kind of ['town', ...kinds]) {
      const base = settlement(kind, 128, 128);
      const rawFills = symbolEntry(kind)!.art.flatMap((shape) =>
        shape.fill ? [rgb(shape.fill)] : [],
      );
      expect(
        rawFills.some(([r, g, b]) => r > g * 1.3 && r > b * 1.3),
        `${kind} has red roofs`,
      ).toBe(true);
      for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
        const neutral = recording(document.createElement('canvas'));
        drawSymbol(neutral.ctx, base, theme);
        same(neutral.paints(), expected([base], theme));
        const zero = recording(document.createElement('canvas'));
        drawSymbol(zero.ctx, { ...base, shade: 0 }, theme);
        expect(zero.paints()).toEqual(neutral.paints());
        for (const shade of [-1, -0.37123456789, 0.6123456789, 1]) {
          const rec = recording(document.createElement('canvas'));
          drawSymbol(rec.ctx, { ...base, shade }, theme);
          same(rec.paints(), expected([{ ...base, shade }], theme));
          if (theme === 'parchment') {
            const shaded = neutral.paints().map((paint) => ({
              ...paint,
              color: paint.mode === 'fill' ? `rgb(${rgb(paint.color).map((value) =>
                shade < 0 ? value * (1 + 0.28 * shade) : value + (255 - value) * 0.28 * shade).join(', ')})` : paint.color,
            }));
            same(rec.paints(), shaded);
          }
          expect(
            rec.paints().map(({ color: _color, ...paint }) => paint),
          ).toEqual(
            neutral.paints().map(({ color: _color, ...paint }) => paint),
          );
          expect(
            rec.paints().filter((paint) => paint.mode === 'stroke'),
          ).toEqual(
            neutral.paints().filter((paint) => paint.mode === 'stroke'),
          );
        }
      }
    }
  });
});

describe('S6 mounted canvas PNG tiles and SVG', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let records: Map<HTMLCanvasElement, ReturnType<typeof recording>>;
  let encoded: HTMLCanvasElement[];
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    frames.drain();
  }
  beforeEach(async () => {
    records = new Map();
    encoded = [];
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
          new Blob(['S6 recording contract, not pixels'], {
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
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    fixture = TestBed.createComponent(MapCanvas);
    await settle();
    expect(fixture.componentInstance.unsupported()).toBe(false);
  });
  afterEach(() => {
    fixture.destroy();
    frames.drain();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('S6 live canvas PNG adjacent tiles and vector SVG agree on shade transforms depth offsets and Symbols visibility', async () => {
    const seam = EXPORT_TILE_SIZES[0];
    // A legacy fixture exposes recorder/encoder errors even before the S6 IDs exist.
    for (const specimen of [
      ['city', 'village', 'camp', 'port', 'hamlet', 'town'],
      kinds,
    ]) {
      for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
        const project = createMapProject({
          width: seam + SYMBOL_DESIGN_SIZE * 2,
          height: SYMBOL_DESIGN_SIZE * 4,
        });
        project.settings.theme = theme;
        project.symbols = specimen.map((kind, i) => ({
          ...settlement(kind, seam, 124 - i * 4),
          shade: i === 0 ? 0 : i % 2 ? -0.37 : 0.61,
        }));
        project.symbols.push({ kind: 'castle', x: seam - 1, y: 116, scale: 1 });
        project.symbols.push(
          settlement(specimen[0], seam, 116),
          settlement(specimen[1], seam, 116),
        );
        const saved = project.symbols.map((symbol) => ({ ...symbol }));
        // Hand-selected y/x/tie order, independent of compareSymbolDepth.
        const ordered = [5, 4, 3, 6, 2, 7, 8, 1, 0].map(
          (index) => saved[index],
        );
        const xs = expected([saved[0]], theme).flatMap((paint) =>
          paint.path
            .filter((value): value is number => typeof value === 'number')
            .filter((_value, index) => index % 2 === 0),
        );
        expect(
          Math.min(...xs),
          'fixture artwork crosses the real tile join',
        ).toBeLessThan(seam);
        expect(Math.max(...xs)).toBeGreaterThan(seam);
        store.loadProject(project);
        await settle();
        let backgroundImages: (string | null)[][] | undefined;
        for (const hidden of [false, true, false]) {
          store.setLayerVisible('symbols', !hidden);
          await settle();
          const displayed = Array.from(
            fixture.nativeElement.querySelectorAll('.konvajs-content canvas'),
          ) as HTMLCanvasElement[];
          expect(displayed.length).toBeGreaterThan(0);
          const view = store.view();
          const live = displayed.flatMap((canvas) => {
            expect(
              records.has(canvas),
              'mounted canvas has a recording context',
            ).toBe(true);
            const ratio = canvas.width / parseFloat(canvas.style.width);
            expect(ratio).toBeGreaterThan(0);
            return records
              .get(canvas)!
              .paints()
              .map((paint) => ({
                ...paint,
                path: world(paint.path, [1 / ratio, 0, 0, 1 / ratio, 0, 0]),
                width: paint.width / ratio,
              }));
          });
          same(
            live,
            hidden
              ? []
              : expected(ordered, theme, view.scale, {
                  x: -view.x,
                  y: -view.y,
                }),
          );
          await TestBed.inject(PngEncoder).encode(
            project,
            undefined,
            undefined,
            { format: 'png', scale: 1 },
          );
          same(
            records.get(encoded.at(-1)!)!.paints(),
            hidden ? [] : expected(ordered, theme),
          );
          const png = records.get(encoded.at(-1)!)!.paints();
          same(live.map((paint) => ({
            ...paint, path: world(paint.path, [1 / view.scale, 0, 0, 1 / view.scale, -view.x / view.scale, -view.y / view.scale]),
            width: paint.width / view.scale,
          })), png);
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
              same(
                records.get(encoded.at(-1)!)!.paints(),
                hidden ? [] : expected(ordered, theme, 1, tile),
              );
              same(records.get(encoded.at(-1)!)!.paints().map((paint) => ({
                ...paint, path: world(paint.path, [1, 0, 0, 1, tile.x, tile.y]),
              })), png);
            }
          } finally {
            job.release();
          }
          const svg = await text(
            await TestBed.inject(SvgEncoder).encode(project),
          );
          const xml = new DOMParser().parseFromString(svg, 'image/svg+xml');
          expect(xml.documentElement.localName).toBe('svg');
          // Terrain and paper are embedded rasters; Symbols visibility must not change those images.
          const images = Array.from(xml.querySelectorAll('image')).map(
            (image) => [
              image.getAttribute('href') ?? image.getAttribute('xlink:href'),
              image.getAttribute('width'),
              image.getAttribute('height'),
            ],
          );
          expect(
            images.length,
            'SVG still contains the map raster',
          ).toBeGreaterThan(0);
          if (backgroundImages) expect(images).toEqual(backgroundImages);
          else backgroundImages = images;
          if (hidden) {
            expect(
              Array.from(xml.querySelectorAll('path')).filter(
                (element) => !element.closest('defs'),
              ),
            ).toEqual([]);
          } else same(svgPaints(svg), expected(ordered, theme));
          if (!hidden) same(svgPaints(svg), png);
          expect(project.symbols).toEqual(saved);
        }
      }
    }
    const center = { x: 128, y: 128 };
    const front = { ...settlement(kinds[0], center.x, center.y), rotation: 45 };
    const rear: PlacedSymbol = {
      kind: 'castle',
      x: center.x,
      y: center.y - 1,
      scale: 2,
    };
    const cases: { symbols: PlacedSymbol[]; order: number[]; hit: number }[] = [
      { symbols: [front, rear], order: [1, 0], hit: 0 },
      {
        symbols: [
          { ...front, x: center.x + 1 },
          rear,
          { ...rear, y: center.y },
        ],
        order: [1, 2, 0],
        hit: 0,
      },
      { symbols: [front, { ...rear, y: center.y }], order: [0, 1], hit: 1 },
    ];
    for (const { symbols, order, hit } of cases) {
      const rec = recording(document.createElement('canvas'));
      drawSymbols(rec.ctx, symbols, 'parchment');
      same(
        rec.paints(),
        expected(
          order.map((index) => symbols[index]),
          'parchment',
        ),
      );
      const project = createMapProject({ width: 512, height: 512 });
      project.symbols = symbols;
      store.loadProject(project);
      store.selectTool('select-symbol');
      store.selectSymbolAt(center);
      store.endSymbolDrag();
      expect(store.selectedSymbolIndex()).toBe(hit);
    }
    const half = (SYMBOL_DESIGN_SIZE * front.scale) / 2;
    const project = createMapProject({ width: 512, height: 512 });
    project.symbols = [front, rear];
    store.loadProject(project);
    store.selectTool('select-symbol');
    // Inside the rotated diamond, but outside its old axis-aligned box.
    store.selectSymbolAt({ x: center.x + half * 1.1, y: center.y });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(0);
    // Outside the rotated diamond, but inside the old box and the larger rear symbol.
    store.selectSymbolAt({
      x: center.x + half * 0.9,
      y: center.y + half * 0.9,
    });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(1);
  }, 120000);
});
