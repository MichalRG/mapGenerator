import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { createMapProject } from '../map/map-project';
import { INK, type SymbolShape } from '../map/symbol-art';
import { drawSymbol, drawSymbols } from '../map/symbol-render';
import {
  isSymbolKind,
  symbolEntry,
  SYMBOL_DESIGN_SIZE,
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
      expect(callbacks.size, 'S7 redraw and teardown queue drains').toBe(0);
    },
  };
});

type Matrix = [number, number, number, number, number, number];
interface MountainPaint {
  sepia?: boolean;
  hatches?: boolean;
  path: (string | number)[];
  mode: string;
  color: string;
  width: number;
  alpha: number;
  gradient?: GradientPaint;
}
interface GradientPaint {
  axis: (string | number)[];
  stops: { offset: number; color: string; alpha: number }[];
}
class RecordedGradient implements CanvasGradient {
  readonly stops: GradientPaint['stops'] = [];
  constructor(readonly axis: (string | number)[]) {}
  addColorStop(offset: number, color: string): void {
    const parts = /^rgba\(([^)]+)\)$/.exec(color)?.[1].split(',').map(Number);
    this.stops.push({
      offset, color: `rgb(${rgb(color).join(', ')})`, alpha: parts?.[3] ?? 1,
    });
  }
}
function fadeOf(shape: SymbolShape) {
  return (shape as SymbolShape & { fade?: { from: number; to: number } }).fade;
}
const kinds = ['blended-peak', 'blended-range', 'foothills', 'shaded-peak'];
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
function recording(canvas = document.createElement('canvas')) {
  const paints: MountainPaint[] = [];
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
  const paint = (mode: 'fill' | 'stroke') => {
    const value = state[`${mode}Style`];
    const gradient = value instanceof RecordedGradient
      ? { axis: value.axis.slice(), stops: value.stops.map((stop) => ({ ...stop })) } : undefined;
    paints.push({
      path: path.slice(),
      mode,
      color: gradient ? gradient.stops[0].color : String(value),
      width:
        mode === 'fill'
          ? 0
          : Number(state['lineWidth']) * Math.hypot(matrix[0], matrix[1]),
      alpha: Number(state['globalAlpha']),
      ...(gradient ? { gradient } : {}),
    });
  };
  const buffer = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const methods: Record<string, unknown> = {
    save: () => stack.push({ matrix: [...matrix], state: { ...state } }),
    restore: () => {
      const previous = stack.pop();
      if (!previous) throw new Error('Unbalanced S7 context');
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
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) =>
      new RecordedGradient(world([x0, y0, x1, y1], matrix)),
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
function mountain(kind: string, x = 128, y = 128): PlacedSymbol {
  expect(isSymbolKind(kind), `registered output mountain ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing output mountain ${kind}`);
  return { kind, x, y, scale: 1.35, rotation: 37, mirror: true };
}
function rgb(color: string): number[] {
  if (/^#[0-9a-f]{6}$/i.test(color))
    return [1, 3, 5].map((start) =>
      parseInt(color.slice(start, start + 2), 16),
    );
  const parts = /^rgba?\(([^)]+)\)$/
    .exec(color)?.[1]
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number).slice(0, 3);
  if (
    !parts ||
    parts.length !== 3 ||
    parts.some((value) => !Number.isFinite(value))
  )
    throw new Error(`Unsupported S7 color ${color}`);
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
  incoming = 1,
): MountainPaint[] {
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
        const color = shape[mode];
        if (color === null) return [];
        const shade = mode === 'fill' ? (symbol.shade ?? 0) : 0;
        const channels = themed(color, theme).map((value) =>
          shade < 0
            ? value * (1 + 0.28 * shade)
            : value + (255 - value) * 0.28 * shade,
        );
        const fade = mode === 'fill' ? fadeOf(shape) : undefined;
        return [
          {
            path: world(shape.path.flat(), matrix),
            sepia: theme === 'parchment',
            hatches: theme === 'parchment' && symbol.kind !== 'castle',
            mode,
            color: `rgb(${channels.join(', ')})`,
            width: mode === 'fill' ? 0 : (shape.width ?? 2) * s,
            alpha: incoming * (shape.opacity ?? 1),
            ...(fade ? { gradient: {
              axis: world([0, fade.from, 0, fade.to], matrix),
              stops: [
                { offset: 0, color: `rgb(${channels.join(', ')})`, alpha: 1 },
                { offset: 1, color: `rgb(${channels.join(', ')})`, alpha: 0 },
              ],
            } } : {}),
          },
        ];
      }),
    );
  });
}
function same(actual: MountainPaint[], wanted: MountainPaint[]) {
  if (wanted.some((paint) => paint.hatches)) actual = sourcePaints(actual, wanted);
  expect(actual).toHaveLength(wanted.length);
  if (wanted.some((paint) => paint.sepia))
    expect(actual.some((paint) => rgb(paint.color)[0] > rgb(paint.color)[2]), 'parchment includes warm brown ink').toBe(true);
  actual.forEach((paint, i) => {
    const target = wanted[i];
    expect(paint.mode).toBe(target.mode);
    if (target.sepia) sepia(rgb(paint.color), rgb(target.color));
    else rgb(paint.color).forEach((value, channel) =>
      expect(value).toBeCloseTo(rgb(target.color)[channel], 2),
    );
    expect(paint.alpha).toBeCloseTo(target.alpha, 3);
    expect(Boolean(paint.gradient)).toBe(Boolean(target.gradient));
    if (paint.gradient && target.gradient) {
      expect(paint.gradient.stops).toHaveLength(target.gradient.stops.length);
      expect(paint.gradient.axis).toHaveLength(target.gradient.axis.length);
      const actualAxis = paint.gradient.axis.map(Number), wantedAxis = target.gradient.axis.map(Number);
      const dx = wantedAxis[2] - wantedAxis[0], dy = wantedAxis[3] - wantedAxis[1];
      expect(Math.abs(actualAxis[2] - actualAxis[0] - dx)).toBeLessThan(0.15);
      expect(Math.abs(actualAxis[3] - actualAxis[1] - dy)).toBeLessThan(0.15);
      expect(Math.abs(((actualAxis[0] - wantedAxis[0]) * dx + (actualAxis[1] - wantedAxis[1]) * dy) /
        Math.hypot(dx, dy))).toBeLessThan(0.15);
      paint.gradient.stops.forEach((stop, j) => {
        const wantedStop = target.gradient!.stops[j];
        expect(stop.offset).toBeCloseTo(wantedStop.offset, 8);
        expect(stop.alpha).toBeCloseTo(wantedStop.alpha, 8);
        if (target.sepia) sepia(rgb(stop.color), rgb(wantedStop.color));
        else rgb(stop.color).forEach((value, channel) => expect(value).toBeCloseTo(rgb(wantedStop.color)[channel], 2));
      });
    }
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
function sepia([r, g, b]: number[], source: number[]): void {
  expect(r).toBeGreaterThanOrEqual(g);
  expect(g).toBeGreaterThanOrEqual(b);
  expect(r - g).toBeLessThanOrEqual(2 * (g - b) + 12);
  if (Math.max(...source) < 96) expect(r).toBeLessThan(128);
}
function sourcePaints(actual: MountainPaint[], wanted: MountainPaint[]): MountainPaint[] {
  const remaining = actual.slice();
  const extras: MountainPaint[] = [];
  const source = wanted.map((target) => {
    const index = remaining.findIndex((paint) => paint.mode === target.mode &&
      paint.path.length === target.path.length && paint.path.every((token, j) =>
        typeof token === 'number' && typeof target.path[j] === 'number'
          ? Math.abs(token - Number(target.path[j])) < 0.15 : token === target.path[j]));
    expect(index, 'every original non-hatch shape remains in depth order').toBeGreaterThanOrEqual(0);
    extras.push(...remaining.splice(0, index));
    return remaining.shift()!;
  });
  extras.push(...remaining);
  for (const paint of extras) {
    expect(paint.mode).toBe('stroke');
    expect(paint.gradient).toBeUndefined();
    expect(paint.width).toBeGreaterThan(0);
    expect(paint.alpha).toBeGreaterThan(0);
    expect(paint.alpha).toBeLessThanOrEqual(1);
    expect(paint.path).not.toContain('Z');
    expect(paint.path.filter((token) => typeof token === 'number').length).toBeGreaterThanOrEqual(4);
    expect(paint.path.filter((token) => typeof token === 'number').every(Number.isFinite)).toBe(true);
    sepia(rgb(paint.color), [0, 0, 0]);
  }
  return source;
}
function xmlPaints(xml: Document): MountainPaint[] {
  return Array.from(xml.querySelectorAll('path'))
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
        const reference = /^url\(#([^)]+)\)$/.exec(color ?? '');
        let gradient: GradientPaint | undefined;
        if (reference) {
          const definition = xml.getElementById(reference[1]);
          expect(definition?.localName).toBe('linearGradient');
          expect(definition!.getAttribute('gradientUnits')).toBe('userSpaceOnUse');
          const relative = definition!.getAttribute('gradientTransform')
            ?.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)?.map(Number) as Matrix | undefined;
          if (relative) expect(relative).toHaveLength(6);
          const axis = ['x1', 'y1', 'x2', 'y2'].map((key) => Number(definition!.getAttribute(key)));
          gradient = {
            axis: world(world(axis, relative ?? identity()), matrix),
            stops: [...definition!.querySelectorAll('stop')].map((stop) => ({
              offset: parseFloat(stop.getAttribute('offset')!) / (stop.getAttribute('offset')!.endsWith('%') ? 100 : 1),
              color: stop.getAttribute('stop-color')!,
              alpha: Number(stop.getAttribute('stop-opacity') ?? 1),
            })),
          };
        }
        return !color || color === 'none'
          ? []
          : [
              {
                path,
                mode,
                color: gradient ? gradient.stops[0].color : color,
                ...(gradient ? { gradient } : {}),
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
    reader.onerror = () => reject(new Error('Cannot read S7 SVG'));
    reader.readAsText(blob);
  });
}
function withoutColour({ color: _color, gradient, ...paint }: MountainPaint) {
  return {
    ...paint,
    ...(gradient ? { gradient: {
      axis: gradient.axis,
      stops: gradient.stops.map(({ color: _stopColor, ...stop }) => stop),
    } } : {}),
  };
}
afterAll(() => vi.unstubAllGlobals());

describe('S7 paint and depth contracts', () => {
  it('S7 themed signed shade preserves stroke geometry and multiplies translucent alpha without leaking across shapes or depth ties', () => {
    const signatures = new Set<string>();
    for (const kind of kinds) {
      const base = mountain(kind);
      const entry = symbolEntry(kind)!;
      if (kinds.includes(kind))
        signatures.add(JSON.stringify(entry.art.map((shape) => shape.path)));
      for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
        const neutral = recording();
        neutral.ctx.globalAlpha = 0.6;
        drawSymbol(neutral.ctx, base, theme);
        const paints = neutral.paints();
        expect(paints.some((paint) => paint.mode === 'fill')).toBe(true);
        expect(paints.some((paint) => paint.mode === 'stroke')).toBe(true);
        if (kind !== 'shaded-peak')
          expect(
            paints.some((paint) => paint.alpha > 0 && paint.alpha < 0.6),
          ).toBe(true);
        same(paints, expected([base], theme, 1, { x: 0, y: 0 }, 0.6));
        expect(neutral.ctx.globalAlpha).toBe(0.6);
        for (const shade of [-1, -0.37, 0, 0.61, 1]) {
          const rec = recording();
          rec.ctx.globalAlpha = 0.6;
          drawSymbol(rec.ctx, { ...base, shade }, theme);
          same(
            rec.paints(),
            expected([{ ...base, shade }], theme, 1, { x: 0, y: 0 }, 0.6),
          );
          if (theme === 'parchment') {
            const shadedColor = (color: string) => `rgb(${rgb(color).map((value) =>
              shade < 0 ? value * (1 + 0.28 * shade) : value + (255 - value) * 0.28 * shade).join(', ')})`;
            same(rec.paints(), paints.map((paint) => ({
              ...paint, color: paint.mode === 'fill' ? shadedColor(paint.color) : paint.color,
              ...(paint.gradient ? { gradient: {
                ...paint.gradient, stops: paint.gradient.stops.map((stop) => ({ ...stop, color: shadedColor(stop.color) })),
              } } : {}),
            })));
          }
          expect(
            rec.paints().filter((paint) => paint.mode === 'stroke'),
          ).toEqual(paints.filter((paint) => paint.mode === 'stroke'));
          expect(
            rec.paints().map(withoutColour),
          ).toEqual(paints.map(withoutColour));
          expect(rec.ctx.globalAlpha).toBe(0.6);
          const count = rec.paints().length;
          drawSymbol(
            rec.ctx,
            { kind: 'castle', x: 200, y: 200, scale: 1 },
            theme,
          );
          expect(rec.paints().slice(count).length).toBeGreaterThan(0);
          expect(
            rec
              .paints()
              .slice(count)
              .every((paint) => paint.alpha === 0.6),
          ).toBe(true);
        }
      }
    }
    expect(signatures.size).toBe(kinds.length);
    const symbols = [
      mountain(kinds[0], 100, 100),
      mountain(kinds[1], 101, 100),
      { kind: 'castle' as const, x: 100, y: 99, scale: 1 },
      mountain(kinds[2], 100, 100),
      mountain(kinds[3], 99, 100),
    ];
    const saved = symbols.map((symbol) => ({ ...symbol }));
    const rec = recording();
    drawSymbols(rec.ctx, symbols, 'coloured');
    same(
      rec.paints(),
      expected(
        [symbols[2], symbols[4], symbols[0], symbols[3], symbols[1]],
        'coloured',
      ),
    );
    expect(symbols).toEqual(saved);
  });
});

describe('S7 mounted canvas and export paint parity', () => {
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
          new Blob(['S7 recording contract, not pixels'], {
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

  it('S7 mounted canvas PNG adjacent tiles and SVG preserve faded shaded transformed overlap paints and Symbols visibility', async () => {
    const seam = EXPORT_TILE_SIZES[0];
    for (const specimen of [
      ['mountain', 'mountain-range', 'hill', 'snowy-peak'],
      kinds,
    ]) {
      for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
        const project = createMapProject({
          width: seam + SYMBOL_DESIGN_SIZE * 2,
          height: SYMBOL_DESIGN_SIZE * 4,
        });
        project.settings.theme = theme;
        project.symbols = specimen.map((kind, i) => ({
          ...mountain(kind, seam, 124 - i * 4),
          shade: i % 2 ? -0.37 : 0.61,
        }));
        project.symbols.push(
          { kind: 'castle', x: seam - 1, y: 116, scale: 1 },
          mountain(specimen[0], seam, 116),
          mountain(specimen[1], seam, 116),
        );
        const saved = project.symbols.map((symbol) => ({ ...symbol }));
        const ordered = [3, 4, 2, 5, 6, 1, 0].map((index) => saved[index]);
        const xs = expected([saved[0]], theme).flatMap((paint) =>
          paint.path
            .filter((value): value is number => typeof value === 'number')
            .filter((_value, index) => index % 2 === 0),
        );
        expect(
          Math.min(...xs),
          'art crosses verified adjacent tile join',
        ).toBeLessThan(seam);
        expect(Math.max(...xs)).toBeGreaterThan(seam);
        store.loadProject(project);
        await settle();
        let background: (string | null)[][] | undefined;
        for (const hidden of [false, true, false]) {
          store.setLayerVisible('symbols', !hidden);
          await settle();
          const displayed = Array.from(
            fixture!.nativeElement.querySelectorAll('.konvajs-content canvas'),
          ) as HTMLCanvasElement[];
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
                ...(paint.gradient ? { gradient: {
                  ...paint.gradient,
                  axis: world(paint.gradient.axis, [1 / ratio, 0, 0, 1 / ratio, 0, 0]),
                } } : {}),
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
          const inverse: Matrix = [1 / view.scale, 0, 0, 1 / view.scale, -view.x / view.scale, -view.y / view.scale];
          same(live.map((paint) => ({
            ...paint, path: world(paint.path, inverse), width: paint.width / view.scale,
            ...(paint.gradient ? { gradient: { ...paint.gradient, axis: world(paint.gradient.axis, inverse) } } : {}),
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
                ...(paint.gradient ? { gradient: { ...paint.gradient, axis: world(paint.gradient.axis, [1, 0, 0, 1, tile.x, tile.y]) } } : {}),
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
          expect(xml.querySelector('parsererror')).toBeNull();
          const images = Array.from(xml.querySelectorAll('image')).map(
            (image) => [
              image.getAttribute('href') ?? image.getAttribute('xlink:href'),
              image.getAttribute('width'),
              image.getAttribute('height'),
            ],
          );
          expect(
            images.length,
            'map remains present when Symbols is hidden',
          ).toBeGreaterThan(0);
          if (background) expect(images).toEqual(background);
          else background = images;
          const paints = xmlPaints(xml);
          if (!hidden) expect(paints.length).toBeGreaterThan(0);
          same(paints, hidden ? [] : expected(ordered, theme));
          same(paints, png);
          expect(project.symbols).toEqual(saved);
        }
      }
    }
  }, 120000);
});
