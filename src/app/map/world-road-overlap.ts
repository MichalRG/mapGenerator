import type { Point } from './coordinates';
import { isLandSegment, type LandSegmentGrid } from './land-segment';
import { MAX_PATH_POINTS, type GeneratedRoad } from './paths';
import type { GeneratedRoadLeg, GeneratedRoadLink } from './world-road-network';

export function normalizeGeneratedRoads(
  paths: readonly GeneratedRoad[],
  links: readonly GeneratedRoadLink[],
  grid: LandSegmentGrid,
): { paths: GeneratedRoad[]; links: GeneratedRoadLink[] } | null {
  const edges: Edge[] = [];
  const byPath = paths.map((path, pathIndex) =>
    path.points.slice(1).map((b, i) => {
      const edge: Edge = {
        a: path.points[i],
        b,
        pathIndex,
        cuts: [0, 1],
        atoms: [],
      };
      edges.push(edge);
      return edge;
    }),
  );
  const index = new SegmentIndex<Edge>();
  let changed = false;
  for (const edge of edges) {
    for (const other of index.near(edge)) {
      const overlap = sharedInterval(edge, other);
      if (!overlap) continue;
      changed = true;
      for (const t of overlap) {
        const p = interpolate(edge, t);
        edge.cuts.push(t);
        other.cuts.push(Math.max(0, Math.min(1, project(other, p))));
      }
    }
    index.add(edge);
  }
  if (!changed) return { paths: [...paths], links: [...links] };

  const canonical = new SegmentIndex<Atom>();
  const order = paths
    .map((_, i) => i)
    .sort(
      (a, b) =>
        Number(paths[a].lineStyle === 'dashed') -
          Number(paths[b].lineStyle === 'dashed') || a - b,
    );
  for (const pathIndex of order) {
    for (const edge of byPath[pathIndex]) {
      edge.cuts.sort((a, b) => a - b);
      const cuts = edge.cuts.filter(
        (t, i, all) => !i || t - all[i - 1] > 1e-12,
      );
      for (let i = 1; i < cuts.length; i++) {
        const atom: Atom = {
          a: interpolate(edge, cuts[i - 1]),
          b: interpolate(edge, cuts[i]),
          pathIndex,
          owner: undefined,
          leg: undefined,
        };
        const owner = canonical
          .near(atom)
          .find(
            (other) =>
              sharedInterval(atom, other) !== null &&
              ((close(atom.a, other.a) && close(atom.b, other.b)) ||
                (close(atom.a, other.b) && close(atom.b, other.a))),
          );
        atom.owner = owner ?? atom;
        if (!owner) canonical.add(atom);
        edge.atoms.push(atom);
      }
    }
  }
  const output: GeneratedRoad[] = [];
  for (const pathIndex of order) {
    let run: Atom[] = [];
    const flush = () => {
      if (!run.length) return;
      const points = [run[0].a, ...run.map((atom) => atom.b)];
      output.push({ ...paths[pathIndex], points });
      for (const [i, atom] of run.entries())
        atom.leg = {
          pathIndex: output.length - 1,
          startVertex: i,
          endVertex: i + 1,
        };
      run = [];
    };
    for (const edge of byPath[pathIndex]) {
      for (const atom of edge.atoms) {
        if (atom.owner !== atom) {
          flush();
          continue;
        }
        if (run.length && !equal(run.at(-1)!.b, atom.a)) flush();
        run.push(atom);
        if (run.length === MAX_PATH_POINTS - 1) flush();
      }
    }
    flush();
  }
  const remapped: GeneratedRoadLink[] = [];
  for (const link of links) {
    const legs: GeneratedRoadLeg[] = [];
    let previous: Point | undefined;
    const append = (leg: GeneratedRoadLeg) => {
      const last = legs.at(-1);
      if (
        last &&
        last.pathIndex === leg.pathIndex &&
        last.endVertex === leg.startVertex &&
        Math.sign(last.endVertex - last.startVertex) ===
          Math.sign(leg.endVertex - leg.startVertex)
      )
        last.endVertex = leg.endVertex;
      else legs.push({ ...leg });
    };
    const bridge = (a: Point, b: Point, source: GeneratedRoad) => {
      if (equal(a, b)) return;
      output.push({ ...source, points: [a, b] });
      append({ pathIndex: output.length - 1, startVertex: 0, endVertex: 1 });
    };
    for (const [legIndex, leg] of link.legs.entries()) {
      const direction = Math.sign(leg.endVertex - leg.startVertex);
      const source = paths[leg.pathIndex];
      previous ??= source.points[leg.startVertex];
      for (let i = leg.startVertex; i !== leg.endVertex; i += direction) {
        const atoms = byPath[leg.pathIndex][Math.min(i, i + direction)].atoms;
        for (const atom of direction > 0 ? atoms : [...atoms].reverse()) {
          const owner = atom.owner!;
          const forward = close(direction > 0 ? atom.a : atom.b, owner.a);
          const start = forward ? owner.a : owner.b;
          const end = forward ? owner.b : owner.a;
          bridge(previous, start, source);
          const reference = owner.leg!;
          append(
            forward
              ? reference
              : {
                  pathIndex: reference.pathIndex,
                  startVertex: reference.endVertex,
                  endVertex: reference.startVertex,
                },
          );
          previous = end;
        }
      }
      if (legIndex === link.legs.length - 1) {
        const end = source.points[leg.endVertex];
        bridge(previous, end, source);
        previous = end;
      }
    }
    remapped.push({ ...link, legs });
  }
  for (const path of output)
    for (let i = 1; i < path.points.length; i++)
      if (!isLandSegment(grid, path.points[i - 1], path.points[i])) return null;
  return { paths: output, links: remapped };
}

const TOLERANCE = 0.000001;
interface Segment {
  a: Point;
  b: Point;
}
interface Edge extends Segment {
  pathIndex: number;
  cuts: number[];
  atoms: Atom[];
}
interface Atom extends Segment {
  pathIndex: number;
  owner: Atom | undefined;
  leg: GeneratedRoadLeg | undefined;
}

class SegmentIndex<T extends Segment> {
  private readonly buckets = new Map<string, T[]>();
  private keys(segment: Segment): string[] {
    const keys: string[] = [];
    for (
      let y = Math.floor(
        (Math.min(segment.a.y, segment.b.y) - TOLERANCE) / 128,
      );
      y <= Math.floor((Math.max(segment.a.y, segment.b.y) + TOLERANCE) / 128);
      y++
    )
      for (
        let x = Math.floor(
          (Math.min(segment.a.x, segment.b.x) - TOLERANCE) / 128,
        );
        x <= Math.floor((Math.max(segment.a.x, segment.b.x) + TOLERANCE) / 128);
        x++
      )
        keys.push(`${x},${y}`);
    return keys;
  }
  add(segment: T): void {
    for (const key of this.keys(segment)) {
      const bucket = this.buckets.get(key) ?? [];
      bucket.push(segment);
      this.buckets.set(key, bucket);
    }
  }
  near(segment: Segment): T[] {
    const result = new Set<T>();
    for (const key of this.keys(segment))
      for (const other of this.buckets.get(key) ?? []) result.add(other);
    return [...result];
  }
}

function project(segment: Segment, p: Point): number {
  const dx = segment.b.x - segment.a.x,
    dy = segment.b.y - segment.a.y;
  return (
    ((p.x - segment.a.x) * dx + (p.y - segment.a.y) * dy) / (dx * dx + dy * dy)
  );
}
function interpolate(segment: Segment, t: number): Point {
  if (t === 0) return segment.a;
  if (t === 1) return segment.b;
  return {
    x: segment.a.x + (segment.b.x - segment.a.x) * t,
    y: segment.a.y + (segment.b.y - segment.a.y) * t,
  };
}
function sharedInterval(a: Segment, b: Segment): [number, number] | null {
  const length = Math.hypot(a.b.x - a.a.x, a.b.y - a.a.y);
  if (!length) return null;
  const distance = (p: Point) =>
    Math.abs(
      (p.x - a.a.x) * (a.b.y - a.a.y) - (p.y - a.a.y) * (a.b.x - a.a.x),
    ) / length;
  if (distance(b.a) > TOLERANCE || distance(b.b) > TOLERANCE) return null;
  const first = project(a, b.a),
    last = project(a, b.b);
  const low = Math.max(0, Math.min(first, last)),
    high = Math.min(1, Math.max(first, last));
  return (high - low) * length > TOLERANCE ? [low, high] : null;
}
function close(a: Point, b: Point): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= TOLERANCE;
}
function equal(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}
