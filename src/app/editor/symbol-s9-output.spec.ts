import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { createMapProject } from '../map/map-project';
import { INK } from '../map/symbol-art';
import { drawSymbol, drawSymbols } from '../map/symbol-render';
import {
  isSymbolKind,
  symbolEntry,
  SYMBOL_DESIGN_SIZE,
  type PlacedSymbol,
} from '../map/symbols';
import { MAP_THEMES, themeSymbolColor, type MapTheme } from '../map/themes';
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
      expect(callbacks.size, 'S9 redraw and teardown callbacks drain').toBe(0);
    },
  };
});
afterAll(() => vi.unstubAllGlobals());

const kinds = [
  'deer',
  'wolf',
  'brown-bear',
  'polar-bear',
  'camel',
  'beaver',
  'flying-dragon',
  'griffin',
  'eagle',
  'sea-serpent',
];
type Matrix = [number, number, number, number, number, number];
interface CreaturePaint {
  sepia?: boolean;
  inkDetail?: boolean;
  path: (string | number)[];
  mode: string;
  color: string;
  width: number;
  alpha: number;
}
const identity = (): Matrix => [1, 0, 0, 1, 0, 0];
function world(path: readonly (string | number)[], matrix: Matrix) {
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
function recording(canvas = document.createElement('canvas')) {
  const paints: CreaturePaint[] = [];
  let path: (string | number)[] = [],
    matrix = identity();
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
  const rectangle = (x: number, y: number, w: number, h: number) => {
    append('M', [x, y]);
    append('L', [x + w, y]);
    append('L', [x + w, y + h]);
    append('L', [x, y + h]);
    append('Z', []);
  };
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
      if (!previous) throw new Error('Unbalanced S9 recorder');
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
    rect: rectangle,
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
    clearRect: () => {
      paints.length = 0;
    },
    putImageData: () => {
      paints.length = 0;
    },
    drawImage: () => undefined,
    fillRect: () => undefined,
    strokeRect: (x: number, y: number, w: number, h: number) => {
      const previous = path;
      path = [];
      rectangle(x, y, w, h);
      paint('stroke');
      path = previous;
    },
    createImageData: buffer,
    getImageData: (_x: number, _y: number, width: number, height: number) =>
      buffer(width, height),
    measureText: () => ({ width: 8 }),
    createPattern: () => null,
    createLinearGradient: () => ({ addColorStop: () => undefined }),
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
  ) as CanvasRenderingContext2D;
  return { ctx, paints: () => paints.slice() };
}
function creature(kind: string, x = 128, y = 128): PlacedSymbol {
  expect(isSymbolKind(kind), `S9 output registers ${kind}`).toBe(true);
  if (!isSymbolKind(kind))
    throw new Error(`Unregistered output creature ${kind}`);
  return { kind, x, y, scale: 1.35, rotation: 37, mirror: true };
}
function rgb(color: string): number[] {
  if (/^#[0-9a-f]{6}$/i.test(color))
    return [1, 3, 5].map((start) =>
      parseInt(color.slice(start, start + 2), 16),
    );
  const channels = /^rgba?\(([^)]+)\)$/
    .exec(color)?.[1]
    .split(',')
    .slice(0, 3)
    .map(Number);
  if (
    !channels ||
    channels.length !== 3 ||
    channels.some((value) => !Number.isFinite(value))
  )
    throw new Error(`Invalid recorded S9 colour ${color}`);
  return channels;
}
function expected(
  symbols: readonly PlacedSymbol[],
  theme: MapTheme,
  scale = 1,
  origin = { x: 0, y: 0 },
  incoming = 1,
): CreaturePaint[] {
  return symbols.flatMap((symbol) => {
    const angle = ((symbol.rotation ?? 0) * Math.PI) / 180,
      s = symbol.scale * scale;
    const a = Math.cos(angle) * s * (symbol.mirror ? -1 : 1),
      b = Math.sin(angle) * s * (symbol.mirror ? -1 : 1);
    const c = -Math.sin(angle) * s,
      d = Math.cos(angle) * s,
      half = SYMBOL_DESIGN_SIZE / 2;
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
        const channels = rgb(themeSymbolColor(theme, shape[mode])).map(
          (value) =>
            shade < 0
              ? value * (1 + 0.28 * shade)
              : value + (255 - value) * 0.28 * shade,
        );
        return [
          {
            path: world(shape.path.flat(), matrix),
            sepia: theme === 'parchment',
            inkDetail: shape[mode] === INK,
            mode,
            color: `rgb(${channels.join(', ')})`,
            width: mode === 'fill' ? 0 : (shape.width ?? 2) * s,
            alpha: incoming * (shape.opacity ?? 1),
          },
        ];
      }),
    );
  });
}
function same(actual: CreaturePaint[], wanted: CreaturePaint[]) {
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
      if (target.inkDetail) expect(r).toBeLessThan(128);
    } else rgb(paint.color).forEach((value, j) =>
      expect(value).toBeCloseTo(rgb(target.color)[j], 2),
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
function xmlPaints(xml: Document): CreaturePaint[] {
  return [...xml.querySelectorAll('path')]
    .filter((element) => !element.closest('defs'))
    .flatMap((element) => {
      const tokens =
        (element.getAttribute('d') ?? '').match(
          /[MLQCZ]|[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi,
        ) ?? [];
      const values = element
        .getAttribute('transform')
        ?.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)
        ?.map(Number);
      if (values) expect(values).toHaveLength(6);
      const matrix = values ? (values as Matrix) : identity();
      const path = world(
        tokens.map((token) =>
          /^[MLQCZ]$/i.test(token) ? token.toUpperCase() : Number(token),
        ),
        matrix,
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
                      Math.hypot(matrix[0], matrix[1]),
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
    reader.onerror = () => reject(new Error('Cannot read S9 SVG'));
    reader.readAsText(blob);
  });
}

describe('S9 creature fill shade', () => {
  it('S9 signed shade follows theme mapping while keeping creature ink and scoped opacity unchanged', () => {
    for (const kind of kinds) {
      const base = creature(kind);
      for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
        const neutral = recording();
        neutral.ctx.globalAlpha = 0.6;
        drawSymbol(neutral.ctx, base, theme);
        const paints = neutral.paints();
        expect(paints.some((paint) => paint.mode === 'fill')).toBe(true);
        expect(paints.some((paint) => paint.mode === 'stroke')).toBe(true);
        same(paints, expected([base], theme, 1, { x: 0, y: 0 }, 0.6));
        for (const shade of [-1, -0.37, 0.61, 1]) {
          const rec = recording();
          rec.ctx.globalAlpha = 0.6;
          drawSymbol(rec.ctx, { ...base, shade }, theme);
          same(
            rec.paints(),
            expected([{ ...base, shade }], theme, 1, { x: 0, y: 0 }, 0.6),
          );
          if (theme === 'parchment') same(rec.paints(), paints.map((paint) => ({
            ...paint,
            color: paint.mode === 'fill' ? `rgb(${rgb(paint.color).map((value) =>
              shade < 0 ? value * (1 + 0.28 * shade) : value + (255 - value) * 0.28 * shade).join(', ')})` : paint.color,
          })));
          expect(
            rec.paints().filter((paint) => paint.mode === 'stroke'),
          ).toEqual(paints.filter((paint) => paint.mode === 'stroke'));
          expect(rec.ctx.globalAlpha).toBe(0.6);
        }
      }
    }
  });

  it('S9 flying dragon has faint filled shadow and opaque body paint without leaking alpha to later symbols', () => {
    const dragon = creature('flying-dragon');
    const rec = recording();
    rec.ctx.globalAlpha = 0.6;
    drawSymbol(rec.ctx, dragon);
    const paints = rec.paints(),
      fills = paints.filter((paint) => paint.mode === 'fill');
    const faint = fills.filter((paint) => paint.alpha > 0 && paint.alpha < 0.6);
    expect(faint.length).toBeGreaterThan(0);
    expect(faint.every((paint) => paint.alpha / 0.6 < 0.5)).toBe(true);
    expect(fills.some((paint) => paint.alpha === 0.6)).toBe(true);
    expect(rec.ctx.globalAlpha).toBe(0.6);
    const count = paints.length;
    drawSymbol(rec.ctx, { kind: 'castle', x: 200, y: 200, scale: 1 });
    expect(rec.paints().slice(count).length).toBeGreaterThan(0);
    expect(
      rec
        .paints()
        .slice(count)
        .every((paint) => paint.alpha === 0.6),
    ).toBe(true);
  });
});

describe('S9 mounted and exported creature paint', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let store: EditorStore;
  let records: Map<HTMLCanvasElement, ReturnType<typeof recording>>;
  let encoded: HTMLCanvasElement[];
  async function settle() {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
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
          new Blob(['S9 coordinate and paint recording, not pixels'], {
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
    fixture = TestBed.createComponent(MapCanvas);
    await settle();
    expect(fixture.componentInstance.unsupported()).toBe(false);
  });
  afterEach(() => {
    fixture?.destroy();
    fixture = undefined;
    frames.drain();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('S9 mounted canvas full PNG adjacent tiles and SVG agree on transformed shaded overlap and visibility', async () => {
    const seam = EXPORT_TILE_SIZES[0];
    for (const specimen of [['castle', 'tower'], kinds]) {
      for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
        const project = createMapProject({
          width: seam + SYMBOL_DESIGN_SIZE * 2,
          height: SYMBOL_DESIGN_SIZE * 4,
        });
        project.settings.theme = theme;
        project.symbols = specimen.map((kind, i) => ({
          ...creature(kind, seam, 160 - i * 4),
          shade: i % 2 ? -0.37 : 0.61,
        }));
        project.symbols.push({ kind: 'castle', x: seam - 1, y: 136, scale: 1 });
        project.symbols.push(creature(specimen[0], seam, 136));
        const saved = project.symbols.map((symbol) => ({ ...symbol }));
        const ordered = saved
          .map((symbol, index) => ({ symbol, index }))
          .sort(
            (a, b) =>
              a.symbol.y - b.symbol.y ||
              a.symbol.x - b.symbol.x ||
              a.index - b.index,
          )
          .map((item) => item.symbol);
        const boundaryIndex = specimen.includes('flying-dragon')
          ? specimen.indexOf('flying-dragon')
          : 0;
        const xs = expected([saved[boundaryIndex]], theme).flatMap((paint) =>
          paint.path
            .filter((token): token is number => typeof token === 'number')
            .filter((_token, index) => index % 2 === 0),
        );
        expect(
          Math.min(...xs),
          'transformed dragon crosses the verified tile boundary',
        ).toBeLessThan(seam);
        expect(Math.max(...xs)).toBeGreaterThan(seam);
        store.loadProject(project);
        await settle();
        for (const hidden of [false, true, false]) {
          store.setLayerVisible('symbols', !hidden);
          await settle();
          const displayed = [
            ...fixture!.nativeElement.querySelectorAll(
              '.konvajs-content canvas',
            ),
          ] as HTMLCanvasElement[];
          expect(displayed.length).toBeGreaterThan(0);
          const live = displayed.flatMap((canvas) => {
            expect(records.has(canvas)).toBe(true);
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
          const view = store.view();
          same(
            live,
            hidden
              ? []
              : expected(ordered, theme, view.scale, {
                  x: -view.x,
                  y: -view.y,
                }),
          );
          store.selectTool('select-symbol');
          if (!hidden) {
            store.selectSymbolAt(saved[0]);
            store.endSymbolDrag();
            expect(store.selectedSymbolIndex()).toBeGreaterThanOrEqual(0);
          }
          await settle();
          if (!hidden)
            expect(
              displayed.flatMap((canvas) => records.get(canvas)!.paints())
                .length,
              'selected editor paints its outline before export',
            ).toBeGreaterThan(live.length);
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
          const xml = new DOMParser().parseFromString(
            await text(await TestBed.inject(SvgEncoder).encode(project)),
            'image/svg+xml',
          );
          expect(xml.documentElement.localName).toBe('svg');
          expect(xml.querySelector('parsererror')).toBeNull();
          expect(
            xml.querySelector('image'),
            'base map remains when Symbols is hidden',
          ).not.toBeNull();
          same(xmlPaints(xml), hidden ? [] : expected(ordered, theme));
          same(xmlPaints(xml), png);
          expect(project.symbols).toEqual(saved);
          store.selectTool('place-symbol');
          await settle();
        }
      }
    }
  }, 120000);
});
