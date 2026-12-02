import { labelArc, labelBannerLayout, labelCharWidthEstimate, type LabelArc, type LabelLayoutMetrics, type LabelMetricsResolver } from './label-geometry';
import { effectiveLabelBackground, labelColorEntry, labelCssFont, labelFontEntry, type LabelColorEntry, type PlacedLabel } from './labels';
import { drawLabelBanner, type LabelBannerContext } from './label-banner-render';
import { DEFAULT_MAP_THEME, mutedColor, type MapTheme } from './themes';

/**
 * Label text drawing shared by the canvas and the PNG export.
 * Pure TypeScript: no DOM globals, no Path2D and nothing asynchronous.
 */

/** The subset of CanvasRenderingContext2D that label drawing uses. */
export type LabelContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'fillText'
  | 'strokeText'
  | 'font'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineJoin'
  | 'textAlign'
  | 'textBaseline'
  | 'letterSpacing'
  // Used only for curved labels (C1).
  | 'translate'
  | 'rotate'
  | 'measureText'
> & LabelBannerContext;

/** Halo stroke width as a fraction of the label size. */
export const LABEL_HALO_WIDTH_RATIO = 0.16;

export function drawLabel(ctx: LabelContext, label: PlacedLabel, metrics?: LabelLayoutMetrics, theme: MapTheme = DEFAULT_MAP_THEME): void {
  // Checked before save(), like drawPath, so an invalid label touches no context member.
  if (!labelFontEntry(label.font)) throw new Error('unknown label font');
  const preset = labelColorEntry(label.color);
  if (!preset) throw new Error('unknown label color');
  const color = theme === 'parchment-tinted' && ['red', 'blue', 'green'].includes(label.color)
    ? { ...preset, fill: mutedColor(preset.fill) } : preset;
  const arc = labelArc(label, metrics);
  if (arc) {
    drawCurvedLabel(ctx, label, color, arc, metrics);
    return;
  }
  ctx.save();
  try {
    const banner = labelBannerLayout(label, metrics);
    if (banner) drawLabelBanner(ctx, banner, theme);
    ctx.font = labelCssFont(label);
    ctx.textAlign = 'center';
    ctx.textBaseline = metrics ? 'alphabetic' : 'middle';
    const y = label.y + (metrics?.baselineOffset ?? 0);
    // Browsers without letterSpacing support simply draw unspaced text.
    ctx.letterSpacing = `${label.letterSpacing}px`;
    if (effectiveLabelBackground(label) === 'halo') {
      ctx.strokeStyle = color.halo;
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1, label.size * LABEL_HALO_WIDTH_RATIO);
      ctx.strokeText(label.text, label.x, y);
    }
    ctx.fillStyle = color.fill;
    ctx.fillText(label.text, label.x, y);
  } finally {
    ctx.restore();
  }
}

/**
 * Draws a curved label one code point at a time along its arc: every glyph is centred on the arc
 * by its measured advance (or the straight estimate) plus the letter spacing, and turned to the
 * tangent. All halo strokes come before the fills.
 */
function drawCurvedLabel(ctx: LabelContext, label: PlacedLabel, color: LabelColorEntry, arc: LabelArc, metrics?: LabelLayoutMetrics): void {
  ctx.save();
  try {
    ctx.font = labelCssFont(label);
    ctx.textAlign = 'center';
    ctx.textBaseline = metrics ? 'alphabetic' : 'middle';
    // The spacing goes into the glyph positions instead, so the context must not add it again.
    ctx.letterSpacing = '0px';
    const chars = Array.from(label.text);
    const estimate = labelCharWidthEstimate(label);
    const spacing = label.letterSpacing;
    const advances = metrics?.advances ?? chars.map((ch) => glyphWidth(ctx, ch, estimate) + spacing);
    const total = advances.reduce((sum, a) => sum + a, 0);
    const placements: { ch: string; x: number; y: number; angle: number }[] = [];
    let before = 0;
    for (let i = 0; i < chars.length; i++) {
      const s = -total / 2 + before + (advances[i] - spacing) / 2;
      before += advances[i];
      const phi = s / arc.radius;
      placements.push({
        ch: chars[i],
        x: arc.cx + arc.radius * Math.sin(phi),
        y: arc.cy - arc.direction * arc.radius * Math.cos(phi),
        angle: arc.direction * phi,
      });
    }
    if (effectiveLabelBackground(label) === 'halo') {
      ctx.strokeStyle = color.halo;
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1, label.size * LABEL_HALO_WIDTH_RATIO);
      for (const g of placements) drawGlyph(ctx, g, 'strokeText', metrics?.baselineOffset);
    }
    ctx.fillStyle = color.fill;
    for (const g of placements) drawGlyph(ctx, g, 'fillText', metrics?.baselineOffset);
  } finally {
    ctx.restore();
  }
}

function glyphWidth(ctx: LabelContext, ch: string, estimate: number): number {
  const metrics: unknown = ctx.measureText(ch);
  if (typeof metrics === 'object' && metrics !== null) {
    const width: unknown = (metrics as { width?: unknown }).width;
    if (typeof width === 'number' && Number.isFinite(width) && width >= 0) return width;
  }
  return estimate;
}

function drawGlyph(
  ctx: LabelContext,
  g: { ch: string; x: number; y: number; angle: number },
  call: 'fillText' | 'strokeText',
  baselineOffset = 0,
): void {
  ctx.save();
  try {
    ctx.translate(g.x, g.y);
    ctx.rotate(g.angle);
    ctx[call](g.ch, 0, baselineOffset);
  } finally {
    ctx.restore();
  }
}

/** Draws in array order, so the last label ends up on top. */
export function drawLabels(ctx: LabelContext, labels: readonly PlacedLabel[], resolve?: LabelMetricsResolver, theme: MapTheme = DEFAULT_MAP_THEME): void {
  for (const label of labels) drawLabel(ctx, label, resolve?.(label), theme);
}
