import type { Point } from './coordinates';
import { LABEL_HIT_TOLERANCE_PX, type LabelFont, type PlacedLabel } from './labels';

/**
 * Approximate label boxes for hit-testing and selection outlines, estimated from the text, size,
 * font, weight and letter spacing without measuring through the DOM.
 * Pure TypeScript: no DOM, canvas, Angular or Konva.
 */

/** A label's box height as a multiple of its size. */
export const LABEL_LINE_HEIGHT = 1.2;

// Average advance per character, in em. The canvas may refine these later (S4b2).
const WIDTH_FACTOR: Readonly<Record<LabelFont, number>> = { serif: 0.55, sans: 0.56 };
const BOLD_FACTOR = 1.1;

export interface LabelBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function labelBounds(label: PlacedLabel): LabelBounds {
  const count = Array.from(label.text).length;
  // Unknown fonts fall back to the serif estimate, so geometry never throws; drawing does.
  const factor = (label.font === 'sans' ? WIDTH_FACTOR.sans : WIDTH_FACTOR.serif) * (label.bold ? BOLD_FACTOR : 1);
  const width = count * label.size * factor + count * label.letterSpacing;
  const height = label.size * LABEL_LINE_HEIGHT;
  return { left: label.x - width / 2, top: label.y - height / 2, width, height };
}

/** The highest index whose box, grown by the screen tolerance, contains the point; -1 for none. */
export function hitTestLabel(labels: readonly PlacedLabel[], point: Point, viewScale: number): number {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return -1;
  if (!Number.isFinite(viewScale) || viewScale <= 0) return -1;
  const tolerance = LABEL_HIT_TOLERANCE_PX / viewScale;
  for (let i = labels.length - 1; i >= 0; i--) {
    const b = labelBounds(labels[i]);
    if (
      point.x >= b.left - tolerance &&
      point.x <= b.left + b.width + tolerance &&
      point.y >= b.top - tolerance &&
      point.y <= b.top + b.height + tolerance
    ) {
      return i;
    }
  }
  return -1;
}
