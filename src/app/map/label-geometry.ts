import { distanceToSegment, type Point } from './coordinates';
import { LABEL_HIT_TOLERANCE_PX, effectiveLabelBackground, labelCurve, type LabelBanner, type PlacedLabel } from './labels';

/**
 * Approximate label boxes for hit-testing and selection outlines, estimated from the text, size,
 * font, weight and letter spacing without measuring through the DOM.
 * A curved label (C1) occupies an annular sector around a circular arc instead of the straight box.
 * Pure TypeScript: no DOM, canvas, Angular or Konva.
 */

/** A label's box height as a multiple of its size. */
export const LABEL_LINE_HEIGHT = 1.2;

// Average advance per character, in em. The canvas may refine these later (S4b2).
const WIDTH_FACTOR = { serif: 0.55, sans: 0.56 };
const BOLD_FACTOR = 1.1;
// Largest angle step between outline vertices on an arc.
const OUTLINE_STEP = (5 * Math.PI) / 180;

export interface LabelBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface LabelLayoutMetrics {
  readonly width: number;
  readonly left: number;
  readonly right: number;
  readonly ascent: number;
  readonly descent: number;
  readonly advances: readonly number[];
  readonly overhang: number;
  /** Canvas middle to alphabetic baseline, in map units. */
  readonly baselineOffset: number;
}

export type LabelMetricsResolver = (label: PlacedLabel) => LabelLayoutMetrics | undefined;

export interface LabelBannerLayout {
  readonly style: LabelBanner;
  readonly panel: LabelBounds;
  readonly bounds: LabelBounds;
  readonly end: number;
  readonly bend: number;
  readonly strokeWidth: number;
}

export function labelBannerLayout(label: PlacedLabel, metrics?: LabelLayoutMetrics): LabelBannerLayout | null {
  const style = effectiveLabelBackground(label);
  if (labelCurve(label) !== 0 || style === 'none' || style === 'halo') return null;
  const text = baseBounds(label, metrics);
  const padding = label.size * 0.3;
  const bend = label.size * 0.12;
  const strokeWidth = Math.max(1, label.size * 0.035);
  const end = style === 'ribbon' ? label.size * 0.6 : style === 'scroll' ? label.size * 0.35 : 0;
  const panel = {
    left: text.left - padding,
    top: text.top - padding - bend,
    width: text.width + padding * 2,
    height: text.height + padding * 2 + bend * 2,
  };
  return {
    style, panel, end, bend, strokeWidth,
    bounds: {
      left: panel.left - end - strokeWidth / 2,
      top: panel.top - strokeWidth / 2,
      width: panel.width + end * 2 + strokeWidth,
      height: panel.height + (style === 'ribbon' ? bend : 0) + strokeWidth,
    },
  };
}

/**
 * The circle of a curved label. The anchor (x, y) is the apex of the arc; a point at the signed
 * angle a from the axis and radius r is (cx + r·sin a, cy − direction·r·cos a).
 */
export interface LabelArc {
  cx: number;
  cy: number;
  /** Radius of the text centre line. */
  radius: number;
  innerRadius: number;
  outerRadius: number;
  /** Half the angle the text spans, in radians. */
  halfAngle: number;
  /** 1 for a positive curve (centre below the text), -1 for a negative one (centre above). */
  direction: 1 | -1;
}

/** The estimated advance of one character without letter spacing, in map units. */
export function labelCharWidthEstimate(label: Pick<PlacedLabel, 'font' | 'bold' | 'size'>): number {
  return label.size * widthFactor(label);
}

// Unknown fonts fall back to the serif estimate, so geometry never throws; drawing does.
function widthFactor(label: Pick<PlacedLabel, 'font' | 'bold'>): number {
  return (label.font === 'sans' ? WIDTH_FACTOR.sans : WIDTH_FACTOR.serif) * (label.bold ? BOLD_FACTOR : 1);
}

// Kept as the base expression, so straight boxes stay bit-identical.
function baseWidth(label: PlacedLabel): number {
  const count = Array.from(label.text).length;
  const factor = widthFactor(label);
  return count * label.size * factor + count * label.letterSpacing;
}

function baseBounds(label: PlacedLabel, metrics?: LabelLayoutMetrics): LabelBounds {
  if (metrics) {
    return {
      left: label.x - metrics.left,
      top: label.y - metrics.ascent,
      width: metrics.left + metrics.right,
      height: metrics.ascent + metrics.descent,
    };
  }
  const width = baseWidth(label);
  const height = label.size * LABEL_LINE_HEIGHT;
  return { left: label.x - width / 2, top: label.y - height / 2, width, height };
}

/** The arc of a curved label, or null for a straight one (or one whose size estimate is unusable). */
export function labelArc(label: PlacedLabel, metrics?: LabelLayoutMetrics): LabelArc | null {
  const curve = labelCurve(label);
  if (curve === 0) return null;
  const width = metrics?.width ?? baseWidth(label);
  const height = label.size * LABEL_LINE_HEIGHT;
  if (!(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0)) return null;
  if (!Number.isFinite(label.x) || !Number.isFinite(label.y)) return null;
  const theta = (Math.abs(curve) * Math.PI) / 180;
  const radius = width / theta;
  const direction: 1 | -1 = curve > 0 ? 1 : -1;
  const inward =
    radius -
    (metrics ? (direction > 0 ? metrics.descent : metrics.ascent) : height / 2);
  const outward =
    radius +
    (metrics ? (direction > 0 ? metrics.ascent : metrics.descent) : height / 2);
  let outerRadius = outward;
  let halfAngle = theta / 2;
  if (metrics) {
    let before = 0;
    for (const advance of metrics.advances) {
      const halfWidth =
        Math.abs(advance - label.letterSpacing) / 2 + metrics.overhang;
      const phi =
        (-width / 2 + before + (advance - label.letterSpacing) / 2) / radius;
      before += advance;
      // Rotated glyph corners have both tangential and radial distance from the arc centre.
      outerRadius = Math.max(
        outerRadius,
        Math.hypot(halfWidth, inward),
        Math.hypot(halfWidth, outward),
      );
      halfAngle = Math.max(
        halfAngle,
        Math.abs(phi) + Math.atan2(halfWidth, inward),
      );
    }
    // A glyph box crossing the centre cannot be enclosed by a partial annular sector.
    halfAngle = inward <= 0 ? Math.PI : Math.min(Math.PI, halfAngle);
  }
  return {
    cx: label.x,
    cy: label.y + direction * radius,
    radius,
    innerRadius: Math.max(0, inward),
    outerRadius,
    halfAngle,
    direction,
  };
}

function arcPoint(arc: LabelArc, angle: number, r: number): Point {
  return { x: arc.cx + r * Math.sin(angle), y: arc.cy - arc.direction * r * Math.cos(angle) };
}

/** The straight box, or for a curved label the axis-aligned box around its whole annular sector. */
export function labelBounds(label: PlacedLabel, metrics?: LabelLayoutMetrics): LabelBounds {
  const arc = labelArc(label, metrics);
  if (!arc) return labelBannerLayout(label, metrics)?.bounds ?? baseBounds(label, metrics);
  const points: Point[] = [
    arcPoint(arc, -arc.halfAngle, arc.innerRadius),
    arcPoint(arc, arc.halfAngle, arc.innerRadius),
    arcPoint(arc, -arc.halfAngle, arc.outerRadius),
    arcPoint(arc, arc.halfAngle, arc.outerRadius),
    arcPoint(arc, 0, arc.outerRadius),
  ];
  if (arc.halfAngle >= Math.PI / 2) {
    points.push(arcPoint(arc, -Math.PI / 2, arc.outerRadius), arcPoint(arc, Math.PI / 2, arc.outerRadius));
  }
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const p of points) {
    left = Math.min(left, p.x);
    right = Math.max(right, p.x);
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  return { left, top, width: right - left, height: bottom - top };
}

/** The Euclidean distance from a point to the label's annular sector (0 inside). */
function distanceToSector(arc: LabelArc, p: Point): number {
  const dx = p.x - arc.cx;
  const dy = p.y - arc.cy;
  const d = Math.hypot(dx, dy);
  const angle = Math.atan2(dx, -arc.direction * dy);
  if (Math.abs(angle) <= arc.halfAngle) return Math.max(arc.innerRadius - d, d - arc.outerRadius, 0);
  return Math.min(
    distanceToSegment(p, arcPoint(arc, -arc.halfAngle, arc.innerRadius), arcPoint(arc, -arc.halfAngle, arc.outerRadius)),
    distanceToSegment(p, arcPoint(arc, arc.halfAngle, arc.innerRadius), arcPoint(arc, arc.halfAngle, arc.outerRadius)),
  );
}

/**
 * The highest index whose region, grown by the screen tolerance, contains the point; -1 for none.
 * The region is the straight box, or the annular sector of a curved label.
 */
export function hitTestLabel(labels: readonly PlacedLabel[], point: Point, viewScale: number, resolve?: LabelMetricsResolver): number {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return -1;
  if (!Number.isFinite(viewScale) || viewScale <= 0) return -1;
  const tolerance = LABEL_HIT_TOLERANCE_PX / viewScale;
  for (let i = labels.length - 1; i >= 0; i--) {
    const metrics = resolve?.(labels[i]);
    const arc = labelArc(labels[i], metrics);
    if (arc) {
      if (distanceToSector(arc, point) <= tolerance) return i;
      continue;
    }
    const b = labelBounds(labels[i], metrics);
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

/** Offsets a point by `t` along the arc tangent (towards larger angles) and `n` radially outwards. */
function offsetAt(arc: LabelArc, angle: number, p: Point, t: number, n: number): Point {
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  // Outward radial unit vector (sin a, −dir·cos a); tangent unit vector (cos a, dir·sin a).
  return {
    x: p.x + n * sin + t * cos,
    y: p.y - arc.direction * n * cos + arc.direction * t * sin,
  };
}

/**
 * A closed polygon (the closing edge implied) around the label grown by `pad` map units: the four
 * corners of the grown straight box, or for a curved label a polygon that encloses every point
 * within `pad` of its annular sector.
 */
export function labelOutline(label: PlacedLabel, pad: number, metrics?: LabelLayoutMetrics): Point[] {
  const arc = labelArc(label, metrics);
  if (!arc) {
    const b = labelBounds(label, metrics);
    return [
      { x: b.left - pad, y: b.top - pad },
      { x: b.left + b.width + pad, y: b.top - pad },
      { x: b.left + b.width + pad, y: b.top + b.height + pad },
      { x: b.left - pad, y: b.top + b.height + pad },
    ];
  }
  const p = Math.max(0, pad);
  const half = arc.halfAngle;
  const outline: Point[] = [];

  // Outer arc, circumscribed so its edges stay outside the circle of radius outerRadius + pad.
  const outerSteps = Math.max(1, Math.ceil((2 * half) / OUTLINE_STEP));
  const outerDelta = (2 * half) / outerSteps;
  const outerR = (arc.outerRadius + p) / Math.cos(outerDelta / 2);
  for (let k = 0; k <= outerSteps; k++) outline.push(arcPoint(arc, -half + k * outerDelta, outerR));
  if (half === Math.PI) return outline;

  // End cap at +half: the outer corner pushed out along the tangent and radially.
  outline.push(offsetAt(arc, half, arcPoint(arc, half, arc.outerRadius), p, p));

  const innerR = arc.innerRadius - p;
  if (innerR > 0) {
    // Inner corner, the inscribed inner arc back to −half, and the inner corner there.
    outline.push(offsetAt(arc, half, arcPoint(arc, half, arc.innerRadius), p, -p));
    const innerSteps = Math.max(1, Math.ceil((2 * half) / OUTLINE_STEP));
    const innerDelta = (2 * half) / innerSteps;
    for (let k = 0; k <= innerSteps; k++) outline.push(arcPoint(arc, half - k * innerDelta, innerR));
    outline.push(offsetAt(arc, -half, arcPoint(arc, -half, arc.innerRadius), -p, -p));
  } else {
    // The sector reaches (nearly) to the circle centre: go around the back of the centre at radius
    // pad, from the +half tangent side to the −half tangent side.
    const centre = { x: arc.cx, y: arc.cy };
    const from = half + Math.PI / 2;
    const range = 2 * Math.PI - 2 * half - Math.PI;
    if (range <= 1e-12) {
      outline.push(offsetAt(arc, half, centre, p, 0));
    } else {
      const steps = Math.ceil(range / OUTLINE_STEP);
      const delta = range / steps;
      const r = p / Math.cos(delta / 2);
      for (let k = 0; k <= steps; k++) outline.push(arcPoint(arc, from + k * delta, r));
    }
  }

  // End cap at −half: the outer corner pushed out along the tangent (backwards) and radially.
  outline.push(offsetAt(arc, -half, arcPoint(arc, -half, arc.outerRadius), -p, p));
  return outline;
}
