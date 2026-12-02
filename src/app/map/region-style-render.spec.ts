import { buildPlacedRegionOutline } from './region-geometry';
import { drawRegion, type RegionContext } from './region-render';
import { REGION_COLOR_CATALOG, type PlacedRegion } from './regions';
import { MAP_THEMES, greyscaleColor, mapThemePalette, type MapTheme } from './themes';

interface Paint {
  operation: 'fill' | 'stroke';
  color: string;
  alpha: number;
  width: number;
  cap: CanvasLineCap;
  dash: number[];
  rule?: CanvasFillRule;
  geometry: unknown[][];
}

function region(overrides: object = {}): PlacedRegion {
  return Object.assign({
    kind: 'region' as const, color: 'violet' as const, borderStyle: 'solid' as const,
    points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }],
  }, overrides);
}

function paint(item: PlacedRegion, theme: MapTheme = 'coloured'): Paint[] {
  const paints: Paint[] = [];
  let geometry: unknown[][] = [];
  let dash: number[] = [];
  const state = {
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
    lineCap: 'butt' as CanvasLineCap, lineJoin: 'miter' as CanvasLineJoin,
  };
  const stack: Array<{ state: typeof state; dash: number[] }> = [];
  const context: RegionContext = Object.assign(state, {
    save: () => { stack.push({ state: { ...state }, dash: [...dash] }); },
    restore: () => {
      const saved = stack.pop();
      if (!saved) throw new Error('Unbalanced region context');
      Object.assign(state, saved.state);
      dash = saved.dash;
    },
    beginPath: () => { geometry = []; },
    moveTo: (...args: number[]) => { geometry.push(['M', ...args]); },
    bezierCurveTo: (...args: number[]) => { geometry.push(['C', ...args]); },
    closePath: () => { geometry.push(['Z']); },
    setLineDash: (value: number[]) => { dash = [...value]; },
    fill: (pathOrRule?: Path2D | CanvasFillRule, fillRule?: CanvasFillRule) => {
      const rule = typeof pathOrRule === 'string' ? pathOrRule : fillRule;
      paints.push({ operation: 'fill', color: String(state.fillStyle).toLowerCase(), alpha: state.globalAlpha,
        width: state.lineWidth, cap: state.lineCap, dash: [...dash], rule, geometry: [...geometry] });
    },
    stroke: () => {
      paints.push({ operation: 'stroke', color: String(state.strokeStyle).toLowerCase(), alpha: state.globalAlpha,
        width: state.lineWidth, cap: state.lineCap, dash: [...dash], geometry: [...geometry] });
    },
  });
  drawRegion(context, item, buildPlacedRegionOutline(item), theme);
  expect(state.globalAlpha).toBe(1);
  return paints;
}

function border(theme: MapTheme): string {
  const swatch = REGION_COLOR_CATALOG.find((entry) => entry.id === 'violet')!.fill;
  const fill = theme === 'monochrome' ? greyscaleColor(swatch) : swatch;
  const ink = mapThemePalette(theme).ink;
  return '#' + [1, 3, 5].map((at) => Math.round(
    0.65 * parseInt(ink.slice(at, at + 2), 16) + 0.35 * parseInt(fill.slice(at, at + 2), 16),
  ).toString(16).padStart(2, '0')).join('');
}

describe('RG1 region artwork', () => {
  it('RG1 paints all border patterns in map units without changing legacy dashes', () => {
    for (const width of [2, 1, 3.25, 32]) {
      for (const kind of ['region', 'kingdom', 'province']) {
        const patterns = [
          { style: 'solid', dash: [] },
          { style: 'dashed', dash: (kind === 'province' ? [1, 5] : [10, 6]).map((n) => n * width / 2) },
          { style: 'dotted', dash: [0, 2 * width] },
          { style: 'dash-dot', dash: [3 * width, 2 * width, 0, 2 * width] },
        ];
        for (const { style, dash } of patterns) {
          const records = paint(region({ kind, borderStyle: style, borderWidth: width }));
          const stroke = records.find((p) => p.operation === 'stroke');
          expect(stroke, `${kind} ${style} ${width}`).toBeDefined();
          expect(stroke?.width).toBe(width);
          expect(stroke?.dash).toEqual(dash);
          expect(stroke?.cap).toBe('round');
          expect(stroke?.alpha).toBe(1);
          expect(stroke?.geometry).toEqual(records.find((p) => p.operation === 'fill')?.geometry);
        }
      }
    }
  });

  it('RG1 resolves independent colours opacity and invisible artwork in every theme', () => {
    const fillColor = '#1269c7', borderColor = '#e53572';
    const ring = {
      ringStarts: [0, 4],
      points: [...region().points, { x: 30, y: 30 }, { x: 70, y: 30 }, { x: 70, y: 70 }, { x: 30, y: 70 }],
    };
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      const item = region({ ...ring, fillColor });
      const original = JSON.stringify(item);
      const records = paint(item, theme);
      expect(records.find((p) => p.operation === 'fill')).toMatchObject({
        color: theme === 'monochrome' ? greyscaleColor(fillColor) : fillColor, alpha: 0.2, rule: 'evenodd',
      });
      expect(records.find((p) => p.operation === 'stroke')).toMatchObject({ color: border(theme), alpha: 1 });
      for (const opacity of [0, 12.5, 100]) {
        for (const style of ['solid', 'none']) {
          const output = paint(region({ ...ring, fillColor, borderColor, fillOpacity: opacity, borderStyle: style }), theme);
          const fills = output.filter((p) => p.operation === 'fill');
          const strokes = output.filter((p) => p.operation === 'stroke');
          if (opacity === 0) expect(fills).toEqual([]);
          else {
            expect(fills).toHaveLength(1);
            expect(fills[0]).toMatchObject({ alpha: opacity / 100, rule: 'evenodd',
              color: theme === 'monochrome' ? greyscaleColor(fillColor) : fillColor });
            expect(fills[0].geometry.filter((op) => op[0] === 'M')).toHaveLength(ring.ringStarts.length);
          }
          if (style === 'none') expect(strokes).toEqual([]);
          else {
            expect(strokes).toHaveLength(1);
            expect(strokes[0]).toMatchObject({ alpha: 1,
              color: theme === 'monochrome' ? greyscaleColor(borderColor) : borderColor });
          }
        }
      }
      expect(JSON.stringify(item)).toBe(original);
      expect(paint(item, 'coloured').find((p) => p.operation === 'fill')?.color).toBe(fillColor);
    }
  });
});
