import { BiomeCode, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { CELL_SIZE } from './map-project';
import { MAX_PATH_POINTS, type PlacedPath } from './paths';
import { buildWorldRoads, type WorldRoadGrid } from './world-roads';
import type { WorldSettlementSite } from './world-settlements';

const build: (
  grid: WorldRoadGrid,
  sites: readonly WorldSettlementSite[],
  mode: 'none' | 'main' | 'all',
  room: number,
  seed?: number,
) => { paths: PlacedPath[] } = buildWorldRoads;

function grid(width = 512, height = width): WorldRoadGrid {
  const columns = Math.ceil(width / CELL_SIZE);
  const rows = Math.ceil(height / CELL_SIZE);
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

function site(
  x: number,
  y: number,
  tier: WorldSettlementSite['tier'],
): WorldSettlementSite {
  return { x, y, tier, coastal: false };
}

function key(p: Point): string {
  return `${p.x},${p.y}`;
}

function edge(a: Point, b: Point): string {
  return [key(a), key(b)].sort().join('|');
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function length(points: readonly Point[]): number {
  return points.slice(1).reduce((sum, b, i) => sum + distance(points[i], b), 0);
}

function course(paths: readonly PlacedPath[], from: Point, to: Point): Point[] {
  const graph = new Map<string, { point: Point; neighbours: Point[] }>();
  for (const path of paths)
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1],
        b = path.points[i];
      for (const [p, q] of [
        [a, b],
        [b, a],
      ]) {
        if (!graph.has(key(p))) graph.set(key(p), { point: p, neighbours: [] });
        graph.get(key(p))!.neighbours.push(q);
      }
    }
  const costs = new Map([[key(from), 0]]);
  const parents = new Map<string, string>();
  const open = new Set([key(from)]);
  while (open.size) {
    const current = [...open].sort(
      (a, b) => costs.get(a)! - costs.get(b)! || a.localeCompare(b),
    )[0];
    open.delete(current);
    if (current === key(to)) {
      const points: Point[] = [];
      let at: string | undefined = current;
      while (at) {
        const p = at === key(from) ? from : graph.get(at)!.point;
        points.push({ x: p.x, y: p.y });
        at = parents.get(at);
      }
      return points.reverse();
    }
    const node = graph.get(current);
    if (!node) continue;
    for (const next of node.neighbours) {
      const cost = costs.get(current)! + distance(node.point, next);
      if (cost >= (costs.get(key(next)) ?? Infinity)) continue;
      costs.set(key(next), cost);
      parents.set(key(next), current);
      open.add(key(next));
    }
  }
  return [];
}

function touched(g: WorldRoadGrid, a: Point, b: Point): number[] {
  const times = [0, 1];
  for (const axis of ['x', 'y'] as const) {
    const delta = b[axis] - a[axis];
    if (!delta) continue;
    for (
      let boundary = g.cellSize;
      boundary < g[axis === 'x' ? 'width' : 'height'];
      boundary += g.cellSize
    ) {
      const t = (boundary - a[axis]) / delta;
      if (t > 0 && t < 1) times.push(t);
    }
  }
  times.sort((a, b) => a - b);
  const cells = new Set<number>();
  for (const t of [
    ...times,
    ...times.slice(1).map((v, i) => (v + times[i]) / 2),
  ])
    for (const dx of [-1e-8, 1e-8])
      for (const dy of [-1e-8, 1e-8]) {
        const c = Math.floor((a.x + (b.x - a.x) * t + dx) / g.cellSize);
        const r = Math.floor((a.y + (b.y - a.y) * t + dy) / g.cellSize);
        if (c >= 0 && c < g.columns && r >= 0 && r < g.rows)
          cells.add(r * g.columns + c);
      }
  return [...cells];
}

function legal(g: WorldRoadGrid, paths: readonly PlacedPath[]): void {
  for (const path of paths) {
    expect(path.geometry).toBe('linear');
    expect(path.points.length).toBeGreaterThanOrEqual(2);
    expect(path.points.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
    for (const p of path.points) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(g.width);
      expect(p.y).toBeLessThan(g.height);
    }
    for (let i = 1; i < path.points.length; i++)
      for (const cell of touched(g, path.points[i - 1], path.points[i]))
        expect(
          g.terrain[cell],
          'saved segment supercover, including edge and corner flanks',
        ).toBe(TerrainCode.Land);
  }
}

function turns(points: readonly Point[]): number[] {
  const headings = points
    .slice(1)
    .map((b, i) => Math.atan2(b.y - points[i].y, b.x - points[i].x));
  return headings
    .slice(1)
    .map((b, i) =>
      Math.abs(
        Math.atan2(Math.sin(b - headings[i]), Math.cos(b - headings[i])),
      ),
    );
}

function longestRun(points: readonly Point[]): number {
  const angles = turns(points);
  let run = 0,
    longest = 0;
  for (let i = 1; i < points.length; i++) {
    if (i > 1 && angles[i - 2] >= (5 * Math.PI) / 180) run = 0;
    run += distance(points[i - 1], points[i]);
    longest = Math.max(longest, run);
  }
  return longest;
}

function clippedCourses(
  points: readonly Point[],
  low: number,
  high: number,
): Point[][] {
  const runs: Point[][] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      dx = b.x - a.x;
    let start = 0,
      end = 1;
    if (dx) {
      const t = [(low - a.x) / dx, (high - a.x) / dx].sort((a, b) => a - b);
      start = Math.max(0, t[0]);
      end = Math.min(1, t[1]);
    } else if (a.x < low || a.x > high) continue;
    if (start >= end) continue;
    const at = (t: number): Point => ({
      x: a.x + dx * t,
      y: a.y + (b.y - a.y) * t,
    });
    const first = at(start),
      last = at(end);
    const previous = runs.at(-1);
    if (previous && distance(previous.at(-1)!, first) < 1e-8)
      previous.push(last);
    else runs.push([first, last]);
  }
  return runs;
}

function natural(points: readonly Point[], shorter: number): void {
  expect(
    points.length,
    'complete terminal-to-terminal joined course',
  ).toBeGreaterThan(1);
  expect(
    longestRun(points),
    'storage boundaries do not reset a near-straight run',
  ).toBeLessThanOrEqual(shorter * 0.05 + 1e-6);
  const chord = distance(points[0], points.at(-1)!);
  if (chord > shorter * 0.1)
    expect(length(points) / chord).toBeGreaterThanOrEqual(1.05 - 1e-6);
  expect(
    new Set(points.map(key)).size,
    'no repeated vertices counted toward length',
  ).toBe(points.length);
}

function pointSegment(p: Point, a: Point, b: Point): number {
  const squared = distance(a, b) ** 2;
  const t = squared
    ? Math.max(
        0,
        Math.min(
          1,
          ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / squared,
        ),
      )
    : 0;
  return distance(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
}

function linked(
  result: { paths: PlacedPath[] },
  sites: WorldSettlementSite[],
  a: number,
  b: number,
  mode: 'main' | 'track',
): boolean {
  const links: unknown = Reflect.get(result, 'roadLinks');
  if (Array.isArray(links))
    return links.some((item: unknown) => {
      if (typeof item !== 'object' || item === null) return false;
      const from: unknown = Reflect.get(item, 'fromSettlement');
      const to: unknown = Reflect.get(item, 'toSettlement');
      return (
        Reflect.get(item, 'mode') === mode &&
        ((from === a && to === b) || (from === b && to === a))
      );
    });
  return (
    course(
      result.paths.filter(
        (p) => (p.lineStyle === 'dashed') === (mode === 'track'),
      ),
      sites[a],
      sites[b],
    ).length > 1
  );
}

describe('GN4b final road courses', () => {
  it('GN4b road modes preserve solid geometry and choose nearest reachable tracks at the inclusive fallback boundary', () => {
    const g = grid(256);
    const sites = [
      site(34, 66, 'capital'),
      site(162, 66, 'large'),
      site(130, 162, 'medium'),
      site(226, 194, 'small'),
    ];
    const main = build(g, sites, 'main', 20, 42);
    const all = build(g, sites, 'all', 20, 42);
    expect(build(g, sites, 'none', 20, 42).paths).toEqual([]);
    for (const target of [1, 2])
      expect(linked(main, sites, 0, target, 'main')).toBe(true);
    expect(
      linked(all, sites, 3, 2, 'track'),
      'the small settlement chooses its nearest neighbour',
    ).toBe(true);
    const solid = all.paths.filter((p) => p.lineStyle !== 'dashed');
    for (const [source, target] of [
      [main.paths, solid],
      [solid, main.paths],
    ])
      for (const path of source) {
        expect(path.width).toBeCloseTo(3, 6);
        for (let i = 1; i < path.points.length; i++)
          for (const t of [0, 0.25, 0.5, 0.75, 1]) {
            const a = path.points[i - 1],
              b = path.points[i];
            const p = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
            expect(
              target.some((q) =>
                q.points
                  .slice(1)
                  .some((end, j) => pointSegment(p, q.points[j], end) < 1e-6),
              ),
            ).toBe(true);
          }
      }
    expect(
      all.paths
        .filter((p) => p.lineStyle === 'dashed')
        .every((p) => p.width === 2),
    ).toBe(true);
    for (const fallback of [154, 154.25]) {
      const islands = grid(256);
      for (let row = 0; row < islands.rows; row++)
        islands.terrain[row * islands.columns + 31] = TerrainCode.Sea;
      const separated = [
        site(fallback, 130, 'capital'),
        site(118, 130, 'large'),
        site(130, 130, 'small'),
      ];
      const tracks = build(islands, separated, 'all', 20, 42);
      legal(islands, tracks.paths);
      expect(linked(tracks, separated, 2, 0, 'track')).toBe(fallback === 154);
      expect(linked(tracks, separated, 2, 1, 'track')).toBe(false);
    }
  }, 120000);

  it('GN4b routes main roads and tracks through open low passes and narrow crossings without bridging water corners', () => {
    for (const mode of ['main', 'all'] as const)
      for (const obstacle of ['forest', 'ridge', 'river'] as const) {
        const g = grid(256);
        for (let r = 0; r < g.rows; r++)
          for (let c = 29; c <= 34; c++) {
            const i = r * g.columns + c;
            if ((r >= 14 && r <= 18) || (r >= 46 && r <= 50)) {
              if (obstacle === 'forest' && r >= 46)
                g.biome[i] = BiomeCode.Forest;
            } else {
              g.terrain[i] = TerrainCode.Water;
              g.biome[i] = BiomeCode.None;
            }
            if (obstacle === 'ridge' && r >= 46 && r <= 50) {
              g.biome[i] = BiomeCode.Rocks;
              g.elevation[i] = 60000;
            }
          }
        if (obstacle === 'river') {
          g.rivers = [
            {
              kind: 'river',
              geometry: 'linear',
              width: 16,
              points: [
                { x: 130, y: 2 },
                { x: 130, y: 254 },
              ],
            },
          ];
          for (let r = 0; r < g.rows; r++)
            g.riverCells![r * g.columns + 32] = 1;
        }
        const sites = [
          site(34, 130, 'capital'),
          site(226, 130, mode === 'all' ? 'small' : 'medium'),
        ];
        const roads = build(g, sites, mode, 20, 42).paths;
        legal(g, roads);
        const joined = course(roads, sites[0], sites[1]);
        expect(joined.length).toBeGreaterThan(1);
        const crossing = joined
          .slice(1)
          .flatMap((b, i) => touched(g, joined[i], b))
          .filter((i) => i % g.columns >= 29 && i % g.columns <= 34);
        expect(crossing.length).toBeGreaterThan(0);
        expect(
          crossing.every(
            (i) =>
              Math.floor(i / g.columns) >= 14 &&
              Math.floor(i / g.columns) <= 18,
          ),
          obstacle,
        ).toBe(true);
      }
    const corner = grid(32);
    corner.terrain.fill(TerrainCode.Sea);
    corner.terrain[2 * corner.columns + 2] = TerrainCode.Land;
    corner.terrain[3 * corner.columns + 3] = TerrainCode.Land;
    expect(
      build(
        corner,
        [site(10, 10, 'capital'), site(14, 14, 'medium')],
        'all',
        20,
        42,
      ).paths,
    ).toEqual([]);
  }, 120000);

  it('GN4b fixed seeds produce reproducible rounded low amplitude roads meeting joined shape metrics', () => {
    const g = grid();
    const sites = [site(66, 258, 'capital'), site(450, 258, 'medium')];
    const outputs = [42, 137].map((seed) => {
      const output = build(g, sites, 'main', 20, seed);
      expect(build(g, sites, 'main', 20, seed)).toEqual(output);
      legal(g, output.paths);
      const points = course(output.paths, sites[0], sites[1]);
      expect(points[0]).toEqual({ x: sites[0].x, y: sites[0].y });
      expect(points.at(-1)).toEqual({ x: sites[1].x, y: sites[1].y });
      natural(points, Math.min(g.width, g.height));
      expect(Math.max(...turns(points))).toBeLessThan(Math.PI / 3);
      expect(
        Math.max(...points.map((p) => Math.abs(p.y - sites[0].y))),
      ).toBeLessThan(g.height * 0.06);
      expect(
        points.slice(1).every((p, i) => p.x >= points[i].x),
        'no loops or longitudinal backtracking',
      ).toBe(true);
      return points;
    });
    expect(
      outputs[0],
      'seed changes the final geometry, not only metadata',
    ).not.toEqual(outputs[1]);
  }, 120000);

  it('GN4b nearby connections share one exact trunk rather than sustained parallel segment interiors', () => {
    const g = grid();
    const sites = [
      site(66, 258, 'capital'),
      site(450, 254, 'large'),
      site(450, 262, 'medium'),
    ];
    const paths = build(g, sites, 'main', 20, 42).paths;
    legal(g, paths);
    const courses = sites
      .slice(1)
      .map((target) => course(paths, sites[0], target));
    const first = new Map(
      courses[0]
        .slice(1)
        .map((b, i) => [edge(courses[0][i], b), distance(courses[0][i], b)]),
    );
    const common = courses[1]
      .slice(1)
      .reduce((sum, b, i) => sum + (first.get(edge(courses[1][i], b)) ?? 0), 0);
    expect(
      common,
      'links reuse saved ranges, with exactly connected junctions',
    ).toBeGreaterThan(0);
    for (const points of courses) natural(points, Math.min(g.width, g.height));
    const edges = paths.flatMap((path) =>
      path.points.slice(1).map((b, i) => edge(path.points[i], b)),
    );
    expect(new Set(edges).size, 'a common range is emitted only once').toBe(
      edges.length,
    );
    const clearance = Math.min(g.width, g.height) * 0.02;
    const junctions = courses[0].filter((p) =>
      courses[1].some((q) => key(q) === key(p)),
    );
    let closeLength = 0;
    for (let i = 1; i < courses[1].length; i++) {
      const a = courses[1][i - 1],
        b = courses[1][i];
      if (first.has(edge(a, b))) continue;
      const steps = Math.max(1, Math.ceil(distance(a, b) / (clearance / 4)));
      for (let n = 0; n < steps; n++) {
        const p = {
          x: a.x + ((b.x - a.x) * (n + 0.5)) / steps,
          y: a.y + ((b.y - a.y) * (n + 0.5)) / steps,
        };
        if (
          junctions.some((q) => distance(p, q) <= clearance * 2) ||
          sites.slice(1).some((q) => distance(p, q) <= clearance * 2)
        )
          continue;
        if (
          courses[0]
            .slice(1)
            .some((q, j) => pointSegment(p, courses[0][j], q) < clearance)
        )
          closeLength += distance(a, b) / steps;
      }
    }
    expect(
      closeLength,
      'interior proximity outside immediate split/merge is not sustained',
    ).toBeLessThanOrEqual(g.height * 0.05);
  }, 120000);

  it('GN4b constrained passages retain complete legal links and confine straight exceptions to the passage', () => {
    const g = grid();
    g.terrain.fill(TerrainCode.Sea);
    for (let r = 8; r < g.rows - 8; r++)
      for (let c = 8; c < g.columns - 8; c++)
        if (c < 50 || c > 78 || r === 64)
          g.terrain[r * g.columns + c] = TerrainCode.Land;
    const sites = [site(66, 258, 'capital'), site(450, 258, 'medium')];
    const roads = build(g, sites, 'main', 20, 42).paths;
    legal(g, roads);
    const joined = course(roads, sites[0], sites[1]);
    expect(
      joined.length,
      'a legal constrained connection is not dropped',
    ).toBeGreaterThan(1);
    const left = clippedCourses(joined, 0, 180);
    const right = clippedCourses(joined, 336, g.width);
    for (const open of [left, right]) {
      expect(open.length).toBeGreaterThan(0);
      expect(
        Math.max(...open.map(longestRun)),
        'open land does not inherit the corridor exception',
      ).toBeLessThanOrEqual(g.height * 0.05 + 1e-6);
    }
    const alternate = grid();
    for (let r = 0; r < alternate.rows; r++)
      for (let c = 50; c <= 78; c++)
        if (r !== 64 && !(r >= 72 && r <= 94))
          alternate.terrain[r * alternate.columns + c] = TerrainCode.Sea;
    const rerouted = build(alternate, sites, 'main', 20, 42).paths;
    legal(alternate, rerouted);
    natural(course(rerouted, sites[0], sites[1]), alternate.height);
  }, 120000);
});
