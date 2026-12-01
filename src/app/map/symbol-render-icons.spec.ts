import {
  customSymbolBox,
  drawSymbol,
  drawSymbols,
  type SymbolContext,
  type SymbolIcon,
  type SymbolIconLookup,
} from './symbol-render';
import { CUSTOM_SYMBOL_KIND, SYMBOL_CATALOG, type PlacedSymbol } from './symbols';
import { MAP_THEMES, type MapTheme } from './themes';

/**
 * A1 T6 (AC16, AC17): drawing a custom symbol is one drawImage inside save and restore, fitted into
 * the SYMBOL_DESIGN_SIZE x scale square and never themed; built-in symbols keep their exact call
 * logs. The extended signatures are called through casts typed with the new exports.
 */

type CallRecord = [string, ...unknown[]];

interface Recording {
  ctx: SymbolContext;
  log: CallRecord[];
}

/** A fake 2D context that records every method call and every property write as 'set:<name>'. */
function recording(): Recording {
  const log: CallRecord[] = [];
  let state: Record<PropertyKey, unknown> = { globalAlpha: 1 };
  const stack: Record<PropertyKey, unknown>[] = [];
  const ctx = new Proxy({}, {
    get: (_target, key) => {
      if (key in state) return state[key];
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return (...axis: number[]) => {
        const stops: { offset: number; color: string }[] = [];
        const gradient = { axis, stops };
        Object.defineProperty(gradient, 'addColorStop', {
          value: (offset: number, color: string) => stops.push({ offset, color }),
        });
        log.push([String(key), ...axis]);
        return gradient;
      };
      return (...args: unknown[]) => {
        log.push([String(key), ...args]);
        if (key === 'save') stack.push({ ...state });
        if (key === 'restore') {
          if (!stack.length) throw new Error('Unbalanced restore');
          state = stack.pop()!;
        }
      };
    },
    set: (_target, key, value) => {
      log.push([`set:${String(key)}`, value]);
      state[key] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as SymbolContext, log };
}

type DrawSymbolWithIcons = (
  ctx: SymbolContext,
  symbol: PlacedSymbol,
  theme?: MapTheme,
  icons?: SymbolIconLookup | null,
) => void;
type DrawSymbolsWithIcons = (
  ctx: SymbolContext,
  symbols: readonly PlacedSymbol[],
  theme?: MapTheme,
  icons?: SymbolIconLookup | null,
) => void;
const drawOne = drawSymbol as unknown as DrawSymbolWithIcons;
const drawMany = drawSymbols as unknown as DrawSymbolsWithIcons;

const custom = (asset: string, x: number, y: number, scale: number): PlacedSymbol =>
  ({ kind: CUSTOM_SYMBOL_KIND, asset, x, y, scale }) as unknown as PlacedSymbol;
const builtin = (kind: PlacedSymbol['kind'], x = 50, y = 60, scale = 1.5): PlacedSymbol => ({ kind, x, y, scale });

const IMAGE = { tag: 'decoded image' } as unknown as CanvasImageSource;
const icon = (width: number, height: number, image: CanvasImageSource = IMAGE): SymbolIcon => ({
  image,
  width,
  height,
});
const lookupOf =
  (icons: Record<string, SymbolIcon | null | undefined>): SymbolIconLookup =>
  (id: string) =>
    Object.prototype.hasOwnProperty.call(icons, id) ? icons[id] : undefined;

describe('drawSymbol with a custom symbol', () => {
  it('draws one image inside save and restore, with no style or transform calls', () => {
    const { ctx, log } = recording();
    drawOne(ctx, custom('icon-1', 100, 100, 1), undefined, lookupOf({ 'icon-1': icon(32, 32) }));
    expect(log).toEqual([['save'], ['drawImage', IMAGE, 68, 68, 64, 64], ['restore']]);
  });

  it('fits a square icon into the design square times the scale, centred on x and y', () => {
    const { ctx, log } = recording();
    drawOne(ctx, custom('icon-1', 200, 150, 2), undefined, lookupOf({ 'icon-1': icon(10, 10) }));
    expect(log[1]).toEqual(['drawImage', IMAGE, 136, 86, 128, 128]);
  });

  it('keeps the aspect ratio of a wide and of a tall icon, centred in the square', () => {
    const wide = recording();
    drawOne(wide.ctx, custom('w', 100, 100, 1), undefined, lookupOf({ w: icon(32, 16) }));
    expect(wide.log[1]).toEqual(['drawImage', IMAGE, 68, 84, 64, 32]);
    const tall = recording();
    drawOne(tall.ctx, custom('t', 100, 100, 1), undefined, lookupOf({ t: icon(16, 32) }));
    expect(tall.log[1]).toEqual(['drawImage', IMAGE, 84, 68, 32, 64]);
    const small = recording();
    drawOne(small.ctx, custom('w', 100, 100, 0.5), undefined, lookupOf({ w: icon(32, 16) }));
    expect(small.log[1]).toEqual(['drawImage', IMAGE, 84, 92, 32, 16]);
  });

  it('counts an icon without a positive, finite width or height as square', () => {
    for (const [width, height] of [
      [0, 0],
      [0, 20],
      [20, 0],
      [-5, 10],
      [Number.NaN, 10],
      [10, Number.POSITIVE_INFINITY],
    ]) {
      const { ctx, log } = recording();
      drawOne(ctx, custom('a', 100, 100, 1), undefined, lookupOf({ a: icon(width, height) }));
      expect(log[1], `${width} x ${height}`).toEqual(['drawImage', IMAGE, 68, 68, 64, 64]);
    }
  });

  it('exposes the same box through customSymbolBox', () => {
    expect(customSymbolBox(custom('w', 100, 100, 1), icon(32, 16))).toEqual({ x: 68, y: 84, width: 64, height: 32 });
    expect(customSymbolBox(custom('s', 10, 20, 2), icon(0, 0))).toEqual({ x: -54, y: -44, width: 128, height: 128 });
  });

  it('throws an error that names the icon, before touching the context, when no lookup is given', () => {
    const { ctx, log } = recording();
    expect(() => drawOne(ctx, custom('icon-7', 10, 10, 1))).toThrow(/icon-7/);
    expect(() => drawOne(ctx, custom('icon-7', 10, 10, 1), undefined, null)).toThrow(/icon-7/);
    expect(log).toEqual([]);
  });

  it('throws before touching the context when the lookup has no image for the icon', () => {
    const { ctx, log } = recording();
    for (const result of [null, undefined]) {
      expect(() => drawOne(ctx, custom('icon-7', 10, 10, 1), undefined, lookupOf({ 'icon-7': result }))).toThrow(
        /icon-7/,
      );
    }
    expect(() => drawOne(ctx, custom('icon-7', 10, 10, 1), undefined, lookupOf({ other: icon(8, 8) }))).toThrow();
    expect(log).toEqual([]);
  });

  it('draws the same call log in every theme and never sets a colour', () => {
    const logs = MAP_THEMES.map((theme) => {
      const { ctx, log } = recording();
      drawOne(ctx, custom('icon-1', 100, 100, 1), theme, lookupOf({ 'icon-1': icon(20, 10) }));
      return log;
    });
    expect(MAP_THEMES.length).toBeGreaterThan(1);
    for (const log of logs) {
      expect(log).toEqual(logs[0]);
      expect(log.some((c) => c[0] === 'set:fillStyle' || c[0] === 'set:strokeStyle')).toBe(false);
      expect(log.filter((c) => c[0] === 'drawImage').length).toBe(1);
    }
  });

  it('still throws "unknown symbol kind" for kind custom without an asset and for other unknown kinds', () => {
    const { ctx, log } = recording();
    const lookup = lookupOf({ 'icon-1': icon(8, 8) });
    const noAsset = { kind: CUSTOM_SYMBOL_KIND, x: 1, y: 2, scale: 1 } as unknown as PlacedSymbol;
    const numeric = { kind: CUSTOM_SYMBOL_KIND, asset: 5, x: 1, y: 2, scale: 1 } as unknown as PlacedSymbol;
    const dragon = { kind: 'dragon', x: 1, y: 2, scale: 1 } as unknown as PlacedSymbol;
    for (const symbol of [noAsset, numeric, dragon]) {
      expect(() => drawOne(ctx, symbol, undefined, lookup)).toThrow('unknown symbol kind');
    }
    expect(log).toEqual([]);
  });
});

describe('drawSymbol and drawSymbols with built-in symbols', () => {
  it('make exactly the same calls with or without a lookup', () => {
    const lookup = lookupOf({ 'icon-1': icon(8, 8) });
    for (const entry of SYMBOL_CATALOG) {
      for (const theme of MAP_THEMES) {
        const base = recording();
        drawSymbol(base.ctx, builtin(entry.kind), theme);
        const withLookup = recording();
        drawOne(withLookup.ctx, builtin(entry.kind), theme, lookup);
        expect(base.log.length, entry.kind).toBeGreaterThan(0);
        expect(withLookup.log, `${entry.kind} in ${theme}`).toEqual(base.log);
        expect(withLookup.log.some((c) => c[0] === 'drawImage')).toBe(false);
      }
    }
  });

  it('O1 draws complete mixed symbol blocks in increasing stored y', () => {
    const symbols = [builtin('castle'), custom('icon-1', 100, 100, 1), builtin('tower', 5, 6, 1)];
    const { ctx, log } = recording();
    drawMany(ctx, symbols, undefined, lookupOf({ 'icon-1': icon(32, 32) }));

    const expected = recording();
    drawSymbol(expected.ctx, symbols[2]);
    drawSymbol(expected.ctx, symbols[0]);
    expected.log.push(['save'], ['drawImage', IMAGE, 68, 68, 64, 64], ['restore']);
    expect(log).toEqual(expected.log);
  });

  it('draws built-in symbols without a lookup exactly as before', () => {
    const symbols = [builtin('castle'), builtin('ship', 10, 10, 0.75)];
    const a = recording();
    drawSymbols(a.ctx, symbols);
    const b = recording();
    drawMany(b.ctx, symbols);
    expect(b.log).toEqual(a.log);
  });
});
