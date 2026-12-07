import type { CoastlineGeometry } from './coastline';
import { addLandAreaPath, hasLandArea } from './land-area-path';
import { mapThemePalette, type MapTheme } from './themes';

export type CracksContext = Pick<CanvasRenderingContext2D,
  'save' | 'restore' | 'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'rect' |
  'clip' | 'stroke' | 'setLineDash' | 'strokeStyle' | 'lineWidth' | 'lineCap' | 'lineJoin'>;

/** Shared ground drawing for the editor and every image encoder, in global map coordinates. */
export function drawCracks(ctx: CracksContext, geometry: CoastlineGeometry, theme: MapTheme | undefined): void {
  if (!geometry.cracks) return;
  ctx.save();
  try {
    if (hasLandArea(geometry)) {
      ctx.beginPath();
      addLandAreaPath(ctx, geometry, false);
      ctx.clip('evenodd');
    }
    ctx.strokeStyle = mapThemePalette(theme).ink;
    ctx.lineWidth = 0.55;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);
    ctx.beginPath();
    const s = geometry.cracks.segments;
    for (let i = 0; i < s.length; i += 4) {
      ctx.moveTo(s[i], s[i + 1]);
      ctx.lineTo(s[i + 2], s[i + 3]);
    }
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}
