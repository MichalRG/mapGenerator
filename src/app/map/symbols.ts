import type { Point } from './coordinates';
import type { MapProject } from './map-project';
import { SYMBOL_ART, type SymbolArt } from './symbol-art';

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
] as const;

export type SymbolKind = (typeof SYMBOL_KINDS)[number];

export const DEFAULT_SYMBOL_KIND: SymbolKind = 'mountain';

/** A symbol on the map. x and y are its centre in map units (origin top-left). */
export interface PlacedSymbol {
  kind: SymbolKind;
  x: number;
  y: number;
  scale: number;
}

export interface SymbolCatalogEntry {
  readonly kind: SymbolKind;
  readonly label: string;
  readonly art: SymbolArt;
}

const LABELS: Readonly<Record<SymbolKind, string>> = {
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
};

export const SYMBOL_CATALOG: readonly SymbolCatalogEntry[] = Object.freeze(
  SYMBOL_KINDS.map((kind) => Object.freeze({ kind, label: LABELS[kind], art: SYMBOL_ART[kind] })),
);

// A Map, so lookups never reach Object.prototype names such as 'toString' or '__proto__'.
const BY_KIND: ReadonlyMap<string, SymbolCatalogEntry> = new Map(SYMBOL_CATALOG.map((e) => [e.kind, e]));

export function symbolEntry(kind: unknown): SymbolCatalogEntry | undefined {
  return typeof kind === 'string' ? BY_KIND.get(kind) : undefined;
}

export function isSymbolKind(value: unknown): value is SymbolKind {
  return symbolEntry(value) !== undefined;
}

/**
 * Snaps a requested scale to SYMBOL_SCALE_STEP and clamps it to the scale range.
 * Blank, non-numeric or non-finite input keeps `previous`.
 */
export function normalizeSymbolScale(input: unknown, previous: number): number {
  if (typeof input === 'string') {
    if (input.trim() === '') return previous;
  } else if (typeof input !== 'number') {
    return previous;
  }
  const n = Number(input);
  if (!Number.isFinite(n)) return previous;
  const snapped = Number((Math.round(n / SYMBOL_SCALE_STEP) * SYMBOL_SCALE_STEP).toFixed(2));
  return Math.min(MAX_SYMBOL_SCALE, Math.max(MIN_SYMBOL_SCALE, snapped));
}

/** Index of the topmost symbol whose design box contains the point (edges inclusive), or -1. */
export function hitTestSymbol(symbols: readonly PlacedSymbol[], point: Point): number {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return -1;
  for (let i = symbols.length - 1; i >= 0; i--) {
    const s = symbols[i];
    const half = (SYMBOL_DESIGN_SIZE / 2) * s.scale;
    if (point.x >= s.x - half && point.x <= s.x + half && point.y >= s.y - half && point.y <= s.y + half) {
      return i;
    }
  }
  return -1;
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
