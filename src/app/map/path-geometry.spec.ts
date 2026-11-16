import type { Point } from './coordinates';
import {
  PATH_SAMPLES_PER_SEGMENT,
  distanceToPath,
  hitTestHandle,
  hitTestPath,
  pathSegments,
  samplePath,
  type CubicSegment,
} from './path-geometry';
import { PATH_HANDLE_RADIUS_PX, PATH_HIT_TOLERANCE_PX, type PlacedPath } from './paths';

// Every value that comes out of a new function is stored in an explicitly typed variable, so the
// callbacks below never depend on a contextual type from a module that may not exist yet.

const pt = (x: number, y: number): Point => ({ x, y });
const copyPoints = (points: readonly Point[]): Point[] => points.map((p: Point): Point => ({ x: p.x, y: p.y }));

function deepFreeze(points: Point[]): Point[] {
  for (const p of points) Object.freeze(p);
  return Object.freeze(points) as Point[];
}

function closePoint(actual: Point, expected: Point, digits = 9): void {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
}

/** The Catmull-Rom to Bezier conversion, written out independently of the implementation. */
function referenceSegment(points: Point[], i: number): CubicSegment {
  const n = points.length;
  const at = (k: number): Point => points[Math.min(n - 1, Math.max(0, k))];
  const p0 = at(i - 1);
  const p1 = at(i);
  const p2 = at(i + 1);
  const p3 = at(i + 2);
  return {
    from: pt(p1.x, p1.y),
    c1: pt(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6),
    c2: pt(p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6),
    to: pt(p2.x, p2.y),
  };
}

function bezierAt(seg: CubicSegment, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * seg.from.x + b * seg.c1.x + c * seg.c2.x + d * seg.to.x,
    y: a * seg.from.y + b * seg.c1.y + c * seg.c2.y + d * seg.to.y,
  };
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function road(width: number, ...points: Point[]): PlacedPath {
  return { kind: 'road', width, points };
}

/** A straight horizontal path whose samples are exactly 10 units apart. */
const LINE: Point[] = [pt(0, 0), pt(160, 0)];

describe('pathSegments', () => {
  const FIVE: Point[] = [pt(0, 0), pt(40, 10), pt(70, 60), pt(120, 50), pt(150, 100)];

  it('returns no segments for no points and for a single point', () => {
    expect(pathSegments([])).toEqual([]);
    expect(pathSegments([pt(3, 4)])).toEqual([]);
  });

  it('returns n minus 1 segments for n points', () => {
    for (const n of [2, 3, 5]) {
      const segments: CubicSegment[] = pathSegments(FIVE.slice(0, n));
      expect(segments.length).toBe(n - 1);
    }
  });

  it('runs segment i from point i to point i plus 1', () => {
    const segments: CubicSegment[] = pathSegments(FIVE);
    for (let i = 0; i < FIVE.length - 1; i++) {
      expect(segments[i].from).toEqual(FIVE[i]);
      expect(segments[i].to).toEqual(FIVE[i + 1]);
    }
  });

  it('places the control points by the uniform Catmull-Rom rule with duplicated end points', () => {
    const segments: CubicSegment[] = pathSegments(FIVE);
    for (let i = 0; i < FIVE.length - 1; i++) {
      const expected = referenceSegment(FIVE, i);
      closePoint(segments[i].c1, expected.c1);
      closePoint(segments[i].c2, expected.c2);
    }
  });

  it('gives the first segment of a 4 point path the control points worked out by hand', () => {
    const segments: CubicSegment[] = pathSegments([pt(0, 0), pt(10, 10), pt(20, 0), pt(30, 10)]);
    closePoint(segments[0].c1, pt(10 / 6, 10 / 6));
    closePoint(segments[0].c2, pt(10 - 20 / 6, 10));
    closePoint(segments[1].c1, pt(10 + 20 / 6, 10));
    closePoint(segments[1].c2, pt(20 - 20 / 6, 0));
    closePoint(segments[2].c1, pt(20 + 20 / 6, 0));
    closePoint(segments[2].c2, pt(30 - 10 / 6, 10 - 10 / 6));
  });

  it('joins consecutive segments end to start', () => {
    const segments: CubicSegment[] = pathSegments(FIVE);
    for (let i = 0; i < segments.length - 1; i++) {
      expect(segments[i].to).toEqual(segments[i + 1].from);
    }
  });

  it('puts both control points of a 2 point path on the chord at 1/6 and 5/6', () => {
    const segments: CubicSegment[] = pathSegments([pt(0, 0), pt(30, 60)]);
    expect(segments.length).toBe(1);
    closePoint(segments[0].c1, pt(5, 10));
    closePoint(segments[0].c2, pt(25, 50));
  });

  it('bends a 3 point path away from both chords', () => {
    const points: Point[] = [pt(0, 0), pt(10, 10), pt(20, 0)];
    const segments: CubicSegment[] = pathSegments(points);
    for (let i = 0; i < 2; i++) {
      const mid = bezierAt(segments[i], 0.5);
      expect(distanceToSegment(mid, points[i], points[i + 1])).toBeGreaterThan(0.1);
    }
  });

  it('pathSegments does not change its input, even when the input is frozen', () => {
    const points = deepFreeze(copyPoints(FIVE));
    expect(() => pathSegments(points)).not.toThrow();
    expect(points).toEqual(FIVE);
  });

  it('returns fresh objects that do not alias the input points or earlier results', () => {
    const points = copyPoints(FIVE);
    const first: CubicSegment[] = pathSegments(points);
    const second: CubicSegment[] = pathSegments(points);
    expect(first[0]).not.toBe(second[0]);
    expect(first[0].from).not.toBe(points[0]);
    expect(first[0].to).not.toBe(points[1]);
    first[0].from.x = 999;
    first[0].c1.y = 999;
    expect(points).toEqual(FIVE);
    expect(pathSegments(points)).toEqual(second);
  });
});

describe('samplePath', () => {
  const THREE: Point[] = [pt(0, 0), pt(10, 10), pt(20, 0)];
  const FIVE: Point[] = [pt(0, 0), pt(40, 10), pt(70, 60), pt(120, 50), pt(150, 100)];

  it('samples 16 points per segment by default', () => {
    expect(PATH_SAMPLES_PER_SEGMENT).toBe(16);
  });

  it('returns (n minus 1) times the samples per segment plus 1 points', () => {
    for (const n of [2, 3, 5]) {
      const samples: Point[] = samplePath(FIVE.slice(0, n));
      expect(samples.length).toBe((n - 1) * 16 + 1);
    }
    const custom: Point[] = samplePath(FIVE, 4);
    expect(custom.length).toBe(4 * 4 + 1);
  });

  it('starts at the first point and ends at the last point', () => {
    const samples: Point[] = samplePath(FIVE);
    expect(samples[0]).toEqual(FIVE[0]);
    expect(samples[samples.length - 1]).toEqual(FIVE[FIVE.length - 1]);
  });

  it('contains every control point exactly at index i times the samples per segment', () => {
    for (const s of [16, 5, 1]) {
      const samples: Point[] = samplePath(FIVE, s);
      for (let i = 0; i < FIVE.length; i++) {
        expect(samples[i * s], `s=${s} i=${i}`).toEqual(FIVE[i]);
      }
    }
  });

  it('returns a copy of a single point', () => {
    const only = pt(7, 9);
    const samples: Point[] = samplePath([only]);
    expect(samples).toEqual([pt(7, 9)]);
    expect(samples[0]).not.toBe(only);
  });

  it('returns no samples for no points', () => {
    expect(samplePath([])).toEqual([]);
  });

  it('keeps the samples of a 2 point path on its straight segment', () => {
    const samples: Point[] = samplePath([pt(0, 0), pt(30, 60)]);
    expect(samples.length).toBe(17);
    for (const s of samples) {
      expect(s.y).toBeCloseTo(2 * s.x, 9);
      expect(s.x).toBeGreaterThanOrEqual(-1e-9);
      expect(s.x).toBeLessThanOrEqual(30 + 1e-9);
    }
  });

  it('keeps every sample of a curved path on the Bezier curves', () => {
    const segments: CubicSegment[] = pathSegments(THREE);
    const dense: Point[] = [];
    for (const seg of segments) {
      for (let k = 0; k <= 2000; k++) dense.push(bezierAt(seg, k / 2000));
    }
    const samples: Point[] = samplePath(THREE);
    for (const s of samples) {
      let best = Infinity;
      for (let k = 0; k < dense.length - 1; k++) {
        best = Math.min(best, distanceToSegment(s, dense[k], dense[k + 1]));
      }
      expect(best).toBeLessThan(0.05);
    }
  });

  it('samplePath does not change its input, even when the input is frozen', () => {
    const points = deepFreeze(copyPoints(FIVE));
    expect(() => samplePath(points)).not.toThrow();
    expect(points).toEqual(FIVE);
  });

  it('returns fresh points that do not alias the input', () => {
    const points = copyPoints(FIVE);
    const samples: Point[] = samplePath(points);
    samples[0].x = 999;
    samples[16].y = 999;
    expect(points).toEqual(FIVE);
  });

  it('floors a non-integer samples per segment', () => {
    const samples: Point[] = samplePath(FIVE, 4.9);
    expect(samples.length).toBe(4 * 4 + 1);
    for (let i = 0; i < FIVE.length; i++) expect(samples[i * 4]).toEqual(FIVE[i]);
  });

  it('uses at least 1 sample per segment', () => {
    for (const s of [0.5, 0, -3]) {
      const samples: Point[] = samplePath(FIVE, s);
      expect(samples, `s=${s}`).toEqual(FIVE);
    }
  });
});

describe('distanceToPath', () => {
  it('is Infinity for a path without points', () => {
    expect(distanceToPath([], pt(1, 1))).toBe(Infinity);
  });

  it('is the distance to the point for a path with a single point', () => {
    expect(distanceToPath([pt(0, 0)], pt(3, 4))).toBe(5);
  });

  it('measures the perpendicular distance to a straight path', () => {
    expect(distanceToPath(LINE, pt(80, 8))).toBe(8);
    expect(distanceToPath(LINE, pt(80, -8))).toBe(8);
    expect(distanceToPath(LINE, pt(80, 0))).toBe(0);
  });

  it('measures the distance to the end point beyond either end', () => {
    expect(distanceToPath(LINE, pt(-10, 0))).toBeCloseTo(10, 9);
    expect(distanceToPath(LINE, pt(170, 0))).toBeCloseTo(10, 9);
    expect(distanceToPath(LINE, pt(163, 4))).toBeCloseTo(5, 9);
  });

  it('is zero at every control point of a curved path', () => {
    const points: Point[] = [pt(0, 0), pt(40, 10), pt(70, 60), pt(120, 50)];
    for (const p of points) expect(distanceToPath(points, p)).toBeCloseTo(0, 9);
  });

  it('is never more than the distance to the nearest control point', () => {
    const points: Point[] = [pt(0, 0), pt(40, 10), pt(70, 60), pt(120, 50)];
    const probe = pt(55, 20);
    const nearestControl = Math.min(...points.map((p: Point): number => Math.hypot(p.x - probe.x, p.y - probe.y)));
    const d: number = distanceToPath(points, probe);
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThanOrEqual(nearestControl + 1e-9);
  });

  it('does not change its input', () => {
    const points = deepFreeze(copyPoints(LINE));
    expect(() => distanceToPath(points, pt(5, 5))).not.toThrow();
    expect(points).toEqual(LINE);
  });
});

describe('hitTestPath', () => {
  const WIDTH_4: PlacedPath[] = [road(4, ...LINE)];

  it('hits exactly at width over 2 plus the 6 px tolerance at view scale 1', () => {
    expect(PATH_HIT_TOLERANCE_PX).toBe(6);
    expect(hitTestPath(WIDTH_4, pt(80, 8), 1)).toBe(0);
    expect(hitTestPath(WIDTH_4, pt(80, 8.01), 1)).toBe(-1);
    expect(hitTestPath(WIDTH_4, pt(80, -8), 1)).toBe(0);
    expect(hitTestPath(WIDTH_4, pt(80, -8.01), 1)).toBe(-1);
  });

  it('shrinks the tolerance to 3 screen pixels at view scale 2', () => {
    expect(hitTestPath(WIDTH_4, pt(80, 5), 2)).toBe(0);
    expect(hitTestPath(WIDTH_4, pt(80, 5.01), 2)).toBe(-1);
  });

  it('grows the tolerance in map units when zoomed out to view scale 0.5', () => {
    expect(hitTestPath(WIDTH_4, pt(80, 14), 0.5)).toBe(0);
    expect(hitTestPath(WIDTH_4, pt(80, 14.01), 0.5)).toBe(-1);
  });

  it('adds half of the path width to the tolerance', () => {
    const wide: PlacedPath[] = [road(10, ...LINE)];
    expect(hitTestPath(wide, pt(80, 11), 1)).toBe(0);
    expect(hitTestPath(wide, pt(80, 11.01), 1)).toBe(-1);
  });

  it('uses the full width over 2 for a river, also at its narrow source end', () => {
    const river: PlacedPath[] = [{ kind: 'river', width: 10, points: copyPoints(LINE) }];
    expect(hitTestPath(river, pt(0, 10), 1)).toBe(0);
    expect(hitTestPath(river, pt(0, 11), 1)).toBe(0);
    expect(hitTestPath(river, pt(0, 11.01), 1)).toBe(-1);
  });

  it('uses the same tolerance for a sea route', () => {
    const route: PlacedPath[] = [{ kind: 'sea-route', width: 4, points: copyPoints(LINE) }];
    expect(hitTestPath(route, pt(80, 8), 1)).toBe(0);
    expect(hitTestPath(route, pt(80, 8.01), 1)).toBe(-1);
  });

  it('lets the later index win where paths overlap', () => {
    const paths: PlacedPath[] = [road(4, ...LINE), road(4, ...LINE), road(4, ...LINE)];
    expect(hitTestPath(paths, pt(80, 1), 1)).toBe(2);
  });

  it('returns the earlier path when only the earlier one is hit', () => {
    const paths: PlacedPath[] = [road(30, ...LINE), road(2, pt(0, 100), pt(160, 100))];
    expect(hitTestPath(paths, pt(80, 3), 1)).toBe(0);
  });

  it('returns the later path when only the later one is hit', () => {
    const paths: PlacedPath[] = [road(2, pt(0, 100), pt(160, 100)), road(30, ...LINE)];
    expect(hitTestPath(paths, pt(80, 3), 1)).toBe(1);
  });

  it('returns minus 1 when no path is near the point', () => {
    const paths: PlacedPath[] = [road(4, ...LINE), road(4, pt(0, 100), pt(160, 100))];
    expect(hitTestPath(paths, pt(80, 50), 1)).toBe(-1);
  });

  it('returns minus 1 for an empty list of paths', () => {
    expect(hitTestPath([], pt(0, 0), 1)).toBe(-1);
  });

  it('hitTestPath returns minus 1 for a point with a non-finite coordinate', () => {
    expect(hitTestPath(WIDTH_4, pt(NaN, 0), 1)).toBe(-1);
    expect(hitTestPath(WIDTH_4, pt(80, NaN), 1)).toBe(-1);
    expect(hitTestPath(WIDTH_4, pt(Infinity, 0), 1)).toBe(-1);
    expect(hitTestPath(WIDTH_4, pt(80, -Infinity), 1)).toBe(-1);
  });

  it('hitTestPath returns minus 1 for a view scale that is not finite or not positive', () => {
    for (const scale of [NaN, Infinity, -Infinity, 0, -1]) {
      expect(hitTestPath(WIDTH_4, pt(80, 0), scale), `scale=${scale}`).toBe(-1);
    }
  });

  it('never hits a path without points and hits a single point path within range', () => {
    const empty: PlacedPath[] = [road(4)];
    expect(hitTestPath(empty, pt(0, 0), 1)).toBe(-1);
    const single: PlacedPath[] = [road(4, pt(50, 50))];
    expect(hitTestPath(single, pt(58, 50), 1)).toBe(0);
    expect(hitTestPath(single, pt(58.01, 50), 1)).toBe(-1);
  });

  it('hitTestPath does not change the paths', () => {
    const paths: PlacedPath[] = [road(4, pt(0, 0), pt(160, 0)), road(6, pt(0, 20), pt(160, 20))];
    const before: PlacedPath[] = JSON.parse(JSON.stringify(paths)) as PlacedPath[];
    for (const p of paths) {
      Object.freeze(p);
      deepFreeze(p.points);
    }
    expect(() => hitTestPath(paths, pt(80, 3), 1)).not.toThrow();
    expect(paths).toEqual(before);
  });
});

describe('hitTestHandle', () => {
  const HANDLES: Point[] = [pt(0, 0), pt(100, 0)];

  it('hits a handle exactly at the 8 px radius at view scale 1', () => {
    expect(PATH_HANDLE_RADIUS_PX).toBe(8);
    expect(hitTestHandle(HANDLES, pt(8, 0), 1)).toBe(0);
    expect(hitTestHandle(HANDLES, pt(8.01, 0), 1)).toBe(-1);
    expect(hitTestHandle(HANDLES, pt(100, 8), 1)).toBe(1);
    expect(hitTestHandle(HANDLES, pt(100, 8.01), 1)).toBe(-1);
  });

  it('shrinks the radius to 4 map units at view scale 2', () => {
    expect(hitTestHandle(HANDLES, pt(4, 0), 2)).toBe(0);
    expect(hitTestHandle(HANDLES, pt(4.01, 0), 2)).toBe(-1);
  });

  it('grows the radius to 16 map units at view scale 0.5', () => {
    expect(hitTestHandle(HANDLES, pt(16, 0), 0.5)).toBe(0);
    expect(hitTestHandle(HANDLES, pt(16.01, 0), 0.5)).toBe(-1);
  });

  it('returns the nearest handle when several are in range', () => {
    const close: Point[] = [pt(0, 0), pt(10, 0)];
    expect(hitTestHandle(close, pt(7, 0), 1)).toBe(1);
    expect(hitTestHandle(close, pt(2, 0), 1)).toBe(0);
  });

  it('returns the higher index when two handles are equally near', () => {
    const close: Point[] = [pt(0, 0), pt(10, 0)];
    expect(hitTestHandle(close, pt(5, 0), 1)).toBe(1);
  });

  it('returns the last of several handles at the same position', () => {
    const stacked: Point[] = [pt(20, 20), pt(20, 20), pt(20, 20)];
    expect(hitTestHandle(stacked, pt(20, 20), 1)).toBe(2);
  });

  it('returns minus 1 when no handle is in range or there are no handles', () => {
    expect(hitTestHandle(HANDLES, pt(50, 50), 1)).toBe(-1);
    expect(hitTestHandle([], pt(0, 0), 1)).toBe(-1);
  });

  it('hitTestHandle returns minus 1 for a point with a non-finite coordinate', () => {
    expect(hitTestHandle(HANDLES, pt(NaN, 0), 1)).toBe(-1);
    expect(hitTestHandle(HANDLES, pt(0, Infinity), 1)).toBe(-1);
  });

  it('hitTestHandle returns minus 1 for a view scale that is not finite or not positive', () => {
    for (const scale of [NaN, Infinity, -Infinity, 0, -2]) {
      expect(hitTestHandle(HANDLES, pt(0, 0), scale), `scale=${scale}`).toBe(-1);
    }
  });

  it('does not change the points', () => {
    const points = deepFreeze(copyPoints(HANDLES));
    expect(() => hitTestHandle(points, pt(1, 1), 1)).not.toThrow();
    expect(points).toEqual(HANDLES);
  });
});
