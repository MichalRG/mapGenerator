import type { CoastlineGeometry } from './coastline';
import type { CoastlineContext } from './coastline-render';
import { RIPPLE_WIDTH, type PaperGrain, type PaperLook } from './paper-look';

/**
 * Paper look drawing (P1 THEME T2), shared by the canvas and Export PNG. Pure TypeScript: these
 * functions only call context methods and write properties; they never read a property, never use a
 * return value and never transform the context, so everything is drawn in map units. Without a grain
 * or look they touch no context member at all. fillRect is used only by the grain.
 */

/** The subset of CanvasRenderingContext2D that the paper look and the coastline drawing use. */
export type PaperLookContext = CoastlineContext & Pick<CanvasRenderingContext2D, 'fillRect' | 'globalAlpha'>;

/** The grain speckles, tile after tile from the map origin; a speckle crossing the map edge is skipped. */
export function drawPaperGrain(ctx: PaperLookContext, grain: PaperGrain | null | undefined, width: number, height: number): void {
  if (!grain) return;
  const tile = grain.tileSize;
  if (!(tile > 0) || !(width > 0) || !(height > 0)) return;
  ctx.save();
  try {
    for (const batch of grain.batches) {
      const rects = batch.rects;
      if (rects.length === 0) continue;
      // Every batch sets its own colour and opacity, so a batch never depends on an earlier one.
      ctx.fillStyle = grain.color;
      ctx.globalAlpha = batch.opacity;
      for (let ty = 0; ty < height; ty += tile) {
        for (let tx = 0; tx < width; tx += tile) {
          for (let k = 0; k + 3 < rects.length; k += 4) {
            const x = tx + rects[k];
            const y = ty + rects[k + 1];
            const w = rects[k + 2];
            const h = rects[k + 3];
            if (x + w > width || y + h > height) continue;
            ctx.fillRect(x, y, w, h);
          }
        }
      }
    }
  } finally {
    ctx.restore();
  }
}

/**
 * The inner shading: nested wide strokes of the look's shading lines (D4: the coastline contours
 * resampled and smoothed, see shading-lines.ts) in the theme ink, clipped to the smoothed land
 * (even-odd, so lakes are holes). Butt caps keep the band from running along the frame
 * where an open contour ends on it.
 */
export function drawInnerShading(
  ctx: PaperLookContext,
  geometry: CoastlineGeometry,
  look: PaperLook | null | undefined,
): void {
  if (!look || !geometry) return;
  const { contours, fillRings } = geometry;
  if (contours.length === 0 || fillRings.length === 0 || look.shading.length === 0) return;
  const lines = look.shadingLines;
  if (!lines || lines.length === 0) return;
  ctx.save();
  try {
    ctx.beginPath();
    for (const ring of fillRings) {
      if (ring.length < 2) continue;
      ctx.moveTo(ring[0], ring[1]);
      for (let i = 2; i + 1 < ring.length; i += 2) ctx.lineTo(ring[i], ring[i + 1]);
      ctx.closePath();
    }
    ctx.clip('evenodd');
    ctx.setLineDash([]);
    ctx.strokeStyle = look.inkColor;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    for (const step of look.shading) {
      ctx.globalAlpha = step.opacity;
      ctx.lineWidth = 2 * step.reach;
      ctx.beginPath();
      for (const line of lines) {
        const p = line.points;
        if (p.length < 4) continue;
        ctx.moveTo(p[0], p[1]);
        for (let i = 2; i + 1 < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
        if (line.closed) ctx.closePath();
      }
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

/** The ripple lines: one thin solid stroke per distance level in the theme sea-route colour. */
export function drawRipples(ctx: PaperLookContext, look: PaperLook | null | undefined): void {
  if (!look) return;
  if (!look.ripples.some((level) => level.lines.some((line) => line.points.length >= 4))) return;
  ctx.save();
  try {
    ctx.setLineDash([]);
    ctx.strokeStyle = look.rippleColor;
    ctx.lineWidth = RIPPLE_WIDTH;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const level of look.ripples) {
      if (!level.lines.some((line) => line.points.length >= 4)) continue;
      ctx.globalAlpha = level.opacity;
      ctx.beginPath();
      for (const line of level.lines) {
        const p = line.points;
        if (p.length < 4) continue;
        ctx.moveTo(p[0], p[1]);
        for (let i = 2; i + 1 < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
        if (line.closed) ctx.closePath();
      }
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}
