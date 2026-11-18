import {
  CUSTOM_SYMBOL_KIND,
  copyPlacedSymbol,
  hitTestSymbol,
  isCustomSymbol,
  isSymbolKind,
  symbolEntry,
  type PlacedSymbol,
} from './symbols';

/**
 * A1 T4: the model of a custom (imported icon) symbol next to the built-ins. Custom symbols are built
 * through an unknown cast, because the `asset` field is new in this slice.
 */

const custom = (asset: unknown, x = 100, y = 100, scale = 1): PlacedSymbol =>
  ({ kind: CUSTOM_SYMBOL_KIND, asset, x, y, scale }) as unknown as PlacedSymbol;
const builtin = (x = 100, y = 100, scale = 1): PlacedSymbol => ({ kind: 'castle', x, y, scale });
const assetOf = (s: PlacedSymbol): unknown => (s as unknown as { asset?: unknown }).asset;

describe('custom symbols', () => {
  it('uses the kind "custom", which is not a built-in symbol kind', () => {
    expect(CUSTOM_SYMBOL_KIND).toBe('custom');
    expect(isSymbolKind('custom')).toBe(false);
    expect(symbolEntry('custom')).toBeUndefined();
  });

  it('recognises a custom symbol only by kind custom together with a string asset', () => {
    expect(isCustomSymbol(custom('icon-1'))).toBe(true);
    expect(isCustomSymbol(builtin())).toBe(false);
    expect(isCustomSymbol(custom(undefined))).toBe(false);
    expect(isCustomSymbol(custom(7))).toBe(false);
    expect(isCustomSymbol({ ...builtin(), asset: 'icon-1' } as unknown as PlacedSymbol)).toBe(false);
  });

  it('copies a built-in symbol to a fresh object with exactly kind, x, y and scale', () => {
    const original = { ...builtin(10, 20, 1.5), extra: 'runtime only' } as unknown as PlacedSymbol;
    const copy = copyPlacedSymbol(original);
    expect(copy).not.toBe(original);
    expect(Object.keys(copy).sort()).toEqual(['kind', 'scale', 'x', 'y']);
    expect(copy).toEqual(builtin(10, 20, 1.5));
  });

  it('copies a custom symbol to a fresh object that keeps the asset reference', () => {
    const original = custom('icon-3', 10, 20, 2);
    const copy = copyPlacedSymbol(original);
    expect(copy).not.toBe(original);
    expect(Object.keys(copy).sort()).toEqual(['asset', 'kind', 'scale', 'x', 'y']);
    expect(assetOf(copy)).toBe('icon-3');
    expect(copy).toEqual(original);
  });

  it('hit-tests a custom symbol in the same square as a built-in of its scale', () => {
    expect(isCustomSymbol(custom('icon-1'))).toBe(true);
    const symbols = [custom('icon-1', 100, 100, 2)];
    // SYMBOL_DESIGN_SIZE 64 times scale 2: half side 64.
    expect(hitTestSymbol(symbols, { x: 36, y: 100 })).toBe(0);
    expect(hitTestSymbol(symbols, { x: 164, y: 164 })).toBe(0);
    expect(hitTestSymbol(symbols, { x: 35, y: 100 })).toBe(-1);
    expect(hitTestSymbol(symbols, { x: 100, y: 165 })).toBe(-1);
  });

  it('lets the topmost symbol win between a built-in and a custom symbol', () => {
    expect(isCustomSymbol(custom('icon-1'))).toBe(true);
    const symbols = [builtin(100, 100, 1), custom('icon-1', 100, 100, 1)];
    expect(hitTestSymbol(symbols, { x: 100, y: 100 })).toBe(1);
    expect(hitTestSymbol([symbols[1], symbols[0]], { x: 100, y: 100 })).toBe(1);
  });
});
