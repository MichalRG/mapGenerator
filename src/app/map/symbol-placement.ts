import type { Prng } from './prng';
import { SYMBOL_CATEGORIES, type SymbolCategory } from './symbol-categories';
import {
  copyPlacedSymbol,
  isCustomSymbol,
  MAX_SYMBOL_SCALE,
  MIN_SYMBOL_SCALE,
  type PlacedSymbol,
} from './symbols';

export function randomisePlacedSymbol(
  base: PlacedSymbol,
  varyVariant: boolean,
  next: Prng['next'],
): PlacedSymbol {
  const symbol = copyPlacedSymbol(base);
  symbol.scale = Math.min(
    MAX_SYMBOL_SCALE,
    Math.max(MIN_SYMBOL_SCALE, base.scale * (0.85 + next() * 0.3)),
  );
  const rotation = -8 + next() * 16;
  const mirror = next() < 0.5;
  delete symbol.rotation;
  delete symbol.mirror;
  if (rotation !== 0) symbol.rotation = rotation;
  if (mirror) symbol.mirror = true;
  if (varyVariant && !isCustomSymbol(base)) {
    const category = SYMBOL_CATEGORIES.find((entry: SymbolCategory) =>
      entry.kinds.some((kind) => kind === base.kind),
    );
    if (category)
      symbol.kind = category.kinds[Math.floor(next() * category.kinds.length)];
  }
  return symbol;
}
