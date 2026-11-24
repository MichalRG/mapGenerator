import { MIN_BRUSH_RADIUS, rasterizeSegment } from './brush';
import type { Point } from './coordinates';
import { createMapProject, type MapProject } from './map-project';

type Shape = 'hard' | 'soft' | 'rough';
type Grid = Pick<MapProject, 'columns' | 'rows' | 'cellSize'>;
const raster: (
  grid: Grid,
  from: Point,
  to: Point,
  radius: number,
  shape?: Shape,
) => number[] = rasterizeSegment;

function centre(grid: Grid, index: number): Point {
  return {
    x: ((index % grid.columns) + 0.5) * grid.cellSize,
    y: (Math.floor(index / grid.columns) + 0.5) * grid.cellSize,
  };
}

function distance(point: Point, from: Point, to: Point): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = dx * dx + dy * dy;
  const t =
    length === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            ((point.x - from.x) * dx + (point.y - from.y) * dy) / length,
          ),
        );
  return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
}

function capsule(grid: Grid, from: Point, to: Point, radius: number): number[] {
  return Array.from({ length: grid.columns * grid.rows }, (_, i) => i).filter(
    (i) => distance(centre(grid, i), from, to) <= radius,
  );
}

function density(indices: Set<number>, candidates: number[]): number {
  expect(candidates.length).toBeGreaterThan(0);
  return candidates.filter((i) => indices.has(i)).length / candidates.length;
}

describe('B1 shape coverage', () => {
  const grid = createMapProject({ width: 640, height: 512 });
  const origin = { x: 258, y: 258 };
  const radius = 120;

  it('B1 hard keeps the inclusive ordered capsule and invalid-input contract', () => {
    for (const [from, to, size] of [
      [origin, origin, 0],
      [origin, origin, 4],
      [origin, origin, 120],
      [{ x: -12, y: 3 }, { x: 629, y: 499 }, 19.5],
      [{ x: 2, y: 2 }, { x: 98, y: 2 }, 8],
    ] as const) {
      const expected = capsule(grid, from, to, size);
      expect(raster(grid, from, to, size)).toEqual(expected);
      expect(raster(grid, from, to, size, 'hard')).toEqual(expected);
    }
    const boundary = { x: 10, y: 2 };
    const index =
      Math.floor(boundary.y / grid.cellSize) * grid.columns +
      Math.floor(boundary.x / grid.cellSize);
    expect(raster(grid, { x: 2, y: 2 }, { x: 2, y: 2 }, 8, 'hard')).toContain(
      index,
    );
    for (const shape of ['hard', 'soft', 'rough'] as const) {
      for (const size of [-1, NaN, Infinity, -Infinity]) {
        expect(raster(grid, origin, origin, size, shape)).toEqual([]);
      }
      for (const value of [NaN, Infinity, -Infinity]) {
        for (const point of [
          { x: value, y: 2 },
          { x: 2, y: value },
        ]) {
          expect(raster(grid, point, origin, radius, shape)).toEqual([]);
          expect(raster(grid, origin, point, radius, shape)).toEqual([]);
        }
      }
    }
  });

  it('B1 soft dab has a solid core and progressively thinner whole-cell annuli', () => {
    const painted = new Set(raster(grid, origin, origin, radius, 'soft'));
    const hard = capsule(grid, origin, origin, radius);
    const band = (low: number, high: number) =>
      hard.filter((i) => {
        const d = distance(centre(grid, i), origin, origin) / radius;
        return d >= low && d < high;
      });
    expect(density(painted, band(0, 0.25))).toBe(1);
    const fractions = [
      density(painted, band(0.55, 0.7)),
      density(painted, band(0.7, 0.85)),
      density(painted, band(0.85, 1)),
    ];
    expect(fractions[0]).toBeGreaterThanOrEqual(fractions[1]);
    expect(fractions[1]).toBeGreaterThan(fractions[2]);
    expect(fractions[2]).toBeGreaterThan(0);
    expect(fractions[2]).toBeLessThan(1);
    expect([...painted].every(Number.isInteger)).toBe(true);
  });

  it('B1 soft drag retains a continuous core and a thinning side fringe', () => {
    const from = { x: 130, y: 258 };
    const to = { x: 510, y: 258 };
    const painted = new Set(raster(grid, from, to, radius, 'soft'));
    const hard = capsule(grid, from, to, radius);
    const side = (low: number, high: number) =>
      hard.filter((i) => {
        const p = centre(grid, i);
        const d = Math.abs(p.y - from.y) / radius;
        return p.x >= from.x && p.x <= to.x && d >= low && d < high;
      });
    expect(density(painted, side(0, 0.25))).toBe(1);
    expect(density(painted, side(0.55, 0.75))).toBeGreaterThan(
      density(painted, side(0.8, 1)),
    );
    expect(density(painted, side(0.8, 1))).toBeGreaterThan(0);
    expect(density(painted, side(0.8, 1))).toBeLessThan(1);
  });

  it('B1 rough dab has a filled core and a spatially coherent ragged contour', () => {
    const painted = new Set(raster(grid, origin, origin, radius, 'rough'));
    const hard = capsule(grid, origin, origin, radius);
    expect(
      density(
        painted,
        hard.filter(
          (i) => distance(centre(grid, i), origin, origin) < radius * 0.25,
        ),
      ),
    ).toBe(1);
    const sectors = Array.from({ length: 24 }, () => 0);
    for (const i of painted) {
      const p = centre(grid, i);
      const angle =
        (Math.atan2(p.y - origin.y, p.x - origin.x) + 2 * Math.PI) %
        (2 * Math.PI);
      const sector = Math.min(
        sectors.length - 1,
        Math.floor((angle / (2 * Math.PI)) * sectors.length),
      );
      sectors[sector] = Math.max(sectors[sector], distance(p, origin, origin));
    }
    expect(Math.max(...sectors) - Math.min(...sectors)).toBeGreaterThan(
      grid.cellSize * 2,
    );
    const fringe = hard.filter((i) => {
      const p = centre(grid, i);
      const d = distance(p, origin, origin);
      return (
        d > radius * 0.6 &&
        d < radius * 0.95 &&
        (i % grid.columns) + 1 < grid.columns &&
        distance(centre(grid, i + 1), origin, origin) < radius * 0.95
      );
    });
    const agreement =
      fringe.filter((i) => painted.has(i) === painted.has(i + 1)).length /
      fringe.length;
    expect(agreement).toBeGreaterThan(0.75);
  });

  it('B1 rough drag keeps its core connected and varies its side reach', () => {
    const from = { x: 130, y: 258 };
    const to = { x: 510, y: 258 };
    const painted = new Set(raster(grid, from, to, radius, 'rough'));
    const hard = capsule(grid, from, to, radius);
    expect(
      density(
        painted,
        hard.filter((i) => distance(centre(grid, i), from, to) < radius * 0.25),
      ),
    ).toBe(1);
    const reaches: number[] = [];
    for (
      let col = Math.ceil(from.x / grid.cellSize);
      (col + 0.5) * grid.cellSize < to.x;
      col++
    ) {
      let reach = 0;
      for (let row = 0; row < grid.rows; row++) {
        const i = row * grid.columns + col;
        const p = centre(grid, i);
        if (p.y >= from.y && painted.has(i))
          reach = Math.max(reach, p.y - from.y);
      }
      reaches.push(reach);
    }
    expect(Math.max(...reaches) - Math.min(...reaches)).toBeGreaterThan(
      grid.cellSize * 2,
    );
  });

  it('B1 shaped coverage clips corners and edges without wrapping and paints minimum dabs', () => {
    const small = createMapProject({ width: 100, height: 60 });
    const spots = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 0, y: 60 },
      { x: 100, y: 60 },
      { x: 50, y: 0 },
      { x: 100, y: 30 },
      { x: 50, y: 60 },
      { x: 0, y: 30 },
    ];
    for (const shape of ['soft', 'rough'] as const) {
      for (const from of spots) {
        for (const to of [from, { x: 50, y: 30 }]) {
          const eligible = new Set(capsule(small, from, to, 19));
          const result = raster(small, from, to, 19, shape);
          expect(result.length).toBeGreaterThan(0);
          expect(
            result.every(
              (i, j) => eligible.has(i) && (j === 0 || result[j - 1] < i),
            ),
          ).toBe(true);
        }
      }
      const p = centre(small, small.columns + 1);
      expect(raster(small, p, p, MIN_BRUSH_RADIUS, shape)).toContain(
        small.columns + 1,
      );
    }
  });
});
