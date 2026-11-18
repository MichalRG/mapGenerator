/**
 * The export rules of the Export dialog (P1 EXPORT X1): the formats, the scales, the JPEG quality,
 * the size rule with its two caps and the file names. Pure TypeScript: no DOM, Angular or Konva.
 */
import { parseNumericInput } from './numeric-input';
import { projectFileName } from './project-file';

export const EXPORT_FORMATS = ['png', 'jpeg'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const EXPORT_SCALES = [1, 2, 4] as const;
export type ExportScale = (typeof EXPORT_SCALES)[number];

export const MIN_EXPORT_QUALITY = 0.5;
export const MAX_EXPORT_QUALITY = 1;
export const DEFAULT_EXPORT_QUALITY = 0.9;
export const EXPORT_QUALITY_STEP = 0.05;

/** At most this many pixels on either side of the exported image. */
export const MAX_EXPORT_SIDE = 16384;
/** At most this many pixels in the exported image (100 megapixels). */
export const MAX_EXPORT_PIXELS = 100000000;

export const DEFAULT_EXPORT_FORMAT: ExportFormat = 'png';
export const DEFAULT_EXPORT_SCALE: ExportScale = 1;

/** The options of one export; quality is used only for JPEG. */
export interface ExportImageOptions {
  readonly format: ExportFormat;
  readonly scale: ExportScale;
  readonly quality?: number;
}

export type ExportSizeResult = { ok: true; width: number; height: number } | { ok: false; reason: string };

export function isExportFormat(value: unknown): value is ExportFormat {
  return value === 'png' || value === 'jpeg';
}

export function isExportScale(value: unknown): value is ExportScale {
  return value === 1 || value === 2 || value === 4;
}

/**
 * Snaps a requested quality to steps of 0.05 and clamps it to 0.5..1. Blank, non-numeric or
 * non-finite input keeps `previous`.
 */
export function normalizeExportQuality(input: unknown, previous: number): number {
  const n = parseNumericInput(input);
  if (n === null) return previous;
  const snapped = Number((Math.round(n / EXPORT_QUALITY_STEP) * EXPORT_QUALITY_STEP).toFixed(2));
  return Math.min(MAX_EXPORT_QUALITY, Math.max(MIN_EXPORT_QUALITY, snapped));
}

/** '<W> × <H> px' with the multiplication sign U+00D7. */
export function formatExportSize(width: number, height: number): string {
  return `${width} × ${height} px`;
}

function isMapSide(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/**
 * The output size of a map at a scale, or the reason it is refused: the side cap is checked first,
 * then the pixel cap. Exactly MAX_EXPORT_SIDE on a side or exactly MAX_EXPORT_PIXELS is allowed.
 * Never throws.
 */
export function exportSize(width: number, height: number, scale: ExportScale): ExportSizeResult {
  if (!isExportScale(scale)) return { ok: false, reason: 'the scale must be 1x, 2x or 4x' };
  if (!isMapSide(width) || !isMapSide(height)) return { ok: false, reason: 'the map size is not valid' };
  const w = width * scale;
  const h = height * scale;
  if (w > MAX_EXPORT_SIDE || h > MAX_EXPORT_SIDE) {
    return {
      ok: false,
      reason: `${scale}x would be ${formatExportSize(w, h)}, more than ${MAX_EXPORT_SIDE} px on a side`,
    };
  }
  if (w * h > MAX_EXPORT_PIXELS) {
    return {
      ok: false,
      reason: `${scale}x would be ${formatExportSize(w, h)}, more than ${MAX_EXPORT_PIXELS} pixels`,
    };
  }
  return { ok: true, width: w, height: h };
}

/** The download name: the project-based name, '@2x' or '@4x' before the extension, '.png' or '.jpg'. */
export function exportFileName(name: string, format: ExportFormat, scale: ExportScale): string {
  const extension = format === 'jpeg' ? 'jpg' : 'png';
  const plain = projectFileName(name, extension);
  if (scale === 1) return plain;
  const base = plain.slice(0, plain.length - extension.length - 1);
  return `${base}@${scale}x.${extension}`;
}
