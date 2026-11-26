import { distanceToSegment, type Point } from './coordinates';
import { samplePlacedPath } from './path-geometry';
import { drawPath, type PathContext } from './path-render';
import { MAX_PATH_WIDTH, MIN_PATH_WIDTH, type PlacedPath } from './paths';
import { MAP_THEMES, mapThemePalette, type MapTheme } from './themes';

interface RiverPaint {
  color: string;
  rings: Point[][];
}

function recordRiver(path: PlacedPath, theme: MapTheme = 'coloured') {
  const paints: RiverPaint[] = [];
  let rings: Point[][] = [];
  let strokes = 0;
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'round' as CanvasLineJoin,
    lineCap: 'butt' as CanvasLineCap,
    save() {},
    restore() {},
    setLineDash(_dash: number[]) {},
    beginPath() { rings = []; },
    moveTo(x: number, y: number) { rings.push([{ x, y }]); },
    lineTo(x: number, y: number) { rings.at(-1)!.push({ x, y }); },
    bezierCurveTo() { throw new Error('river band must expose its polygon coverage'); },
    closePath() {},
    fill() { paints.push({ color: String(ctx.fillStyle), rings: structuredClone(rings) }); },
    stroke() { strokes++; },
  } satisfies PathContext & Pick<CanvasRenderingContext2D, 'fillStyle' | 'fill' | 'closePath'>;
  drawPath(ctx, path, theme);
  return { paints, strokes };
}

function river(points: Point[], width = MAX_PATH_WIDTH, linear = true): PlacedPath {
  return { kind: 'river', width, points, ...(linear ? { geometry: 'linear' as const } : {}) };
}

function footprint(path: PlacedPath, theme: MapTheme = 'coloured', water = false): Point[][] {
  const palette = mapThemePalette(theme);
  const paints = recordRiver(path, theme).paints.filter((p) => p.color === (water ? palette.river : palette.ink));
  expect(paints.length, water ? 'water-coloured band is painted' : 'ink bank footprint is painted').toBeGreaterThan(0);
  return paints.flatMap((p) => p.rings);
}

function winding(ring: readonly Point[], q: Point): number {
  let result = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const cross = (b.x - a.x) * (q.y - a.y) - (q.x - a.x) * (b.y - a.y);
    if (a.y <= q.y && b.y > q.y && cross > 0) result++;
    if (a.y > q.y && b.y <= q.y && cross < 0) result--;
  }
  return result;
}

function covers(rings: readonly Point[][], q: Point): boolean {
  return rings.reduce((sum, ring) => sum + winding(ring, q), 0) !== 0;
}

function section(rings: readonly Point[][], x: number): number {
  const ys: number[] = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      if (x < Math.min(a.x, b.x) - 1e-8 || x > Math.max(a.x, b.x) + 1e-8) continue;
      if (Math.abs(a.x - b.x) < 1e-10) {
        if (Math.abs(x - a.x) < 1e-8) ys.push(a.y, b.y);
      } else {
        ys.push(a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x));
      }
    }
  }
  expect(ys.length, `nonempty cross-section at ${x}`).toBeGreaterThan(0);
  return Math.max(...ys) - Math.min(...ys);
}

function expectedWidth(width: number, t: number): number {
  return width * (1 - 0.875 * (1 - t) ** 2);
}

describe('W2 public river geometry and paint contracts', () => {
  it('W2 widens by eased travelled distance independently of straight vertex spacing and direction', () => {
    const sparse = river([{ x: 0, y: 0 }, { x: 320, y: 0 }]);
    const uneven = river([0, 1, 3, 10, 290, 319, 320].map((x) => ({ x, y: 0 })));
    const a = footprint(sparse), b = footprint(uneven);
    const reversed = footprint(river([...uneven.points].reverse()));
    let previous = 0;
    for (const t of [0, 0.013, 0.1, 0.25, 0.5, 0.73, 0.9, 1]) {
      const width = section(a, 320 * t);
      expect(Math.abs(width - expectedWidth(sparse.width, t))).toBeLessThanOrEqual(0.03);
      expect(width).toBeGreaterThanOrEqual(previous);
      expect(Math.abs(width - section(b, 320 * t))).toBeLessThanOrEqual(0.03);
      expect(Math.abs(width - section(reversed, 320 * (1 - t)))).toBeLessThanOrEqual(0.03);
      previous = width;
    }
    expect(section(a, 0) / sparse.width).toBeCloseTo(0.125, 8);
    expect(section(a, 320)).toBeCloseTo(sparse.width, 8);
    expect((section(a, 160) - section(a, 0)) / (sparse.width - section(a, 0))).toBeCloseTo(0.75, 8);

    const bent = river([{ x: 0, y: 0 }, { x: 240, y: 0 }, { x: 240, y: 80 }]);
    const turned = footprint(bent).map((ring) => ring.map((p) => ({ x: p.y, y: p.x })));
    expect(Math.abs(section(turned, 40) - expectedWidth(bent.width, 280 / 320))).toBeLessThanOrEqual(0.03);
  });

  it('W2 paints theme ink around minimum-width water and leaves the angled mouth flat and uninked', () => {
    for (const theme of MAP_THEMES) {
      const path = river([{ x: 10, y: 20 }, { x: 170, y: 140 }], MIN_PATH_WIDTH);
      const ink = footprint(path, theme), water = footprint(path, theme, true);
      expect(mapThemePalette(theme).ink).not.toBe(mapThemePalette(theme).river);
      if (theme === 'monochrome') expect(mapThemePalette(theme).river).toBe('#808080');
      const toLocal = (rings: Point[][]) => rings.map((ring) => ring.map((p) => ({
        x: (p.x - 10) * 0.8 + (p.y - 20) * 0.6,
        y: -(p.x - 10) * 0.6 + (p.y - 20) * 0.8,
      })));
      const outer = toLocal(ink), inner = toLocal(water);
      for (const t of [0.02, 0.25, 0.5, 0.98]) {
        const width = expectedWidth(path.width, t);
        const bank = Math.min(1, width * 0.12);
        expect(Math.abs(section(outer, 200 * t) - width)).toBeLessThanOrEqual(0.03);
        expect(Math.abs(section(inner, 200 * t) - (width - 2 * bank))).toBeLessThanOrEqual(0.03);
        expect(covers(inner, { x: 200 * t, y: 0 })).toBe(true);
        expect(covers(inner, { x: 200 * t, y: width / 2 - bank / 2 })).toBe(false);
        expect(covers(outer, { x: 200 * t, y: width / 2 - bank / 2 })).toBe(true);
      }
      expect(section(outer, 200)).toBeCloseTo(path.width, 7);
      expect(section(inner, 200)).toBeCloseTo(path.width * 0.76, 7);
      expect(covers(inner, { x: 200 - 0.00001, y: 0 })).toBe(true);
      for (const rings of [outer, inner]) {
        expect(rings.flat().every((p) => p.x <= 200 + 1e-8)).toBe(true);
        expect(covers(rings, { x: 200.01, y: 0 })).toBe(false);
      }
    }
  });

  it('W2 keeps bends reversals and duplicate reaches finite covered bounded and immutable', () => {
    const fixtures = [
      [{ x: 10, y: 40 }, { x: 110, y: 40 }, { x: 110, y: 140 }],
      [{ x: 10, y: 40 }, { x: 110, y: 40 }, { x: 11, y: 41 }],
      [{ x: 10, y: 40 }, { x: 110, y: 40 }, { x: 10, y: 40 }],
      [{ x: 10, y: 40 }, { x: 10.01, y: 40 }],
    ];
    for (const points of fixtures) {
      const path = river(points);
      const before = structuredClone(path);
      const outer = footprint(path), water = footprint(path, 'coloured', true);
      const samples = samplePlacedPath(path);
      for (const p of [...outer.flat(), ...water.flat()]) {
        expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
        const distance = Math.min(...samples.slice(1).map((b, i) => distanceToSegment(p, samples[i], b)));
        expect(distance).toBeLessThanOrEqual(path.width / 2 + 0.03);
      }
      for (let i = 1; i < samples.length; i++) {
        const a = samples[i - 1], b = samples[i];
        for (const t of [0.01, 0.25, 0.5, 0.75, 0.99]) {
          expect(covers(water, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })).toBe(true);
        }
      }
      expect(path).toEqual(before);
    }
    for (const linear of [true, false]) {
      const points = [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 320, y: 0 }];
      const plain = river(points, MAX_PATH_WIDTH, linear);
      const duplicate = river(points.flatMap((p) => [{ ...p }, { ...p }]), MAX_PATH_WIDTH, linear);
      const before = structuredClone(duplicate);
      const a = footprint(plain), b = footprint(duplicate);
      for (const x of [0, 5, 50, 100, 160, 280, 320]) {
        expect(Math.abs(section(a, x) - section(b, x))).toBeLessThanOrEqual(0.03);
      }
      expect(duplicate).toEqual(before);
      const coincident = river([{ x: 40, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 40 }], MAX_PATH_WIDTH, linear);
      const saved = structuredClone(coincident);
      const recorded = recordRiver(coincident);
      expect(recorded.paints).toEqual([]);
      expect(recorded.strokes).toBe(0);
      expect(coincident).toEqual(saved);
    }
  });
});
