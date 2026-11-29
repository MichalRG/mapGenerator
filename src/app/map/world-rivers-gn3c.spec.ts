/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { CELL_SIZE } from './map-project';
import { MAX_PATH_POINTS, type GeneratedRiver } from './paths';
import { buildWorldDrainage } from './world-drainage';
import type { shapeWorldRiverCourse } from './world-river-course';
import { buildWorldRivers, type WorldRiverGrid } from './world-rivers';

function slope(width: number, height = width): WorldRiverGrid {
  const columns = Math.ceil(width / CELL_SIZE),
    rows = Math.ceil(height / CELL_SIZE);
  const grid: WorldRiverGrid = {
    width,
    height,
    columns,
    rows,
    cellSize: CELL_SIZE,
    terrain: new Uint8Array(columns * rows).fill(TerrainCode.Land),
    elevation: new Uint16Array(columns * rows),
    wetness: new Uint16Array(columns * rows).fill(950),
    temperature: new Uint16Array(columns * rows).fill(400),
  };
  for (let row = 0; row < rows; row++) {
    const start = row * columns;
    grid.elevation.fill(
      Math.floor(28000 - (18000 * row) / (rows - 1)),
      start,
      start + columns,
    );
  }
  grid.terrain.fill(TerrainCode.Sea, (rows - 1) * columns);
  grid.elevation.fill(0, (rows - 1) * columns);
  return grid;
}

function cell(grid: WorldRiverGrid, p: Point): number {
  return (
    Math.min(grid.rows - 1, Math.floor(p.y / CELL_SIZE)) * grid.columns +
    Math.min(grid.columns - 1, Math.floor(p.x / CELL_SIZE))
  );
}

function length(points: readonly Point[]): number {
  return points
    .slice(1)
    .reduce(
      (sum, b, i) => sum + Math.hypot(b.x - points[i].x, b.y - points[i].y),
      0,
    );
}

function same(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

function shapeMetrics(points: readonly Point[]): {
  ratio: number;
  longestRun: number;
  alternates: boolean;
} {
  const first = points[0],
    last = points[points.length - 1];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  let run = 0,
    longestRun = 0,
    previous: Point | undefined;
  const signs: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const vector = {
      x: points[i].x - points[i - 1].x,
      y: points[i].y - points[i - 1].y,
    };
    const distance = Math.hypot(vector.x, vector.y);
    if (!distance) continue;
    const turn = previous
      ? Math.atan2(
          previous.x * vector.y - previous.y * vector.x,
          previous.x * vector.x + previous.y * vector.y,
        )
      : 0;
    if (Math.abs(turn) >= (5 * Math.PI) / 180) {
      longestRun = Math.max(longestRun, run);
      run = 0;
      signs.push(Math.sign(turn));
    }
    run += distance;
    previous = vector;
  }
  return {
    ratio: chord ? length(points) / chord : 0,
    longestRun: Math.max(longestRun, run),
    alternates: signs.some((sign, i) => i > 0 && sign !== signs[i - 1]),
  };
}

function verifyViableTracks(grid: WorldRiverGrid): void {
  const side = Math.min(grid.width, grid.height),
    count = 14;
  const amplitude = 0.012 * side,
    spacing = grid.width / (count + 1);
  expect(spacing - 2 * amplitude).toBeGreaterThan(
    Math.max(0.03 * side, 6 * CELL_SIZE),
  );
  for (let track = 1; track <= count; track++) {
    const x = track * spacing;
    const stations = Math.min(MAX_PATH_POINTS - 1, Math.ceil(side / CELL_SIZE));
    const points = Array.from({ length: stations }, (_, i) => {
      const t = i / (stations - 1);
      return {
        x:
          x +
          amplitude *
            Math.min(1, t * 50, (1 - t) * 50) *
            Math.sin(48 * Math.PI * t),
        y:
          0.05 * grid.height +
          t * (grid.height - 1.5 * CELL_SIZE - 0.05 * grid.height),
      };
    });
    points.push({ x, y: grid.height - CELL_SIZE / 2 });
    const measured = shapeMetrics(points);
    expect(
      measured.ratio,
      'Independent witness on open Land',
    ).toBeGreaterThanOrEqual(1.15);
    expect(measured.longestRun).toBeLessThanOrEqual(0.04 * side);
    expect(measured.alternates).toBe(true);
    expect(grid.terrain[cell(grid, points[0])]).toBe(TerrainCode.Land);
    expect(grid.terrain[cell(grid, points[points.length - 1])]).toBe(
      TerrainCode.Sea,
    );
  }
}

function roots(
  grid: WorldRiverGrid,
  paths: readonly GeneratedRiver[],
): number[] {
  return paths
    .map((path, i) => {
      const end = path.points[path.points.length - 1];
      if (grid.terrain[cell(grid, end)] !== TerrainCode.Land) return i;
      const receiver = paths
        .slice(0, i)
        .findIndex((p) => p.points.some((v) => same(v, end)));
      expect(
        receiver,
        'A dry endpoint is an exact vertex of an earlier receiving path',
      ).toBeGreaterThanOrEqual(0);
      return receiver;
    })
    .map((receiver, i, receivers) => {
      let root = receiver;
      for (let n = 0; root !== receivers[root]; n++) {
        if (n >= i) throw new Error('Cyclic river receivers');
        root = receivers[root];
      }
      return root;
    });
}

function mouthCount(
  grid: WorldRiverGrid,
  paths: readonly GeneratedRiver[],
): number {
  const wet = paths.filter(
    (path) =>
      grid.terrain[cell(grid, path.points[path.points.length - 1])] !==
      TerrainCode.Land,
  );
  return new Set(
    wet.map((path) => {
      const p = path.points[path.points.length - 1];
      return `${p.x},${p.y}`;
    }),
  ).size;
}

function projection(p: Point, a: Point, b: Point): number {
  const x = b.x - a.x,
    y = b.y - a.y,
    square = x * x + y * y;
  return square
    ? Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / square))
    : 0;
}

function interpolate(a: Point, b: Point, t: number): Point {
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  const ux = b.x - a.x,
    uy = b.y - a.y,
    vx = d.x - c.x,
    vy = d.y - c.y;
  const cross = ux * vy - uy * vx;
  if (cross) {
    const t = ((c.x - a.x) * vy - (c.y - a.y) * vx) / cross;
    const u = ((c.x - a.x) * uy - (c.y - a.y) * ux) / cross;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
  }
  const distance = (p: Point, from: Point, to: Point) => {
    const q = interpolate(from, to, projection(p, from, to));
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  return Math.min(
    distance(a, c, d),
    distance(b, c, d),
    distance(c, a, b),
    distance(d, a, b),
  );
}

interface Piece {
  a: Point;
  b: Point;
  local: boolean;
}

function pieces(
  points: readonly Point[],
  junctions: readonly Point[],
  window: number,
): Piece[] {
  const arc = [0];
  for (let i = 1; i < points.length; i++)
    arc.push(
      arc[i - 1] +
        Math.hypot(
          points[i].x - points[i - 1].x,
          points[i].y - points[i - 1].y,
        ),
    );
  const positions = junctions.map((p) => {
    const i = points.findIndex((v) => same(v, p));
    if (i < 0) throw new Error('Shared junction must be a saved vertex');
    return arc[i];
  });
  return points.slice(1).flatMap((b, i) => {
    const a = points[i],
      size = arc[i + 1] - arc[i];
    if (!size) return [];
    const cuts = [
      arc[i],
      arc[i + 1],
      ...positions
        .flatMap((at) => [at - window, at + window])
        .filter((at) => at > arc[i] && at < arc[i + 1]),
    ].sort((x, y) => x - y);
    return cuts.slice(1).map((end, k) => ({
      a: interpolate(a, b, (cuts[k] - arc[i]) / size),
      b: interpolate(a, b, (end - arc[i]) / size),
      local: positions.some(
        (at) => Math.abs((cuts[k] + end) / 2 - at) < window,
      ),
    }));
  });
}

function clearance(
  a: readonly Point[],
  b: readonly Point[],
  d: number,
): number {
  const junctions = [a[a.length - 1], b[b.length - 1]].filter(
    (p, i, ends) =>
      ends.findIndex((q) => same(p, q)) === i &&
      a.some((v) => same(v, p)) &&
      b.some((v) => same(v, p)),
  );
  const first = pieces(a, junctions, 2 * d),
    second = pieces(b, junctions, 2 * d);
  let nearest = Infinity;
  for (const x of first)
    for (const y of second) {
      if (x.local && y.local) continue;
      nearest = Math.min(nearest, segmentDistance(x.a, x.b, y.a, y.b));
    }
  return nearest;
}

function coveredCells(grid: WorldRiverGrid, a: Point, b: Point): number[] {
  const cuts = [0, 1];
  for (const axis of ['x', 'y'] as const) {
    if (a[axis] === b[axis]) continue;
    for (
      let edge = Math.ceil(Math.min(a[axis], b[axis]) / CELL_SIZE) * CELL_SIZE;
      edge < Math.max(a[axis], b[axis]);
      edge += CELL_SIZE
    ) {
      const t = (edge - a[axis]) / (b[axis] - a[axis]);
      if (t > 0 && t < 1) cuts.push(t);
    }
  }
  cuts.sort((x, y) => x - y);
  return cuts
    .slice(1)
    .map((t, i) => cell(grid, interpolate(a, b, (cuts[i] + t) / 2)));
}

function along(points: readonly Point[], fraction: number): Point {
  let remaining = length(points) * fraction;
  for (let i = 1; i < points.length; i++) {
    const size = Math.hypot(
      points[i].x - points[i - 1].x,
      points[i].y - points[i - 1].y,
    );
    if (size && remaining <= size)
      return interpolate(points[i - 1], points[i], remaining / size);
    remaining -= size;
  }
  return { ...points[points.length - 1] };
}

interface AdmissionTrack {
  points: Point[];
  route: number[];
}

function admissionTrack(grid: WorldRiverGrid, points: Point[]): AdmissionTrack {
  const start = cell(grid, points[0]),
    end = cell(grid, points[points.length - 1]);
  const route = [start];
  let current = start;
  while (current !== end) {
    const column = current % grid.columns,
      endColumn = end % grid.columns;
    current +=
      column !== endColumn
        ? Math.sign(endColumn - column)
        : Math.sign(end - current) * grid.columns;
    route.push(current);
  }
  return { points, route };
}

function withAdmissionTracks(
  grid: WorldRiverGrid,
  tracks: readonly AdmissionTrack[],
  run: (build: typeof buildWorldRivers) => void,
): void {
  const downstream = new Int32Array(grid.terrain.length).fill(-1);
  grid.elevation.fill(1000);
  grid.wetness.fill(0);
  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i];
    for (let n = 1; n < track.route.length; n++)
      downstream[track.route[n - 1]] = track.route[n];
    grid.elevation[track.route[0]] = 55000 - i * 2000;
    grid.wetness[track.route[0]] = 1023;
  }
  const shape: typeof shapeWorldRiverCourse = (_seed, input, route, end) => {
    if (input !== grid) throw new Error('Unexpected admission fixture grid');
    const track = tracks.find((t) => t.route[0] === route[0]);
    if (
      !track ||
      route.length !== track.route.length ||
      !same(end, track.points[track.points.length - 1])
    )
      return null;
    const routedPoints = route.map((c) => ({
      x: ((c % grid.columns) + 0.5) * CELL_SIZE,
      y: (Math.floor(c / grid.columns) + 0.5) * CELL_SIZE,
    }));
    return {
      points: track.points.map((p) => ({ ...p })),
      stations: route.map((_, i) =>
        along(track.points, i / (route.length - 1)),
      ),
      length: length(routedPoints),
      finalLength: length(track.points),
    };
  };
  // Match the existing GN3 loader; Angular's bundled module exports cannot be spied on.
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function load(path: string): Record<string, unknown> {
    if (path === resolve('src/app/map/world-drainage.ts'))
      return { buildWorldDrainage: () => downstream };
    if (path === resolve('src/app/map/world-river-course.ts'))
      return { shapeWorldRiverCourse: shape };
    const hit = cache.get(path);
    if (hit) return hit.exports;
    const module = { exports: {} as Record<string, unknown> };
    cache.set(path, module);
    const compiled = ts.transpileModule(readFileSync(path, 'utf8'), {
      fileName: path,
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
        Float64Array,
        require: (dependency: string) => {
          if (!dependency.startsWith('.'))
            throw new Error(`Nonlocal admission dependency: ${dependency}`);
          return load(
            resolve(
              dirname(path),
              dependency.endsWith('.ts') ? dependency : dependency + '.ts',
            ),
          );
        },
      },
      { filename: path },
    );
    return module.exports;
  }
  const build = load(resolve('src/app/map/world-rivers.ts'))[
    'buildWorldRivers'
  ];
  if (typeof build !== 'function')
    throw new Error('Missing river admission entrypoint');
  run((seed, input, options) =>
    Reflect.apply(build, undefined, [seed, input, options]),
  );
}

function zigzag(
  start: Point,
  steps: number,
  advance: Point,
  offset: Point,
): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => ({
    x: start.x + i * advance.x + (i % 2) * offset.x,
    y: start.y + i * advance.y + (i % 2) * offset.y,
  }));
}

function verifyAdmissionTracks(
  grid: WorldRiverGrid,
  tracks: readonly AdmissionTrack[],
): void {
  const shorter = Math.min(grid.width, grid.height);
  const d = Math.max(0.03 * shorter, 6 * CELL_SIZE);
  for (let i = 0; i < tracks.length; i++) {
    const points = tracks[i].points,
      metrics = shapeMetrics(points);
    expect(length(points)).toBeGreaterThanOrEqual(0.08 * shorter);
    expect(points.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
    expect(metrics.ratio).toBeGreaterThanOrEqual(1.15);
    expect(metrics.longestRun).toBeLessThanOrEqual(0.04 * shorter);
    expect(metrics.alternates).toBe(true);
    for (let n = 1; n < points.length; n++)
      for (const c of coveredCells(grid, points[n - 1], points[n]))
        expect(
          grid.terrain[c] === TerrainCode.Land ||
            c === cell(grid, points[points.length - 1]),
          'Independent admission witnesses stay dry until their own mouths',
        ).toBe(true);
    for (let j = 0; j < i; j++)
      expect(clearance(points, tracks[j].points, d)).toBeGreaterThanOrEqual(
        d - 1e-8,
      );
  }
}

function verifyTributaryBoundary(): void {
  for (const extraSide of [4, 0]) {
    const mainPoints = zigzag(
      { x: 602, y: 202 },
      16,
      { x: 0, y: 24 },
      { x: 18, y: 0 },
    );
    const mainLength = length(mainPoints);
    const grid = slope(2 * mainLength + extraSide);
    grid.terrain.fill(TerrainCode.Land);
    const main = admissionTrack(grid, mainPoints);
    grid.terrain[main.route[main.route.length - 1]] = TerrainCode.Water;
    const tracks = [
      main,
      admissionTrack(
        grid,
        zigzag({ x: 362, y: 298 }, 10, { x: 24, y: 0 }, { x: 0, y: 18 }),
      ),
      admissionTrack(
        grid,
        zigzag({ x: 842, y: 298 }, 10, { x: -24, y: 0 }, { x: 0, y: -18 }),
      ),
      admissionTrack(
        grid,
        zigzag({ x: 362, y: 490 }, 10, { x: 24, y: 0 }, { x: 0, y: 18 }),
      ),
      admissionTrack(
        grid,
        zigzag({ x: 458, y: 98 }, 10, { x: 0, y: 20 }, { x: -15, y: 0 }),
      ),
      admissionTrack(
        grid,
        zigzag({ x: 842, y: 490 }, 10, { x: -24, y: 0 }, { x: 0, y: -18 }),
      ),
    ];
    verifyAdmissionTracks(grid, tracks);
    const threshold = 0.5 * Math.min(grid.width, grid.height);
    if (extraSide) expect(mainLength).toBeLessThan(threshold);
    else expect(mainLength).toBeCloseTo(threshold, 10);
    withAdmissionTracks(grid, tracks, (buildWorldRivers) => {
      const result = buildWorldRivers(42, grid, {
        rivers: 'many',
        arid: false,
      });
      expect(mouthCount(grid, result.paths)).toBe(1);
      expect
        .soft(
          result.paths.length - 1,
          'The fourth is eligible exactly at half a map; the fifth is never eligible',
        )
        .toBe(extraSide ? 3 : 4);
      const root = roots(grid, result.paths);
      expect(new Set(root).size).toBe(1);
      const nested = tracks[4].points[0];
      if (!extraSide)
        expect
          .soft(
            result.paths.some((path) => same(path.points[0], nested)),
            'The fourth candidate is nested, not another direct tributary',
          )
          .toBe(true);
      const fifth = tracks[5].points[0];
      expect
        .soft(result.paths.some((path) => same(path.points[0], fifth)))
        .toBe(false);
    });
  }
}

function verifyBlockingSelectionRecovery(): void {
  const grid = slope(1024);
  const compatible = Array.from({ length: 10 }, (_, i) => {
    const x = 58 + i * 96;
    const points = Array.from({ length: 257 }, (_, n) => {
      const t = n / 256;
      return {
        x:
          x +
          8 * Math.min(1, t * 20, (1 - t) * 20) * Math.sin(64 * Math.PI * t),
        y: 2 + 1016 * t,
      };
    });
    points.push({ x, y: 1022 });
    return admissionTrack(grid, points);
  });
  const blockingPoints = Array.from({ length: MAX_PATH_POINTS - 1 }, (_, n) => {
    const t = n / (MAX_PATH_POINTS - 2),
      dx = 900 * Math.PI * Math.cos(Math.PI * t),
      dy = 1016,
      normal = Math.hypot(dx, dy),
      offset =
        14 * Math.min(1, t * 20, (1 - t) * 20) * Math.sin(96 * Math.PI * t);
    return {
      x: 26 + 900 * Math.sin(Math.PI * t) - (dy / normal) * offset,
      y: 2 + 1016 * t + (dx / normal) * offset,
    };
  });
  blockingPoints[blockingPoints.length - 1] = { x: 26, y: 1018 };
  blockingPoints.push({ x: 26, y: 1022 });
  const blocking = admissionTrack(grid, blockingPoints);
  const d = Math.max(0.03 * Math.min(grid.width, grid.height), 6 * CELL_SIZE);
  verifyAdmissionTracks(grid, compatible);
  verifyAdmissionTracks(grid, [blocking]);
  for (const track of compatible)
    expect(clearance(blocking.points, track.points, d)).toBeLessThan(d);
  withAdmissionTracks(grid, [blocking], (buildWorldRivers) => {
    expect
      .soft(
        buildWorldRivers(42, grid, { rivers: 'many', arid: false }).paths
          .length,
        'The preferred course is individually admissible before its competitors exist',
      )
      .toBe(1);
  });
  withAdmissionTracks(grid, [blocking, ...compatible], (buildWorldRivers) => {
    const result = buildWorldRivers(42, grid, { rivers: 'many', arid: false });
    expect
      .soft(
        mouthCount(grid, result.paths),
        'An accepted blocking preference must not defeat ten compatible mouths',
      )
      .toBeGreaterThanOrEqual(8);
    expect
      .soft(
        result.paths.some((path) => same(path.points[0], blocking.points[0])),
      )
      .toBe(false);
  });
}

function verifyNarrowTracksRecovery(): void {
  const grid = slope(1024);
  grid.terrain.fill(TerrainCode.Sea);
  grid.elevation.fill(65535);
  const tracks = Array.from({ length: 10 }, (_, k) => {
    const column = 12 + 24 * k,
      x = (column + 2.5) * CELL_SIZE;
    for (let row = 0; row < grid.rows - 1; row++)
      for (let c = column; c < column + 4; c++) {
        const index = row * grid.columns + c;
        grid.terrain[index] = TerrainCode.Land;
        grid.elevation[index] = 28000 - 70 * row;
      }
    const points = Array.from({ length: MAX_PATH_POINTS - 1 }, (_, n) => {
      const t = n / (MAX_PATH_POINTS - 2),
        taper = Math.min(1, t * 20, (1 - t) * 20);
      return {
        x: x + taper * ((4 + 2 * t) * Math.sin(80 * Math.PI * t) - 2),
        y: 2 + 1016 * t,
      };
    });
    points.push({ x, y: 1022 });
    return admissionTrack(grid, points);
  });
  grid.elevation.fill(0, (grid.rows - 1) * grid.columns);
  verifyAdmissionTracks(grid, tracks);
  const drainage = buildWorldDrainage(grid, 42);
  for (const track of tracks) {
    let outlet = track.route[0];
    for (let n = 0; grid.terrain[outlet] === TerrainCode.Land; n++) {
      if (n >= grid.terrain.length || drainage[outlet] < 0)
        throw new Error('Narrow witness must have an assigned drainage outlet');
      outlet = drainage[outlet];
    }
    expect(outlet).toBe(track.route[track.route.length - 1]);
  }
  const result = buildWorldRivers(42, grid, { rivers: 'many', arid: false });
  expect
    .soft(
      mouthCount(grid, result.paths),
      'Ten independently legal narrow courses disprove a terrain-limitation fallback',
    )
    .toBeGreaterThanOrEqual(8);
}

describe('GN3c World river network acceptance', () => {
  it('GN3c Few Some and Many count independent wet mouths at 1024 and 8192 including Arid', () => {
    for (const side of [1024, 8192]) {
      const grid = slope(side);
      verifyViableTracks(grid);
      for (const [rivers, minimum, maximum] of [
        ['few', 2, 4],
        ['some', 4, 8],
        ['many', 8, 14],
      ] as const) {
        for (const arid of [false, true]) {
          const result = buildWorldRivers(42, grid, { rivers, arid });
          const count = mouthCount(grid, result.paths);
          expect
            .soft(
              count,
              `${side}, ${rivers}, Arid=${arid}: sufficient open downhill Land`,
            )
            .toBeGreaterThanOrEqual(minimum);
          expect
            .soft(
              count,
              `${side}, ${rivers}, Arid=${arid}: size-independent maximum`,
            )
            .toBeLessThanOrEqual(maximum);
        }
      }
    }
  }, 180000);

  it('GN3c alternate viable sources recover from failed headwaters blocking selections and narrow channels', () => {
    verifyBlockingSelectionRecovery();
    verifyNarrowTracksRecovery();
    const grid = slope(1024);
    grid.wetness.fill(0);
    for (let row = 0; row < grid.rows - 1; row++)
      grid.elevation.fill(
        11000 - row * 20,
        row * grid.columns,
        (row + 1) * grid.columns,
      );
    for (let row = 0; row < 5; row++)
      for (let column = 0; column < 5; column++)
        grid.terrain[row * grid.columns + column] = TerrainCode.Water;
    const preferred = 2 * grid.columns + 2;
    grid.terrain[preferred] = TerrainCode.Land;
    grid.elevation[preferred] = 55000;
    grid.wetness[preferred] = 1023;
    const result = buildWorldRivers(42, grid, { rivers: 'many', arid: true });
    expect
      .soft(
        mouthCount(grid, result.paths),
        'Low/warm/dry sources are preferences, not a terrain limitation',
      )
      .toBeGreaterThanOrEqual(8);
    expect(
      result.paths.every((path) => cell(grid, path.points[0]) !== preferred),
    ).toBe(true);
  }, 120000);

  it('GN3c one-outlet and outlet-free terrain limit main systems without failing generation', () => {
    const grid = slope(512);
    grid.terrain.fill(TerrainCode.Land);
    grid.elevation.fill(25000);
    const outlet =
      (grid.rows - 1) * grid.columns + Math.floor(grid.columns / 2);
    grid.terrain[outlet] = TerrainCode.Water;
    grid.elevation[outlet] = 0;
    const result = buildWorldRivers(42, grid, { rivers: 'many', arid: false });
    expect(mouthCount(grid, result.paths)).toBeLessThanOrEqual(1);
    for (const path of result.paths) {
      const end = path.points[path.points.length - 1];
      if (grid.terrain[cell(grid, end)] !== TerrainCode.Land)
        expect(cell(grid, end)).toBe(outlet);
    }
    grid.terrain.fill(TerrainCode.Land);
    expect(
      buildWorldRivers(42, grid, { rivers: 'many', arid: false }).paths,
    ).toEqual([]);
    grid.terrain.fill(TerrainCode.Sea);
    expect(
      buildWorldRivers(42, grid, { rivers: 'many', arid: false }).paths,
    ).toEqual([]);
  }, 120000);

  it('GN3c saved reaches obey physical minimum lengths system-wide tributary caps drainage and full-segment spacing', () => {
    verifyTributaryBoundary();
    for (const seed of [1, 42, 137]) {
      const grid = slope(1025, 769);
      for (let row = 0; row < grid.rows - 1; row++)
        for (let column = 0; column < grid.columns; column++)
          grid.elevation[row * grid.columns + column] =
            30000 -
            row * 70 +
            150 * Math.abs(column - Math.floor(grid.columns / 2));
      const terrain = grid.terrain.slice(),
        elevation = grid.elevation.slice();
      const result = buildWorldRivers(seed, grid, {
        rivers: 'many',
        arid: false,
      });
      expect(
        result.paths.length,
        'Open Land must not be treated as incapable of any legal course',
      ).toBeGreaterThan(0);
      expect(
        buildWorldRivers(seed, grid, { rivers: 'many', arid: false }),
      ).toEqual(result);
      expect(grid.terrain).toEqual(terrain);
      expect(grid.elevation).toEqual(elevation);
      const root = roots(grid, result.paths),
        shorter = Math.min(grid.width, grid.height);
      const drainage = buildWorldDrainage(grid, seed);
      const d = Math.max(0.03 * shorter, 6 * CELL_SIZE);
      const lengths = result.paths.map((path) => length(path.points));
      expect
        .soft(Math.min(...lengths), `Own-reach length, seed ${seed}`)
        .toBeGreaterThanOrEqual(0.08 * shorter - 1e-8);
      for (const system of new Set(root)) {
        const tributaries = root.filter((r) => r === system).length - 1;
        const cap = lengths[system] >= 0.5 * shorter ? 4 : 3;
        expect
          .soft(
            tributaries,
            `Direct and nested tributaries of system ${system}, seed ${seed}`,
          )
          .toBeLessThanOrEqual(cap);
      }
      let minimum = Infinity,
        minimumRatio = Infinity,
        longestRun = 0,
        missingAlternation = 0;
      for (let i = 0; i < result.paths.length; i++) {
        const path = result.paths[i],
          end = path.points[path.points.length - 1];
        if (lengths[i] > 0.08 * shorter) {
          const measured = shapeMetrics(path.points);
          minimumRatio = Math.min(minimumRatio, measured.ratio);
          longestRun = Math.max(longestRun, measured.longestRun);
          if (!measured.alternates) missingAlternation++;
        }
        let outlet = cell(grid, path.points[0]);
        for (let n = 0; grid.terrain[outlet] === TerrainCode.Land; n++) {
          if (n >= grid.terrain.length || drainage[outlet] < 0)
            throw new Error('Fixture source must drain to water');
          outlet = drainage[outlet];
        }
        const main = result.paths[root[i]];
        expect(
          cell(grid, main.points[main.points.length - 1]),
          'Shaping and tributary admission preserve the drainage-assigned ultimate outlet',
        ).toBe(outlet);
        expect(path.geometry).toBe('linear');
        expect(path.points.length).toBeGreaterThanOrEqual(2);
        expect(path.points.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
        const cells: number[] = [];
        for (const p of path.points) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.y).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(grid.width);
          expect(p.y).toBeLessThanOrEqual(grid.height);
        }
        for (let n = 1; n < path.points.length; n++)
          cells.push(...coveredCells(grid, path.points[n - 1], path.points[n]));
        const firstWet = cells.findIndex(
          (c) => grid.terrain[c] !== TerrainCode.Land,
        );
        if (grid.terrain[cell(grid, end)] === TerrainCode.Land)
          expect(firstWet).toBe(-1);
        else {
          expect(
            firstWet,
            'Main reach enters water at its assigned outlet',
          ).toBeGreaterThanOrEqual(0);
          expect(
            cells.slice(firstWet).every((c) => c === cell(grid, end)),
          ).toBe(true);
        }
        for (let j = 0; j < i; j++)
          minimum = Math.min(
            minimum,
            clearance(path.points, result.paths[j].points, d),
          );
      }
      expect
        .soft(
          minimum,
          `Saved segment interiors outside shared confluence windows, seed ${seed}`,
        )
        .toBeGreaterThanOrEqual(d - 1e-8);
      expect
        .soft(minimumRatio, `Saved sinuosity, seed ${seed}`)
        .toBeGreaterThanOrEqual(1.15 - 1e-8);
      expect
        .soft(longestRun, `Saved straight runs, seed ${seed}`)
        .toBeLessThanOrEqual(0.04 * shorter + 1e-8);
      expect
        .soft(missingAlternation, `Saved turn direction, seed ${seed}`)
        .toBe(0);
    }
  }, 180000);

  it('GN3c nominal main widths retain routed-distance and all contributing-head growth on matched drainage', () => {
    const measurements: { distance: number; width: number; heads: number }[] =
      [];
    for (const height of [512, 1024]) {
      const grid = slope(512, height);
      grid.terrain.fill(TerrainCode.Land);
      for (let row = 0; row < grid.rows; row++)
        for (let column = 0; column < grid.columns; column++)
          grid.elevation[row * grid.columns + column] = Math.floor(
            20000 +
              12000 * (1 - row / grid.rows) +
              150 * Math.abs(column - Math.floor(grid.columns / 2)),
          );
      const outlet =
        (grid.rows - 1) * grid.columns + Math.floor(grid.columns / 2);
      grid.terrain[outlet] = TerrainCode.Water;
      grid.elevation[outlet] = 0;
      const result = buildWorldRivers(42, grid, {
        rivers: 'many',
        arid: false,
      });
      expect(result.paths.length).toBeGreaterThan(0);
      const root = roots(grid, result.paths);
      const main = result.paths.findIndex(
        (path) =>
          grid.terrain[cell(grid, path.points[path.points.length - 1])] !==
          TerrainCode.Land,
      );
      expect(main).toBeGreaterThanOrEqual(0);
      const path = result.paths[main],
        drainage = buildWorldDrainage(grid, 42);
      const route: Point[] = [];
      let current = cell(grid, path.points[0]);
      for (let steps = 0; ; steps++) {
        if (steps >= grid.terrain.length || current < 0)
          throw new Error('Fixture drainage must reach its sole outlet');
        route.push({
          x: ((current % grid.columns) + 0.5) * CELL_SIZE,
          y: (Math.floor(current / grid.columns) + 0.5) * CELL_SIZE,
        });
        if (grid.terrain[current] !== TerrainCode.Land) break;
        current = drainage[current];
      }
      const distance = length(route),
        heads = root.filter((r) => r === main).length;
      expect(path.width).toBeCloseTo(
        Math.min(32, 2 + distance / 400 + Math.sqrt(heads - 1) * 1.5),
        6,
      );
      for (const reach of result.paths) {
        expect(reach.width).toBeGreaterThanOrEqual(2);
        expect(reach.width).toBeLessThanOrEqual(32);
      }
      measurements.push({ distance, width: path.width, heads });
    }
    expect(measurements[1].distance).toBeGreaterThan(measurements[0].distance);
    const baseWidth = (m: (typeof measurements)[number]) =>
      m.width - Math.sqrt(m.heads - 1) * 1.5;
    expect(baseWidth(measurements[1])).toBeGreaterThan(
      baseWidth(measurements[0]),
    );
  }, 120000);
});
