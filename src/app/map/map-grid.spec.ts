import { frameLayout } from './map-decorations';
import { createMapProject } from './map-project';
import {
  GRID_OPACITY,
  clampGridSize,
  drawGrid,
  hexCenter,
  hexGridSegments,
  normalizeMapGrid,
  projectGrid,
  setProjectGrid,
  squareGridSegments,
} from './map-grid';
import type { DecorationContext } from './map-decorations-render';
import { mapThemePalette } from './themes';

function segments(flat: Float64Array): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < flat.length; i += 4) out.push([flat[i], flat[i + 1], flat[i + 2], flat[i + 3]]);
  return out;
}

describe('map grid', () => {
  it('draws a square grid of 100 as vertical and horizontal lines every 100 px on a 2048 map', () => {
    const lines = segments(squareGridSegments(2048, 2048, 100));
    const vertical = lines.filter(([x1, , x2]) => x1 === x2);
    const horizontal = lines.filter(([, y1, , y2]) => y1 === y2);
    expect(vertical.map(([x]) => x)).toEqual(Array.from({ length: 21 }, (_, i) => i * 100));
    expect(horizontal.map(([, y]) => y)).toEqual(Array.from({ length: 21 }, (_, i) => i * 100));
    for (const [, y1, , y2] of vertical) expect([y1, y2]).toEqual([0, 2048]);
    for (const [x1, , x2] of horizontal) expect([x1, x2]).toEqual([0, 2048]);
  });

  it('builds a flat-top hex lattice of size 64 covering the map, every edge once', () => {
    const size = 64;
    const radius = size / Math.sqrt(3);
    const lines = segments(hexGridSegments(512, 384, size));
    for (const [x1, y1, x2, y2] of lines) {
      expect(Math.hypot(x2 - x1, y2 - y1)).toBeCloseTo(radius, 6);
    }
    // Flat-topped: horizontal edges exist, vertical ones do not.
    expect(lines.some(([, y1, , y2]) => Math.abs(y1 - y2) < 1e-9)).toBe(true);
    expect(lines.some(([x1, , x2]) => Math.abs(x1 - x2) < 1e-9)).toBe(false);
    const keys = lines.map((l) => {
      const [a, b] = [[l[0], l[1]], [l[2], l[3]]].map((p) => p.map((v) => v.toFixed(4)).join(',')).sort();
      return `${a}|${b}`;
    });
    expect(new Set(keys).size).toBe(keys.length);
    // Neighbouring centres are size apart, and the first centre is the map's top-left corner.
    expect(hexCenter(0, 0, size)).toEqual({ x: 0, y: 0 });
    const n = hexCenter(1, 0, size);
    expect(Math.hypot(n.x, n.y)).toBeCloseTo(size, 9);
    expect(hexCenter(0, 1, size).y).toBe(size);
    // Every point of the map lies within reach of an edge (the lattice covers the map).
    for (const [px, py] of [[1, 1], [511, 1], [1, 383], [511, 383], [256, 192]]) {
      const near = lines.some(([x1, y1, x2, y2]) => Math.hypot((x1 + x2) / 2 - px, (y1 + y2) / 2 - py) <= size);
      expect(near, `${px},${py}`).toBe(true);
    }
  });

  it('clamps a typed size to 16..1024 and rounds it', () => {
    expect(clampGridSize(5)).toBe(16);
    expect(clampGridSize(5000)).toBe(1024);
    expect(clampGridSize(63.6)).toBe(64);
    expect(clampGridSize(Number.NaN)).toBeNull();
    expect(normalizeMapGrid({ shape: 'hex', size: 5 })).toEqual({ shape: 'hex', size: 16 });
    expect(normalizeMapGrid({ shape: 'tri', size: 64 })).toBeNull();
  });

  it('stores the grid in settings and removes it for null', () => {
    const project = createMapProject({ width: 256, height: 256 });
    setProjectGrid(project, { shape: 'square', size: 5000 });
    expect(projectGrid(project)).toEqual({ shape: 'square', size: 1024 });
    setProjectGrid(project, null);
    expect(Object.hasOwn(project.settings, 'grid')).toBe(false);
  });

  it('draws clipped to the map in the theme ink at 35 % opacity, and nothing without a grid', () => {
    const calls: unknown[][] = [];
    const writes: Record<string, unknown> = {};
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, key) => (...args: unknown[]) => calls.push([String(key), ...args]),
      set: (_t, key, value) => {
        writes[String(key)] = value;
        return true;
      },
    }) as unknown as DecorationContext;
    drawGrid(ctx, { shape: 'square', size: 100 }, 300, 200, 'monochrome');
    expect(calls.slice(0, 4).map((c) => c[0])).toEqual(['save', 'beginPath', 'rect', 'clip']);
    expect(calls[2].slice(1)).toEqual([0, 0, 300, 200]);
    expect(calls.filter((c) => c[0] === 'moveTo')).toHaveLength(4 + 3);
    expect(calls.at(-2)?.[0]).toBe('stroke');
    expect(calls.at(-1)?.[0]).toBe('restore');
    expect(writes['globalAlpha']).toBe(GRID_OPACITY);
    expect(writes['lineWidth']).toBe(1);
    expect(writes['strokeStyle']).toBe(mapThemePalette('monochrome').ink);
    calls.length = 0;
    drawGrid(ctx, null, 300, 200, 'monochrome');
    expect(calls).toEqual([]);
  });

  it('clips to the inside of the border frame margin when the frame is on', () => {
    const calls: unknown[][] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, key) => (...args: unknown[]) => calls.push([String(key), ...args]),
      set: () => true,
    }) as unknown as DecorationContext;
    drawGrid(ctx, { shape: 'square', size: 100 }, 1000, 500, 'coloured', true);
    const m = frameLayout({ width: 1000, height: 500 })!.margin;
    expect(m).toBeGreaterThan(0);
    expect(calls.find((c) => c[0] === 'rect')?.slice(1)).toEqual([m, m, 1000 - 2 * m, 500 - 2 * m]);
  });
});
