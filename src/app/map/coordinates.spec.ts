import {
  clampZoom,
  COORDINATE_PLACEHOLDER,
  fitView,
  formatMapCoordinates,
  mapToCellIndex,
  mapToScreen,
  MAX_ZOOM,
  MIN_ZOOM,
  screenToMap,
  ViewTransform,
  ZOOM_STEP,
  zoomAt,
} from './coordinates';
import { createMapProject } from './map-project';

describe('coordinate constants', () => {
  it('should export the pinned values', () => {
    expect(MIN_ZOOM).toBe(0.05);
    expect(MAX_ZOOM).toBe(16);
    expect(ZOOM_STEP).toBe(1.25);
    expect(COORDINATE_PLACEHOLDER).toBe('—');
  });
});

describe('screenToMap / mapToScreen', () => {
  it('should apply the offset and scale', () => {
    const view: ViewTransform = { x: 100, y: 50, scale: 2 };
    expect(screenToMap(view, { x: 120, y: 70 })).toEqual({ x: 10, y: 10 });
    expect(mapToScreen(view, { x: 10, y: 10 })).toEqual({ x: 120, y: 70 });
  });

  it('should treat the screen offset as the map origin', () => {
    const view: ViewTransform = { x: 30, y: 40, scale: 4 };
    expect(screenToMap(view, { x: 30, y: 40 })).toEqual({ x: 0, y: 0 });
  });

  for (const scale of [MIN_ZOOM, 1, MAX_ZOOM]) {
    it(`should round-trip at scale ${scale}`, () => {
      const view: ViewTransform = { x: -123.5, y: 456.25, scale };
      const p = { x: 321.75, y: -42.5 };
      const back = mapToScreen(view, screenToMap(view, p));
      expect(Math.abs(back.x - p.x)).toBeLessThan(1e-6);
      expect(Math.abs(back.y - p.y)).toBeLessThan(1e-6);
    });
  }
});

describe('clampZoom', () => {
  it('should keep values in range and clamp the rest', () => {
    expect(clampZoom(1)).toBe(1);
    expect(clampZoom(MIN_ZOOM)).toBe(MIN_ZOOM);
    expect(clampZoom(MAX_ZOOM)).toBe(MAX_ZOOM);
    expect(clampZoom(0.001)).toBe(MIN_ZOOM);
    expect(clampZoom(-3)).toBe(MIN_ZOOM);
    expect(clampZoom(100)).toBe(MAX_ZOOM);
  });
});

describe('zoomAt', () => {
  const view: ViewTransform = { x: 40, y: -20, scale: 1.5 };
  const anchor = { x: 300, y: 200 };

  for (const requested of [3, 0.5, 1000, 0.0001]) {
    it(`should keep the map point under the cursor fixed when requesting ${requested}`, () => {
      const result = zoomAt(view, anchor, requested);
      expect(result.scale).toBe(clampZoom(requested));
      const before = screenToMap(view, anchor);
      const after = screenToMap(result, anchor);
      expect(Math.abs(after.x - before.x)).toBeLessThan(1e-6);
      expect(Math.abs(after.y - before.y)).toBeLessThan(1e-6);
    });
  }

  it('should clamp to both limits', () => {
    expect(zoomAt(view, anchor, 1000).scale).toBe(MAX_ZOOM);
    expect(zoomAt(view, anchor, 0.0001).scale).toBe(MIN_ZOOM);
  });

  it('should not mutate the input view', () => {
    const copy = { ...view };
    const result = zoomAt(view, anchor, 2);
    expect(view).toEqual(copy);
    expect(result).not.toBe(view);
  });

  it('should not throw for a NaN scale', () => {
    expect(() => zoomAt(view, anchor, NaN)).not.toThrow();
    expect(() => clampZoom(NaN)).not.toThrow();
  });
});

describe('fitView', () => {
  it('should center the map and scale it to fit', () => {
    const v = fitView(2048, 1024, 1024, 1024);
    expect(v.scale).toBeCloseTo(0.5, 9);
    expect(v.x).toBeCloseTo((1024 - 2048 * 0.5) / 2, 9);
    expect(v.y).toBeCloseTo((1024 - 1024 * 0.5) / 2, 9);
  });

  it('should place both map corners inside the viewport', () => {
    const W = 2048;
    const H = 2048;
    const VW = 900;
    const VH = 600;
    const v = fitView(W, H, VW, VH);
    expect(v.scale).toBeCloseTo(Math.min(VW / W, VH / H), 9);
    const tl = mapToScreen(v, { x: 0, y: 0 });
    const br = mapToScreen(v, { x: W, y: H });
    for (const c of [tl, br]) {
      expect(c.x).toBeGreaterThanOrEqual(-1e-6);
      expect(c.x).toBeLessThanOrEqual(VW + 1e-6);
      expect(c.y).toBeGreaterThanOrEqual(-1e-6);
      expect(c.y).toBeLessThanOrEqual(VH + 1e-6);
    }
  });

  it('should clamp the scale to the zoom range', () => {
    expect(fitView(10, 10, 100000, 100000).scale).toBe(MAX_ZOOM);
    expect(fitView(100000, 100000, 10, 10).scale).toBe(MIN_ZOOM);
  });

  it('should fall back to the identity view for an empty viewport', () => {
    expect(fitView(2048, 2048, 0, 600)).toEqual({ x: 0, y: 0, scale: 1 });
    expect(fitView(2048, 2048, 800, 0)).toEqual({ x: 0, y: 0, scale: 1 });
    expect(fitView(2048, 2048, -5, -5)).toEqual({ x: 0, y: 0, scale: 1 });
  });
});

describe('mapToCellIndex', () => {
  const grid = createMapProject();

  it('should map points to row-major cell indices', () => {
    expect(mapToCellIndex(grid, 0, 0)).toBe(0);
    expect(mapToCellIndex(grid, 3.99, 0)).toBe(0);
    expect(mapToCellIndex(grid, 4, 0)).toBe(1);
    expect(mapToCellIndex(grid, 0, 4)).toBe(512);
    expect(mapToCellIndex(grid, 2047.9, 2047.9)).toBe(262143);
  });

  it('should return -1 outside the map', () => {
    expect(mapToCellIndex(grid, 2048, 0)).toBe(-1);
    expect(mapToCellIndex(grid, 0, 2048)).toBe(-1);
    expect(mapToCellIndex(grid, -0.5, 10)).toBe(-1);
    expect(mapToCellIndex(grid, 10, -0.5)).toBe(-1);
    expect(mapToCellIndex(grid, -1, -1)).toBe(-1);
  });

  it('should return -1 for non-finite input without throwing', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(mapToCellIndex(grid, bad, 5)).toBe(-1);
      expect(mapToCellIndex(grid, 5, bad)).toBe(-1);
    }
  });

  it('should respect a non-default grid', () => {
    const small = createMapProject({ width: 10, height: 6 });
    expect(mapToCellIndex(small, 9.9, 5.9)).toBe(5);
    expect(mapToCellIndex(small, 10, 0)).toBe(-1);
    expect(mapToCellIndex(small, 0, 6)).toBe(-1);
  });
});

describe('formatMapCoordinates', () => {
  it('should floor in-bounds coordinates', () => {
    expect(formatMapCoordinates({ x: 12.7, y: 34.2 }, 2048, 2048)).toBe('x: 12, y: 34');
    expect(formatMapCoordinates({ x: 0, y: 0 }, 2048, 2048)).toBe('x: 0, y: 0');
    expect(formatMapCoordinates({ x: 2047.9, y: 2047.9 }, 2048, 2048)).toBe('x: 2047, y: 2047');
  });

  it('should return the placeholder for null, NaN and out-of-bounds points', () => {
    expect(formatMapCoordinates(null, 2048, 2048)).toBe(COORDINATE_PLACEHOLDER);
    expect(formatMapCoordinates({ x: NaN, y: 5 }, 2048, 2048)).toBe(COORDINATE_PLACEHOLDER);
    expect(formatMapCoordinates({ x: 5, y: NaN }, 2048, 2048)).toBe(COORDINATE_PLACEHOLDER);
    expect(formatMapCoordinates({ x: 2048, y: 5 }, 2048, 2048)).toBe(COORDINATE_PLACEHOLDER);
    expect(formatMapCoordinates({ x: 5, y: 2048 }, 2048, 2048)).toBe(COORDINATE_PLACEHOLDER);
    expect(formatMapCoordinates({ x: -0.5, y: 5 }, 2048, 2048)).toBe(COORDINATE_PLACEHOLDER);
    expect(formatMapCoordinates({ x: 5, y: -0.1 }, 2048, 2048)).toBe(COORDINATE_PLACEHOLDER);
  });
});
