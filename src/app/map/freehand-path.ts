import { distanceToSegment, type Point } from './coordinates';
import { MAX_PATH_POINTS, type PathKind } from './paths';
import { createPrng } from './prng';

export type PathWobble = 'off' | 'low' | 'high';

export class FreehandPathSamples {
  constructor(
    start: Point,
    private readonly pressScale: number,
  ) {
    this.points = [{ ...start }];
  }

  append(point: Point): void {
    const last = this.points[this.points.length - 1];
    if (point.x === last.x && point.y === last.y) return;
    if (this.points.length === 2048)
      this.points = simplify(this.points, 0.5 / this.pressScale, 1024);
    this.points.push({ ...point });
  }

  previewPoints(): Point[] {
    const points = this.points;
    const count = Math.min(points.length, MAX_PATH_POINTS);
    return Array.from({ length: count }, (_, i) => ({
      ...points[Math.round((i * (points.length - 1)) / Math.max(1, count - 1))],
    }));
  }

  finish(kind: PathKind, wobble: PathWobble = 'off', seed = 0): Point[] {
    const points = simplify(this.points, 2 / this.pressScale, MAX_PATH_POINTS);
    if (!points.some((p) => p.x !== points[0].x || p.y !== points[0].y))
      return [];
    if (kind === 'river' || wobble !== 'off') {
      while (points.length < MAX_PATH_POINTS) {
        let longest = 0,
          index = -1;
        for (let i = 1; i < points.length; i++) {
          const length = Math.hypot(
            points[i].x - points[i - 1].x,
            points[i].y - points[i - 1].y,
          );
          if (length > longest) {
            longest = length;
            index = i;
          }
        }
        if (
          index < 0 ||
          (longest <= 24 / this.pressScale &&
            (kind !== 'river' || points.length >= 5))
        )
          break;
        const a = points[index - 1],
          b = points[index];
        const middle = { x: a.x + (b.x - a.x) / 2, y: a.y + (b.y - a.y) / 2 };
        if (
          (middle.x === a.x && middle.y === a.y) ||
          (middle.x === b.x && middle.y === b.y)
        )
          break;
        points.splice(index, 0, middle);
      }
    }
    if (wobble === 'off') return points;
    const random = createPrng(seed);
    return points.map((p, i) => {
      if (i === 0 || i === points.length - 1) return p;
      let dx = points[i + 1].x - points[i - 1].x;
      let dy = points[i + 1].y - points[i - 1].y;
      if (dx === 0 && dy === 0) {
        dx = p.x - points[i - 1].x;
        dy = p.y - points[i - 1].y;
      }
      const length = Math.hypot(dx, dy);
      const noise = random.next() - 0.5;
      const offset =
        ((noise < 0 ? -1 : 1) *
          (0.5 + Math.abs(noise)) *
          (wobble === 'low' ? 1.5 : 3)) /
        this.pressScale;
      return length
        ? { x: p.x - (dy / length) * offset, y: p.y + (dx / length) * offset }
        : p;
    });
  }

  private points: Point[];
}

function simplify(points: Point[], tolerance: number, cap: number): Point[] {
  const kept = new Set([0, points.length - 1]);
  const spans: { start: number; end: number; split: number; error: number }[] =
    [];
  const add = (start: number, end: number): void => {
    let error = tolerance,
      split = -1;
    for (let i = start + 1; i < end; i++) {
      const distance = distanceToSegment(points[i], points[start], points[end]);
      if (distance > error) {
        error = distance;
        split = i;
      }
    }
    if (split >= 0) spans.push({ start, end, split, error });
  };
  add(0, points.length - 1);
  while (spans.length && kept.size < cap) {
    let best = 0;
    for (let i = 1; i < spans.length; i++) {
      if (
        spans[i].error > spans[best].error ||
        (spans[i].error === spans[best].error &&
          spans[i].start < spans[best].start)
      )
        best = i;
    }
    const span = spans.splice(best, 1)[0];
    kept.add(span.split);
    add(span.start, span.split);
    add(span.split, span.end);
  }
  return [...kept].sort((a, b) => a - b).map((i) => ({ ...points[i] }));
}
