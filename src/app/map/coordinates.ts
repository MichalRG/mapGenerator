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
