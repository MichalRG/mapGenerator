import { EditorStore } from '../editor/editor-store';
import type { Point } from './coordinates';
import { hitTestPath, pathSegments } from './path-geometry';
import { drawPath, type PathContext } from './path-render';
import { MAX_PATH_POINTS, type PlacedPath } from './paths';
import { greyscaleColor, mapThemePalette, type MapTheme } from './themes';

type LineStyle = 'solid' | 'dashed' | 'dotted' | 'slashes' | 'double';
interface StyledPath extends PlacedPath { lineStyle?: LineStyle; color?: string }
interface Paint {
  color: string;
  width: number;
  dash: number[];
  cap: CanvasLineCap;
  fill: boolean;
  lines: Point[][];
}
const styles: LineStyle[] = ['solid', 'dashed', 'dotted', 'slashes', 'double'];
const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function probe(path: StyledPath, theme?: MapTheme): Paint[] {
  const paints: Paint[] = [];
  let lines: Point[][] = [], current: Point[] = [];
  let state = { stroke: '', fill: '', width: 1, dash: [] as number[], cap: 'butt' as CanvasLineCap, join: 'miter' as CanvasLineJoin };
  const saved: typeof state[] = [];
  const ctx: PathContext = {
    save: () => { saved.push({ ...state, dash: [...state.dash] }); },
    restore: () => { state = saved.pop()!; },
    beginPath: () => { lines = []; current = []; },
    moveTo: (x, y) => { current = [{ x, y }]; lines.push(current); },
    lineTo: (x, y) => { current.push({ x, y }); },
    bezierCurveTo: (x1, y1, x2, y2, x3, y3) => {
      const start = current.at(-1)!;
      if (start.x === x1 && x1 === x2 && x2 === x3 && start.y === y1 && y1 === y2 && y2 === y3) {
        current.push({ x: x3, y: y3 });
        return;
      }
      for (let i = 1; i <= 96; i++) {
        const t = i / 96, u = 1 - t;
        current.push({ x: u ** 3 * start.x + 3 * u ** 2 * t * x1 + 3 * u * t ** 2 * x2 + t ** 3 * x3,
          y: u ** 3 * start.y + 3 * u ** 2 * t * y1 + 3 * u * t ** 2 * y2 + t ** 3 * y3 });
      }
    },
    closePath: () => { if (current.length) current.push({ ...current[0] }); },
    stroke: () => paints.push({ color: state.stroke, width: state.width, dash: [...state.dash], cap: state.cap,
      fill: false, lines: structuredClone(lines) }),
    fill: () => paints.push({ color: state.fill, width: 0, dash: [], cap: state.cap,
      fill: true, lines: structuredClone(lines) }),
    setLineDash: (dash) => { state.dash = [...dash]; },
    get strokeStyle() { return state.stroke; },
    set strokeStyle(value) { state.stroke = String(value); },
    get fillStyle() { return state.fill; },
    set fillStyle(value) { state.fill = String(value); },
    get lineWidth() { return state.width; },
    set lineWidth(value) { state.width = value; },
    get lineCap() { return state.cap; },
    set lineCap(value) { state.cap = value; },
    get lineJoin() { return state.join; },
    set lineJoin(value) { state.join = value; },
  };
  drawPath(ctx, path, theme);
  return paints;
}

function nearSegment(point: Point, a: Point, b: Point, radius: number, round: boolean): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, squared = dx * dx + dy * dy;
  const t = squared ? ((point.x - a.x) * dx + (point.y - a.y) * dy) / squared : 0;
  if (!round && (t < 0 || t > 1)) return false;
  return distance(point, mix(a, b, Math.max(0, Math.min(1, t)))) <= radius + 1e-7;
}
function inside(point: Point, ring: Point[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.y > point.y) !== (b.y > point.y) &&
      point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}
function painted(paints: Paint[], point: Point): boolean {
  return paints.some((paint) => paint.lines.some((line) => {
    if (paint.fill) return inside(point, line);
    const period = paint.dash.reduce((sum, n) => sum + n, 0);
    let traveled = 0;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], length = distance(a, b);
      if (!length) continue;
      if (!period && nearSegment(point, a, b, paint.width / 2, paint.cap === 'round')) return true;
      if (period) {
        for (let cycle = Math.floor(traveled / period) - 1; cycle * period <= traveled + length; cycle++) {
          let offset = cycle * period;
          for (let d = 0; d < paint.dash.length; d++) {
            const start = Math.max(traveled, offset), end = Math.min(traveled + length, offset + paint.dash[d]);
            if (d % 2 === 0 && end >= start && nearSegment(point, mix(a, b, (start - traveled) / length),
              mix(a, b, (end - traveled) / length), paint.width / 2, paint.cap === 'round')) return true;
            offset += paint.dash[d];
          }
        }
      }
      traveled += length;
    }
    return false;
  }));
}
function straight(lineStyle: LineStyle, width = 8): StyledPath {
  return { kind: 'road', width, lineStyle, geometry: 'linear',
    points: [{ x: 100, y: 100 }, { x: 900, y: 100 }] };
}
function runs(bits: boolean[]): number {
  return bits.filter((bit, i) => bit && (i === 0 || !bits[i - 1])).length;
}
function centerRow(paints: Paint[]): boolean[] {
  return Array.from({ length: 240 }, (_, i) => painted(paints, { x: 200 + i / 2, y: 100 }));
}

describe('W3 observable path paint', () => {
  it('W3 five styles paint distinct continuous dashed dotted diagonal and double footprints', () => {
    for (const kind of ['road', 'sea-route'] as const) {
      for (const geometry of [undefined, 'linear'] as const) {
        const byStyle = new Map(styles.map((style) => [style, probe({ ...straight(style), kind, geometry })]));
        expect(centerRow(byStyle.get('solid')!).every(Boolean)).toBe(true);
        const dash = centerRow(byStyle.get('dashed')!), dots = centerRow(byStyle.get('dotted')!);
        expect(runs(dash)).toBeGreaterThan(1);
        expect(dash).toContain(false);
        expect(runs(dots)).toBeGreaterThan(2);
        expect(dots).toContain(false);
        const dotCenters = Array.from({ length: 480 }, (_, i) => 200 + i / 4)
          .filter((x) => painted(byStyle.get('dotted')!, { x, y: 100 }));
        expect(dotCenters.length).toBeGreaterThan(0);
        expect(Array.from({ length: 240 }, (_, i) => painted(byStyle.get('dotted')!, { x: 200 + i / 2, y: 103.8 }))
          .filter(Boolean).length).toBeLessThan(dots.filter(Boolean).length);
        const slashes = byStyle.get('slashes')!;
        expect(runs(centerRow(slashes))).toBeGreaterThan(2);
        expect(centerRow(slashes)).toContain(false);
        const upper = Array.from({ length: 480 }, (_, i) => painted(slashes, { x: 200 + i / 4, y: 98 }));
        const lower = Array.from({ length: 480 }, (_, i) => painted(slashes, { x: 200 + i / 4, y: 102 }));
        expect(upper).toContain(true);
        expect(lower).toContain(true);
        expect(upper).not.toEqual(lower);
        const double = byStyle.get('double')!;
        expect(centerRow(double).some(Boolean)).toBe(false);
        for (const x of [250, 400, 700]) {
          expect(Array.from({ length: 39 }, (_, i) => painted(double, { x, y: 100 + (i + 1) / 10 })).some(Boolean)).toBe(true);
          expect(Array.from({ length: 39 }, (_, i) => painted(double, { x, y: 100 - (i + 1) / 10 })).some(Boolean)).toBe(true);
        }
        for (const lineStyle of styles) {
          const bent: StyledPath = { ...straight(lineStyle), kind, geometry,
            points: [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 300 }] };
          const paint = probe(bent);
          const inBox = (left: number, top: number, right: number, bottom: number): boolean => {
            for (let x = left; x <= right; x += 2)
              for (let y = top; y <= bottom; y += 2)
                if (painted(paint, { x, y })) return true;
            return false;
          };
          expect(inBox(170, 70, 230, 120), `${lineStyle} follows the first reach`).toBe(true);
          expect(inBox(280, 170, 330, 230), `${lineStyle} follows the second reach`).toBe(true);
          expect(painted(paint, { x: 200, y: 200 }), 'not a chord between the endpoints').toBe(false);
          if (geometry === 'linear') {
            const unbroken = probe(straight(lineStyle));
            const subdivided = probe({ ...straight(lineStyle),
              points: [{ x: 100, y: 100 }, { x: 257.25, y: 100 }, { x: 511.25, y: 100 }, { x: 900, y: 100 }] });
            const mask = (paints: Paint[]): boolean[] => {
              const bits: boolean[] = [];
              for (let x = 200.13; x < 820; x += 1.37)
                for (const y of [97, 100, 103]) bits.push(painted(paints, { x, y }));
              return bits;
            };
            expect(mask(subdivided), `${lineStyle} phase does not restart at a collinear vertex`).toEqual(mask(unbroken));
          }
        }
      }
    }
  });

  it('W3 Width scales every footprint and pattern while unrelated edits preserve fractional paint width', () => {
    for (const lineStyle of styles) {
      const store = new EditorStore();
      const p = straight(lineStyle, 2.5);
      store.project.paths.push(p);
      store.selectTool('select-path');
      store.selectPathAt({ x: 300, y: 100 });
      store.endPathDrag();
      store.selectPathKind('sea-route');
      expect(store.project.paths[0].width).toBe(p.width);
      const narrow = probe(store.project.paths[0] as StyledPath);
      store.setPathWidth(10);
      const wide = probe(store.project.paths[0] as StyledPath);
      const normalized = (paints: Paint[], width: number): boolean[] => {
        const result: boolean[] = [];
        for (let x = 2.13; x < 30; x += 0.79)
          for (const y of [-0.6, -0.36, 0, 0.36, 0.6])
            result.push(painted(paints, { x: 100 + x * width, y: 100 + y * width }));
        return result;
      };
      expect(normalized(wide, 10)).toEqual(normalized(narrow, p.width));
      expect(normalized(wide, 10)).toContain(true);
      expect(store.project.paths[0].width).toBe(10);
      store.undo();
      expect(store.project.paths[0].width).toBe(p.width);
      expect((store.project.paths[0] as StyledPath).lineStyle).toBe(lineStyle === 'dashed' ? undefined : lineStyle);
    }
  });

  it('W3 custom RGB themes only the path paint and preserves river banks and W2 footprint', () => {
    const color = '#12Ab56';
    for (const kind of ['road', 'sea-route', 'river'] as const) {
      const p: StyledPath = { kind, width: 12, points: [{ x: 100, y: 100 }, { x: 300, y: 100 }], color };
      for (const theme of ['coloured', 'monochrome', 'parchment', 'coloured'] as const) {
        const actual = probe(p, theme), palette = mapThemePalette(theme);
        const expected = theme === 'monochrome' ? greyscaleColor(color) : color;
        expect(actual.at(-1)?.color.toLowerCase()).toBe(expected.toLowerCase());
        const { color: _custom, ...plain } = p;
        const inherited = probe(plain, theme);
        expect(actual.map(({ color: _paint, ...geometry }) => geometry))
          .toEqual(inherited.map(({ color: _paint, ...geometry }) => geometry));
        if (kind === 'river') {
          expect(actual[0].color).toBe(palette.ink);
          expect(actual.at(-1)!.fill).toBe(true);
          expect(inherited.at(-1)!.color).toBe(palette.river);
        } else {
          expect(inherited.at(-1)!.color).toBe(kind === 'road' ? palette.road : palette.seaRoute);
          expect(inherited[0].dash).toEqual(kind === 'road' ? [] : [3 * p.width, 2 * p.width]);
        }
        expect(p.color).toBe(color);
      }
    }
  });

  it('W3 duplicate prefixes retain paint and degenerate styled paths stay finite bounded and hittable', () => {
    for (const lineStyle of styles) {
      for (const geometry of [undefined, 'linear'] as const) {
        const p: StyledPath = { ...straight(lineStyle), geometry,
          points: [{ x: 100, y: 100 }, { x: 100, y: 100 }, { x: 200, y: 100 }] };
        const paints = probe(p);
        expect(paints.length, `${lineStyle} paints a valid reach after coincident first points`).toBeGreaterThan(0);
        expect(Array.from({ length: 100 }, (_, i) => {
          const x = 101 + i * 0.98;
          return Array.from({ length: 17 }, (_, j) => painted(paints, { x, y: 96 + j / 2 })).some(Boolean);
        }).some(Boolean)).toBe(true);
        const coincident = probe({ ...p, points: p.points.map(() => ({ x: 100, y: 100 })) });
        expect(Array.from({ length: 25 }, (_, i) => painted(coincident,
          { x: 98 + i % 5, y: 98 + Math.floor(i / 5) })).some(Boolean)).toBe(false);
        const tiny = probe({ ...p, points: [{ x: 100, y: 100 }, { x: 100.001, y: 100 }] });
        expect(Array.from({ length: 17 }, (_, i) => painted(tiny, { x: 100.0005, y: 96 + i / 2 })).some(Boolean),
          `${lineStyle} retains a very short nonzero reach`).toBe(true);
        for (let x = 110; x < 190; x += 1.37) {
          for (let y = 94; y <= 106; y += 0.37) {
            const point = { x, y };
            if (!painted(paints, point)) continue;
            expect(Math.abs(y - 100)).toBeLessThanOrEqual(p.width / 2 + 0.01);
            expect(hitTestPath([p], point, 16)).toBe(0);
          }
        }
        const difficultPoints = [[{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 100, y: 100 }, { x: 101, y: 100.001 }]];
        if (geometry === 'linear' && (lineStyle === 'slashes' || lineStyle === 'double')) {
          difficultPoints.push(Array.from({ length: MAX_PATH_POINTS }, (_, i) => ({ x: i % 2 ? 8000 : 100, y: 100 + i })));
        }
        for (const points of difficultPoints) {
          const difficult = { ...p, width: 1, points };
          for (const paint of probe(difficult)) {
            expect(Number.isFinite(paint.width)).toBe(true);
            expect(paint.lines.flat().every((point) => Number.isFinite(point.x) && Number.isFinite(point.y) &&
              Math.abs(point.x) < 16000 && Math.abs(point.y) < 16000)).toBe(true);
          }
        }
      }
    }
    const curved: StyledPath = { kind: 'road', width: 1, lineStyle: 'dashed',
      points: [{ x: 100, y: 100 }, { x: 7000, y: 100 }, { x: 7000, y: 7000 }, { x: 100, y: 7000 }] };
    const s = pathSegments(curved.points)[1], t = 0.47, u = 1 - t;
    const visible = { x: u ** 3 * s.from.x + 3 * u ** 2 * t * s.c1.x + 3 * u * t ** 2 * s.c2.x + t ** 3 * s.to.x,
      y: u ** 3 * s.from.y + 3 * u ** 2 * t * s.c1.y + 3 * u * t ** 2 * s.c2.y + t ** 3 * s.to.y };
    expect(hitTestPath([{ ...curved, lineStyle: 'solid' } as StyledPath], visible, 16)).toBe(0);
  });
});
