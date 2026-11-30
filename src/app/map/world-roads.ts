import { BiomeCode, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import type { Roads } from './generation-options';
import { isLandSegment, type LandSegmentGrid } from './land-segment';
import {
  MAX_PATHS,
  MAX_PATH_POINTS,
  RIVER_SOURCE_WIDTH_RATIO,
  type GeneratedRiver,
  type GeneratedRoad,
} from './paths';
import { finalizeWorldRoadCourse, roadShapeScore } from './world-road-course';
import { hash2 } from './prng';
import type { GeneratedRoadLeg, GeneratedRoadLink } from './world-road-network';
import type { WorldSettlementSite } from './world-settlements';
import { normalizeGeneratedRoads } from './world-road-overlap';

export interface WorldRoadGrid extends LandSegmentGrid {
  biome: Uint8Array;
  elevation: Uint16Array;
  rivers: readonly GeneratedRiver[];
  riverCells?: Uint8Array;
}

export interface WorldRoadResult {
  paths: GeneratedRoad[];
  roadSpanCounts?: number[];
  roadCapacityOmitted?: boolean;
  roadLinks?: GeneratedRoadLink[];
}

export function buildWorldRoads(
  grid: WorldRoadGrid,
  sites: readonly WorldSettlementSite[],
  roads: Roads,
  pathRoom: number,
  seed = 0,
): WorldRoadResult {
  if (roads === 'none' || sites.length < 2) return { paths: [] };
  const room = Math.max(0, Math.min(MAX_PATHS, Math.floor(pathRoom)));
  const router = new LandRouter(grid);
  const paths: GeneratedRoad[] = [],
    roadLinks: GeneratedRoadLink[] = [];
  const links = new Set<string>();
  let omitted = false;
  const capital = sites.findIndex((site) => site.tier === 'capital');
  function connect(a: number, b: number, track: boolean): void {
    const key = `${Math.min(a, b)},${Math.max(a, b)}`;
    if (links.has(key) || !router.reachable(sites[a], sites[b])) return;
    links.add(key);
    const network = networkVertices(paths, sites[a]);
    const existing = network.find(
      (candidate) => pointKey(candidate.point) === pointKey(sites[b]),
    );
    if (existing) {
      roadLinks.push({
        fromSettlement: a,
        toSettlement: b,
        mode: track ? 'track' : 'main',
        legs: existing.legs,
      });
      return;
    }
    const route = router.route(sites[a], sites[b]);
    if (!route.length) return;
    const linkSeed = hash2(seed, Math.min(a, b), Math.max(a, b));
    const shorter = Math.min(grid.width, grid.height);
    let course = finalizeWorldRoadCourse(
      grid,
      route,
      (i) => router.cellCost(i),
      linkSeed,
    );
    let score = roadShapeScore(course, shorter);
    const routeCost = (points: readonly Point[]): number =>
      points
        .slice(1)
        .reduce(
          (sum, p, i) =>
            sum +
            (Math.hypot(p.x - points[i].x, p.y - points[i].y) *
              (router.cellCost(router.cell(p)) +
                router.cellCost(router.cell(points[i])))) /
              2,
          0,
        );
    if (score > 1e-6) {
      for (const offset of [0.18, -0.18, 0.28, -0.28]) {
        const dx = sites[b].x - sites[a].x,
          dy = sites[b].y - sites[a].y;
        const length = Math.hypot(dx, dy);
        if (!length) break;
        const waypoint = {
          x: (sites[a].x + sites[b].x) / 2 - (dy / length) * shorter * offset,
          y: (sites[a].y + sites[b].y) / 2 + (dx / length) * shorter * offset,
        };
        if (
          waypoint.x < 0 ||
          waypoint.y < 0 ||
          waypoint.x >= grid.width ||
          waypoint.y >= grid.height ||
          !router.reachable(sites[a], waypoint)
        )
          continue;
        const first = router.route(sites[a], waypoint),
          last = router.route(waypoint, sites[b]);
        if (!first.length || !last.length) continue;
        const alternate = [...first, ...last.slice(1)];
        if (
          new Set(alternate.map(pointKey)).size !== alternate.length ||
          routeCost(alternate) > routeCost(route) * 1.25
        )
          continue;
        const shaped = finalizeWorldRoadCourse(
          grid,
          alternate,
          (i) => router.cellCost(i),
          linkSeed,
        );
        const quality = roadShapeScore(shaped, shorter);
        if (quality < score) {
          course = shaped;
          score = quality;
        }
        if (score < 1e-6) break;
      }
    }
    let prefix: GeneratedRoadLeg[] = [];
    const conflicts: Point[] = [];
    closeParallelLength(
      course,
      paths,
      sites[a],
      sites[b],
      shorter * 0.02,
      conflicts,
    );
    const candidates = network
      .filter(
        (candidate) =>
          candidate.length >= shorter * 0.04 &&
          Math.hypot(
            candidate.point.x - sites[b].x,
            candidate.point.y - sites[b].y,
          ) <
            Math.hypot(sites[a].x - sites[b].x, sites[a].y - sites[b].y) * 0.6,
      )
      .sort(
        (p, q) =>
          Math.hypot(p.point.x - sites[b].x, p.point.y - sites[b].y) -
          Math.hypot(q.point.x - sites[b].x, q.point.y - sites[b].y),
      );
    const shortlist: typeof candidates = [];
    const conflict = conflicts.at(-1);
    if (conflict) {
      const nearby = network
        .filter((candidate) => candidate.length >= shorter * 0.04)
        .sort(
          (p, q) =>
            Math.hypot(p.point.x - conflict.x, p.point.y - conflict.y) -
            Math.hypot(q.point.x - conflict.x, q.point.y - conflict.y),
        );
      for (const candidate of nearby)
        if (
          shortlist.every(
            (other) =>
              Math.hypot(
                other.point.x - candidate.point.x,
                other.point.y - candidate.point.y,
              ) >=
              shorter * 0.04,
          )
        ) {
          shortlist.push(candidate);
          if (shortlist.length === 3) break;
        }
    }
    const shortlistLimit = shortlist.length + 3;
    for (const candidate of candidates)
      if (
        shortlist.every(
          (other) =>
            Math.hypot(
              other.point.x - candidate.point.x,
              other.point.y - candidate.point.y,
            ) >=
            shorter * 0.04,
        )
      ) {
        shortlist.push(candidate);
        if (shortlist.length === shortlistLimit) break;
      }
    for (const candidate of shortlist) {
      const branch = router.route(candidate.point, sites[b]);
      if (
        !branch.length ||
        candidate.length + routeCost(branch) > routeCost(route) * 1.3
      )
        continue;
      const shaped = finalizeWorldRoadCourse(
        grid,
        branch,
        (i) => router.cellCost(i),
        linkSeed,
      );
      if (!shaped.length) continue;
      const joined = candidate.legs
        .flatMap((leg, index) => {
          const vertices = paths[leg.pathIndex].points.slice(
            Math.min(leg.startVertex, leg.endVertex),
            Math.max(leg.startVertex, leg.endVertex) + 1,
          );
          if (leg.startVertex > leg.endVertex) vertices.reverse();
          return index ? vertices.slice(1) : vertices;
        })
        .concat(shaped.slice(1));
      if (new Set(joined.map(pointKey)).size !== joined.length) continue;
      if (
        closeParallelLength(
          shaped,
          paths,
          candidate.point,
          sites[b],
          shorter * 0.02,
        ) >
        shorter * 0.05
      )
        continue;
      prefix = candidate.legs;
      course = shaped;
      break;
    }
    const spans: Point[][] = [];
    for (let start = 0; start < course.length - 1; start += MAX_PATH_POINTS - 1)
      spans.push(course.slice(start, start + MAX_PATH_POINTS));
    if (!spans.length) return;
    const stagedPaths = [...paths];
    const legs = [...prefix];
    for (const points of spans) {
      legs.push({
        pathIndex: stagedPaths.length,
        startVertex: 0,
        endVertex: points.length - 1,
      });
      stagedPaths.push({
        kind: 'road',
        geometry: 'linear',
        width: track ? 2 : 3,
        points,
        ...(track ? { lineStyle: 'dashed' as const } : {}),
      });
    }
    const stagedLinks = [
      ...roadLinks,
      {
        fromSettlement: a,
        toSettlement: b,
        mode: track ? ('track' as const) : ('main' as const),
        legs,
      },
    ];
    const normalized = normalizeGeneratedRoads(stagedPaths, stagedLinks, grid);
    if (!normalized) throw new Error('Generated road normalization left Land.');
    if (normalized.paths.length > room) {
      omitted = true;
      return;
    }
    paths.splice(0, paths.length, ...normalized.paths);
    roadLinks.splice(0, roadLinks.length, ...normalized.links);
  }
  if (capital >= 0)
    for (let i = 0; i < sites.length; i++)
      if (i !== capital && sites[i].tier !== 'small')
        connect(capital, i, false);
  if (roads === 'all') {
    for (let i = 0; i < sites.length; i++) {
      if (sites[i].tier !== 'small') continue;
      const neighbours = sites
        .map((p, index) => ({
          index,
          distance: Math.hypot(p.x - sites[i].x, p.y - sites[i].y),
        }))
        .filter((n) => n.index !== i)
        .sort((a, b) => a.distance - b.distance || a.index - b.index);
      const limit = neighbours[0].distance * 2;
      const target = neighbours.find(
        (n) =>
          n.distance <= limit && router.reachable(sites[i], sites[n.index]),
      );
      if (target) connect(i, target.index, true);
    }
  }
  return {
    paths,
    ...(roadLinks.length ? { roadLinks } : {}),
    ...(omitted ? { roadCapacityOmitted: true } : {}),
  };
}

function pointKey(p: Point): string {
  return `${p.x},${p.y}`;
}

function closeParallelLength(
  course: readonly Point[],
  paths: readonly GeneratedRoad[],
  junction: Point,
  terminal: Point,
  clearance: number,
  conflicts?: Point[],
): number {
  const buckets = new Map<string, { c: Point; d: Point }[]>();
  for (const path of paths)
    for (let i = 1; i < path.points.length; i++) {
      const c = path.points[i - 1],
        d = path.points[i];
      for (
        let row = Math.floor(Math.min(c.y, d.y) / clearance);
        row <= Math.floor(Math.max(c.y, d.y) / clearance);
        row++
      )
        for (
          let column = Math.floor(Math.min(c.x, d.x) / clearance);
          column <= Math.floor(Math.max(c.x, d.x) / clearance);
          column++
        ) {
          const key = `${column},${row}`;
          const bucket = buckets.get(key);
          if (bucket) bucket.push({ c, d });
          else buckets.set(key, [{ c, d }]);
        }
    }
  let length = 0;
  for (let i = 1; i < course.length; i++) {
    const a = course[i - 1],
      b = course[i];
    const p = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (
      [junction, terminal].some(
        (q) => Math.hypot(q.x - p.x, q.y - p.y) <= clearance * 2,
      )
    )
      continue;
    const dx = b.x - a.x,
      dy = b.y - a.y,
      span = Math.hypot(dx, dy);
    const nearby: { c: Point; d: Point }[] = [];
    const column = Math.floor(p.x / clearance),
      row = Math.floor(p.y / clearance);
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++)
        nearby.push(...(buckets.get(`${column + dc},${row + dr}`) ?? []));
    if (
      nearby.some(({ c, d }) => {
        const ex = d.x - c.x,
          ey = d.y - c.y;
        const squared = ex * ex + ey * ey;
        if (
          !squared ||
          Math.abs(dx * ex + dy * ey) < span * Math.sqrt(squared) * 0.94
        )
          return false;
        const t = Math.max(
          0,
          Math.min(1, ((p.x - c.x) * ex + (p.y - c.y) * ey) / squared),
        );
        return Math.hypot(p.x - c.x - t * ex, p.y - c.y - t * ey) < clearance;
      })
    ) {
      length += span;
      conflicts?.push(p);
    }
  }
  return length;
}

function networkVertices(
  paths: readonly GeneratedRoad[],
  source: Point,
): {
  point: Point;
  length: number;
  legs: GeneratedRoadLeg[];
}[] {
  const graph = new Map<
    string,
    { point: Point; edges: { point: Point; leg: GeneratedRoadLeg }[] }
  >();
  for (const [pathIndex, path] of paths.entries())
    for (let i = 1; i < path.points.length; i++)
      for (const [startVertex, endVertex] of [
        [i - 1, i],
        [i, i - 1],
      ]) {
        const p = path.points[startVertex],
          q = path.points[endVertex];
        let node = graph.get(pointKey(p));
        if (!node) {
          node = { point: p, edges: [] };
          graph.set(pointKey(p), node);
        }
        node.edges.push({
          point: q,
          leg: { pathIndex, startVertex, endVertex },
        });
      }
  const result = [{ point: source, length: 0, legs: [] as GeneratedRoadLeg[] }];
  const seen = new Set<string>([pointKey(source)]);
  for (let i = 0; i < result.length; i++) {
    const current = result[i];
    for (const edge of graph.get(pointKey(current.point))?.edges ?? []) {
      if (seen.has(pointKey(edge.point))) continue;
      seen.add(pointKey(edge.point));
      const legs = current.legs.map((leg) => ({ ...leg }));
      const last = legs.at(-1);
      if (
        last &&
        last.pathIndex === edge.leg.pathIndex &&
        last.endVertex === edge.leg.startVertex
      )
        last.endVertex = edge.leg.endVertex;
      else legs.push(edge.leg);
      result.push({
        point: edge.point,
        legs,
        length:
          current.length +
          Math.hypot(
            edge.point.x - current.point.x,
            edge.point.y - current.point.y,
          ),
      });
    }
  }
  return result.slice(1);
}

class LandRouter {
  private readonly components: Uint32Array;
  private readonly riverWidth: Float32Array;
  private readonly costs: Float64Array;
  private readonly scores: Float64Array;
  private readonly priorities: Float64Array;
  private readonly visited: Uint32Array;
  private readonly closed: Uint32Array;
  private readonly parents: Int32Array;
  private readonly heap: Uint32Array;
  private readonly positions: Int32Array;
  private stamp = 0;
  private heapSize = 0;
  private targetX = 0;
  private targetY = 0;

  constructor(private readonly grid: WorldRoadGrid) {
    const cells = grid.terrain.length;
    this.components = new Uint32Array(cells);
    this.riverWidth = indexRiverWidths(grid);
    this.costs = new Float64Array(cells);
    for (let i = 0; i < cells; i++) this.costs[i] = this.terrainCost(i);
    this.scores = new Float64Array(cells);
    this.priorities = new Float64Array(cells);
    this.visited = new Uint32Array(cells);
    this.closed = new Uint32Array(cells);
    this.parents = new Int32Array(cells);
    this.heap = new Uint32Array(cells);
    this.positions = new Int32Array(cells);
    let component = 0;
    for (let i = 0; i < cells; i++) {
      if (grid.terrain[i] !== TerrainCode.Land || this.components[i]) continue;
      component++;
      let head = 0,
        tail = 1;
      this.heap[0] = i;
      this.components[i] = component;
      while (head < tail) {
        const cell = this.heap[head++],
          c = cell % grid.columns;
        for (const n of [
          c ? cell - 1 : -1,
          c + 1 < grid.columns ? cell + 1 : -1,
          cell - grid.columns,
          cell + grid.columns,
        ]) {
          if (
            n < 0 ||
            n >= cells ||
            grid.terrain[n] !== TerrainCode.Land ||
            this.components[n]
          )
            continue;
          this.components[n] = component;
          this.heap[tail++] = n;
        }
      }
    }
  }

  reachable(a: Point, b: Point): boolean {
    const first = this.components[this.cell(a)],
      second = this.components[this.cell(b)];
    return first > 0 && first === second;
  }

  cellCost(i: number): number {
    return this.costs[i];
  }

  private terrainCost(i: number): number {
    const b = this.grid.biome[i];
    const terrain =
      b === BiomeCode.Hills
        ? 0.15
        : b === BiomeCode.Forest || b === BiomeCode.Sand
          ? 0.3
          : b === BiomeCode.Rocks ||
              b === BiomeCode.Snow ||
              b === BiomeCode.Swamp
            ? 1
            : 0;
    return (
      1 +
      terrain +
      Math.max(0, (this.grid.elevation[i] - 32000) / 8000) +
      (3 * this.riverWidth[i]) / this.grid.cellSize
    );
  }

  route(a: Point, b: Point): Point[] {
    const grid = this.grid,
      start = this.cell(a),
      goal = this.cell(b);
    this.stamp++;
    this.targetX = goal % grid.columns;
    this.targetY = Math.floor(goal / grid.columns);
    this.heapSize = 0;
    this.visited[start] = this.stamp;
    this.scores[start] = 0;
    this.priorities[start] = this.estimate(start);
    this.parents[start] = -1;
    this.push(start);
    while (this.heapSize) {
      const current = this.pop();
      if (current === goal) {
        const route: Point[] = [];
        for (let i = current; i >= 0; i = this.parents[i])
          route.push(this.anchor(i));
        route.reverse();
        if (
          !isLandSegment(grid, a, route[0]) ||
          !isLandSegment(grid, route[route.length - 1], b)
        )
          return [];
        if (route.length === 1)
          return [
            { x: a.x, y: a.y },
            { x: b.x, y: b.y },
          ];
        route[0] = { x: a.x, y: a.y };
        route[route.length - 1] = { x: b.x, y: b.y };
        // Off-centre anchors may need their cell centre to retain a legal first or last segment.
        if (!isLandSegment(grid, route[0], route[1]))
          route.splice(1, 0, this.anchor(start));
        if (
          !isLandSegment(grid, route[route.length - 2], route[route.length - 1])
        )
          route.splice(route.length - 1, 0, this.anchor(goal));
        return route;
      }
      this.closed[current] = this.stamp;
      const column = current % grid.columns,
        row = Math.floor(current / grid.columns);
      const currentElevation = grid.elevation[current];
      const currentCost = this.costs[current];
      const currentScore = this.scores[current];
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const c = column + dc,
            r = row + dr;
          if (c < 0 || r < 0 || c >= grid.columns || r >= grid.rows) continue;
          const n = r * grid.columns + c;
          if (
            grid.terrain[n] !== TerrainCode.Land ||
            this.closed[n] === this.stamp
          )
            continue;
          if (
            dc &&
            dr &&
            (grid.terrain[current + dc] !== TerrainCode.Land ||
              grid.terrain[current + dr * grid.columns] !== TerrainCode.Land)
          )
            continue;
          let slope = Math.min(
            4,
            Math.abs(grid.elevation[n] - currentElevation) / 6000,
          );
          let terrainCost = (this.costs[n] + currentCost) / 2;
          if (dc && dr) {
            const horizontal = current + dc;
            const vertical = current + dr * grid.columns;
            terrainCost = Math.max(
              terrainCost,
              this.costs[horizontal],
              this.costs[vertical],
            );
            slope = Math.max(
              slope,
              Math.min(
                4,
                Math.abs(grid.elevation[horizontal] - currentElevation) / 6000,
              ),
              Math.min(
                4,
                Math.abs(grid.elevation[vertical] - currentElevation) / 6000,
              ),
            );
          }
          const cost =
            currentScore +
            (dc && dr ? Math.SQRT2 : 1) * grid.cellSize * (terrainCost + slope);
          const fresh = this.visited[n] !== this.stamp;
          if (!fresh && cost >= this.scores[n]) continue;
          this.visited[n] = this.stamp;
          this.scores[n] = cost;
          this.priorities[n] = cost + this.estimate(n);
          this.parents[n] = current;
          if (fresh) this.push(n);
          else this.up(this.positions[n]);
        }
    }
    return [];
  }

  cell(p: Point): number {
    if (p.x < 0 || p.y < 0 || p.x >= this.grid.width || p.y >= this.grid.height)
      return -1;
    return (
      Math.floor(p.y / this.grid.cellSize) * this.grid.columns +
      Math.floor(p.x / this.grid.cellSize)
    );
  }

  private anchor(i: number): Point {
    const x = (i % this.grid.columns) * this.grid.cellSize,
      y = Math.floor(i / this.grid.columns) * this.grid.cellSize;
    return {
      x: (x + Math.min(x + this.grid.cellSize, this.grid.width)) / 2,
      y: (y + Math.min(y + this.grid.cellSize, this.grid.height)) / 2,
    };
  }

  private estimate(i: number): number {
    const dx = Math.abs((i % this.grid.columns) - this.targetX);
    const dy = Math.abs(Math.floor(i / this.grid.columns) - this.targetY);
    return (
      this.grid.cellSize *
      (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy))
    );
  }

  private less(a: number, b: number): boolean {
    const first = this.priorities[a],
      second = this.priorities[b];
    return first < second || (first === second && a < b);
  }

  private up(index: number): void {
    const cell = this.heap[index];
    while (index > 0) {
      const parent = (index - 1) >> 1;
      const other = this.heap[parent];
      if (!this.less(cell, other)) break;
      this.heap[index] = other;
      this.positions[other] = index;
      index = parent;
    }
    this.heap[index] = cell;
    this.positions[cell] = index;
  }

  private push(cell: number): void {
    const index = this.heapSize++;
    this.heap[index] = cell;
    this.positions[cell] = index;
    this.up(index);
  }

  private pop(): number {
    const result = this.heap[0];
    this.heapSize--;
    if (this.heapSize) {
      const cell = this.heap[this.heapSize];
      let index = 0;
      while (index * 2 + 1 < this.heapSize) {
        let child = index * 2 + 1;
        if (
          child + 1 < this.heapSize &&
          this.less(this.heap[child + 1], this.heap[child])
        )
          child++;
        const other = this.heap[child];
        if (!this.less(other, cell)) break;
        this.heap[index] = other;
        this.positions[other] = index;
        index = child;
      }
      this.heap[index] = cell;
      this.positions[cell] = index;
    }
    return result;
  }
}

function indexRiverWidths(grid: WorldRoadGrid): Float32Array {
  const widths = new Float32Array(grid.terrain.length);
  for (const river of grid.rivers) {
    let total = 0;
    for (let i = 1; i < river.points.length; i++)
      total += Math.hypot(
        river.points[i].x - river.points[i - 1].x,
        river.points[i].y - river.points[i - 1].y,
      );
    if (!total) continue;
    let distance = 0;
    for (let i = 1; i < river.points.length; i++) {
      const a = river.points[i - 1],
        b = river.points[i];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(length / (grid.cellSize / 2)));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps,
          along = distance + length * t;
        const width =
          river.width *
          (1 - (1 - RIVER_SOURCE_WIDTH_RATIO) * (1 - along / total) ** 2);
        const x = a.x + (b.x - a.x) * t,
          y = a.y + (b.y - a.y) * t;
        const radius = Math.ceil((width / 2 + grid.cellSize) / grid.cellSize);
        const c = Math.floor(x / grid.cellSize),
          r = Math.floor(y / grid.cellSize);
        for (let dr = -radius; dr <= radius; dr++)
          for (let dc = -radius; dc <= radius; dc++) {
            const column = c + dc,
              row = r + dr;
            if (
              column < 0 ||
              row < 0 ||
              column >= grid.columns ||
              row >= grid.rows
            )
              continue;
            if (
              Math.hypot(
                (column + 0.5) * grid.cellSize - x,
                (row + 0.5) * grid.cellSize - y,
              ) >
              width / 2 + (grid.cellSize * Math.SQRT2) / 2
            )
              continue;
            const cell = row * grid.columns + column;
            widths[cell] = Math.max(widths[cell], width);
          }
      }
      distance += length;
    }
  }
  return widths;
}
