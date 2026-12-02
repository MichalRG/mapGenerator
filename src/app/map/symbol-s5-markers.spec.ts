import type { Point } from './coordinates';
import { INK, type SymbolArt } from './symbol-art';
import { drawSymbol } from './symbol-render';
import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';
import { hitTestSymbol, isSymbolKind, MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE,
  SYMBOL_DESIGN_SIZE, symbolEntry, type PlacedSymbol } from './symbols';
import { MAP_THEMES, mapThemePalette, themeSymbolColor } from './themes';

const kinds = ['dot', 'big-dot', 'ringed-dot', 'double-ring', 'star-circle', 'square-dot'];
const light = '#efe6d0';
const centre = SYMBOL_DESIGN_SIZE / 2;

function marker(kind: string, scale = 1, rotation = 0, mirror = false): PlacedSymbol {
  expect(isSymbolKind(kind), `registered marker ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing marker ${kind}`);
  return { kind, x: 128, y: 128, scale, rotation, mirror };
}

function flatten(art: SymbolArt): { subpaths: Point[][]; fill: string | null; stroke: string | null; width: number }[] {
  return art.map((shape) => {
    const subpaths: Point[][] = [];
    let points: Point[] = [];
    let start = { x: 0, y: 0 };
    let current = start;
    for (const command of shape.path) {
      const op = command[0];
      if (op === 'M' || op === 'L') {
        current = { x: command[1], y: command[2] };
        if (op === 'M') {
          if (points.length) subpaths.push(points);
          points = [];
          start = current;
        }
        points.push(current);
      } else if (op === 'Z') {
        points.push(start);
        current = start;
      } else {
        const from = current;
        for (let step = 1; step <= 128; step++) {
          const t = step / 128, u = 1 - t;
          current = op === 'Q'
            ? { x: u * u * from.x + 2 * u * t * command[1] + t * t * command[3],
                y: u * u * from.y + 2 * u * t * command[2] + t * t * command[4] }
            : { x: u ** 3 * from.x + 3 * u * u * t * command[1] + 3 * u * t * t * command[3] + t ** 3 * command[5],
                y: u ** 3 * from.y + 3 * u * u * t * command[2] + 3 * u * t * t * command[4] + t ** 3 * command[6] };
          points.push(current);
        }
      }
    }
    if (points.length) subpaths.push(points);
    return { subpaths, fill: shape.fill, stroke: shape.stroke, width: shape.width ?? 2 };
  });
}

function winding(points: readonly Point[], point: Point): number {
  let count = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[j], b = points[i];
    const side = (b.x - a.x) * (point.y - a.y) - (point.x - a.x) * (b.y - a.y);
    if (a.y <= point.y && b.y > point.y && side > 0) count++;
    if (a.y > point.y && b.y <= point.y && side < 0) count--;
  }
  return count;
}

function distance(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1,
    ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}

function paintAt(art: ReturnType<typeof flatten>, x: number, y: number): string | null {
  let paint: string | null = null;
  const point = { x: x + centre, y: y + centre };
  for (const shape of art) {
    if (shape.fill && shape.subpaths.reduce((sum, points) => sum + winding(points, point), 0) !== 0) paint = shape.fill;
    if (shape.stroke && shape.subpaths.some((points) => points.some((a, i) =>
      i > 0 && distance(point, a, points[i - 1]) <= shape.width / 2))) paint = shape.stroke;
  }
  return paint;
}

function mapPoint(symbol: PlacedSymbol, x: number, y: number): Point {
  const angle = (symbol.rotation ?? 0) * Math.PI / 180;
  const localX = x * symbol.scale * (symbol.mirror ? -1 : 1);
  const localY = y * symbol.scale;
  return { x: symbol.x + localX * Math.cos(angle) - localY * Math.sin(angle),
    y: symbol.y + localX * Math.sin(angle) + localY * Math.cos(angle) };
}

describe('S5 geometric artwork and painted footprints', () => {
  it('S5 draws six compact centred theme markers and hits only their painted footprints at every transform', () => {
    const diameters = [9, 14, 17.5, 20.5, 22.5, 10];
    const probes: Record<string, readonly (readonly [number, number, string | null])[]> = {
      dot: [[0, 0, INK], [4.4, 0, INK], [4.6, 0, null], [4, 4, null]],
      'big-dot': [[0, 0, INK], [6.9, 0, INK], [7.1, 0, null], [6, 6, null]],
      'ringed-dot': [[0, 0, INK], [3.9, 0, INK], [4.1, 0, null], [6, 0, null],
        [7.15, 0, null], [7.35, 0, INK], [8.65, 0, INK], [8.85, 0, null]],
      'double-ring': [[0, 0, null], [4.15, 0, null], [4.35, 0, INK],
        [5.65, 0, INK], [5.85, 0, null], [7, 0, null], [8.65, 0, null],
        [8.85, 0, INK], [10.15, 0, INK], [10.35, 0, null]],
      'star-circle': [[0, 0, INK], [0, -6.8, INK], [0, -7.2, light],
        [8, 0, light], [0, 9.5, light], [10.3, 0, INK], [11.15, 0, INK], [11.35, 0, null]],
      'square-dot': [[0, 0, INK], [4.9, 4.9, INK], [5.1, 0, null], [0, -5.1, null]],
    };
    for (const [index, kind] of kinds.entries()) {
      const symbol = marker(kind);
      const entry = symbolEntry(kind)!;
      const art = flatten(entry.art);
      const bounds = art.map((shape) => {
        const pad = shape.stroke ? shape.width / 2 : 0;
        const points = shape.subpaths.flat();
        const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
        return [Math.min(...xs) - pad, Math.min(...ys) - pad,
          Math.max(...xs) + pad, Math.max(...ys) + pad];
      });
      const minX = Math.min(...bounds.map((b) => b[0])), maxX = Math.max(...bounds.map((b) => b[2]));
      const minY = Math.min(...bounds.map((b) => b[1])), maxY = Math.max(...bounds.map((b) => b[3]));
      expect(maxX - minX, `${kind} width`).toBeCloseTo(diameters[index], 2);
      expect(maxY - minY, `${kind} height`).toBeCloseTo(diameters[index], 2);
      expect((minX + maxX) / 2).toBeCloseTo(centre, 3);
      expect((minY + maxY) / 2).toBeCloseTo(centre, 3);
      for (const shape of entry.art) {
        if (shape.fill !== null) expect([INK, ...(kind === 'star-circle' ? [light] : [])]).toContain(shape.fill);
        if (shape.stroke !== null) {
          expect(shape.stroke).toBe(INK);
          expect(shape.width ?? 2).toBe(1.5);
        }
        expect(shape.opacity ?? 1).toBe(1);
      }
      for (const [x, y, color] of probes[kind]) expect(paintAt(art, x, y), `${kind} ${x},${y}`).toBe(color);
      if (kind !== 'star-circle' && kind !== 'square-dot') {
        for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 12) {
          for (const [radius, , color] of probes[kind].filter((probe) => probe[1] === 0)) {
            expect(paintAt(art, Math.cos(angle) * radius, Math.sin(angle) * radius),
              `${kind} radial paint at ${radius}, ${angle}`).toBe(color);
          }
        }
      }
      // Check the five tips and the five intervening valleys independently of the path commands.
      if (kind === 'star-circle') {
        for (let i = 0; i < 10; i++) {
          const angle = -Math.PI / 2 + i * Math.PI / 5;
          expect(paintAt(art, Math.cos(angle) * 6.8, Math.sin(angle) * 6.8))
            .toBe(i % 2 === 0 ? INK : light);
          expect(paintAt(art, Math.cos(angle) * 3.1, Math.sin(angle) * 3.1)).toBe(INK);
        }
      }
      const hitProbes = [...probes[kind].map(([x, y, color]) => [x, y, color !== null] as const),
        [25, 25, false] as const];
      const edges: Record<string, number[]> = {
        dot: [4.5], 'big-dot': [7], 'ringed-dot': [4, 7.25, 8.75],
        'double-ring': [4.25, 5.75, 8.75, 10.25], 'star-circle': [11.25], 'square-dot': [5],
      };
      for (const radius of edges[kind]) hitProbes.push([radius, 0, true]);
      for (const scale of [MIN_SYMBOL_SCALE, 1, MAX_SYMBOL_SCALE]) {
        for (const rotation of [0, 37, -180]) {
          for (const mirror of [false, true]) {
            const transformed = { ...symbol, scale, rotation, mirror };
            for (const [x, y, hit] of hitProbes)
              expect(hitTestSymbol([transformed], mapPoint(transformed, x, y)),
                `${kind} scale=${scale} angle=${rotation} mirror=${mirror} ${x},${y}`).toBe(hit ? 0 : -1);
          }
        }
        for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
          const writer = new SvgDocumentWriter(256, 256, 'Marker');
          const context = new SvgRecordingContext(writer, () => null, () => null);
          drawSymbol(context, { ...symbol, scale }, theme);
          const xml = new DOMParser().parseFromString(writer.finish().join(''), 'image/svg+xml');
          const paths = Array.from(xml.querySelectorAll('path'));
          expect(paths.length).toBeGreaterThan(0);
          const paints = paths.flatMap((path) => ['fill', 'stroke'].flatMap((paint) => {
            const color = path.getAttribute(paint);
            return color && color !== 'none' ? [color] : [];
          }));
          expect(paints).toContain(mapThemePalette(theme).ink);
          for (const color of paints) expect([mapThemePalette(theme).ink,
            ...(kind === 'star-circle' ? [themeSymbolColor(theme, light)] : [])]).toContain(color);
          for (const path of paths) {
            const values = path.getAttribute('transform')?.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)?.map(Number);
            expect(values, 'drawing carries its map transform').toBeDefined();
            expect(values![0]).toBe(scale);
            expect(values![3]).toBe(scale);
            expect(values![4] + centre * scale).toBe(symbol.x);
            expect(values![5] + centre * scale).toBe(symbol.y);
            if (path.getAttribute('stroke') !== 'none') {
              const stroke = path.getAttribute('stroke');
              if (stroke) expect(Number(path.getAttribute('stroke-width')) * scale).toBe(1.5 * scale);
            }
          }
        }
      }
    }
    for (const kind of ['castle', 'custom'] as const) {
      const target = { kind, ...(kind === 'custom' ? { asset: 'test-icon' } : {}),
        x: 128, y: 128, scale: 1, rotation: 37, mirror: true };
      expect(hitTestSymbol([target], mapPoint(target, 31.9, 31.9))).toBe(0);
      expect(hitTestSymbol([target], mapPoint(target, 32.1, 0))).toBe(-1);
    }
  });
});
