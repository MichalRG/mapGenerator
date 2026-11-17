import type { MapProject } from './map-project';

export interface Point {
  x: number;
  y: number;
}

/** Screen position of the map origin and screen pixels per map unit. */
export interface ViewTransform {
  x: number;
  y: number;
  scale: number;
}

/** The Euclidean distance from p to the segment a-b (shared by path and curved label hit-tests). */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const dot = (p.x - a.x) * dx + (p.y - a.y) * dy;
  if (dot <= 0) return Math.hypot(p.x - a.x, p.y - a.y);
  if (dot >= len2) return Math.hypot(p.x - b.x, p.y - b.y);
  // The perpendicular distance from the cross product stays exact for axis-aligned segments.
  return Math.abs(dx * (p.y - a.y) - dy * (p.x - a.x)) / Math.sqrt(len2);
}

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 16;
export const ZOOM_STEP = 1.25;
export const COORDINATE_PLACEHOLDER = '—';

export function screenToMap(view: ViewTransform, p: Point): Point {
  return { x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale };
}

export function mapToScreen(view: ViewTransform, p: Point): Point {
  return { x: p.x * view.scale + view.x, y: p.y * view.scale + view.y };
}

export function clampZoom(scale: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

export function zoomAt(view: ViewTransform, screenPoint: Point, requestedScale: number): ViewTransform {
  const anchor = screenToMap(view, screenPoint);
  const scale = clampZoom(requestedScale);
  return { x: screenPoint.x - anchor.x * scale, y: screenPoint.y - anchor.y * scale, scale };
}

export function fitView(
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
): ViewTransform {
  if (!(viewportWidth > 0) || !(viewportHeight > 0)) {
    return { x: 0, y: 0, scale: 1 };
  }
  const scale = clampZoom(Math.min(viewportWidth / width, viewportHeight / height));
  return {
    x: (viewportWidth - width * scale) / 2,
    y: (viewportHeight - height * scale) / 2,
    scale,
  };
}

function inBounds(x: number, y: number, width: number, height: number): boolean {
  // Written as a positive test so NaN fails it.
  return x >= 0 && x < width && y >= 0 && y < height;
}

export function mapToCellIndex(
  grid: Pick<MapProject, 'width' | 'height' | 'columns' | 'cellSize'>,
  x: number,
  y: number,
): number {
  if (!inBounds(x, y, grid.width, grid.height)) {
    return -1;
  }
  return Math.floor(y / grid.cellSize) * grid.columns + Math.floor(x / grid.cellSize);
}

export function formatMapCoordinates(p: Point | null, width: number, height: number): string {
  if (!p || !inBounds(p.x, p.y, width, height)) {
    return COORDINATE_PLACEHOLDER;
  }
  return `x: ${Math.floor(p.x)}, y: ${Math.floor(p.y)}`;
}
