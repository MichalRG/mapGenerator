import type { CoastlineGeometry } from './coastline';
import { addLandAreaPath, hasLandArea } from './land-area-path';
import type { PaperLook } from './paper-look';
import { drawPaperGrain, type PaperLookContext } from './paper-look-render';
import { TEXTURE_OPACITY, type TextureArea } from './textures';

/**
 * Imported texture drawing (P1 ASSET A2), shared by the canvas and Export PNG. Pure TypeScript: no DOM,
 * Path2D or Image. A texture reaches this module as a fill callback that paints the whole map with the
 * texture tiled from the map origin (the canvas and the PNG build it from a CanvasPattern); this module
 * sets up the clip of the area and the blend around it. Blend: source-over at TEXTURE_OPACITY. Every
 * area is its own save/restore block, so nothing it changes leaks into the drawing that follows.
 */

/** Paints the whole map with one texture; called inside the clip of its area. */
export type TextureFill = () => void;

/** The texture fills per area; null or absent means the area keeps the procedural grain. */
export interface TextureFills {
  readonly land?: TextureFill | null;
  readonly sea?: TextureFill | null;
}

export function hasTextureFills(fills: TextureFills | null | undefined): fills is TextureFills {
  return !!fills && (typeof fills.land === 'function' || typeof fills.sea === 'function');
}

/** Clips to an area: 'land' is the smoothed land (even-odd, lakes are holes), 'sea' the map minus it. */
function clipArea(ctx: PaperLookContext, geometry: CoastlineGeometry, area: TextureArea): void {
  ctx.beginPath();
  // The same path as the coastline fringe fills, so texture edges and fringe edges always match.
  addLandAreaPath(ctx, geometry, area === 'sea');
  ctx.clip('evenodd');
}

/** One texture over one area, at the fixed opacity. */
export function drawTextureArea(ctx: PaperLookContext, geometry: CoastlineGeometry, area: TextureArea, fill: TextureFill): void {
  ctx.save();
  try {
    clipArea(ctx, geometry, area);
    ctx.globalAlpha = TEXTURE_OPACITY;
    fill();
  } finally {
    ctx.restore();
  }
}

function drawAreaGrain(
  ctx: PaperLookContext,
  geometry: CoastlineGeometry,
  area: TextureArea,
  look: PaperLook,
  drawGrain: (() => void) | undefined,
): void {
  ctx.save();
  try {
    clipArea(ctx, geometry, area);
    if (drawGrain) drawGrain();
    else drawPaperGrain(ctx, look.grain, look.width, look.height);
  } finally {
    ctx.restore();
  }
}

/**
 * The paper surface with textures, in place of the single grain call: the land texture (only when
 * the map has smoothed land), then the sea texture, then the grain on the area without a texture.
 */
export function drawPaperSurface(
  ctx: PaperLookContext,
  geometry: CoastlineGeometry,
  look: PaperLook,
  drawGrain: (() => void) | undefined,
  fills: TextureFills,
): void {
  const hasLand = hasLandArea(geometry);
  const land = typeof fills.land === 'function' ? fills.land : null;
  const sea = typeof fills.sea === 'function' ? fills.sea : null;
  if (land && hasLand) drawTextureArea(ctx, geometry, 'land', land);
  if (sea) drawTextureArea(ctx, geometry, 'sea', sea);
  if (!sea) drawAreaGrain(ctx, geometry, 'sea', look, drawGrain);
  else if (!land && hasLand) drawAreaGrain(ctx, geometry, 'land', look, drawGrain);
}

/**
 * The paper surface of one area alone (P1 LAYERS L1, when the other terrain layer is hidden): its
 * texture when a fill is given, otherwise the grain, clipped to the area. The land area is skipped on
 * a map without smoothed land, as in drawPaperSurface.
 */
export function drawPaperArea(
  ctx: PaperLookContext,
  geometry: CoastlineGeometry,
  area: TextureArea,
  look: PaperLook,
  drawGrain: (() => void) | undefined,
  fill?: TextureFill | null,
): void {
  if (area === 'land' && !hasLandArea(geometry)) return;
  if (typeof fill === 'function') drawTextureArea(ctx, geometry, area, fill);
  else drawAreaGrain(ctx, geometry, area, look, drawGrain);
}
