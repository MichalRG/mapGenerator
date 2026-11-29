import { TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { CELL_SIZE } from './map-project';
import { MAX_PATH_POINTS } from './paths';
import { shapeWorldRiverCourse } from './world-river-course';
import { WorldRiverIndex } from './world-river-index';
import { WORLD_MOUNTAIN_MIN } from './world-relief';
import type { WorldRiverGrid } from './world-rivers';

function length(points: readonly Point[]): number {
  return points
    .slice(1)
    .reduce(
      (sum, b, i) => sum + Math.hypot(b.x - points[i].x, b.y - points[i].y),
      0,
    );
}

function turns(points: readonly Point[]): {
  longestRun: number;
  signs: number[];
} {
  let previous: Point | undefined,
    run = 0,
    longestRun = 0;
  const signs: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const vector = {
      x: points[i].x - points[i - 1].x,
      y: points[i].y - points[i - 1].y,
    };
    const distance = Math.hypot(vector.x, vector.y);
    if (!distance) continue;
    const angle = previous
      ? Math.atan2(
          previous.x * vector.y - previous.y * vector.x,
          previous.x * vector.x + previous.y * vector.y,
        )
      : 0;
    if (Math.abs(angle) >= (5 * Math.PI) / 180) {
      longestRun = Math.max(longestRun, run);
      run = 0;
      signs.push(Math.sign(angle));
    }
    run += distance;
    previous = vector;
  }
  return { longestRun: Math.max(longestRun, run), signs };
}

function along(points: readonly Point[], fraction: number): Point {
  let remaining = length(points) * fraction;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      distance = Math.hypot(b.x - a.x, b.y - a.y);
    if (distance && remaining <= distance) {
      return {
        x: a.x + ((b.x - a.x) * remaining) / distance,
        y: a.y + ((b.y - a.y) * remaining) / distance,
      };
    }
    remaining -= distance;
  }
  return points[points.length - 1];
}

function straightFixture(
  mountains: boolean,
  water: boolean,
): { grid: WorldRiverGrid; route: number[]; end: Point } {
  const side = 1024,
    columns = Math.ceil(side / CELL_SIZE);
  const grid: WorldRiverGrid = {
    width: side,
    height: side,
    columns,
    rows: columns,
    cellSize: CELL_SIZE,
    terrain: new Uint8Array(columns * columns).fill(TerrainCode.Land),
    elevation: new Uint16Array(columns * columns).fill(
      mountains ? WORLD_MOUNTAIN_MIN : 25000,
    ),
    wetness: new Uint16Array(columns * columns).fill(950),
    temperature: new Uint16Array(columns * columns).fill(400),
  };
  const route = Array.from(
    { length: Math.floor(columns * 0.8) },
    (_, i) =>
      (i + Math.floor(columns * 0.08)) * columns + Math.floor(columns / 2),
  );
  const last = route[route.length - 1];
  if (water) grid.terrain[last] = TerrainCode.Water;
  const end = {
    x: ((last % columns) + 0.5) * CELL_SIZE,
    y: (Math.floor(last / columns) + 0.5) * CELL_SIZE,
  };
  return { grid, route, end };
}

describe('GN3c final river geometry', () => {
  it('GN3c seeded courses satisfy sinuosity and accumulated straight-run limits with downstream mountain-damped bends', () => {
    let upstream = 0,
      downstream = 0,
      mountainDownstream = 0,
      samples = 0;
    const outputs: string[] = [];
    for (const seed of [1, 42, 137]) {
      const low = straightFixture(false, true),
        high = straightFixture(true, true);
      const a = shapeWorldRiverCourse(seed, low.grid, low.route, low.end);
      const b = shapeWorldRiverCourse(seed, high.grid, high.route, high.end);
      expect(a, `Lowland route, seed ${seed}`).not.toBeNull();
      expect(b, `Mountain route, seed ${seed}`).not.toBeNull();
      if (!a || !b)
        throw new Error(
          'An open straight-route fixture must support a shaped course',
        );
      expect(shapeWorldRiverCourse(seed, low.grid, low.route, low.end)).toEqual(
        a,
      );
      outputs.push(JSON.stringify(a.points));
      for (const course of [a, b]) {
        const chord = Math.hypot(
          course.points[0].x - low.end.x,
          course.points[0].y - low.end.y,
        );
        expect(chord).toBeGreaterThan(0);
        expect
          .soft(length(course.points) / chord, `Sinuosity, seed ${seed}`)
          .toBeGreaterThanOrEqual(1.15 - 1e-8);
        expect(course.points.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
        expect(course.points[course.points.length - 1]).toEqual(low.end);
        const measured = turns(course.points);
        expect
          .soft(measured.longestRun, `Straight run, seed ${seed}`)
          .toBeLessThanOrEqual(0.04 * low.grid.width + 1e-8);
        expect
          .soft(
            measured.signs.some(
              (sign, i) => i > 0 && sign !== measured.signs[i - 1],
            ),
            `Alternating significant turns, seed ${seed}`,
          )
          .toBe(true);
      }
      for (let i = 0; i <= 20; i++) {
        upstream += (along(a.points, 0.15 + i * 0.01).x - low.end.x) ** 2;
        downstream += (along(a.points, 0.65 + i * 0.01).x - low.end.x) ** 2;
        mountainDownstream +=
          (along(b.points, 0.65 + i * 0.01).x - low.end.x) ** 2;
        samples++;
      }
      const dry = straightFixture(false, false);
      const branch = shapeWorldRiverCourse(seed, dry.grid, dry.route, dry.end);
      expect(
        branch,
        'The same connected Land supports a tributary ending at a fixed dry junction',
      ).not.toBeNull();
      if (!branch) throw new Error('Dry course omitted');
      expect(branch.points[branch.points.length - 1]).toEqual(dry.end);
      expect
        .soft(
          Math.max(...branch.points.map((p) => Math.abs(p.x - dry.end.x))),
          'Viable meanders are not confined to the superseded 0.45-cell corridor',
        )
        .toBeGreaterThan(0.45 * CELL_SIZE);
    }
    expect(new Set(outputs).size).toBeGreaterThan(1);
    expect(Math.sqrt(downstream / samples)).toBeGreaterThan(
      Math.sqrt(upstream / samples),
    );
    expect(Math.sqrt(mountainDownstream / samples)).toBeLessThan(
      Math.sqrt(downstream / samples),
    );
    const side = straightFixture(false, false).grid.width;
    expect(
      turns([
        { x: 0, y: 0 },
        { x: side / 2, y: 0 },
      ]).longestRun,
    ).toBeCloseTo(side / 2, 8);
    expect(
      turns(
        Array.from({ length: 21 }, (_, i) => ({ x: (i * side) / 40, y: 0 })),
      ).longestRun,
    ).toBeCloseTo(side / 2, 8);
  }, 120000);

  it('GN3c full-course clearance rejects parallel interiors in both orders and admits the exact distance boundary', () => {
    for (const side of [512, 1024, 8192]) {
      const d = Math.max(0.03 * side, 6 * CELL_SIZE);
      const a = [
        { x: 0, y: 0 },
        { x: 20 * d, y: 0 },
      ];
      const b = [
        { x: 5 * d, y: 10 * d },
        { x: 5 * d, y: d / 2 },
        { x: 15 * d, y: d / 2 },
      ];
      for (const [first, second] of [
        [a, b],
        [b, a],
      ]) {
        const index = new WorldRiverIndex(d);
        index.add(0, first, null);
        expect
          .soft(index.conflicts(second, null), `Interior conflict at D=${d}`)
          .toBe(true);
      }
      const boundary = [
        { x: 5 * d, y: d },
        { x: 15 * d, y: d },
      ];
      for (const [first, second] of [
        [a, boundary],
        [boundary, a],
      ]) {
        const index = new WorldRiverIndex(d);
        index.add(0, first, null);
        expect
          .soft(
            index.conflicts(second, null),
            `Clearance exactly D=${d} is legal`,
          )
          .toBe(false);
      }
    }
  });

  it('GN3c confluence clearance exempts only both local arc windows and never crossings or shared segments', () => {
    const d = Math.max(0.03 * 512, 6 * CELL_SIZE);
    const point = { x: 12 * d, y: 0 };
    const receiver = [
      { x: 0, y: 0 },
      { x: 24 * d, y: 0 },
    ];
    const junction = { receiver: 0, point };
    const index = new WorldRiverIndex(d);
    index.add(0, receiver, null);
    const legal = [{ x: point.x, y: 12 * d }, point];
    expect(index.conflicts(legal, junction)).toBe(false);
    const shallow = [
      { x: point.x, y: 12 * d },
      { x: 6 * d, y: 12 * d },
      { x: 6 * d, y: d / 3 },
      point,
    ];
    expect
      .soft(
        index.conflicts(shallow, junction),
        'The final segment straddles 2D; its distant shallow approach is not exempt',
      )
      .toBe(true);
    const parallel = [
      { x: 18 * d, y: 12 * d },
      { x: 18 * d, y: d / 3 },
      { x: 14 * d, y: d / 3 },
      point,
    ];
    expect
      .soft(
        index.conflicts(parallel, junction),
        'Nearby parallel reaches outside the receiver window are not exempt',
      )
      .toBe(true);
    expect(
      index.conflicts(
        [{ x: 6 * d, y: 6 * d }, { x: 6 * d, y: -6 * d }, point],
        junction,
      ),
    ).toBe(true);
    expect(
      index.conflicts(
        [{ x: 6 * d, y: 6 * d }, { x: 6 * d, y: 0 }, point],
        junction,
      ),
    ).toBe(true);
    index.add(1, legal, junction);
    expect(
      index.conflicts([{ x: point.x + 8 * d, y: 8 * d }, point], junction),
    ).toBe(false);
  });
});
