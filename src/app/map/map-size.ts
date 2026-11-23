import { MAX_MAP_DIMENSION } from './map-project';
import { parseNumericInput } from './numeric-input';

export interface MapSize {
  readonly width: number;
  readonly height: number;
}

export type MapSizeResult =
  | { ok: true; size: MapSize }
  | { ok: false; errors: { width?: string; height?: string } };

export function isMapDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_MAP_DIMENSION;
}

export function parseMapSize(width: string, height: string): MapSizeResult {
  const w = parseNumericInput(width);
  const h = parseNumericInput(height);
  const errors: { width?: string; height?: string } = {};
  if (!isMapDimension(w)) errors.width = `Width must be an integer from 1 to ${MAX_MAP_DIMENSION}.`;
  if (!isMapDimension(h)) errors.height = `Height must be an integer from 1 to ${MAX_MAP_DIMENSION}.`;
  if (!isMapDimension(w) || !isMapDimension(h)) return { ok: false, errors };
  return { ok: true, size: { width: w, height: h } };
}
