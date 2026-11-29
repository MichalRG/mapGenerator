import type { Point } from './coordinates';

export interface WorldRiverJunction {
  receiver: number;
  point: Point;
}

export class WorldRiverIndex {
  private readonly segments = new Map<string, Segment[]>();
  private readonly courses = new Map<number, Segment[]>();
  private readonly bucketSize: number;
  private readonly clearance: number;

  constructor(clearance: number) {
    this.clearance = clearance;
    this.bucketSize = 2 * clearance;
  }

  conflicts(
    points: readonly Point[],
    junction: WorldRiverJunction | null,
  ): boolean {
    const arc = cumulative(points);
    const joined = junction ? this.courses.get(junction.receiver) : undefined;
    const seen = new Set<Segment>();
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      seen.clear();
      for (const key of this.keys(a, b, 0)) {
        for (const segment of this.segments.get(key) ?? []) {
          if (seen.has(segment)) continue;
          seen.add(segment);
          const contact = intersection(a, b, segment.a, segment.b);
          const shared =
            junction &&
            (segment.reach === junction.receiver ||
              (segment.junction?.receiver === junction.receiver &&
                samePoint(segment.junction.point, junction.point)));
          if (
            contact &&
            (contact.overlap ||
              !shared ||
              !junction ||
              i !== points.length - 1 ||
              !samePoint(b, junction.point) ||
              !samePoint(contact.point, junction.point))
          )
            return true;
          let at: number | null = null;
          if (shared && junction) {
            at =
              segment.reach === junction.receiver
                ? position(joined ?? [], junction.point)
                : (this.courses.get(segment.reach)?.at(-1)?.end ?? null);
          }
          const first = clip(
            a,
            b,
            arc[i - 1],
            arc[i],
            shared ? arc[arc.length - 1] : null,
            2 * this.clearance,
          );
          const second = clip(
            segment.a,
            segment.b,
            segment.start,
            segment.end,
            at,
            2 * this.clearance,
          );
          for (const x of first)
            for (const y of second) {
              if (x.local && y.local) continue;
              if (segmentDistance(x.a, x.b, y.a, y.b) < this.clearance - 1e-8)
                return true;
            }
        }
      }
    }
    return false;
  }

  add(
    reach: number,
    points: readonly Point[],
    junction: WorldRiverJunction | null,
  ): void {
    const arc = cumulative(points);
    const course: Segment[] = [];
    for (let i = 1; i < points.length; i++) {
      const segment: Segment = {
        reach,
        a: points[i - 1],
        b: points[i],
        junction,
        start: arc[i - 1],
        end: arc[i],
      };
      course.push(segment);
      for (const key of this.keys(segment.a, segment.b, this.clearance)) {
        const bucket = this.segments.get(key);
        if (bucket) bucket.push(segment);
        else this.segments.set(key, [segment]);
      }
    }
    this.courses.set(reach, course);
  }

  private keys(a: Point, b: Point, padding: number): Set<string> {
    const keys = new Set<string>();
    const steps = Math.max(
      1,
      Math.ceil(
        Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / this.bucketSize,
      ),
    );
    for (let i = 0; i < steps; i++) {
      const ax = a.x + ((b.x - a.x) * i) / steps;
      const ay = a.y + ((b.y - a.y) * i) / steps;
      const bx = a.x + ((b.x - a.x) * (i + 1)) / steps;
      const by = a.y + ((b.y - a.y) * (i + 1)) / steps;
      // Include both buckets at an exact border, including grid-corner contacts.
      for (
        let x = Math.floor(
          (Math.min(ax, bx) - padding - 1e-8) / this.bucketSize,
        );
        x <= Math.floor((Math.max(ax, bx) + padding) / this.bucketSize);
        x++
      ) {
        for (
          let y = Math.floor(
            (Math.min(ay, by) - padding - 1e-8) / this.bucketSize,
          );
          y <= Math.floor((Math.max(ay, by) + padding) / this.bucketSize);
          y++
        )
          keys.add(`${x},${y}`);
      }
    }
    return keys;
  }
}

interface Segment {
  reach: number;
  a: Point;
  b: Point;
  junction: WorldRiverJunction | null;
  start: number;
  end: number;
}

function cumulative(points: readonly Point[]): number[] {
  const arc = [0];
  for (let i = 1; i < points.length; i++)
    arc.push(
      arc[i - 1] +
        Math.hypot(
          points[i].x - points[i - 1].x,
          points[i].y - points[i - 1].y,
        ),
    );
  return arc;
}

function position(segments: readonly Segment[], point: Point): number | null {
  for (const segment of segments) {
    if (distance(point, segment.a, segment.b) > 1e-7) continue;
    return (
      segment.start + Math.hypot(point.x - segment.a.x, point.y - segment.a.y)
    );
  }
  return null;
}

function clip(
  a: Point,
  b: Point,
  start: number,
  end: number,
  at: number | null,
  window: number,
): { a: Point; b: Point; local: boolean }[] {
  if (end === start)
    return [{ a, b, local: at !== null && Math.abs(start - at) <= window }];
  const cuts = [start, end];
  if (at !== null)
    for (const edge of [at - window, at + window])
      if (edge > start && edge < end) cuts.push(edge);
  cuts.sort((x, y) => x - y);
  const point = (s: number) => ({
    x: a.x + ((b.x - a.x) * (s - start)) / (end - start),
    y: a.y + ((b.y - a.y) * (s - start)) / (end - start),
  });
  return cuts.slice(1).map((s, i) => ({
    a: point(cuts[i]),
    b: point(s),
    local: at !== null && Math.abs((cuts[i] + s) / 2 - at) < window,
  }));
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  if (intersection(a, b, c, d)) return 0;
  return Math.min(
    distance(a, c, d),
    distance(b, c, d),
    distance(c, a, b),
    distance(d, a, b),
  );
}

function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) <= 1e-8 && Math.abs(a.y - b.y) <= 1e-8;
}

function distance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const square = dx * dx + dy * dy;
  const t = square
    ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / square))
    : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function intersection(
  a: Point,
  b: Point,
  c: Point,
  d: Point,
): { point: Point; overlap: boolean } | null {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const ex = d.x - c.x,
    ey = d.y - c.y;
  const cross = dx * ey - dy * ex;
  const cx = c.x - a.x,
    cy = c.y - a.y;
  if (Math.abs(cross) > 1e-8) {
    const t = (cx * ey - cy * ex) / cross;
    const u = (cx * dy - cy * dx) / cross;
    if (t < -1e-8 || t > 1 + 1e-8 || u < -1e-8 || u > 1 + 1e-8) return null;
    return { point: { x: a.x + t * dx, y: a.y + t * dy }, overlap: false };
  }
  if (Math.abs(cx * dy - cy * dx) > 1e-8) return null;
  const square = dx * dx + dy * dy;
  if (!square)
    return distance(a, c, d) <= 1e-8 ? { point: a, overlap: false } : null;
  const t0 = (cx * dx + cy * dy) / square;
  const t1 = ((d.x - a.x) * dx + (d.y - a.y) * dy) / square;
  const lo = Math.max(0, Math.min(t0, t1));
  const hi = Math.min(1, Math.max(t0, t1));
  if (hi < lo - 1e-8) return null;
  return {
    point: { x: a.x + lo * dx, y: a.y + lo * dy },
    overlap: (hi - lo) * Math.sqrt(square) > 1e-8,
  };
}
