/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { BiomeCode, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { validateGenerationOptions } from './generation-options';
import { generateLandmass } from './landmass';
import { CELL_SIZE } from './map-project';
import {
  MAX_PATH_POINTS,
  MAX_PATHS,
  MAX_PATH_WIDTH,
  MIN_PATH_POINTS,
  MIN_PATH_WIDTH,
  type PlacedPath,
} from './paths';
import { buildWorldDrainage } from './world-drainage';
import type { assignWorldClimateBiomes } from './world-biomes';
import {
  addRiverWetness,
  buildWorldClimateFields,
} from './world-climate-fields';
import { WORLD_MOUNTAIN_MIN } from './world-relief';
import { buildWorldRivers, type WorldRiverGrid } from './world-rivers';

interface Course {
  points: Point[];
  length: number;
}
type ShapeCourse = (
  seed: number,
  grid: WorldRiverGrid,
  route: readonly number[],
  end: Point,
) => Course | null;
interface Junction {
  receiver: number;
  point: Point;
}
interface RiverIndex {
  conflicts(points: readonly Point[], junction: Junction | null): boolean;
  add(reach: number, points: readonly Point[], junction: Junction | null): void;
}
interface IndexApi {
  WorldRiverIndex: new (clearance: number) => RiverIndex;
}

// The missing future shaping seam uses the real base simplifier, not a mocked
// "natural" result. RED therefore measures base geometry rather than an import error.
function sourceApi<T>(
  relative: string,
  exposeBaseSimplifier = false,
  captureReserved?: (biome: Uint8Array) => void,
): T {
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function load(file: string): Record<string, unknown> {
    const hit = cache.get(file);
    if (hit) return hit.exports;
    const module = { exports: {} as Record<string, unknown> };
    cache.set(file, module);
    const source =
      readFileSync(file, 'utf8') +
      (exposeBaseSimplifier && file === resolve('src/app/map/world-rivers.ts')
        ? '\nexport { simplify as baseSimplify };\n'
        : '');
    const compiled = ts.transpileModule(source, {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    runInNewContext(
      compiled,
      {
        module,
        exports: module.exports,
        Uint8Array,
        Uint16Array,
        Uint32Array,
        Int32Array,
        Float32Array,
        Float64Array,
        require: (id: string) => {
          if (!id.startsWith('.'))
            throw new Error(`Nonlocal dependency: ${id}`);
          return load(
            resolve(dirname(file), id.endsWith('.ts') ? id : id + '.ts'),
          );
        },
      },
      { filename: file },
    );
    if (captureReserved && file === resolve('src/app/map/world-biomes.ts')) {
      const assign = module.exports[
        'assignWorldClimateBiomes'
      ] as typeof assignWorldClimateBiomes;
      module.exports['assignWorldClimateBiomes'] = (
        ...args: Parameters<typeof assignWorldClimateBiomes>
      ) => {
        captureReserved(args[1].biome.slice());
        return assign(...args);
      };
    }
    return module.exports;
  }
  return load(resolve(relative)) as unknown as T;
}
function shaper(): ShapeCourse {
  const file = 'src/app/map/world-river-course.ts';
  if (existsSync(file)) {
    return sourceApi<{ shapeWorldRiverCourse: ShapeCourse }>(file)
      .shapeWorldRiverCourse;
  }
  const { baseSimplify } = sourceApi<{
    baseSimplify(
      grid: WorldRiverGrid,
      route: number[],
      pins: Set<number>,
    ): Point[];
  }>('src/app/map/world-rivers.ts', true);
  return (_seed, g, route, end) => {
    const points = baseSimplify(
      g,
      [...route],
      new Set([route[0], route[route.length - 1]]),
    );
    if (points.length > MAX_PATH_POINTS) return null;
    points[points.length - 1] = { ...end };
    return {
      points,
      length: polylineLength(route.map((cell) => center(g, cell))),
    };
  };
}
function grid(columns = 192, rows = 144): WorldRiverGrid {
  const g: WorldRiverGrid = {
    columns,
    rows,
    width: columns * CELL_SIZE - 1,
    height: rows * CELL_SIZE - 1,
    cellSize: CELL_SIZE,
    terrain: new Uint8Array(columns * rows).fill(TerrainCode.Land),
    elevation: new Uint16Array(columns * rows),
    wetness: new Uint16Array(columns * rows).fill(950),
    temperature: new Uint16Array(columns * rows).fill(400),
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      g.elevation[i] = Math.floor(55000 - (35000 * r) / (rows - 1));
      if (r === rows - 1) {
        g.terrain[i] = TerrainCode.Sea;
        g.elevation[i] = 0;
      }
    }
  }
  return g;
}
function center(g: WorldRiverGrid, cell: number): Point {
  const x = (cell % g.columns) * g.cellSize;
  const y = Math.floor(cell / g.columns) * g.cellSize;
  return {
    x: (x + Math.min(g.width, x + g.cellSize)) / 2,
    y: (y + Math.min(g.height, y + g.cellSize)) / 2,
  };
}
function cellAt(g: WorldRiverGrid, p: Point): number {
  return (
    Math.min(g.rows - 1, Math.floor(p.y / g.cellSize)) * g.columns +
    Math.min(g.columns - 1, Math.floor(p.x / g.cellSize))
  );
}
function distance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t =
    dx || dy
      ? Math.max(
          0,
          Math.min(
            1,
            ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy),
          ),
        )
      : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function courseDistance(p: Point, points: readonly Point[]): number {
  return Math.min(...points.slice(1).map((b, i) => distance(p, points[i], b)));
}
function polylineLength(points: readonly Point[]): number {
  return points
    .slice(1)
    .reduce(
      (sum, b, i) => sum + Math.hypot(b.x - points[i].x, b.y - points[i].y),
      0,
    );
}
function checkShape(g: WorldRiverGrid, points: Point[]): void {
  const shorter = Math.min(g.width, g.height),
    first = points[0],
    last = points[points.length - 1];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  expect(polylineLength(points)).toBeGreaterThanOrEqual(0.08 * shorter);
  expect(chord).toBeGreaterThan(0);
  expect(polylineLength(points) / chord).toBeGreaterThanOrEqual(1.15 - 1e-8);
  let previous: Point | undefined,
    run = 0,
    longest = 0;
  const signs: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const vector = {
      x: points[i].x - points[i - 1].x,
      y: points[i].y - points[i - 1].y,
    };
    const size = Math.hypot(vector.x, vector.y);
    if (!size) continue;
    const turn = previous
      ? Math.atan2(
          previous.x * vector.y - previous.y * vector.x,
          previous.x * vector.x + previous.y * vector.y,
        )
      : 0;
    if (Math.abs(turn) >= (5 * Math.PI) / 180) {
      longest = Math.max(longest, run);
      run = 0;
      signs.push(Math.sign(turn));
    }
    run += size;
    previous = vector;
  }
  expect(Math.max(longest, run)).toBeLessThanOrEqual(0.04 * shorter + 1e-8);
  expect(signs.some((sign, i) => i > 0 && sign !== signs[i - 1])).toBe(true);
}
function along(points: readonly Point[], fraction: number): Point {
  let left = polylineLength(points) * fraction;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= length && length > 0) {
      return {
        x: a.x + ((b.x - a.x) * left) / length,
        y: a.y + ((b.y - a.y) * left) / length,
      };
    }
    left -= length;
  }
  return points[points.length - 1];
}
function requireCourse(
  shape: ShapeCourse,
  seed: number,
  g: WorldRiverGrid,
  route: number[],
  end = center(g, route[route.length - 1]),
): Course {
  const result = shape(seed, g, route, end);
  expect(
    result,
    'A short viable corridor must retain a whole course',
  ).not.toBeNull();
  if (!result) throw new Error('Viable course omitted');
  return result;
}
function limits(g: WorldRiverGrid, points: readonly Point[]): void {
  expect(points.length).toBeGreaterThanOrEqual(MIN_PATH_POINTS);
  expect(points.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
  for (const p of points) {
    expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThanOrEqual(g.width);
    expect(p.y).toBeLessThanOrEqual(g.height);
  }
}
function walk(g: WorldRiverGrid, seed: number, source: number): number[] {
  const drainage = Reflect.apply(buildWorldDrainage, undefined, [
    g,
    seed,
  ]) as Int32Array;
  const seen = new Set<number>(),
    result = [source];
  let current = source;
  while (g.terrain[current] === TerrainCode.Land) {
    expect(seen.has(current), 'Drainage must be acyclic').toBe(false);
    seen.add(current);
    const next = drainage[current];
    expect(next).toBeGreaterThanOrEqual(0);
    expect(next).toBeLessThan(g.terrain.length);
    const dx = (next % g.columns) - (current % g.columns);
    const dy = Math.floor(next / g.columns) - Math.floor(current / g.columns);
    expect(Math.max(Math.abs(dx), Math.abs(dy))).toBe(1);
    if (dx && dy) {
      expect(g.terrain[current + dx]).toBe(TerrainCode.Land);
      expect(g.terrain[current + dy * g.columns]).toBe(TerrainCode.Land);
      expect(g.terrain[next]).toBe(TerrainCode.Land);
    }
    current = next;
    result.push(current);
  }
  expect([TerrainCode.Sea, TerrainCode.Water]).toContain(g.terrain[current]);
  return result;
}
function valley(): WorldRiverGrid {
  const g = grid();
  for (let r = 0; r < g.rows - 1; r++)
    for (let c = 0; c < g.columns; c++)
      g.elevation[r * g.columns + c] =
        36000 - r * 140 + Math.abs(c - Math.floor(g.columns / 2)) * 260;
  return g;
}
function mouths(g: WorldRiverGrid, paths: PlacedPath[]): number {
  return new Set(
    paths
      .filter(
        (path) =>
          g.terrain[cellAt(g, path.points[path.points.length - 1])] !==
          TerrainCode.Land,
      )
      .map((path) => {
        const end = path.points[path.points.length - 1];
        return `${end.x},${end.y}`;
      }),
  ).size;
}
function checkClearance(paths: PlacedPath[], clearance: number): void {
  const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
  const pieces = (points: Point[], junction: Point | undefined) => {
    const arc = [0];
    for (let i = 1; i < points.length; i++)
      arc.push(
        arc[i - 1] +
          Math.hypot(
            points[i].x - points[i - 1].x,
            points[i].y - points[i - 1].y,
          ),
      );
    const at = junction
      ? arc[points.findIndex((p) => same(p, junction))]
      : undefined;
    return points.slice(1).flatMap((b, i) => {
      const a = points[i],
        size = arc[i + 1] - arc[i];
      if (!size) return [];
      const cuts = [
        arc[i],
        arc[i + 1],
        ...(at === undefined
          ? []
          : [at - 2 * clearance, at + 2 * clearance].filter(
              (n) => n > arc[i] && n < arc[i + 1],
            )),
      ].sort((a, b) => a - b);
      const interpolate = (n: number): Point => ({
        x: a.x + ((b.x - a.x) * (n - arc[i])) / size,
        y: a.y + ((b.y - a.y) * (n - arc[i])) / size,
      });
      return cuts.slice(1).map((end, k) => ({
        a: interpolate(cuts[k]),
        b: interpolate(end),
        local:
          at !== undefined &&
          Math.abs((cuts[k] + end) / 2 - at) < 2 * clearance,
      }));
    });
  };
  for (let i = 0; i < paths.length; i++)
    for (let j = 0; j < i; j++) {
      const a = paths[i].points,
        b = paths[j].points;
      const junction = [a[a.length - 1], b[b.length - 1]].find(
        (p) => a.some((v) => same(v, p)) && b.some((v) => same(v, p)),
      );
      let nearest = Infinity;
      for (const x of pieces(a, junction))
        for (const y of pieces(b, junction)) {
          if (x.local && y.local) continue;
          nearest = Math.min(
            nearest,
            distance(x.a, y.a, y.b),
            distance(x.b, y.a, y.b),
            distance(y.a, x.a, x.b),
            distance(y.b, x.a, x.b),
          );
        }
      expect(
        nearest,
        `Courses ${i} and ${j} outside the shared arc windows`,
      ).toBeGreaterThanOrEqual(clearance - 1e-6);
    }
  checkIntersections(paths);
}
function checkMainWidths(g: WorldRiverGrid, paths: PlacedPath[]): void {
  const receivers = paths.map((path, i) => {
    const end = path.points[path.points.length - 1];
    return paths
      .slice(0, i)
      .findIndex((earlier) =>
        earlier.points.some((p) => p.x === end.x && p.y === end.y),
      );
  });
  const roots = receivers.map((receiver, i) => {
    let root = receiver < 0 ? i : receiver;
    while (receivers[root] >= 0) root = receivers[root];
    return root;
  });
  for (let i = 0; i < paths.length; i++) {
    if (roots[i] !== i) continue;
    const routedLength = polylineLength(
      walk(g, 42, cellAt(g, paths[i].points[0])).map((cell) => center(g, cell)),
    );
    const heads = roots.filter((root) => root === i).length;
    expect(paths[i].width).toBeCloseTo(
      Math.min(32, 2 + routedLength / 400 + Math.sqrt(heads - 1) * 1.5),
      6,
    );
  }
}

describe('GN3b natural World river acceptance', () => {
  it('GN3b distance weighted seeded drainage chooses legal diagonals and preserves basin outlets', () => {
    function choice(
      cardinalDrop: number,
      diagonalDrop: number,
      blocked = false,
    ): { g: WorldRiverGrid; source: number } {
      const g = grid(7, 7),
        source = 3 * g.columns + 3;
      g.elevation.fill(50000);
      for (let c = 0; c < g.columns; c++)
        g.elevation[(g.rows - 1) * g.columns + c] = 0;
      g.elevation[source] = 30000;
      g.elevation[source + 1] = 30000 - cardinalDrop;
      g.elevation[source + g.columns + 1] = 30000 - diagonalDrop;
      g.elevation[source + g.columns] = 30000;
      g.elevation[5 * g.columns + 4] = 1000;
      if (blocked) g.terrain[source + g.columns] = TerrainCode.Water;
      return { g, source };
    }
    const diagonal = choice(100, 200);
    const first = Reflect.apply(buildWorldDrainage, undefined, [
      diagonal.g,
      42,
    ]) as Int32Array;
    expect(
      first[diagonal.source],
      'The larger distance-adjusted diagonal drop must win',
    ).toBe(diagonal.source + diagonal.g.columns + 1);
    const cardinal = choice(100, 120);
    expect(
      (
        Reflect.apply(buildWorldDrainage, undefined, [
          cardinal.g,
          42,
        ]) as Int32Array
      )[cardinal.source],
    ).toBe(cardinal.source + 1);
    const tied = choice(99, 140),
      choices = new Set<number>();
    for (const seed of [1, 7, 19, 42, 73, 137, 511, 20261116]) {
      const d = Reflect.apply(buildWorldDrainage, undefined, [
        tied.g,
        seed,
      ]) as Int32Array;
      expect([tied.source + 1, tied.source + tied.g.columns + 1]).toContain(
        d[tied.source],
      );
      choices.add(d[tied.source]);
      const blocked = choice(99, 140, true);
      const b = Reflect.apply(buildWorldDrainage, undefined, [
        blocked.g,
        seed,
      ]) as Int32Array;
      expect(b[blocked.source]).not.toBe(
        blocked.source + blocked.g.columns + 1,
      );
    }
    expect(
      choices.size,
      'Comparable eligible directions must respond to seed',
    ).toBeGreaterThan(1);
    for (const water of [TerrainCode.Sea, TerrainCode.Water]) {
      const basin = grid(15, 15);
      basin.terrain.fill(TerrainCode.Land);
      basin.elevation.fill(45000);
      basin.terrain[basin.terrain.length - 1] = water;
      basin.elevation[basin.terrain.length - 1] = 0;
      for (let r = 4; r < 11; r++)
        for (let c = 4; c < 11; c++)
          basin.elevation[r * basin.columns + c] = 2000;
      const terrain = basin.terrain.slice(),
        elevation = basin.elevation.slice();
      for (const source of [0, 7 * basin.columns + 7, basin.columns * 12 + 12])
        walk(basin, 42, source);
      expect(basin.terrain).toEqual(terrain);
      expect(basin.elevation).toEqual(elevation);
    }
    const pass = grid(9, 9);
    pass.elevation.fill(60000);
    for (let r = 0; r < pass.rows; r++)
      pass.elevation[r * pass.columns + 4] = 45000 - r * 4000;
    pass.elevation[2 * pass.columns + 3] = 50000;
    expect(walk(pass, 42, 2 * pass.columns + 3)).toContain(
      4 * pass.columns + 4,
    );
    for (const reason of ['outlet', 'sea']) {
      const g = grid(16, 16);
      if (reason === 'outlet') g.terrain.fill(TerrainCode.Land);
      if (reason === 'sea') g.terrain.fill(TerrainCode.Sea);
      expect(
        buildWorldRivers(42, g, { rivers: 'many', arid: false }).paths,
      ).toEqual([]);
    }
  }, 120000);

  it('GN3b permissive staircase courses round bends instead of storing right angle steps', () => {
    const g = grid(48, 48),
      route: number[] = [];
    let c = 5,
      r = 5;
    route.push(r * g.columns + c);
    for (let bend = 0; bend < 6; bend++) {
      for (let n = 0; n < 5; n++) route.push(r * g.columns + ++c);
      for (let n = 0; n < 5; n++) route.push(++r * g.columns + c);
    }
    g.elevation.fill(25000);
    const course = requireCourse(shaper(), 42, g, route);
    limits(g, course.points);
    expect(course.points[0]).toEqual(center(g, route[0]));
    expect(course.points[course.points.length - 1]).toEqual(
      center(g, route[route.length - 1]),
    );
    let offAxis = 0;
    for (let i = 1; i < course.points.length; i++) {
      const a = course.points[i - 1],
        b = course.points[i];
      if (Math.abs(b.x - a.x) > 1e-6 && Math.abs(b.y - a.y) > 1e-6) offAxis++;
      if (i < 2 || i >= course.points.length - 2) continue;
      const previous = course.points[i - 2];
      const ux = a.x - previous.x,
        uy = a.y - previous.y;
      const vx = b.x - a.x,
        vy = b.y - a.y;
      const cosine =
        (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
      expect(
        (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI,
        'Interior bend angle',
      ).toBeLessThanOrEqual(60 + 1e-6);
    }
    expect(offAxis).toBeGreaterThan(0);
  });

  it('GN3b seeded meanders grow downstream and attenuate in mountains with exact endpoints', () => {
    const shape = shaper(),
      low = grid(256, 256),
      mountain = grid(256, 256);
    low.elevation.fill(25000);
    mountain.elevation.fill(WORLD_MOUNTAIN_MIN);
    const route = Array.from(
      { length: 200 },
      (_, i) => (i + 20) * low.columns + Math.floor(low.columns / 2),
    );
    const x = center(low, route[0]).x;
    let upstream = 0,
      downstream = 0,
      mountainDownstream = 0,
      samples = 0;
    const outputs: Point[][] = [];
    for (const seed of [1, 7, 19, 42, 73, 137, 511, 20261116]) {
      const a = requireCourse(shape, seed, low, route),
        b = requireCourse(shape, seed, mountain, route);
      expect(requireCourse(shape, seed, low, route)).toEqual(a);
      outputs.push(a.points);
      for (const course of [a, b]) {
        expect(course.points[0]).toEqual(center(low, route[0]));
        expect(course.points[course.points.length - 1]).toEqual(
          center(low, route[route.length - 1]),
        );
      }
      for (let i = 0; i <= 20; i++) {
        upstream += (along(a.points, 0.15 + i * 0.01).x - x) ** 2;
        downstream += (along(a.points, 0.65 + i * 0.01).x - x) ** 2;
        mountainDownstream += (along(b.points, 0.65 + i * 0.01).x - x) ** 2;
        samples++;
      }
    }
    const up = Math.sqrt(upstream / samples),
      down = Math.sqrt(downstream / samples);
    expect(
      down,
      'Lowland downstream RMS must be visibly nonzero',
    ).toBeGreaterThanOrEqual(0.06 * low.cellSize);
    expect(down).toBeGreaterThan(up);
    expect(Math.sqrt(mountainDownstream / samples)).toBeLessThan(down);
    expect(
      new Set(outputs.map((points) => JSON.stringify(points))).size,
    ).toBeGreaterThan(1);
  });

  it('GN3b bounded courses keep narrow shores partial cells and long outlets intact', () => {
    const shape = shaper(),
      g = grid(13, 18);
    g.terrain.fill(TerrainCode.Sea);
    g.elevation.fill(0);
    const route = Array.from(
      { length: 14 },
      (_, i) => (i + 2) * g.columns + (i === 0 ? 11 : 12),
    );
    const allowed = new Set(route);
    allowed.add(2 * g.columns + 12);
    allowed.add(3 * g.columns + 11);
    for (const cell of allowed) g.terrain[cell] = TerrainCode.Land;
    for (const cell of route.slice(0, -1)) {
      g.terrain[cell] = TerrainCode.Land;
      g.elevation[cell] = 30000;
    }
    // A disconnected adjacent drainage branch must not become a shortcut.
    for (let r = 3; r < 15; r++)
      g.terrain[r * g.columns + 10] = TerrainCode.Land;
    for (const water of [TerrainCode.Sea, TerrainCode.Water]) {
      g.terrain[route[route.length - 1]] = water;
      const narrow = shape(42, g, route, center(g, route[route.length - 1]));
      if (narrow) {
        limits(g, narrow.points);
        checkShape(g, narrow.points);
        expect(narrow.points[narrow.points.length - 1]).toEqual(
          center(g, route[route.length - 1]),
        );
        let entered = false;
        for (const p of segmentProbes(g, narrow.points)) {
          expect(
            allowed.has(cellAt(g, p)),
            'No shortcut into the disconnected branch',
          ).toBe(true);
          const code = g.terrain[cellAt(g, p)];
          entered ||= code !== TerrainCode.Land;
          if (entered) expect(cellAt(g, p)).toBe(route[route.length - 1]);
        }
        expect(entered).toBe(true);
      } else {
        expect(
          shape(42, g, route, center(g, route[route.length - 1])),
        ).toBeNull();
      }
      const viable = grid(128, 128);
      viable.elevation.fill(25000);
      const viableRoute = Array.from(
        { length: viable.rows - 8 },
        (_, i) => (i + 8) * viable.columns + Math.floor(viable.columns / 2),
      );
      for (let c = 0; c < viable.columns; c++)
        viable.terrain[(viable.rows - 1) * viable.columns + c] = water;
      const course = requireCourse(shape, 42, viable, viableRoute);
      limits(viable, course.points);
      expect(course.points[course.points.length - 1]).toEqual(
        center(viable, viableRoute[viableRoute.length - 1]),
      );
      expect(
        courseDistance(
          center(viable, viableRoute[viableRoute.length - 2]),
          course.points,
        ),
      ).toBeCloseTo(0, 8);
      let wet = false,
        transitions = 0;
      for (const p of segmentProbes(viable, course.points)) {
        const code = viable.terrain[cellAt(viable, p)];
        if (!wet && code !== TerrainCode.Land) {
          wet = true;
          transitions++;
        }
        if (wet) expect(code).toBe(water);
        if (wet)
          expect(cellAt(viable, p)).toBe(viableRoute[viableRoute.length - 1]);
      }
      expect(transitions).toBe(1);
      const dryRoute = viableRoute.slice(0, -1),
        junction = center(viable, dryRoute[dryRoute.length - 1]);
      const joining = requireCourse(shape, 42, viable, dryRoute, junction);
      expect(joining.points[joining.points.length - 1]).toEqual(junction);
      for (const p of segmentProbes(viable, joining.points))
        expect(viable.terrain[cellAt(viable, p)]).toBe(TerrainCode.Land);
    }
    const long = grid(4, 2048);
    const longRoute = Array.from(
      { length: long.rows - 3 },
      (_, i) => (i + 3) * long.columns + 2,
    );
    const end = center(long, longRoute[longRoute.length - 1]);
    const maxRepresentableLength =
      (MAX_PATH_POINTS - 1) * 0.04 * Math.min(long.width, long.height);
    const start = center(long, longRoute[0]);
    expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeGreaterThan(
      maxRepresentableLength,
    );
    expect(
      shape(42, long, longRoute, end),
      'Even 500 legal-length segments cannot span this elongated map',
    ).toBeNull();
    const diagonal = Array.from({ length: 20 }, (_, i) => (i + 2) * 32 + i + 2),
      diagonalGrid = grid(32, 32);
    const diagonalCourse = requireCourse(shape, 42, diagonalGrid, diagonal);
    expect(diagonalCourse.length).toBeCloseTo(
      polylineLength(diagonal.map((cell) => center(diagonalGrid, cell))),
      8,
    );
    expect(diagonalCourse.length).toBeGreaterThan(
      (diagonal.length - 1) * diagonalGrid.cellSize,
    );
  }, 120000);

  it('GN3b final networks enforce full-course clearance with local exact confluences', () => {
    const options = validateGenerationOptions({
      seed: 42,
      generator: 'world',
      style: 'continents',
      landAmount: 0.4,
      rivers: 'many',
      decorate: false,
    });
    if (!options.ok) throw new Error(options.reason);
    const real = generateLandmass(options.options, {
      width: 1025,
      height: 769,
    });
    expect(real.paths?.length).toBeGreaterThan(1);
    if (!real.paths) throw new Error('Missing real World rivers');
    checkClearance(
      real.paths.filter((path) => path.kind === 'river'),
      Math.max(0.03 * Math.min(1025, 769), 6 * CELL_SIZE),
    );
    const g = valley(),
      network = buildWorldRivers(42, g, { rivers: 'many', arid: false });
    expect(network.paths.length).toBeGreaterThan(1);
    checkClearance(
      network.paths,
      Math.max(0.03 * Math.min(g.width, g.height), 6 * g.cellSize),
    );
    let joins = 0;
    for (let count = 1; count <= network.paths.length; count++) {
      const prefix = network.paths.slice(0, count);
      for (let i = 0; i < prefix.length; i++) {
        const end = prefix[i].points[prefix[i].points.length - 1];
        if (g.terrain[cellAt(g, end)] !== TerrainCode.Land) continue;
        expect(
          prefix
            .slice(0, i)
            .some((receiver) =>
              receiver.points.some((p) => p.x === end.x && p.y === end.y),
            ),
        ).toBe(true);
        if (count === network.paths.length) joins++;
      }
    }
    expect(joins).toBeGreaterThan(0);
    // Exercise decisions at segment interiors and in both admission orders.
    const { WorldRiverIndex } = sourceApi<IndexApi>(
      'src/app/map/world-river-index.ts',
    );
    const receiver = [
      { x: 0, y: 40 },
      { x: 200, y: 40 },
    ];
    const clearance = Math.max(
      0.03 * Math.min(g.width, g.height),
      6 * CELL_SIZE,
    );
    const near = [
      { x: 80, y: 40 - clearance + CELL_SIZE / 100 },
      { x: 80, y: 40 },
    ];
    const exact = [
      { x: 80, y: 40 - clearance },
      { x: 80, y: 40 },
    ];
    const junction = { receiver: 0, point: { x: 80, y: 40 } };
    const forward = new WorldRiverIndex(clearance);
    forward.add(0, receiver, null);
    expect(forward.conflicts(near, junction)).toBe(false);
    expect(forward.conflicts(exact, junction)).toBe(false);
    expect(forward.conflicts([near[0], { x: 180, y: near[0].y }], null)).toBe(
      true,
    );
    expect(forward.conflicts([exact[0], { x: 180, y: exact[0].y }], null)).toBe(
      false,
    );
    const reverse = new WorldRiverIndex(clearance);
    reverse.add(1, [near[0], { x: 180, y: near[0].y }], null);
    expect(reverse.conflicts(receiver, null)).toBe(true);
    const reverseExact = new WorldRiverIndex(clearance);
    reverseExact.add(1, [exact[0], { x: 180, y: exact[0].y }], null);
    expect(reverseExact.conflicts(receiver, null)).toBe(false);
    const crossing = new WorldRiverIndex(clearance);
    crossing.add(
      0,
      [
        { x: 0, y: 0 },
        { x: 40, y: 40 },
        { x: 44, y: 44 },
        { x: 80, y: 80 },
      ],
      null,
    );
    expect(
      crossing.conflicts(
        [
          { x: 80, y: 0 },
          { x: 44, y: 40 },
          { x: 40, y: 44 },
          { x: 0, y: 80 },
        ],
        null,
      ),
    ).toBe(true);
    expect(
      forward.conflicts(
        [
          { x: 80, y: 0 },
          { x: 80, y: 80 },
        ],
        junction,
      ),
    ).toBe(true);
    expect(
      forward.conflicts(
        [
          { x: 80, y: 0 },
          { x: 80, y: 40 },
          { x: 120, y: 40 },
        ],
        junction,
      ),
    ).toBe(true);
    forward.add(
      1,
      [
        { x: 80, y: 0 },
        { x: 80, y: 40 },
      ],
      junction,
    );
    expect(
      forward.conflicts(
        [
          { x: 140, y: 0 },
          { x: 80, y: 40 },
        ],
        junction,
      ),
    ).toBe(false);
  }, 120000);

  it('GN3b density options preserve meaningful counts and distance and head dependent widths', () => {
    const g = grid();
    const networks = (['none', 'few', 'some', 'many'] as const).map((rivers) =>
      buildWorldRivers(42, g, { rivers, arid: false }),
    );
    expect(networks[0].paths).toEqual([]);
    for (let i = 1; i < networks.length; i++) {
      const rivers = (['none', 'few', 'some', 'many'] as const)[i];
      const [minimum, maximum] = (
        [
          [0, 0],
          [2, 4],
          [4, 8],
          [8, 14],
        ] as const
      )[i];
      for (const paths of [
        networks[i].paths,
        buildWorldRivers(42, g, { rivers, arid: true }).paths,
      ]) {
        expect(mouths(g, paths)).toBeGreaterThanOrEqual(minimum);
        expect(mouths(g, paths)).toBeLessThanOrEqual(maximum);
        checkMainWidths(g, paths);
      }
      expect(networks[i].paths.length).toBeLessThanOrEqual(MAX_PATHS);
      for (const path of networks[i].paths) {
        limits(g, path.points);
        expect(path.geometry).toBe('linear');
        expect(path.width).toBeGreaterThanOrEqual(MIN_PATH_WIDTH);
        expect(path.width).toBeLessThanOrEqual(MAX_PATH_WIDTH);
      }
    }
    const longest = (paths: PlacedPath[]) =>
      paths.reduce((a, b) =>
        polylineLength(a.points) > polylineLength(b.points) ? a : b,
      );
    const short = longest(
      buildWorldRivers(42, grid(96, 96), { rivers: 'few', arid: false }).paths,
    );
    const long = longest(
      buildWorldRivers(42, grid(96, 192), { rivers: 'few', arid: false }).paths,
    );
    expect(polylineLength(long.points)).toBeGreaterThan(
      polylineLength(short.points),
    );
    expect(short.width).toBeLessThan(MAX_PATH_WIDTH);
    expect(long.width).toBeGreaterThan(short.width);
    const single = (diagonal: boolean) => {
      const fixture = grid(64, 64),
        source = 4 * fixture.columns + 4;
      fixture.wetness.fill(0);
      fixture.wetness[source] = 950;
      if (diagonal)
        for (let r = 0; r < fixture.rows - 1; r++)
          for (let c = 0; c < fixture.columns; c++)
            fixture.elevation[r * fixture.columns + c] = 60000 - (r + c) * 250;
      const network = buildWorldRivers(42, fixture, {
        rivers: 'few',
        arid: false,
      });
      const path = network.paths.find(
        (p) => cellAt(fixture, p.points[0]) === source,
      );
      expect(
        path,
        'The isolated wet high head remains a source preference',
      ).toBeDefined();
      if (!path) throw new Error('Preferred source omitted');
      checkMainWidths(fixture, network.paths);
      return {
        path,
        length: polylineLength(
          walk(fixture, 42, source).map((cell) => center(fixture, cell)),
        ),
      };
    };
    const cardinal = single(false),
      diagonal = single(true);
    expect(diagonal.length).toBeGreaterThan(cardinal.length);
    expect(cardinal.path.width).toBeLessThan(MAX_PATH_WIDTH);
    const withoutHeads = (entry: typeof cardinal) =>
      Math.min(32, 2 + entry.length / 400);
    expect(withoutHeads(diagonal)).toBeGreaterThan(withoutHeads(cardinal));
  }, 120000);

  it('GN3b deterministic finalized cell coverage includes diagonal flanks for riparian effects', () => {
    const g = grid(96, 96);
    for (let r = 0; r < g.rows - 1; r++)
      for (let c = 0; c < g.columns; c++)
        g.elevation[r * g.columns + c] = 60000 - (r + c) * 250;
    const result = buildWorldRivers(42, g, { rivers: 'many', arid: false });
    expect(result.paths.length).toBeGreaterThan(0);
    expect(buildWorldRivers(42, g, { rivers: 'many', arid: false })).toEqual(
      result,
    );
    const mask = result.riverCells;
    expect(mask).toBeDefined();
    if (!mask) throw new Error('Missing final coverage');
    let diagonal = false;
    const visibleCells = new Set<number>();
    for (const path of result.paths) {
      const raw = walk(g, 42, cellAt(g, path.points[0]));
      diagonal ||= raw.some(
        (cell, i) =>
          i > 0 &&
          cell % g.columns !== raw[i - 1] % g.columns &&
          Math.floor(cell / g.columns) !== Math.floor(raw[i - 1] / g.columns),
      );
      for (const p of segmentProbes(g, path.points)) {
        visibleCells.add(cellAt(g, p));
        expect(
          mask[cellAt(g, p)],
          'Final visible segment must be covered',
        ).toBe(1);
      }
    }
    expect(
      diagonal,
      'Permissive diagonal relief must not retain cardinal-only routes',
    ).toBe(true);
    const fields = buildWorldClimateFields(
      42,
      { ...g, biome: new Uint8Array(g.terrain.length) },
      false,
    );
    const before = fields.wetness.slice();
    addRiverWetness(fields, g.terrain, g.columns, mask);
    let wetter = 0;
    for (const cell of visibleCells) {
      const c = cell % g.columns;
      for (const neighbor of [
        ...(c ? [cell - 1] : []),
        ...(c + 1 < g.columns ? [cell + 1] : []),
        ...(cell >= g.columns ? [cell - g.columns] : []),
        ...(cell + g.columns < g.terrain.length ? [cell + g.columns] : []),
      ]) {
        if (g.terrain[neighbor] !== TerrainCode.Land || mask[neighbor])
          continue;
        expect(fields.wetness[neighbor]).toBeGreaterThan(before[neighbor]);
        wetter++;
      }
    }
    expect(wetter).toBeGreaterThan(0);
    let reserved: Uint8Array = new Uint8Array();
    const { generateLandmass: withReservations } = sourceApi<{
      generateLandmass: typeof generateLandmass;
    }>('src/app/map/landmass.ts', false, (biome) => {
      reserved = biome;
    });
    const options = validateGenerationOptions({
      seed: 42,
      generator: 'world',
      style: 'continents',
      landAmount: 0.4,
      rivers: 'many',
      decorate: true,
    });
    if (!options.ok) throw new Error(options.reason);
    const real = withReservations(options.options, { width: 513, height: 385 });
    expect(reserved.length).toBe(real.biome.length);
    let protectedCells = 0;
    for (let i = 0; i < reserved.length; i++) {
      if (reserved[i] === BiomeCode.None) continue;
      expect(
        real.biome[i],
        'Reserved biome overwritten near a finalized river',
      ).toBe(reserved[i]);
      protectedCells++;
    }
    expect(protectedCells).toBeGreaterThan(0);
  }, 120000);
});

function segmentProbes(g: WorldRiverGrid, points: readonly Point[]): Point[] {
  const probes: Point[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      cuts = [0, 1];
    for (const axis of ['x', 'y'] as const) {
      if (a[axis] === b[axis]) continue;
      const lower = Math.min(a[axis], b[axis]),
        upper = Math.max(a[axis], b[axis]);
      for (
        let edge = (Math.floor(lower / g.cellSize) + 1) * g.cellSize;
        edge < upper;
        edge += g.cellSize
      )
        cuts.push((edge - a[axis]) / (b[axis] - a[axis]));
    }
    cuts.sort((x, y) => x - y);
    const at = (t: number): Point => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
    for (let n = 0; n < cuts.length; n++) {
      if (n && cuts[n] > cuts[n - 1])
        probes.push(at((cuts[n] + cuts[n - 1]) / 2));
      probes.push(at(cuts[n]));
    }
  }
  return probes;
}
function checkIntersections(paths: PlacedPath[]): void {
  const cross = (a: Point, b: Point, p: Point) =>
    (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  for (let i = 0; i < paths.length; i++) {
    for (let j = 0; j < i; j++) {
      const end = paths[i].points[paths[i].points.length - 1];
      for (let a = 1; a < paths[i].points.length; a++) {
        const p = paths[i].points[a - 1],
          q = paths[i].points[a];
        for (let b = 1; b < paths[j].points.length; b++) {
          const r = paths[j].points[b - 1],
            s = paths[j].points[b];
          if (
            Math.max(p.x, q.x) < Math.min(r.x, s.x) ||
            Math.max(r.x, s.x) < Math.min(p.x, q.x) ||
            Math.max(p.y, q.y) < Math.min(r.y, s.y) ||
            Math.max(r.y, s.y) < Math.min(p.y, q.y)
          )
            continue;
          const proper =
            cross(p, q, r) * cross(p, q, s) < -1e-10 &&
            cross(r, s, p) * cross(r, s, q) < -1e-10;
          expect(proper, 'Non-confluence crossing between final segments').toBe(
            false,
          );
          for (const contact of [p, q, r, s]) {
            if (
              distance(contact, p, q) > 1e-7 ||
              distance(contact, r, s) > 1e-7
            )
              continue;
            expect(contact.x).toBeCloseTo(end.x, 8);
            expect(contact.y).toBeCloseTo(end.y, 8);
          }
        }
      }
    }
  }
}
