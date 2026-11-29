import { BiomeCode, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import type { Roads } from './generation-options';
import { isLandSegment, type LandSegmentGrid } from './land-segment';
import {
  MAX_PATHS,
  RIVER_SOURCE_WIDTH_RATIO,
  type GeneratedRiver,
  type GeneratedRoad,
} from './paths';
import { shapeWorldRoadCourse } from './world-road-course';
import type { WorldSettlementSite } from './world-settlements';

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
}

export function buildWorldRoads(
  grid: WorldRoadGrid,
  sites: readonly WorldSettlementSite[],
  roads: Roads,
  pathRoom: number,
): WorldRoadResult {
  if (roads === 'none' || sites.length < 2) return { paths: [] };
  const room = Math.max(0, Math.min(MAX_PATHS, Math.floor(pathRoom)));
  const router = new LandRouter(grid);
  const paths: GeneratedRoad[] = [],
    spanCounts: number[] = [];
  const links = new Set<string>();
  let omitted = false;
  const capital = sites.findIndex((site) => site.tier === 'capital');
  function connect(a: number, b: number, track: boolean): void {
    const key = `${Math.min(a, b)},${Math.max(a, b)}`;
    if (links.has(key) || !router.reachable(sites[a], sites[b])) return;
    links.add(key);
    if (paths.length >= room) {
      omitted = true;
      return;
    }
    const route = router.route(sites[a], sites[b]);
    const spans = shapeWorldRoadCourse(grid, route, (i) => router.cellCost(i));
    if (!spans.length) return;
    if (paths.length + spans.length > room) {
      omitted = true;
      return;
    }
    spanCounts.push(spans.length);
    for (const points of spans)
      paths.push({
        kind: 'road',
        geometry: 'linear',
        width: track ? 2 : 3,
        points,
        ...(track ? { lineStyle: 'dashed' as const } : {}),
      });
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
    ...(spanCounts.some((n) => n > 1) ? { roadSpanCounts: spanCounts } : {}),
    ...(omitted ? { roadCapacityOmitted: true } : {}),
  };
}

class LandRouter {
  private readonly components: Uint32Array;
  private readonly riverWidth: Float32Array;
  private readonly scores: Float64Array;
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
    this.scores = new Float64Array(cells);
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
            Math.abs(grid.elevation[n] - grid.elevation[current]) / 6000,
          );
          let terrainCost = (this.cellCost(n) + this.cellCost(current)) / 2;
          if (dc && dr) {
            for (const flank of [current + dc, current + dr * grid.columns]) {
              terrainCost = Math.max(terrainCost, this.cellCost(flank));
              slope = Math.max(
                slope,
                Math.min(
                  4,
                  Math.abs(grid.elevation[flank] - grid.elevation[current]) /
                    6000,
                ),
              );
            }
          }
          const cost =
            this.scores[current] +
            (dc && dr ? Math.SQRT2 : 1) * grid.cellSize * (terrainCost + slope);
          const fresh = this.visited[n] !== this.stamp;
          if (!fresh && cost >= this.scores[n]) continue;
          this.visited[n] = this.stamp;
          this.scores[n] = cost;
          this.parents[n] = current;
          if (fresh) this.push(n);
          else this.up(this.positions[n]);
        }
    }
    return [];
  }

  private cell(p: Point): number {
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

  private less(a: number, b: number): boolean {
    const estimate = (i: number): number => {
      const dx = Math.abs((i % this.grid.columns) - this.targetX);
      const dy = Math.abs(Math.floor(i / this.grid.columns) - this.targetY);
      return (
        this.scores[i] +
        this.grid.cellSize *
          (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy))
      );
    };
    const first = estimate(a),
      second = estimate(b);
    return first < second || (first === second && a < b);
  }

  private swap(a: number, b: number): void {
    const value = this.heap[a];
    this.heap[a] = this.heap[b];
    this.heap[b] = value;
    this.positions[this.heap[a]] = a;
    this.positions[this.heap[b]] = b;
  }

  private up(index: number): void {
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!this.less(this.heap[index], this.heap[parent])) break;
      this.swap(index, parent);
      index = parent;
    }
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
      this.heap[0] = this.heap[this.heapSize];
      this.positions[this.heap[0]] = 0;
      let index = 0;
      while (index * 2 + 1 < this.heapSize) {
        let child = index * 2 + 1;
        if (
          child + 1 < this.heapSize &&
          this.less(this.heap[child + 1], this.heap[child])
        )
          child++;
        if (!this.less(this.heap[child], this.heap[index])) break;
        this.swap(index, child);
        index = child;
      }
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
