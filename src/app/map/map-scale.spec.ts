import { createMapProject } from './map-project';
import {
  drawMeasurement,
  drawScaleBar,
  formatDistanceValue,
  formatMeasurement,
  measureLength,
  niceScaleBarValue,
  normalizeMapScale,
  projectMapScale,
  projectScaleBar,
  scaleBarLayout,
  setProjectMapScale,
  setProjectScaleBar,
} from './map-scale';
import type { DecorationContext } from './map-decorations-render';
import { mapThemePalette } from './themes';

describe('map scale', () => {
  it('measures 125 km for a 500 px line on a 2048 px map that spans 512 km', () => {
    const length = measureLength({ x: 0, y: 0 }, { x: 300, y: 400 });
    expect(length).toBe(500);
    expect(formatMeasurement(length, { distance: 512, unit: 'km' }, 2048)).toBe('125 km');
  });

  it('measures in px without a scale', () => {
    expect(formatMeasurement(500, null, 2048)).toBe('500 px');
  });

  it('measures a zero-length press as 0', () => {
    const length = measureLength({ x: 10, y: 10 }, { x: 10, y: 10 });
    expect(formatMeasurement(length, null, 2048)).toBe('0 px');
    expect(formatMeasurement(length, { distance: 512, unit: 'mi' }, 2048)).toBe('0 mi');
  });

  it('rounds to at most two decimals', () => {
    expect(formatMeasurement(100, { distance: 1, unit: 'leagues' }, 3)).toBe('33.33 leagues');
  });

  it('keeps two significant digits below 1 instead of rounding to 0', () => {
    expect(formatDistanceValue(0.00024)).toBe('0.00024');
    expect(formatDistanceValue(0.000243)).toBe('0.00024');
    expect(formatDistanceValue(0.5)).toBe('0.5');
    expect(formatDistanceValue(0.0000001234)).toBe('0.00000012');
    expect(formatDistanceValue(1.234)).toBe('1.23');
    expect(formatMeasurement(1, { distance: 0.001, unit: 'km' }, 4096)).toBe('0.00000024 km');
  });

  it('draws the measurement as a dashed line with its text at the end, and nothing without one', () => {
    const calls: unknown[][] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, key) => (...args: unknown[]) => calls.push([String(key), ...args]),
      set: () => true,
    }) as unknown as Parameters<typeof drawMeasurement>[0];
    drawMeasurement(ctx, { start: { x: 0, y: 0 }, end: { x: 300, y: 400 }, text: '125 km' }, 2);
    expect(calls[0][0]).toBe('save');
    expect(calls.at(-1)?.[0]).toBe('restore');
    expect(calls.find((c) => c[0] === 'moveTo')?.slice(1)).toEqual([0, 0]);
    expect(calls.find((c) => c[0] === 'lineTo')?.slice(1)).toEqual([300, 400]);
    expect(calls.some((c) => c[0] === 'setLineDash' && (c[1] as number[]).length === 2)).toBe(true);
    expect(calls.find((c) => c[0] === 'fillText')?.slice(1, 2)).toEqual(['125 km']);
    calls.length = 0;
    drawMeasurement(ctx, null, 1);
    expect(calls).toEqual([]);
  });

  it('accepts only distances of 0.001 to 1 000 000 and units of 1 to 16 characters after trimming', () => {
    expect(normalizeMapScale({ distance: 512, unit: '  km ' })).toEqual({ distance: 512, unit: 'km' });
    for (const distance of [0, -1, 0.0009, 1_000_001, Number.NaN, 'abc', Infinity]) {
      expect(normalizeMapScale({ distance, unit: 'km' }), String(distance)).toBeNull();
    }
    expect(normalizeMapScale({ distance: 1, unit: '   ' })).toBeNull();
    expect(normalizeMapScale({ distance: 1, unit: 'x'.repeat(17) })).toBeNull();
    expect(normalizeMapScale({ distance: 1, unit: 'x'.repeat(16) })).not.toBeNull();
  });

  it('stores the scale and the bar in settings; clearing the scale removes the bar too', () => {
    const project = createMapProject({ width: 256, height: 256 });
    setProjectMapScale(project, { distance: 10, unit: 'mi' });
    setProjectScaleBar(project, true);
    expect(projectMapScale(project)).toEqual({ distance: 10, unit: 'mi' });
    expect(projectScaleBar(project)).toBe(true);
    setProjectMapScale(project, null);
    expect(Object.hasOwn(project.settings, 'mapScale')).toBe(false);
    expect(Object.hasOwn(project.settings, 'scaleBar')).toBe(false);
  });

  it('picks a nice bar length of 100 km (400 px) for 2048 px = 512 km', () => {
    const scale = { distance: 512, unit: 'km' };
    expect(niceScaleBarValue(scale, 2048)).toBe(100);
    const layout = scaleBarLayout({ width: 2048, height: 2048 }, scale, false);
    expect(layout?.length).toBe(400);
    expect(layout?.label).toBe('100 km');
  });

  it('keeps the bar within 15-30 % of the width whenever a 1-2-5 value fits', () => {
    for (const distance of [0.001, 0.37, 3, 12, 512, 999, 1234, 77_777, 1_000_000]) {
      const value = niceScaleBarValue({ distance, unit: 'u' }, 1000) as number;
      const mantissa = value / 10 ** Math.floor(Math.log10(value) + 1e-9);
      expect([1, 2, 5].some((m) => Math.abs(mantissa - m) < 1e-9), `${distance}: ${value}`).toBe(true);
      const ratio = value / distance;
      expect(ratio, String(distance)).toBeGreaterThan(0.1);
      expect(ratio, String(distance)).toBeLessThan(0.4);
    }
  });

  it('places the bar bottom-left, further in with the frame on, and not at all without a scale', () => {
    const scale = { distance: 512, unit: 'km' };
    const off = scaleBarLayout({ width: 2048, height: 1024 }, scale, false)!;
    const on = scaleBarLayout({ width: 2048, height: 1024 }, scale, true)!;
    expect(off.left).toBeGreaterThan(0);
    expect(off.left).toBeLessThan(2048 * 0.1);
    expect(off.top + off.height).toBeLessThan(1024);
    expect(off.top).toBeGreaterThan(1024 * 0.9);
    expect(on.left).toBeGreaterThan(off.left);
    expect(scaleBarLayout({ width: 2048, height: 1024 }, null, false)).toBeNull();
    expect(scaleBarLayout({ width: 100, height: 100 }, scale, false)).toBeNull();
  });

  it('draws the bar and its label in the theme ink inside save/restore', () => {
    const calls: unknown[][] = [];
    const writes: Record<string, unknown> = {};
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, key) => (...args: unknown[]) => calls.push([String(key), ...args]),
      set: (_t, key, value) => {
        writes[String(key)] = value;
        return true;
      },
    }) as unknown as DecorationContext;
    const layout = scaleBarLayout({ width: 2048, height: 2048 }, { distance: 512, unit: 'km' }, false);
    drawScaleBar(ctx, layout, 'parchment');
    expect(calls[0][0]).toBe('save');
    expect(calls.at(-1)?.[0]).toBe('restore');
    expect(calls.find((c) => c[0] === 'fillText')?.[1]).toBe('100 km');
    expect(calls.find((c) => c[0] === 'strokeRect')?.slice(1)).toEqual([layout!.left, layout!.top, 400, layout!.height]);
    expect(writes['strokeStyle']).toBe(mapThemePalette('parchment').ink);
    calls.length = 0;
    drawScaleBar(ctx, null, 'parchment');
    expect(calls).toEqual([]);
  });
});
