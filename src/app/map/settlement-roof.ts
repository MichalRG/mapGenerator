import type { SymbolArt } from './symbol-art';
import { DerivedArtCache, isOneOf, recolouredArt, toneMap, type Hsl } from './attribute-art';
import { ISO_ROOF, ISO_SLATE } from './iso-symbol-art';

/**
 * The roof colour of a settlement (spec-mapgen-symbol-attributes). Absent ('default') keeps the mixed
 * red and blue roofs; any other value recolours every roof colour of the symbol to that hue, each roof
 * colour keeping its lightness relative to the classic red roof, so lit and shaded planes stay apart.
 * Drawing applies it before any theme rule, so every output shares one mapping.
 */

export const SETTLEMENT_ROOFS = ['default', 'red', 'blue', 'slate', 'green', 'brown', 'ochre', 'purple', 'black'] as const;
export type SettlementRoof = (typeof SETTLEMENT_ROOFS)[number];
export const DEFAULT_SETTLEMENT_ROOF: SettlementRoof = 'default';

export const SETTLEMENT_ROOF_LABELS: Readonly<Record<SettlementRoof, string>> = {
  default: 'Mixed (default)',
  red: 'Red',
  blue: 'Blue',
  slate: 'Slate',
  green: 'Green',
  brown: 'Brown',
  ochre: 'Ochre',
  purple: 'Purple',
  black: 'Black',
};

/** The settlements with roofs: every Settlements kind but the camp's tents. */
export const ROOFED_SETTLEMENT_KINDS = [
  'city', 'village', 'port', 'hamlet', 'town', 'walled-town', 'castle-town', 'cathedral-city', 'market-town', 'manor', 'harbour-town',
  'iso-hamlet', 'iso-village', 'iso-town', 'iso-city', 'iso-castle', 'iso-port',
] as const;

export function isSettlementRoof(value: unknown): value is SettlementRoof {
  return isOneOf(SETTLEMENT_ROOFS, value);
}

export function isRoofedKind(kind: unknown): boolean {
  return isOneOf(ROOFED_SETTLEMENT_KINDS, kind);
}

/** The classic tile and thatch roofs (symbol-art.ts ROOF and THATCH). */
export const CLASSIC_ROOF = '#a5503a';
const CLASSIC_THATCH = '#8a6a3e';
const ROOF_COLOURS = [
  CLASSIC_ROOF, CLASSIC_THATCH,
  ...new Set([ISO_ROOF, ISO_SLATE].flatMap((tone) => [tone.top, tone.lit, tone.shade, tone.core])),
];
// The lightness of CLASSIC_ROOF: a roof colour this light becomes the chosen colour itself.
const REFERENCE = 0.437;

const ROOF_HUES: Readonly<Record<Exclude<SettlementRoof, 'default'>, Hsl>> = {
  red: { h: 4, s: 0.62, l: 0.42 },
  blue: { h: 214, s: 0.5, l: 0.42 },
  slate: { h: 212, s: 0.16, l: 0.42 },
  green: { h: 105, s: 0.36, l: 0.37 },
  brown: { h: 25, s: 0.42, l: 0.3 },
  ochre: { h: 40, s: 0.62, l: 0.5 },
  purple: { h: 282, s: 0.3, l: 0.38 },
  black: { h: 220, s: 0.1, l: 0.17 },
};

const roofMaps = new Map(Object.entries(ROOF_HUES).map(([roof, hue]) => [roof, toneMap(ROOF_COLOURS, hue, REFERENCE)]));

/** The colour a classic roof is drawn in, for the Roof colour swatches. */
export function settlementRoofColour(roof: Exclude<SettlementRoof, 'default'>): string {
  return roofMaps.get(roof)!.get(CLASSIC_ROOF)!;
}

// A settlement whose default art draws no roof surface (the port's warehouse) has a roofed art for the colours.
const roofedArts = new WeakMap<SymbolArt, SymbolArt>();

/** Records the art drawn for a chosen roof colour; returns the default art. */
export function withRoofedArt(art: SymbolArt, roofed: SymbolArt): SymbolArt {
  roofedArts.set(art, roofed);
  return art;
}

const roofed = new DerivedArtCache<SettlementRoof>();

/** The art with its roofs in the colour (absent or default: as drawn); kinds without roofs as is. */
export function roofArt(art: SymbolArt, roof: SettlementRoof | undefined, kind: string): SymbolArt {
  if (!isRoofedKind(kind) || !isSettlementRoof(roof) || roof === DEFAULT_SETTLEMENT_ROOF) return art;
  return roofed.get(art, roof, () => recolouredArt(roofedArts.get(art) ?? art, roofMaps.get(roof)!));
}
