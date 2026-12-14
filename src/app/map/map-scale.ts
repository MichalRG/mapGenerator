import { LABEL_FONT_CATALOG } from './labels';
import { COMPASS_PADDING_RATIO, DECORATIONS_MIN_MAP_SIZE, FRAME_MARGIN_RATIO, type DecorationSize, type FrameLayout } from './map-decorations';
import type { DecorationContext } from './map-decorations-render';
import type { MapProject } from './map-project';
import { mapThemePalette } from './themes';

/**
 * The map scale, the scale bar and the measured distance. Pure TypeScript (no DOM, Angular or Konva),
 * shared by the canvas and every image export.
 *
 * settings.mapScale = { distance, unit } means "the map's full width spans distance unit", so one map
 * unit (pixel) is distance / width units. settings.scaleBar exists only while true and is drawn only
 * while the map has a scale.
 */

export const MIN_SCALE_DISTANCE = 0.001;
export const MAX_SCALE_DISTANCE = 1_000_000;
export const MAX_SCALE_UNIT_LENGTH = 16;
/** The unit offered when a map has no scale yet. */
export const DEFAULT_SCALE_UNIT = 'km';

/** The scale bar length is a nice value within this fraction of the map width when one exists. */
export const SCALE_BAR_MIN_RATIO = 0.15;
export const SCALE_BAR_MAX_RATIO = 0.3;
/** The bar height and label size, as fractions of min(width, height). */
const SCALE_BAR_HEIGHT_RATIO = 0.008;
const SCALE_BAR_FONT_RATIO = 0.02;
const SCALE_BAR_LINE_RATIO = 0.0015;

export interface MapScale {
  readonly distance: number;
  readonly unit: string;
}

type SettingsHolder = Pick<MapProject, 'settings'>;

function settingsOf(project: SettingsHolder | null | undefined): Record<string, unknown> | null {
  const settings = (project as { settings?: unknown } | null | undefined)?.settings;
  return typeof settings === 'object' && settings !== null ? (settings as Record<string, unknown>) : null;
}

/** True for a finite distance within the allowed range. */
export function isScaleDistance(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= MIN_SCALE_DISTANCE && value <= MAX_SCALE_DISTANCE;
}

/** True for an already-trimmed unit of 1 to 16 characters. */
export function isScaleUnit(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= MAX_SCALE_UNIT_LENGTH && value === value.trim();
}

/** A valid scale with the unit trimmed, or null for anything else. */
export function normalizeMapScale(input: unknown): MapScale | null {
  if (typeof input !== 'object' || input === null) return null;
  const distance = (input as { distance?: unknown }).distance;
  const rawUnit = (input as { unit?: unknown }).unit;
  if (!isScaleDistance(distance) || typeof rawUnit !== 'string') return null;
  const unit = rawUnit.trim();
  return isScaleUnit(unit) ? { distance, unit } : null;
}

/** The project's own valid settings.mapScale, or null. */
export function projectMapScale(project: SettingsHolder | null | undefined): MapScale | null {
  const settings = settingsOf(project);
  if (!settings || !Object.hasOwn(settings, 'mapScale')) return null;
  const scale = settings['mapScale'];
  return isScaleDistance((scale as MapScale | null)?.distance) && isScaleUnit((scale as MapScale | null)?.unit)
    ? { distance: (scale as MapScale).distance, unit: (scale as MapScale).unit }
    : null;
}

/** Stores a copy of a valid scale; null (or anything invalid) removes the key and the scale bar with it. */
export function setProjectMapScale(project: SettingsHolder, scale: MapScale | null): void {
  const valid = normalizeMapScale(scale);
  if (valid) {
    project.settings.mapScale = valid;
  } else {
    delete project.settings.mapScale;
    delete project.settings.scaleBar;
  }
}

/** True only when settings.scaleBar holds exactly true. */
export function projectScaleBar(project: SettingsHolder | null | undefined): boolean {
  const settings = settingsOf(project);
  return !!settings && Object.hasOwn(settings, 'scaleBar') && settings['scaleBar'] === true;
}

/** Stores true, or deletes the key for false. */
export function setProjectScaleBar(project: SettingsHolder, on: boolean): void {
  if (on) project.settings.scaleBar = true;
  else delete project.settings.scaleBar;
}

/** Scale units per map unit (pixel), or null without a valid scale and width. */
export function unitsPerPixel(scale: MapScale | null | undefined, width: number): number | null {
  if (!scale || !(width > 0) || !Number.isFinite(width)) return null;
  return scale.distance / width;
}

/**
 * A number with at most two decimals from 1 up, and two significant digits below 1 (written without
 * an exponent), trailing zeros dropped.
 */
export function formatDistanceValue(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const size = Math.abs(value);
  if (size > 0 && size < 1) {
    const decimals = Math.min(100, 1 - Math.floor(Math.log10(size)));
    return value.toFixed(decimals).replace(/0+$/, '').replace(/\.$/, '');
  }
  const rounded = Math.round(value * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** The measurement text for a length in map units: "<d> <unit>" with a scale, else "<d> px". */
export function formatMeasurement(lengthPx: number, scale: MapScale | null | undefined, width: number): string {
  const length = Number.isFinite(lengthPx) && lengthPx > 0 ? lengthPx : 0;
  const perPixel = unitsPerPixel(scale, width);
  if (perPixel === null || !scale) return `${formatDistanceValue(length)} px`;
  return `${formatDistanceValue(length * perPixel)} ${scale.unit}`;
}

/** The distance in map units between two points. */
export function measureLength(from: { x: number; y: number }, to: { x: number; y: number }): number {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return Number.isFinite(length) ? length : 0;
}

/**
 * The scale bar value in scale units: a nice round value (1, 2 or 5 times a power of ten) whose length
 * is 15-30 % of the map width; the largest one when several fit. When none fits, the nice value
 * nearest (on a log scale) to the middle of that band. Null without a valid scale and width.
 */
export function niceScaleBarValue(scale: MapScale | null | undefined, width: number): number | null {
  const perPixel = unitsPerPixel(scale, width);
  if (perPixel === null || !(perPixel > 0)) return null;
  const min = SCALE_BAR_MIN_RATIO * width * perPixel;
  const max = SCALE_BAR_MAX_RATIO * width * perPixel;
  const target = Math.sqrt(min * max);
  const exponent = Math.floor(Math.log10(target));
  let best: number | null = null;
  let nearest = 0;
  let nearestDistance = Infinity;
  for (let e = exponent - 1; e <= exponent + 1; e++) {
    for (const step of [1, 2, 5]) {
      const value = Number((step * 10 ** e).toPrecision(12));
      if (value >= min && value <= max && (best === null || value > best)) best = value;
      const distance = Math.abs(Math.log(value / target));
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = value;
      }
    }
  }
  return best ?? nearest;
}

/** The scale bar in map units: the bar's top-left corner, its length and height, and the label above it. */
export interface ScaleBarLayout {
  readonly left: number;
  readonly top: number;
  readonly length: number;
  readonly height: number;
  readonly lineWidth: number;
  readonly fontSize: number;
  readonly label: string;
}

/**
 * The scale bar in the bottom-left corner, inset like the compass rose (inside the frame when it is
 * on). Null without a valid scale, for an invalid size, or on a map whose smaller side is under 128.
 */
export function scaleBarLayout(size: DecorationSize | null | undefined, scale: MapScale | null | undefined,
  frame: boolean | FrameLayout | null): ScaleBarLayout | null {
  if (typeof size !== 'object' || size === null) return null;
  const { width, height } = size;
  if (typeof width !== 'number' || typeof height !== 'number' || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  const side = Math.min(width, height);
  if (!(side >= DECORATIONS_MIN_MAP_SIZE)) return null;
  const value = niceScaleBarValue(scale, width);
  const perPixel = unitsPerPixel(scale, width);
  if (value === null || perPixel === null || !scale) return null;
  const inset = COMPASS_PADDING_RATIO * side + (typeof frame === 'object' && frame
    ? frame.margin : frame === true ? FRAME_MARGIN_RATIO * side : 0);
  const barHeight = SCALE_BAR_HEIGHT_RATIO * side;
  return {
    left: inset + (typeof frame === 'object' ? frame?.outline?.depth ?? 0 : 0),
    top: height - inset - barHeight,
    length: value / perPixel,
    height: barHeight,
    lineWidth: SCALE_BAR_LINE_RATIO * side,
    fontSize: SCALE_BAR_FONT_RATIO * side,
    label: `${formatDistanceValue(value)} ${scale.unit}`,
  };
}

function serifFamily(): string {
  return LABEL_FONT_CATALOG.find((entry) => entry.id === 'serif')?.family ?? 'serif';
}

/**
 * The scale bar in the theme ink: an outlined bar whose left half is filled, and the label centred
 * above it. A null layout touches no context member.
 */
export function drawScaleBar(ctx: DecorationContext, layout: ScaleBarLayout | null, theme: unknown): void {
  if (!layout) return;
  const ink = mapThemePalette(theme).ink;
  const { left, top, length, height } = layout;
  ctx.save();
  try {
    ctx.setLineDash([]);
    ctx.lineJoin = 'miter';
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    ctx.lineWidth = layout.lineWidth;
    ctx.fillRect(left, top, length / 2, height);
    ctx.strokeRect(left, top, length, height);
    ctx.font = `${layout.fontSize}px ${serifFamily()}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(layout.label, left + length / 2, top - height / 2);
  } finally {
    ctx.restore();
  }
}

/** The transient on-screen measurement: a dashed line from start to end and its text at the end. */
export interface MeasurementMark {
  readonly start: { x: number; y: number };
  readonly end: { x: number; y: number };
  readonly text: string;
}

/**
 * Draws a measurement for the canvas overlay; viewScale keeps the line and text the same size on
 * screen at every zoom. Never part of an export.
 */
export function drawMeasurement(ctx: DecorationContext & Pick<CanvasRenderingContext2D, 'strokeText'>, mark: MeasurementMark | null, viewScale: number): void {
  if (!mark) return;
  const scale = viewScale > 0 && Number.isFinite(viewScale) ? viewScale : 1;
  const { start, end } = mark;
  ctx.save();
  try {
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.lineWidth = 4 / scale;
    ctx.stroke();
    ctx.setLineDash([8 / scale, 6 / scale]);
    ctx.strokeStyle = '#ffd34d';
    ctx.lineWidth = 2 / scale;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `bold ${13 / scale}px sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3 / scale;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
    const x = end.x + 8 / scale;
    const y = end.y - 6 / scale;
    ctx.strokeText(mark.text, x, y);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(mark.text, x, y);
  } finally {
    ctx.restore();
  }
}
