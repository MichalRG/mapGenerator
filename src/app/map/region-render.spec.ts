import { buildRegionOutline } from './region-geometry';
import { drawRegion, type RegionContext } from './region-render';
import type { PlacedRegion } from './regions';
import { MAP_THEMES, greyscaleColor, mapThemePalette } from './themes';

interface RegionPaintRecord {
  operation: string;
  alpha: unknown;
  fill: unknown;
  stroke: unknown;
  width: unknown;
  cap: unknown;
  join: unknown;
  dash: number[];
  geometry: unknown[][];
}

describe('M2 pure region painting', () => {
  it('M2 paints one shared closed fill and border with themed tints and kind-specific dashes', () => {
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      const records: RegionPaintRecord[] = [];
      const state: Record<string, unknown> = { globalAlpha: 1 };
      let geometry: unknown[][] = [];
      let dash: number[] = [];
      const context = new Proxy(state, {
        get: (target, key) => {
          if (key in target) return target[String(key)];
          if (key === 'beginPath') return (): void => { geometry = []; };
          if (key === 'setLineDash') return (value: number[]): void => { dash = [...value]; };
          if (key === 'fill' || key === 'stroke') return (): void => {
            records.push({ operation: String(key), alpha: state['globalAlpha'], fill: state['fillStyle'], stroke: state['strokeStyle'], width: state['lineWidth'], cap: state['lineCap'], join: state['lineJoin'], dash: [...dash], geometry: geometry.map((op) => [...op]) });
          };
          return (...args: unknown[]): void => {
            if (['moveTo', 'lineTo', 'bezierCurveTo', 'closePath'].includes(String(key))) geometry.push([String(key), ...args]);
          };
        },
      });
      const region: PlacedRegion = {
        kind: 'kingdom', color: 'violet', borderStyle: 'dashed',
        points: [{ x: 20, y: 20 }, { x: 100, y: 20 }, { x: 60, y: 100 }],
        name: 'Never painted', description: 'Never painted either',
      };
      const outline = buildRegionOutline(region.points);
      drawRegion(context as unknown as RegionContext, region, outline, theme);
      const fill = records.find((r) => r.operation === 'fill');
      const stroke = records.find((r) => r.operation === 'stroke');
      expect(fill).toBeDefined();
      expect(stroke).toBeDefined();
      expect(fill?.alpha).toBeCloseTo(0.2);
      expect(stroke?.alpha).toBe(1);
      expect(stroke?.width).toBe(2);
      expect(stroke?.join).toBe('round');
      expect(fill?.geometry).toEqual(stroke?.geometry);
      expect(stroke?.dash).toEqual([10, 6]);
      const ink = mapThemePalette(theme).ink;
      const swatch = theme === 'monochrome' ? greyscaleColor('#602D80') : '#602D80';
      const channels = [1, 3, 5].map((offset) =>
        Math.round(0.65 * parseInt(ink.slice(offset, offset + 2), 16) + 0.35 * parseInt(swatch.slice(offset, offset + 2), 16)));
      const actualStroke = String(stroke?.stroke);
      expect(actualStroke).toMatch(/^#[0-9a-f]{6}$/i);
      for (const [index, offset] of [1, 3, 5].entries()) {
        expect(Math.abs(parseInt(actualStroke.slice(offset, offset + 2), 16) - channels[index])).toBeLessThanOrEqual(1);
      }
      if (theme === 'monochrome') {
        expect(greyscaleColor(String(fill?.fill))).toBe(fill?.fill);
        expect(greyscaleColor(String(stroke?.stroke))).toBe(stroke?.stroke);
      } else expect(String(fill?.fill).toLowerCase()).toBe('#602d80');
      drawRegion(context as unknown as RegionContext, { ...region, kind: 'province' }, outline, theme);
      expect(records.filter((r) => r.operation === 'stroke').at(-1)?.dash).toEqual([1, 5]);
      expect(records.filter((r) => r.operation === 'stroke').at(-1)?.cap).toBe('round');
      drawRegion(context as unknown as RegionContext, { ...region, borderStyle: 'solid' }, outline, theme);
      expect(records.filter((r) => r.operation === 'stroke').at(-1)?.dash).toEqual([]);
    }
  });
});
