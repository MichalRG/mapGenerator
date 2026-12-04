import type { CoastlineGeometry } from './coastline';
import { addLandAreaPath, hasLandArea } from './land-area-path';
import { mapThemePalette, type MapTheme } from './themes';
import type { WildsDustBatch } from './wilds';

/**
 * Wilds drawing, shared by the canvas and every export through the coastline drawing. Pure TypeScript:
 * it only calls context methods and writes style properties, in map units. Batched: one fill per dust
 * layer and grit alpha, one fill for every speck and one stroke for every tuft, whatever the number of cells.
 */

/** The subset of CanvasRenderingContext2D that Wilds drawing uses. */
export type WildsContext = Pick<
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

export const WILDS_TUFT_ALPHA = 0.75;
export const WILDS_TUFT_WIDTH = 0.6;

/**
 * The dark muddy olive-brown of the dust: olive in Coloured, sepia on Parchment (muted on tinted), grey in
 * Monochrome. Each is darker (by Rec. 601 luminance) than every Land and biome colour of its theme, so
 * the dust dirties the ground and never lightens it.
 */
export function wildsDustColor(theme: MapTheme | undefined): string {
  switch (theme) {
    case 'parchment':
      return '#6b5638';
    case 'parchment-tinted':
      return '#655a40';
    case 'monochrome':
      return '#4a4a4a';
    default:
      return '#4e472b';
  }
}

function rgba(hex: string, alpha: number): string {
  const rgb = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return `rgba(${rgb.join(',')},${alpha})`;
}

/**
 * Draws the geometry's Wilds overlay inside the smoothed land (or unclipped on a map without a coast):
 * the dust batches in ascending alpha, then the specks and the tufts in the theme ink. Without an
 * overlay it touches nothing.
 */
export function drawWilds(ctx: WildsContext, geometry: CoastlineGeometry, theme: MapTheme | undefined): void {
  const wilds = geometry.wilds;
  if (!wilds) return;
  ctx.save();
  try {
    if (hasLandArea(geometry)) {
      ctx.beginPath();
      addLandAreaPath(ctx, geometry, false);
      ctx.clip('evenodd');
    }
    const dust = wildsDustColor(theme);
    drawBatches(ctx, wilds.dust, dust);
    drawBatches(ctx, wilds.grit, dust);
    const ink = rgba(mapThemePalette(theme).ink, WILDS_TUFT_ALPHA);
    if (wilds.specks.length > 0) {
      ctx.fillStyle = ink;
      ctx.beginPath();
      addRects(ctx, wilds.specks);
      ctx.fill();
    }
    if (wilds.tufts.length > 0) {
      ctx.setLineDash([]);
      ctx.strokeStyle = ink;
      ctx.lineWidth = WILDS_TUFT_WIDTH;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      const t = wilds.tufts;
      for (let i = 0; i + 5 < t.length; i += 6) {
        ctx.moveTo(t[i], t[i + 1]);
        ctx.lineTo(t[i + 2], t[i + 3]);
        ctx.lineTo(t[i + 4], t[i + 5]);
      }
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

/** One fill per batch; the dust layers are nested, so their stack shows no seams. */
function drawBatches(ctx: WildsContext, batches: readonly WildsDustBatch[], color: string): void {
  for (const batch of batches) {
    ctx.fillStyle = rgba(color, batch.alpha);
    ctx.beginPath();
    addRects(ctx, batch.rects);
    ctx.fill();
  }
}

function addRects(ctx: WildsContext, rects: Float64Array): void {
  for (let i = 0; i + 3 < rects.length; i += 4) ctx.rect(rects[i], rects[i + 1], rects[i + 2], rects[i + 3]);
}
