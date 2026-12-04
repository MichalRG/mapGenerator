import type { CoastlineGeometry } from './coastline';
import type { CoastlineContext } from './coastline-render';
import { addLandAreaPath, hasLandArea } from './land-area-path';
import type { PaperLook } from './paper-look';
import { drawPaperGrain, type PaperLookContext } from './paper-look-render';
import { TEXTURE_OPACITY, type TextureArea } from './textures';
import type { WaterTextureAreas } from './water-textures';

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

/**
 * The built-in water textures, as whole-map fills: `sea` over the whole water area (the map minus the
 * smoothed land, lakes included), then `water` over the lakes (that area within the `lakes` rectangles).
 * A null fill leaves its area untextured; without `water` the sea texture stays off the Water cells.
 */
export interface WaterTextureFills extends WaterTextureAreas {
  readonly sea: TextureFill | null;
  readonly water: TextureFill | null;
}

/**
 * Which water textures can be drawn. Without smoothed land (an all-Land map, a capped or empty
 * geometry) the water clip is the whole map, so the sea texture is drawn only on a map without Land
 * and the lake texture not at all.
 */
export function waterTextureParts(geometry: CoastlineGeometry, fills: WaterTextureFills): { sea: boolean; lakes: boolean } {
  const land = hasLandArea(geometry);
  return {
    sea: !!fills.sea && fills.hasSea && (land || !fills.hasLand),
    lakes: !!fills.water && fills.lakes.length > 0 && land,
  };
}

/** Draws the water textures inside the clip of the water area, edges following the smoothed coastline. */
export function drawWaterTextures(ctx: CoastlineContext, geometry: CoastlineGeometry, fills: WaterTextureFills): void {
  const parts = waterTextureParts(geometry, fills);
  if (!parts.sea && !parts.lakes) return;
  ctx.save();
  try {
    ctx.beginPath();
    // The same path as the A2 sea texture, so the edges follow the smoothed coastline.
    addLandAreaPath(ctx, geometry, true);
    ctx.clip('evenodd');
    if (parts.sea && fills.sea) {
      if (!fills.water && fills.waterCells.length > 0) {
        // Only the sea is textured: keep the sea texture off the Water cells (not their grown halo, so
        // open sea beside them stays textured). The cell rectangles never overlap, so the map
        // rectangle plus them, even-odd, is the map minus the Water cells.
        ctx.save();
        try {
          ctx.beginPath();
          ctx.rect(0, 0, geometry.width, geometry.height);
          for (const rect of fills.waterCells) ctx.rect(rect.x, rect.y, rect.width, rect.height);
          ctx.clip('evenodd');
          fills.sea();
        } finally {
          ctx.restore();
        }
      } else fills.sea();
    }
    if (!parts.lakes || !fills.water) return;
    ctx.beginPath();
    for (const rect of fills.lakes) ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    fills.water();
  } finally {
    ctx.restore();
  }
}
