import type { SymbolArt } from './symbol-art';
import { INK } from './symbol-art';
import type { SymbolCategoryId } from './symbol-categories';
import { PERSON_SKINS, PERSON_SKIN_COLORS, PERSON_SKIN_LABELS, DEFAULT_PERSON_SKIN, isPersonKind, skinnedArt, type PersonSkin } from './person-skin';
import { BEAST_SPECIES, BEAST_SPECIES_LABELS, DEFAULT_BEAST_SPECIES, isBeastKind, speciesArt, type BeastSpecies } from './beast-species';
import { beastSwatchArt } from './beastfolk-art';
import { DEFAULT_SETTLEMENT_ROOF, SETTLEMENT_ROOFS, SETTLEMENT_ROOF_LABELS, isRoofedKind, roofArt, settlementRoofColour, type SettlementRoof } from './settlement-roof';
import { CLASSIC_SAIL, DEFAULT_SHIP_SAIL, SAIL_STRIPE, SHIP_SAILS, SHIP_SAIL_LABELS, isSailedKind, sailArt, shipSailColour, type ShipSail } from './ship-sail';
import { DEFAULT_TREE_FRUIT, TREE_FRUITS, TREE_FRUIT_LABELS, fruitArt, isFruitTreeKind, type TreeFruit } from './tree-fruit';
import { fruitSwatchArt } from './fruit-tree-art';
import { isOneOf } from './attribute-art';

/**
 * The per-item symbol attributes (spec-mapgen-symbol-attributes): skin tone, species, roof colour, sail
 * colour and fruit. One mechanism serves all of them: the placed symbol field, the file validation and
 * writing (only when not the default), placement (also by scatter), Select symbol editing as one undo
 * step, the Properties row and the art drawn before any theme rule, so every output agrees.
 */

export interface SymbolAttributeValues {
  skin: PersonSkin;
  species: BeastSpecies;
  roof: SettlementRoof;
  sail: ShipSail;
  fruit: TreeFruit;
}
export type SymbolAttributeKey = keyof SymbolAttributeValues;

export interface SymbolAttribute<K extends SymbolAttributeKey = SymbolAttributeKey> {
  readonly key: K;
  /** The Properties row's legend. */
  readonly label: string;
  /** The kinds that may carry it, for the file error "valid only on …". */
  readonly holder: string;
  readonly values: readonly SymbolAttributeValues[K][];
  readonly defaultValue: SymbolAttributeValues[K];
  readonly valueLabels: Readonly<Record<SymbolAttributeValues[K], string>>;
  /** The picker category whose open palette shows the row in Place symbol. */
  readonly category: SymbolCategoryId;
  /** Whether the row also needs a chosen kind that carries it (else the open category is enough). */
  readonly needsKind: boolean;
  supports(kind: unknown): boolean;
  /** The art of a kind drawn with the value (absent: the default); art it does not change as is. */
  art(art: SymbolArt, value: SymbolAttributeValues[K] | undefined, kind: string): SymbolArt;
  /** A swatch: a CSS background, or art in a 16 x 16 box. */
  swatch(value: SymbolAttributeValues[K]): { readonly background: string } | { readonly art: SymbolArt };
}

const skin: SymbolAttribute<'skin'> = {
  key: 'skin', label: 'Skin tone', holder: 'a person', values: PERSON_SKINS, defaultValue: DEFAULT_PERSON_SKIN, valueLabels: PERSON_SKIN_LABELS,
  category: 'people', needsKind: true, supports: isPersonKind,
  // The placeholder is painted on every art that has it, also in the default tone.
  art: (art, value) => skinnedArt(art, value),
  swatch: (value) => ({ background: PERSON_SKIN_COLORS[value] }),
};

const species: SymbolAttribute<'species'> = {
  key: 'species', label: 'Species', holder: 'a beast', values: BEAST_SPECIES, defaultValue: DEFAULT_BEAST_SPECIES, valueLabels: BEAST_SPECIES_LABELS,
  category: 'beastfolk', needsKind: true, supports: isBeastKind,
  art: (art, value) => speciesArt(art, value),
  swatch: (value) => ({ art: beastSwatchArt(INK, value) }),
};

const roof: SymbolAttribute<'roof'> = {
  key: 'roof', label: 'Roof colour', holder: 'a settlement with roofs', values: SETTLEMENT_ROOFS, defaultValue: DEFAULT_SETTLEMENT_ROOF,
  valueLabels: SETTLEMENT_ROOF_LABELS, category: 'settlements', needsKind: false, supports: isRoofedKind,
  art: roofArt,
  swatch: (value) => ({
    background: value === 'default' ? `linear-gradient(135deg, ${settlementRoofColour('red')} 50%, ${settlementRoofColour('slate')} 50%)` : settlementRoofColour(value),
  }),
};

const sail: SymbolAttribute<'sail'> = {
  key: 'sail', label: 'Sail colour', holder: 'a ship', values: SHIP_SAILS, defaultValue: DEFAULT_SHIP_SAIL, valueLabels: SHIP_SAIL_LABELS,
  category: 'sea', needsKind: false, supports: isSailedKind,
  art: sailArt,
  swatch: (value) => ({
    background: value === 'striped' ? `repeating-linear-gradient(90deg, ${SAIL_STRIPE} 0 3px, ${CLASSIC_SAIL} 3px 6px)` : shipSailColour(value),
  }),
};

const fruit: SymbolAttribute<'fruit'> = {
  key: 'fruit', label: 'Fruit', holder: 'a fruit tree', values: TREE_FRUITS, defaultValue: DEFAULT_TREE_FRUIT, valueLabels: TREE_FRUIT_LABELS,
  category: 'trees', needsKind: true, supports: isFruitTreeKind,
  art: (art, value) => fruitArt(art, value),
  swatch: (value) => ({ art: fruitSwatchArt(INK, value) }),
};

/** Every attribute, in Properties panel and file validation order. */
export const SYMBOL_ATTRIBUTES: readonly SymbolAttribute[] = [skin, species, roof, sail, fruit] as readonly SymbolAttribute[];

export const SYMBOL_ATTRIBUTE_KEYS: readonly SymbolAttributeKey[] = SYMBOL_ATTRIBUTES.map((attribute) => attribute.key);

export function symbolAttribute<K extends SymbolAttributeKey>(key: K): SymbolAttribute<K> {
  return SYMBOL_ATTRIBUTES.find((attribute) => attribute.key === key) as unknown as SymbolAttribute<K>;
}

export function isSymbolAttributeKey(key: unknown): key is SymbolAttributeKey {
  return isOneOf(SYMBOL_ATTRIBUTE_KEYS, key);
}

export function isSymbolAttributeValue<K extends SymbolAttributeKey>(key: K, value: unknown): value is SymbolAttributeValues[K] {
  return isOneOf(symbolAttribute(key).values as readonly string[], value);
}

export const DEFAULT_SYMBOL_ATTRIBUTES: Readonly<SymbolAttributeValues> = Object.fromEntries(
  SYMBOL_ATTRIBUTES.map((attribute) => [attribute.key, attribute.defaultValue]),
) as unknown as SymbolAttributeValues;

/** The attributes as placed-symbol fields. */
export type SymbolAttributeFields = { [K in SymbolAttributeKey]?: SymbolAttributeValues[K] };

/** The art of a kind with the item's attributes applied, before any theme rule. */
export function attributedArt(art: SymbolArt, kind: string, fields: Readonly<SymbolAttributeFields>): SymbolArt {
  let result = art;
  for (const attribute of SYMBOL_ATTRIBUTES) result = attribute.art(result, fields[attribute.key] as never, kind);
  return result;
}

/**
 * Sets the attribute fields of a symbol of `kind`: each chosen value goes on a kind that carries it,
 * unless it is the default; a field the kind cannot carry is removed.
 */
export function applySymbolAttributes(symbol: SymbolAttributeFields & { kind: string }, chosen?: Readonly<Partial<SymbolAttributeValues>>): void {
  const fields = symbol as Record<string, unknown>;
  for (const attribute of SYMBOL_ATTRIBUTES) {
    const value = chosen?.[attribute.key];
    if (value !== undefined) {
      delete fields[attribute.key];
      if (value !== attribute.defaultValue && attribute.supports(symbol.kind)) fields[attribute.key] = value;
    } else if (fields[attribute.key] !== undefined && !attribute.supports(symbol.kind)) delete fields[attribute.key];
  }
}

/** Sets (or, for undefined, removes) one attribute field; the caller has validated the value. */
export function setSymbolAttributeField(symbol: SymbolAttributeFields, key: SymbolAttributeKey, value: string | undefined): void {
  const fields = symbol as Record<string, unknown>;
  if (value === undefined) delete fields[key];
  else fields[key] = value;
}

/** Copies the attribute fields `from` has and its kind carries. */
export function copySymbolAttributes(from: Readonly<SymbolAttributeFields & { kind: string }>, to: SymbolAttributeFields): void {
  for (const attribute of SYMBOL_ATTRIBUTES) {
    const value = from[attribute.key];
    if (value !== undefined && attribute.supports(from.kind)) (to as Record<string, unknown>)[attribute.key] = value;
  }
}
