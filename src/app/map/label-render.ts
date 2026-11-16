import { labelColorEntry, labelCssFont, labelFontEntry, type PlacedLabel } from './labels';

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
>;

/** Halo stroke width as a fraction of the label size. */
export const LABEL_HALO_WIDTH_RATIO = 0.16;

export function drawLabel(ctx: LabelContext, label: PlacedLabel): void {
  // Checked before save(), like drawPath, so an invalid label touches no context member.
  if (!labelFontEntry(label.font)) throw new Error('unknown label font');
  const color = labelColorEntry(label.color);
  if (!color) throw new Error('unknown label color');
  ctx.save();
  try {
    ctx.font = labelCssFont(label);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Browsers without letterSpacing support simply draw unspaced text.
    ctx.letterSpacing = `${label.letterSpacing}px`;
    if (label.halo) {
      ctx.strokeStyle = color.halo;
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(1, label.size * LABEL_HALO_WIDTH_RATIO);
      ctx.strokeText(label.text, label.x, label.y);
    }
    ctx.fillStyle = color.fill;
    ctx.fillText(label.text, label.x, label.y);
  } finally {
    ctx.restore();
  }
}

/** Draws in array order, so the last label ends up on top. */
export function drawLabels(ctx: LabelContext, labels: readonly PlacedLabel[]): void {
  for (const label of labels) drawLabel(ctx, label);
}
