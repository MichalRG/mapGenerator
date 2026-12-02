import { TestBed } from '@angular/core/testing';
import { createMapProject, type MapProject } from '../map/map-project';
import { drawSymbols, type SymbolContext } from '../map/symbol-render';
import {
  isSymbolKind,
  symbolEntry,
  SYMBOL_DESIGN_SIZE,
  type PlacedSymbol,
} from '../map/symbols';
import { MAP_THEMES, themeSymbolColor, type MapTheme } from '../map/themes';
import { EditorStore } from './editor-store';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

type VariantPaint = {
  sepia?: boolean;
  hatches?: boolean;
  path: (string | number)[];
  mode: 'fill' | 'stroke';
  color: string;
  width: number;
};
type Transform = { sx: number; sy: number; x: number; y: number };
const seam = SYMBOL_DESIGN_SIZE * 2;
const roster = [
  'mountain-trio',
  'snowy-peak',
  'hill',
  'conifer-group',
  'deciduous-group',
  'dead-tree',
  'hamlet',
  'town',
];

function placed(
  kind: string,
  x: number,
  y: number,
  scale: number,
): PlacedSymbol {
  expect(isSymbolKind(kind), `S2 registered kind ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing S2 kind ${kind}`);
  return { kind, x, y, scale };
}

function fixtureProject(theme: MapTheme, kinds = roster): MapProject {
  const project = createMapProject({ width: seam * 2, height: seam });
  project.settings.theme = theme;
  project.symbols = kinds.map((kind, i) =>
    placed(
      kind,
      seam + ((i % 3) - 1) * 4,
      seam / 2 + (kinds.length - i) * 2,
      i % 2 === 0 ? 0.5 : 2,
    ),
  );
  project.symbols.splice(2, 0, placed('mountain', seam - 4, seam / 2, 1));
  return project;
}

function transformed(
  path: readonly (string | number)[],
  matrix: Transform,
): (string | number)[] {
  const result: (string | number)[] = [];
  let coordinate = 0;
  for (const token of path) {
    if (typeof token === 'string') {
      result.push(token);
      coordinate = 0;
    } else {
      const x = coordinate++ % 2 === 0;
      result.push(
        Math.round(
          (token * (x ? matrix.sx : matrix.sy) + (x ? matrix.x : matrix.y)) *
            1e6,
        ) /
          1e6 +
          0,
      );
    }
  }
  return result;
}

function expectedPaints(
  symbols: readonly PlacedSymbol[],
  theme: MapTheme,
  offsetX = 0,
  offsetY = 0,
): VariantPaint[] {
  return symbols.flatMap((symbol) => {
    const entry = symbolEntry(symbol.kind);
    expect(entry, symbol.kind).toBeDefined();
    if (!entry) throw new Error(`Missing artwork ${symbol.kind}`);
    const matrix = {
      sx: symbol.scale,
      sy: symbol.scale,
      x: symbol.x - (SYMBOL_DESIGN_SIZE / 2) * symbol.scale - offsetX,
      y: symbol.y - (SYMBOL_DESIGN_SIZE / 2) * symbol.scale - offsetY,
    };
    return entry.art.flatMap((shape): VariantPaint[] => {
      const path = transformed(shape.path.flat(), matrix);
      const result: VariantPaint[] = [];
      if (shape.fill !== null)
        result.push({
          path,
          sepia: theme === 'parchment',
          hatches: theme === 'parchment' && ['mountain', 'mountain-range', 'mountain-trio', 'snowy-peak', 'hill', 'conifer', 'deciduous', 'conifer-group', 'deciduous-group', 'dead-tree', 'jungle-tree', 'palm-tree'].includes(symbol.kind),
          mode: 'fill',
          color: themeSymbolColor(theme, shape.fill),
          width: 0,
        });
      if (shape.stroke !== null)
        result.push({
          path,
          sepia: theme === 'parchment',
          hatches: theme === 'parchment' && ['mountain', 'mountain-range', 'mountain-trio', 'snowy-peak', 'hill', 'conifer', 'deciduous', 'conifer-group', 'deciduous-group', 'dead-tree', 'jungle-tree', 'palm-tree'].includes(symbol.kind),
          mode: 'stroke',
          color: themeSymbolColor(theme, shape.stroke),
          width: (shape.width ?? 2) * symbol.scale,
        });
      return result;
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
function same(actual: VariantPaint[], wanted: VariantPaint[]): VariantPaint[] {
  const remaining = actual.slice();
  const extras: VariantPaint[] = [];
  for (const target of wanted) {
    const index = remaining.findIndex((paint) => paint.mode === target.mode &&
      paint.width === target.width && JSON.stringify(paint.path) === JSON.stringify(target.path));
    expect(index, 'original source geometry stays exact and in depth order').toBeGreaterThanOrEqual(0);
    extras.push(...remaining.splice(0, index));
    const paint = remaining.shift()!;
    if (target.sepia) sepia(paint.color, target.color);
    else expect(paint.color).toBe(target.color);
  }
  extras.push(...remaining);
  if (!wanted.some((paint) => paint.hatches)) expect(extras).toEqual([]);
  for (const paint of extras) {
    expect(paint.mode).toBe('stroke');
    expect(paint.width).toBeGreaterThan(0);
    expect(paint.path).not.toContain('Z');
    expect(paint.path.filter((token) => typeof token === 'number').length).toBeGreaterThanOrEqual(4);
    sepia(paint.color, '#000000');
  }
  return extras;
}

function recording(canvas?: HTMLCanvasElement): {
  ctx: CanvasRenderingContext2D;
  paints: VariantPaint[];
} {
  const paints: VariantPaint[] = [];
  let path: (string | number)[] = [];
  let matrix: Transform = { sx: 1, sy: 1, x: 0, y: 0 };
  const state: Record<string, unknown> = {
    canvas,
    lineWidth: 1,
    fillStyle: '#000000',
    strokeStyle: '#000000',
  };
  const stack: { matrix: Transform; state: Record<string, unknown> }[] = [];
  const buffer = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const methods: Record<string, (...args: number[]) => unknown> = {
    save: () => {
      stack.push({ matrix: { ...matrix }, state: { ...state } });
    },
    restore: () => {
      const saved = stack.pop();
      if (!saved) throw new Error('Unbalanced context restore');
      matrix = saved.matrix;
      Object.assign(state, saved.state);
    },
    translate: (x, y) => {
      matrix.x += x * matrix.sx;
      matrix.y += y * matrix.sy;
    },
    scale: (x, y) => {
      matrix.sx *= x;
      matrix.sy *= y;
    },
    beginPath: () => {
      path = [];
    },
    fill: () => {
      paints.push({
        path: path.slice(),
        mode: 'fill',
        color: String(state['fillStyle']),
        width: 0,
      });
    },
    stroke: () => {
      paints.push({
        path: path.slice(),
        mode: 'stroke',
        color: String(state['strokeStyle']),
        width: Number(state['lineWidth']) * matrix.sx,
      });
    },
    createImageData: buffer,
    getImageData: (_x, _y, width, height) => buffer(width, height),
  };
  for (const [name, letter] of [
    ['moveTo', 'M'],
    ['lineTo', 'L'],
    ['quadraticCurveTo', 'Q'],
    ['bezierCurveTo', 'C'],
    ['closePath', 'Z'],
  ]) {
    methods[name] = (...args) => {
      path.push(...transformed([letter, ...args], matrix));
    };
  }
  const ctx = new Proxy(state, {
    get: (target, key) => {
      if (key in target) return target[String(key)];
      if (key === 'measureText') return () => ({ width: 8 });
      if (key === 'createPattern') return () => ({});
      return methods[String(key)] ?? (() => undefined);
    },
    set: (target, key, value) => {
      target[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, paints };
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read S2 SVG'));
    reader.readAsText(blob);
  });
}

function svgPaints(text: string): VariantPaint[] {
  const document = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(document.documentElement.localName).toBe('svg');
  return Array.from(document.querySelectorAll('path'))
    .filter((path) => !path.closest('defs'))
    .map((path) => {
      const tokens =
        (path.getAttribute('d') ?? '').match(
          /[MLQCZ]|[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi,
        ) ?? [];
      const commands = tokens.map((token) =>
        /^[MLQCZ]$/i.test(token) ? token.toUpperCase() : Number(token),
      );
      const value = path.getAttribute('transform');
      let matrix: Transform = { sx: 1, sy: 1, x: 0, y: 0 };
      if (value) {
        const numbers = value
          .match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)
          ?.map(Number);
        expect(value).toMatch(/^matrix\(/);
        expect(numbers?.length).toBe(6);
        const [sx, b, c, sy, x, y] = numbers!;
        expect([b, c]).toEqual([0, 0]);
        matrix = { sx, sy, x, y };
      }
      const stroke = path.getAttribute('stroke');
      return {
        path: transformed(commands, matrix),
        mode: stroke && stroke !== 'none' ? 'stroke' : 'fill',
        color:
          stroke && stroke !== 'none' ? stroke : path.getAttribute('fill')!,
        width:
          stroke && stroke !== 'none'
            ? Number(path.getAttribute('stroke-width')) * matrix.sx
            : 0,
      };
    });
}

describe('S2 variant drawing and export contracts', () => {
  let records: Map<HTMLCanvasElement, ReturnType<typeof recording>>;
  let encoded: HTMLCanvasElement[];
  beforeEach(() => {
    records = new Map();
    encoded = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let record = records.get(this);
        if (!record) {
          record = recording(this);
          records.set(this, record);
        }
        return record.ctx;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        encoded.push(this);
        callback(
          new Blob(['S2 recording, not raster pixels'], { type: 'image/png' }),
        );
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('S2 mixed depth winners govern drawing Select and Erase independently of scale and insertion order', () => {
    const fixtures = [
      [placed('hill', 100, 105, 0.5), placed('mountain', 100, 100, 2)],
      [placed('town', 105, 100, 0.5), placed('village', 100, 100, 2)],
      [placed('conifer', 100, 100, 2), placed('dead-tree', 100, 100, 0.5)],
    ];
    for (const [i, symbols] of fixtures.entries()) {
      const winner = i === 2 ? symbols[1] : symbols[0];
      const loser = i === 2 ? symbols[0] : symbols[1];
      const rec = recording();
      drawSymbols(rec.ctx, symbols, 'coloured');
      same(rec.paints, expectedPaints([loser, winner], 'coloured'));
      const project = createMapProject({ width: 256, height: 256 });
      project.symbols = symbols.map((symbol) => ({ ...symbol }));
      const store = new EditorStore();
      store.loadProject(project);
      store.selectTool('select-symbol');
      store.selectSymbolAt({ x: 102, y: 102 });
      expect(store.project.symbols[store.selectedSymbolIndex()]).toEqual(
        winner,
      );
      store.endSymbolDrag();
      store.selectTool('erase-symbol');
      store.eraseSymbolAt({ x: 102, y: 102 });
      expect(store.project.symbols).toEqual([loser]);
      store.undo();
      expect(store.project.symbols).toEqual(symbols);
    }
  });

  it('S2 PNG adjacent tiles and SVG preserve variant paths transforms paint and depth in every theme', async () => {
    // Exercise the recorder with supported art first so missing S2 registration cannot hide fixture errors.
    for (const kinds of [
      ['castle', 'tower', 'bridge', 'ship', 'port', 'village', 'camp', 'city'],
      roster,
    ]) {
      for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
        const project = fixtureProject(theme, kinds);
        const original = project.symbols.slice();
        // This fixture's y values are strictly decreasing; insertion order is deliberately the reverse of depth.
        const variantsInDepthOrder = original
          .filter((symbol) => symbol.kind !== 'mountain')
          .reverse();
        const depthOrder = [
          original.find((symbol) => symbol.kind === 'mountain')!,
          ...variantsInDepthOrder,
        ];
        const expected = expectedPaints(depthOrder, theme);
        await TestBed.inject(PngEncoder).encode(project);
        const png = records.get(encoded.at(-1)!)!.paints;
        same(png, expected);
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
            same(records.get(encoded.at(-1)!)!.paints,
              expectedPaints(depthOrder, theme, tile.x, tile.y));
            same(records.get(encoded.at(-1)!)!.paints.map((paint) => ({
              ...paint, path: transformed(paint.path, { sx: 1, sy: 1, x: tile.x, y: tile.y }),
            })), png);
          }
        } finally {
          job.release();
        }
        const text = await readBlob(
          await TestBed.inject(SvgEncoder).encode(project),
        );
        same(svgPaints(text), expected);
        same(svgPaints(text), png);
        expect(project.symbols).toEqual(original);
        project.symbols.forEach((symbol, index) =>
          expect(symbol).toBe(original[index]),
        );
      }
    }
  });
});
