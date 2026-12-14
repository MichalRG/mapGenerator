import type { MapProject } from './map-project';
import type { Point } from './coordinates';

/**
 * Map decorations (P1 THEME T3): the optional border frame and compass rose settings and their layout
 * in map units. Pure TypeScript (no DOM, Angular, Konva, Path2D or Image). Drawing lives in
 * map-decorations-render.ts and is shared by the canvas and Export PNG.
 *
 * Both settings are stored as optional keys of project.settings that exist only while true, so a
 * project with both off is identical to one saved before T3. On a map whose smaller side is under
 * DECORATIONS_MIN_MAP_SIZE neither decoration is drawn, but the settings stay as they are.
 */

/** Neither decoration is drawn when min(width, height) is below this, in map units. */
export const DECORATIONS_MIN_MAP_SIZE = 128;
/** The margin band is this fraction of min(width, height), not rounded. */
export const FRAME_MARGIN_RATIO = 0.03;
/** The full outer and inner line widths, in map units. */
export const FRAME_OUTER_LINE_WIDTH = 4;
export const FRAME_INNER_LINE_WIDTH = 1.5;
/** On small maps the line widths shrink to these fractions of the margin. */
export const FRAME_OUTER_WIDTH_RATIO = 0.25;
export const FRAME_INNER_WIDTH_RATIO = 0.1;
/** The compass diameter is this fraction of min(width, height), capped at COMPASS_MAX_DIAMETER. */
export const COMPASS_DIAMETER_RATIO = 0.12;
export const COMPASS_MAX_DIAMETER = 320;
/** The compass padding from the inner frame line (frame on) or the map edge (frame off). */
export const COMPASS_PADDING_RATIO = 0.02;
export const BORDER_FRAME_STYLES = [
  { id: 'classic', label: 'Classic' },
  { id: 'ornate', label: 'Ornate corners' },
  { id: 'nautical', label: 'Nautical chart' },
  { id: 'inlaid', label: 'Diamond inlay' },
  { id: 'floral', label: 'Floral scrollwork' },
  { id: 'botanical', label: 'Botanical vine' },
  { id: 'knotwork', label: 'Knotwork' },
] as const;
export type BorderFrameStyle = typeof BORDER_FRAME_STYLES[number]['id'];

export function isBorderFrameStyle(value: unknown): value is BorderFrameStyle {
  return BORDER_FRAME_STYLES.some(({ id }) => id === value);
}

export const BORDER_ORNAMENTS = [
  { id: 'none', label: 'None' },
  { id: 'ornate', label: 'Corner scrolls' },
  { id: 'nautical', label: 'Chart markings' },
  { id: 'inlaid', label: 'Diamonds' },
  { id: 'botanical', label: 'Botanical vine' },
  { id: 'knotwork', label: 'Knotwork' },
] as const;
export type BorderOrnament = typeof BORDER_ORNAMENTS[number]['id'];

export function isBorderOrnament(value: unknown): value is BorderOrnament {
  return BORDER_ORNAMENTS.some(({ id }) => id === value);
}

export const BORDER_COLOR_KEYS = ['outer', 'inner', 'margin', 'ornamentColor'] as const;
export type BorderColorKey = typeof BORDER_COLOR_KEYS[number];
export const BORDER_FRAME_SHAPES = [
  { id: 'square', label: 'Square' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'chamfered', label: 'Chamfered' },
  { id: 'scalloped', label: 'Scalloped' },
  { id: 'ogee', label: 'Ogee' },
] as const;
export type BorderFrameShape = typeof BORDER_FRAME_SHAPES[number]['id'];
export const MIN_FRAME_CORNER_DEPTH = 2;
export const MAX_FRAME_CORNER_DEPTH = 8;
export const DEFAULT_FRAME_CORNER_DEPTH = 5;

export type BorderFrameOptions = Partial<Record<BorderColorKey, string>> & {
  ornament?: BorderOrnament;
  shape?: BorderFrameShape;
  /** Corner depth as a percentage of the shorter map side. */
  cornerDepth?: number;
};

export function isBorderFrameShape(value: unknown): value is BorderFrameShape {
  return BORDER_FRAME_SHAPES.some(({ id }) => id === value);
}

export function isFrameCornerDepth(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) &&
    value >= MIN_FRAME_CORNER_DEPTH && value <= MAX_FRAME_CORNER_DEPTH;
}

export function frameOrnament(style: BorderFrameStyle, options?: BorderFrameOptions): BorderOrnament {
  return options?.ornament ?? (style === 'classic' || style === 'floral' ? 'none' : style);
}

export function normalizeBorderColor(value: unknown): string | null {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

export const COMPASS_STYLES = [
  { id: 'classic', label: 'Classic' },
  { id: 'nautical', label: 'Nautical' },
  { id: 'star', label: 'Star' },
  { id: 'north-arrow', label: 'North arrow' },
] as const;
export type CompassStyle = typeof COMPASS_STYLES[number]['id'];

export function isCompassStyle(value: unknown): value is CompassStyle {
  return COMPASS_STYLES.some(({ id }) => id === value);
}

type SettingsHolder = Pick<MapProject, 'settings'>;
type DecorationKey = 'borderFrame' | 'compassRose';

function ownTrue(project: SettingsHolder, key: DecorationKey): boolean {
  const settings = (project as { settings?: unknown } | null | undefined)?.settings;
  if (typeof settings !== 'object' || settings === null) return false;
  if (!Object.prototype.hasOwnProperty.call(settings, key)) return false;
  return (settings as Record<string, unknown>)[key] === true;
}

function setOwn(project: SettingsHolder, key: DecorationKey, on: boolean): void {
  if (on) project.settings[key] = true;
  else delete project.settings[key];
}

/** True only when the project's own settings.borderFrame holds exactly true. */
export function projectBorderFrame(project: SettingsHolder): boolean {
  return ownTrue(project, 'borderFrame');
}

/** True only when the project's own settings.compassRose holds exactly true. */
export function projectCompassRose(project: SettingsHolder): boolean {
  return ownTrue(project, 'compassRose');
}

/** Stores true, or deletes the key for false. Name and theme are untouched. */
export function setProjectBorderFrame(project: SettingsHolder, on: boolean): void {
  setOwn(project, 'borderFrame', on);
}

/** Stores true, or deletes the key for false. Name and theme are untouched. */
export function setProjectCompassRose(project: SettingsHolder, on: boolean): void {
  setOwn(project, 'compassRose', on);
}

export interface DecorationSize {
  readonly width: number;
  readonly height: number;
}

/** The border frame in map units. Insets are the centres of the strokes, measured from the map edge. */
export interface FrameLayout {
  readonly width: number;
  readonly height: number;
  /** The depth of the margin band from the map edge. */
  readonly margin: number;
  readonly outerWidth: number;
  readonly innerWidth: number;
  /** outerWidth / 2: the outer stroke is flush with the map edge. */
  readonly outerInset: number;
  /** margin - innerWidth / 2: the inner stroke is flush with the inner edge of the band. */
  readonly innerInset: number;
  readonly outline?: { shape: Exclude<BorderFrameShape, 'square'>; depth: number };
}

/** The compass rose box in map units. */
export interface CompassLayout {
  readonly left: number;
  readonly top: number;
  /** The diameter: the box is size x size. */
  readonly size: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly radius: number;
}

/** The width and height when both are finite and positive, and the smaller side is big enough. */
function validSize(size: DecorationSize | null | undefined): { width: number; height: number; side: number } | null {
  if (typeof size !== 'object' || size === null) return null;
  const width = (size as { width?: unknown }).width;
  const height = (size as { height?: unknown }).height;
  if (typeof width !== 'number' || typeof height !== 'number') return null;
  if (!Number.isFinite(width) || !Number.isFinite(height) || !(width > 0) || !(height > 0)) return null;
  const side = Math.min(width, height);
  if (side < DECORATIONS_MIN_MAP_SIZE) return null;
  return { width, height, side };
}

/** The frame layout, or null for an invalid size or a map whose smaller side is under 128 units. */
export function frameLayout(size: DecorationSize | null | undefined, options?: BorderFrameOptions): FrameLayout | null {
  const valid = validSize(size);
  if (!valid) return null;
  const margin = FRAME_MARGIN_RATIO * valid.side;
  const outerWidth = Math.min(FRAME_OUTER_LINE_WIDTH, margin * FRAME_OUTER_WIDTH_RATIO);
  const innerWidth = Math.min(FRAME_INNER_LINE_WIDTH, margin * FRAME_INNER_WIDTH_RATIO);
  const shape = options?.shape;
  return {
    width: valid.width,
    height: valid.height,
    margin,
    outerWidth,
    innerWidth,
    outerInset: outerWidth / 2,
    innerInset: margin - innerWidth / 2,
    ...(shape && shape !== 'square' ? {
      outline: { shape, depth: valid.side * (options.cornerDepth ?? DEFAULT_FRAME_CORNER_DEPTH) / 100 },
    } : {}),
  };
}

export function projectFrameLayout(project: DecorationSize & SettingsHolder): FrameLayout | null {
  return projectBorderFrame(project) ? frameLayout(project, project.settings.borderFrameOptions) : null;
}

/**
 * The compass layout, defaulting to the bottom-right corner. The box keeps its padding from the
 * frame or map edge. Invalid sizes and maps whose smaller side is under 128 units return null.
 */
export function compassLayout(
  size: DecorationSize | null | undefined,
  frame: boolean | FrameLayout | null,
  position?: Point,
): CompassLayout | null {
  const valid = validSize(size);
  if (!valid) return null;
  const s = valid.side;
  const diameter = Math.min(COMPASS_DIAMETER_RATIO * s, COMPASS_MAX_DIAMETER);
  const frameInset = typeof frame === 'object' && frame
    ? frame.margin + (frame.outline?.depth ?? 0) / 2
    : frame === true ? FRAME_MARGIN_RATIO * s : 0;
  const inset = COMPASS_PADDING_RATIO * s + frameInset;
  const radius = diameter / 2;
  const defaultLeft = valid.width - inset - diameter;
  const defaultTop = valid.height - inset - diameter;
  if (!position) {
    return { left: defaultLeft, top: defaultTop, size: diameter,
      centerX: defaultLeft + radius, centerY: defaultTop + radius, radius };
  }
  const min = inset + radius;
  const centerX = Math.min(defaultLeft + radius, Math.max(min, position.x));
  const centerY = Math.min(defaultTop + radius, Math.max(min, position.y));
  const left = centerX - radius;
  const top = centerY - radius;
  return { left, top, size: diameter, centerX, centerY, radius };
}
