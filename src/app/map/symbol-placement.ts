import type { Prng } from './prng';
import { SYMBOL_CATEGORIES, type SymbolCategory } from './symbol-categories';
import {
  copyPlacedSymbol,
  isCustomSymbol,
  MAX_SYMBOL_SCALE,
  MIN_SYMBOL_SCALE,
  type PlacedSymbol,
} from './symbols';
import { DEFAULT_PERSON_SKIN, isPersonKind, type PersonSkin } from './person-skin';
import { DEFAULT_BEAST_SPECIES, isBeastKind, type BeastSpecies } from './beast-species';

export interface SymbolRandomisation {
  size: boolean;
  rotation: boolean;
  mirror: boolean;
  variant: boolean;
}

export type SymbolPlacementShade =
  | { mode: 'fixed'; value: number }
  | { mode: 'random'; darkest: number; lightest: number };

export function randomisePlacedSymbol(
  base: PlacedSymbol,
  options: Readonly<SymbolRandomisation>,
  next: Prng['next'],
  shade?: Readonly<SymbolPlacementShade>,
  skin?: PersonSkin,
  species?: BeastSpecies,
): PlacedSymbol {
  const symbol = copyPlacedSymbol(base);
  if (options.size) {
    symbol.scale = Math.min(
      MAX_SYMBOL_SCALE,
      Math.max(MIN_SYMBOL_SCALE, base.scale * (0.85 + next() * 0.3)),
    );
  }
  if (options.rotation) {
    const rotation = -8 + next() * 16;
    delete symbol.rotation;
    if (rotation !== 0) symbol.rotation = rotation;
  }
  if (options.mirror) {
    const mirror = next() < 0.5;
    delete symbol.mirror;
    if (mirror) symbol.mirror = true;
  }
  if (options.variant && !isCustomSymbol(base)) {
    const category = SYMBOL_CATEGORIES.find((entry: SymbolCategory) =>
      entry.kinds.some((kind) => kind === base.kind),
    );
    if (category)
      symbol.kind = category.kinds[Math.floor(next() * category.kinds.length)];
  }
  // A skin tone belongs to people only, also when Random variant picks the siege engine; no draw is used.
  if (skin !== undefined) {
    delete symbol.skin;
    if (skin !== DEFAULT_PERSON_SKIN && isPersonKind(symbol.kind)) symbol.skin = skin;
  } else if (symbol.skin !== undefined && !isPersonKind(symbol.kind)) delete symbol.skin;
  // Likewise a species belongs to beasts only; no draw is used.
  if (species !== undefined) {
    delete symbol.species;
    if (species !== DEFAULT_BEAST_SPECIES && isBeastKind(symbol.kind)) symbol.species = species;
  } else if (symbol.species !== undefined && !isBeastKind(symbol.kind)) delete symbol.species;
  if (shade) {
    const value = shade.mode === 'fixed'
      ? shade.value
      : shade.darkest + next() * (shade.lightest - shade.darkest);
    delete symbol.shade;
    if (value !== 0) symbol.shade = value;
  }
  return symbol;
}
