import type { CoastlineGeometry } from './coastline';
import { addLandAreaPath, hasLandArea } from './land-area-path';
import { mapThemePalette, type MapTheme } from './themes';

export type CracksContext = Pick<CanvasRenderingContext2D,
  'save' | 'restore' | 'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'rect' |
  'clip' | 'stroke' | 'setLineDash' | 'strokeStyle' | 'lineWidth' | 'lineCap' | 'lineJoin' | 'globalAlpha'>;

/** Shared ground drawing for the editor and every image encoder, in global map coordinates. */
export function drawCracks(ctx: CracksContext, geometry: CoastlineGeometry, theme: MapTheme | undefined): void {
  const cracks = geometry.cracks;
  if (!cracks) return;
  ctx.save();
  try {
    if (hasLandArea(geometry)) {
      ctx.beginPath();
      addLandAreaPath(ctx, geometry, false);
      ctx.clip('evenodd');
    }
    ctx.beginPath();
    const runs = cracks.paintRuns;
    for (let i = 0; i < runs.length; i += 4) {
      ctx.rect(runs[i], runs[i + 1], runs[i + 2], runs[i + 3]);
    }
    ctx.clip();

    const palette = mapThemePalette(theme);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);
    // A lit lip and a darker offset cut make the fissure read as depth rather than flat ink.
    ctx.strokeStyle = palette.parchment;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1.65;
    strokeFissures(ctx, cracks.trunks, 0.5);
    ctx.lineWidth = 0.75;
    strokeFissures(ctx, cracks.branches, 0.35);

    ctx.strokeStyle = palette.ink;
    ctx.globalAlpha = 0.74;
    ctx.lineWidth = 1.25;
    strokeFissures(ctx, cracks.trunks, 0);
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 0.65;
    strokeFissures(ctx, cracks.branches, 0);
  } finally {
    ctx.restore();
  }
}

function strokeFissures(ctx: CracksContext, lines: readonly (readonly number[])[], offset: number): void {
  ctx.beginPath();
  for (const line of lines) {
    ctx.moveTo(line[0] + offset, line[1] + offset);
    for (let i = 2; i < line.length; i += 2) ctx.lineTo(line[i] + offset, line[i + 1] + offset);
  }
  ctx.stroke();
}
