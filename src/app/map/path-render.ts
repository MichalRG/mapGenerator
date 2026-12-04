import type { Point } from './coordinates';
import { TerrainCode } from './catalog';
import { drawCliff } from './cliff-render';
import { riverMouthCell, type RiverMouthTerrain } from './river-mouth';
import { projectWaterColors } from './water-textures';
import {
  buildRiverBand,
  buildRiverEstuaryBand,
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

export { CLIFF_FACE_COLOR, RIVER_COLOR, ROAD_COLOR, SEA_ROUTE_COLOR } from './path-colors';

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
      case 'cliff':
        drawCliff(ctx, path, palette.ink, color);
        break;
      case 'river': {
        if (receivingTerrain(path, terrain) !== undefined) {
          requireGradientContext(ctx);
        }
        const river = prepareRiver(path, theme, terrain);
        if (!river) break;
        drawRiverBanks(ctx, river, palette.ink);
        drawRiverWater(ctx, river.water);
        break;
      }
    }
  } finally {
    ctx.restore();
  }
}

/** Draws river banks before the first drawable river, then water and strokes in array order. */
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
  const water = new Map<number, RiverWater | null>();
  let banksPainted = false;
  const ink = mapThemePalette(theme).ink;
  for (let i = 0; i < paths.length; i++) {
    const path = paths[i];
    if (path.kind !== 'river') {
      paintPath(ctx, path, theme, terrain);
      continue;
    }
    if (banksPainted) {
      const fill = water.has(i)
        ? water.get(i)
        : prepareRiver(path, theme, terrain)?.water;
      water.delete(i);
      if (fill) paintRiverWater(ctx, fill);
      continue;
    }
    const first = prepareRiver(path, theme, terrain);
    if (!first) continue;
    banksPainted = true;
    let cachedVertices = 0;
    ctx.save();
    try {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      drawRiverBanks(ctx, first, ink);
      for (let j = i + 1; j < paths.length; j++) {
        if (paths[j].kind !== 'river') continue;
        const river = prepareRiver(paths[j], theme, terrain);
        if (!river) {
          water.set(j, null);
          continue;
        }
        ctx.save();
        try {
          drawRiverBanks(ctx, river, ink);
        } finally {
          ctx.restore();
        }
        const vertices = waterVertices(river.water);
        if (cachedVertices + vertices <= RIVER_WATER_VERTEX_BUDGET) {
          water.set(j, river.water);
          cachedVertices += vertices;
        }
      }
      // Keeping the first river in one scope preserves standalone and single-river traces.
      drawRiverWater(ctx, first.water);
    } finally {
      ctx.restore();
    }
  }
}

const RIVER_WATER_VERTEX_BUDGET = 65_536;

interface RiverWater {
  readonly color: string;
  readonly rings: readonly (readonly Point[])[];
  readonly cover?: readonly {
    readonly rings: readonly (readonly Point[])[];
    readonly alpha: number;
    readonly progress?: number;
  }[];
  readonly mouth?: {
    readonly rings: readonly (readonly Point[])[];
    readonly start: Point;
    readonly end: Point;
    readonly receiving: string;
  };
}

interface PreparedRiver {
  readonly outer: readonly (readonly Point[])[];
  readonly water: RiverWater;
  readonly terminalBanks?: {
    readonly outer: readonly (readonly Point[])[];
    readonly centreline: readonly Point[];
    readonly width: number;
  };
}

function receivingTerrain(
  path: PlacedPath,
  terrain?: RiverMouthTerrain,
): typeof TerrainCode.Sea | typeof TerrainCode.Water | undefined {
  const cell = terrain
    ? riverMouthCell(terrain, path.points[path.points.length - 1])
    : -1;
  const receiving = terrain?.terrain[cell];
  return receiving === TerrainCode.Sea || receiving === TerrainCode.Water
    ? receiving
    : undefined;
}

/** The colour of the receiving water: the custom Sea or Water colour of the project, else the theme's. */
function receivingColor(
  theme: MapTheme | undefined,
  receiving: typeof TerrainCode.Sea | typeof TerrainCode.Water,
  terrain: RiverMouthTerrain | undefined,
): string {
  const area = receiving === TerrainCode.Sea ? 'sea' : 'water';
  const custom = projectWaterColors(terrain as { settings?: unknown } | undefined)?.[area];
  return custom ?? mapThemePalette(theme).terrainColors[receiving];
}

function prepareRiver(
  path: PlacedPath,
  theme?: MapTheme,
  terrain?: RiverMouthTerrain,
): PreparedRiver | null {
  if (path.points.length < 2) return null;
  const color = path.color
    ? theme === 'monochrome'
      ? greyscaleColor(path.color)
      : path.color
    : pathThemeColor('river', theme);
  const receiving = receivingTerrain(path, terrain);
  if (receiving !== undefined) {
    const estuary = terrain ? buildRiverEstuaryBand(path, terrain) : null;
    if (estuary) {
      return {
        outer: estuary.outer,
        water: {
          color,
          rings: estuary.water,
          cover: estuary.cover,
          mouth: estuary.fade
            ? {
                ...estuary.fade,
                receiving: receivingColor(theme, estuary.receiving, terrain),
              }
            : undefined,
        },
      };
    }
    const band = buildRiverMouthBand(path, 2 * path.width);
    return band
      ? {
          outer: band.body.outer,
          water: {
            color,
            rings: band.body.water,
            mouth: {
              rings: band.terminal.water,
              start: band.start,
              end: band.end,
              receiving: receivingColor(theme, receiving, terrain),
            },
          },
          terminalBanks: {
            outer: band.terminal.outer,
            centreline: band.centreline,
            width: path.width * 2,
          },
        }
      : null;
  }
  const band = buildRiverBand(path);
  return band
    ? { outer: band.outer, water: { color, rings: band.water } }
    : null;
}

function waterVertices(water: RiverWater): number {
  return (
    water.rings.reduce((count, ring) => count + ring.length, 0) +
    (water.cover?.reduce(
      (count, cover) =>
        count + cover.rings.reduce((sum, ring) => sum + ring.length, 0),
      0,
    ) ?? 0) +
    (water.mouth?.rings.reduce((count, ring) => count + ring.length, 0) ?? 0)
  );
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

function riverGradient(
  ctx: GradientPathContext,
  mouth: NonNullable<RiverWater['mouth']>,
  from: string,
): CanvasGradient {
  const paint = ctx.createLinearGradient(
    mouth.start.x,
    mouth.start.y,
    mouth.end.x,
    mouth.end.y,
  );
  paint.addColorStop(0, from);
  paint.addColorStop(1, mouth.receiving);
  return paint;
}

function drawRiverBanks(
  ctx: PathContext,
  river: PreparedRiver,
  ink: string,
): void {
  const terminal = river.terminalBanks;
  const mouth = river.water.mouth;
  if (mouth) requireGradientContext(ctx);
  ctx.fillStyle = ink;
  traceRiverRings(ctx, river.outer);
  ctx.fill();
  if (!terminal || !mouth) return;
  requireGradientContext(ctx);
  ctx.save();
  try {
    traceRiverRings(ctx, terminal.outer);
    ctx.clip();
    ctx.strokeStyle = riverGradient(ctx, mouth, ink);
    ctx.setLineDash([]);
    ctx.lineWidth = terminal.width;
    ctx.beginPath();
    ctx.moveTo(terminal.centreline[0].x, terminal.centreline[0].y);
    for (let i = 1; i < terminal.centreline.length; i++) {
      ctx.lineTo(terminal.centreline[i].x, terminal.centreline[i].y);
    }
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function drawRiverWater(ctx: PathContext, water: RiverWater): void {
  ctx.fillStyle = water.color;
  traceRiverRings(ctx, water.rings);
  ctx.fill();
  if (water.cover) {
    const alpha = Reflect.get(ctx, 'globalAlpha');
    for (const cover of water.cover) {
      ctx.fillStyle =
        cover.progress !== undefined && water.mouth
          ? blendRiverColor(water.color, water.mouth.receiving, cover.progress)
          : water.color;
      if (typeof alpha === 'number')
        Reflect.set(ctx, 'globalAlpha', alpha * cover.alpha);
      traceRiverRings(ctx, cover.rings);
      ctx.fill();
    }
    if (typeof alpha === 'number') Reflect.set(ctx, 'globalAlpha', alpha);
  }
  if (!water.mouth) return;
  requireGradientContext(ctx);
  ctx.fillStyle = riverGradient(ctx, water.mouth, water.color);
  traceRiverRings(ctx, water.mouth.rings);
  const alpha = Reflect.get(ctx, 'globalAlpha');
  // Keep the theme-colour fade faint over textured water and the lighter Soft coast shallows.
  if (water.cover && typeof alpha === 'number')
    Reflect.set(ctx, 'globalAlpha', alpha * 0.02);
  try {
    ctx.fill();
  } finally {
    if (typeof alpha === 'number') Reflect.set(ctx, 'globalAlpha', alpha);
  }
}

function blendRiverColor(from: string, to: string, progress: number): string {
  const channels = [1, 3, 5].map((offset) => {
    const a = parseInt(from.slice(offset, offset + 2), 16);
    const b = parseInt(to.slice(offset, offset + 2), 16);
    return Math.round(a + (b - a) * progress)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${channels.join('')}`;
}

function paintRiverWater(ctx: PathContext, water: RiverWater): void {
  ctx.save();
  try {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawRiverWater(ctx, water);
  } finally {
    ctx.restore();
  }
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
