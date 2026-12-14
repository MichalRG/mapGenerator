import type { Point } from './coordinates';
import type { MapProject } from './map-project';
import { parseNumericInput } from './numeric-input';
import { itemNotes, type PlaceNotes } from './place-notes';
import { SYMBOL_ART, type SymbolArt } from './symbol-art';
import { MARKER_KINDS, markerContainsPoint } from './settlement-markers';
import { RESOURCE_KINDS, RESOURCE_LABELS, resourceContainsPoint } from './resources';
import { CREST_CATALOG_LABELS, CREST_KINDS, crestContainsPoint } from './crests';
import { PICTOGRAM_MARKER_LABELS, pictogramMarkerContainsPoint } from './marker-art';
import {
  BEASTFOLK_KIND_IDS, FRUIT_TREE_KIND_IDS, MONOCHROME_SYMBOL_SOURCES, PEOPLE_KIND_IDS,
  PICTOGRAM_MARKER_KIND_IDS, TERRAIN_RELIEF_KIND_IDS, monochromeSymbolKind, type MonochromeSymbolKind,
} from './symbol-categories';
import { themeSymbolColor } from './themes';
import { PEOPLE_LABELS } from './people-art';
import { BEASTFOLK_LABELS } from './beastfolk-art';
import { FRUIT_TREE_LABELS } from './fruit-tree-art';
import { copySymbolAttributes, type SymbolAttributeFields } from './symbol-attributes';

/**
 * Placed map symbols and the built-in symbol catalog. Pure TypeScript: no DOM, Angular or Konva.
 */

/** Side of the square design box every symbol is drawn in, in map units at scale 1. */
export const SYMBOL_DESIGN_SIZE = 64;
export const MIN_SYMBOL_SCALE = 0.25;
export const MAX_SYMBOL_SCALE = 4;
export const DEFAULT_SYMBOL_SCALE = 1;
export const SYMBOL_SCALE_STEP = 0.05;
/** Most symbols one project may hold. */
export const MAX_SYMBOLS = 10000;

const SYMBOL_KINDS = [
  'mountain',
  'mountain-range',
  'conifer',
  'deciduous',
  'castle',
  'bastion',
  'tower',
  'city',
  'village',
  'camp',
  'ruins',
  'port',
  'temple',
  'cave',
  'ship',
  'bridge',
  'mountain-trio',
  'snowy-peak',
  'ice-mountains',
  'rock-mountains',
  'hill',
  'conifer-group',
  'deciduous-group',
  'dead-tree',
  'hamlet',
  'town',
  'sailing-ship',
  'pirate-ship',
  'big-fish',
  'whirlpool',
  'jungle-tree',
  'palm-tree',
  'bush',
  'desert-bush',
  'oasis',
  'fog',
  'cloud',
  ...MARKER_KINDS,
  'walled-town',
  'castle-town',
  'cathedral-city',
  'market-town',
  'manor',
  'harbour-town',
  'blended-peak',
  'blended-range',
  'foothills',
  'shaded-peak',
  'deer',
  'wolf',
  'brown-bear',
  'polar-bear',
  'camel',
  'beaver',
  'flying-dragon',
  'griffin',
  'eagle',
  'sea-serpent',
  'flat-conifer',
  'flat-conifer-group',
  'flat-deciduous',
  'flat-deciduous-group',
  'sketched-peak',
  'sketched-range',
  'sketched-ridge',
  'sea-snake',
  'horse',
  'horse-herd',
  'mine',
  'iso-hamlet',
  'iso-village',
  'iso-town',
  'iso-city',
  'iso-castle',
  'iso-port',
  'iso-deciduous',
  'iso-deciduous-group',
  'iso-conifer',
  'iso-conifer-group',
  'iso-peak',
  'iso-peak-outlined',
  'iso-snowy-peak',
  'iso-snowy-peak-outlined',
  'iso-range',
  'iso-range-outlined',
  'iso-hill',
  'iso-hill-outlined',
  'iso-foothills',
  'iso-foothills-outlined',
  'iso-snowy-hill',
  'iso-snowy-foothills',
  'iso-tower',
  'iso-bastion',
  'iso-ruins',
  'iso-temple',
  'iso-cave',
  'iso-cave-outlined',
  'iso-mine',
  'iso-mine-outlined',
  'iso-bridge',
  'iso-oasis',
  'iso-ship',
  'iso-sailing-ship',
  'iso-cloud',
  'storm-cloud',
  'tornado',
  'volcano',
  'sheep',
  'cow',
  'sea-waves',
  'crater',
  'stone-cottages',
  'round-walled-town',
  'stone-watchtower',
  ...TERRAIN_RELIEF_KIND_IDS,
  ...PICTOGRAM_MARKER_KIND_IDS,
  ...PEOPLE_KIND_IDS,
  ...BEASTFOLK_KIND_IDS,
  ...FRUIT_TREE_KIND_IDS,
  ...RESOURCE_KINDS,
  ...CREST_KINDS,
] as const;

export type BaseSymbolKind = (typeof SYMBOL_KINDS)[number];
export type SymbolKind = BaseSymbolKind | MonochromeSymbolKind;

export const DEFAULT_SYMBOL_KIND: SymbolKind = 'mountain';

/** The kind of a symbol that draws an imported icon (A1); never a built-in SymbolKind. */
export const CUSTOM_SYMBOL_KIND = 'custom';

/**
 * A symbol on the map. x and y are its centre in map units (origin top-left).
 * A built-in has {kind, x, y, scale}. A custom symbol (A1) has
 * {kind: 'custom', asset, x, y, scale}, where asset is the id of an icon in MapProject.assets.
 * Both may also carry optional plain-text place notes.
 * Read it through isCustomSymbol, never through the kind alone.
 * A custom symbol with crest: true is an imported crest (Crests layer). Crests (built-in crest kinds and
 * imported crests) may carry an opacity from 0.1 to 1 (crests.ts); absent means 1.
 * People kinds other than the siege engine may carry a skin tone (person-skin.ts); absent means 'medium'.
 * Beastfolk kinds may carry a species (beast-species.ts); absent means 'wolf'.
 * Roofed settlements may carry a roof colour, ships a sail colour and fruit trees a fruit; absent means
 * the default look (symbol-attributes.ts has every attribute).
 */
export interface PlacedSymbol extends PlaceNotes, SymbolAttributeFields {
  kind: SymbolKind | typeof CUSTOM_SYMBOL_KIND;
  asset?: string;
  x: number;
  y: number;
  scale: number;
  rotation?: number;
  mirror?: boolean;
  shade?: number;
  crest?: boolean;
  opacity?: number;
}

export function isSymbolShade(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= -1 && value <= 1;
}

export interface SymbolCatalogEntry {
  readonly kind: SymbolKind;
  readonly label: string;
  readonly art: SymbolArt;
}

const LABELS: Readonly<Record<BaseSymbolKind, string>> = {
  mountain: 'Mountain',
  'mountain-range': 'Mountain range',
  conifer: 'Conifer tree',
  deciduous: 'Deciduous tree',
  castle: 'Castle',
  bastion: 'Bastion',
  tower: 'Tower',
  city: 'City',
  village: 'Village',
  camp: 'Camp',
  ruins: 'Ancient ruins',
  port: 'Port',
  temple: 'Temple',
  cave: 'Cave entrance',
  ship: 'Ship',
  bridge: 'Bridge',
  'mountain-trio': 'Mountain trio',
  'snowy-peak': 'Snowy peak',
  'ice-mountains': 'Ice Mountains',
  'rock-mountains': 'Rock Mountains',
  hill: 'Hill',
  'conifer-group': 'Conifer group',
  'deciduous-group': 'Deciduous group',
  'dead-tree': 'Dead tree',
  hamlet: 'Hamlet',
  town: 'Town',
  'sailing-ship': 'Sailing ship',
  'pirate-ship': 'Pirate ship',
  'big-fish': 'Big fish',
  whirlpool: 'Whirlpool',
  'jungle-tree': 'Jungle tree',
  'palm-tree': 'Palm tree',
  bush: 'Bush',
  'desert-bush': 'Desert bush',
  oasis: 'Oasis',
  fog: 'Fog',
  cloud: 'Cloud',
  dot: 'Dot',
  'big-dot': 'Big dot',
  'ringed-dot': 'Ringed dot',
  'double-ring': 'Double ring',
  'star-circle': 'Star circle',
  'square-dot': 'Square dot',
  'walled-town': 'Walled town',
  'castle-town': 'Castle town',
  'cathedral-city': 'Cathedral city',
  'market-town': 'Market town',
  manor: 'Manor',
  'harbour-town': 'Harbour town',
  'blended-peak': 'Blended peak',
  'blended-range': 'Blended range',
  foothills: 'Foothills',
  'shaded-peak': 'Shaded peak',
  deer: 'Deer',
  wolf: 'Wolf',
  'brown-bear': 'Brown bear',
  'polar-bear': 'Polar bear',
  camel: 'Camel',
  beaver: 'Beaver',
  'flying-dragon': 'Flying dragon',
  griffin: 'Griffin',
  eagle: 'Eagle',
  'sea-serpent': 'Sea serpent',
  'flat-conifer': 'Flat conifer',
  'flat-conifer-group': 'Flat conifer group',
  'flat-deciduous': 'Flat deciduous tree',
  'flat-deciduous-group': 'Flat deciduous group',
  'sketched-peak': 'Sketched peak',
  'sketched-range': 'Sketched range',
  'sketched-ridge': 'Sketched ridge',
  'sea-snake': 'Sea snake',
  horse: 'Horse',
  'horse-herd': 'Wild horses',
  mine: 'Mine',
  'iso-hamlet': '3D hamlet',
  'iso-village': '3D village',
  'iso-town': '3D town',
  'iso-city': '3D city',
  'iso-castle': '3D castle',
  'iso-port': '3D port',
  'iso-deciduous': '3D deciduous tree',
  'iso-deciduous-group': '3D deciduous trees',
  'iso-conifer': '3D conifer',
  'iso-conifer-group': '3D conifers',
  'iso-peak': '3D peak',
  'iso-peak-outlined': '3D peak (outlined)',
  'iso-snowy-peak': '3D snowy peak',
  'iso-snowy-peak-outlined': '3D snowy peak (outlined)',
  'iso-range': '3D mountain range',
  'iso-range-outlined': '3D mountain range (outlined)',
  'iso-hill': '3D hill',
  'iso-hill-outlined': '3D hill (outlined)',
  'iso-foothills': '3D foothills',
  'iso-foothills-outlined': '3D foothills (outlined)',
  'iso-snowy-hill': '3D snowy hill',
  'iso-snowy-foothills': '3D snowy foothills',
  'iso-tower': '3D tower',
  'iso-bastion': '3D bastion',
  'iso-ruins': '3D ruins',
  'iso-temple': '3D temple',
  'iso-cave': '3D cave',
  'iso-cave-outlined': '3D cave (outlined)',
  'iso-mine': '3D mine',
  'iso-mine-outlined': '3D mine (outlined)',
  'iso-bridge': '3D bridge',
  'iso-oasis': '3D oasis',
  'iso-ship': '3D ship',
  'iso-sailing-ship': '3D sailing ship',
  'iso-cloud': '3D cloud',
  'storm-cloud': 'Storm cloud',
  tornado: 'Tornado',
  volcano: 'Volcano',
  sheep: 'Woolly sheep',
  cow: 'Cow',
  'sea-waves': 'Sea waves',
  crater: 'Crater',
  'stone-cottages': 'Stone cottages',
  'round-walled-town': 'Round walled town',
  'stone-watchtower': 'Stone watchtower',
  'hill-pair': 'Hill pair',
  'hill-range': 'Hill range',
  'desert-hill': 'Desert hill',
  dune: 'Dune',
  'dune-pair': 'Dune pair',
  'dune-field': 'Dune field',
  'mountain-hills': 'Mountains and hills',
  'mountain-dunes': 'Mountains and dunes',
  ...PICTOGRAM_MARKER_LABELS,
  ...PEOPLE_LABELS,
  ...BEASTFOLK_LABELS,
  ...FRUIT_TREE_LABELS,
  ...RESOURCE_LABELS,
  ...CREST_CATALOG_LABELS,
};

export const SYMBOL_CATALOG: readonly SymbolCatalogEntry[] = Object.freeze([
  ...SYMBOL_KINDS.map((kind) => Object.freeze({ kind, label: LABELS[kind], art: SYMBOL_ART[kind] })),
  ...MONOCHROME_SYMBOL_SOURCES.map((source) => Object.freeze({
    kind: monochromeSymbolKind(source),
    label: `${LABELS[source]} (black and white)`,
    art: SYMBOL_ART[source].map(({ tintInParchment: _tint, ...shape }) => ({
      ...shape,
      fill: shape.fill === null ? null : themeSymbolColor('monochrome', shape.fill),
      stroke: shape.stroke === null ? null : themeSymbolColor('monochrome', shape.stroke),
    })),
  })),
]);

// A Map, so lookups never reach Object.prototype names such as 'toString' or '__proto__'.
const BY_KIND: ReadonlyMap<string, SymbolCatalogEntry> = new Map(SYMBOL_CATALOG.map((e) => [e.kind, e]));

export function symbolEntry(kind: unknown): SymbolCatalogEntry | undefined {
  return typeof kind === 'string' ? BY_KIND.get(kind) : undefined;
}

export function isSymbolKind(value: unknown): value is SymbolKind {
  return symbolEntry(value) !== undefined;
}

/** A custom symbol: kind 'custom' together with a string asset id. */
export function isCustomSymbol(symbol: PlacedSymbol): boolean {
  return symbol.kind === CUSTOM_SYMBOL_KIND && typeof symbol.asset === 'string';
}

/** True when the symbol is a custom symbol that refers to the icon id. */
export function symbolUsesAsset(symbol: PlacedSymbol, id: string): boolean {
  return isCustomSymbol(symbol) && symbol.asset === id;
}

/** A fresh allow-listed copy, retaining absent and explicitly supplied optional fields. */
export function copyPlacedSymbol(s: PlacedSymbol): PlacedSymbol {
  const copy: PlacedSymbol = isCustomSymbol(s)
    ? { kind: CUSTOM_SYMBOL_KIND, asset: s.asset, x: s.x, y: s.y, scale: s.scale, ...itemNotes(s) }
    : { kind: s.kind, x: s.x, y: s.y, scale: s.scale, ...itemNotes(s) };
  if (s.rotation !== undefined) copy.rotation = s.rotation;
  if (s.mirror !== undefined) copy.mirror = s.mirror;
  if (s.shade !== undefined) copy.shade = s.shade;
  if (s.crest !== undefined && isCustomSymbol(s)) copy.crest = s.crest;
  if (s.opacity !== undefined) copy.opacity = s.opacity;
  copySymbolAttributes(s, copy);
  return copy;
}

export function symbolRotationRadians(symbol: PlacedSymbol): number {
  return ((symbol.rotation ?? 0) * Math.PI) / 180;
}

/**
 * Snaps a requested scale to SYMBOL_SCALE_STEP and clamps it to the scale range.
 * Blank, non-numeric or non-finite input keeps `previous`.
 */
export function normalizeSymbolScale(input: unknown, previous: number): number {
  const n = parseNumericInput(input);
  if (n === null) return previous;
  const snapped = Number((Math.round(n / SYMBOL_SCALE_STEP) * SYMBOL_SCALE_STEP).toFixed(2));
  return Math.min(MAX_SYMBOL_SCALE, Math.max(MIN_SYMBOL_SCALE, snapped));
}

export function compareSymbolDepth(a: PlacedSymbol, b: PlacedSymbol): number {
  return a.y - b.y || a.x - b.x;
}

/**
 * Depth-front hit's original index, or -1. Markers use painted footprints (pictograms their square), resources their round badge,
 * built-in crests their shield; other kinds use design boxes.
 */
export function hitTestSymbol(symbols: readonly PlacedSymbol[], point: Point): number {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return -1;
  let best = -1;
  for (let i = symbols.length - 1; i >= 0; i--) {
    const s = symbols[i];
    const half = (SYMBOL_DESIGN_SIZE / 2) * s.scale;
    const angle = symbolRotationRadians(s);
    const dx = point.x - s.x;
    const dy = point.y - s.y;
    const x = dx * Math.cos(angle) + dy * Math.sin(angle);
    const y = dy * Math.cos(angle) - dx * Math.sin(angle);
    const tolerance = Number.EPSILON * 8 * Math.max(1, Math.abs(point.x), Math.abs(point.y), Math.abs(s.x), Math.abs(s.y), half);
    const markerHit = markerContainsPoint(
      s.kind, (s.mirror ? -x : x) / s.scale, y / s.scale, tolerance / s.scale,
    ) ?? pictogramMarkerContainsPoint(s.kind, (s.mirror ? -x : x) / s.scale, y / s.scale, tolerance / s.scale)
      ?? resourceContainsPoint(s.kind, x / s.scale, y / s.scale, tolerance / s.scale)
      ?? crestContainsPoint(s.kind, (s.mirror ? -x : x) / s.scale, y / s.scale, tolerance / s.scale);
    if (markerHit ?? (Math.abs(x) <= half + tolerance && Math.abs(y) <= half + tolerance)) {
      if (best < 0 || compareSymbolDepth(s, symbols[best]) > 0) best = i;
    }
  }
  return best;
}

export function isInsideMap(project: Pick<MapProject, 'width' | 'height'>, p: Point): boolean {
  return (
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    p.x >= 0 &&
    p.x <= project.width &&
    p.y >= 0 &&
    p.y <= project.height
  );
}

export function clampToMap(project: Pick<MapProject, 'width' | 'height'>, p: Point): Point {
  return {
    x: Math.min(project.width, Math.max(0, p.x)),
    y: Math.min(project.height, Math.max(0, p.y)),
  };
}
