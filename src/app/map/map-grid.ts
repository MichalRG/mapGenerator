import { frameLayout, type FrameLayout } from './map-decorations';
import { traceFrameOutline, type DecorationContext } from './map-decorations-render';
import type { MapProject } from './map-project';
import { mapThemePalette } from './themes';

/**
 * The optional square or hex grid overlay. Pure TypeScript (no DOM, Angular or Konva), shared by the
 * canvas and every image export.
 *
 * settings.grid = { shape, size }: size is the centre-to-centre distance between neighbouring cells in
 * map units. The grid's origin is the map's top-left corner; hexes are flat-topped, with the centre of
 * the first hex on that corner. It is drawn in the theme ink at GRID_OPACITY, clipped to the map.
 */

export const GRID_SHAPES = ['square', 'hex'] as const;
export type GridShape = (typeof GRID_SHAPES)[number];
export const MIN_GRID_SIZE = 16;
export const MAX_GRID_SIZE = 1024;
/** The size offered when a grid is switched on. */
export const DEFAULT_GRID_SIZE = 64;
export const GRID_OPACITY = 0.35;
export const GRID_LINE_WIDTH = 1;

export interface MapGrid {
  readonly shape: GridShape;
  readonly size: number;
}

type SettingsHolder = Pick<MapProject, 'settings'>;

export function isGridShape(value: unknown): value is GridShape {
  return value === 'square' || value === 'hex';
}

/** True for a whole number within MIN_GRID_SIZE..MAX_GRID_SIZE. */
export function isGridSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_GRID_SIZE && value <= MAX_GRID_SIZE;
}

/** A finite number rounded and clamped to the allowed size range; null for anything else. */
export function clampGridSize(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(MAX_GRID_SIZE, Math.max(MIN_GRID_SIZE, Math.round(value)));
}

/** A grid with a valid shape and its size clamped, or null for anything else. */
export function normalizeMapGrid(input: unknown): MapGrid | null {
  if (typeof input !== 'object' || input === null) return null;
  const shape = (input as { shape?: unknown }).shape;
  const size = clampGridSize((input as { size?: unknown }).size);
  return isGridShape(shape) && size !== null ? { shape, size } : null;
}

/** The project's own valid settings.grid, or null. */
export function projectGrid(project: SettingsHolder | null | undefined): MapGrid | null {
  const settings = (project as { settings?: unknown } | null | undefined)?.settings;
  if (typeof settings !== 'object' || settings === null || !Object.hasOwn(settings, 'grid')) return null;
  const grid = (settings as Record<string, unknown>)['grid'] as { shape?: unknown; size?: unknown } | null;
  return grid && isGridShape(grid.shape) && isGridSize(grid.size) ? { shape: grid.shape, size: grid.size } : null;
}

/** Stores a normalised copy of the grid; null (or anything invalid) removes the key. */
export function setProjectGrid(project: SettingsHolder, grid: MapGrid | null): void {
  const valid = normalizeMapGrid(grid);
  if (valid) project.settings.grid = valid;
  else delete project.settings.grid;
}

/** Line segments as flat [x1, y1, x2, y2, ...] in map units. */
export type GridSegments = Float64Array;

/** Vertical lines at every multiple of size from 0 to width, then horizontal ones from 0 to height. */
export function squareGridSegments(width: number, height: number, size: number): GridSegments {
  if (!(width > 0) || !(height > 0) || !(size > 0)) return new Float64Array(0);
  const columns = Math.floor(width / size) + 1;
  const rows = Math.floor(height / size) + 1;
  const out = new Float64Array((columns + rows) * 4);
  let i = 0;
  for (let c = 0; c < columns; c++) {
    const x = c * size;
    out[i++] = x; out[i++] = 0; out[i++] = x; out[i++] = height;
  }
  for (let r = 0; r < rows; r++) {
    const y = r * size;
    out[i++] = 0; out[i++] = y; out[i++] = width; out[i++] = y;
  }
  return out;
}

/** The circumradius of a flat-topped hex whose neighbours are size apart. */
export function hexRadius(size: number): number {
  return size / Math.sqrt(3);
}

/** The centre of the flat-topped hex in column c and row r; odd columns are shifted down half a row. */
export function hexCenter(c: number, r: number, size: number): { x: number; y: number } {
  const radius = hexRadius(size);
  return { x: c * 1.5 * radius, y: r * size + (Math.abs(c) % 2 === 1 ? size / 2 : 0) };
}

/**
 * The edges of a flat-topped hex lattice covering the map, each edge once: every hex contributes its
 * top, upper-left and lower-left edges, and one extra column and row on each side close the border.
 */
export function hexGridSegments(width: number, height: number, size: number): GridSegments {
  if (!(width > 0) || !(height > 0) || !(size > 0)) return new Float64Array(0);
  const radius = hexRadius(size);
  const half = size / 2;
  const lastColumn = Math.ceil(width / (1.5 * radius)) + 1;
  const lastRow = Math.ceil(height / size) + 1;
  const out = new Float64Array((lastColumn + 2) * (lastRow + 2) * 12);
  let i = 0;
  for (let c = -1; c <= lastColumn; c++) {
    for (let r = -1; r <= lastRow; r++) {
      const { x, y } = hexCenter(c, r, size);
      const left = x - radius, upperLeftX = x - radius / 2, upperRightX = x + radius / 2;
      // Top edge.
      out[i++] = upperLeftX; out[i++] = y - half; out[i++] = upperRightX; out[i++] = y - half;
      // Upper-left edge.
      out[i++] = left; out[i++] = y; out[i++] = upperLeftX; out[i++] = y - half;
      // Lower-left edge.
      out[i++] = left; out[i++] = y; out[i++] = upperLeftX; out[i++] = y + half;
    }
  }
  return out.subarray(0, i);
}

let cachedKey = '';
let cachedSegments: GridSegments = new Float64Array(0);

/** The segments of a grid on a map of the given size; the last result is reused. */
export function gridSegments(grid: MapGrid, width: number, height: number): GridSegments {
  const key = `${grid.shape}|${grid.size}|${width}|${height}`;
  if (key !== cachedKey) {
    cachedSegments = grid.shape === 'hex' ? hexGridSegments(width, height, grid.size) : squareGridSegments(width, height, grid.size);
    cachedKey = key;
  }
  return cachedSegments;
}

/**
 * The grid in the theme ink at GRID_OPACITY, 1 map unit wide, clipped to the map, or to the inside of
 * the border frame's margin when the frame is on. A null grid or an invalid size touches no context member.
 */
export function drawGrid(ctx: DecorationContext, grid: MapGrid | null, width: number, height: number, theme: unknown,
  frame: boolean | FrameLayout | null = false): void {
  if (!grid || !(width > 0) || !(height > 0)) return;
  const outline = frame === true ? frameLayout({ width, height }) : frame || null;
  const segments = gridSegments(grid, width, height);
  const ink = mapThemePalette(theme).ink;
  ctx.save();
  try {
    ctx.beginPath();
    if (outline) traceFrameOutline(ctx, outline, outline.margin);
    else ctx.rect(0, 0, width, height);
    ctx.clip();
    ctx.setLineDash([]);
    ctx.globalAlpha = GRID_OPACITY;
    ctx.strokeStyle = ink;
    ctx.lineWidth = GRID_LINE_WIDTH;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    for (let i = 0; i < segments.length; i += 4) {
      ctx.moveTo(segments[i], segments[i + 1]);
      ctx.lineTo(segments[i + 2], segments[i + 3]);
    }
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}
