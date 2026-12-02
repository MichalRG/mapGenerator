import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { createMapProject, type MapProject } from '../map/map-project';
import { INK } from '../map/symbol-art';
import { drawSymbols } from '../map/symbol-render';
import {
  isSymbolKind,
  SYMBOL_DESIGN_SIZE,
  symbolEntry,
  type PlacedSymbol,
} from '../map/symbols';
import { MAP_THEMES, mapThemePalette, type MapTheme } from '../map/themes';
import { EditorStore } from './editor-store';
import { MapCanvas } from './map-canvas/map-canvas';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

type SeaMatrix = [number, number, number, number, number, number];
interface SeaPaint {
  sepia?: boolean;
  hatches?: boolean;
  path: (string | number)[];
  mode: 'fill' | 'stroke';
  color: string;
  width: number;
}
const sea = ['sailing-ship', 'big-fish', 'whirlpool'];
const identity = (): SeaMatrix => [1, 0, 0, 1, 0, 0];
const rounded = (value: number): number => Number(value.toFixed(5)) + 0;

function multiply(m: SeaMatrix, n: SeaMatrix): SeaMatrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function pathInWorld(
  path: readonly (string | number)[],
  matrix: SeaMatrix,
): (string | number)[] {
  const result: (string | number)[] = [];
  for (let index = 0; index < path.length;) {
    const token = path[index++];
    if (typeof token === 'string') result.push(token);
    else {
      const y = Number(path[index++]);
      result.push(
        rounded(matrix[0] * token + matrix[2] * y + matrix[4]),
        rounded(matrix[1] * token + matrix[3] * y + matrix[5]),
      );
    }
  }
  return result;
}

function recording(canvas?: HTMLCanvasElement) {
  const paints: SeaPaint[] = [];
  let path: (string | number)[] = [];
  let matrix = identity();
  let state: Record<string, unknown> = {
    canvas,
    lineWidth: 1,
    fillStyle: '#000000',
    strokeStyle: '#000000',
  };
  const stack: { matrix: SeaMatrix; state: Record<string, unknown> }[] = [];
  const append = (command: string, coordinates: number[]) =>
    path.push(...pathInWorld([command, ...coordinates], matrix));
  const paint = (mode: 'fill' | 'stroke') =>
    paints.push({
      path: path.slice(),
      mode,
      color: String(state[mode === 'fill' ? 'fillStyle' : 'strokeStyle']),
      width:
        mode === 'fill'
          ? 0
          : rounded(
              Number(state['lineWidth']) * Math.hypot(matrix[0], matrix[1]),
            ),
    });
  const buffer = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const methods: Record<string, (...args: number[]) => unknown> = {
    save: () => stack.push({ matrix: [...matrix], state: { ...state } }),
    restore: () => {
      const previous = stack.pop();
      if (!previous) throw new Error('Unbalanced Sea context restore');
      matrix = previous.matrix;
      state = previous.state;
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
      matrix = multiply(matrix, values as SeaMatrix);
    },
    setTransform: (...values) => {
      matrix = values as SeaMatrix;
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

function placed(kind: string, x: number, y: number, scale = 1): PlacedSymbol {
  expect(isSymbolKind(kind), `registered drawing ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing drawing ${kind}`);
  return { kind, x, y, scale };
}

function color(theme: MapTheme, value: string): string {
  if (theme === 'coloured') return value;
  if (value.toLowerCase() === INK.toLowerCase())
    return mapThemePalette(theme).ink;
  if (theme === 'parchment') return value;
  const channels = [1, 3, 5].map((start) =>
    parseInt(value.slice(start, start + 2), 16),
  );
  const grey = Math.round(
    channels[0] * 0.299 + channels[1] * 0.587 + channels[2] * 0.114,
  );
  return '#' + grey.toString(16).padStart(2, '0').repeat(3);
}

function expectedPaints(
  ordered: readonly PlacedSymbol[],
  theme: MapTheme,
  factor = 1,
  origin = { x: 0, y: 0 },
): SeaPaint[] {
  return ordered.flatMap((symbol) => {
    const entry = symbolEntry(symbol.kind);
    if (!entry) throw new Error(`Missing expected art ${symbol.kind}`);
    const half = SYMBOL_DESIGN_SIZE / 2;
    const angle = ((symbol.rotation ?? 0) * Math.PI) / 180;
    const scale = symbol.scale * factor;
    const mirror = symbol.mirror ? -1 : 1;
    const a = Math.cos(angle) * scale * mirror;
    const b = Math.sin(angle) * scale * mirror;
    const c = -Math.sin(angle) * scale;
    const d = Math.cos(angle) * scale;
    const matrix: SeaMatrix = [
      a,
      b,
      c,
      d,
      symbol.x * factor - origin.x - half * (a + c),
      symbol.y * factor - origin.y - half * (b + d),
    ];
    return entry.art.flatMap((shape): SeaPaint[] => {
      const path = pathInWorld(shape.path.flat(), matrix);
      const result: SeaPaint[] = [];
      if (shape.fill !== null)
        result.push({
          path,
          sepia: theme === 'parchment',
          hatches: theme === 'parchment' && symbol.kind === 'mountain',
          mode: 'fill',
          color: color(theme, shape.fill),
          width: 0,
        });
      if (shape.stroke !== null)
        result.push({
          path,
          sepia: theme === 'parchment',
          hatches: theme === 'parchment' && symbol.kind === 'mountain',
          mode: 'stroke',
          color: color(theme, shape.stroke),
          width: rounded((shape.width ?? 2) * scale),
        });
      return result;
    });
  });
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read Sea SVG'));
    reader.readAsText(blob);
  });
}

function svgPaints(text: string): SeaPaint[] {
  const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(xml.documentElement.localName).toBe('svg');
  const result: SeaPaint[] = [];
  for (const element of Array.from(xml.querySelectorAll('path'))) {
    if (element.closest('defs, pattern, clipPath')) continue;
    const tokens =
      (element.getAttribute('d') ?? '').match(
        /[MLQCZ]|[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi,
      ) ?? [];
    const commands = tokens.map((token) =>
      /^[MLQCZ]$/i.test(token) ? token.toUpperCase() : Number(token),
    );
    const transform = element.getAttribute('transform');
    let matrix = identity();
    if (transform) {
      expect(transform).toMatch(/^matrix\(/);
      const values = transform
        .match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)
        ?.map(Number);
      expect(values).toHaveLength(6);
      matrix = values as SeaMatrix;
    }
    const path = pathInWorld(commands, matrix);
    const fill = element.getAttribute('fill');
    const stroke = element.getAttribute('stroke');
    if (fill && fill !== 'none')
      result.push({ path, mode: 'fill', color: fill, width: 0 });
    if (stroke && stroke !== 'none')
      result.push({
        path,
        mode: 'stroke',
        color: stroke,
        width: rounded(
          Number(element.getAttribute('stroke-width')) *
            Math.hypot(matrix[0], matrix[1]),
        ),
      });
  }
  return result;
}

function assertPaints(
  actual: SeaPaint[],
  expected: SeaPaint[],
  tolerance = 0.00002,
): void {
  if (expected.some((paint) => paint.hatches)) {
    const remaining = actual.slice();
    const extras: SeaPaint[] = [];
    actual = expected.map((target) => {
      const index = remaining.findIndex((paint) => paint.mode === target.mode &&
        paint.path.length === target.path.length && paint.path.every((token, j) =>
          typeof token === 'number' && typeof target.path[j] === 'number'
            ? Math.abs(token - Number(target.path[j])) <= tolerance : token === target.path[j]));
      expect(index, 'original geometry and depth order survive added hatches').toBeGreaterThanOrEqual(0);
      extras.push(...remaining.splice(0, index));
      return remaining.shift()!;
    });
    extras.push(...remaining);
    for (const paint of extras) {
      expect(paint.mode).toBe('stroke');
      expect(paint.width).toBeGreaterThan(0);
      expect(paint.path).not.toContain('Z');
      expect(paint.path.filter((token) => typeof token === 'number').length).toBeGreaterThanOrEqual(4);
      sepia(paint.color, '#000000');
    }
  }
  expect(actual).toHaveLength(expected.length);
  actual.forEach((paint, index) => {
    const target = expected[index];
    expect(paint.mode).toBe(target.mode);
    if (target.sepia) sepia(paint.color, target.color);
    else expect(paint.color).toBe(target.color);
    expect(Math.abs(paint.width - target.width)).toBeLessThanOrEqual(tolerance);
    expect(paint.path).toHaveLength(target.path.length);
    paint.path.forEach((token, coordinate) => {
      const wanted = target.path[coordinate];
      if (typeof token === 'number' && typeof wanted === 'number')
        expect(
          Math.abs(token - wanted),
          `paint ${index}, coordinate ${coordinate}`,
        ).toBeLessThanOrEqual(tolerance);
      else expect(token).toBe(wanted);
    });
  });
}
function sepia(color: string, source: string): void {
  const rgb = (value: string): number[] => /^#[0-9a-f]{6}$/i.test(value)
    ? [1, 3, 5].map((j) => parseInt(value.slice(j, j + 2), 16))
    : /^rgba?\(([^)]+)\)$/.exec(value)?.[1].split(',').slice(0, 3).map(Number) ?? [];
  expect(rgb(color)).toHaveLength(3);
  const [r, g, b] = rgb(color);
  expect(r).toBeGreaterThanOrEqual(g);
  expect(g).toBeGreaterThanOrEqual(b);
  expect(r - g).toBeLessThanOrEqual(2 * (g - b) + 12);
  if (Math.max(...rgb(source)) < 96) expect(r).toBeLessThan(128);
}

describe('S3 Sea drawing and output contracts', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let records: Map<HTMLCanvasElement, ReturnType<typeof recording>>;
  let encoded: HTMLCanvasElement[];

  beforeEach(async () => {
    records = new Map();
    encoded = [];
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(null);
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    fixture = TestBed.createComponent(MapCanvas);
    fixture.detectChanges();
    await fixture.whenStable();
    getContext.mockImplementation(function (this: HTMLCanvasElement) {
      let record = records.get(this);
      if (!record) {
        record = recording(this);
        records.set(this, record);
      }
      return record.ctx;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        encoded.push(this);
        callback(
          new Blob(['Sea drawing recorder, not raster pixels'], {
            type: 'image/png',
          }),
        );
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
  });

  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('S3 distinct filled Sea art obeys depth ties and rotated Select Erase without reordering records', () => {
    checkDepth(
      [placed('ship', 100, 105, 0.5), placed('mountain', 100, 100, 2)],
      0,
    );
    const designs = ['ship', ...sea].map((kind) => {
      const entry = symbolEntry(kind);
      expect(entry, `64-unit artwork ${kind}`).toBeDefined();
      if (!entry) throw new Error(`Missing ${kind}`);
      expect(entry.art.some((shape) => shape.fill !== null)).toBe(true);
      expect(entry.art.some((shape) => shape.stroke === INK)).toBe(true);
      return JSON.stringify(entry.art.map((shape) => shape.path));
    });
    expect(new Set(designs).size).toBe(designs.length);
    const seaFixtures = [
      [placed('sailing-ship', 100, 105, 0.5), placed('ship', 100, 100, 2)],
      [placed('big-fish', 105, 100, 0.5), placed('mountain', 100, 100, 2)],
      [placed('ship', 100, 100, 2), placed('whirlpool', 100, 100, 0.5)],
    ];
    seaFixtures.forEach((records, index) => checkDepth(records, index));

    function checkDepth(records: PlacedSymbol[], index: number): void {
      records.forEach((record) => {
        record.rotation = 45;
        record.mirror = true;
      });
      const winner = index === 2 ? records[1] : records[0];
      const loser = index === 2 ? records[0] : records[1];
      const saved = records.map((record) => ({ ...record }));
      const references = records.slice();
      const rec = recording();
      drawSymbols(rec.ctx, records, 'coloured');
      assertPaints(rec.paints, expectedPaints([loser, winner], 'coloured'));
      expect(records).toEqual(saved);
      records.forEach((record, position) =>
        expect(record).toBe(references[position]),
      );
      const project = createMapProject({ width: 256, height: 256 });
      project.symbols = records.map((record) => ({ ...record }));
      store.loadProject(project);
      // The winner's rotated top corner is outside its unrotated design box.
      const half = (SYMBOL_DESIGN_SIZE * winner.scale) / 2;
      const point = { x: winner.x, y: winner.y - half * Math.SQRT2 * 0.9 };
      store.selectTool('select-symbol');
      store.selectSymbolAt(point);
      expect(store.project.symbols[store.selectedSymbolIndex()]).toEqual(
        winner,
      );
      store.endSymbolDrag();
      store.selectTool('erase-symbol');
      store.eraseSymbolAt(point);
      expect(store.project.symbols).toEqual([loser]);
      store.undo();
      expect(store.project.symbols).toEqual(saved);
    }
  });

  it('S3 live canvas PNG both tile origins and SVG preserve Sea geometry transforms order and theme paint', async () => {
    const seam = EXPORT_TILE_SIZES[0];
    for (const kinds of [['ship', 'mountain', 'village'], sea]) {
      for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
        const project: MapProject = createMapProject({
          width: seam + SYMBOL_DESIGN_SIZE * 2,
          height: SYMBOL_DESIGN_SIZE * 3,
        });
        project.settings.theme = theme;
        const symbols = [
          { ...placed(kinds[0], seam, 110, 1.35), rotation: 30, mirror: true },
          { ...placed(kinds[1], seam, 100, 1), rotation: -45 },
          { ...placed(kinds[2], seam + 4, 100, 1), rotation: 45, mirror: true },
          placed('ship', seam - 4, 100, 1),
        ];
        project.symbols = symbols;
        const original = symbols.map((symbol) => ({ ...symbol }));
        const references = symbols.slice();
        const depthOrder = [symbols[3], symbols[1], symbols[2], symbols[0]];
        const expected = expectedPaints(depthOrder, theme);
        expect(expected.length).toBeGreaterThan(0);
        store.loadProject(project);
        const live = recording();
        (
          fixture.componentInstance as unknown as {
            drawSymbolLayer(context: CanvasRenderingContext2D): void;
          }
        ).drawSymbolLayer(live.ctx);
        assertPaints(live.paints, expected);
        await TestBed.inject(PngEncoder).encode(project, undefined, undefined, {
          format: 'png',
          scale: 2,
        });
        assertPaints(
          records.get(encoded.at(-1)!)!.paints,
          expectedPaints(depthOrder, theme, 2),
        );
        const png = records.get(encoded.at(-1)!)!.paints.map((paint) => ({
          ...paint, path: pathInWorld(paint.path, [0.5, 0, 0, 0.5, 0, 0]), width: rounded(paint.width / 2),
        }));
        assertPaints(live.paints, png);
        const job = await TestBed.inject(TileEncoder).prepareSnapshot(
          snapshotProject(project),
          undefined,
          undefined,
          {
            format: 'png',
            scale: 1,
            tileSize: seam,
          },
        );
        try {
          expect(job.grid.tiles.map((tile) => tile.x)).toEqual([0, seam]);
          for (const tile of job.grid.tiles) {
            await job.encodeTile(tile);
            assertPaints(
              records.get(encoded.at(-1)!)!.paints,
              expectedPaints(depthOrder, theme, 1, tile),
            );
            assertPaints(records.get(encoded.at(-1)!)!.paints.map((paint) => ({
              ...paint, path: pathInWorld(paint.path, [1, 0, 0, 1, tile.x, tile.y]),
            })), png);
          }
          for (const symbol of symbols.slice(0, kinds.length)) {
            const ownPaint = expectedPaints([symbol], theme);
            const xCoordinates = ownPaint.flatMap((paint) => {
              const values = paint.path.filter(
                (value): value is number => typeof value === 'number',
              );
              return values.filter((_value, index) => index % 2 === 0);
            });
            expect(
              Math.min(...xCoordinates),
              `${symbol.kind} crosses left of seam`,
            ).toBeLessThan(seam);
            expect(
              Math.max(...xCoordinates),
              `${symbol.kind} crosses right of seam`,
            ).toBeGreaterThan(seam);
          }
        } finally {
          job.release();
        }
        const svg = svgPaints(
          await readBlob(await TestBed.inject(SvgEncoder).encode(project)),
        );
        // SVG intentionally rounds serialized coordinates and matrices.
        assertPaints(svg, expected, 0.15);
        assertPaints(svg, png, 0.15);
        expect(project.symbols).toEqual(original);
        project.symbols.forEach((symbol, index) =>
          expect(symbol).toBe(references[index]),
        );
      }
    }
  });
});
