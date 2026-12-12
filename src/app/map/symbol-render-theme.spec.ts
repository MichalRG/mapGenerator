import { isMonochromeSymbolKind } from './symbol-categories';
import { INK, type SymbolShape } from './symbol-art';
import { drawSymbol, drawSymbols, type SymbolContext } from './symbol-render';
import { SYMBOL_CATALOG, type PlacedSymbol } from './symbols';
import { MAP_THEMES, greyscaleColor, themeSymbolColor, type MapTheme } from './themes';
import { skinnedArt } from './person-skin';

/**
 * Legacy paint stays exact in Coloured and Monochrome. Placed Parchment art uses sepia
 * surfaces and linework, including additional tree and mountain hatching.
 */

const drawSymbolT = drawSymbol as unknown as (ctx: SymbolContext, symbol: PlacedSymbol, theme?: MapTheme) => void;
const drawSymbolsT = drawSymbols as unknown as (ctx: SymbolContext, symbols: readonly PlacedSymbol[], theme?: MapTheme) => void;

type Call = [string, ...unknown[]];
interface GradientPaint {
  axis: number[];
  stops: { offset: number; color: string; alpha: number }[];
}

function recording(): { log: Call[]; context: SymbolContext } {
  const log: Call[] = [];
  let state: Record<PropertyKey, unknown> = { globalAlpha: 1 };
  const stack: Record<PropertyKey, unknown>[] = [];
  const context = new Proxy({}, {
    get(_target, key): unknown {
      if (key in state) return state[key];
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return (...axis: number[]) => {
        const gradient: GradientPaint = { axis: key === 'createRadialGradient' ? axis : [axis[1], axis[3]], stops: [] };
        Object.defineProperty(gradient, 'addColorStop', {
          value: (offset: number, color: string) => {
            const parts = /^rgba?\(([^)]+)\)$/.exec(color)?.[1].split(',').map(Number);
            gradient.stops.push({
              offset,
              color: parts ? '#' + parts.slice(0, 3).map((value) => value.toString(16).padStart(2, '0')).join('') : color,
              alpha: parts?.[3] ?? 1,
            });
          },
        });
        log.push([String(key), ...axis]);
        return gradient;
      };
      return (...args: unknown[]): void => {
        log.push([String(key), ...args]);
        if (key === 'save') stack.push({ ...state });
        if (key === 'restore') {
          if (!stack.length) throw new Error('Unbalanced restore');
          state = stack.pop()!;
        }
      };
    },
    set(_target, key, value): boolean {
      log.push([`set:${String(key)}`, value]);
      state[key] = value;
      return true;
    },
  });
  return { log, context: context as unknown as SymbolContext };
}

const at = (kind: PlacedSymbol['kind']): PlacedSymbol => ({ kind, x: 100, y: 80, scale: 1.5 });

function logOf(kind: PlacedSymbol['kind'], theme?: MapTheme): Call[] {
  const rec = recording();
  drawSymbolT(rec.context, at(kind), theme);
  return rec.log;
}

const isColour = (c: Call): boolean => c[0] === 'set:fillStyle' || c[0] === 'set:strokeStyle';
const isInk = (value: unknown): boolean => String(value).toLowerCase() === INK;

function rgb(color: string): [number, number, number] {
  expect(color).toMatch(/^#[0-9a-fA-F]{6}$/);
  return [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
}

describe('symbol colours per theme', () => {
  it('draws the same symbol calls when the theme is omitted, undefined or coloured', () => {
    for (const entry of SYMBOL_CATALOG) {
      const omitted = logOf(entry.kind);
      expect(logOf(entry.kind, 'coloured'), entry.kind).toEqual(omitted);
      expect(logOf(entry.kind, undefined), entry.kind).toEqual(omitted);
    }
  });

  it('draws the colours of the art in Coloured', () => {
    for (const entry of SYMBOL_CATALOG) {
      const written = logOf(entry.kind, 'coloured').filter(isColour);
      const expected: Call[] = [];
      // People are drawn in the default skin tone.
      for (const shape of skinnedArt(entry.art, undefined)) {
        const fade = (shape as SymbolShape & { fade?: { from: number; to: number } }).fade;
        const feather = (shape as SymbolShape & { feather?: unknown }).feather;
        if (shape.fill !== null && feather) {
          const paint = written[expected.length][1] as GradientPaint;
          expect(paint.axis).toEqual([0.5, 0.5, 0, 0.5, 0.5, 0.5]);
          expect(paint.stops.length).toBeGreaterThan(1);
          expect(paint.stops.every((stop) => stop.color === shape.fill)).toBe(true);
          expect(paint.stops[0].offset).toBe(0);
          expect(paint.stops[0].alpha).toBeGreaterThan(0);
          expect(paint.stops.at(-1)).toMatchObject({ offset: 1, alpha: 0 });
          expected.push(['set:fillStyle', paint]);
        } else if (shape.fill !== null) expected.push(['set:fillStyle', fade ? {
          axis: [fade.from, fade.to],
          stops: [
            { offset: 0, color: shape.fill, alpha: 1 },
            { offset: 1, color: shape.fill, alpha: 0 },
          ],
        } : shape.fill]);
        if (shape.stroke !== null) expected.push(['set:strokeStyle', shape.stroke]);
      }
      expect(written, entry.kind).toEqual(expected);
    }
  });

  it('draws every INK fill and stroke in the Parchment ink, one colour that is not INK', () => {
    const inks = new Set<string>();
    let replaced = 0;
    for (const entry of SYMBOL_CATALOG) {
      const themed = logOf(entry.kind, 'parchment');
      themed.forEach((call: Call) => {
        if (call[0] === 'set:strokeStyle') {
          const value = String(call[1]).toLowerCase();
          const [r, g, b] = rgb(value);
          if (isMonochromeSymbolKind(entry.kind)) {
            expect(r === g && g === b, `${entry.kind}: grayscale stroke`).toBe(true);
          } else {
            expect(r >= g && g > b, `${entry.kind}: sepia stroke`).toBe(true);
          }
          if (value === themeSymbolColor('parchment', INK).toLowerCase()) inks.add(value);
          replaced++;
        }
      });
    }
    expect(replaced).toBeGreaterThan(0);
    expect(Array.from(inks)).toEqual([themeSymbolColor('parchment', INK).toLowerCase()]);
    expect(inks.has(INK)).toBe(false);
  });

  it('also redraws the INK fill of the cave in the Parchment ink', () => {
    const entry = SYMBOL_CATALOG.find((e) => e.kind === 'cave');
    expect(entry?.art.some((s) => s.fill !== null && isInk(s.fill)), 'the cave art has an INK fill').toBe(true);
    const fills = logOf('cave', 'parchment')
      .filter((c: Call) => c[0] === 'set:fillStyle')
      .map((c: Call) => String(c[1]).toLowerCase());
    expect(fills).toContain(themeSymbolColor('parchment', INK).toLowerCase());
    expect(fills).not.toContain(INK);
  });

  it('draws Parchment surfaces accents and gradient stops in sepia instead of catalogue colours', () => {
    for (const entry of SYMBOL_CATALOG) {
      const paints = logOf(entry.kind, 'parchment').filter(isColour);
      expect(paints.length, entry.kind).toBeGreaterThan(0);
      for (const [, paint] of paints) {
        const colors = typeof paint === 'string'
          ? [paint] : (paint as GradientPaint).stops.map((stop) => stop.color);
        for (const color of colors) {
          const [r, g, b] = rgb(color);
          if (isMonochromeSymbolKind(entry.kind)) {
            expect(r === g && g === b, `${entry.kind}: ${color} is grayscale`).toBe(true);
            continue;
          }
          expect(r >= g && g > b, `${entry.kind}: ${color} is sepia`).toBe(true);
          expect(r - b, `${entry.kind}: no saturated orange`).toBeLessThan(112);
          expect(r - g, `${entry.kind}: no saturated red`).toBeLessThanOrEqual(2 * (g - b) + 12);
        }
      }
    }
    const trunk = logOf('camp', 'parchment').filter((c: Call) => c[0] === 'set:strokeStyle').map((c: Call) => String(c[1]));
    expect(trunk.length).toBeGreaterThan(0);
    expect(trunk.every((color) => rgb(color)[0] < 160)).toBe(true);
  });

  it('draws every fill and stroke in Monochrome as a grey: INK as the Monochrome ink, the rest as luminance', () => {
    const ink = themeSymbolColor('monochrome', INK).toLowerCase();
    for (const entry of SYMBOL_CATALOG) {
      const base = logOf(entry.kind, 'coloured');
      const themed = logOf(entry.kind, 'monochrome');
      expect(themed.length, entry.kind).toBe(base.length);
      base.forEach((call: Call, i: number) => {
        if (!isColour(call)) return;
        const basePaint = call[1], themedPaint = themed[i][1];
        const pairs = typeof basePaint === 'string'
          ? [[basePaint, String(themedPaint)]]
          : (basePaint as GradientPaint).stops.map((stop, j) => {
            const actual = (themedPaint as GradientPaint).stops[j];
            expect(actual.offset).toBe(stop.offset);
            expect(actual.alpha).toBe(stop.alpha);
            expect((themedPaint as GradientPaint).axis).toEqual((basePaint as GradientPaint).axis);
            return [stop.color, actual.color];
          });
        for (const [source, color] of pairs) {
          const value = color.toLowerCase();
          const [r, g, b] = rgb(value);
          expect(r === g && g === b, `${entry.kind} call ${i}: ${value}`).toBe(true);
          const expected = isInk(source) ? ink : greyscaleColor(source).toLowerCase();
          expect(value, `${entry.kind} call ${i}`).toBe(expected);
        }
      });
    }
  });

  it('keeps shapes, transforms, widths, joins, caps and skipped null fills and strokes in every theme', () => {
    for (const entry of SYMBOL_CATALOG) {
      const base = logOf(entry.kind, 'coloured');
      for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
        const themed = logOf(entry.kind, theme);
        if (theme === 'parchment') {
          const transforms = (log: Call[]) => log.filter((c) => ['translate', 'scale', 'rotate'].includes(c[0]));
          expect(transforms(themed), entry.kind).toEqual(transforms(base));
          expect(themed.filter((c) => c[0] === 'save')).toHaveLength(themed.filter((c) => c[0] === 'restore').length);
          continue;
        }
        expect(themed.map((c: Call) => c[0]), `${entry.kind} ${theme}`).toEqual(base.map((c: Call) => c[0]));
        const rest = (log: Call[]): Call[] => log.filter((c: Call) => !isColour(c));
        expect(rest(themed), `${entry.kind} ${theme}`).toEqual(rest(base));
      }
    }
  });

  it('draws each symbol of drawSymbols in the theme, like drawSymbol does', () => {
    const symbols: PlacedSymbol[] = [at('cave'), at('camp'), at('castle')];
    for (const theme of MAP_THEMES) {
      const all = recording();
      drawSymbolsT(all.context, symbols, theme);
      const single: Call[] = [];
      for (const s of symbols) {
        const rec = recording();
        drawSymbolT(rec.context, s, theme);
        single.push(...rec.log);
      }
      expect(all.log, theme).toEqual(single);
    }
  });

  it('still throws for an unknown symbol kind before touching the context, in every theme', () => {
    const bad = { kind: 'dragon', x: 1, y: 1, scale: 1 } as unknown as PlacedSymbol;
    for (const theme of MAP_THEMES) {
      const rec = recording();
      expect(() => drawSymbolT(rec.context, bad, theme), theme).toThrow('unknown symbol kind');
      expect(rec.log, theme).toEqual([]);
    }
  });
});
