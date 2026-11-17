import type { Point } from './coordinates';
import { LABEL_LINE_HEIGHT, hitTestLabel, labelArc, labelBounds, labelOutline, type LabelArc } from './label-geometry';
import { LABEL_HIT_TOLERANCE_PX, type PlacedLabel } from './labels';

/**
 * C1: curved label geometry. A label with curve c (whole degrees, not 0) has its anchor at the apex of
 * a circular arc: theta = |c| deg, radius R = W / theta (W is the straight width estimate), centre at
 * (x, y + R) for c > 0 and (x, y - R) for c < 0. The text region is the annular sector around the
 * arc, from R - h/2 (not below 0) to R + h/2 (h = size x LABEL_LINE_HEIGHT), spanning theta/2 on each
 * side of the axis. Curved labels are built through an unknown cast, because PlacedLabel has no curve
 * field at base. Checks that depend on distances use clear margins, never the exact boundary.
 */

const X = 400;
const Y = 300;

function curved(curve: unknown, extra: Record<string, unknown> = {}): PlacedLabel {
  const base: Record<string, unknown> = {
    text: 'Northmere',
    x: X,
    y: Y,
    size: 32,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
    ...extra,
  };
  if (curve !== undefined) base['curve'] = curve;
  return base as unknown as PlacedLabel;
}

/** The same label without a curve: its bounds are the base straight box. */
function straightOf(label: PlacedLabel): PlacedLabel {
  const copy = { ...(label as unknown as Record<string, unknown>) };
  delete copy['curve'];
  return copy as unknown as PlacedLabel;
}

const straightWidth = (label: PlacedLabel): number => labelBounds(straightOf(label)).width;
const heightOf = (label: PlacedLabel): number => label.size * LABEL_LINE_HEIGHT;
const sign = (curve: number): 1 | -1 => (curve > 0 ? 1 : -1);

/** Independent expectation of the arc: radius, centre y and the half-height. */
function expectedArc(label: PlacedLabel, curve: number): { radius: number; cy: number; half: number } {
  const theta = (Math.abs(curve) * Math.PI) / 180;
  const radius = straightWidth(label) / theta;
  return { radius, cy: curve > 0 ? label.y + radius : label.y - radius, half: heightOf(label) / 2 };
}

/** The point of the label's centre line at the signed angle from the axis. */
function centreLinePoint(label: PlacedLabel, curve: number, angle: number): Point {
  const { radius, cy } = expectedArc(label, curve);
  return { x: label.x + radius * Math.sin(angle), y: cy - sign(curve) * radius * Math.cos(angle) };
}

const hits = (label: PlacedLabel, p: Point, scale = 1): boolean => hitTestLabel([label], p, scale) === 0;

describe('labelArc', () => {
  it('returns null for a straight label: no curve, 0, -0, NaN or infinite', () => {
    for (const curve of [undefined, 0, -0, NaN, Infinity, -Infinity]) {
      expect(labelArc(curved(curve)), String(curve)).toBeNull();
    }
  });

  it('describes the arc of a positive curve with the centre below the anchor', () => {
    for (const curve of [30, 90, 180]) {
      const label = curved(curve);
      const arc = labelArc(label) as LabelArc;
      const e = expectedArc(label, curve);
      expect(arc, String(curve)).not.toBeNull();
      expect(arc.direction).toBe(1);
      expect(arc.cx).toBeCloseTo(X, 6);
      expect(arc.radius).toBeCloseTo(e.radius, 6);
      expect(arc.cy).toBeCloseTo(e.cy, 6);
      expect(arc.halfAngle).toBeCloseTo((curve * Math.PI) / 360, 9);
      expect(arc.outerRadius).toBeCloseTo(e.radius + e.half, 6);
      expect(arc.innerRadius).toBeCloseTo(Math.max(0, e.radius - e.half), 6);
    }
  });

  it('describes the arc of a negative curve with the centre above the anchor', () => {
    for (const curve of [-30, -90, -180]) {
      const label = curved(curve);
      const arc = labelArc(label) as LabelArc;
      const e = expectedArc(label, curve);
      expect(arc.direction).toBe(-1);
      expect(arc.cx).toBeCloseTo(X, 6);
      expect(arc.cy).toBeCloseTo(e.cy, 6);
      expect(arc.cy).toBeLessThan(Y);
      expect(arc.radius).toBeCloseTo(e.radius, 6);
      expect(arc.halfAngle).toBeCloseTo((-curve * Math.PI) / 360, 9);
    }
  });

  it('makes a stronger curve a smaller circle', () => {
    const weak = labelArc(curved(45)) as LabelArc;
    const strong = labelArc(curved(150)) as LabelArc;
    expect(strong.radius).toBeLessThan(weak.radius);
  });

  it('keeps the inner radius at 0 when the text is shorter than its height allows', () => {
    const label = curved(180, { text: 'A', size: 100 });
    const arc = labelArc(label) as LabelArc;
    expect(arc.radius).toBeLessThan(heightOf(label) / 2);
    expect(arc.innerRadius).toBe(0);
    expect(arc.outerRadius).toBeCloseTo(arc.radius + heightOf(label) / 2, 6);
  });

  it('treats an out-of-range curve as the nearest limit', () => {
    const limit = labelArc(curved(180)) as LabelArc;
    const beyond = labelArc(curved(500)) as LabelArc;
    expect(beyond.radius).toBeCloseTo(limit.radius, 6);
    expect(beyond.halfAngle).toBeCloseTo(limit.halfAngle, 9);
  });
});

describe('labelBounds with a curve', () => {
  it('is the base straight box for a label without curve, with 0, -0 or a non-finite curve', () => {
    const base = labelBounds(curved(undefined));
    expect(base.height).toBeCloseTo(heightOf(curved(undefined)), 9);
    expect(Math.abs(base.left + base.width / 2 - X)).toBeLessThan(1e-9);
    for (const curve of [0, -0, NaN, Infinity, -Infinity]) {
      expect(labelBounds(curved(curve)), String(curve)).toEqual(base);
    }
  });

  it('contains every sampled point of the annular sector', () => {
    for (const curve of [20, 90, 180, -20, -90, -180]) {
      const label = curved(curve);
      const arc = labelArc(label) as LabelArc;
      const b = labelBounds(label);
      const eps = 1e-6;
      for (let k = 0; k <= 40; k++) {
        const angle = -arc.halfAngle + (2 * arc.halfAngle * k) / 40;
        for (const r of [arc.innerRadius, arc.radius, arc.outerRadius]) {
          const px = arc.cx + r * Math.sin(angle);
          const py = arc.cy - arc.direction * r * Math.cos(angle);
          expect(px, `${curve} x`).toBeGreaterThanOrEqual(b.left - eps);
          expect(px, `${curve} x`).toBeLessThanOrEqual(b.left + b.width + eps);
          expect(py, `${curve} y`).toBeGreaterThanOrEqual(b.top - eps);
          expect(py, `${curve} y`).toBeLessThanOrEqual(b.top + b.height + eps);
        }
      }
    }
  });

  it('is taller than the straight box for a strong curve and stays within the outer circle', () => {
    for (const curve of [90, -90, 180, -180]) {
      const label = curved(curve);
      const arc = labelArc(label) as LabelArc;
      const b = labelBounds(label);
      expect(b.height, String(curve)).toBeGreaterThan(heightOf(label) * 1.4);
      expect(b.width).toBeLessThanOrEqual(2 * arc.outerRadius + 1e-6);
      expect(b.height).toBeLessThanOrEqual(2 * arc.outerRadius + 1e-6);
    }
  });
});

describe('hitTestLabel with a curve', () => {
  it('gives the same answers for a curve of 0, -0 or NaN as for no curve', () => {
    const plain = curved(undefined);
    const b = labelBounds(plain);
    for (let x = b.left - 20; x <= b.left + b.width + 20; x += 7) {
      for (let y = b.top - 20; y <= b.top + b.height + 20; y += 5) {
        const expected = hitTestLabel([plain], { x, y }, 1);
        for (const curve of [0, -0, NaN]) {
          expect(hitTestLabel([curved(curve)], { x, y }, 1), `${curve} ${x},${y}`).toBe(expected);
        }
      }
    }
  });

  it('hits at the apex and at the middle of the sector for either sign', () => {
    for (const curve of [90, -90, 180, -180, 45, -45]) {
      const label = curved(curve);
      expect(hits(label, { x: X, y: Y }), `${curve} apex`).toBe(true);
      const arc = labelArc(label) as LabelArc;
      const h = heightOf(label) / 2;
      // Inside the band just under the outer edge and just above the inner edge.
      expect(hits(label, { x: X, y: Y - arc.direction * (h - 5) }), `${curve} outer band`).toBe(true);
      expect(hits(label, { x: X, y: Y + arc.direction * (h - 5) }), `${curve} inner band`).toBe(true);
    }
  });

  it('hits at both ends of the centre line, which the straight box does not cover', () => {
    for (const curve of [180, -180, 90, -90]) {
      const label = curved(curve);
      const half = (Math.abs(curve) * Math.PI) / 360;
      for (const angle of [-half, half]) {
        const end = centreLinePoint(label, curve, angle);
        expect(hits(label, end), `${curve} ${angle}`).toBe(true);
      }
    }
  });

  it('hits at the end points (x +- R, y +- R) of a half-circle label', () => {
    for (const curve of [180, -180]) {
      const label = curved(curve);
      const { radius } = expectedArc(label, curve);
      for (const dx of [-radius, radius]) {
        expect(hits(label, { x: X + dx, y: Y + sign(curve) * radius }), `${curve} ${dx}`).toBe(true);
      }
    }
  });

  it('misses the corners of the straight box that lie far from the arc', () => {
    for (const curve of [90, -90, 120, -120, 180, -180]) {
      const label = curved(curve);
      const arc = labelArc(label) as LabelArc;
      const b = labelBounds(straightOf(label));
      // The straight corners on the side the ends bend away from (top for an arch, bottom for a cup).
      const cornerY = arc.direction > 0 ? b.top : b.top + b.height;
      for (const cornerX of [b.left, b.left + b.width]) {
        const distance = Math.hypot(cornerX - arc.cx, cornerY - arc.cy);
        // A satisfiable fixture: the corner is clearly outside the outer circle.
        expect(distance - arc.outerRadius, `${curve} fixture`).toBeGreaterThan(3 * LABEL_HIT_TOLERANCE_PX);
        expect(hits(label, { x: cornerX, y: cornerY }), `${curve} ${cornerX}`).toBe(false);
      }
    }
  });

  it('misses beyond the outer and inner edges and past the ends of the arc', () => {
    for (const curve of [90, -90]) {
      const label = curved(curve);
      const arc = labelArc(label) as LabelArc;
      const h = heightOf(label) / 2;
      expect(hits(label, { x: X, y: Y - arc.direction * (h + 20) }), `${curve} outside`).toBe(false);
      expect(arc.innerRadius).toBeGreaterThan(30);
      expect(hits(label, { x: X, y: Y + arc.direction * (h + 20) }), `${curve} inside`).toBe(false);
      const farAround = centreLinePoint(label, curve, (80 * Math.PI) / 180);
      expect(hits(label, farAround), `${curve} past the end`).toBe(false);
    }
  });

  it('applies the screen tolerance around the sector', () => {
    for (const curve of [90, -90]) {
      const label = curved(curve);
      const arc = labelArc(label) as LabelArc;
      const h = heightOf(label) / 2;
      const justOutside = { x: X, y: Y - arc.direction * (h + 2.5) };
      // 4 px at scale 1 reaches 2.5 units; at scale 4 the tolerance is 1 unit.
      expect(hits(label, justOutside, 1), `${curve} scale 1`).toBe(true);
      expect(hits(label, justOutside, 4), `${curve} scale 4`).toBe(false);
      const pastEnd = centreLinePoint(label, curve, arc.halfAngle + 2.5 / arc.radius);
      expect(hits(label, pastEnd, 1), `${curve} end scale 1`).toBe(true);
      expect(hits(label, pastEnd, 4), `${curve} end scale 4`).toBe(false);
    }
  });

  it('lets the highest index win and still returns a lower index where only it hits', () => {
    const lower = curved(90, { text: 'Lower' });
    const upper = curved(90, { text: 'Upper' });
    expect(hitTestLabel([lower, upper], { x: X, y: Y }, 1)).toBe(1);
    const far = curved(90, { text: 'Far', x: X + 600 });
    expect(hitTestLabel([lower, far], { x: X, y: Y }, 1)).toBe(0);
    expect(hitTestLabel([lower, far], { x: X + 600, y: Y }, 1)).toBe(1);
  });

  it('lets a curved label above a straight one win at the apex and not at the straight corner', () => {
    const under = curved(undefined);
    const over = curved(180);
    const b = labelBounds(under);
    expect(hitTestLabel([under, over], { x: X, y: Y }, 1)).toBe(1);
    expect(hitTestLabel([under, over], { x: b.left + 2, y: b.top + 2 }, 1)).toBe(0);
  });

  it('returns -1 for an invalid point or view scale', () => {
    const label = curved(90);
    expect(hitTestLabel([label], { x: NaN, y: Y }, 1)).toBe(-1);
    expect(hitTestLabel([label], { x: X, y: Infinity }, 1)).toBe(-1);
    expect(hitTestLabel([label], { x: X, y: Y }, 0)).toBe(-1);
    expect(hitTestLabel([label], { x: X, y: Y }, -1)).toBe(-1);
    expect(hitTestLabel([label], { x: X, y: Y }, NaN)).toBe(-1);
  });
});

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Inside the polygon, or within `slack` of its edge. The closing edge is implied. */
function insideOutline(polygon: readonly Point[], p: Point, slack: number): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (distanceToSegment(p, a, b) <= slack) return true;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

describe('labelOutline', () => {
  it('is the four corners of the straight box grown by the padding for a straight label', () => {
    for (const curve of [undefined, 0, NaN]) {
      for (const pad of [0, 4, 0.5]) {
        const label = curved(curve);
        const b = labelBounds(label);
        const outline = labelOutline(label, pad);
        expect(outline, `${curve} ${pad}`).toEqual([
          { x: b.left - pad, y: b.top - pad },
          { x: b.left + b.width + pad, y: b.top - pad },
          { x: b.left + b.width + pad, y: b.top + b.height + pad },
          { x: b.left - pad, y: b.top + b.height + pad },
        ]);
      }
    }
  });

  it('returns a polygon of finite points for a curved label', () => {
    for (const curve of [90, -90, 180, -180, 30, -30]) {
      const outline = labelOutline(curved(curve), 4);
      expect(outline.length, String(curve)).toBeGreaterThanOrEqual(8);
      for (const p of outline) {
        expect(Number.isFinite(p.x) && Number.isFinite(p.y), String(curve)).toBe(true);
      }
    }
  });

  it('contains every point that hitTestLabel accepts with the same tolerance, up to a small corner slack', () => {
    const fixtures: PlacedLabel[] = [
      curved(90),
      curved(-90),
      curved(180),
      curved(-180),
      curved(30),
      curved(-30),
      curved(120, { text: 'Ab', size: 60 }),
      curved(-120, { text: 'Ab', size: 60 }),
      // A short, strongly curved label: its inner radius clamps to 0.
      curved(180, { text: 'A', size: 100 }),
      curved(-180, { text: 'A', size: 100 }),
    ];
    for (const [index, label] of fixtures.entries()) {
      for (const pad of [4, 1]) {
        const outline = labelOutline(label, pad);
        const viewScale = LABEL_HIT_TOLERANCE_PX / pad;
        const b = labelBounds(label);
        // The disc around a sector corner is covered up to 35 % of the padding.
        const slack = 0.35 * pad;
        const step = 2.5;
        let hitCount = 0;
        for (let x = b.left - pad - 2; x <= b.left + b.width + pad + 2; x += step) {
          for (let y = b.top - pad - 2; y <= b.top + b.height + pad + 2; y += step) {
            const p = { x, y };
            if (hitTestLabel([label], p, viewScale) !== 0) continue;
            hitCount++;
            if (!insideOutline(outline, p, slack)) {
              throw new Error(`fixture ${index} pad ${pad}: hit point (${x}, ${y}) lies outside the outline`);
            }
          }
        }
        expect(hitCount, `fixture ${index} pad ${pad} has hits`).toBeGreaterThan(20);
      }
    }
  });

  it('encloses the full padding above the outer edge at the apex', () => {
    for (const curve of [90, -90, 180, -180]) {
      const label = curved(curve);
      const arc = labelArc(label) as LabelArc;
      const h = heightOf(label) / 2;
      const outline = labelOutline(label, 4);
      expect(insideOutline(outline, { x: X, y: Y - arc.direction * (h + 3.6) }, 0), String(curve)).toBe(true);
    }
  });

  it('follows the curve instead of the straight box', () => {
    for (const curve of [90, -90, 180, -180]) {
      const label = curved(curve);
      const arc = labelArc(label) as LabelArc;
      const b = labelBounds(straightOf(label));
      const cornerY = arc.direction > 0 ? b.top : b.top + b.height;
      const outline = labelOutline(label, 4);
      expect(insideOutline(outline, { x: b.left, y: cornerY }, 0), `${curve} far corner`).toBe(false);
      expect(insideOutline(outline, { x: b.left + b.width, y: cornerY }, 0), `${curve} far corner`).toBe(false);
      expect(insideOutline(outline, { x: X, y: Y }, 0), `${curve} apex`).toBe(true);
      const end = centreLinePoint(label, curve, arc.halfAngle);
      expect(insideOutline(outline, end, 0), `${curve} end`).toBe(true);
    }
  });

  it('stays close to the text instead of covering the whole circle', () => {
    for (const curve of [90, -90, 180, -180]) {
      const label = curved(curve);
      const b = labelBounds(label);
      const pad = 4;
      for (const p of labelOutline(label, pad)) {
        expect(p.x, `${curve} x`).toBeGreaterThanOrEqual(b.left - 3 * pad - 2);
        expect(p.x).toBeLessThanOrEqual(b.left + b.width + 3 * pad + 2);
        expect(p.y, `${curve} y`).toBeGreaterThanOrEqual(b.top - 3 * pad - 2);
        expect(p.y).toBeLessThanOrEqual(b.top + b.height + 3 * pad + 2);
      }
    }
  });
});
