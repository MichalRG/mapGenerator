import { isLabelFont, isLabelText, type LabelFont } from './labels';
import { SYMBOL_CATEGORIES } from './symbol-categories';
import type { SymbolKind } from './symbols';

export interface MapLegend {
  visible: boolean;
  style: 'aged' | 'torn' | 'double-frame';
  title: string;
  titleFont: LabelFont;
  x: number;
  y: number;
  width: number;
  height: number;
  entries: LegendEntry[];
}

export interface LegendEntry {
  kind: SymbolKind;
  label: string;
}

export type LegendEdit =
  | { type: 'visibility'; visible: boolean }
  | { type: 'style'; style: string }
  | { type: 'title'; title: string }
  | { type: 'font'; titleFont: string }
  | { type: 'entry-add'; entry: LegendEntry }
  | { type: 'entry-replace'; index: number; entry: LegendEntry }
  | { type: 'entry-move'; from: number; to: number }
  | { type: 'entry-remove'; index: number }
  | { type: 'position'; x: number; y: number }
  | { type: 'size'; width: number; height: number };

export type LegendEditResult =
  | { status: 'changed' | 'unchanged' }
  | { status: 'rejected'; field: string; error: string };

export const MAX_LEGEND_ENTRIES = 50;
export const MAX_LEGEND_SIZE = 8192;
export const LEGEND_MIN_WIDTH = 160;
export const LEGEND_MIN_HEIGHT = 80;
export const LEGEND_STYLES = ['aged', 'torn', 'double-frame'] as const;

export function createLegend(map: { width: number; height: number }): MapLegend {
  return {
    visible: true, style: 'aged', title: 'Legend', titleFont: 'serif',
    ...clampLegendPosition(map, Math.min(24, map.width / 4), Math.min(24, map.height / 4)),
    width: 300, height: 160, entries: [],
  };
}

export function copyLegend(legend: MapLegend): MapLegend {
  return {
    visible: legend.visible, style: legend.style, title: legend.title,
    titleFont: legend.titleFont, x: legend.x, y: legend.y,
    width: legend.width, height: legend.height,
    entries: legend.entries.map(({ kind, label }) => ({ kind, label })),
  };
}

export function legendAnchorRange(length: number, footprint: number): { min: number; max: number } {
  const reachable = Math.min(32, length);
  return { min: reachable - footprint, max: length - reachable };
}

export function clampLegendPosition(map: { width: number; height: number }, x: number, y: number): { x: number; y: number } {
  const horizontal = legendAnchorRange(map.width, LEGEND_MIN_WIDTH);
  const vertical = legendAnchorRange(map.height, LEGEND_MIN_HEIGHT);
  return {
    x: Math.max(horizontal.min, Math.min(horizontal.max, x)),
    y: Math.max(vertical.min, Math.min(vertical.max, y)),
  };
}

export function legendValidationError(value: unknown, map: { width: number; height: number }): string | undefined {
  if (!record(value)) return 'legend must be an object';
  const keys = ['visible', 'style', 'title', 'titleFont', 'x', 'y', 'width', 'height', 'entries'];
  for (const key of Object.keys(value)) if (!keys.includes(key)) return `legend has an unknown key ${key}`;
  for (const key of keys) if (!Object.hasOwn(value, key)) return `legend.${key} is required`;
  if (typeof value['visible'] !== 'boolean') return 'legend.visible must be a boolean';
  if (!LEGEND_STYLES.some((style) => style === value['style'])) return 'legend.style must be aged, torn or double-frame';
  if (!isLabelFont(value['titleFont'])) return 'legend.titleFont must be an existing label font';
  if (!isLabelText(value['title'])) return 'legend.title must be nonblank single-line text of at most 100 characters';
  for (const axis of ['width', 'height']) {
    const number = value[axis];
    if (typeof number !== 'number' || !Number.isFinite(number) || number <= 0 || number > MAX_LEGEND_SIZE) return `legend.${axis} must be positive and at most ${MAX_LEGEND_SIZE}`;
  }
  const entries = value['entries'];
  if (!Array.isArray(entries) || entries.length > MAX_LEGEND_ENTRIES) return `legend.entries must be an array of at most ${MAX_LEGEND_ENTRIES} entries`;
  for (let index = 0; index < entries.length; index++) {
    const row: unknown = entries[index];
    const at = `legend.entries[${index}]`;
    if (!record(row)) return `${at} must be an object`;
    for (const key of Object.keys(row)) if (key !== 'kind' && key !== 'label') return `${at} has an unknown key ${key}`;
    if (!SYMBOL_CATEGORIES.some((category) => category.kinds.some((kind) => kind === row['kind']))) return `${at}.kind must be a built-in symbol kind`;
    if (!isLabelText(row['label'])) return `${at}.label must be nonblank single-line text of at most 100 UTF-16 code units`;
  }
  for (const axis of ['x', 'y'] as const) {
    const range = legendAnchorRange(axis === 'x' ? map.width : map.height, axis === 'x' ? LEGEND_MIN_WIDTH : LEGEND_MIN_HEIGHT);
    const number = value[axis];
    if (typeof number !== 'number' || !Number.isFinite(number) || number < range.min || number > range.max) return `legend.${axis} must keep the panel reachable on the map`;
  }
  return undefined;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
