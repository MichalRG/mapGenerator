import type { Point } from './coordinates';
import { MAX_PATHS, type GeneratedRoad } from './paths';

export interface GeneratedRoadLeg {
  pathIndex: number;
  startVertex: number;
  endVertex: number;
}

export interface GeneratedRoadLink {
  fromSettlement: number;
  toSettlement: number;
  mode: 'main' | 'track';
  legs: GeneratedRoadLeg[];
}

export function checkRoadLinks(
  value: unknown,
  paths: readonly GeneratedRoad[],
  settlements: readonly Point[],
): GeneratedRoadLink[] | null {
  if (!Array.isArray(value) || value.length > 40) return null;
  const geometry = new Set<string>();
  for (const path of paths)
    for (let i = 1; i < path.points.length; i++) {
      const segment = [key(path.points[i - 1]), key(path.points[i])]
        .sort()
        .join('|');
      if (geometry.has(segment)) return null;
      geometry.add(segment);
    }
  const coverage = paths.map((p) => new Uint8Array(p.points.length - 1));
  const links: GeneratedRoadLink[] = [];
  const pairs = new Set<string>();
  let tracks = false;
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) return null;
    const { fromSettlement: a, toSettlement: b, mode, legs } = raw;
    if (
      !index(a, settlements.length) ||
      !index(b, settlements.length) ||
      a === b ||
      (mode !== 'main' && mode !== 'track') ||
      !Array.isArray(legs) ||
      !legs.length ||
      legs.length > MAX_PATHS * 2
    )
      return null;
    const pair = `${Math.min(a, b)},${Math.max(a, b)}`;
    if (pairs.has(pair) || (tracks && mode === 'main')) return null;
    pairs.add(pair);
    tracks ||= mode === 'track';
    let previous = settlements[a];
    const seen = new Set<string>();
    const points = new Set<string>([key(previous)]);
    const checked: GeneratedRoadLeg[] = [];
    for (const leg of legs) {
      if (typeof leg !== 'object' || leg === null) return null;
      const { pathIndex, startVertex, endVertex } = leg;
      if (!index(pathIndex, paths.length)) return null;
      const path = paths[pathIndex];
      if (
        !index(startVertex, path.points.length) ||
        !index(endVertex, path.points.length) ||
        startVertex === endVertex ||
        key(previous) !== key(path.points[startVertex]) ||
        (path.lineStyle === 'dashed'
          ? path.width !== 2 || mode === 'main'
          : path.width !== 3)
      )
        return null;
      const direction = Math.sign(endVertex - startVertex);
      for (let i = startVertex; i !== endVertex; i += direction) {
        const edge = Math.min(i, i + direction);
        const id = `${pathIndex},${edge}`;
        const next = path.points[i + direction];
        if (seen.has(id) || points.has(key(next))) return null;
        seen.add(id);
        points.add(key(next));
        coverage[pathIndex][edge] = 1;
      }
      previous = path.points[endVertex];
      checked.push({ pathIndex, startVertex, endVertex });
    }
    if (key(previous) !== key(settlements[b])) return null;
    links.push({ fromSettlement: a, toSettlement: b, mode, legs: checked });
  }
  if (coverage.some((edges) => edges.some((used) => !used))) return null;
  return links;
}

export function admitRoadLinks(
  paths: readonly GeneratedRoad[],
  links: readonly GeneratedRoadLink[],
  settlementCount: number,
  room: number,
): GeneratedRoad[] {
  let used = paths.map((p) => new Uint8Array(p.points.length - 1));
  for (const link of links) {
    if (
      link.fromSettlement >= settlementCount ||
      link.toSettlement >= settlementCount
    )
      continue;
    const candidate = used.map((edges) => edges.slice());
    for (const leg of link.legs)
      candidate[leg.pathIndex].fill(
        1,
        Math.min(leg.startVertex, leg.endVertex),
        Math.max(leg.startVertex, leg.endVertex),
      );
    if (rangeCount(candidate) <= room) used = candidate;
  }
  const admitted: GeneratedRoad[] = [];
  for (const [index, edges] of used.entries()) {
    for (let start = 0; start < edges.length;) {
      if (!edges[start]) {
        start++;
        continue;
      }
      let end = start + 1;
      while (end < edges.length && edges[end]) end++;
      const path = paths[index];
      admitted.push(
        start === 0 && end === edges.length
          ? path
          : { ...path, points: path.points.slice(start, end + 1) },
      );
      start = end;
    }
  }
  return admitted;
}

function rangeCount(used: readonly Uint8Array[]): number {
  let count = 0;
  for (const edges of used)
    for (let i = 0; i < edges.length; i++)
      if (edges[i] && (!i || !edges[i - 1])) count++;
  return count;
}

function index(value: unknown, length: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < length
  );
}

function key(p: Point): string {
  return `${p.x},${p.y}`;
}
