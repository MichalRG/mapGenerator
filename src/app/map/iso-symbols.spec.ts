import { INK, type SymbolShape } from './symbol-art';
import { ISO_KINDS, ISO_SETTLEMENT_KINDS, ISO_TREE_KINDS, SYMBOL_CATEGORIES } from './symbol-categories';
import {
  ISO_LEAF,
  ISO_NEEDLE,
  ISO_ROOF,
  ISO_SHADOW_OPACITY,
  ISO_SLATE,
  ISO_STONE,
  ISO_WALL,
  type IsoTone,
} from './iso-symbol-art';
import { parchmentSymbolArt } from './parchment-symbol-art';
import { drawSymbol, type SymbolContext } from './symbol-render';
import { SYMBOL_DESIGN_SIZE, symbolEntry, type SymbolKind } from './symbols';
import { themeSymbolColor } from './themes';

const TRUNK = '#8a6440';

function art(kind: SymbolKind): readonly SymbolShape[] {
  return symbolEntry(kind)!.art;
}

function lightness(color: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function points(shape: SymbolShape): [number, number][] {
  return shape.path.flatMap((command) => {
    const values = command.slice(1) as number[];
    const pairs: [number, number][] = [];
    for (let i = 0; i + 1 < values.length; i += 2) pairs.push([values[i], values[i + 1]]);
    return pairs;
  });
}

function centroid(shapes: readonly SymbolShape[]): [number, number] {
  const all = shapes.flatMap(points);
  return [all.reduce((sum, [x]) => sum + x, 0) / all.length, all.reduce((sum, [, y]) => sum + y, 0) / all.length];
}

/** The fills a theme paints for the art's shapes, index for index. */
function themedFills(kind: SymbolKind, theme: 'coloured' | 'monochrome' | 'parchment' | 'parchment-tinted'): (string | null)[] {
  const source = art(kind);
  if (theme === 'parchment' || theme === 'parchment-tinted') return parchmentSymbolArt(kind, source, theme).map((shape) => shape.fill);
  return source.map((shape) => shape.fill === null ? null : themeSymbolColor(theme, shape.fill));
}

describe('3D symbols', () => {
  it('adds the 3D settlements and trees at the end of their categories', () => {
    const kinds = (id: string) => [...SYMBOL_CATEGORIES.find((category) => category.id === id)!.kinds];
    expect(kinds('settlements').slice(-6)).toEqual([...ISO_SETTLEMENT_KINDS]);
    expect(kinds('trees').slice(-4)).toEqual([...ISO_TREE_KINDS]);
    expect([...ISO_KINDS]).toEqual([...ISO_SETTLEMENT_KINDS, ...ISO_TREE_KINDS]);
  });

  it('stays in the design box, keeps ink outlines and starts with one translucent ground shadow to the lower right', () => {
    for (const kind of ISO_KINDS) {
      const shapes = art(kind);
      for (const [x, y] of shapes.flatMap(points)) {
        expect(x, `${kind} x`).toBeGreaterThanOrEqual(0);
        expect(x, `${kind} x`).toBeLessThanOrEqual(SYMBOL_DESIGN_SIZE);
        expect(y, `${kind} y`).toBeGreaterThanOrEqual(0);
        expect(y, `${kind} y`).toBeLessThanOrEqual(SYMBOL_DESIGN_SIZE);
      }
      expect(shapes.some((shape) => shape.fill !== null && shape.stroke === INK), `${kind} inked volume`).toBe(true);
      const [shadow, ...body] = shapes;
      expect(shadow.fill, `${kind} shadow ink`).toBe(INK);
      expect(shadow.stroke).toBeNull();
      expect(shadow.opacity).toBe(ISO_SHADOW_OPACITY);
      expect(ISO_SHADOW_OPACITY).toBeGreaterThanOrEqual(0.2);
      expect(ISO_SHADOW_OPACITY).toBeLessThanOrEqual(0.3);
      expect(body.some((shape) => shape.fill === INK && shape.opacity === ISO_SHADOW_OPACITY), `${kind} one shadow`).toBe(false);
      const [shadowX, shadowY] = centroid([shadow]);
      const [bodyX, bodyY] = centroid(body.filter((shape) => shape.fill !== null && shape.stroke === INK));
      expect(shadowX, `${kind} shadow falls right`).toBeGreaterThan(bodyX);
      expect(shadowY, `${kind} shadow falls low`).toBeGreaterThan(bodyY);
    }
  });

  it('orders every tone from top and lit face through the shaded face to the core', () => {
    for (const tone of [ISO_WALL, ISO_STONE, ISO_ROOF, ISO_SLATE, ISO_LEAF, ISO_NEEDLE]) {
      expect(lightness(tone.top)).toBeGreaterThan(lightness(tone.lit));
      expect(lightness(tone.lit)).toBeGreaterThan(lightness(tone.shade));
      expect(lightness(tone.shade)).toBeGreaterThan(lightness(tone.core));
    }
  });

  it('gives every building a lit and a shaded wall and roof, and keeps the lit face lighter in every theme', () => {
    const tones: [IsoTone, IsoTone][] = [[ISO_WALL, ISO_STONE], [ISO_ROOF, ISO_SLATE]];
    for (const kind of ISO_SETTLEMENT_KINDS) {
      const fills = art(kind).map((shape) => shape.fill);
      const count = (color: string) => fills.filter((fill) => fill === color).length;
      for (const tone of [ISO_WALL, ISO_STONE]) expect(count(tone.lit), `${kind} walls in pairs`).toBe(count(tone.shade));
      for (const [a, b] of tones) {
        expect(count(a.lit) + count(b.lit), `${kind} lit`).toBeGreaterThan(0);
        expect(count(a.shade) + count(b.shade), `${kind} shaded`).toBeGreaterThan(0);
      }
      for (const theme of ['coloured', 'monochrome', 'parchment', 'parchment-tinted'] as const) {
        const themed = themedFills(kind, theme);
        for (const tone of [ISO_WALL, ISO_STONE, ISO_ROOF, ISO_SLATE]) {
          const lit = fills.indexOf(tone.lit), shade = fills.indexOf(tone.shade);
          if (lit < 0 || shade < 0) continue;
          expect(lightness(themed[lit]!), `${kind} ${theme} ${tone.lit}`).toBeGreaterThan(lightness(themed[shade]!));
        }
      }
    }
  });

  it('sculpts tree crowns with highlight caps over lit bodies and dark undersides, and draws back trees smaller', () => {
    for (const kind of ISO_TREE_KINDS) {
      const shapes = art(kind);
      const trunks = shapes.filter((shape) => shape.fill === TRUNK);
      expect(trunks.length, `${kind} trunks`).toBe(kind.endsWith('-group') ? 3 : 1);
      const leaf = kind.includes('conifer') ? ISO_NEEDLE : ISO_LEAF;
      const fills = shapes.map((shape) => shape.fill);
      for (const color of [leaf.top, leaf.lit, leaf.shade, leaf.core]) expect(fills, `${kind} ${color}`).toContain(color);
      // Each highlight is painted after the body it lights.
      expect(fills.lastIndexOf(leaf.top)).toBeGreaterThan(fills.indexOf(leaf.lit));
      if (trunks.length === 3) {
        const height = (shape: SymbolShape) => Math.max(...points(shape).map(([, y]) => y)) - Math.min(...points(shape).map(([, y]) => y));
        const [back1, back2, front] = trunks.map(height);
        expect(front).toBeGreaterThan(back1);
        expect(front).toBeGreaterThan(back2);
      }
      for (const theme of ['monochrome', 'parchment', 'parchment-tinted'] as const) {
        const themed = themedFills(kind, theme);
        const at = (color: string) => lightness(themed[fills.indexOf(color)]!);
        expect(at(leaf.top), `${kind} ${theme} highlight`).toBeGreaterThan(at(leaf.lit));
        expect(at(leaf.lit), `${kind} ${theme} body`).toBeGreaterThan(at(leaf.shade));
        expect(at(leaf.shade), `${kind} ${theme} underside`).toBeGreaterThan(at(leaf.core));
      }
    }
  });

  it('paints the shadow first at its translucency on top of the incoming alpha', () => {
    for (const kind of ISO_KINDS) {
      const fills: { style: unknown; alpha: number }[] = [];
      const ctx = {
        globalAlpha: 0.5,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        save: () => undefined,
        restore: () => undefined,
        translate: () => undefined,
        scale: () => undefined,
        rotate: () => undefined,
        beginPath: () => undefined,
        moveTo: () => undefined,
        lineTo: () => undefined,
        quadraticCurveTo: () => undefined,
        bezierCurveTo: () => undefined,
        closePath: () => undefined,
        stroke: () => undefined,
        fill() {
          fills.push({ style: ctx.fillStyle, alpha: ctx.globalAlpha });
        },
      } as unknown as SymbolContext;
      drawSymbol(ctx, { kind, x: 32, y: 32, scale: 1 });
      expect(fills[0]).toEqual({ style: INK, alpha: 0.5 * ISO_SHADOW_OPACITY });
      expect(ctx.globalAlpha).toBe(0.5);
    }
  });
});
