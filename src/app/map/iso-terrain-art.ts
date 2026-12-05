import type { PathCommand, SymbolArt } from './symbol-art';
import { ellipsePoint, polygon, polyline, scene, type IsoTone, type Pt, type Scene } from './iso-symbol-art';

/**
 * The 3D mountains and hills: faceted rock peaks and grassy mounds in the light model of the 3D
 * settlements (iso-symbol-art.ts). Light comes from the upper left, so of a peak's four visible facets
 * the far-left one is brightest, then the front-left, the front-right and the far-right; every symbol
 * starts with one translucent ground shadow cast to the lower right.
 */

export const ISO_ROCK: IsoTone = { top: '#e4dac8', lit: '#c4b69d', shade: '#8f826d', core: '#716556' };
/** Peaks at the back of a range are lighter, as if seen through a little air. */
export const ISO_ROCK_FAR: IsoTone = { top: '#ece5d8', lit: '#d6cbb7', shade: '#a59985', core: '#8b7f6d' };
export const ISO_SNOW: IsoTone = { top: '#ffffff', lit: '#f1f4f7', shade: '#c9d3df', core: '#a9b6c6' };
export const ISO_GRASS: IsoTone = { top: '#c3d594', lit: '#9cb569', shade: '#718d4b', core: '#566f39' };
const ISO_GRASS_FAR: IsoTone = { top: '#ceddaa', lit: '#adc283', shade: '#879f64', core: '#6e864f' };

/** Ink over the shaded and the darkest facets. */
const SHADE_INK = 0.1;
const CORE_INK = 0.18;

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** A repeatable value in -0.5..0.5 for the jagged details of one peak. */
function jitter(seed: number, i: number, k: number): number {
  const value = Math.sin(seed * 91.7 + i * 12.9898 + k * 78.233) * 43758.5453;
  return value - Math.floor(value) - 0.5;
}

export interface Peak {
  /** Centre of the base. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly tone?: IsoTone;
  /** Share of the height (from the top) under snow. */
  readonly snow?: number;
  /** Apex offset as a share of the width. */
  readonly lean?: number;
  readonly seed?: number;
  /** Strata lines and gullies; the small back peaks of a range leave them out. */
  readonly detail?: boolean;
}

/** Foot angles of the five ridges on the front half of the base ellipse, left to right. */
const FEET = [Math.PI, Math.PI * 0.8, Math.PI * 0.45, Math.PI * 0.14, 0];
/** Drop fractions sampled along each ridge, apex (0) to foot (1). */
const DROPS = [0, 0.2, 0.42, 0.66, 1];

/** The geometry of one peak: ridges from the apex to the feet and the base arc between the feet. */
export class PeakShape {
  readonly ridges: Pt[][];
  readonly apex: Pt;
  readonly rx: number;
  readonly ry: number;

  constructor(readonly spec: Peak) {
    const { x, y, w, h, lean = -0.04, seed = 1 } = spec;
    this.rx = w / 2;
    this.ry = w * 0.11;
    this.apex = [x + lean * w, y - h];
    this.ridges = FEET.map((angle, i) => {
      const foot = ellipsePoint(x, y, this.rx, this.ry, angle);
      const outer = i === 0 || i === FEET.length - 1;
      return DROPS.map((d, k) => {
        if (k === 0) return this.apex;
        if (k === DROPS.length - 1) return foot;
        // Outer ridges are concave like real slopes, with a jagged shoulder; inner ridges kink a little.
        const across = outer ? d ** 0.92 : d ** 1.02;
        const jag = jitter(seed, i, k) * w * (outer ? 0.05 : 0.09);
        // A shoulder on each outer ridge: the right one higher, so the peak has a secondary summit.
        const shoulder = i === FEET.length - 1 && k === 3 ? [w * 0.05, -h * 0.08] : i === 0 && k === 2 ? [-w * 0.03, -h * 0.03] : [0, 0];
        return [this.apex[0] + (foot[0] - this.apex[0]) * across + jag + shoulder[0], this.apex[1] + (foot[1] - this.apex[1]) * d + Math.abs(jag) * 0.3 + shoulder[1]];
      });
    });
  }

  /** The point a drop fraction d down ridge i. */
  ridge(i: number, d: number): Pt {
    const points = this.ridges[i];
    for (let k = 1; k < DROPS.length; k++) {
      if (d <= DROPS[k]) return lerp(points[k - 1], points[k], (d - DROPS[k - 1]) / (DROPS[k] - DROPS[k - 1]));
    }
    return points[points.length - 1];
  }

  /** A point on facet i (between ridges i and i + 1): d down, s across. */
  facet(i: number, d: number, s: number): Pt {
    return lerp(this.ridge(i, d), this.ridge(i + 1, d), s);
  }

  /** The base arc from foot i to foot j (j > i), without its end points. */
  base(i: number, j: number, steps = 3): Pt[] {
    const points: Pt[] = [];
    for (let k = i; k < j; k++) {
      for (let n = 1; n < steps; n++) points.push(ellipsePoint(this.spec.x, this.spec.y, this.rx, this.ry, FEET[k] + ((FEET[k + 1] - FEET[k]) * n) / steps));
      if (k + 1 < j) points.push(this.ridges[k + 1][DROPS.length - 1]);
    }
    return points;
  }

  silhouette(): Pt[] {
    const last = this.ridges.length - 1;
    return [...this.ridges[0], ...this.base(0, last), ...[...this.ridges[last]].reverse().slice(0, -1)];
  }

  facetPolygon(i: number): Pt[] {
    return [...this.ridges[i], ...this.base(i, i + 1), ...[...this.ridges[i + 1]].reverse().slice(0, -1)];
  }
}

/** The ground shadow of a peak, cast from its front feet to the lower right. */
function peakShadow(s: Scene, shape: PeakShape): void {
  const { x, y, w, h } = shape.spec;
  const right = shape.ridges[4][DROPS.length - 1];
  s.shadowPolygon([
    shape.ridges[1][DROPS.length - 1],
    ...shape.base(1, 4),
    right,
    [right[0] + h * 0.22, right[1] + h * 0.07],
    [x + w * 0.3 + h * 0.12, y + shape.ry + h * 0.09],
    [x - w * 0.1, y + shape.ry * 1.05],
  ]);
}

/**
 * A faceted rock peak: an inked silhouette, four facets from brightest (far left) to darkest (far right),
 * gullies and strata lines, an optional snow cap that follows the facets, then the outline again on top.
 */
export function peak(s: Scene, spec: Peak, shadow = true): PeakShape {
  const shape = new PeakShape(spec);
  const tone = spec.tone ?? ISO_ROCK;
  const seed = spec.seed ?? 1;
  const outline = Math.max(0.8, Math.min(1.15, spec.w * 0.035));
  if (shadow) peakShadow(s, shape);
  const silhouette = shape.silhouette();
  s.inked(silhouette, tone.lit, outline);
  const fills = [tone.top, tone.lit, tone.shade, tone.core];
  fills.forEach((fill, i) => {
    if (i !== 1) s.flat(shape.facetPolygon(i), fill);
  });
  // Translucent ink deepens the shaded side in every theme, also where Parchment lifts the tones.
  s.flat(shape.facetPolygon(2), s.ink, SHADE_INK);
  s.flat(shape.facetPolygon(3), s.ink, CORE_INK);
  if (spec.detail ?? true) {
    // Gullies: a dark crease down each front facet from its upper ridge, and a lit crest on the shaded side.
    const creases: PathCommand[] = [];
    for (const i of [0, 1, 2]) {
      const s0 = 0.42 + jitter(seed, i, 5) * 0.2, d0 = 0.3 + jitter(seed, i, 9) * 0.1;
      creases.push(...polygon([shape.facet(i, d0, s0), shape.facet(i, 0.86, s0 + 0.12), shape.facet(i, 0.8, s0 - 0.02)]));
    }
    s.add(creases, tone.core, null, 1, 0.45);
    s.add(polyline([shape.facet(2, 0.36, 0.55), shape.facet(2, 0.62, 0.62), shape.facet(2, 0.84, 0.58)]), null, tone.lit, 0.6, 0.7);
    // Strata: a few short lines across the facets, tilted with the rock.
    const strata: PathCommand[] = [];
    for (const [i, d] of [[1, 0.6], [2, 0.72]]) {
      const at = d + jitter(seed, i, d * 10) * 0.06;
      strata.push(...polyline([shape.facet(i, at, 0.2), shape.facet(i, at + 0.05, 0.55), shape.facet(i, at + 0.02, 0.8)]));
    }
    s.add(strata, null, tone.core, 0.5, 0.6);
  }
  // The foot of the slope sits a little darker, where the rock meets the ground.
  const band = [shape.ridge(0, 0.86), ...[1, 2, 3, 4].flatMap((i) => [shape.facet(i - 1, 0.84 + jitter(seed, i, 40) * 0.05, 0.5), shape.ridge(i, 0.86)])];
  s.flat([...band, shape.ridges[4][DROPS.length - 1], ...shape.base(0, 4).reverse(), shape.ridges[0][DROPS.length - 1]], s.ink, 0.1);
  if (spec.snow) snowCap(s, shape, spec.snow, seed);
  // The main ridge between the lit and the shaded side, crisp near the top and fading into the base.
  s.add(polyline([shape.ridge(2, 0), shape.ridge(2, 0.2), shape.ridge(2, 0.42), shape.ridge(2, 0.6)]), null, s.ink, outline * 0.6, 0.75);
  s.add(polygon(silhouette), null, s.ink, outline);
  return shape;
}

/** A snow cap down to `share` of the height, its lower edge zigzagging between the ridges. */
function snowCap(s: Scene, shape: PeakShape, share: number, seed: number): void {
  const reach = [0, 1, 2, 3, 4].map((i) => share + 0.06 + jitter(seed, i, 20) * 0.08);
  const edge = (i: number): Pt[] => [0.25, 0.5, 0.75].map((t, k) => shape.facet(i, share + (k % 2 === 0 ? -0.07 : 0.05) + jitter(seed, i, 30 + k) * 0.05, t));
  const capOf = (i: number): Pt[] => [shape.apex, shape.ridge(i, reach[i]), ...edge(i), shape.ridge(i + 1, reach[i + 1])];
  const outline: Pt[] = [shape.apex];
  for (let i = 0; i < 4; i++) outline.push(shape.ridge(i, reach[i]), ...edge(i));
  outline.push(shape.ridge(4, reach[4]));
  s.inked(outline, ISO_SNOW.lit, 0.7);
  [ISO_SNOW.top, ISO_SNOW.lit, ISO_SNOW.shade, ISO_SNOW.core].forEach((fill, i) => {
    if (i !== 1) s.flat(capOf(i), fill);
  });
  s.add(polygon(outline), null, s.ink, 0.7);
}

export interface Mound {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly tone?: IsoTone;
}

/** Points of a quadratic Bezier from a through control c to b. */
function bezier(a: Pt, c: Pt, b: Pt, steps = 6): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return [(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
  });
}

/**
 * A rounded grassy mound: lit body, a shaded side and a deeper core to the lower right, a highlight cap on
 * the upper left and a few grass tufts.
 */
export function mound(s: Scene, { x, y, w, h, tone = ISO_GRASS }: Mound, shadow = true): void {
  const rx = w / 2, ry = w * 0.17;
  const top = (t: number): Pt => [x + rx * t, y - h * Math.max(0, 1 - t * t) ** 0.62];
  const front = (a: number): Pt => ellipsePoint(x, y, rx, ry, a);
  const profile = (t0: number, t1: number): Pt[] => Array.from({ length: 13 }, (_, i) => top(t0 + ((t1 - t0) * i) / 12));
  const arcOf = (a0: number, a1: number): Pt[] => Array.from({ length: 9 }, (_, i) => front(a0 + ((a1 - a0) * i) / 8));
  if (shadow) s.shadowEllipse(x + rx * 0.28, y + ry * 0.5, rx * 1.02, ry * 1.25);
  const outline = Math.max(0.8, Math.min(1.1, w * 0.03));
  const silhouette = [...profile(-1, 1), ...arcOf(0, Math.PI).slice(1, -1)];
  s.inked(silhouette, tone.lit, outline);
  const crescent = (t0: number, a1: number, bow: number, fill: string, opacity?: number): void => {
    const start = top(t0), end = front(a1);
    const control: Pt = [(start[0] + end[0]) / 2 + rx * bow, (start[1] + end[1]) / 2 - h * 0.05];
    s.flat([...profile(t0, 1), ...arcOf(0, a1).slice(1), ...bezier(end, control, start).slice(1, -1)], fill, opacity);
  };
  crescent(0.12, Math.PI * 0.42, -0.02, tone.shade);
  crescent(0.12, Math.PI * 0.42, -0.02, s.ink, SHADE_INK);
  crescent(0.55, Math.PI * 0.22, 0.12, tone.core);
  crescent(0.55, Math.PI * 0.22, 0.12, s.ink, SHADE_INK);
  const [hx, hy] = top(-0.35);
  s.add(ellipseCap(hx + rx * 0.02, hy + h * 0.2, rx * 0.34, h * 0.15), tone.top, null, 1, 0.85);
  // Grass tufts on the lit side.
  const tufts: Pt[] = [[-0.55, 0.45], [-0.15, 0.62], [-0.68, 0.18]].map(([t, f]) => [x + rx * t, y - h * f * 0.7]);
  s.add(tufts.flatMap(([tx, ty]) => {
    const k = Math.max(0.6, w / 40);
    return [...polyline([[tx - 1.1 * k, ty - 1.2 * k], [tx, ty], [tx + 0.2 * k, ty - 1.6 * k]]), ...polyline([[tx, ty], [tx + 1.2 * k, ty - 1.1 * k]])];
  }), null, tone.shade, 0.55, 0.9);
  s.add(polygon(silhouette), null, s.ink, outline);
}

function ellipseCap(cx: number, cy: number, rx: number, ry: number): ReturnType<typeof polygon> {
  return polygon(Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    const x = rx * Math.cos(a), y = ry * Math.sin(a), rot = -0.3;
    return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)] as Pt;
  }));
}

function isoPeak(ink: string): SymbolArt {
  const s = scene(ink);
  peak(s, { x: 30, y: 52, w: 58, h: 40, seed: 3 });
  return s.art({ width: 56, height: 54, bottom: 59 });
}

function isoSnowyPeak(ink: string): SymbolArt {
  const s = scene(ink);
  peak(s, { x: 30, y: 52, w: 56, h: 44, seed: 7, snow: 0.46, lean: -0.02 });
  return s.art({ width: 56, height: 56, bottom: 59 });
}

function isoRange(ink: string): SymbolArt {
  const s = scene(ink);
  peak(s, { x: 17, y: 40, w: 30, h: 24, seed: 11, tone: ISO_ROCK_FAR, detail: false });
  peak(s, { x: 41, y: 37, w: 36, h: 33, seed: 5, tone: ISO_ROCK_FAR, snow: 0.34, detail: false });
  peak(s, { x: 26, y: 53, w: 38, h: 31, seed: 2 });
  peak(s, { x: 50, y: 55, w: 26, h: 19, seed: 8 });
  return s.art({ width: 60, height: 54, bottom: 59 });
}

function isoHill(ink: string): SymbolArt {
  const s = scene(ink);
  mound(s, { x: 31, y: 50, w: 54, h: 19 });
  return s.art({ width: 56, height: 32, bottom: 55 });
}

function isoFoothills(ink: string): SymbolArt {
  const s = scene(ink);
  mound(s, { x: 19, y: 43, w: 30, h: 10, tone: ISO_GRASS_FAR });
  mound(s, { x: 44, y: 41, w: 32, h: 12, tone: ISO_GRASS_FAR });
  mound(s, { x: 30, y: 52, w: 38, h: 12 });
  return s.art({ width: 58, height: 34, bottom: 55 });
}

export type IsoTerrainKind = 'iso-peak' | 'iso-snowy-peak' | 'iso-range' | 'iso-hill' | 'iso-foothills';

export function createIsoTerrainArt(ink: string): Readonly<Record<IsoTerrainKind, SymbolArt>> {
  return {
    'iso-peak': isoPeak(ink),
    'iso-snowy-peak': isoSnowyPeak(ink),
    'iso-range': isoRange(ink),
    'iso-hill': isoHill(ink),
    'iso-foothills': isoFoothills(ink),
  };
}
