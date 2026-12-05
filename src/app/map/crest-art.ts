import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';
import type { CrestKind } from './crests';

/**
 * Crest artwork (Crests layer): a heater shield 40 x 48 design units, centred in the 64-unit symbol
 * design box, with a field tincture, an optional division, a charge, a depth edge, a sheen, a bevel and
 * an ink outline. The ink colour is passed in (like the resource badges), so this module needs no runtime
 * import of symbol-art.ts. Authored for this app; not traced from any third-party asset.
 */

type Pt = readonly [number, number];
/** A point of a smooth outline; a third element of 1 keeps a sharp corner there. */
type OutlinePt = readonly [number, number] | readonly [number, number, 1];

const M = (x: number, y: number): PathCommand => ['M', r2(x), r2(y)];
const L = (x: number, y: number): PathCommand => ['L', r2(x), r2(y)];
const Q = (cx: number, cy: number, x: number, y: number): PathCommand => ['Q', r2(cx), r2(cy), r2(x), r2(y)];
const C = (x1: number, y1: number, x2: number, y2: number, x: number, y: number): PathCommand =>
  ['C', r2(x1), r2(y1), r2(x2), r2(y2), r2(x), r2(y)];
const Z: PathCommand = ['Z'];

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** The colour mixed with white by the amount (0 to 1). */
function tint(color: string, amount: number): string {
  return '#' + [1, 3, 5].map((start) => {
    const channel = parseInt(color.slice(start, start + 2), 16);
    return Math.round(channel + (255 - channel) * amount).toString(16).padStart(2, '0');
  }).join('');
}

function shape(path: PathCommand[], fill: string | null, stroke: string | null, width?: number): SymbolShape {
  return width === undefined ? { path, fill, stroke } : { path, fill, stroke, width };
}

function polygon(points: readonly Pt[]): PathCommand[] {
  return [...points.map(([x, y], i) => (i === 0 ? M(x, y) : L(x, y))), Z];
}

/**
 * A closed outline through the midpoints of its edges, bending at each point with a quadratic curve, so
 * a coarse polygon reads as an organic silhouette; points marked sharp stay corners.
 */
function smooth(points: readonly OutlinePt[]): PathCommand[] {
  const n = points.length;
  const mid = (a: OutlinePt, b: OutlinePt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const out: PathCommand[] = [];
  const start = mid(points[n - 1], points[0]);
  out.push(M(start[0], start[1]));
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const next = mid(p, points[(i + 1) % n]);
    if (p.length === 3) out.push(L(p[0], p[1]), L(next[0], next[1]));
    else out.push(Q(p[0], p[1], next[0], next[1]));
  }
  out.push(Z);
  return out;
}

/** An open smooth line through the points (for tails and stalks). */
function smoothLine(points: readonly Pt[]): PathCommand[] {
  const out: PathCommand[] = [M(points[0][0], points[0][1])];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i], q = points[i + 1];
    const end: Pt = i === points.length - 2 ? q : [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    out.push(Q(p[0], p[1], end[0], end[1]));
  }
  if (points.length === 2) out.push(L(points[1][0], points[1][1]));
  return out;
}

function circle(cx: number, cy: number, r: number): PathCommand[] {
  const k = r * 0.5523;
  return [
    M(cx + r, cy),
    C(cx + r, cy + k, cx + k, cy + r, cx, cy + r),
    C(cx - k, cy + r, cx - r, cy + k, cx - r, cy),
    C(cx - r, cy - k, cx - k, cy - r, cx, cy - r),
    C(cx + k, cy - r, cx + r, cy - k, cx + r, cy),
    Z,
  ];
}

function ellipse(cx: number, cy: number, rx: number, ry: number, angle = 0): PathCommand[] {
  const pts: Pt[] = [];
  for (let i = 0; i < 16; i++) {
    const t = (i / 16) * Math.PI * 2;
    pts.push(rotate([cx + rx * Math.cos(t), cy + ry * Math.sin(t)], [cx, cy], angle));
  }
  return smooth(pts);
}

function rotate(p: Pt, about: Pt, degrees: number): Pt {
  if (degrees === 0) return p;
  const a = (degrees * Math.PI) / 180;
  const dx = p[0] - about[0], dy = p[1] - about[1];
  return [about[0] + dx * Math.cos(a) - dy * Math.sin(a), about[1] + dx * Math.sin(a) + dy * Math.cos(a)];
}

/** Applies a point map to every coordinate pair of a path. */
function mapPath(path: readonly PathCommand[], f: (p: Pt) => Pt): PathCommand[] {
  return path.map((command): PathCommand => {
    switch (command[0]) {
      case 'M':
      case 'L': {
        const [x, y] = f([command[1], command[2]]);
        return [command[0], r2(x), r2(y)];
      }
      case 'Q': {
        const [cx, cy] = f([command[1], command[2]]);
        const [x, y] = f([command[3], command[4]]);
        return ['Q', r2(cx), r2(cy), r2(x), r2(y)];
      }
      case 'C': {
        const [x1, y1] = f([command[1], command[2]]);
        const [x2, y2] = f([command[3], command[4]]);
        const [x, y] = f([command[5], command[6]]);
        return ['C', r2(x1), r2(y1), r2(x2), r2(y2), r2(x), r2(y)];
      }
      default:
        return command;
    }
  });
}

/** The shapes mirrored about the vertical centre line x = 32. */
function mirrorShapes(shapes: readonly SymbolShape[]): SymbolShape[] {
  return shapes.map((s) => ({ ...s, path: mapPath(s.path, ([x, y]) => [64 - x, y]) }));
}

/** The shapes rotated about a point. */
function rotateShapes(shapes: readonly SymbolShape[], about: Pt, degrees: number): SymbolShape[] {
  return shapes.map((s) => ({ ...s, path: mapPath(s.path, (p) => rotate(p, about, degrees)) }));
}

// ---- the shield ---------------------------------------------------------------------------------

const TOP = 8;
const LEFT = 12;
const RIGHT = 52;
const SHOULDER = 28;
const POINT: Pt = [32, 56];

const SHIELD: PathCommand[] = [
  M(LEFT, TOP), L(RIGHT, TOP), L(RIGHT, SHOULDER),
  C(RIGHT, 42, 43, 51, POINT[0], POINT[1]),
  C(21, 51, LEFT, 42, LEFT, SHOULDER), Z,
];

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
}

/** The shield as a convex polygon, for clipping divisions to it. */
const SHIELD_POLYGON: readonly Pt[] = (() => {
  const pts: Pt[] = [[LEFT, TOP], [RIGHT, TOP]];
  for (let i = 0; i <= 24; i++) pts.push(cubic([RIGHT, SHOULDER], [RIGHT, 42], [43, 51], POINT, i / 24));
  for (let i = 1; i <= 24; i++) pts.push(cubic(POINT, [21, 51], [LEFT, 42], [LEFT, SHOULDER], i / 24));
  return pts;
})();

/** Sutherland–Hodgman: the part of a polygon inside the convex shield. */
function clipToShield(subject: readonly Pt[]): Pt[] {
  let output: Pt[] = [...subject];
  const clip = SHIELD_POLYGON;
  for (let i = 0; i < clip.length && output.length > 0; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    if (a[0] === b[0] && a[1] === b[1]) continue;
    // The shield runs clockwise on screen (y down): inside is to the right of a→b.
    const inside = (p: Pt): boolean => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0;
    const cross = (p: Pt, q: Pt): Pt => {
      const x1 = p[0], y1 = p[1], x2 = q[0], y2 = q[1];
      const x3 = a[0], y3 = a[1], x4 = b[0], y4 = b[1];
      const d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
      const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / d;
      return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
    };
    const input = output;
    output = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j], q = input[(j + 1) % input.length];
      if (inside(q)) {
        if (!inside(p)) output.push(cross(p, q));
        output.push(q);
      } else if (inside(p)) {
        output.push(cross(p, q));
      }
    }
  }
  return output;
}

function division(subject: readonly Pt[], fill: string, stroke: string | null = null): SymbolShape {
  return shape(polygon(clipToShield(subject)), fill, stroke, stroke === null ? undefined : 0.7);
}

/** A band of waves across the shield from y (crest line) downwards. */
function wavesBelow(y: number, amplitude: number, waves: number): Pt[] {
  const pts: Pt[] = [];
  const steps = waves * 8;
  for (let i = 0; i <= steps; i++) {
    const x = LEFT - 2 + ((RIGHT - LEFT + 4) * i) / steps;
    pts.push([x, y + amplitude * Math.sin((i / steps) * waves * Math.PI * 2)]);
  }
  pts.push([RIGHT + 2, 60], [LEFT - 2, 60]);
  return pts;
}

// ---- tinctures ----------------------------------------------------------------------------------

const OR = '#e3b53c';
const OR_DARK = '#b7862a';
const ARGENT = '#f2f0ea';
const ARGENT_DARK = '#c9c6be';
const GULES = '#b5262b';
const GULES_DARK = '#86191d';
const AZURE = '#2d5fa8';
const SABLE = '#2a2624';
const VERT = '#2f7c40';
const PURPURE = '#6c3383';
const BROWN = '#8b5a2f';
const GREY = '#8e9097';
const GREY_DARK = '#63656c';

export function createCrestArt(ink: string): Readonly<Record<CrestKind, SymbolArt>> {
  const line = 0.9;
  /**
   * The shield with its field, divisions and charge: a solid ink edge below and to the right gives it
   * depth, a lighter sheen on the upper dexter field and a light bevel just inside the rim give it shine.
   * Every paint is opaque, so a crest's opacity fades the whole crest evenly.
   */
  const crest = (field: string, divisions: readonly SymbolShape[], ...charge: SymbolShape[]): SymbolArt => [
    shape(mapPath(SHIELD, ([x, y]) => [x + 1.3, y + 1.7]), ink, ink, 1.7),
    shape(SHIELD, field, null),
    shape(polygon(clipToShield([[LEFT, TOP], [33, TOP], [LEFT, 40]])), tint(field, 0.16), null),
    ...divisions,
    shape(mapPath(SHIELD, ([x, y]) => [32 + (x - 32) * 0.9, 31 + (y - 31) * 0.91]), null, tint(field, 0.45), 0.8),
    ...charge,
    shape(SHIELD, null, ink, 1.7),
  ];

  // Lion rampant, facing dexter (viewer's left): mane, raised forepaws, one hind leg raised, tufted tail.
  const lion: SymbolShape[] = [
    shape(smoothLine([[40.5, 36], [44.5, 33], [45.5, 27], [43.5, 22], [45, 17.5]]), null, ink, 3.3),
    shape(smoothLine([[40.5, 36], [44.5, 33], [45.5, 27], [43.5, 22], [45, 17.5]]), null, OR, 1.7),
    shape(smooth([[45, 19], [42.6, 16.6, 1], [44.6, 15.6], [44.6, 12.6, 1], [46.4, 14.6], [48.6, 13.8, 1], [47.6, 17.2]]), OR, ink, 0.8),
    // Far limbs behind the body.
    shape(smooth([[28, 27], [23, 28], [19, 29.2], [16.4, 29.4, 1], [15.6, 31.6], [16.8, 33.2, 1], [20.5, 33], [24.5, 32.4], [28.5, 32]]), OR, ink, line),
    shape(smooth([[36, 37], [33.5, 41], [29.5, 42.4], [26, 43.4], [23.2, 43.4, 1], [22.4, 45.6], [24, 47.4, 1], [29, 47], [34, 45.6], [38, 41.5]]), OR, ink, line),
    shape(smooth([[24, 21.5], [29, 18.8], [34, 21.6], [38, 27], [41, 32.5], [42, 37.5], [39.5, 41.5], [34.5, 41], [30.6, 36.8], [27, 31.4], [23.6, 27]]), OR, ink, line),
    shape(smooth([[34.5, 32.5], [40.5, 32.2], [43.2, 36.8], [42.2, 41.5], [42.4, 44.6], [45, 46, 1], [45.2, 48.6, 1], [37, 48.6, 1], [37.4, 46], [38, 43.4], [35.4, 40.2], [33.4, 36.6]]), OR, ink, line),
    shape(smooth([[26.5, 21.5], [21.5, 20.6], [17.6, 20.6], [15.2, 21, 1], [14.4, 23.4], [15.4, 25.4, 1], [18.6, 25.4], [22.5, 26], [27, 27.4]]), OR, ink, line),
    // Head and mane.
    shape(smooth([
      [26.5, 8.8, 1], [28.6, 11.8], [31.6, 11, 1], [30.8, 14.2], [33.8, 15.4, 1], [31.6, 17.4], [33, 20.6, 1],
      [29.8, 20.4], [29.4, 23.6, 1], [26.6, 21.8], [24.2, 23.6, 1], [22.8, 20.8], [19.5, 20.6], [17.4, 19.6, 1],
      [18.8, 18.6], [16.2, 17.2, 1], [17.2, 14.4], [19.4, 12.2], [22, 10.4], [23.6, 8.4, 1], [24.6, 10],
    ]), OR, ink, line),
    shape([M(24, 12.5), Q(26.6, 14.8, 26, 19.2), M(27.4, 12.2), Q(30, 15, 29.2, 19.6)], null, OR_DARK, 0.75),
    shape(circle(20.4, 14.2, 0.75), ink, null),
    shape([M(16.6, 17.4), L(15.2, 18.3), L(17.8, 18.9), Z], GULES, ink, 0.55),
    shape([M(34.5, 40.5), Q(36.5, 35.6, 40.4, 34.6), M(28.4, 22.8), Q(30.2, 27, 33.6, 28.2)], null, OR_DARK, 0.75),
    shape([M(14.9, 22.2), L(13.7, 21.8), M(14.5, 24.2), L(13.3, 24.4), M(16.2, 30.2), L(14.9, 30), M(16, 32.4), L(14.8, 32.8),
      M(23, 44.2), L(21.8, 43.9), M(22.9, 46.6), L(21.8, 47.1), M(45, 48.4), L(46.3, 48.8)], null, ink, 0.7),
  ];

  // Eagle displayed: wings raised with fanned primaries, head turned to dexter, fanned tail.
  const eagleHalf: SymbolShape[] = [
    shape(smooth([
      [30, 21], [25.5, 15.5], [21, 12], [16, 10.4, 1], [17.6, 12.9], [13.2, 13.2, 1], [16.4, 15.3], [12.8, 17.3, 1],
      [16.4, 18.9], [13.4, 21.5, 1], [17, 22.3], [15.2, 25.3, 1], [19, 25.1], [18.6, 28.3, 1], [22, 27.1], [26, 28.6], [30, 27.5],
    ]), SABLE, ink, line),
    shape([M(17.6, 12.9), Q(23, 16.5, 27, 21.5), M(16.4, 15.3), L(22, 19), M(16.4, 18.9), L(22.5, 21.5), M(17, 22.3), L(23, 24), M(19, 25.1), L(24, 26)], null, '#5f5753', 0.7),
    shape(smooth([[30, 33.5], [27, 36], [24, 38], [22.5, 40, 1], [25, 39.5], [24.5, 41.5, 1], [26.5, 40], [28.5, 41, 1], [28.5, 38.5], [31, 36]]), OR, ink, 0.7),
  ];
  const wings = eagleHalf.map((s) => ({ ...s, path: mapPath(s.path, ([x, y]) => [32 + (x - 32) * 0.93, y]) }));
  const eagle: SymbolShape[] = [
    ...wings,
    ...mirrorShapes(wings),
    shape(smooth([[28.5, 40], [26.5, 46], [29.5, 45], [32, 48.5], [34.5, 45], [37.5, 46], [35.5, 40]]), SABLE, ink, line),
    shape(smooth([[32, 19], [35.5, 22], [36, 29], [34.5, 37], [32, 41.5], [29.5, 37], [28, 29], [28.5, 22]]), SABLE, ink, line),
    shape(smooth([[33, 21], [35, 17], [33.5, 13.5], [30, 13], [27.5, 14.5], [26.5, 16.5, 1], [28.5, 17], [29.5, 20]]), SABLE, ink, line),
    shape([M(26.8, 15.6), Q(25.3, 16.4, 25.4, 18.2), Q(26.6, 17.5, 28, 17.3)], OR, ink, 0.6),
    shape(circle(29.6, 15.2, 0.75), OR, null),
  ];

  // Dragon passant, facing dexter: horned head on a curved neck, raised bat wing, one foreleg raised, barbed tail.
  const dragon: SymbolShape[] = [
    shape(smooth([
      [27.5, 29], [30.5, 21], [33, 11.5, 1], [36, 16.5], [40, 12.6, 1], [41, 18.5], [46, 17.4, 1], [44.5, 23],
      [48.5, 25, 1], [44, 28.5], [40, 31], [34, 31],
    ]), GULES, ink, line),
    shape([M(33, 12), Q(33.5, 22, 31.5, 29), M(40, 13.2), Q(39, 23, 36, 30.5), M(45.8, 17.8), Q(42, 25, 39.5, 31)], null, GULES_DARK, 0.75),
    shape(smoothLine([[39.5, 35], [44.5, 35.5], [47.2, 39.5], [45.2, 43.8], [40.5, 44.2]]), null, ink, 3.2),
    shape(smoothLine([[39.5, 35], [44.5, 35.5], [47.2, 39.5], [45.2, 43.8], [40.5, 44.2]]), null, GULES, 1.7),
    shape([M(41.4, 44.2), L(37.6, 41.8), L(38.2, 46.6), Z], GULES, ink, 0.7),
    // Far legs, the body and neck, then the near legs.
    shape(smooth([[33, 34], [35, 38], [34.6, 42], [35.2, 44.6, 1], [31.6, 44.6, 1], [32, 41.5], [31, 37]]), GULES, ink, line),
    shape(smooth([[25.5, 31], [21.2, 32.8], [18.4, 34.6], [16.6, 36.2, 1], [16.6, 38, 1], [18.6, 37.4], [22, 35.8], [26.4, 35]]), GULES, ink, line),
    shape(smooth([
      [21.2, 21.5], [22.4, 18.4], [25.2, 20.6], [26.2, 25.2], [28.4, 28.6], [33, 29.6], [38.6, 30.6], [41.4, 33.4],
      [40, 37.2], [35, 36.6], [29.5, 36], [24.5, 34], [22, 29.5], [21, 25],
    ]), GULES, ink, line),
    shape(smooth([[23.2, 30], [27.2, 31.5], [27.6, 36], [26.4, 40.5], [27.4, 43], [28, 44.6, 1], [22.8, 44.6, 1], [23.6, 42.4], [23.4, 38], [22.4, 34]]), GULES, ink, line),
    shape(smooth([[36.2, 31.8], [40.6, 33.2], [41, 38], [39.4, 41.2], [40.8, 43], [41.4, 44.6, 1], [36.8, 44.6, 1], [37.2, 42.4], [36.6, 39], [34.6, 36]]), GULES, ink, line),
    shape(smooth([
      [14.2, 18.8, 1], [14.8, 16.6], [17.4, 15], [20, 14.2], [21.4, 13.6], [24.6, 10.6, 1], [23.4, 14.4], [24.2, 17.4],
      [22.8, 20.6], [19.6, 20.8], [17.2, 19.9], [15, 20.8, 1], [15.8, 19.4],
    ]), GULES, ink, line),
    shape(circle(19.8, 16.6, 0.7), OR, null),
    shape([M(14.8, 16.8), L(15.6, 17.4)], null, ink, 0.6),
    shape([M(22.6, 22.4), Q(24, 26.6, 26.6, 29.4), M(24.2, 31.4), Q(29, 34.2, 36.4, 34.2)], null, GULES_DARK, 0.7),
    shape(polygon([[24.6, 20.4], [26.6, 19.6], [26, 22]]), GULES, ink, 0.6),
    shape(polygon([[27.4, 27.4], [29.2, 26.4], [29.6, 28.8]]), GULES, ink, 0.6),
    shape(polygon([[31.4, 29.4], [33, 27.8], [34, 30]]), GULES, ink, 0.6),
    shape([M(16.6, 36.4), L(15.4, 36.6), M(16.8, 37.8), L(15.6, 38.4), M(22.8, 44.6), L(21.8, 44.8), M(36.8, 44.6), L(35.8, 44.8)], null, ink, 0.7),
  ];

  // A crenellated tower with a gate and windows.
  const tower: SymbolShape[] = [
    shape(polygon([
      [21.5, 21], [21.5, 13.5], [25.5, 13.5], [25.5, 16.5], [30, 16.5], [30, 13.5], [34, 13.5], [34, 16.5],
      [38.5, 16.5], [38.5, 13.5], [42.5, 13.5], [42.5, 21], [40, 22.5], [40, 46], [24, 46], [24, 22.5],
    ]), ARGENT, ink, line),
    shape([M(24, 22.5), L(40, 22.5), M(21.5, 21), L(42.5, 21)], null, ink, 0.7),
    shape([
      M(24.4, 28), L(39.6, 28), M(24.4, 33.5), L(39.6, 33.5), M(24.4, 39), L(39.6, 39),
      M(29, 22.6), L(29, 28), M(35, 22.6), L(35, 28), M(27, 28), L(27, 33.5), M(37, 28), L(37, 33.5),
      M(26, 39), L(26, 46), M(38, 39), L(38, 46),
    ], null, ARGENT_DARK, 0.6),
    shape([M(28.5, 46), L(28.5, 41), Q(28.5, 37, 32, 37), Q(35.5, 37, 35.5, 41), L(35.5, 46), Z], SABLE, ink, 0.8),
    shape([M(30.5, 29.5), L(30.5, 26.8), Q(32, 24.8, 33.5, 26.8), L(33.5, 29.5), Z], SABLE, ink, 0.7),
    shape(polygon([[24, 46], [40, 46], [41.5, 48], [22.5, 48]]), ARGENT_DARK, ink, 0.8),
  ];

  // A royal crown: band with jewels, five points topped by pearls, two arches and an orb cross.
  const crown: SymbolShape[] = [
    shape(smooth([
      [19.5, 37.5, 1], [17.5, 22, 1], [23, 29], [25.5, 19.5, 1], [29, 28.5], [32, 17, 1], [35, 28.5],
      [38.5, 19.5, 1], [41, 29], [46.5, 22, 1], [44.5, 37.5, 1],
    ]), OR, ink, line),
    shape([M(23, 29.5), Q(24, 34, 25, 36), M(29, 28.8), L(29.6, 36), M(35, 28.8), L(34.4, 36), M(41, 29.5), Q(40, 34, 39, 36)], null, OR_DARK, 0.7),
    shape(circle(17.5, 21.2, 1.6), ARGENT, ink, 0.7),
    shape(circle(25.5, 18.7, 1.6), ARGENT, ink, 0.7),
    shape(circle(32, 15.4, 1.9), ARGENT, ink, 0.7),
    shape(circle(38.5, 18.7, 1.6), ARGENT, ink, 0.7),
    shape(circle(46.5, 21.2, 1.6), ARGENT, ink, 0.7),
    shape([M(19.2, 36.5), Q(32, 39, 44.8, 36.5), L(45.2, 42), Q(32, 44.5, 18.8, 42), Z], OR, ink, line),
    shape([M(19.6, 38.6), Q(32, 41, 44.4, 38.6)], null, OR_DARK, 0.6),
    shape(ellipse(32, 40.1, 2.3, 1.7), GULES, ink, 0.6),
    shape(ellipse(25, 39.6, 1.6, 1.3), AZURE, ink, 0.6),
    shape(ellipse(39, 39.6, 1.6, 1.3), AZURE, ink, 0.6),
    shape(polygon([[31.2, 23], [32.8, 23], [33.8, 25.4], [32, 27.6], [30.2, 25.4]]), GULES, ink, 0.6),
  ];

  // Two swords in saltire, points up, with gold hilts.
  const sword: SymbolShape[] = [
    shape(polygon([[30.5, 39], [30.5, 14], [32, 10], [33.5, 14], [33.5, 39]]), ARGENT, ink, line),
    shape([M(32, 12.5), L(32, 38.5)], null, ARGENT_DARK, 0.7),
    shape(smooth([[25.5, 39.2, 1], [38.5, 39.2, 1], [39.4, 40.7], [38.5, 42.2, 1], [25.5, 42.2, 1], [24.6, 40.7]]), OR, ink, 0.8),
    shape(polygon([[30.9, 42.2], [33.1, 42.2], [33.1, 47], [30.9, 47]]), BROWN, ink, 0.8),
    shape(circle(32, 48.6, 1.8), OR, ink, 0.8),
  ];
  const swords: SymbolShape[] = [...rotateShapes(sword, [32, 32], -40), ...rotateShapes(sword, [32, 32], 40)];

  // A stag's head caboshed (facing out) with branching antlers.
  const antler: SymbolShape[] = [
    shape(smoothLine([[29.5, 24], [27, 20], [23.5, 17], [20, 15], [17, 11.5]]), null, ink, 3.3),
    shape(smoothLine([[25.5, 18.5], [25, 14.5], [26, 11]]), null, ink, 2.8),
    shape(smoothLine([[21.5, 16], [20.5, 12.5], [21.5, 9.8]]), null, ink, 2.6),
    shape(smoothLine([[27.8, 21.5], [23.5, 21.5], [20.5, 19.5]]), null, ink, 2.6),
    shape(smoothLine([[29.5, 24], [27, 20], [23.5, 17], [20, 15], [17, 11.5]]), null, OR, 1.8),
    shape(smoothLine([[25.5, 18.5], [25, 14.5], [26, 11]]), null, OR, 1.4),
    shape(smoothLine([[21.5, 16], [20.5, 12.5], [21.5, 9.8]]), null, OR, 1.3),
    shape(smoothLine([[27.8, 21.5], [23.5, 21.5], [20.5, 19.5]]), null, OR, 1.3),
  ];
  const earHalf: SymbolShape[] = [
    shape(smooth([[28.5, 27], [24.5, 25.5], [20.5, 26.5, 1], [23.5, 29.5], [28, 30]]), BROWN, ink, line),
    shape([M(27, 27.8), Q(24.5, 27.2, 22.8, 27.4)], null, '#d9b98a', 0.8),
  ];
  const stag: SymbolShape[] = [
    ...antler,
    ...mirrorShapes(antler),
    ...earHalf,
    ...mirrorShapes(earHalf),
    shape(smooth([
      [32, 23.5], [36, 24], [37.5, 28], [37, 33], [35.5, 39], [34.5, 44], [32, 46.5], [29.5, 44], [28.5, 39],
      [27, 33], [26.5, 28], [28, 24],
    ]), BROWN, ink, line),
    shape(smooth([[32, 37], [34.4, 39], [34, 43.6], [32, 45.4], [30, 43.6], [29.6, 39]]), '#c79a62', null),
    shape(ellipse(32, 44.6, 1.6, 1.1), SABLE, null),
    shape(ellipse(29.2, 31, 1.1, 0.8, -20), SABLE, null),
    shape(ellipse(34.8, 31, 1.1, 0.8, 20), SABLE, null),
    shape([M(32, 25.5), L(32, 35)], null, '#6d4522', 0.6),
  ];

  // A heraldic rose: five outer petals, five inner, a seeded centre and green barbs.
  const petals = (r: number, w: number, turn: number): PathCommand[] => {
    const out: PathCommand[] = [];
    for (let i = 0; i < 5; i++) {
      const a = ((i * 72 + turn - 90) * Math.PI) / 180;
      const tip: Pt = [32 + Math.cos(a) * r, 31 + Math.sin(a) * r];
      const side = (da: number, d: number): Pt => [32 + Math.cos(a + da) * d, 31 + Math.sin(a + da) * d];
      const left = side(-w, r * 0.55), right = side(w, r * 0.55);
      const cl = side(-w * 1.05, r * 1.12), cr = side(w * 1.05, r * 1.12);
      out.push(M(32, 31), L(left[0], left[1]), Q(cl[0], cl[1], tip[0], tip[1]), Q(cr[0], cr[1], right[0], right[1]), Z);
    }
    return out;
  };
  const barbs: PathCommand[] = [];
  for (let i = 0; i < 5; i++) {
    const a = ((i * 72 + 36 - 90) * Math.PI) / 180;
    const p = (da: number, d: number): Pt => [32 + Math.cos(a + da) * d, 31 + Math.sin(a + da) * d];
    const [bx, by] = p(-0.2, 8.5), [tx, ty] = p(0, 14.6), [cx, cy] = p(0.2, 8.5);
    barbs.push(M(bx, by), L(tx, ty), L(cx, cy), Z);
  }
  const rose: SymbolShape[] = [
    shape(barbs, VERT, ink, 0.7),
    shape(petals(12.5, 0.62, 0), GULES, ink, line),
    shape(petals(7.4, 0.62, 36), '#d8484a', ink, 0.7),
    shape(circle(32, 31, 3), OR, ink, 0.7),
    shape([...circle(32, 31, 1.2), ...circle(30.4, 29.8, 0.4), ...circle(33.6, 29.8, 0.4), ...circle(33.6, 32.2, 0.4), ...circle(30.4, 32.2, 0.4)], OR_DARK, null),
  ];

  // A wolf's head in profile, facing dexter, with pricked ears, a long snout, bared teeth and a ragged neck.
  const wolf: SymbolShape[] = [
    shape(smooth([
      [16.5, 27, 1], [19, 24.5], [24, 22], [27, 17.5], [28.5, 11.5, 1], [31.5, 16], [33.5, 15.5], [37.5, 10.5, 1],
      [38.5, 17], [40.5, 22], [42, 28], [42.5, 33], [44, 37], [42, 37.5, 1], [44.5, 41, 1], [41, 41, 1],
      [42.5, 45, 1], [38.5, 43.5, 1], [38.5, 47, 1], [35, 44, 1], [32.5, 46.5, 1], [31, 42], [29.5, 37],
      [26, 33], [22.5, 31.5, 1], [19, 31, 1], [21, 29.5, 1], [17.5, 29, 1],
    ]), GREY, ink, line),
    shape(smooth([[29.5, 14.5], [31, 18], [29, 19.5], [28.5, 16]]), '#5d5f66', null),
    shape(smooth([[37, 13.5], [37.3, 18.5], [35, 19], [35.5, 16]]), '#5d5f66', null),
    shape([M(30, 21), Q(34, 26, 33, 33), M(36, 24), Q(39, 30, 37.5, 36), M(33, 36), Q(35.5, 39.5, 34.8, 43)], null, GREY_DARK, 0.7),
    shape([M(19.2, 29.6), L(20, 30.6), L(20.6, 29.3), L(21.6, 30.8), L(22.3, 29.6)], null, ARGENT, 0.7),
    shape(ellipse(16.9, 27.1, 1, 0.8), SABLE, null),
    shape([M(25.2, 22.2), Q(27, 21, 28.4, 22.2), Q(26.8, 23.4, 25.2, 22.2), Z], OR, ink, 0.5),
  ];

  // An anchor with ring, stock and curved arms with flukes.
  const anchor: SymbolShape[] = [
    shape([...circle(32, 14.5, 3), ...circle(32, 14.5, 1.6)], OR, ink, line),
    shape(smooth([[21.5, 20.5, 1], [42.5, 20.5, 1], [43.5, 21.7], [42.5, 23, 1], [21.5, 23, 1], [20.5, 21.7]]), OR, ink, line),
    shape(polygon([[30.6, 17.2], [33.4, 17.2], [33.4, 42], [30.6, 42]]), OR, ink, line),
    shape([
      M(30.8, 44.5), Q(23, 44, 20.5, 35.5), L(18, 37.5), L(18.6, 31), L(24.5, 33.2), L(22.4, 34.5),
      Q(25, 40.6, 31, 41.2), L(33, 41.2), Q(39, 40.6, 41.6, 34.5), L(39.5, 33.2), L(45.4, 31), L(46, 37.5),
      L(43.5, 35.5), Q(41, 44, 33.2, 44.5), L(32, 47), Z,
    ], OR, ink, line),
    shape([M(32, 23.5), L(32, 41)], null, OR_DARK, 0.7),
  ];

  return {
    'crest-lion': crest(GULES, [], ...lion),
    'crest-eagle': crest(OR, [], ...eagle),
    'crest-dragon': crest(ARGENT, [], ...dragon),
    'crest-tower': crest(AZURE, [], ...tower),
    'crest-crown': crest(PURPURE, [], ...crown),
    'crest-swords': crest(SABLE, [], ...swords),
    'crest-stag': crest(VERT, [], ...stag),
    'crest-rose': crest(ARGENT, [
      division([[32, 0], [64, 0], [64, 64], [32, 64]], VERT),
      shape([M(32, TOP), L(32, 56)], null, ink, 0.8),
    ], ...rose),
    'crest-wolf': crest(ARGENT, [
      division([[0, 0], [64, 0], [64, 60]], AZURE),
      shape(polygon(clipToShield([[LEFT, TOP], [LEFT + 0.6, TOP], [64, 60.6], [64, 60]])), null, ink, 0.8),
    ], ...wolf),
    'crest-anchor': crest(AZURE, [
      division(wavesBelow(43.5, 1.6, 3), ARGENT, ink),
      division(wavesBelow(48.5, 1.6, 3), AZURE, ink),
    ], ...anchor),
  };
}
