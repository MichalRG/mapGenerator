import type { CoastFringeCell, CoastRgb, CoastlineGeometry } from './coastline';
import { addLandAreaPath } from './land-area-path';
import { INK } from './symbol-art';
import type { PaperLook } from './paper-look';
import { drawInnerShading, drawPaperGrain, drawRipples, type PaperLookContext } from './paper-look-render';
import { drawPaperSurface, hasTextureFills, type TextureFills } from './texture-render';
import { mapThemePalette, type MapTheme } from './themes';

export type { PaperLookContext } from './paper-look-render';

/**
 * Coastline drawing shared by the canvas and the PNG export. Pure TypeScript: no DOM globals,
 * no Path2D and nothing asynchronous. It only calls context methods and writes style properties;
 * it never reads a property value, never uses a return value and never transforms the context,
 * so everything is drawn in map units.
 *
 * Order: a clip to the map rectangle; the Land fringe cells in their neighbour colour outside the
 * smoothed land; the non-Land fringe cells in their Land colour inside it; then the ink outline.
 */

/** The subset of CanvasRenderingContext2D that coastline drawing uses. */
export type CoastlineContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'beginPath'
  | 'rect'
  | 'moveTo'
  | 'lineTo'
  | 'closePath'
  | 'clip'
  | 'fill'
  | 'stroke'
  | 'setLineDash'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineJoin'
  | 'lineCap'
>;

/** Outline width in map units, so it scales with the map like path widths. */
export const COASTLINE_WIDTH = 1.5;
export const COASTLINE_COLOR = INK;

function hex2(value: number): string {
  const v = Math.max(0, Math.min(255, Math.round(value)));
  return v.toString(16).padStart(2, '0');
}

/** Lowercase '#rrggbb'. */
export function coastlineFillStyle(rgb: CoastRgb): string {
  return `#${hex2(rgb[0])}${hex2(rgb[1])}${hex2(rgb[2])}`;
}

/** Fringe cells of one fill colour, in fringe order. */
interface FillBatch {
  readonly style: string;
  readonly cells: readonly CoastFringeCell[];
}

/** The fringe split into the outside and inside groups, each batched by colour. */
interface FillPlan {
  readonly outside: readonly FillBatch[];
  readonly inside: readonly FillBatch[];
}

// The canvas redraws the same cached geometry on every pan, zoom and resize frame, so the grouping
// and colour formatting are done once per fringe array. Geometry is immutable (readonly types), and
// buildCoastline returns a fresh fringe array for every build.
const fillPlans = new WeakMap<readonly CoastFringeCell[], FillPlan>();

/** Batches cells by colour in order of first appearance, so same-colour neighbours show no seam. */
function batchByColour(cells: readonly CoastFringeCell[]): FillBatch[] {
  const groups = new Map<string, CoastFringeCell[]>();
  for (const cell of cells) {
    const style = coastlineFillStyle(cell.rgb);
    const group = groups.get(style);
    if (group) group.push(cell);
    else groups.set(style, [cell]);
  }
  return Array.from(groups, ([style, group]) => ({ style, cells: group }));
}

function fillPlan(fringe: readonly CoastFringeCell[]): FillPlan {
  let plan = fillPlans.get(fringe);
  if (!plan) {
    plan = {
      outside: batchByColour(fringe.filter((cell) => cell.side === 'outside')),
      inside: batchByColour(fringe.filter((cell) => cell.side === 'inside')),
    };
    fillPlans.set(fringe, plan);
  }
  return plan;
}

function fillGroup(
  ctx: CoastlineContext,
  geometry: CoastlineGeometry,
  batches: readonly FillBatch[],
  outsideLand: boolean,
): void {
  if (batches.length === 0) return;
  ctx.save();
  try {
    ctx.beginPath();
    // Even-odd over the map rectangle plus the land rings is the map minus the smoothed land.
    addLandAreaPath(ctx, geometry, outsideLand);
    ctx.clip('evenodd');
    for (const batch of batches) {
      ctx.fillStyle = batch.style;
      ctx.beginPath();
      for (const cell of batch.cells) ctx.rect(cell.x, cell.y, cell.width, cell.height);
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}

/** The ink outline of every contour, in the theme ink. */
function strokeOutline(ctx: CoastlineContext, geometry: CoastlineGeometry, theme: MapTheme | undefined): void {
  const { contours } = geometry;
  if (contours.length === 0) return;
  ctx.setLineDash([]);
  ctx.strokeStyle = mapThemePalette(theme).ink;
  ctx.lineWidth = COASTLINE_WIDTH;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const contour of contours) {
    const p = contour.points;
    if (p.length < 4) continue;
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i + 1 < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    if (contour.closed) ctx.closePath();
  }
  ctx.stroke();
}

/**
 * The outline is stroked in the theme ink (Coloured: COASTLINE_COLOR); fills use the geometry's fringe rgb.
 *
 * With a paper look (P1 THEME T2, Parchment and Monochrome) the order inside the map clip is: the
 * fringe fills, the grain (through `drawGrain` when given, else the pure drawPaperGrain), the inner
 * shading, the ripples, then the ink outline. The grain is drawn even when the map has no coastline.
 * Without a look (null or undefined) the drawing is exactly the three-argument one.
 *
 * Imported textures (A2) come as fills per area in `textures`, used only with a paper look: they take
 * the place of the grain on their area (see drawPaperSurface). Without any fill the drawing is exactly
 * the five-argument one.
 */
export function drawCoastline(ctx: CoastlineContext, geometry: CoastlineGeometry, theme?: MapTheme): void;
export function drawCoastline(
  ctx: PaperLookContext,
  geometry: CoastlineGeometry,
  theme: MapTheme | undefined,
  look: PaperLook | null | undefined,
  drawGrain?: () => void,
  textures?: TextureFills | null,
): void;
export function drawCoastline(
  ctx: CoastlineContext,
  geometry: CoastlineGeometry,
  theme?: MapTheme,
  look?: PaperLook | null,
  drawGrain?: () => void,
  textures?: TextureFills | null,
): void {
  if (look) {
    drawWithPaperLook(ctx as PaperLookContext, geometry, theme, look, drawGrain, textures);
    return;
  }
  const { contours, fillRings, fringe } = geometry;
  // Nothing to draw touches no context member at all.
  if (contours.length === 0 && fillRings.length === 0 && fringe.length === 0) return;
  const { outside, inside } = fillPlan(fringe);
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(0, 0, geometry.width, geometry.height);
    ctx.clip();
    fillGroup(ctx, geometry, outside, true);
    fillGroup(ctx, geometry, inside, false);
    strokeOutline(ctx, geometry, theme);
  } finally {
    ctx.restore();
  }
}

function drawWithPaperLook(
  ctx: PaperLookContext,
  geometry: CoastlineGeometry,
  theme: MapTheme | undefined,
  look: PaperLook,
  drawGrain: (() => void) | undefined,
  textures: TextureFills | null | undefined,
): void {
  const { outside, inside } = fillPlan(geometry.fringe);
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(0, 0, geometry.width, geometry.height);
    ctx.clip();
    fillGroup(ctx, geometry, outside, true);
    fillGroup(ctx, geometry, inside, false);
    if (hasTextureFills(textures)) drawPaperSurface(ctx, geometry, look, drawGrain, textures);
    else if (drawGrain) drawGrain();
    else drawPaperGrain(ctx, look.grain, look.width, look.height);
    drawInnerShading(ctx, geometry, look);
    drawRipples(ctx, look);
    strokeOutline(ctx, geometry, theme);
  } finally {
    ctx.restore();
  }
}
