import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { createMapProject } from '../map/map-project';
import type { SymbolShape } from '../map/symbol-art';
import { drawSymbol, drawSymbols } from '../map/symbol-render';
import { isSymbolKind, SYMBOL_CATALOG, SYMBOL_DESIGN_SIZE, symbolEntry, type PlacedSymbol } from '../map/symbols';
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
      expect(callbacks.size, 'S4 mounted canvas frame queue drains').toBe(0);
    },
  };
});

type Matrix = [number, number, number, number, number, number];
interface Paint {
  path: (string | number)[];
  mode: string;
  color: string;
  width: number;
  alpha: number;
  gradient?: { axis: (string | number)[]; stops: { offset: number; rgb: number[]; alpha: number }[] };
}
class RecordedGradient implements CanvasGradient {
  readonly stops: NonNullable<Paint['gradient']>['stops'] = [];
  constructor(readonly axis: (string | number)[]) {}
  addColorStop(offset: number, color: string): void {
    const channels = /^#[0-9a-f]{6}$/i.test(color)
      ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)).concat(1)
      : /^rgba?\(([^)]+)\)$/.exec(color)?.[1].split(',').map(Number);
    if (!channels) throw new Error(`Unsupported S4 gradient stop ${color}`);
    this.stops.push({ offset, rgb: channels.slice(0, 3), alpha: channels[3] ?? 1 });
  }
}
const kinds = ['jungle-tree', 'palm-tree', 'bush', 'desert-bush', 'oasis', 'fog', 'cloud'];
const identity = (): Matrix => [1, 0, 0, 1, 0, 0];
function world(path: readonly (string | number)[], matrix: Matrix): (string | number)[] {
  const out: (string | number)[] = [];
  for (let i = 0; i < path.length;) {
    const token = path[i++];
    if (typeof token === 'string') out.push(token);
    else {
      const y = Number(path[i++]);
      out.push(matrix[0] * token + matrix[2] * y + matrix[4], matrix[1] * token + matrix[3] * y + matrix[5]);
    }
  }
  return out;
}
function paints(text: string): Paint[] {
  const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(xml.documentElement.localName).toBe('svg');
  return Array.from(xml.querySelectorAll('path')).filter((element) => !element.closest('defs')).flatMap((element) => {
    const tokens = (element.getAttribute('d') ?? '').match(/[MLQCZ]|[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi) ?? [];
    const transform = element.getAttribute('transform');
    const matrix = transform ? transform.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)!.map(Number) as Matrix : identity();
    const path = world(tokens.map((token) => /^[MLQCZ]$/i.test(token) ? token.toUpperCase() : Number(token)), matrix);
    const result: Paint[] = [];
    for (const mode of ['fill', 'stroke']) {
      const color = element.getAttribute(mode);
      if (!color || color === 'none') continue;
      result.push({ path, mode, color, width: mode === 'fill' ? 0 : Number(element.getAttribute('stroke-width')) * Math.hypot(matrix[0], matrix[1]),
        alpha: Number(element.getAttribute('opacity') ?? 1) * Number(element.getAttribute(`${mode}-opacity`) ?? 1) });
    }
    return result;
  });
}
function expected(symbols: readonly PlacedSymbol[], theme: MapTheme, scale = 1, origin = { x: 0, y: 0 }, alpha = 1): Paint[] {
  return symbols.flatMap((symbol) => {
    const entry = symbolEntry(symbol.kind)!;
    const angle = (symbol.rotation ?? 0) * Math.PI / 180;
    const s = symbol.scale * scale;
    const a = Math.cos(angle) * s * (symbol.mirror ? -1 : 1);
    const b = Math.sin(angle) * s * (symbol.mirror ? -1 : 1);
    const c = -Math.sin(angle) * s;
    const d = Math.cos(angle) * s;
    const half = SYMBOL_DESIGN_SIZE / 2;
    const matrix: Matrix = [a, b, c, d, symbol.x * scale - origin.x - half * (a + c), symbol.y * scale - origin.y - half * (b + d)];
    return entry.art.flatMap((shape): Paint[] => {
      const opacity = (shape as typeof shape & { opacity?: number }).opacity ?? 1;
      return (['fill', 'stroke'] as const).flatMap((mode) => {
        const fade = mode === 'fill' ? (shape as SymbolShape & { fade?: { from: number; to: number } }).fade : undefined;
        return shape[mode] === null ? [] : [{
        path: world(shape.path.flat(), matrix), mode,
        color: themeSymbolColor(theme, shape[mode]!),
        width: mode === 'fill' ? 0 : (shape.width ?? 2) * s,
        alpha: alpha * opacity,
        ...(fade ? { gradient: {
          axis: world([0, fade.from, 0, fade.to], matrix),
          stops: [0, 1].map((offset) => ({
            offset, rgb: [1, 3, 5].map((i) => parseInt(themeSymbolColor(theme, shape.fill!).slice(i, i + 2), 16)),
            alpha: 1 - offset,
          })),
        } } : {}),
      }];
      });
    });
  });
}
function same(actual: Paint[], wanted: Paint[]): void {
  expect(actual).toHaveLength(wanted.length);
  actual.forEach((paint, i) => {
    const target = wanted[i];
    expect([paint.mode, paint.color]).toEqual([target.mode, target.color]);
    expect(paint.alpha).toBeCloseTo(target.alpha, 3);
    expect(Boolean(paint.gradient)).toBe(Boolean(target.gradient));
    if (paint.gradient && target.gradient) {
      expect(paint.gradient.axis).toHaveLength(target.gradient.axis.length);
      const actualAxis = paint.gradient.axis.map(Number), wantedAxis = target.gradient.axis.map(Number);
      const dx = wantedAxis[2] - wantedAxis[0], dy = wantedAxis[3] - wantedAxis[1];
      expect(actualAxis[2] - actualAxis[0]).toBeCloseTo(dx, 5);
      expect(actualAxis[3] - actualAxis[1]).toBeCloseTo(dy, 5);
      expect(((actualAxis[0] - wantedAxis[0]) * dx + (actualAxis[1] - wantedAxis[1]) * dy) /
        Math.hypot(dx, dy)).toBeCloseTo(0, 5);
      expect(paint.gradient.stops).toEqual(target.gradient.stops);
    }
    expect(paint.width).toBeCloseTo(target.width, 2);
    expect(paint.path).toHaveLength(target.path.length);
    paint.path.forEach((token, j) => {
      const value = target.path[j];
      if (typeof token === 'number' && typeof value === 'number') expect(Math.abs(token - value)).toBeLessThan(0.15);
      else expect(token).toBe(value);
    });
  });
}
function recording(canvas?: HTMLCanvasElement) {
  const recorded: Paint[] = [];
  let path: (string | number)[] = [];
  let matrix = identity();
  let state: Record<string, unknown> = {
    canvas, globalAlpha: 1, lineWidth: 1, fillStyle: '#000000', strokeStyle: '#000000',
  };
  const stack: { matrix: Matrix; state: Record<string, unknown> }[] = [];
  const transform = (a: number, b: number, c: number, d: number, e: number, f: number) => {
    const m = matrix;
    matrix = [
      m[0] * a + m[2] * b, m[1] * a + m[3] * b,
      m[0] * c + m[2] * d, m[1] * c + m[3] * d,
      m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5],
    ];
  };
  const append = (command: string, values: number[]) => path.push(...world([command, ...values], matrix));
  const paint = (mode: 'fill' | 'stroke') => {
    const value = state[`${mode}Style`];
    const gradient = value instanceof RecordedGradient
      ? { axis: value.axis.slice(), stops: value.stops.map((stop) => ({ ...stop, rgb: stop.rgb.slice() })) } : undefined;
    const color = gradient
      ? '#' + gradient.stops[0].rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')
      : String(value);
    recorded.push({
    path: path.slice(), mode, color,
    width: mode === 'fill' ? 0 : Number(state['lineWidth']) * Math.hypot(matrix[0], matrix[1]),
    alpha: Number(state['globalAlpha']),
    ...(gradient ? { gradient } : {}),
  });
  };
  const buffer = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
  const methods: Record<string, unknown> = {
    save: () => stack.push({ matrix: [...matrix], state: { ...state } }),
    restore: () => {
      const previous = stack.pop();
      if (!previous) throw new Error('Unbalanced S4 context restore');
      matrix = previous.matrix;
      state = previous.state;
    },
    transform,
    setTransform: (...values: Matrix) => { matrix = values; },
    resetTransform: () => { matrix = identity(); },
    translate: (x: number, y: number) => transform(1, 0, 0, 1, x, y),
    scale: (x: number, y: number) => transform(x, 0, 0, y, 0, 0),
    rotate: (angle: number) => transform(Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0),
    beginPath: () => { path = []; },
    moveTo: (...values: number[]) => append('M', values),
    lineTo: (...values: number[]) => append('L', values),
    quadraticCurveTo: (...values: number[]) => append('Q', values),
    bezierCurveTo: (...values: number[]) => append('C', values),
    closePath: () => append('Z', []),
    rect: (x: number, y: number, w: number, h: number) => {
      append('M', [x, y]); append('L', [x + w, y]); append('L', [x + w, y + h]);
      append('L', [x, y + h]); append('Z', []);
    },
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
    clearRect: () => { recorded.length = 0; },
    drawImage: () => undefined, putImageData: () => undefined,
    fillRect: () => undefined, strokeRect: () => undefined,
    createImageData: buffer,
    getImageData: (_x: number, _y: number, width: number, height: number) => buffer(width, height),
    measureText: () => ({ width: 8 }),
    createPattern: () => null,
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) =>
      new RecordedGradient(world([x0, y0, x1, y1], matrix)),
    getLineDash: () => [],
    setLineDash: () => undefined,
    clip: () => undefined,
  };
  const ctx = new Proxy({}, {
    get(_target, key) {
      return key in state ? state[String(key)] : methods[String(key)];
    },
    set(_target, key, value) { state[String(key)] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, finish: () => recorded.slice() };
}
function placed(kind: string, x = 128, y = 128, scale = 1): PlacedSymbol {
  expect(isSymbolKind(kind), `registered output ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing S4 drawing ${kind}`);
  return { kind, x, y, scale };
}
function text(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read S4 SVG'));
    reader.readAsText(blob);
  });
}

describe('S4 opacity depth and output contracts', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let records: Map<HTMLCanvasElement, ReturnType<typeof recording>>;
  let encoded: HTMLCanvasElement[];
  beforeEach(async () => {
    records = new Map();
    encoded = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let rec = records.get(this);
      if (!rec) { rec = recording(this); records.set(this, rec); }
      return rec.ctx;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
      encoded.push(this);
      callback(new Blob(['S4 paint contract, not pixels'], { type: 'image/png' }));
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1024);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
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
  afterAll(() => vi.unstubAllGlobals());

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    frames.drain();
  }

  async function checkOutputs(selected: string[], theme: MapTheme): Promise<void> {
    const seam = EXPORT_TILE_SIZES[0];
    const project = createMapProject({ width: seam + SYMBOL_DESIGN_SIZE * 2, height: SYMBOL_DESIGN_SIZE * 4 });
    project.settings.theme = theme;
    project.symbols = selected.map((kind, i) => ({ ...placed(kind, seam, 100 + i * 4, 1.35), rotation: 30, mirror: true }));
    project.symbols.push(placed('mountain', seam, 110));
    const depth = [...project.symbols].sort((a, b) => a.y - b.y || a.x - b.x);
    store.loadProject(project);
    await settle();
    const displayed = Array.from(fixture.nativeElement.querySelectorAll('.konvajs-content canvas')) as HTMLCanvasElement[];
    expect(displayed.length).toBeGreaterThan(0);
    for (const hidden of [false, true, false]) {
      store.setLayerVisible('symbols', !hidden);
      await settle();
      const view = store.view();
      const livePaints = displayed.flatMap((canvas) => {
        expect(records.has(canvas), 'displayed canvas has a recording context').toBe(true);
        const ratio = canvas.width / parseFloat(canvas.style.width);
        expect(ratio).toBeGreaterThan(0);
        return records.get(canvas)!.finish().map((paint) => ({
          ...paint,
          path: world(paint.path, [1 / ratio, 0, 0, 1 / ratio, 0, 0]),
          width: paint.width / ratio,
        }));
      });
      same(livePaints, hidden ? [] : expected(depth, theme, view.scale, { x: -view.x, y: -view.y }));
      if (!hidden) {
        expect(livePaints.length).toBeGreaterThan(0);
      }
      await TestBed.inject(PngEncoder).encode(project, undefined, undefined, { format: 'png', scale: 2 });
      same(records.get(encoded.at(-1)!)!.finish(), hidden ? [] : expected(depth, theme, 2));
      const job = await TestBed.inject(TileEncoder).prepareSnapshot(snapshotProject(project), undefined, undefined, { format: 'png', scale: 1, tileSize: seam });
      try {
        expect(job.grid.tiles.map((tile) => tile.x)).toEqual([0, seam]);
        for (const tile of job.grid.tiles) {
          await job.encodeTile(tile);
          same(records.get(encoded.at(-1)!)!.finish(), hidden ? [] : expected(depth, theme, 1, tile));
        }
      } finally { job.release(); }
      const svg = await text(await TestBed.inject(SvgEncoder).encode(project));
      same(paints(svg), hidden ? [] : expected(depth, theme));
      if (!hidden && selected.includes('fog')) {
        const fog = expected([project.symbols.find((symbol) => ['fog'].includes(symbol.kind))!], theme);
        const xs = fog.flatMap((paint) => paint.path.filter((token): token is number => typeof token === 'number').filter((_value, i) => i % 2 === 0));
        expect(Math.min(...xs)).toBeLessThan(seam);
        expect(Math.max(...xs)).toBeGreaterThan(seam);
        expect(paints(svg).some((paint) => paint.alpha > 0 && paint.alpha < 1)).toBe(true);
      }
    }
  }

  it('S4 fog alone multiplies alpha safely while centre depth transforms and visible export paints agree', async () => {
    for (const theme of MAP_THEMES) await checkOutputs(['ship', 'big-fish', 'whirlpool'], theme);
    const designs = kinds.map((kind) => {
      const entry = symbolEntry(placed(kind).kind)!;
      expect(entry.art.some((shape) => shape.fill !== null)).toBe(true);
      return JSON.stringify(entry.art.map((shape) => shape.path));
    });
    expect(new Set(designs).size).toBe(kinds.length);
    for (const theme of MAP_THEMES) {
      for (const entry of SYMBOL_CATALOG) {
        const rec = recording();
        const incoming = 0.6;
        rec.ctx.globalAlpha = incoming;
        drawSymbol(rec.ctx, placed(entry.kind), theme);
        expect(rec.ctx.globalAlpha).toBe(incoming);
        const actual = rec.finish();
        expect(actual.length).toBeGreaterThan(0);
        if (['fog'].includes(entry.kind)) {
          expect(actual.every((paint) => paint.alpha > 0 && paint.alpha < incoming)).toBe(true);
        } else if (['blended-peak', 'blended-range', 'foothills', 'shaded-peak', 'flying-dragon'].includes(entry.kind)) {
          expect(actual.map((paint) => paint.alpha)).toEqual(entry.art.flatMap((shape) =>
            [shape.fill, shape.stroke].filter((color) => color !== null).map(() => incoming * (shape.opacity ?? 1)),
          ));
        } else expect(actual.every((paint) => Math.abs(paint.alpha - incoming) < 0.0001)).toBe(true);
        same(actual, expected([placed(entry.kind)], theme, 1, { x: 0, y: 0 }, incoming));
      }
      const failing = recording();
      failing.ctx.globalAlpha = 0.6;
      failing.ctx.fill = () => { throw new Error('paint failed'); };
      expect(() => drawSymbol(failing.ctx, placed('fog'), theme)).toThrow('paint failed');
      expect(failing.ctx.globalAlpha).toBe(0.6);
      for (const weather of ['fog', 'cloud']) {
        for (const pair of [
          [placed(weather, 128, 132, 0.5), placed('mountain', 128, 128, 2)],
          [placed('mountain', 128, 132, 2), placed(weather, 128, 128, 0.5)],
          [placed(weather, 132, 128, 0.5), placed('mountain', 128, 128, 2)],
          [placed('mountain', 128, 128, 2), placed(weather, 128, 128, 0.5)],
        ]) {
          pair.forEach((symbol) => { symbol.rotation = 45; symbol.mirror = true; });
          const ordered = pair.map((symbol, index) => ({ symbol, index })).sort((a, b) => a.symbol.y - b.symbol.y || a.symbol.x - b.symbol.x || a.index - b.index).map(({ symbol }) => symbol);
          const before = pair.map((symbol) => ({ ...symbol }));
          const rec = recording();
          drawSymbols(rec.ctx, pair, theme);
          same(rec.finish(), expected(ordered, theme));
          expect(pair).toEqual(before);
          const project = createMapProject({ width: 256, height: 256 });
          project.symbols = pair.map((symbol) => ({ ...symbol }));
          store.loadProject(project);
          const winner = ordered.at(-1)!;
          const point = { x: winner.x, y: winner.y - SYMBOL_DESIGN_SIZE / 2 * winner.scale * Math.SQRT2 * 0.9 };
          store.selectTool('select-symbol');
          store.selectSymbolAt(point);
          expect(store.project.symbols[store.selectedSymbolIndex()]).toEqual(winner);
          store.endSymbolDrag();
          store.selectTool('erase-symbol');
          store.eraseSymbolAt(point);
          expect(store.project.symbols).toEqual([ordered[0]]);
          store.undo();
          expect(store.project.symbols).toEqual(before);
        }
      }
      await checkOutputs(kinds, theme);
    }
  }, 120000);
});
