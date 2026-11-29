/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { TerrainCode } from './catalog';
import { CELL_SIZE } from './map-project';
import {
  MAX_PATH_POINTS,
  MAX_PATHS,
  MAX_PATH_WIDTH,
  MIN_PATH_POINTS,
  MIN_PATH_WIDTH,
  type PlacedPath,
} from './paths';

interface RiverGrid {
  columns: number;
  rows: number;
  width: number;
  height: number;
  cellSize: number;
  terrain: Uint8Array;
  elevation: Uint16Array;
  wetness: Uint16Array;
  temperature: Uint16Array;
}
interface RiverNetwork {
  paths: PlacedPath[];
}
interface DrainageApi {
  buildWorldDrainage(grid: RiverGrid, seed: number): Int32Array;
}
interface RiversApi {
  buildWorldRivers(
    seed: number,
    grid: RiverGrid,
    options: { rivers: 'none' | 'few' | 'some' | 'many'; arid: boolean },
  ): RiverNetwork;
}

// Follow world-biomes.spec.ts's source loader: future seams do not break the spec compiler.
function loadApi<T>(relative: string, name: string): T {
  const file = resolve(relative);
  expect(existsSync(file), `Approved GN3 seam ${name} is not available`).toBe(
    true,
  );
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function load(path: string): Record<string, unknown> {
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
        Int8Array,
        Int16Array,
        Int32Array,
        Float32Array,
        Float64Array,
        require: (dependency: string) => {
          if (!dependency.startsWith('.'))
            throw new Error(`Nonlocal dependency: ${dependency}`);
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
  const result = load(file);
  expect(typeof result[name], name).toBe('function');
  return result as unknown as T;
}
function grid(columns = 192, rows = 144): RiverGrid {
  const cells = columns * rows;
  const result: RiverGrid = {
    columns,
    rows,
    width: columns * CELL_SIZE - 1,
    height: rows * CELL_SIZE - 1,
    cellSize: CELL_SIZE,
    terrain: new Uint8Array(cells).fill(TerrainCode.Land),
    elevation: new Uint16Array(cells),
    wetness: new Uint16Array(cells).fill(950),
    temperature: new Uint16Array(cells).fill(400),
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      result.elevation[i] = Math.floor(55000 - (35000 * r) / (rows - 1));
      if (r === rows - 1) {
        result.terrain[i] = TerrainCode.Sea;
        result.elevation[i] = 0;
      }
    }
  }
  return result;
}
function index(g: RiverGrid, point: { x: number; y: number }): number {
  return (
    Math.min(g.rows - 1, Math.floor(point.y / CELL_SIZE)) * g.columns +
    Math.min(g.columns - 1, Math.floor(point.x / CELL_SIZE))
  );
}
function route(drainage: Int32Array, g: RiverGrid, source: number): number[] {
  const result: number[] = [];
  const seen = new Set<number>();
  let i = source;
  while (i >= 0 && g.terrain[i] === TerrainCode.Land) {
    expect(seen.has(i), `cycle at ${i}`).toBe(false);
    expect(i).toBeLessThan(g.terrain.length);
    seen.add(i);
    result.push(i);
    const next = drainage[i];
    expect(next, `dry end at ${i}`).toBeGreaterThanOrEqual(0);
    const dx = Math.abs((i % g.columns) - (next % g.columns));
    const dy = Math.abs(
      Math.floor(i / g.columns) - Math.floor(next / g.columns),
    );
    expect(Math.max(dx, dy)).toBe(1);
    if (dx && dy) {
      expect(g.terrain[next]).toBe(TerrainCode.Land);
      expect(
        g.terrain[Math.floor(i / g.columns) * g.columns + (next % g.columns)],
      ).toBe(TerrainCode.Land);
      expect(
        g.terrain[Math.floor(next / g.columns) * g.columns + (i % g.columns)],
      ).toBe(TerrainCode.Land);
    }
    i = next;
  }
  expect([TerrainCode.Sea, TerrainCode.Water]).toContain(g.terrain[i]);
  result.push(i);
  return result;
}
function samePoint(
  a: { x: number; y: number },
  b: { x: number; y: number },
): boolean {
  return a.x === b.x && a.y === b.y;
}
function heads(network: RiverNetwork): PlacedPath[] {
  return network.paths.filter(
    (path) =>
      !network.paths.some(
        (other) =>
          other !== path &&
          other.points
            .slice(1)
            .some((point) => samePoint(point, path.points[0])),
      ),
  );
}
function traversed(g: RiverGrid, path: PlacedPath): number[] {
  const cells: number[] = [];
  for (let p = 1; p < path.points.length; p++) {
    const a = path.points[p - 1],
      b = path.points[p];
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL_SIZE / 8));
    for (let s = 0; s <= steps; s++) {
      const cell = index(g, {
        x: a.x + ((b.x - a.x) * s) / steps,
        y: a.y + ((b.y - a.y) * s) / steps,
      });
      if (cells[cells.length - 1] !== cell) cells.push(cell);
    }
  }
  return cells;
}
function length(path: PlacedPath): number {
  return path.points
    .slice(1)
    .reduce(
      (sum, p, i) =>
        sum + Math.hypot(p.x - path.points[i].x, p.y - path.points[i].y),
      0,
    );
}

describe('GN3 controlled drainage and river networks', () => {
  it('GN3 drainage follows steepest relief and passes and escapes pits and flats to receiving water', () => {
    const { buildWorldDrainage } = loadApi<DrainageApi>(
      'src/app/map/world-drainage.ts',
      'buildWorldDrainage',
    );
    const slope = grid(7, 7),
      centre = 3 * slope.columns + 3;
    slope.elevation[centre] = 50000;
    slope.elevation[centre + 1] = 30000;
    slope.elevation[centre - 1] = 45000;
    slope.elevation[centre - slope.columns] = 46000;
    slope.elevation[centre + slope.columns] = 35000;
    expect(buildWorldDrainage(slope, 42)[centre]).toBe(centre + 1);
    const pass = grid(9, 9);
    pass.elevation.fill(60000);
    for (let r = 0; r < pass.rows; r++) {
      pass.elevation[r * pass.columns + 4] = 45000 - r * 4000;
    }
    for (let i = 0; i < pass.terrain.length; i++)
      if (pass.terrain[i] !== TerrainCode.Land) pass.elevation[i] = 0;
    pass.elevation[2 * pass.columns + 3] = 50000;
    const passDrainage = buildWorldDrainage(pass, 42);
    expect(passDrainage[2 * pass.columns + 3]).toBe(2 * pass.columns + 4);
    expect(route(passDrainage, pass, 2 * pass.columns + 3)).toContain(
      4 * pass.columns + 4,
    );
    for (const water of [TerrainCode.Sea, TerrainCode.Water]) {
      const basin = grid(15, 15);
      basin.elevation.fill(45000);
      basin.terrain.fill(TerrainCode.Land);
      basin.terrain[basin.terrain.length - 1] = water;
      basin.elevation[basin.terrain.length - 1] = 0;
      for (let r = 4; r < 11; r++)
        for (let c = 4; c < 11; c++)
          basin.elevation[r * basin.columns + c] = 2000;
      const before = basin.elevation.slice(),
        terrain = basin.terrain.slice();
      const drainage = buildWorldDrainage(basin, 42);
      for (let i = 0; i < basin.terrain.length - 1; i++)
        route(drainage, basin, i);
      expect(basin.elevation).toEqual(before);
      expect(basin.terrain).toEqual(terrain);
      expect(buildWorldDrainage(basin, 42)).toEqual(drainage);
    }
    const isolated = grid(8, 8);
    isolated.terrain.fill(TerrainCode.Land);
    expect(
      [...buildWorldDrainage(isolated, 42)].every((next) => next === -1),
    ).toBe(true);
  }, 120000);

  it('GN3 source density is monotone and arid reduced with high wet cold and hill source preferences', () => {
    const { buildWorldRivers } = loadApi<RiversApi>(
      'src/app/map/world-rivers.ts',
      'buildWorldRivers',
    );
    const g = grid();
    const settings = ['none', 'few', 'some', 'many'] as const;
    const counts = settings.map(
      (rivers) =>
        heads(buildWorldRivers(42, g, { rivers, arid: false })).length,
    );
    expect(counts[0]).toBe(0);
    for (let i = 1; i < counts.length; i++) {
      expect(counts[i]).toBeGreaterThan(counts[i - 1]);
      expect(
        heads(buildWorldRivers(42, g, { rivers: settings[i], arid: true }))
          .length,
      ).toBeLessThan(counts[i]);
    }
    const hills = grid();
    for (let i = 0; i < hills.elevation.length; i++)
      if (hills.terrain[i] === TerrainCode.Land)
        hills.elevation[i] = Math.floor(hills.elevation[i] / 2);
    expect(
      heads(buildWorldRivers(42, hills, { rivers: 'some', arid: false }))
        .length,
    ).toBeGreaterThan(0);
    for (const preference of ['wet', 'cold']) {
      const matched = grid();
      for (let i = 0; i < matched.terrain.length; i++) {
        if (i % matched.columns < matched.columns / 2) {
          if (preference === 'wet') matched.wetness[i] = 600;
          else matched.temperature[i] = 800;
        }
      }
      let preferred = 0,
        other = 0;
      for (const seed of [1, 42, 137]) {
        const sources = heads(
          buildWorldRivers(seed, matched, { rivers: 'few', arid: false }),
        );
        expect(sources.length).toBeGreaterThan(0);
        for (const path of sources) {
          const source = index(matched, path.points[0]);
          expect(matched.terrain[source]).toBe(TerrainCode.Land);
          const land = matched.elevation.filter(
            (_, i) => matched.terrain[i] === TerrainCode.Land,
          );
          const meanHeight =
            land.reduce((sum, value) => sum + value, 0) / land.length;
          expect(matched.elevation[source]).toBeGreaterThan(meanHeight);
          expect(matched.wetness[source]).toBeGreaterThan(0);
          if (source % matched.columns >= matched.columns / 2) preferred++;
          else other++;
        }
      }
      expect(preferred, preference).toBeGreaterThan(other);
    }
    for (const empty of ['sea', 'dry', 'low', 'outlet']) {
      const noSources = grid();
      if (empty === 'sea') noSources.terrain.fill(TerrainCode.Sea);
      if (empty === 'dry') noSources.wetness.fill(0);
      if (empty === 'low') noSources.elevation.fill(0);
      if (empty === 'outlet') noSources.terrain.fill(TerrainCode.Land);
      expect(
        buildWorldRivers(42, noSources, { rivers: 'many', arid: false }).paths,
      ).toEqual([]);
    }
  }, 120000);

  it('GN3 simplified bounded networks preserve exact joins drainage corridors outlets and growing widths', () => {
    const { buildWorldRivers } = loadApi<RiversApi>(
      'src/app/map/world-rivers.ts',
      'buildWorldRivers',
    );
    const { buildWorldDrainage } = loadApi<DrainageApi>(
      'src/app/map/world-drainage.ts',
      'buildWorldDrainage',
    );
    const g = grid();
    for (let r = 0; r < g.rows - 1; r++) {
      for (let c = 0; c < g.columns; c++)
        g.elevation[r * g.columns + c] =
          36000 - r * 140 + Math.abs(c - Math.floor(g.columns / 2)) * 260;
    }
    const result = buildWorldRivers(42, g, { rivers: 'many', arid: false });
    expect(result.paths.length).toBeGreaterThan(1);
    expect(result.paths.length).toBeLessThanOrEqual(MAX_PATHS);
    expect(buildWorldRivers(42, g, { rivers: 'many', arid: false })).toEqual(
      result,
    );
    const drainage = buildWorldDrainage(g, 42),
      owned = new Set<string>();
    let joins = 0,
      simplified = 0;
    for (let p = 0; p < result.paths.length; p++) {
      const path = result.paths[p];
      expect(path.kind).toBe('river');
      expect(path.geometry).toBe('linear');
      expect(path.width).toBeGreaterThanOrEqual(MIN_PATH_WIDTH);
      expect(path.width).toBeLessThanOrEqual(MAX_PATH_WIDTH);
      expect(path.points.length).toBeGreaterThanOrEqual(MIN_PATH_POINTS);
      expect(path.points.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
      for (const point of path.points) {
        expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.y).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThanOrEqual(g.width);
        expect(point.y).toBeLessThanOrEqual(g.height);
      }
      const corridor = traversed(g, path),
        full = route(drainage, g, corridor[0]);
      const end = path.points[path.points.length - 1];
      const endStation = full.indexOf(index(g, end));
      expect(
        endStation,
        'endpoint outside its raw drainage route',
      ).toBeGreaterThan(0);
      const rawReach = full.slice(0, endStation + 1);
      const centers = rawReach.map((cell) => {
        const x = (cell % g.columns) * CELL_SIZE,
          y = Math.floor(cell / g.columns) * CELL_SIZE;
        return {
          x: (x + Math.min(g.width, x + CELL_SIZE)) / 2,
          y: (y + Math.min(g.height, y + CELL_SIZE)) / 2,
        };
      });
      for (let i = 1; i < path.points.length; i++) {
        const a = path.points[i - 1],
          b = path.points[i];
        const steps = Math.max(
          1,
          Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL_SIZE / 8)),
        );
        for (let s = 0; s <= steps; s++) {
          const point = {
            x: a.x + ((b.x - a.x) * s) / steps,
            y: a.y + ((b.y - a.y) * s) / steps,
          };
          const distances = centers.slice(1).map((end, n) => {
            const start = centers[n],
              dx = end.x - start.x,
              dy = end.y - start.y;
            const t = Math.max(
              0,
              Math.min(
                1,
                ((point.x - start.x) * dx + (point.y - start.y) * dy) /
                  (dx * dx + dy * dy),
              ),
            );
            return Math.hypot(
              point.x - start.x - t * dx,
              point.y - start.y - t * dy,
            );
          });
          expect(
            Math.min(...distances),
            'final centreline outside routed corridor',
          ).toBeLessThanOrEqual(0.45 * CELL_SIZE + 1e-6);
        }
      }
      if (path.points.length < rawReach.length) simplified++;
      for (let i = 1; i < path.points.length; i++) {
        const a = path.points[i - 1],
          b = path.points[i];
        const reach = `${a.x},${a.y}:${b.x},${b.y}`;
        expect(owned.has(reach), 'shared downstream reach stored twice').toBe(
          false,
        );
        owned.add(reach);
      }
      if (g.terrain[index(g, end)] === TerrainCode.Land) {
        const receiver = result.paths
          .slice(0, p)
          .find((earlier) =>
            earlier.points.some((point) => samePoint(point, end)),
          );
        expect(receiver, 'downstream-first exact junction').toBeDefined();
        if (!receiver) throw new Error('Missing receiving path');
        joins++;
      }
    }
    expect(joins).toBeGreaterThan(0);
    expect(simplified).toBeGreaterThan(0);
    const few = buildWorldRivers(42, g, { rivers: 'few', arid: false });
    expect(few.paths.length).toBeGreaterThan(0);
    expect(result.paths[0].points[0]).toEqual(few.paths[0].points[0]);
    expect(result.paths[0].points[result.paths[0].points.length - 1]).toEqual(
      few.paths[0].points[few.paths[0].points.length - 1],
    );
    expect(length(result.paths[0])).toBeCloseTo(length(few.paths[0]), 6);
    expect(few.paths[0].width).toBeLessThan(MAX_PATH_WIDTH);
    expect(result.paths[0].width).toBeGreaterThan(few.paths[0].width);
    const short = buildWorldRivers(42, grid(96, 96), {
      rivers: 'few',
      arid: false,
    });
    const long = buildWorldRivers(42, grid(96, 192), {
      rivers: 'few',
      arid: false,
    });
    const longest = (n: RiverNetwork) =>
      n.paths.reduce((a, b) => (length(a) > length(b) ? a : b));
    expect(short.paths.length).toBeGreaterThan(0);
    expect(long.paths.length).toBeGreaterThan(0);
    expect(length(longest(long))).toBeGreaterThan(length(longest(short)));
    expect(longest(short).width).toBeLessThan(MAX_PATH_WIDTH);
    expect(longest(long).width).toBeGreaterThan(longest(short).width);
    const lake = grid();
    for (let i = 0; i < lake.terrain.length; i++)
      if (lake.terrain[i] === TerrainCode.Sea)
        lake.terrain[i] = TerrainCode.Water;
    const lakeNetwork = buildWorldRivers(42, lake, {
      rivers: 'some',
      arid: false,
    });
    expect(lakeNetwork.paths.length).toBeGreaterThan(0);
    const main = lakeNetwork.paths[0];
    expect(lake.terrain[index(lake, main.points[main.points.length - 1])]).toBe(
      TerrainCode.Water,
    );
  }, 120000);
});
