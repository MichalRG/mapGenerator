import { mapToCellIndex, type Point } from './coordinates';
import { openSeaCells } from './generated-sea-creatures';
import { connectedIslandCells, PIRATE_HARBOUR_NAME } from './island-chain';
import type { MapProject } from './map-project';
import { sampleStyledPath } from './path-geometry';
import { MAX_PATH_POINTS, type PlacedPath } from './paths';
import { ISO_SETTLEMENT_KINDS } from './symbol-categories';
import type { SymbolKind } from './symbols';

const MAX_ROUTES = 5;
const SHORE_CLEARANCE = 4;
const CURVE_SHORE_CLEARANCE = 2;
const MAX_APPROACH_DISTANCE = 64;
const SECRET_BAY_CLEARANCE = 120;
const SETTLEMENTS = new Set<SymbolKind>(ISO_SETTLEMENT_KINDS);

/** Join public coastal settlements on different islands through navigable sea cells. */
export function generateSeaRoutes(project: MapProject): PlacedPath[] {
  const { columns, rows, cellSize, terrain, symbols } = project;
  const point = (cell: number): Point => ({
    x: (cell % columns + 0.5) * cellSize,
    y: (Math.floor(cell / columns) + 0.5) * cellSize,
  });
  const harbour = symbols.find(({ name }) => name === PIRATE_HARBOUR_NAME);
  const seaMask = (clearance: number, bayClearance: number): Uint8Array => {
    const mask = new Uint8Array(terrain.length);
    for (const cell of openSeaCells(project, clearance, 9)) {
      if (!harbour || distanceSquared(point(cell), harbour) >= bayClearance ** 2) mask[cell] = 1;
    }
    return mask;
  };
  // Leave room between the route search and the minimum clearance for curves.
  const navigable = seaMask(SHORE_CLEARANCE, SECRET_BAY_CLEARANCE + 2 * cellSize);
  const curveWater = seaMask(CURVE_SHORE_CLEARANCE, SECRET_BAY_CLEARANCE);

  const settlements = symbols.filter(({ kind, name }) =>
    kind !== 'custom' && SETTLEMENTS.has(kind) && name !== PIRATE_HARBOUR_NAME);
  // Prefer a port over an inland settlement when choosing the destination for an island.
  settlements.sort((a, b) => Number(b.kind === 'iso-port') - Number(a.kind === 'iso-port') || b.scale - a.scale);
  const covered = new Uint8Array(terrain.length);
  const stops: number[] = [];
  for (const settlement of settlements) {
    const cell = mapToCellIndex(project, settlement.x, settlement.y);
    if (cell < 0 || covered[cell]) continue;
    const stop = closestApproach(project, settlement, navigable, point);
    if (stop === undefined) continue;
    stops.push(stop);
    const island = connectedIslandCells(terrain, columns, rows, [settlement]);
    for (let i = 0; i < island.length; i++) covered[i] |= island[i];
  }

  const pairs = stops.flatMap((from, i) => stops.slice(i + 1).map((to, j) => ({
    from, to, start: i, end: i + j + 1, distance: distanceSquared(point(from), point(to)),
  })));
  pairs.sort((a, b) => a.distance - b.distance);
  const network = stops.map((_, i) => i);
  const routes: PlacedPath[] = [];
  for (const pair of pairs) {
    const source = network[pair.start], target = network[pair.end];
    if (source === target) continue;
    const path = routeThroughSea(navigable, columns, pair.from, pair.to);
    if (!path) continue;
    const points = simplifyRoute(project, navigable, path.map(point));
    if (points.length < 2 || points.length > MAX_PATH_POINTS) continue;

    routes.push(curveSeaRoute(project, curveWater, points));
    if (routes.length === Math.min(MAX_ROUTES, stops.length - 1)) break;
    for (let i = 0; i < network.length; i++) if (network[i] === target) network[i] = source;
  }
  return routes;
}

function closestApproach(
  project: MapProject, settlement: Point, navigable: Uint8Array, point: (cell: number) => Point,
): number | undefined {
  const { cellSize, columns, rows } = project;
  const x = Math.floor(settlement.x / cellSize);
  const y = Math.floor(settlement.y / cellSize);
  const radius = Math.ceil(MAX_APPROACH_DISTANCE / cellSize);
  let nearest: number | undefined;
  let distance = MAX_APPROACH_DISTANCE ** 2;
  for (let row = Math.max(0, y - radius); row <= Math.min(rows - 1, y + radius); row++) {
    for (let col = Math.max(0, x - radius); col <= Math.min(columns - 1, x + radius); col++) {
      const cell = row * columns + col;
      if (!navigable[cell]) continue;
      const candidate = distanceSquared(settlement, point(cell));
      if (candidate < distance) {
        nearest = cell;
        distance = candidate;
      }
    }
  }
  return nearest;
}

const DIRECTIONS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]] as const;

function routeThroughSea(sea: Uint8Array, columns: number, start: number, end: number): number[] | undefined {
  const previous = new Int32Array(sea.length).fill(-1);
  const queue = new Int32Array(sea.length);
  previous[start] = start;
  queue[0] = start;
  for (let head = 0, tail = 1; head < tail; head++) {
    const cell = queue[head];
    if (cell === end) {
      const path = [end];
      while (path[path.length - 1] !== start) path.push(previous[path[path.length - 1]]);
      return path.reverse();
    }
    const col = cell % columns;
    for (const [dx, dy] of DIRECTIONS) {
      const next = cell + dy * columns + dx;
      if (col + dx < 0 || col + dx >= columns || !sea[next] || previous[next] !== -1) continue;
      if (dx && dy && !(sea[cell + dx] && sea[cell + dy * columns])) continue;
      previous[next] = cell;
      queue[tail++] = next;
    }
  }
  return undefined;
}

function simplifyRoute(project: MapProject, sea: Uint8Array, points: readonly Point[]): Point[] {
  const result = [points[0]];
  for (let anchor = 0; anchor < points.length - 1;) {
    let next = points.length - 1;
    while (next > anchor + 1 && !crossesOnlySea(project, sea, points[anchor], points[next])) next--;
    result.push(points[next]);
    anchor = next;
  }
  return result;
}

function curveSeaRoute(project: MapProject, sea: Uint8Array, points: Point[]): PlacedPath {
  const route: PlacedPath = { kind: 'sea-route', width: 4, points };
  const fits = (candidate: Point[]): boolean => {
    if (candidate.length > MAX_PATH_POINTS) return false;
    const samples = sampleStyledPath({ ...route, points: candidate });
    return samples.slice(1).every((point, i) => crossesOnlySea(project, sea, samples[i], point));
  };

  if (points.length === 2) {
    const [a, b] = points;
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    const bow = Math.min(42, length * 0.1);
    // Give open crossings a shallow arc, trying either side before making it smaller.
    for (const bend of [1, -1, 0.5, -0.5, 0.25, -0.25]) {
      const offset = bend * bow / length;
      const candidate = [a, { x: (a.x + b.x) / 2 - dy * offset, y: (a.y + b.y) / 2 + dx * offset }, b];
      if (fits(candidate)) return { ...route, points: candidate };
    }
  } else {
    if (fits(points)) return route;
    for (const radius of [64, 32, 16, 8, 4]) {
      const candidate = roundBends(points, radius);
      if (fits(candidate)) return { ...route, points: candidate };
    }
  }
  return points.length === 2 ? route : { ...route, geometry: 'linear' };
}

/** Trim tight corners so the spline can follow the water around them. */
function roundBends(points: readonly Point[], radius: number): Point[] {
  return points.flatMap((corner, i) => {
    if (i === 0 || i === points.length - 1) return [corner];
    const trim = (toward: Point): Point => {
      const dx = toward.x - corner.x, dy = toward.y - corner.y;
      const fraction = Math.min(1 / 3, radius / Math.hypot(dx, dy));
      return { x: corner.x + dx * fraction, y: corner.y + dy * fraction };
    };
    const before = trim(points[i - 1]), after = trim(points[i + 1]);
    return [before, {
      x: (before.x + 2 * corner.x + after.x) / 4,
      y: (before.y + 2 * corner.y + after.y) / 4,
    }, after];
  });
}

function crossesOnlySea(project: MapProject, sea: Uint8Array, a: Point, b: Point): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  // Sample much more finely than a map cell. Shore clearance leaves room for the line width.
  const steps = Math.ceil(Math.hypot(dx, dy) / (project.cellSize / 4));
  for (let step = 1; step <= steps; step++) {
    const t = step / steps;
    if (!sea[mapToCellIndex(project, a.x + dx * t, a.y + dy * t)]) return false;
  }
  return true;
}

function distanceSquared(a: Point, b: Point): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}
