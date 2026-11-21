import type { RegionOutline } from './region-geometry';
import { REGION_COLOR_CATALOG, type PlacedRegion } from './regions';
import { greyscaleColor, mapThemePalette, type MapTheme } from './themes';

export type RegionContext = Pick<CanvasRenderingContext2D,
  'save' | 'restore' | 'beginPath' | 'moveTo' | 'bezierCurveTo' | 'closePath' |
  'fill' | 'stroke' | 'globalAlpha' | 'fillStyle' | 'strokeStyle' | 'lineWidth' |
  'lineCap' | 'lineJoin' | 'setLineDash'>;

export function drawRegion(ctx: RegionContext, region: PlacedRegion, outline: RegionOutline, theme: MapTheme): void {
  const entry = REGION_COLOR_CATALOG.find((e) => e.id === region.color);
  if (!entry) throw new TypeError('Unknown region colour');
  const fill = theme === 'monochrome' ? greyscaleColor(entry.fill) : entry.fill;
  const ink = mapThemePalette(theme).ink;
  const stroke = '#' + [1, 3, 5].map((offset) =>
    Math.round(0.65 * parseInt(ink.slice(offset, offset + 2), 16) +
      0.35 * parseInt(fill.slice(offset, offset + 2), 16)).toString(16).padStart(2, '0')).join('');
  ctx.save();
  try {
    ctx.beginPath();
    ctx.moveTo(outline.segments[0].from.x, outline.segments[0].from.y);
    for (const s of outline.segments) ctx.bezierCurveTo(s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.to.x, s.to.y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.globalAlpha = 0.2;
    ctx.fill('evenodd');
    ctx.globalAlpha = 1;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash(region.borderStyle === 'solid' ? [] : region.kind === 'province' ? [1, 5] : [10, 6]);
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}
