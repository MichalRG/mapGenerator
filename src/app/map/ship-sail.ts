import type { SymbolArt, SymbolShape } from './symbol-art';
import { DerivedArtCache, isOneOf, recolouredArt, relativeTone, shapesExtent, stripedArt, toneMap, type Hsl } from './attribute-art';
import { SAIL, SAIL_SHADE } from './iso-symbol-art';

/**
 * The sail colour of a ship (spec-mapgen-symbol-attributes): the ship and sailing ship, classic and 3D;
 * boats drawn inside port settlements keep white sails. Every sail colour of the art keeps its lightness
 * relative to the white sail, so the 3D sails keep their highlights and folds; 'striped' lays red and
 * white vertical stripes over the white sails. Drawing applies it before any theme rule.
 */

export const SHIP_SAILS = ['white', 'cream', 'red', 'black', 'blue', 'green', 'striped'] as const;
export type ShipSail = (typeof SHIP_SAILS)[number];
export const DEFAULT_SHIP_SAIL: ShipSail = 'white';

export const SHIP_SAIL_LABELS: Readonly<Record<ShipSail, string>> = {
  white: 'White',
  cream: 'Cream',
  red: 'Red',
  black: 'Black',
  blue: 'Blue',
  green: 'Green',
  striped: 'Striped',
};

export const SAILED_SHIP_KINDS = ['ship', 'sailing-ship', 'iso-ship', 'iso-sailing-ship'] as const;

export function isShipSail(value: unknown): value is ShipSail {
  return isOneOf(SHIP_SAILS, value);
}

export function isSailedKind(kind: unknown): boolean {
  return isOneOf(SAILED_SHIP_KINDS, kind);
}

/** The classic sail (symbol-art.ts SAIL). */
export const CLASSIC_SAIL = '#efe6d0';
// The 3D sails' cloth, folds and highlight (iso-symbol-art.ts, iso-sea-art.ts).
const SAIL_COLOURS = [CLASSIC_SAIL, SAIL, SAIL_SHADE, '#fffaf0', '#b4a481'];
// The lightness of CLASSIC_SAIL: a sail colour this light becomes the chosen colour itself.
const REFERENCE = 0.876;

const SAIL_HUES: Readonly<Record<Exclude<ShipSail, 'white' | 'striped'>, Hsl>> = {
  cream: { h: 42, s: 0.62, l: 0.78 },
  red: { h: 4, s: 0.6, l: 0.45 },
  black: { h: 220, s: 0.08, l: 0.17 },
  blue: { h: 214, s: 0.48, l: 0.45 },
  green: { h: 112, s: 0.32, l: 0.4 },
};

const sailMaps = new Map(Object.entries(SAIL_HUES).map(([sail, hue]) => [sail, toneMap(SAIL_COLOURS, hue, REFERENCE)]));
const STRIPE = SAIL_HUES.red;

/** The colour a classic sail is drawn in, for the Sail colour swatches. */
export function shipSailColour(sail: Exclude<ShipSail, 'striped'>): string {
  return sail === 'white' ? CLASSIC_SAIL : sailMaps.get(sail)!.get(CLASSIC_SAIL)!;
}

/** The red of the stripes on a white classic sail. */
export const SAIL_STRIPE = relativeTone(CLASSIC_SAIL, STRIPE, REFERENCE);

const isSail = (shape: SymbolShape): boolean => shape.fill !== null && SAIL_COLOURS.includes(shape.fill);

function striped(art: SymbolArt): SymbolArt {
  const sails = shapesExtent(art, (shape) => isSail(shape) && shape.stroke !== null);
  if (!sails) return art;
  // About seven stripes across the widest outlined sail.
  const widest = Math.max(...art.filter((shape) => isSail(shape) && shape.stroke !== null)
    .map((shape) => shapesExtent([shape], () => true)!.width));
  const width = Math.max(1, Math.round((widest / 7) * 10) / 10);
  return stripedArt(art, isSail, (fill) => relativeTone(fill, STRIPE, REFERENCE), sails.x + width, width);
}

const sailed = new DerivedArtCache<ShipSail>();

/** The art with its sails in the colour (absent or white: as drawn); kinds without sails as is. */
export function sailArt(art: SymbolArt, sail: ShipSail | undefined, kind: string): SymbolArt {
  if (!isSailedKind(kind) || !isShipSail(sail) || sail === DEFAULT_SHIP_SAIL) return art;
  return sailed.get(art, sail, () => sail === 'striped' ? striped(art) : recolouredArt(art, sailMaps.get(sail)!));
}
