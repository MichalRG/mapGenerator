import type { SymbolArt } from './symbol-art';
import { ArtVariants, isOneOf } from './attribute-art';
import { FRUIT_TREE_KIND_IDS } from './symbol-categories';

/**
 * The fruit of a fruit tree or orchard (spec-mapgen-symbol-attributes). Fruits differ in shape as well
 * as colour (pears, cherry pairs), so fruit-tree-art.ts prepares every fruit of each kind and the
 * catalogue art is the apple tree. Drawing swaps the art before any theme rule.
 */

export const TREE_FRUITS = ['apple', 'pear', 'citrus', 'lemon', 'cherry', 'plum'] as const;
export type TreeFruit = (typeof TREE_FRUITS)[number];
export const DEFAULT_TREE_FRUIT: TreeFruit = 'apple';

export const TREE_FRUIT_LABELS: Readonly<Record<TreeFruit, string>> = {
  apple: 'Apple',
  pear: 'Pear',
  citrus: 'Citrus',
  lemon: 'Lemon',
  cherry: 'Cherry',
  plum: 'Plum',
};

export function isTreeFruit(value: unknown): value is TreeFruit {
  return isOneOf(TREE_FRUITS, value);
}

export function isFruitTreeKind(kind: unknown): boolean {
  return isOneOf(FRUIT_TREE_KIND_IDS, kind);
}

const byFruit = new ArtVariants(TREE_FRUITS, DEFAULT_TREE_FRUIT);

/** Records the fruit variants of a fruit tree kind and returns its catalogue (apple) art. */
export function registerFruitArt(variants: Readonly<Record<TreeFruit, SymbolArt>>): SymbolArt {
  return byFruit.register(variants);
}

/** The art of the fruit (absent: apple); art that is no fruit tree catalogue art as is. */
export function fruitArt(art: SymbolArt, fruit: TreeFruit | undefined): SymbolArt {
  return byFruit.variant(art, fruit);
}
