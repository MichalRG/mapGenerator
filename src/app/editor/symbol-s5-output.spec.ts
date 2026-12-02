import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { createMapProject } from '../map/map-project';
import { SYMBOL_DESIGN_SIZE, isSymbolKind, symbolEntry, type PlacedSymbol } from '../map/symbols';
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
      expect(callbacks.size, 'S5 frame queue including teardown drains').toBe(0);
    },
  };
});

type Matrix = [number, number, number, number, number, number];
interface MarkerPaint {
  sepia?: boolean;
  path: (string | number)[];
  mode: string;
  color: string;
  width: number;
  alpha: number;
}
const kinds = ['dot', 'big-dot', 'ringed-dot', 'double-ring', 'star-circle', 'square-dot'];
const identity = (): Matrix => [1, 0, 0, 1, 0, 0];

function world(path: readonly (string | number)[], matrix: Matrix): (string | number)[] {
  const out: (string | number)[] = [];
  for (let i = 0; i < path.length;) {
    const token = path[i++];
    if (typeof token === 'string') out.push(token);
    else {
      const y = Number(path[i++]);
      out.push(matrix[0] * token + matrix[2] * y + matrix[4],
        matrix[1] * token + matrix[3] * y + matrix[5]);
    }
  }
  return out;
}

function recording(canvas: HTMLCanvasElement) {
  const paints: MarkerPaint[] = [];
  let path: (string | number)[] = [];
  let matrix = identity();
  let state: Record<string, unknown> = {
    canvas, globalAlpha: 1, lineWidth: 1, fillStyle: '#000000', strokeStyle: '#000000',
  };
  const stack: { matrix: Matrix; state: Record<string, unknown> }[] = [];
  const transform = (a: number, b: number, c: number, d: number, e: number, f: number) => {
    const m = matrix;
    matrix = [m[0] * a + m[2] * b, m[1] * a + m[3] * b,
      m[0] * c + m[2] * d, m[1] * c + m[3] * d,
      m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]];
  };
  const append = (command: string, values: number[]) => path.push(...world([command, ...values], matrix));
  const paint = (mode: 'fill' | 'stroke') => paints.push({
    path: path.slice(), mode, color: String(state[`${mode}Style`]),
    width: mode === 'fill' ? 0 : Number(state['lineWidth']) * Math.hypot(matrix[0], matrix[1]),
    alpha: Number(state['globalAlpha']),
  });
  const buffer = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
  const methods: Record<string, unknown> = {
    save: () => stack.push({ matrix: [...matrix], state: { ...state } }),
    restore: () => {
      const previous = stack.pop();
      if (!previous) throw new Error('Unbalanced marker recording context');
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
    fill: () => paint('fill'), stroke: () => paint('stroke'),
    clearRect: () => { paints.length = 0; },
    drawImage: () => undefined, putImageData: () => undefined,
    fillRect: () => undefined, strokeRect: () => undefined,
    createImageData: buffer,
    getImageData: (_x: number, _y: number, width: number, height: number) => buffer(width, height),
    measureText: () => ({ width: 8 }), createPattern: () => null,
    getLineDash: () => [], setLineDash: () => undefined, clip: () => undefined,
  };
  const ctx = new Proxy({}, {
    get: (_target, key) => key in state ? state[String(key)] : methods[String(key)],
    set: (_target, key, value) => { state[String(key)] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, paints: () => paints.slice() };
}

function marker(kind: string, x: number, y: number): PlacedSymbol {
  expect(isSymbolKind(kind), `registered output marker ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing output marker ${kind}`);
  return { kind, x, y, scale: 1.35, rotation: 37, mirror: true };
}

function expected(symbols: readonly PlacedSymbol[], theme: MapTheme,
  scale = 1, origin = { x: 0, y: 0 }): MarkerPaint[] {
  return symbols.flatMap((symbol) => {
    const angle = (symbol.rotation ?? 0) * Math.PI / 180;
    const s = symbol.scale * scale;
    const a = Math.cos(angle) * s * (symbol.mirror ? -1 : 1);
    const b = Math.sin(angle) * s * (symbol.mirror ? -1 : 1);
    const c = -Math.sin(angle) * s, d = Math.cos(angle) * s;
    const half = SYMBOL_DESIGN_SIZE / 2;
    const matrix: Matrix = [a, b, c, d, symbol.x * scale - origin.x - half * (a + c),
      symbol.y * scale - origin.y - half * (b + d)];
    return symbolEntry(symbol.kind)!.art.flatMap((shape) =>
      (['fill', 'stroke'] as const).flatMap((mode) => shape[mode] === null ? [] : [{
        sepia: theme === 'parchment' && symbol.kind === 'castle',
        path: world(shape.path.flat(), matrix), mode,
        color: themeSymbolColor(theme, shape[mode]!),
        width: mode === 'fill' ? 0 : (shape.width ?? 2) * s,
        alpha: shape.opacity ?? 1,
      }]));
  });
}

function svgPaints(text: string): MarkerPaint[] {
  const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(xml.documentElement.localName).toBe('svg');
  return Array.from(xml.querySelectorAll('path')).filter((element) => !element.closest('defs')).flatMap((element) => {
    const tokens = (element.getAttribute('d') ?? '').match(/[MLQCZ]|[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi) ?? [];
    const matrix = element.getAttribute('transform')?.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)?.map(Number) as Matrix | undefined;
    const m = matrix ?? identity();
    const path = world(tokens.map((token) => /^[MLQCZ]$/i.test(token) ? token.toUpperCase() : Number(token)), m);
    return ['fill', 'stroke'].flatMap((mode) => {
      const color = element.getAttribute(mode);
      return !color || color === 'none' ? [] : [{
        path, mode, color,
        width: mode === 'fill' ? 0 : Number(element.getAttribute('stroke-width')) * Math.hypot(m[0], m[1]),
        alpha: Number(element.getAttribute('opacity') ?? 1) * Number(element.getAttribute(`${mode}-opacity`) ?? 1),
      }];
    });
  });
}

function same(actual: MarkerPaint[], wanted: MarkerPaint[]): void {
  expect(actual).toHaveLength(wanted.length);
  actual.forEach((paint, i) => {
    const target = wanted[i];
    expect(paint.mode).toBe(target.mode);
    if (target.sepia) {
      const channels = /^#[0-9a-f]{6}$/i.test(paint.color)
        ? [1, 3, 5].map((j) => parseInt(paint.color.slice(j, j + 2), 16))
        : /^rgba?\(([^)]+)\)$/.exec(paint.color)?.[1].split(',').slice(0, 3).map(Number);
      expect(channels).toHaveLength(3);
      const [r, g, b] = channels!;
      expect(r).toBeGreaterThanOrEqual(g);
      expect(g).toBeGreaterThanOrEqual(b);
      expect(r - g).toBeLessThanOrEqual(2 * (g - b) + 12);
      if (target.mode === 'stroke') expect(r).toBeLessThan(128);
    } else expect(paint.color).toBe(target.color);
    expect(paint.alpha).toBeCloseTo(target.alpha, 3);
    expect(paint.width).toBeCloseTo(target.width, 2);
    expect(paint.path).toHaveLength(target.path.length);
    paint.path.forEach((token, j) => {
      const value = target.path[j];
      if (typeof token === 'number' && typeof value === 'number') expect(Math.abs(token - value)).toBeLessThan(0.15);
      else expect(token).toBe(value);
    });
  });
}

function text(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read S5 SVG'));
    reader.readAsText(blob);
  });
}

describe('S5 mounted canvas and vector/raster output contracts', () => {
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
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let rec = records.get(this);
      if (!rec) { rec = recording(this); records.set(this, rec); }
      return rec.ctx;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
      encoded.push(this);
      callback(new Blob(['Marker paint contract, not pixels'], { type: 'image/png' }));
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

  it('S5 canvas PNG tiles and SVG agree on transformed marker paints depth visibility and seam coordinates with painted hover hits', async () => {
    const seam = EXPORT_TILE_SIZES[0];
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      const project = createMapProject({ width: seam + SYMBOL_DESIGN_SIZE * 2, height: SYMBOL_DESIGN_SIZE * 4 });
      project.settings.theme = theme;
      // Deliberately unsorted, including equal y/x centres and mixed pictorial art.
      project.symbols = kinds.map((kind, i) => marker(kind, seam, 124 - i * 4));
      project.symbols.push({ kind: 'castle', x: seam - 1, y: 116, scale: 1 });
      project.symbols.push(marker('big-dot', seam, 116), marker('square-dot', seam, 116));
      const saved = project.symbols.map((symbol) => ({ ...symbol }));
      const ordered = [...saved].sort((a, b) => a.y - b.y || a.x - b.x);
      store.loadProject(project);
      await settle();
      for (const hidden of [false, true, false]) {
        store.setLayerVisible('symbols', !hidden);
        await settle();
        const displayed = Array.from(fixture.nativeElement.querySelectorAll('.konvajs-content canvas')) as HTMLCanvasElement[];
        expect(displayed.length).toBeGreaterThan(0);
        const view = store.view();
        const livePaints = displayed.flatMap((canvas) => {
          expect(records.has(canvas), 'displayed canvas has a recording context').toBe(true);
          const ratio = canvas.width / parseFloat(canvas.style.width);
          expect(ratio).toBeGreaterThan(0);
          return records.get(canvas)!.paints().map((paint) => ({
            ...paint, path: world(paint.path, [1 / ratio, 0, 0, 1 / ratio, 0, 0]), width: paint.width / ratio,
          }));
        });
        same(livePaints, hidden ? [] : expected(ordered, theme, view.scale, { x: -view.x, y: -view.y }));
        await TestBed.inject(PngEncoder).encode(project, undefined, undefined, { format: 'png', scale: 2 });
        same(records.get(encoded.at(-1)!)!.paints(), hidden ? [] : expected(ordered, theme, 2));
        const png = records.get(encoded.at(-1)!)!.paints().map((paint) => ({
          ...paint, path: world(paint.path, [0.5, 0, 0, 0.5, 0, 0]), width: paint.width / 2,
        }));
        same(livePaints.map((paint) => ({
          ...paint, path: world(paint.path, [1 / view.scale, 0, 0, 1 / view.scale, -view.x / view.scale, -view.y / view.scale]),
          width: paint.width / view.scale,
        })), png);
        const job = await TestBed.inject(TileEncoder).prepareSnapshot(snapshotProject(project), undefined, undefined,
          { format: 'png', scale: 1, tileSize: seam });
        try {
          expect(job.grid.tiles.map((tile) => tile.x)).toEqual([0, seam]);
          for (const tile of job.grid.tiles) {
            await job.encodeTile(tile);
            same(records.get(encoded.at(-1)!)!.paints(), hidden ? [] : expected(ordered, theme, 1, tile));
            same(records.get(encoded.at(-1)!)!.paints().map((paint) => ({
              ...paint, path: world(paint.path, [1, 0, 0, 1, tile.x, tile.y]),
            })), png);
          }
        } finally { job.release(); }
        same(svgPaints(await text(await TestBed.inject(SvgEncoder).encode(project))),
          hidden ? [] : expected(ordered, theme));
        same(svgPaints(await text(await TestBed.inject(SvgEncoder).encode(project))), png);
        expect(project.symbols).toEqual(saved);
      }
    }
    const project = createMapProject({ width: 512, height: 512 });
    project.symbols = [
      { kind: 'castle', x: 128, y: 127, scale: 1, name: 'Behind' },
      { ...marker('double-ring', 128, 128), scale: 1, rotation: 0, mirror: false, name: 'Front ring' },
    ];
    store.loadProject(project);
    store.selectTool('select-symbol');
    await settle();
    const host = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.stage');
    expect(host).not.toBeNull();
    vi.spyOn(host!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1024, 512));
    const view = store.view();
    for (const [x, name] of [[128, 'Behind'], [133, 'Front ring'], [135, 'Behind']] as const) {
      host!.dispatchEvent(new MouseEvent('pointermove', {
        clientX: view.x + x * view.scale, clientY: view.y + 128 * view.scale, bubbles: true,
      }));
      await settle();
      expect((fixture.nativeElement as HTMLElement).querySelector('[role="tooltip"]')?.textContent).toBe(name);
      expect(store.selectedSymbolIndex()).toBe(-1);
    }
  }, 120000);
});
