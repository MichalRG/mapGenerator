import type { Point } from './coordinates';
import { TerrainCode } from './catalog';
import { riverMouthCell, type RiverMouthTerrain } from './river-mouth';
import {
  buildRiverBand,
  buildRiverMouthBand,
  compactConsecutivePoints,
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
 * Path drawing shared by the canvas and the image and SVG exports.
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

export type GradientPathContext = PathContext &
  Pick<CanvasRenderingContext2D, 'createLinearGradient' | 'clip'>;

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
): void;
export function drawPath(
  ctx: GradientPathContext,
  path: PlacedPath,
  theme: MapTheme | undefined,
  terrain: RiverMouthTerrain,
): void;
export function drawPath(
  ctx: PathContext,
  path: PlacedPath,
  theme?: MapTheme,
  terrain?: RiverMouthTerrain,
): void {
  paintPath(ctx, path, theme, terrain);
}

function paintPath(
  ctx: PathContext,
  path: PlacedPath,
  theme?: MapTheme,
  terrain?: RiverMouthTerrain,
): void {
  if (!isPathKind(path.kind)) throw new Error('unknown path kind');
  if (path.kind !== 'river') {
    path = {
      ...path,
      points: compactConsecutivePoints(path.points),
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
        const cell = terrain
          ? riverMouthCell(terrain, path.points[path.points.length - 1])
          : -1;
        const receiving = terrain?.terrain[cell];
        if (receiving === TerrainCode.Sea || receiving === TerrainCode.Water) {
          requireGradientContext(ctx);
          drawRiverMouth(
            ctx,
            path,
            color,
            palette.ink,
            palette.terrainColors[receiving],
          );
          break;
        }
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
): void;
export function drawPaths(
  ctx: GradientPathContext,
  paths: readonly PlacedPath[],
  theme: MapTheme | undefined,
  terrain: RiverMouthTerrain,
): void;
export function drawPaths(
  ctx: PathContext,
  paths: readonly PlacedPath[],
  theme?: MapTheme,
  terrain?: RiverMouthTerrain,
): void {
  for (const path of paths) paintPath(ctx, path, theme, terrain);
}

function requireGradientContext(
  ctx: PathContext,
): asserts ctx is GradientPathContext {
  if (
    typeof Reflect.get(ctx, 'createLinearGradient') !== 'function' ||
    typeof Reflect.get(ctx, 'clip') !== 'function'
  ) {
    throw new Error('river mouths require linear gradients and clipping');
  }
}

function drawRiverMouth(
  ctx: GradientPathContext,
  path: PlacedPath,
  color: string,
  ink: string,
  receiving: string,
): void {
  const band = buildRiverMouthBand(path, 2 * path.width);
  if (!band) return;
  const gradient = (from: string) => {
    const paint = ctx.createLinearGradient(
      band.start.x,
      band.start.y,
      band.end.x,
      band.end.y,
    );
    paint.addColorStop(0, from);
    paint.addColorStop(1, receiving);
    return paint;
  };
  ctx.fillStyle = ink;
  traceRiverRings(ctx, band.body.outer);
  ctx.fill();
  ctx.save();
  try {
    traceRiverRings(ctx, band.terminal.outer);
    ctx.clip();
    ctx.strokeStyle = gradient(ink);
    ctx.setLineDash([]);
    ctx.lineWidth = path.width * 2;
    ctx.beginPath();
    ctx.moveTo(band.centreline[0].x, band.centreline[0].y);
    for (let i = 1; i < band.centreline.length; i++) {
      ctx.lineTo(band.centreline[i].x, band.centreline[i].y);
    }
    ctx.stroke();
  } finally {
    ctx.restore();
  }
  ctx.fillStyle = color;
  traceRiverRings(ctx, band.body.water);
  ctx.fill();
  ctx.fillStyle = gradient(color);
  traceRiverRings(ctx, band.terminal.water);
  ctx.fill();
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
