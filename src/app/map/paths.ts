import type { Point } from './coordinates';
import { parseNumericInput } from './numeric-input';

/**
 * Rivers, roads, sea routes and cliffs: editable curved paths through control points.
 * Pure TypeScript: no DOM, Angular or Konva.
 */

export const PATH_KINDS = ['river', 'road', 'sea-route', 'cliff'] as const;

export type PathKind = (typeof PATH_KINDS)[number];
export const PATH_LINE_STYLES = [
  'solid',
  'dashed',
  'dotted',
  'slashes',
  'double',
] as const;
export type PathLineStyle = (typeof PATH_LINE_STYLES)[number];
export const PATH_LINE_STYLE_CATALOG = PATH_LINE_STYLES.map((style) => ({
  style,
  label: style[0].toUpperCase() + style.slice(1),
}));

export function isPathLineStyle(value: unknown): value is PathLineStyle {
  return (
    typeof value === 'string' &&
    PATH_LINE_STYLES.some((style) => style === value)
  );
}

export function isPathColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

export function defaultPathLineStyle(
  kind: PathKind,
): PathLineStyle | undefined {
  return kind === 'river' || kind === 'cliff'
    ? undefined
    : kind === 'road'
      ? 'solid'
      : 'dashed';
}

/** Whether a path of this kind has a line style (rivers and cliffs have none). */
export function pathKindHasLineStyle(kind: PathKind): boolean {
  return kind === 'road' || kind === 'sea-route';
}

/** A cliff's drop face is on the right of the drawing direction unless cliffSide is 'left'. */
export type CliffSide = 'left' | 'right';

export const DEFAULT_PATH_KIND: PathKind = 'river';

/** A path on the map: a smooth curve through its control points, in map units (origin top-left). */
export interface PlacedPath {
  kind: PathKind;
  width: number;
  points: Point[];
  geometry?: 'linear';
  lineStyle?: PathLineStyle;
  color?: string;
  /** Cliffs only: the drop face is on the left of the drawing direction (absent means right). */
  cliffSide?: 'left';
}

export interface GeneratedRiver extends PlacedPath {
  kind: 'river';
  geometry: 'linear';
}

export interface GeneratedRoad extends PlacedPath {
  kind: 'road';
  geometry: 'linear';
  lineStyle?: 'solid' | 'dashed';
}

export type GeneratedPath = GeneratedRiver | GeneratedRoad;

/** A generated cliff: a smooth curve (no geometry key) whose drop faces the lower ground. */
export interface GeneratedCliff extends PlacedPath {
  kind: 'cliff';
  geometry?: never;
  lineStyle?: never;
  color?: never;
}

export function copyPlacedPath(path: PlacedPath): PlacedPath {
  return {
    kind: path.kind,
    width: path.width,
    points: path.points.map(({ x, y }) => ({ x, y })),
    ...(path.geometry === 'linear' ? { geometry: 'linear' as const } : {}),
    ...(path.lineStyle !== undefined ? { lineStyle: path.lineStyle } : {}),
    ...(path.color !== undefined ? { color: path.color } : {}),
    ...(path.cliffSide === 'left' ? { cliffSide: 'left' as const } : {}),
  };
}

export const MIN_PATH_WIDTH = 1;
export const MAX_PATH_WIDTH = 32;
export const DEFAULT_PATH_WIDTH = 4;
/** The default width of a new cliff: the depth of its drop face. */
export const DEFAULT_CLIFF_WIDTH = 14;

export function defaultPathWidth(kind: PathKind): number {
  return kind === 'cliff' ? DEFAULT_CLIFF_WIDTH : DEFAULT_PATH_WIDTH;
}
export const PATH_WIDTH_STEP = 1;
export const MIN_PATH_POINTS = 2;
export const MAX_PATH_POINTS = 500;
/** Most paths one project may hold. */
export const MAX_PATHS = 2000;
/** Screen pixels beyond a path's visible boundary that still hit it. */
export const PATH_HIT_TOLERANCE_PX = 6;
/** Screen-pixel radius of a control-point handle. */
export const PATH_HANDLE_RADIUS_PX = 8;
/** A draft press closer than this many screen pixels to the previous point adds no point. */
export const PATH_MIN_POINT_SPACING_PX = 4;
/** A river is this fraction of its width at its first point (the source). */
export const RIVER_SOURCE_WIDTH_RATIO = 0.125;

export interface PathCatalogEntry {
  readonly kind: PathKind;
  readonly label: string;
}

const LABELS: Readonly<Record<PathKind, string>> = {
  river: 'River',
  road: 'Road',
  'sea-route': 'Sea route',
  cliff: 'Cliff',
};

export const PATH_CATALOG: readonly PathCatalogEntry[] = Object.freeze(
  PATH_KINDS.map((kind) => Object.freeze({ kind, label: LABELS[kind] })),
);

// A Map, so lookups never reach Object.prototype names such as 'toString' or '__proto__'.
const BY_KIND: ReadonlyMap<string, PathCatalogEntry> = new Map(
  PATH_CATALOG.map((e) => [e.kind, e]),
);

export function pathEntry(kind: unknown): PathCatalogEntry | undefined {
  return typeof kind === 'string' ? BY_KIND.get(kind) : undefined;
}

export function isPathKind(value: unknown): value is PathKind {
  return pathEntry(value) !== undefined;
}

/** Rounds to a whole width within MIN..MAX_PATH_WIDTH; anything unusable returns `previous`. */
export function normalizePathWidth(input: unknown, previous: number): number {
  const value = parseNumericInput(input);
  if (value === null) return previous;
  return Math.min(MAX_PATH_WIDTH, Math.max(MIN_PATH_WIDTH, Math.round(value)));
}
