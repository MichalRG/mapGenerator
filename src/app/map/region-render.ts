import type { RegionOutline } from './region-geometry';
import { DEFAULT_REGION_BORDER_WIDTH, DEFAULT_REGION_FILL_OPACITY, regionPaletteColor, type RegionColor, type PlacedRegion } from './regions';
import { greyscaleColor, mapThemePalette, mutedColor, type MapTheme } from './themes';

export type RegionContext = Pick<OffscreenCanvasRenderingContext2D,
  'save' | 'restore' | 'beginPath' | 'moveTo' | 'bezierCurveTo' | 'closePath' |
  'fill' | 'stroke' | 'globalAlpha' | 'fillStyle' | 'strokeStyle' | 'lineWidth' |
  'lineCap' | 'lineJoin' | 'setLineDash'>;

export function drawRegion(ctx: RegionContext, region: PlacedRegion, outline: RegionOutline, theme: MapTheme): void {
  const rawFill = region.fillColor ?? regionThemeFillColor(region.color, theme);
  const fill = theme === 'monochrome' ? greyscaleColor(rawFill) : rawFill;
  const stroke = region.borderColor
    ? theme === 'monochrome' ? greyscaleColor(region.borderColor) : region.borderColor
    : regionThemeBorderColor(region.color, theme);
  const width = region.borderWidth ?? DEFAULT_REGION_BORDER_WIDTH;
  const opacity = region.fillOpacity ?? DEFAULT_REGION_FILL_OPACITY;
  ctx.save();
  try {
    ctx.beginPath();
    if (outline.rings) {
      for (const ring of outline.rings) {
        ctx.moveTo(ring[0].x, ring[0].y);
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          ctx.bezierCurveTo(a.x, a.y, b.x, b.y, b.x, b.y);
        }
        ctx.closePath();
      }
    } else {
      ctx.moveTo(outline.segments[0].from.x, outline.segments[0].from.y);
      for (const s of outline.segments) ctx.bezierCurveTo(s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.to.x, s.to.y);
      ctx.closePath();
    }
    ctx.fillStyle = fill;
    ctx.globalAlpha = opacity / 100;
    if (opacity > 0) ctx.fill('evenodd');
    ctx.globalAlpha = 1;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash(region.borderStyle === 'dotted' ? [0, 2 * width] :
      region.borderStyle === 'dash-dot' ? [3 * width, 2 * width, 0, 2 * width] :
      region.borderStyle === 'dashed' ? (region.kind === 'province' ? [1, 5] : [10, 6]).map((n) => n * width / 2) : []);
    if (region.borderStyle !== 'none') ctx.stroke();
  } finally {
    ctx.restore();
  }
}

export function regionThemeBorderColor(color: RegionColor, theme: MapTheme): string {
  const fill = regionThemeFillColor(color, theme);
  const ink = mapThemePalette(theme).ink;
  return '#' + [1, 3, 5].map((offset) =>
    Math.round(0.65 * parseInt(ink.slice(offset, offset + 2), 16) +
      0.35 * parseInt(fill.slice(offset, offset + 2), 16)).toString(16).padStart(2, '0')).join('');
}

export function regionThemeFillColor(color: RegionColor, theme: MapTheme): string {
  const raw = regionPaletteColor(color);
  if (theme === 'parchment-tinted') return mutedColor(raw);
  return theme === 'monochrome' ? greyscaleColor(raw) : raw;
}
