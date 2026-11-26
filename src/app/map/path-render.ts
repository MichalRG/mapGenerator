import type { Point } from './coordinates';
import {
  buildRiverBand,
  pathSegments,
  sampleStyledPath,
} from './path-geometry';
import { defaultPathLineStyle, isPathKind, type PlacedPath } from './paths';
import {
  greyscaleColor,
  mapThemePalette,
  pathThemeColor,
  type MapTheme,
} from './themes';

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
  if (path.kind !== 'river') {
    path = {
      ...path,
      points: path.points.filter(
        (p, i, points) =>
          i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y,
      ),
    };
  }
  if (path.points.length < 2) return;
  // An omitted theme gives the Coloured palette, whose colours are the path-colors constants.
  const palette = mapThemePalette(theme);
  const color = path.color
    ? theme === 'monochrome'
      ? greyscaleColor(path.color)
      : path.color
    : pathThemeColor(path.kind, theme);
  ctx.save();
  try {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    switch (path.kind) {
      case 'road':
      case 'sea-route':
        ctx.strokeStyle = color;
        ctx.lineWidth = path.width;
        {
          const style = path.lineStyle ?? defaultPathLineStyle(path.kind);
          ctx.setLineDash(
            style === 'dashed'
              ? seaRouteDash(path.width)
              : style === 'dotted'
                ? [0, 2 * path.width]
                : [],
          );
          if (style === 'slashes' || style === 'double')
            drawDecorated(ctx, path, style);
          else drawCurve(ctx, path);
        }
        break;
      case 'river': {
        const band = buildRiverBand(path);
        if (!band) break;
        ctx.fillStyle = palette.ink;
        traceRiverRings(ctx, band.outer);
        ctx.fill();
        ctx.fillStyle = color;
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

function drawDecorated(
  ctx: PathContext,
  path: PlacedPath,
  style: 'slashes' | 'double',
): void {
  const points = sampleStyledPath(path);
  if (points.length < 2) return;
  const segments = points.slice(1).map((b, i) => {
    const a = points[i],
      length = Math.hypot(b.x - a.x, b.y - a.y);
    return { a, b, length, x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  });
  const total = segments.reduce((sum, s) => sum + s.length, 0);
  const width = path.width;
  ctx.lineWidth = width * (style === 'double' ? 0.25 : 0.15);
  ctx.beginPath();
  if (style === 'slashes') {
    const interval = Math.max(width * 2, total / 2047);
    let target = Math.min(width, total / 2),
      traveled = 0;
    for (const s of segments) {
      while (target <= traveled + s.length) {
        const t = (target - traveled) / s.length;
        const x = s.a.x + (s.b.x - s.a.x) * t,
          y = s.a.y + (s.b.y - s.a.y) * t;
        const dx = width * (s.x * 0.2 - s.y * 0.375);
        const dy = width * (s.y * 0.2 + s.x * 0.375);
        ctx.moveTo(x - dx, y - dy);
        ctx.lineTo(x + dx, y + dy);
        target += interval;
      }
      traveled += s.length;
    }
  } else {
    for (const side of [-1, 1]) {
      let previous: (typeof segments)[number] | undefined;
      for (const s of segments) {
        const offset = side * width * 0.375;
        const x = s.a.x - s.y * offset,
          y = s.a.y + s.x * offset;
        if (!previous || previous.x * s.x + previous.y * s.y < -0.95)
          ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        ctx.lineTo(s.b.x - s.y * offset, s.b.y + s.x * offset);
        previous = s;
      }
    }
  }
  ctx.stroke();
}
