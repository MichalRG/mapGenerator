import { parchmentSymbolArt } from './parchment-symbol-art';
import { INK, type PathCommand, type SymbolShape } from './symbol-art';
import { SKETCHED_ADDITION_KINDS } from './symbol-categories';
import { symbolThumbnail } from './symbol-render';
import { SYMBOL_DESIGN_SIZE, symbolEntry, type SymbolKind } from './symbols';

type Point = readonly [number, number];

const SKETCHED_MOUNTAINS: readonly SymbolKind[] = ['sketched-peak', 'sketched-range', 'sketched-ridge'];

function art(kind: SymbolKind) {
  const entry = symbolEntry(kind);
  expect(entry, kind).toBeDefined();
  return entry!;
}

/** Every coordinate in a path, control points included. */
function coordinates(path: readonly PathCommand[]): Point[] {
  return path.flatMap((command) => {
    const values = command.slice(1) as number[];
    const points: Point[] = [];
    for (let i = 0; i < values.length; i += 2) points.push([values[i], values[i + 1]]);
    return points;
  });
}

/** Subpaths flattened to polylines; quadratic curves are sampled. */
function polylines(path: readonly PathCommand[]): Point[][] {
  const lines: Point[][] = [];
  let current: Point[] = [];
  for (const command of path) {
    const previous = current[current.length - 1];
    if (command[0] === 'M') lines.push((current = [[command[1], command[2]]]));
    else if (command[0] === 'L') current.push([command[1], command[2]]);
    else if (command[0] === 'Q') {
      for (let step = 1; step <= 16; step++) {
        const t = step / 16, u = 1 - t;
        current.push([
          u * u * previous[0] + 2 * u * t * command[1] + t * t * command[3],
          u * u * previous[1] + 2 * u * t * command[2] + t * t * command[4],
        ]);
      }
    } else if (command[0] === 'Z') current.push(current[0]);
    else throw new Error(`Unexpected ${command[0]} command`);
  }
  return lines;
}

function insidePolygon([x, y]: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distanceToPolygon([x, y]: Point, polygon: readonly Point[]): number {
  let best = Infinity;
  for (let i = 1; i < polygon.length; i++) {
    const [ax, ay] = polygon[i - 1], [bx, by] = polygon[i];
    const lengthSquared = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = lengthSquared ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / lengthSquared)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
  }
  return best;
}

/** Inside the union of the filled faces, allowing half a unit for points drawn on an edge. */
function insideSilhouette(point: Point, faces: readonly SymbolShape[]): boolean {
  return faces.some((face) =>
    polylines(face.path).some((polygon) => insidePolygon(point, polygon) || distanceToPolygon(point, polygon) <= 0.5));
}

describe('Sketched mountains, Sea snake, horses and Mine artwork', () => {
  it('stays inside the design box with a fill, an ink stroke and a non-empty thumbnail', () => {
    expect([...SKETCHED_ADDITION_KINDS]).toEqual([...SKETCHED_MOUNTAINS, 'sea-snake', 'horse', 'horse-herd', 'mine', 'storm-cloud', 'tornado', 'volcano', 'sheep', 'cow']);
    for (const kind of SKETCHED_ADDITION_KINDS) {
      const entry = art(kind);
      expect(entry.art.some((shape) => shape.fill !== null), `${kind} fill`).toBe(true);
      expect(entry.art.some((shape) => shape.stroke === INK), `${kind} ink stroke`).toBe(true);
      for (const shape of entry.art) {
        expect(shape.path[0][0], `${kind} path starts with M`).toBe('M');
        for (const [x, y] of coordinates(shape.path)) {
          expect(x >= 0 && x <= SYMBOL_DESIGN_SIZE && y >= 0 && y <= SYMBOL_DESIGN_SIZE, `${kind} point ${x},${y}`).toBe(true);
          expect(Number.isFinite(x) && Number.isFinite(y), `${kind} finite point`).toBe(true);
        }
      }
      const thumbnail = symbolThumbnail(entry);
      expect(thumbnail.length, `${kind} thumbnail`).toBe(entry.art.length);
      expect(thumbnail.every((path) => path.d.trim().length > 0), `${kind} thumbnail paths`).toBe(true);
    }
  });

  it('draws every mountain hatch with positive length inside the filled silhouette', () => {
    for (const kind of SKETCHED_MOUNTAINS) {
      const shapes = art(kind).art;
      const faces = shapes.filter((shape) => shape.fill !== null);
      // Hatches and lit-side ticks are the 0.9-wide brown strokes; 0.8-wide ground marks sit below the base.
      const hatches = shapes.filter((shape) => shape.fill === null && shape.stroke !== INK && shape.width === 0.9);
      expect(hatches.length, `${kind} hatch shapes`).toBeGreaterThan(0);
      for (const hatch of hatches) {
        const lines = polylines(hatch.path);
        expect(lines.length, `${kind} hatch strokes`).toBeGreaterThanOrEqual(5);
        for (const [start, end] of lines) {
          expect(Math.hypot(end[0] - start[0], end[1] - start[1]), `${kind} hatch ${start}`).toBeGreaterThan(0);
          const middle: Point = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
          for (const point of [start, middle, end])
            expect(insideSilhouette(point, faces), `${kind} hatch point ${point} inside`).toBe(true);
        }
      }
    }
  });

  it('gives the Sea snake the same brown Parchment body as the Sea serpent', () => {
    const fills = (kind: SymbolKind) =>
      parchmentSymbolArt(kind, art(kind).art).map((shape) => shape.fill).filter((fill) => fill !== null);
    expect(fills('sea-serpent')).toContain('#8e7757');
    expect(fills('sea-snake')).toContain('#8e7757');
  });

  it('draws one horse, and a herd of three differently coated horses with the front one largest', () => {
    // A horse body is the only long outlined silhouette in each figure.
    const bodies = (kind: SymbolKind) => art(kind).art.filter((shape) => shape.fill !== null && shape.stroke === INK && shape.path.length > 25);
    const bounds = (shape: SymbolShape) => {
      const ys = coordinates(shape.path).map(([, y]) => y);
      return { top: Math.min(...ys), bottom: Math.max(...ys) };
    };
    expect(bodies('horse').length).toBe(1);
    const herd = bodies('horse-herd');
    expect(herd.length).toBe(3);
    expect(new Set(herd.map((shape) => shape.fill)).size).toBe(3);
    const [back1, back2, front] = herd.map(bounds);
    for (const back of [back1, back2]) {
      expect(front.bottom - front.top).toBeGreaterThan(back.bottom - back.top);
      expect(front.bottom).toBeGreaterThan(back.bottom);
    }
    const parchmentBodies = new Set(parchmentSymbolArt('horse-herd', art('horse-herd').art)
      .filter((shape) => shape.fill !== null && shape.path.length > 25).map((shape) => shape.fill));
    expect(parchmentBodies.size, 'herd coats stay apart on Parchment').toBe(3);
  });

  it('draws the Mine opening inside its hillside between two timber posts under a lintel', () => {
    const shapes = art('mine').art;
    const [hill] = shapes;
    const opening = shapes.find((shape) => shape.fill === INK);
    expect(opening).toBeDefined();
    for (const point of coordinates(opening!.path)) expect(insideSilhouette(point, [hill]), `opening ${point}`).toBe(true);
    const openingXs = coordinates(opening!.path).map(([x]) => x);
    const openingTop = Math.min(...coordinates(opening!.path).map(([, y]) => y));
    const timber = shapes.filter((shape) => shape !== hill && shape.fill !== null && shape.fill !== INK &&
      coordinates(shape.path).some(([, y]) => y <= openingTop));
    const timberXs = timber.flatMap((shape) => coordinates(shape.path).map(([x]) => x));
    expect(Math.min(...timberXs)).toBeLessThan(Math.min(...openingXs));
    expect(Math.max(...timberXs)).toBeGreaterThan(Math.max(...openingXs));
  });
});
