import type { Point } from './coordinates';
import { pathSegments, samplePath, type CubicSegment } from './path-geometry';
import {
  RIVER_COLOR,
  ROAD_COLOR,
  SEA_ROUTE_COLOR,
  drawPath,
  drawPaths,
  seaRouteDash,
  type PathContext,
} from './path-render';
import type { PlacedPath } from './paths';

type Call = [string, ...unknown[]];

interface StrokeState {
  strokeStyle: unknown;
  lineWidth: unknown;
  lineJoin: unknown;
  lineCap: unknown;
  dash: unknown;
}

interface Recorder {
  ctx: PathContext;
  /** Every method call and style assignment, in order. Style assignments are logged as 'set:<prop>'. */
  log: Call[];
  /** The style state captured at each stroke() call. */
  strokes: StrokeState[];
}

const METHODS = ['save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'bezierCurveTo', 'stroke', 'setLineDash'] as const;
const PROPS = ['strokeStyle', 'lineWidth', 'lineJoin', 'lineCap'] as const;

interface RecorderOptions {
  /** Methods to leave out of the context entirely. */
  without?: readonly string[];
  /** Methods that throw this value when called (after being logged). */
  throws?: Record<string, unknown>;
}

function recorder(options: RecorderOptions = {}): Recorder {
  const log: Call[] = [];
  const strokes: StrokeState[] = [];
  const state: Record<string, unknown> = {};
  const target: Record<string, unknown> = {};
  for (const name of METHODS) {
    if (options.without?.includes(name)) continue;
    target[name] = (...args: unknown[]): void => {
      log.push([name, ...args]);
      if (name === 'setLineDash') state['dash'] = args[0];
      if (name === 'stroke') {
        strokes.push({
          strokeStyle: state['strokeStyle'],
          lineWidth: state['lineWidth'],
          lineJoin: state['lineJoin'],
          lineCap: state['lineCap'],
          dash: state['dash'],
        });
      }
      if (options.throws && name in options.throws) throw options.throws[name];
    };
  }
  for (const prop of PROPS) {
    Object.defineProperty(target, prop, {
      enumerable: true,
      get: () => state[prop],
      set: (value: unknown) => {
        state[prop] = value;
        log.push([`set:${prop}`, value]);
      },
    });
  }
  return { ctx: target as unknown as PathContext, log, strokes };
}

const methodNames = (log: Call[]): string[] => log.map((c: Call): string => c[0]).filter((n: string) => !n.startsWith('set:'));
const count = (log: Call[], name: string): number => log.filter((c: Call) => c[0] === name).length;
const pt = (x: number, y: number): Point => ({ x, y });

function makePath(kind: string, width: number, points: Point[]): PlacedPath {
  return { kind, width, points } as unknown as PlacedPath;
}

const CURVE: Point[] = [pt(10, 10), pt(60, 40), pt(100, 20), pt(150, 90)];

function drawn(path: PlacedPath, options: RecorderOptions = {}): Recorder {
  const rec = recorder(options);
  drawPath(rec.ctx, path);
  return rec;
}

describe('path colours and dash pattern', () => {
  it('exports non-empty string colours for river, road and sea route', () => {
    for (const color of [RIVER_COLOR, ROAD_COLOR, SEA_ROUTE_COLOR]) {
      expect(typeof color).toBe('string');
      expect(color.length).toBeGreaterThan(0);
    }
  });

  it('uses three different colours', () => {
    expect(new Set([RIVER_COLOR, ROAD_COLOR, SEA_ROUTE_COLOR]).size).toBe(3);
  });

  it('gives a non-empty sea route dash pattern of positive finite numbers', () => {
    for (const width of [1, 2, 4, 16, 32]) {
      const dash: number[] = seaRouteDash(width);
      expect(dash.length, `width=${width}`).toBeGreaterThan(0);
      for (const v of dash) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThan(0);
      }
    }
  });

  it('scales the sea route dash pattern with the width', () => {
    const total = (width: number): number => seaRouteDash(width).reduce((a: number, b: number) => a + b, 0);
    expect(total(8)).toBeGreaterThan(total(2));
    expect(total(32)).toBeGreaterThan(total(8));
  });
});

describe('drawPath for a road', () => {
  it('wraps a road in exactly one save and one restore, save first and restore last', () => {
    const { log } = drawn(makePath('road', 6, CURVE));
    expect(log[0][0]).toBe('save');
    expect(log[log.length - 1][0]).toBe('restore');
    expect(count(log, 'save')).toBe(1);
    expect(count(log, 'restore')).toBe(1);
  });

  it('strokes one curve with one bezierCurveTo per segment', () => {
    const { log } = drawn(makePath('road', 6, CURVE));
    expect(methodNames(log)).toEqual([
      'save',
      'setLineDash',
      'beginPath',
      'moveTo',
      'bezierCurveTo',
      'bezierCurveTo',
      'bezierCurveTo',
      'stroke',
      'restore',
    ]);
  });

  it('starts at the first point and passes the exact control points of every segment', () => {
    const { log } = drawn(makePath('road', 6, CURVE));
    expect(log.find((c: Call) => c[0] === 'moveTo')).toEqual(['moveTo', 10, 10]);
    const segments: CubicSegment[] = pathSegments(CURVE);
    const curves = log.filter((c: Call) => c[0] === 'bezierCurveTo');
    expect(curves.length).toBe(segments.length);
    segments.forEach((s: CubicSegment, i: number) => {
      expect(curves[i]).toEqual(['bezierCurveTo', s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.to.x, s.to.y]);
    });
  });

  it('strokes with the road colour, the path width, a solid line and round caps and joins', () => {
    const { strokes } = drawn(makePath('road', 7.5, CURVE));
    expect(strokes).toEqual([
      { strokeStyle: ROAD_COLOR, lineWidth: 7.5, lineJoin: 'round', lineCap: 'round', dash: [] },
    ]);
  });

  it('draws a 2 point road as a single segment', () => {
    const { log } = drawn(makePath('road', 3, [pt(0, 0), pt(50, 50)]));
    expect(count(log, 'bezierCurveTo')).toBe(1);
    expect(count(log, 'stroke')).toBe(1);
  });
});

describe('drawPath for a sea route', () => {
  it('uses the same call sequence as a road', () => {
    const route = drawn(makePath('sea-route', 6, CURVE));
    const roadPath = drawn(makePath('road', 6, CURVE));
    expect(methodNames(route.log)).toEqual(methodNames(roadPath.log));
    const routeCurves = route.log.filter((c: Call) => c[0] === 'bezierCurveTo');
    const roadCurves = roadPath.log.filter((c: Call) => c[0] === 'bezierCurveTo');
    expect(routeCurves).toEqual(roadCurves);
  });

  it('strokes with the sea route colour, the path width and the dash pattern for that width', () => {
    const { strokes, log } = drawn(makePath('sea-route', 5, CURVE));
    expect(strokes).toEqual([
      { strokeStyle: SEA_ROUTE_COLOR, lineWidth: 5, lineJoin: 'round', lineCap: 'round', dash: seaRouteDash(5) },
    ]);
    expect(log.find((c: Call) => c[0] === 'setLineDash')).toEqual(['setLineDash', seaRouteDash(5)]);
  });

  it('draws a dashed line, unlike the road', () => {
    const { strokes } = drawn(makePath('sea-route', 5, CURVE));
    expect((strokes[0].dash as number[]).length).toBeGreaterThan(0);
  });
});

describe('drawPath for a river', () => {
  const RIVER_WIDTH = 10;
  const river = (): PlacedPath => makePath('river', RIVER_WIDTH, CURVE);

  it('wraps the drawing in exactly one save and one restore', () => {
    const { log } = drawn(river());
    expect(log[0][0]).toBe('save');
    expect(log[log.length - 1][0]).toBe('restore');
    expect(count(log, 'save')).toBe(1);
    expect(count(log, 'restore')).toBe(1);
  });

  it('strokes one piece per consecutive pair of samples, each as beginPath, moveTo, lineTo, stroke', () => {
    const samples: Point[] = samplePath(CURVE);
    const pieces = samples.length - 1;
    const { log } = drawn(river());
    const expected = ['save', 'setLineDash'];
    for (let i = 0; i < pieces; i++) expected.push('beginPath', 'moveTo', 'lineTo', 'stroke');
    expected.push('restore');
    expect(methodNames(log)).toEqual(expected);
  });

  it('runs the pieces through the samples in order', () => {
    const samples: Point[] = samplePath(CURVE);
    const { log } = drawn(river());
    const moves = log.filter((c: Call) => c[0] === 'moveTo');
    const lines = log.filter((c: Call) => c[0] === 'lineTo');
    expect(moves.length).toBe(samples.length - 1);
    for (let k = 0; k < samples.length - 1; k++) {
      expect(moves[k]).toEqual(['moveTo', samples[k].x, samples[k].y]);
      expect(lines[k]).toEqual(['lineTo', samples[k + 1].x, samples[k + 1].y]);
    }
  });

  it('strokes every piece in the river colour with a solid line and round caps and joins', () => {
    const { strokes } = drawn(river());
    expect(strokes.length).toBeGreaterThan(1);
    for (const s of strokes) {
      expect(s.strokeStyle).toBe(RIVER_COLOR);
      expect(s.lineJoin).toBe('round');
      expect(s.lineCap).toBe('round');
      expect(s.dash).toEqual([]);
    }
  });

  it('tapers from 0.4 times the width at the source to the full width at the mouth', () => {
    const { strokes } = drawn(river());
    const widths = strokes.map((s: StrokeState): number => s.lineWidth as number);
    expect(widths[0]).toBeCloseTo(0.4 * RIVER_WIDTH, 9);
    expect(widths[widths.length - 1]).toBeCloseTo(RIVER_WIDTH, 9);
  });

  it('never makes a river piece thinner than the one before it', () => {
    const { strokes } = drawn(river());
    const widths = strokes.map((s: StrokeState): number => s.lineWidth as number);
    for (let i = 1; i < widths.length; i++) {
      expect(widths[i], `piece ${i}`).toBeGreaterThanOrEqual(widths[i - 1]);
    }
    for (const w of widths) {
      expect(w).toBeGreaterThanOrEqual(0.4 * RIVER_WIDTH - 1e-9);
      expect(w).toBeLessThanOrEqual(RIVER_WIDTH + 1e-9);
    }
  });

  it('tapers a 2 point river toward its first point', () => {
    const { strokes } = drawn(makePath('river', 20, [pt(0, 0), pt(100, 0)]));
    const widths = strokes.map((s: StrokeState): number => s.lineWidth as number);
    expect(widths[0]).toBeCloseTo(8, 9);
    expect(widths[widths.length - 1]).toBeCloseTo(20, 9);
    expect(widths[0]).toBeLessThan(widths[widths.length - 1]);
  });

  it('lets the drawing direction decide which end is the source', () => {
    const forward = drawn(makePath('river', 20, [pt(0, 0), pt(100, 0)]));
    const backward = drawn(makePath('river', 20, [pt(100, 0), pt(0, 0)]));
    const first = (r: Recorder): number => r.strokes[0].lineWidth as number;
    const move = (r: Recorder): Call => r.log.find((c: Call) => c[0] === 'moveTo') as Call;
    expect(first(forward)).toBeCloseTo(8, 9);
    expect(first(backward)).toBeCloseTo(8, 9);
    expect(move(forward)).toEqual(['moveTo', 0, 0]);
    expect(move(backward)).toEqual(['moveTo', 100, 0]);
  });
});

describe('drawPath edge cases', () => {
  it('makes no context calls for a path with fewer than 2 points', () => {
    for (const kind of ['river', 'road', 'sea-route']) {
      for (const points of [[], [pt(5, 5)]]) {
        const { log } = drawn(makePath(kind, 4, points));
        expect(log, `${kind} with ${points.length} points`).toEqual([]);
      }
    }
  });

  it('throws unknown path kind before touching the context', () => {
    for (const kind of ['canal', 'River', '', 'toString', '__proto__']) {
      const rec = recorder();
      expect(() => drawPath(rec.ctx, makePath(kind, 4, CURVE)), kind).toThrow('unknown path kind');
      expect(rec.log, kind).toEqual([]);
    }
  });

  it('throws unknown path kind even for a context that has no members at all', () => {
    expect(() => drawPath({} as unknown as PathContext, makePath('canal', 4, CURVE))).toThrow(
      'unknown path kind',
    );
  });

  it('still calls restore when a drawing call throws, for a road', () => {
    const rec = recorder({ throws: { bezierCurveTo: new Error('boom') } });
    expect(() => drawPath(rec.ctx, makePath('road', 4, CURVE))).toThrow('boom');
    expect(count(rec.log, 'save')).toBe(1);
    expect(count(rec.log, 'restore')).toBe(1);
    expect(rec.log[rec.log.length - 1][0]).toBe('restore');
  });

  it('still calls restore when a drawing call throws, for a river', () => {
    const rec = recorder({ throws: { lineTo: new Error('boom') } });
    expect(() => drawPath(rec.ctx, makePath('river', 4, CURVE))).toThrow('boom');
    expect(count(rec.log, 'save')).toBe(1);
    expect(count(rec.log, 'restore')).toBe(1);
    expect(rec.log[rec.log.length - 1][0]).toBe('restore');
  });

  it('still calls restore when setLineDash throws, for a sea route', () => {
    const rec = recorder({ throws: { setLineDash: new Error('boom') } });
    expect(() => drawPath(rec.ctx, makePath('sea-route', 4, CURVE))).toThrow('boom');
    expect(count(rec.log, 'restore')).toBe(1);
  });

  it('throws when the context has no setLineDash', () => {
    const rec = recorder({ without: ['setLineDash'] });
    expect(() => drawPath(rec.ctx, makePath('road', 4, CURVE))).toThrow();
  });

  it('does not change the path, even when it is frozen', () => {
    for (const kind of ['river', 'road', 'sea-route']) {
      const points: Point[] = CURVE.map((p: Point): Point => Object.freeze({ x: p.x, y: p.y }));
      const path = Object.freeze(makePath(kind, 6, Object.freeze(points) as Point[]));
      expect(() => drawPath(recorder().ctx, path), kind).not.toThrow();
      expect(path.points).toEqual(CURVE);
      expect(path.width).toBe(6);
      expect(path.kind).toBe(kind);
    }
  });
});

describe('drawPaths', () => {
  const PATHS = (): PlacedPath[] => [
    makePath('road', 4, CURVE),
    makePath('river', 8, [pt(0, 0), pt(80, 40)]),
    makePath('sea-route', 3, [pt(5, 90), pt(60, 70), pt(140, 95)]),
  ];

  it('makes no context calls for an empty list', () => {
    const rec = recorder();
    drawPaths(rec.ctx, []);
    expect(rec.log).toEqual([]);
  });

  it('draws the paths in array order, exactly as drawPath draws each one', () => {
    const rec = recorder();
    drawPaths(rec.ctx, PATHS());
    const expected: Call[] = [];
    for (const p of PATHS()) expected.push(...drawn(p).log);
    expect(rec.log).toEqual(expected);
  });

  it('puts index 0 first and the last index on top', () => {
    const rec = recorder();
    drawPaths(rec.ctx, PATHS());
    const styles = rec.log.filter((c: Call) => c[0] === 'set:strokeStyle').map((c: Call) => c[1]);
    expect(styles[0]).toBe(ROAD_COLOR);
    expect(styles[styles.length - 1]).toBe(SEA_ROUTE_COLOR);
    expect(styles.indexOf(RIVER_COLOR)).toBeGreaterThan(styles.indexOf(ROAD_COLOR));
    expect(styles.indexOf(RIVER_COLOR)).toBeLessThan(styles.indexOf(SEA_ROUTE_COLOR));
  });

  it('uses one save and one restore pair per path', () => {
    const rec = recorder();
    drawPaths(rec.ctx, PATHS());
    expect(count(rec.log, 'save')).toBe(3);
    expect(count(rec.log, 'restore')).toBe(3);
  });

  it('throws unknown path kind when any path has an unknown kind', () => {
    const rec = recorder();
    const paths = [makePath('road', 4, CURVE), makePath('canal', 4, CURVE)];
    expect(() => drawPaths(rec.ctx, paths)).toThrow('unknown path kind');
  });

  it('does not change the list or its paths', () => {
    const paths = PATHS();
    const snapshot: PlacedPath[] = JSON.parse(JSON.stringify(paths)) as PlacedPath[];
    drawPaths(recorder().ctx, paths);
    expect(paths).toEqual(snapshot);
  });
});
