import type { Point } from './coordinates';
import { buildRiverBand, pathSegments } from './path-geometry';
import { isPathKind, type PlacedPath } from './paths';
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
  | 'fill'
  | 'fillStyle'
  | 'closePath'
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

/** Traces a compound footprint for a nonzero fill or an editor outline. */
export function traceRiverRings(
  ctx: Pick<PathContext, 'beginPath' | 'moveTo' | 'lineTo' | 'closePath'>,
  rings: readonly (readonly Point[])[],
): void {
  ctx.beginPath();
  for (const ring of rings) {
    if (ring.length === 0) continue;
    ctx.moveTo(ring[0].x, ring[0].y);
    for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].x, ring[i].y);
    ctx.closePath();
  }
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

/** Draws one path in the theme colours (default Coloured: ROAD_COLOR, SEA_ROUTE_COLOR, RIVER_COLOR). */
export function drawPath(
  ctx: PathContext,
  path: PlacedPath,
  theme?: MapTheme,
): void {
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
      case 'river': {
        const band = buildRiverBand(path);
        if (!band) break;
        ctx.fillStyle = palette.ink;
        traceRiverRings(ctx, band.outer);
        ctx.fill();
        ctx.fillStyle = palette.river;
        traceRiverRings(ctx, band.water);
        ctx.fill();
        break;
      }
    }
  } finally {
    ctx.restore();
  }
}

/** Draws in array order, so the last path ends up on top. */
export function drawPaths(
  ctx: PathContext,
  paths: readonly PlacedPath[],
  theme?: MapTheme,
): void {
  for (const path of paths) drawPath(ctx, path, theme);
}
