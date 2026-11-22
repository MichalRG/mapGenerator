import { pathSegments, samplePlacedPath } from './path-geometry';
import { RIVER_SOURCE_WIDTH_RATIO, isPathKind, type PlacedPath } from './paths';
import { mapThemePalette, type MapTheme } from './themes';

/**
 * Flat-colour path drawing shared by the canvas and the PNG export.
 * Pure TypeScript: no DOM globals, no Path2D and nothing asynchronous.
 */

/** The subset of CanvasRenderingContext2D that path drawing uses. */
export type PathContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'bezierCurveTo'
  | 'stroke'
  | 'setLineDash'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineJoin'
  | 'lineCap'
>;

export { RIVER_COLOR, ROAD_COLOR, SEA_ROUTE_COLOR } from './path-colors';

/** Dash and gap lengths for a sea route of this width. */
export function seaRouteDash(width: number): number[] {
  const w = Number.isFinite(width) ? Math.max(1, width) : 1;
  return [3 * w, 2 * w];
}

function drawCurve(ctx: PathContext, path: PlacedPath): void {
  const first = path.points[0];
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  if (path.geometry === 'linear') {
    for (const point of path.points.slice(1)) ctx.lineTo(point.x, point.y);
    ctx.stroke();
    return;
  }
  for (const s of pathSegments(path.points)) {
    ctx.bezierCurveTo(s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.to.x, s.to.y);
  }
  ctx.stroke();
}

// A river is stroked piece by piece so it can widen from its source (first point) to its mouth.
function drawRiver(ctx: PathContext, path: PlacedPath): void {
  const samples = samplePlacedPath(path);
  const pieces = samples.length - 1;
  for (let k = 0; k < pieces; k++) {
    const f = pieces === 1 ? 1 : k / (pieces - 1);
    ctx.lineWidth = path.width * (RIVER_SOURCE_WIDTH_RATIO + (1 - RIVER_SOURCE_WIDTH_RATIO) * f);
    ctx.beginPath();
    ctx.moveTo(samples[k].x, samples[k].y);
    ctx.lineTo(samples[k + 1].x, samples[k + 1].y);
    ctx.stroke();
  }
}

/** Draws one path in the theme colours (default Coloured: ROAD_COLOR, SEA_ROUTE_COLOR, RIVER_COLOR). */
export function drawPath(ctx: PathContext, path: PlacedPath, theme?: MapTheme): void {
  if (!isPathKind(path.kind)) throw new Error('unknown path kind');
  if (path.points.length < 2) return;
  // An omitted theme gives the Coloured palette, whose colours are the path-colors constants.
  const palette = mapThemePalette(theme);
  ctx.save();
  try {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    switch (path.kind) {
      case 'road':
        ctx.setLineDash([]);
        ctx.strokeStyle = palette.road;
        ctx.lineWidth = path.width;
        drawCurve(ctx, path);
        break;
      case 'sea-route':
        ctx.setLineDash(seaRouteDash(path.width));
        ctx.strokeStyle = palette.seaRoute;
        ctx.lineWidth = path.width;
        drawCurve(ctx, path);
        break;
      case 'river':
        ctx.setLineDash([]);
        ctx.strokeStyle = palette.river;
        drawRiver(ctx, path);
        break;
    }
  } finally {
    ctx.restore();
  }
}

/** Draws in array order, so the last path ends up on top. */
export function drawPaths(ctx: PathContext, paths: readonly PlacedPath[], theme?: MapTheme): void {
  for (const path of paths) drawPath(ctx, path, theme);
}
