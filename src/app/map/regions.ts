import type { Point } from './coordinates';
import { itemNotes, type PlaceNotes } from './place-notes';

export interface RegionStyle {
  kind: RegionKind;
  color: RegionColor;
  borderStyle: RegionBorderStyle;
  borderColor?: string;
  fillColor?: string;
  borderWidth?: number;
  fillOpacity?: number;
}

export interface PlacedRegion extends RegionStyle, PlaceNotes {
  points: Point[];
  ringStarts?: number[];
}

export const REGION_KINDS = ['kingdom', 'province', 'region'] as const;
export type RegionKind = (typeof REGION_KINDS)[number];
export const REGION_COLORS = ['violet', 'berry', 'rose', 'copper', 'gold', 'indigo', 'petrol', 'slate'] as const;
export type RegionColor = (typeof REGION_COLORS)[number];
export const REGION_BORDER_STYLES = ['solid', 'dashed', 'dotted', 'dash-dot', 'none'] as const;
export type RegionBorderStyle = (typeof REGION_BORDER_STYLES)[number];
export const MAX_REGIONS = 500;
export const MIN_REGION_POINTS = 3;
export const MAX_REGION_POINTS = 500;
export const DEFAULT_REGION_KIND: RegionKind = 'region';
export const DEFAULT_REGION_COLOR: RegionColor = 'violet';
export const DEFAULT_REGION_BORDER_WIDTH = 2;
export const MIN_REGION_BORDER_WIDTH = 1;
export const MAX_REGION_BORDER_WIDTH = 32;
export const DEFAULT_REGION_FILL_OPACITY = 20;
export const MIN_REGION_FILL_OPACITY = 0;
export const MAX_REGION_FILL_OPACITY = 100;
export const REGION_KIND_CATALOG = REGION_KINDS.map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) }));
export const REGION_COLOR_CATALOG: readonly { id: RegionColor; label: string; fill: string }[] = [
  { id: 'violet', label: 'Violet', fill: '#602D80' },
  { id: 'berry', label: 'Berry', fill: '#873065' },
  { id: 'rose', label: 'Rose', fill: '#B54058' },
  { id: 'copper', label: 'Copper', fill: '#C4613A' },
  { id: 'gold', label: 'Gold', fill: '#D19E35' },
  { id: 'indigo', label: 'Indigo', fill: '#375796' },
  { id: 'petrol', label: 'Petrol', fill: '#287C83' },
  { id: 'slate', label: 'Slate', fill: '#5B6375' },
];

export function isRegionKind(value: unknown): value is RegionKind {
  return REGION_KINDS.some((id) => id === value);
}

export function isRegionColor(value: unknown): value is RegionColor {
  return REGION_COLORS.some((id) => id === value);
}

export function isRegionBorderStyle(value: unknown): value is RegionBorderStyle {
  return REGION_BORDER_STYLES.some((id) => id === value);
}

export function defaultRegionBorder(kind: RegionKind): RegionBorderStyle {
  return kind === 'region' ? 'solid' : 'dashed';
}

export function regionPaletteColor(color: RegionColor): string {
  const entry = REGION_COLOR_CATALOG.find((entry) => entry.id === color);
  if (!entry) throw new TypeError('Unknown region colour');
  return entry.fill;
}

export function isRegionCustomColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

export function isRegionBorderWidth(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) &&
    value >= MIN_REGION_BORDER_WIDTH && value <= MAX_REGION_BORDER_WIDTH;
}

export function isRegionFillOpacity(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) &&
    value >= MIN_REGION_FILL_OPACITY && value <= MAX_REGION_FILL_OPACITY;
}

export function copyPlacedRegion(region: PlacedRegion): PlacedRegion {
  return {
    kind: region.kind, color: region.color, borderStyle: region.borderStyle,
    points: region.points.map(({ x, y }) => ({ x, y })), ...itemNotes(region),
    ...(region.ringStarts ? { ringStarts: [...region.ringStarts] } : {}),
    ...(region.borderColor !== undefined ? { borderColor: region.borderColor } : {}),
    ...(region.fillColor !== undefined ? { fillColor: region.fillColor } : {}),
    ...(region.borderWidth !== undefined ? { borderWidth: region.borderWidth } : {}),
    ...(region.fillOpacity !== undefined ? { fillOpacity: region.fillOpacity } : {}),
  };
}
