import { INK } from './symbol-art';
import { drawSymbol, drawSymbols, type SymbolContext } from './symbol-render';
import { SYMBOL_CATALOG, type PlacedSymbol } from './symbols';
import { MAP_THEMES, greyscaleColor, themeSymbolColor, type MapTheme } from './themes';

/**
 * Symbol colours per theme (owner Q1 and OQ1). Parchment: every art colour equal to INK, fill or
 * stroke, becomes the Parchment ink; everything else is drawn as in the art. Monochrome: INK becomes the
 * Monochrome ink and every other colour its luminance grey. Null fills and strokes stay skipped, and
 * shapes, transforms, widths, joins and caps do not change. The art is read from SYMBOL_CATALOG.
 */

const drawSymbolT = drawSymbol as unknown as (ctx: SymbolContext, symbol: PlacedSymbol, theme?: MapTheme) => void;
const drawSymbolsT = drawSymbols as unknown as (ctx: SymbolContext, symbols: readonly PlacedSymbol[], theme?: MapTheme) => void;

type Call = [string, ...unknown[]];

function recording(): { log: Call[]; context: SymbolContext } {
  const log: Call[] = [];
  const state: Record<PropertyKey, unknown> = { globalAlpha: 1 };
  const stack: number[] = [];
  const context = new Proxy(state, {
    get(target, key): unknown {
      if (key in target) return target[key];
      return (...args: unknown[]): void => {
        log.push([String(key), ...args]);
        if (key === 'save') stack.push(Number(target['globalAlpha']));
        if (key === 'restore') {
          if (!stack.length) throw new Error('Unbalanced restore');
          target['globalAlpha'] = stack.pop()!;
        }
      };
    },
    set(target, key, value): boolean {
      log.push([`set:${String(key)}`, value]);
      target[key] = value;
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
      for (const shape of entry.art) {
        if (shape.fill !== null) expected.push(['set:fillStyle', shape.fill]);
        if (shape.stroke !== null) expected.push(['set:strokeStyle', shape.stroke]);
      }
      expect(written, entry.kind).toEqual(expected);
    }
  });

  it('draws every INK fill and stroke in the Parchment ink, one colour that is not INK', () => {
    const inks = new Set<string>();
    let replaced = 0;
    for (const entry of SYMBOL_CATALOG) {
      const base = logOf(entry.kind, 'coloured');
      const themed = logOf(entry.kind, 'parchment');
      expect(themed.length, entry.kind).toBe(base.length);
      base.forEach((call: Call, i: number) => {
        if (isColour(call) && isInk(call[1])) {
          inks.add(String(themed[i][1]).toLowerCase());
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

  it('draws every non-INK fill and stroke, including the camp TRUNK stroke, as in the art in Parchment', () => {
    for (const entry of SYMBOL_CATALOG) {
      const base = logOf(entry.kind, 'coloured');
      const themed = logOf(entry.kind, 'parchment');
      base.forEach((call: Call, i: number) => {
        if (isColour(call) && !isInk(call[1])) expect(themed[i], `${entry.kind} call ${i}`).toEqual(call);
      });
    }
    const trunk = logOf('camp', 'parchment').filter((c: Call) => c[0] === 'set:strokeStyle').map((c: Call) => String(c[1]));
    expect(trunk).toContain('#6b4a2b');
  });

  it('draws every fill and stroke in Monochrome as a grey: INK as the Monochrome ink, the rest as luminance', () => {
    const ink = themeSymbolColor('monochrome', INK).toLowerCase();
    for (const entry of SYMBOL_CATALOG) {
      const base = logOf(entry.kind, 'coloured');
      const themed = logOf(entry.kind, 'monochrome');
      expect(themed.length, entry.kind).toBe(base.length);
      base.forEach((call: Call, i: number) => {
        if (!isColour(call)) return;
        const value = String(themed[i][1]).toLowerCase();
        const [r, g, b] = rgb(value);
        expect(r === g && g === b, `${entry.kind} call ${i}: ${value}`).toBe(true);
        const expected = isInk(call[1]) ? ink : greyscaleColor(String(call[1])).toLowerCase();
        expect(value, `${entry.kind} call ${i}`).toBe(expected);
      });
    }
  });

  it('keeps shapes, transforms, widths, joins, caps and skipped null fills and strokes in every theme', () => {
    for (const entry of SYMBOL_CATALOG) {
      const base = logOf(entry.kind, 'coloured');
      for (const theme of MAP_THEMES) {
        const themed = logOf(entry.kind, theme);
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
