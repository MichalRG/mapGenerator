import type { Point } from './coordinates';
import { cliffGeometry } from './cliff-render';
import { hitTestPath } from './path-geometry';
import { drawPath, type PathContext } from './path-render';
import type { PlacedPath } from './paths';
import { greyscaleColor, mapThemePalette, type MapTheme } from './themes';

interface Op {
  op: string;
  args: unknown[];
  fill: string;
  stroke: string;
  alpha: number;
  width: number;
}

function recorder(): { ctx: PathContext; ops: Op[] } {
  const ops: Op[] = [];
  let state = { fill: '', stroke: '', alpha: 1, width: 1, cap: 'butt' as CanvasLineCap, join: 'miter' as CanvasLineJoin };
  const saved: (typeof state)[] = [];
  const log = (op: string, ...args: unknown[]): void => {
    ops.push({ op, args, fill: state.fill, stroke: state.stroke, alpha: state.alpha, width: state.width });
  };
  const ctx = {
    save: () => { saved.push({ ...state }); },
    restore: () => { state = saved.pop()!; },
    beginPath: () => log('beginPath'),
    moveTo: (x: number, y: number) => log('moveTo', x, y),
    lineTo: (x: number, y: number) => log('lineTo', x, y),
    bezierCurveTo: (...a: number[]) => log('bezierCurveTo', ...a),
    closePath: () => log('closePath'),
    stroke: () => log('stroke'),
    fill: () => log('fill'),
    setLineDash: (d: number[]) => log('setLineDash', [...d]),
    get fillStyle() { return state.fill; },
    set fillStyle(v) { state.fill = String(v); },
    get strokeStyle() { return state.stroke; },
    set strokeStyle(v) { state.stroke = String(v); },
    get globalAlpha() { return state.alpha; },
    set globalAlpha(v: number) { state.alpha = v; },
    get lineWidth() { return state.width; },
    set lineWidth(v) { state.width = v; },
    get lineCap() { return state.cap; },
    set lineCap(v) { state.cap = v; },
    get lineJoin() { return state.join; },
    set lineJoin(v) { state.join = v; },
  };
  return { ctx: ctx as unknown as PathContext, ops };
}

const cliff = (extra: Partial<PlacedPath> = {}): PlacedPath => ({
  kind: 'cliff',
  width: 8,
  points: [{ x: 20, y: 100 }, { x: 120, y: 104 }, { x: 220, y: 96 }],
  ...extra,
});

const mean = (points: readonly Point[]): number => points.reduce((sum, p) => sum + p.y, 0) / points.length;

describe('cliff paths: geometry and rendering', () => {
  it('puts the face on the right of the drawing direction by default and mirrors it for cliffSide left', () => {
    const right = cliffGeometry(cliff())!;
    for (let i = 0; i < right.edge.length; i++) expect(right.foot[i].y - right.edge[i].y).toBeGreaterThan(0.5 * 8);
    expect(mean(right.edge)).toBeGreaterThan(97);
    expect(mean(right.edge)).toBeLessThan(104);
    expect(mean(right.foot)).toBeGreaterThan(mean(right.edge));

    const left = cliffGeometry(cliff({ cliffSide: 'left' }))!;
    for (let i = 0; i < left.edge.length; i++) expect(left.foot[i].y - left.edge[i].y).toBeLessThan(-0.5 * 8);
    // The edge stays within about 0.3 × width of the centreline; the face depth varies within 0.6–1.3 × width.
    const flat = cliffGeometry({ kind: 'cliff', width: 10, points: [{ x: 0, y: 50 }, { x: 600, y: 50 }] })!;
    for (const p of flat.edge) expect(Math.abs(p.y - 50)).toBeLessThanOrEqual(3.2 + 1e-9);
    expect(new Set(flat.edge.map((p) => p.y.toFixed(3))).size).toBeGreaterThan(5);
    for (const d of flat.depth) {
      expect(d).toBeGreaterThanOrEqual(6 - 1e-9);
      expect(d).toBeLessThanOrEqual(13 + 1e-9);
    }
    expect(Math.max(...flat.depth) - Math.min(...flat.depth)).toBeGreaterThan(2);
    expect(flat.footDashes.length).toBeGreaterThan(5);
  });

  it('draws crags from the edge into the face and the edge last, in theme ink', () => {
    const geometry = cliffGeometry(cliff())!;
    expect(geometry.crags.length).toBeGreaterThanOrEqual(Math.floor(200 / (1.3 * 8)) - 1);
    for (const crag of geometry.crags) {
      const length = Math.hypot(crag.to.x - crag.from.x, crag.to.y - crag.from.y);
      expect(length).toBeGreaterThanOrEqual(0.4 * 0.6 * 8 - 1e-9);
      expect(length).toBeLessThanOrEqual(1.3 * 8 + 1e-9);
      expect(crag.to.y).toBeGreaterThan(crag.from.y);
    }
    const gaps = geometry.crags.slice(1).map((c, i) => Math.round(c.from.x - geometry.crags[i].from.x));
    expect(new Set(gaps).size).toBeGreaterThan(2);
    expect(geometry.edgeWidth).toBeCloseTo(1.6);

    for (const theme of [undefined, 'parchment', 'parchment-tinted', 'monochrome'] as (MapTheme | undefined)[]) {
      const { ctx, ops } = recorder();
      drawPath(ctx, cliff(), theme);
      const palette = mapThemePalette(theme);
      const fills = ops.filter((o) => o.op === 'fill');
      expect(fills.length).toBeGreaterThan(1);
      for (const fill of fills) expect(fill.fill).toBe(palette.cliff);
      // Stacked fills of the face colour: darker near the edge, fading toward the foot.
      const edgeAlpha = 1 - fills.reduce((clear, f) => clear * (1 - f.alpha), 1);
      expect(edgeAlpha).toBeGreaterThan(0.5);
      expect(fills[0].alpha).toBeLessThan(0.35);
      const strokes = ops.filter((o) => o.op === 'stroke');
      expect(strokes.at(-1)!.stroke).toBe(palette.ink);
      expect(strokes.at(-1)!.alpha).toBe(1);
      expect(strokes.at(-1)!.width).toBeCloseTo(1.6);
    }
    expect(mapThemePalette('coloured').cliff).toBe('#8a6f52');
  });

  it('uses a custom colour for the face only and greys it in Monochrome', () => {
    const { ctx, ops } = recorder();
    drawPath(ctx, cliff({ color: '#a0522d' }));
    expect(ops.find((o) => o.op === 'fill')!.fill).toBe('#a0522d');
    expect(ops.filter((o) => o.op === 'stroke').at(-1)!.stroke).toBe(mapThemePalette(undefined).ink);
    const mono = recorder();
    drawPath(mono.ctx, cliff({ color: '#a0522d' }), 'monochrome');
    expect(mono.ops.find((o) => o.op === 'fill')!.fill).toBe(greyscaleColor('#a0522d'));
  });

  it('is deterministic and draws a two-point cliff without errors', () => {
    const a = recorder();
    const b = recorder();
    drawPath(a.ctx, cliff({ geometry: 'linear' }));
    drawPath(b.ctx, cliff({ geometry: 'linear' }));
    expect(a.ops).toEqual(b.ops);
    const two = recorder();
    expect(() => drawPath(two.ctx, { kind: 'cliff', width: 1, points: [{ x: 0, y: 0 }, { x: 3, y: 4 }] })).not.toThrow();
    expect(two.ops.some((o) => o.op === 'fill')).toBe(true);
    const none = recorder();
    drawPath(none.ctx, { kind: 'cliff', width: 8, points: [{ x: 5, y: 5 }, { x: 5, y: 5 }] });
    expect(none.ops.filter((o) => o.op === 'fill' || o.op === 'stroke')).toHaveLength(0);
  });

  it('keeps its look when moved: a translated copy gives the same geometry shifted by the offset', () => {
    const points = [{ x: 20, y: 100 }, { x: 20, y: 100 }, { x: 120, y: 104 }, { x: 220, y: 96 }];
    const base = cliffGeometry({ kind: 'cliff', width: 14, points })!;
    const moved = cliffGeometry({ kind: 'cliff', width: 14, points: points.map((p) => ({ x: p.x + 37, y: p.y - 21 })) })!;
    const compacted = cliffGeometry({ kind: 'cliff', width: 14, points: points.slice(1) })!;
    expect(compacted).toEqual(base);
    const shift = (list: readonly Point[]): Point[] => list.map((p) => ({ x: p.x + 37, y: p.y - 21 }));
    for (const key of ['edge', 'foot', 'face'] as const) {
      const expected = shift(base[key]);
      expect(moved[key]).toHaveLength(expected.length);
      moved[key].forEach((p, i) => {
        expect(p.x).toBeCloseTo(expected[i].x, 6);
        expect(p.y).toBeCloseTo(expected[i].y, 6);
      });
    }
    expect(moved.crags).toHaveLength(base.crags.length);
    moved.crags.forEach((c, i) => {
      expect(c.to.x).toBeCloseTo(base.crags[i].to.x + 37, 6);
      expect(c.to.y).toBeCloseTo(base.crags[i].to.y - 21, 6);
    });
  });

  it('hits the face band on the drop side, not the far side', () => {
    const paths = [cliff({ points: [{ x: 0, y: 100 }, { x: 200, y: 100 }], width: 20 })];
    expect(hitTestPath(paths, { x: 100, y: 115 }, 1)).toBe(0);
    expect(hitTestPath(paths, { x: 100, y: 85 }, 1)).toBe(-1);
    paths[0] = { ...paths[0], cliffSide: 'left' };
    expect(hitTestPath(paths, { x: 100, y: 85 }, 1)).toBe(0);
    expect(hitTestPath(paths, { x: 100, y: 115 }, 1)).toBe(-1);
  });
});
