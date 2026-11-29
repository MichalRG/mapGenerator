/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { BiomeCode, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { CELL_SIZE } from './map-project';
import {
  MAX_PATH_POINTS,
  MAX_PATH_WIDTH,
  MIN_PATH_WIDTH,
  type GeneratedRiver,
  type PlacedPath,
} from './paths';

interface RoadGrid {
  width: number;
  height: number;
  columns: number;
  rows: number;
  cellSize: number;
  terrain: Uint8Array;
  biome: Uint8Array;
  elevation: Uint16Array;
  rivers: GeneratedRiver[];
  riverCells: Uint8Array;
}
interface Site extends Point {
  tier: 'capital' | 'large' | 'medium' | 'small';
  coastal: boolean;
}
type Build = (
  grid: RoadGrid,
  sites: readonly Site[],
  roads: 'none' | 'main' | 'all',
  pathRoom: number,
) => { paths: PlacedPath[] };

function builder(): Build {
  const entry = resolve('src/app/map/world-roads.ts');
  expect(
    existsSync(entry),
    'planned GN4 land road routing entrypoint exists',
  ).toBe(true);
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function load(file: string): Record<string, unknown> {
    const hit = cache.get(file);
    if (hit) return hit.exports;
    const module = { exports: {} as Record<string, unknown> };
    cache.set(file, module);
    const source = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText;
    runInNewContext(
      source,
      {
        module,
        exports: module.exports,
        require: (name: string) => {
          if (!name.startsWith('.'))
            throw new Error(`Unexpected nonlocal map dependency ${name}`);
          return load(resolve(dirname(file), name + '.ts'));
        },
        Uint8Array,
        Uint16Array,
        Uint32Array,
        Int32Array,
        Float32Array,
        Float64Array,
      },
      { filename: file, timeout: 120000 },
    );
    return module.exports;
  }
  const build = load(entry)['buildWorldRoads'];
  expect(build).toBeTypeOf('function');
  return build as Build;
}
function grid(width = 256, height = width): RoadGrid {
  const columns = Math.ceil(width / CELL_SIZE),
    rows = Math.ceil(height / CELL_SIZE);
  return {
    width,
    height,
    columns,
    rows,
    cellSize: CELL_SIZE,
    terrain: new Uint8Array(columns * rows).fill(TerrainCode.Land),
    biome: new Uint8Array(columns * rows).fill(BiomeCode.Grass),
    elevation: new Uint16Array(columns * rows).fill(16000),
    rivers: [],
    riverCells: new Uint8Array(columns * rows),
  };
}
function site(x: number, y: number, tier: Site['tier']): Site {
  return { x, y, tier, coastal: false };
}
function key(p: Point): string {
  return `${p.x},${p.y}`;
}
function ends(path: PlacedPath): string[] {
  return [key(path.points[0]), key(path.points.at(-1)!)];
}
function pair(path: PlacedPath): string {
  return ends(path).sort().join('|');
}
function connected(paths: PlacedPath[], from: Point, to: Point): boolean {
  const neighbours = new Map<string, Set<string>>();
  for (const path of paths)
    for (let i = 1; i < path.points.length; i++) {
      const a = key(path.points[i - 1]),
        b = key(path.points[i]);
      if (!neighbours.has(a)) neighbours.set(a, new Set());
      if (!neighbours.has(b)) neighbours.set(b, new Set());
      neighbours.get(a)!.add(b);
      neighbours.get(b)!.add(a);
    }
  const seen = new Set<string>(),
    queue = [key(from)];
  while (queue.length) {
    const at = queue.pop()!;
    if (at === key(to)) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    queue.push(...(neighbours.get(at) ?? []));
  }
  return false;
}
function covers(paths: PlacedPath[], point: Point): boolean {
  return paths.some((path) =>
    path.points.slice(1).some((b, i) => {
      const a = path.points[i],
        dx = b.x - a.x,
        dy = b.y - a.y,
        squared = dx * dx + dy * dy;
      const t = squared
        ? ((point.x - a.x) * dx + (point.y - a.y) * dy) / squared
        : 0;
      return (
        t >= -1e-8 &&
        t <= 1 + 1e-8 &&
        Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy) < 1e-6
      );
    }),
  );
}
function sameSolidGeometry(a: PlacedPath[], b: PlacedPath[]): void {
  for (const [source, target] of [[a, b], [b, a]])
    for (const path of source) {
      expect(path.width).toBeCloseTo(3, 6);
      expect(path.lineStyle ?? 'solid').toBe('solid');
      for (let i = 1; i < path.points.length; i++)
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          const start = path.points[i - 1],
            end = path.points[i];
          expect(
            covers(target, {
              x: start.x + (end.x - start.x) * t,
              y: start.y + (end.y - start.y) * t,
            }),
            'All may subdivide but cannot reroute or restyle Main geometry',
          ).toBe(true);
        }
    }
}
function assertNoDuplicateSegments(paths: PlacedPath[]): void {
  const segments = paths.flatMap((path) =>
    path.points.slice(1).map((b, i) => ({ a: path.points[i], b })),
  );
  for (const [i, { a, b }] of segments.entries()) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      squared = dx * dx + dy * dy;
    if (!squared) continue;
    for (const { a: c, b: d } of segments.slice(0, i)) {
      const cross = (p: Point): number =>
        Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx);
      if (cross(c) > 1e-6 || cross(d) > 1e-6) continue;
      const project = (p: Point): number =>
        ((p.x - a.x) * dx + (p.y - a.y) * dy) / squared;
      const ends = [project(c), project(d)].sort((a, b) => a - b);
      expect(
        Math.min(1, ends[1]) - Math.max(0, ends[0]),
        'shared segment interiors are not emitted twice',
      ).toBeLessThanOrEqual(1e-8);
    }
  }
}
function traversed(g: RoadGrid, a: Point, b: Point): number[] {
  const times = [0, 1];
  for (const axis of ['x', 'y'] as const) {
    const d = b[axis] - a[axis];
    if (!d) continue;
    for (
      let bound = CELL_SIZE;
      bound < (axis === 'x' ? g.width : g.height);
      bound += CELL_SIZE
    ) {
      const t = (bound - a[axis]) / d;
      if (t > 0 && t < 1) times.push(t);
    }
  }
  times.sort((x, y) => x - y);
  const cells = new Set<number>();
  for (const t of [
    ...times,
    ...times.slice(1).map((v, i) => (v + times[i]) / 2),
  ]) {
    const x = a.x + (b.x - a.x) * t,
      y = a.y + (b.y - a.y) * t;
    for (const dx of [-1e-8, 1e-8])
      for (const dy of [-1e-8, 1e-8]) {
        const c = Math.floor((x + dx) / CELL_SIZE),
          r = Math.floor((y + dy) / CELL_SIZE);
        if (c >= 0 && c < g.columns && r >= 0 && r < g.rows)
          cells.add(r * g.columns + c);
      }
  }
  return [...cells];
}
function assertLand(g: RoadGrid, paths: PlacedPath[]): void {
  for (const path of paths) {
    expect(path.kind).toBe('road');
    expect(path.geometry).toBe('linear');
    expect(path.width).toBeGreaterThanOrEqual(MIN_PATH_WIDTH);
    expect(path.width).toBeLessThanOrEqual(MAX_PATH_WIDTH);
    expect(path.points.length).toBeGreaterThanOrEqual(2);
    expect(path.points.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
    for (const p of path.points) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(g.width);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThan(g.height);
    }
    for (let n = 1; n < path.points.length; n++)
      for (const cell of traversed(g, path.points[n - 1], path.points[n]))
        expect(
          g.terrain[cell],
          'full saved segment including water-corner flanks is Land',
        ).toBe(TerrainCode.Land);
  }
}

describe('GN4 controlled road networks', () => {
  it('GN4 roads connect eligible settlements with rounded legal land routes passes narrow crossings and bounded nearest tracks', () => {
    const build = builder(),
      g = grid();
    const sites = [
      site(34, 66, 'capital'),
      site(162, 66, 'large'),
      site(130, 162, 'medium'),
      site(226, 194, 'small'),
    ];
    const main = build(g, sites, 'main', 20).paths;
    expect(main.length).toBeGreaterThan(0);
    assertLand(g, main);
    for (const target of sites.slice(1, 3)) {
      expect(connected(main, sites[0], target)).toBe(true);
    }
    expect(main.every((path) => (path.lineStyle ?? 'solid') === 'solid')).toBe(
      true,
    );
    expect(main.some((path) => ends(path).includes(key(sites[3])))).toBe(false);
    expect(build(g, sites, 'none', 20).paths).toEqual([]);
    const all = build(g, sites, 'all', 20).paths;
    sameSolidGeometry(
      all.filter((path) => (path.lineStyle ?? 'solid') === 'solid'),
      main,
    );
    const track = all.find((path) => path.lineStyle === 'dashed');
    expect(track).toBeDefined();
    expect(connected(all, sites[3], sites[2])).toBe(true);
    assertNoDuplicateSegments(all);
    expect(new Set(all.map(pair)).size).toBe(all.length);
    expect(build(g, sites, 'all', 20).paths).toEqual(all);

    for (const fallback of [154, 154.25]) {
      const islands = grid();
      for (let row = 0; row < islands.rows; row++)
        islands.terrain[row * islands.columns + 31] = TerrainCode.Sea;
      const separated = [
        site(fallback, 130, 'capital'),
        site(118, 130, 'large'),
        site(130, 130, 'small'),
      ];
      expect(build(islands, separated, 'main', 20).paths).toEqual([]);
      const tracks = build(islands, separated, 'all', 20).paths;
      expect(tracks).toHaveLength(fallback === 154 ? 1 : 0);
      if (tracks.length) {
        expect(tracks[0].lineStyle).toBe('dashed');
        expect(ends(tracks[0])).toEqual(
          expect.arrayContaining([key(separated[0]), key(separated[2])]),
        );
        assertLand(islands, tracks);
      }
    }
    const ties = [
      site(162, 130, 'capital'),
      site(130, 162, 'medium'),
      site(130, 130, 'small'),
    ];
    const tied = build(g, ties, 'all', 20).paths.filter(
      (path) => path.lineStyle === 'dashed',
    );
    expect(tied).toHaveLength(1);
    expect(ends(tied[0])).toContain(key(ties[0]));
    const twins = [
      site(34, 34, 'capital'),
      site(194, 194, 'small'),
      site(202, 194, 'small'),
    ];
    const mutual = build(g, twins, 'all', 20).paths;
    expect(mutual).toHaveLength(1);

    const corner = grid(32);
    corner.terrain.fill(TerrainCode.Sea);
    corner.terrain[2 * corner.columns + 2] = TerrainCode.Land;
    corner.terrain[3 * corner.columns + 3] = TerrainCode.Land;
    expect(
      build(
        corner,
        [site(10, 10, 'capital'), site(14, 14, 'medium')],
        'main',
        20,
      ).paths,
    ).toEqual([]);
    const detour = grid();
    for (let r = 0; r <= 42; r++)
      for (let c = 30; c <= 33; c++)
        detour.terrain[r * detour.columns + c] = TerrainCode.Water;
    const endpoints = [site(34, 66, 'capital'), site(226, 66, 'medium')];
    const rounded = build(detour, endpoints, 'main', 20).paths;
    expect(rounded).toHaveLength(1);
    assertLand(detour, rounded);
    expect(ends(rounded[0])).toEqual(
      expect.arrayContaining(endpoints.map(key)),
    );
    const headings = rounded[0].points.slice(1).map((b, i) => {
      const a = rounded[0].points[i];
      return Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4);
    });
    expect(
      headings.some((angle) => Math.abs(angle - Math.round(angle)) > 0.02),
      'permissive bends are rounded rather than only grid headings',
    ).toBe(true);

    const plains = grid();
    for (let r = 0; r < plains.rows; r++)
      for (let c = 29; c <= 34; c++) {
        const i = r * plains.columns + c;
        if (r >= 14 && r <= 18) continue;
        if (r >= 46 && r <= 50) plains.biome[i] = BiomeCode.Swamp;
        else plains.terrain[i] = TerrainCode.Water;
      }
    const plainsRoad = build(
      plains,
      [site(34, 130, 'capital'), site(226, 130, 'medium')],
      'main',
      20,
    ).paths;
    expect(plainsRoad).toHaveLength(1);
    assertLand(plains, plainsRoad);
    const middle = plainsRoad[0].points
      .slice(1)
      .flatMap((b, i) => traversed(plains, plainsRoad[0].points[i], b))
      .filter((i) => i % plains.columns >= 29 && i % plains.columns <= 34);
    expect(middle.length).toBeGreaterThan(0);
    expect(
      middle.every((i) => plains.biome[i] === BiomeCode.Grass),
      'equidistant plains route beats swamp',
    ).toBe(true);

    const pass = grid();
    for (let r = 0; r < pass.rows; r++)
      for (let c = 29; c <= 34; c++) {
        const i = r * pass.columns + c;
        pass.elevation[i] = r >= 36 && r <= 42 ? 16000 : 60000;
        pass.biome[i] = r >= 36 && r <= 42 ? BiomeCode.Grass : BiomeCode.Rocks;
      }
    const passRoad = build(pass, endpoints, 'main', 20).paths;
    expect(passRoad).toHaveLength(1);
    assertLand(pass, passRoad);
    const ridgeCells = passRoad[0].points
      .slice(1)
      .flatMap((b, i) => traversed(pass, passRoad[0].points[i], b))
      .filter((i) => i % pass.columns >= 29 && i % pass.columns <= 34);
    expect(ridgeCells.length).toBeGreaterThan(0);
    expect(ridgeCells.every((i) => pass.elevation[i] === 16000)).toBe(true);

    const crossing = grid();
    for (let r = 0; r < crossing.rows; r++)
      for (let c = 29; c <= 34; c++) {
        if ((r >= 14 && r <= 18) || (r >= 46 && r <= 50)) continue;
        crossing.elevation[r * crossing.columns + c] = 60000;
        crossing.biome[r * crossing.columns + c] = BiomeCode.Rocks;
      }
    crossing.rivers = [
      {
        kind: 'river',
        geometry: 'linear',
        width: 16,
        points: [
          { x: 130, y: 2 },
          { x: 130, y: 130 },
          { x: 130, y: 254 },
        ],
      },
    ];
    for (let r = 0; r < crossing.rows; r++)
      crossing.riverCells[r * crossing.columns + 32] = 1;
    const crossRoad = build(
      crossing,
      [site(34, 130, 'capital'), site(226, 130, 'medium')],
      'main',
      20,
    ).paths;
    expect(crossRoad).toHaveLength(1);
    assertLand(crossing, crossRoad);
    const crossingYs: number[] = [];
    for (let i = 1; i < crossRoad[0].points.length; i++) {
      const a = crossRoad[0].points[i - 1],
        b = crossRoad[0].points[i];
      if ((a.x - 130) * (b.x - 130) <= 0 && b.x !== a.x)
        crossingYs.push(a.y + ((b.y - a.y) * (130 - a.x)) / (b.x - a.x));
    }
    expect(crossingYs.length).toBeGreaterThan(0);
    expect(
      Math.max(...crossingYs),
      'cross upstream where the river taper is narrower',
    ).toBeLessThan(130);

    const winding = grid();
    winding.terrain.fill(TerrainCode.Sea);
    const corridorRows = Array.from({ length: 15 }, (_, i) => 3 + 4 * i);
    for (const [index, r] of corridorRows.entries()) {
      winding.terrain.fill(
        TerrainCode.Land,
        r * winding.columns + 2,
        r * winding.columns + 62,
      );
      if (index < corridorRows.length - 1) {
        const c = index % 2 ? 2 : 61;
        for (let step = 1; step <= 4; step++)
          winding.terrain[(r + step) * winding.columns + c] = TerrainCode.Land;
      }
    }
    const snakeSites = [site(10, 14, 'capital'), site(246, 238, 'medium')];
    const snake = build(winding, snakeSites, 'main', 20).paths;
    expect(snake.length).toBeGreaterThan(0);
    assertLand(winding, snake);
    expect(snake[0].points[0]).toEqual({
      x: snakeSites[0].x,
      y: snakeSites[0].y,
    });
    expect(snake.at(-1)!.points.at(-1)).toEqual({
      x: snakeSites[1].x,
      y: snakeSites[1].y,
    });
    for (let i = 1; i < snake.length; i++)
      expect(snake[i].points[0]).toEqual(snake[i - 1].points.at(-1));

    const full = build(g, sites, 'all', 0).paths;
    expect(full).toEqual([]);
    const one = build(g, sites, 'all', 1).paths;
    expect(one).toHaveLength(1);
    expect(one[0].lineStyle ?? 'solid').toBe('solid');
    assertLand(g, one);
  }, 120000);
});
