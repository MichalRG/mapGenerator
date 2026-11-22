import { distanceToSegment, type Point } from './coordinates';
import type { DetailArea } from './detail-provenance';
import { pathSegments, type CubicSegment } from './path-geometry';
import type { PlacedPath } from './paths';
import { buildPlacedRegionOutline } from './region-geometry';
import type { PlacedRegion } from './regions';

export function clipDetailPath(path: PlacedPath, area: DetailArea): { contained: boolean; fragments: Point[][] } {
  const samples = path.geometry === 'linear' ? path.points : flatten(pathSegments(path.points));
  if (samples.every((p) => inside(p, area))) return { contained: true, fragments: [path.points] };
  const fragments: Point[][] = [];
  let current: Point[] | null = null;
  for (let i = 1; i < samples.length; i++) {
    const segment = clipLine(samples[i - 1], samples[i], area);
    if (!segment || same(segment[0], segment[1])) { current = null; continue; }
    if (current && same(current[current.length - 1], segment[0])) current.push(segment[1]);
    else { current = [segment[0], segment[1]]; fragments.push(current); }
  }
  return { contained: false, fragments: fragments.map(simplify) };
}

export function clipDetailRegion(region: PlacedRegion, area: DetailArea): { contained: boolean; rings: Point[][] } {
  const outline = buildPlacedRegionOutline(region);
  const rings = outline.rings ?? [flatten(outline.segments)];
  if (rings.flat().every((p) => inside(p, area))) return { contained: true, rings };
  const edges: [Point, Point][] = [];
  const corners = [
    { x: area.x, y: area.y }, { x: area.x + area.width, y: area.y },
    { x: area.x + area.width, y: area.y + area.height }, { x: area.x, y: area.y + area.height },
  ];
  const cuts: Point[][] = corners.map((p, i) => [p, corners[(i + 1) % 4]]);
  const addCut = (point: Point) => {
    for (let side = 0; side < 4; side++) {
      if (distanceToSegment(point, corners[side], corners[(side + 1) % 4]) < 1e-7) cuts[side].push(point);
    }
  };
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const segment = clipLine(ring[i], ring[(i + 1) % ring.length], area);
    if (!segment || same(segment[0], segment[1])) continue;
    addCut(segment[0]); addCut(segment[1]);
    const mid = { x: (segment[0].x + segment[1].x) / 2, y: (segment[0].y + segment[1].y) / 2 };
    // Crop-edge segments are reconstructed below, avoiding retraced spans.
    if (mid.x > area.x + 1e-8 && mid.x < area.x + area.width - 1e-8 &&
        mid.y > area.y + 1e-8 && mid.y < area.y + area.height - 1e-8) edges.push(segment);
  }
  for (let side = 0; side < 4; side++) {
    const a = corners[side], b = corners[(side + 1) % 4];
    cuts[side].sort((p, q) => (p.x - q.x) * (b.x - a.x) + (p.y - q.y) * (b.y - a.y));
    const unique = cuts[side].filter((p, i, all) => i === 0 || !same(p, all[i - 1]));
    for (let i = 1; i < unique.length; i++) {
      const p = unique[i - 1], q = unique[i];
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const epsilon = 1e-6;
      if (side === 0) mid.y += epsilon;
      if (side === 1) mid.x -= epsilon;
      if (side === 2) mid.y -= epsilon;
      if (side === 3) mid.x += epsilon;
      if (insideRings(rings, mid)) edges.push([p, q]);
    }
  }
  const nodes = new Map<string, { point: Point; neighbours: Set<string> }>();
  const key = (p: Point) => `${Math.round(p.x * 1e7)},${Math.round(p.y * 1e7)}`;
  for (const [a, b] of parityEdges(edges, !!outline.rings)) {
    const ak = key(a), bk = key(b);
    if (ak === bk) continue;
    if (!nodes.has(ak)) nodes.set(ak, { point: a, neighbours: new Set() });
    if (!nodes.has(bk)) nodes.set(bk, { point: b, neighbours: new Set() });
    nodes.get(ak)!.neighbours.add(bk); nodes.get(bk)!.neighbours.add(ak);
  }
  const result: Point[][] = [], visited = new Set<string>();
  for (const [start, node] of nodes) {
    if (visited.has(start)) continue;
    const ring: Point[] = [];
    let previous = '', current = start;
    do {
      const entry = nodes.get(current)!;
      if (entry.neighbours.size !== 2) throw new RangeError('Region clipping has ambiguous boundary topology');
      ring.push(entry.point); visited.add(current);
      const next = [...entry.neighbours].find((n) => n !== previous)!;
      previous = current; current = next;
      if (ring.length > nodes.size) throw new RangeError('Region clipping could not close a ring');
    } while (current !== start);
    const reduced = simplify([...ring, ring[0]]).slice(0, -1);
    if (reduced.length >= 3 && reduced.some((p, i) =>
      distanceToSegment(p, reduced[(i + 1) % reduced.length], reduced[(i + 2) % reduced.length]) > 1e-8)) result.push(reduced);
    void node;
  }
  return { contained: false, rings: result };
}

function parityEdges(edges: [Point, Point][], splitOverlaps: boolean): [Point, Point][] {
  const cuts = edges.map(([a, b]) => [a, b]);
  if (splitOverlaps) {
    const bounds = edges.map(([a, b], index) => ({
      index, left: Math.min(a.x, b.x), right: Math.max(a.x, b.x),
      top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y),
    })).sort((a, b) => a.left - b.left);
    for (let i = 0; i < bounds.length; i++) {
      const first = bounds[i], [a, b] = edges[first.index];
      const dx = b.x - a.x, dy = b.y - a.y, length = Math.sqrt(dx * dx + dy * dy);
      for (let j = i + 1; j < bounds.length; j++) {
        const second = bounds[j];
        if (second.left > first.right + 1e-7) break;
        if (second.bottom < first.top - 1e-7 || second.top > first.bottom + 1e-7) continue;
        const [c, d] = edges[second.index];
        if (Math.abs(dx * (c.y - a.y) - dy * (c.x - a.x)) > length * 1e-7 ||
            Math.abs(dx * (d.y - a.y) - dy * (d.x - a.x)) > length * 1e-7) continue;
        for (const p of [c, d]) if (distanceToSegment(p, a, b) < 1e-7) cuts[first.index].push(p);
        for (const p of [a, b]) if (distanceToSegment(p, c, d) < 1e-7) cuts[second.index].push(p);
      }
    }
  }
  const surviving = new Map<string, [Point, Point]>();
  const key = (p: Point) => `${Math.round(p.x * 1e7)},${Math.round(p.y * 1e7)}`;
  for (let i = 0; i < edges.length; i++) {
    const [a, b] = edges[i], dx = b.x - a.x, dy = b.y - a.y;
    const points = cuts[i].sort((p, q) => (p.x - q.x) * dx + (p.y - q.y) * dy)
      .filter((p, index, all) => index === 0 || key(p) !== key(all[index - 1]));
    for (let j = 1; j < points.length; j++) {
      const p = points[j - 1], q = points[j], pk = key(p), qk = key(q);
      const span = pk < qk ? `${pk}:${qk}` : `${qk}:${pk}`;
      if (surviving.has(span)) surviving.delete(span);
      else surviving.set(span, [p, q]);
    }
  }
  return [...surviving.values()];
}

function inside(p: Point, a: DetailArea): boolean {
  return p.x >= a.x && p.y >= a.y && p.x <= a.x + a.width && p.y <= a.y + a.height;
}

function same(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1e-7 && Math.abs(a.y - b.y) < 1e-7;
}

function clipLine(a: Point, b: Point, area: DetailArea): [Point, Point] | null {
  const dx = b.x - a.x, dy = b.y - a.y;
  let start = 0, end = 1;
  const ps = [-dx, dx, -dy, dy], qs = [a.x - area.x, area.x + area.width - a.x, a.y - area.y, area.y + area.height - a.y];
  for (let i = 0; i < 4; i++) {
    if (ps[i] === 0) { if (qs[i] < 0) return null; continue; }
    const t = qs[i] / ps[i];
    if (ps[i] < 0) start = Math.max(start, t); else end = Math.min(end, t);
    if (start > end) return null;
  }
  const point = (t: number) => ({ x: Math.max(area.x, Math.min(area.x + area.width, a.x + t * dx)),
    y: Math.max(area.y, Math.min(area.y + area.height, a.y + t * dy)) });
  return [point(start), point(end)];
}

function flatten(segments: readonly CubicSegment[]): Point[] {
  const result: Point[] = [];
  const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const visit = (s: CubicSegment, depth: number) => {
    const error = Math.max(distanceToSegment(s.c1, s.from, s.to), distanceToSegment(s.c2, s.from, s.to));
    if (error <= 0.05) { result.push(s.from); return; }
    if (depth >= 16) throw new RangeError('Curve clipping precision limit exceeded');
    const a = mid(s.from, s.c1), b = mid(s.c1, s.c2), c = mid(s.c2, s.to);
    const d = mid(a, b), e = mid(b, c), m = mid(d, e);
    visit({ from: s.from, c1: a, c2: d, to: m }, depth + 1);
    visit({ from: m, c1: e, c2: c, to: s.to }, depth + 1);
  };
  for (const s of segments) visit(s, 0);
  if (segments.length) result.push(segments[segments.length - 1].to);
  return result;
}

function simplify(points: Point[]): Point[] {
  const result: Point[] = [];
  for (const p of points) {
    if (result.length && same(result[result.length - 1], p)) continue;
    while (result.length >= 2 && distanceToSegment(result[result.length - 1], result[result.length - 2], p) < 1e-8) result.pop();
    result.push(p);
  }
  return result;
}

function insideRings(rings: Point[][], point: Point): boolean {
  let inside = false;
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < a.x + (b.x - a.x) * (point.y - a.y) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}
