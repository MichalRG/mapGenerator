import { TerrainCode } from './catalog';
import { buildCoastline, type CoastContour } from './coastline';
import { createMapProject, type MapProject } from './map-project';
import { SHADING_MAX_SHIFT, SHADING_MIN_POINTS, buildShadingLines } from './shading-lines';

// P1 DEBT D4: the shading-only lines. Fixture contours come from buildCoastline, never from hand.

const SLOW = 60000;

type LinePoint = readonly [number, number];

interface ShadeLine {
  closed: boolean;
  points: LinePoint[];
}

const build = buildShadingLines as unknown as (contours: unknown) => CoastContour[];

function fill(project: MapProject, land: (col: number, row: number) => boolean): MapProject {
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns; col++) {
      if (land(col, row)) project.terrain[row * project.columns + col] = TerrainCode.Land;
    }
  }
  return project;
}

function staircase(a: number, b: number): MapProject {
  return fill(createMapProject({ width: 256, height: 256 }), (col: number, row: number) => col * b < row * a + 32 * (b - a));
}

function disc(radius: number, lake: boolean): MapProject {
  return fill(createMapProject({ width: 256, height: 256 }), (col: number, row: number) => {
    const inside = Math.hypot(col * 4 + 2 - 128, row * 4 + 2 - 128) < radius;
    return lake ? !inside : inside;
  });
}

function pointsOf(line: CoastContour): LinePoint[] {
  const out: LinePoint[] = [];
  for (let i = 0; i + 1 < line.points.length; i += 2) out.push([line.points[i], line.points[i + 1]]);
  return out;
}

function distToPolyline(p: LinePoint, pts: LinePoint[], closed: boolean): number {
  let best = Infinity;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}

function sameBytes(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
}

const FIXTURES: ReadonlyArray<[string, () => MapProject]> = [
  ['staircase 1:2', () => staircase(1, 2)],
  ['staircase 1:5', () => staircase(1, 5)],
  ['round island', () => disc(40, false)],
  ['round lake', () => disc(32, true)],
];

describe('buildShadingLines', () => {
  it('gives one line per contour with the same order and closed flag', () => {
    for (const [name, make] of FIXTURES) {
      const contours = buildCoastline(make()).contours;
      expect(contours.length, name).toBeGreaterThan(0);
      const lines = build(contours);
      expect(lines.length, name).toBe(contours.length);
      lines.forEach((line: CoastContour, i: number) => expect(line.closed, name).toBe(contours[i].closed));
    }
  }, SLOW);

  it('keeps the endpoints of open lines exactly where the outline ends on the frame', () => {
    const contours = buildCoastline(staircase(1, 3)).contours;
    const open = contours.filter((c: CoastContour) => !c.closed);
    expect(open.length).toBeGreaterThan(0);
    const lines = build(contours);
    contours.forEach((c: CoastContour, i: number) => {
      if (c.closed) return;
      const a = c.points;
      const b = lines[i].points;
      expect(b[0]).toBe(a[0]);
      expect(b[1]).toBe(a[1]);
      expect(b[b.length - 2]).toBe(a[a.length - 2]);
      expect(b[b.length - 1]).toBe(a[a.length - 1]);
    });
  }, SLOW);

  it('keeps a straight coast straight and every point inside the map', () => {
    const west = fill(createMapProject({ width: 128, height: 96 }), (col: number) => col < 16);
    const contours = buildCoastline(west).contours;
    for (const line of build(contours)) {
      for (const [x, y] of pointsOf(line)) {
        expect(x).toBeCloseTo(64, 9);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(96);
      }
    }
    for (const [name, make] of FIXTURES) {
      for (const line of build(buildCoastline(make()).contours)) {
        for (const [x, y] of pointsOf(line)) {
          expect(x, name).toBeGreaterThanOrEqual(0);
          expect(x, name).toBeLessThanOrEqual(256);
          expect(y, name).toBeGreaterThanOrEqual(0);
          expect(y, name).toBeLessThanOrEqual(256);
        }
      }
    }
  }, SLOW);

  it('stays within the shift limit of its outline and keeps the outline close to the line', () => {
    for (const [name, make] of FIXTURES) {
      const contours = buildCoastline(make()).contours;
      const lines = build(contours);
      contours.forEach((c: CoastContour, i: number) => {
        const outline = pointsOf(c);
        const line = pointsOf(lines[i]);
        for (const p of line) {
          expect(distToPolyline(p, outline, c.closed), name).toBeLessThanOrEqual(SHADING_MAX_SHIFT + 0.25);
        }
        for (const p of outline) {
          expect(distToPolyline(p, line, c.closed), name).toBeLessThanOrEqual(SHADING_MAX_SHIFT + 0.5);
        }
      });
    }
  }, SLOW);

  it('turns by at most 20 degrees between consecutive segments of a gentle staircase line', () => {
    for (const [a, b] of [[1, 2], [1, 3], [2, 3], [1, 5]]) {
      const lines = build(buildCoastline(staircase(a, b)).contours);
      const line = pointsOf(lines.filter((l: CoastContour) => !l.closed).sort((x, y) => y.points.length - x.points.length)[0]);
      const far = (p: LinePoint): boolean => p[0] >= 24 && p[0] <= 232 && p[1] >= 24 && p[1] <= 232;
      let checked = 0;
      for (let i = 1; i + 1 < line.length; i++) {
        if (!far(line[i - 1]) || !far(line[i]) || !far(line[i + 1])) continue;
        const a1 = Math.atan2(line[i][1] - line[i - 1][1], line[i][0] - line[i - 1][0]);
        const a2 = Math.atan2(line[i + 1][1] - line[i][1], line[i + 1][0] - line[i][0]);
        let turn = Math.abs(a2 - a1);
        if (turn > Math.PI) turn = 2 * Math.PI - turn;
        expect((turn * 180) / Math.PI, `${a}:${b} vertex ${i}`).toBeLessThanOrEqual(20);
        checked++;
      }
      expect(checked, `${a}:${b}`).toBeGreaterThan(10);
    }
  }, SLOW);

  it('returns contours with fewer than SHADING_MIN_POINTS vertices unchanged', () => {
    const one = fill(createMapProject({ width: 64, height: 64 }), (col: number, row: number) => col === 8 && row === 8);
    const contours = buildCoastline(one).contours;
    expect(contours.length).toBe(1);
    expect(contours[0].points.length / 2).toBeLessThan(SHADING_MIN_POINTS);
    const lines = build(contours);
    expect(sameBytes(lines[0].points, contours[0].points)).toBe(true);
    expect(lines[0].closed).toBe(contours[0].closed);
  });

  it('gives the same result on a second call and never modifies its input', () => {
    const contours = buildCoastline(staircase(2, 3)).contours;
    const before = contours.map((c: CoastContour) => Float64Array.from(c.points));
    const first = build(contours);
    const second = build(contours);
    first.forEach((l: CoastContour, i: number) => {
      expect(sameBytes(l.points, second[i].points)).toBe(true);
      expect(sameBytes(contours[i].points, before[i])).toBe(true);
    });
  }, SLOW);

  it('does not throw for an empty list, a one-point contour, a zero-length contour or NaN coordinates', () => {
    expect(build([])).toEqual([]);
    const odd = [
      { closed: true, points: new Float64Array([5, 5]) },
      { closed: false, points: new Float64Array([5, 5, 5, 5]) },
      { closed: true, points: new Float64Array(80).fill(7) },
      { closed: false, points: Float64Array.from({ length: 80 }, (_v: unknown, i: number) => (i === 20 ? NaN : i)) },
    ];
    expect(build(odd).length).toBe(odd.length);
  });
});
