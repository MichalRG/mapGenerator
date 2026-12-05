import { ellipse, HEIGHT_SCALE, polygon, type IsoTone, type Pt, type Scene } from './iso-symbol-art';

/**
 * Solids for the 3D landmarks, fortifications and ships, in the light model of iso-symbol-art.ts: faces
 * turned to +v are lit, faces turned to +u shaded, and every solid casts its shadow to the lower right.
 */

export function convexHull(points: readonly Pt[]): Pt[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Pt[]): Pt[] => {
    const out: Pt[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

function centre(points: readonly Pt[]): Pt {
  return [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length];
}

export interface Extrusion {
  readonly base?: number;
  /** How far the top edges step in from the foot, for battered walls. */
  readonly batter?: number;
  readonly shadow?: boolean;
  readonly width?: number;
  readonly top?: boolean;
}

/**
 * A vertical solid over a convex ground footprint (u, v points): the faces turned towards the viewer,
 * lit or shaded by their facing, then the top face.
 */
export function extrude(s: Scene, foot: readonly Pt[], h: number, tone: IsoTone, options: Extrusion = {}): Pt[] {
  const base = options.base ?? 0, top = base + h, width = options.width ?? 0.9;
  const c = centre(foot);
  const batter = options.batter ?? 0;
  const head = foot.map((p): Pt => {
    const dx = c[0] - p[0], dy = c[1] - p[1], length = Math.hypot(dx, dy) || 1;
    return [p[0] + (dx / length) * batter, p[1] + (dy / length) * batter];
  });
  if (options.shadow ?? true) {
    const e = h * HEIGHT_SCALE * 0.5;
    s.castShadow(convexHull([...foot.map((p) => s.p(p[0], p[1], base)), ...head.map((p) => s.p(p[0] + e, p[1] - e * 0.15, base))]), base > 0);
  }
  foot.forEach((a, i) => {
    const j = (i + 1) % foot.length, b = foot[j];
    let nu = b[1] - a[1], nv = a[0] - b[0];
    if (nu * ((a[0] + b[0]) / 2 - c[0]) + nv * ((a[1] + b[1]) / 2 - c[1]) < 0) [nu, nv] = [-nu, -nv];
    if (nu + nv <= 1e-6) return;
    s.inked([s.p(a[0], a[1], base), s.p(b[0], b[1], base), s.p(head[j][0], head[j][1], top), s.p(head[i][0], head[i][1], top)], nv >= nu ? tone.lit : tone.shade, width);
  });
  if (options.top ?? true) s.inked(head.map((p) => s.p(p[0], p[1], top)), tone.top, width);
  return head;
}

/** Merlons along the footprint edge a to b, stepped in towards `inward` by `depth`. */
export function crenels(s: Scene, a: Pt, b: Pt, inward: Pt, top: number, tone: IsoTone, depth = 1.1): void {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const count = Math.max(2, Math.round(length / 2.6));
  const size = length / (count * 2 - 1);
  const du = (b[0] - a[0]) / length, dv = (b[1] - a[1]) / length;
  const iu = inward[0] * depth, iv = inward[1] * depth;
  for (let k = 0; k < count; k++) {
    const t0 = k * size * 2, t1 = t0 + size;
    const p0: Pt = [a[0] + du * t0, a[1] + dv * t0], p1: Pt = [a[0] + du * t1, a[1] + dv * t1];
    extrude(s, [p0, p1, [p1[0] + iu, p1[1] + iv], [p0[0] + iu, p0[1] + iv]], 1.4, tone, { base: top, shadow: false, width: 0.7 });
  }
}

export interface Cylinder {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly topY: number;
}

/** An upright cylinder at (u, v): lit left, shaded right with a darker core, a highlight, an optional top. */
export function cylinder(s: Scene, u: number, v: number, r: number, h: number, tone: IsoTone, options: { base?: number; top?: boolean; shadow?: boolean; width?: number } = {}): Cylinder {
  const base = options.base ?? 0;
  const [cx, cy] = s.p(u, v, base);
  const rx = r * Math.SQRT2, ry = rx / 2, topY = s.p(u, v, base + h)[1];
  if (options.shadow ?? true) {
    const e = h * HEIGHT_SCALE * 0.5;
    s.castShadow([[cx - rx, cy], [cx + e - rx * 0.2, cy + e / 2 - ry], [cx + e + rx, cy + e / 2], [cx + e, cy + e / 2 + ry], [cx, cy + ry]], base > 0);
  }
  const body = (x0: number, x1: number): Pt[] => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 12; i++) {
      const x = x0 + ((x1 - x0) * i) / 12;
      pts.push([x, topY + ry * Math.sqrt(Math.max(0, 1 - ((x - cx) / rx) ** 2))]);
    }
    for (let i = 12; i >= 0; i--) {
      const x = x0 + ((x1 - x0) * i) / 12;
      pts.push([x, cy + ry * Math.sqrt(Math.max(0, 1 - ((x - cx) / rx) ** 2))]);
    }
    return pts;
  };
  s.flat(body(cx - rx, cx + rx), tone.lit);
  s.flat(body(cx + rx * 0.12, cx + rx), tone.shade);
  s.flat(body(cx + rx * 0.5, cx + rx * 0.9), tone.core, 0.55);
  s.flat(body(cx - rx * 0.72, cx - rx * 0.4), tone.top, 0.8);
  s.add(polygon(body(cx - rx, cx + rx)), null, s.ink, options.width ?? 0.9);
  if (options.top) s.add(ellipse(cx, topY, rx, ry), tone.top, s.ink, options.width ?? 0.9);
  return { cx, cy, rx, ry, topY };
}

/** The ground (u, v) under a design-box point. */
export function groundAt(s: Scene, x: number, y: number): Pt {
  const [ox, oy] = s.p(0, 0);
  return [(x - ox) / 2 + (y - oy), y - oy - (x - ox) / 2];
}
