import type { PathCommand, SymbolArt } from './symbol-art';
import { ellipsePoint, polygon, polyline, scene, type IsoTone, type Pt, type Scene } from './iso-symbol-art';

/**
 * The 3D mountains and hills: faceted rock peaks and grassy mounds in the light model of the 3D
 * settlements (iso-symbol-art.ts). Light comes from the upper left, so of a peak's four visible facets
 * the far-left one is brightest, then the front-left, the front-right and the far-right. Each comes in two
 * looks (IsoLook): blended, where to sit in the terrain rather than on it each body is outlined along its
 * flanks only and its base thins out into the ground in stacked translucent bands, with scree or tufts
 * along it and a soft layered shadow to the lower right, starting at the base; and outlined, where the
 * whole silhouette is inked and one translucent ground shadow is cast to the lower right.
 */

/** Blended: the base thins out into the ground. Outlined: the whole silhouette is inked, on a hard shadow. */
export type IsoLook = 'blended' | 'outlined';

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

  /** The whole outline, for the outlined look. */
  silhouette(): Pt[] {
    const last = this.ridges.length - 1;
    return [...this.ridges[0], ...this.base(0, last), ...[...this.ridges[last]].reverse().slice(0, -1)];
  }

  /** Facet i down to the base, for the outlined look. */
  facetPolygon(i: number): Pt[] {
    return [...this.ridges[i], ...this.base(i, i + 1), ...[...this.ridges[i + 1]].reverse().slice(0, -1)];
  }

  /** The point on the base ellipse under facet i, s across it. */
  ground(i: number, s: number): Pt {
    return ellipsePoint(this.spec.x, this.spec.y, this.rx, this.ry, FEET[i] + (FEET[i + 1] - FEET[i]) * s);
  }

  /**
   * A point on facet i, d down and s across, where the lower slope runs out to the curved base: below the
   * fade it heads straight for the base ellipse, and a d past 1 reaches a little beyond it.
   */
  surface(i: number, d: number, s: number): Pt {
    if (d <= PEAK_FADE) return this.facet(i, d, s);
    return lerp(this.facet(i, PEAK_FADE, s), this.ground(i, s), (d - PEAK_FADE) / (1 - PEAK_FADE));
  }

  /** The line across facet i at drop d(u), u = i + s running 0..4 from the left foot to the right one. */
  across(i: number, d: (u: number) => number): Pt[] {
    return EDGE_STEPS.map((s) => this.surface(i, d(i + s), s));
  }

  /** The part of facet i above a drop line, opaque rock. */
  upperFacet(i: number, d: (u: number) => number): Pt[] {
    const upper = DROPS.findIndex((drop) => drop >= PEAK_FADE);
    return [...this.ridges[i].slice(0, upper), ...this.across(i, d), ...this.ridges[i + 1].slice(1, upper).reverse()];
  }

  /** The strip of facet i between two drop lines. */
  strip(i: number, top: (u: number) => number, bottom: (u: number) => number): Pt[] {
    return [...this.across(i, top), ...this.across(i, bottom).reverse()];
  }

  /** The flanks from drop d on the left outer ridge over the apex to drop d on the right one. */
  flanks(d: number): Pt[] {
    const side = (i: number): Pt[] => [...this.ridges[i].filter((_, k) => DROPS[k] < d), this.ridge(i, d)];
    return [...side(0).reverse(), ...side(this.ridges.length - 1).slice(1)];
  }
}

/** Where the rock starts to thin out into the ground, as a drop down the ridges. */
const PEAK_FADE = 0.78;
const EDGE_STEPS = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];

/**
 * The alphas of the stacked fade bands of a base. Each band runs from just above the fade line down to its
 * own wavy edge, shortest and densest first, so together the colour thins from about 0.9 to about 0.13
 * towards the ground; their edges wobble out of step, so the steps dissolve instead of reading as stripes.
 */
export const ISO_FADE_OPACITIES = [0.6, 0.4, 0.3, 0.24, 0.18, 0.13] as const;

interface FadeBand {
  /** The lower edge: a drop down the ridges (peaks) or a level (mounds). */
  readonly to: number;
  readonly wave: number;
  readonly opacity: number;
}

const bands = (edges: readonly (readonly [number, number])[]): FadeBand[] => edges.map(([to, wave], k) => ({ to, wave, opacity: ISO_FADE_OPACITIES[k] }));

const PEAK_BANDS = bands([[0.82, 0.02], [0.86, 0.024], [0.9, 0.026], [0.94, 0.028], [0.98, 0.03], [1.03, 0.07]]);

/** A gentle, rocky wobble in -1..1 along a base, different for each band. */
function wave(seed: number, u: number, k: number): number {
  return Math.sin(u * 2.9 + seed * 1.7 + k * 2.3) * 0.55 + Math.sin(u * 7.3 + seed * 0.9 + k * 1.1) * 0.3 + Math.sin(u * 15.1 + seed + k * 3.7) * 0.15;
}

/** A colour mixed towards another by t: the flat equivalent of a translucent overlay. */
function mix(a: string, b: string, t: number): string {
  const channels = (color: string): number[] => [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
  const [ca, cb] = [channels(a), channels(b)];
  return '#' + ca.map((value, i) => Math.round(value + (cb[i] - value) * t).toString(16).padStart(2, '0')).join('');
}

/**
 * A soft ground shadow: the front of a base arc swept to the lower right, in three layers. The wide faint
 * layer starts under the fading slope and the short dense one at the base, so the shadow deepens towards
 * the base without a hard edge where it starts.
 */
function sweptShadow(s: Scene, arc: (scale: number, from: number) => Pt[], dx: number, dy: number): void {
  s.softShadow(([[0.84, 0.74, 1], [0.92, 0.66, 0.66], [1, 0.58, 0.36]] as const).map(([scale, from, reach]) => {
    const points = arc(scale, from);
    return [...points, ...[...points].reverse().map((p): Pt => [p[0] + dx * reach, p[1] + dy * reach])];
  }));
}

/** The ground shadow of a peak, from its base to the lower right. */
function peakShadow(s: Scene, shape: PeakShape): void {
  const { x, y, h } = shape.spec;
  const arc = (scale: number, from: number): Pt[] => Array.from({ length: 13 }, (_, i) => ellipsePoint(x, y, shape.rx * scale, shape.ry * scale, Math.PI * (from - ((from + 0.12) * i) / 12)));
  sweptShadow(s, arc, h * 0.26, h * 0.05 + shape.ry * 0.45);
}

/** The hard ground shadow of an outlined peak, cast from its front feet to the lower right. */
function outlinedPeakShadow(s: Scene, shape: PeakShape): void {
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

/** The opaque rock of a blended peak above its fade line, and the translucent bands below it. */
function blendedPeakBody(s: Scene, shape: PeakShape, tone: IsoTone, seed: number, outline: number): void {
  // Under the facets: the lit rock, its ink outline open along the base.
  s.add(polyline(shape.flanks(PEAK_FADE)), tone.lit, s.ink, outline);
  const fadeLine = (u: number): number => PEAK_FADE + wave(seed, u, 0) * 0.012;
  const fills = [tone.top, tone.lit, tone.shade, tone.core];
  fills.forEach((fill, i) => s.flat(shape.upperFacet(i, fadeLine), fill));
  // Translucent ink deepens the shaded side in every theme, also where Parchment lifts the tones.
  s.flat(shape.upperFacet(2, fadeLine), s.ink, SHADE_INK);
  s.flat(shape.upperFacet(3, fadeLine), s.ink, CORE_INK);
  // The base: each band holds the same facet colours (the ink overlays mixed in), stacked translucent.
  const faded = [tone.top, tone.lit, mix(tone.shade, s.ink, SHADE_INK), mix(tone.core, s.ink, CORE_INK)];
  const bandTop = (): number => PEAK_FADE - 0.035;
  PEAK_BANDS.forEach((band, k) => {
    const bottom = (u: number): number => band.to + wave(seed, u, k + 1) * band.wave;
    faded.forEach((fill, i) => s.flat(shape.strip(i, bandTop, bottom), fill, band.opacity));
  });
}

/** The inked silhouette of an outlined peak and its four facets down to the base. */
function outlinedPeakBody(s: Scene, shape: PeakShape, tone: IsoTone, silhouette: Pt[], outline: number): void {
  s.inked(silhouette, tone.lit, outline);
  const fills = [tone.top, tone.lit, tone.shade, tone.core];
  fills.forEach((fill, i) => {
    if (i !== 1) s.flat(shape.facetPolygon(i), fill);
  });
  s.flat(shape.facetPolygon(2), s.ink, SHADE_INK);
  s.flat(shape.facetPolygon(3), s.ink, CORE_INK);
}

/** How far down a peak's gullies, crest and strata reach: the blended look keeps them above the fade. */
const PEAK_DETAIL: Readonly<Record<IsoLook, { readonly crease: readonly [number, number, number]; readonly crest: readonly [number, number]; readonly strata: readonly (readonly [number, number])[] }>> = {
  blended: { crease: [0.74, 0.1, 0.69], crest: [0.56, 0.72], strata: [[1, 0.56], [2, 0.64]] },
  outlined: { crease: [0.86, 0.12, 0.8], crest: [0.62, 0.84], strata: [[1, 0.6], [2, 0.72]] },
};

/** Small stones in muted rock tones along the base, in loose clusters on the fading slope and the ground. */
function scree(s: Scene, shape: PeakShape, tone: IsoTone, count: number): void {
  const { x, y, w, seed = 1 } = shape.spec;
  const bodies: PathCommand[] = [], caps: PathCommand[] = [];
  const clusters = count > 4 ? [0.18, 0.47, 0.8] : [0.3, 0.7];
  for (let n = 0; n < count; n++) {
    const centre = clusters[n % clusters.length] + jitter(seed, n % clusters.length, 59) * 0.12;
    const a = Math.PI * (centre + jitter(seed, n, 60) * 0.14);
    const out = 0.9 + (jitter(seed, n, 61) + 0.5) * 0.3;
    const [cx, cy] = ellipsePoint(x, y + shape.ry * 0.06, shape.rx * out, shape.ry * out, a);
    // A few larger stones, most of them small.
    const r = w * (n < clusters.length ? 0.04 : 0.022) * (0.8 + (jitter(seed, n, 62) + 0.5) * 0.5);
    const stone: Pt[] = Array.from({ length: 6 }, (_, k) => {
      const t = (k / 6) * Math.PI * 2, reach = r * (0.78 + (jitter(seed, n, 63 + k) + 0.5) * 0.44);
      return [cx + Math.cos(t) * reach, cy + Math.sin(t) * reach * 0.72];
    });
    bodies.push(...polygon(stone));
    // The lit upper left of the stone.
    caps.push(...polygon([stone[3], stone[4], stone[5], lerp(stone[5], stone[0], 0.4), [cx - r * 0.15, cy - r * 0.05], lerp(stone[2], stone[3], 0.6)]));
  }
  s.add(bodies, tone.shade, null, 1, 0.9);
  s.add(caps, tone.top, null, 1, 0.8);
}

/**
 * A faceted rock peak: four facets from brightest (far left) to darkest (far right), gullies and strata
 * lines, an optional snow cap that follows the facets, and an ink outline. Blended: the outline runs along
 * the flanks only; the lower slope thins out in stacked translucent bands to a wavy edge, scree lies along
 * it and a soft shadow starts at it. Outlined: the whole silhouette is inked, the foot of the slope sits a
 * little darker and a hard shadow is cast from the front feet.
 */
export function peak(s: Scene, spec: Peak, shadow = true, look: IsoLook = 'blended'): PeakShape {
  const shape = new PeakShape(spec);
  const tone = spec.tone ?? ISO_ROCK;
  const seed = spec.seed ?? 1;
  const detail = spec.detail ?? true;
  const outline = Math.max(0.8, Math.min(1.15, spec.w * 0.035));
  const outlined = look === 'outlined';
  if (shadow) (outlined ? outlinedPeakShadow : peakShadow)(s, shape);
  const silhouette = outlined ? shape.silhouette() : [];
  if (outlined) outlinedPeakBody(s, shape, tone, silhouette, outline);
  else blendedPeakBody(s, shape, tone, seed, outline);
  if (detail) {
    const { crease, crest, strata: strataAt } = PEAK_DETAIL[look];
    // Gullies: a dark crease down each front facet from its upper ridge, and a lit crest on the shaded side.
    const creases: PathCommand[] = [];
    for (const i of [0, 1, 2]) {
      const s0 = 0.42 + jitter(seed, i, 5) * 0.2, d0 = 0.3 + jitter(seed, i, 9) * 0.1;
      creases.push(...polygon([shape.facet(i, d0, s0), shape.facet(i, crease[0], s0 + crease[1]), shape.facet(i, crease[2], s0 - 0.02)]));
    }
    s.add(creases, tone.core, null, 1, 0.45);
    s.add(polyline([shape.facet(2, 0.36, 0.55), shape.facet(2, crest[0], 0.62), shape.facet(2, crest[1], 0.58)]), null, tone.lit, 0.6, 0.7);
    // Strata: a few short lines across the facets, tilted with the rock.
    const strata: PathCommand[] = [];
    for (const [i, d] of strataAt) {
      const at = d + jitter(seed, i, d * 10) * 0.06;
      strata.push(...polyline([shape.facet(i, at, 0.2), shape.facet(i, at + 0.05, 0.55), shape.facet(i, at + 0.02, 0.8)]));
    }
    s.add(strata, null, tone.core, 0.5, 0.6);
  }
  if (outlined) {
    // The foot of the slope sits a little darker, where the rock meets the ground.
    const band = [shape.ridge(0, 0.86), ...[1, 2, 3, 4].flatMap((i) => [shape.facet(i - 1, 0.84 + jitter(seed, i, 40) * 0.05, 0.5), shape.ridge(i, 0.86)])];
    s.flat([...band, shape.ridges[4][DROPS.length - 1], ...shape.base(0, 4).reverse(), shape.ridges[0][DROPS.length - 1]], s.ink, 0.1);
  }
  if (spec.snow) snowCap(s, shape, spec.snow, seed);
  // The main ridge between the lit and the shaded side, crisp near the top and fading out above the base.
  s.add(polyline([shape.ridge(2, 0), shape.ridge(2, 0.2), shape.ridge(2, 0.42), shape.ridge(2, 0.6)]), null, s.ink, outline * 0.6, 0.75);
  if (outlined) {
    s.add(polygon(silhouette), null, s.ink, outline);
    return shape;
  }
  // The outline: crisp along the flanks, then thinning out into the ground.
  s.add(polyline(shape.flanks(0.86)), null, s.ink, outline);
  const tails = (from: number, to: number): PathCommand[] => [0, 4].flatMap((i) => polyline([shape.ridge(i, from), shape.ridge(i, to)]));
  s.add(tails(0.86, 0.94), null, s.ink, outline * 0.85, 0.4);
  s.add(tails(0.94, 1), null, s.ink, outline * 0.7, 0.14);
  scree(s, shape, tone, detail ? 7 : 3);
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
  readonly snowy?: boolean;
  readonly seed?: number;
}

/** Where a mound starts to thin out into the ground, as a share of its height. */
const MOUND_FADE = 0.26;
/** The mound's fade bands, their lower edges as levels (shares of the height). */
const MOUND_BANDS = bands([[0.215, 0.016], [0.17, 0.018], [0.125, 0.02], [0.08, 0.02], [0.035, 0.022], [-0.03, 0.035]]);

const range = (n: number): number[] => Array.from({ length: n + 1 }, (_, i) => i / n);

/** Points of a quadratic Bezier from a through control c to b. */
function bezier(a: Pt, c: Pt, b: Pt, steps = 6): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return [(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
  });
}

/** A grass tuft with its root at (tx, ty), sized to a mound w wide. */
function tuft(w: number, [tx, ty]: Pt, size = 1): PathCommand[] {
  const k = Math.max(0.6, w / 40) * size;
  return [...polyline([[tx - 1.1 * k, ty - 1.2 * k], [tx, ty], [tx + 0.2 * k, ty - 1.6 * k]]), ...polyline([[tx, ty], [tx + 1.2 * k, ty - 1.1 * k]])];
}

/**
 * The body of a blended mound, its outline along the sides only and its base in stacked translucent bands
 * over a soft shadow. Returns what goes on top of the highlight and tufts: the thinning outline and the
 * tufts along the base.
 */
function blendedMoundBody(s: Scene, { x, y, w, h, tone = ISO_GRASS, seed = 1, snowy }: Mound, shadow: boolean, outline: number): () => void {
  const rx = w / 2, ry = w * 0.17;
  // A point on the dome at level f (share of the height; below 0 just beyond the base), at angle a round
  // its front: 0 on the right side, PI / 2 in front, PI on the left.
  const spread = (f: number): number => f >= 0 ? Math.sqrt(Math.max(0, 1 - f ** (1 / 0.62))) : 1 - f * 0.4;
  const at = (f: number, a: number): Pt => [x + rx * spread(f) * Math.cos(a), y - h * f + ry * spread(f) * Math.sin(a)];
  const level = (f: (a: number) => number, a0: number, a1: number, n = 12): Pt[] => range(n).map((t) => at(f(a0 + (a1 - a0) * t), a0 + (a1 - a0) * t));
  const side = (a: (f: number) => number, f0: number, f1: number, n = 4): Pt[] => range(n).map((t) => at(f0 + (f1 - f0) * t, a(f0 + (f1 - f0) * t)));
  /** The part of the dome between two levels and two angle boundaries. */
  const region = (low: (a: number) => number, high: (a: number) => number, from: (f: number) => number, to: (f: number) => number, n = 4): Pt[] => {
    const fl = low(Math.PI / 2), fh = high(Math.PI / 2);
    return [...side(from, fh, fl, n), ...level(low, from(fl), to(fl)), ...side(to, fl, fh, n), ...level(high, to(fh), from(fh))];
  };
  // The shaded side and its deeper core, from a point near the summit down to the front of the base.
  const shadeEdge = (f: number): number => Math.PI * 0.42 * Math.max(0, (0.99 - f) / 0.99) ** 0.55;
  const coreEdge = (f: number): number => Math.PI * 0.22 * Math.max(0, (0.8 - f) / 0.8) ** 0.6;
  const right = (): number => 0, left = (): number => Math.PI;
  const u = (a: number): number => 4 * (1 - a / Math.PI);
  const fadeLine = (a: number): number => MOUND_FADE + wave(seed, u(a), 0) * 0.01;
  if (shadow) sweptShadow(s, (scale, from) => range(12).map((t) => {
    const [px, py] = at(0, Math.PI * (from - (from + 0.16) * t));
    return [x + (px - x) * scale, y + (py - y) * scale];
  }), rx * 0.26, ry * 0.5 + h * 0.06);
  const sides = (from: number, to = 1): Pt[] => [...side(left, from, to, 12), ...side(right, to, from, 12).slice(1)];
  s.add(polyline(sides(MOUND_FADE)), tone.lit, s.ink, outline);
  s.flat(region(fadeLine, () => 1, right, left, 12), tone.lit);
  s.flat(region(fadeLine, () => 0.99, right, shadeEdge, 8), tone.shade);
  s.flat(region(fadeLine, () => 0.99, right, shadeEdge, 8), s.ink, SHADE_INK);
  s.flat(region(fadeLine, () => 0.8, right, coreEdge, 8), tone.core);
  s.flat(region(fadeLine, () => 0.8, right, coreEdge, 8), s.ink, SHADE_INK);
  // The base bands: lit, shaded and core side apart, so the translucent colours never mix.
  const bandTop = (): number => MOUND_FADE + 0.04;
  MOUND_BANDS.forEach((band, k) => {
    const bottom = (a: number): number => band.to + wave(seed, u(a), k + 1) * band.wave;
    s.flat(region(bottom, bandTop, shadeEdge, left), tone.lit, band.opacity);
    s.flat(region(bottom, bandTop, coreEdge, shadeEdge), mix(tone.shade, s.ink, SHADE_INK), band.opacity);
    s.flat(region(bottom, bandTop, right, coreEdge), mix(tone.core, s.ink, SHADE_INK), band.opacity);
  });
  return () => {
    // The outline: crisp along the sides, then thinning out into the ground.
    s.add(polyline(sides(0.16)), null, s.ink, outline);
    s.add([...polyline(side(left, 0.07, 0.16, 3)), ...polyline(side(right, 0.07, 0.16, 3))], null, s.ink, outline * 0.85, 0.4);
    s.add([...polyline(side(left, 0, 0.07, 2)), ...polyline(side(right, 0, 0.07, 2))], null, s.ink, outline * 0.7, 0.14);
    if (snowy) return;
    // Tufts along the base stitch the mound into the ground around it.
    const base = range(6).map((t, n) => at(-0.02 + (jitter(seed, n, 70) + 0.5) * 0.08, Math.PI * (0.12 + 0.76 * t + jitter(seed, n, 71) * 0.08)));
    s.add(base.flatMap((p, n) => tuft(w, p, 0.7 + (jitter(seed, n, 72) + 0.5) * 0.4)), null, tone.shade, 0.5, 0.85);
  };
}

/**
 * The body of an outlined mound: an inked silhouette on a hard shadow, with crescents for the shaded side
 * and its core. Returns what goes on top of the highlight and tufts: the silhouette's outline.
 */
function outlinedMoundBody(s: Scene, { x, y, w, h, tone = ISO_GRASS }: Mound, shadow: boolean, outline: number): () => void {
  const rx = w / 2, ry = w * 0.17;
  const top = (t: number): Pt => [x + rx * t, y - h * Math.max(0, 1 - t * t) ** 0.62];
  const front = (a: number): Pt => ellipsePoint(x, y, rx, ry, a);
  const profile = (t0: number, t1: number): Pt[] => Array.from({ length: 13 }, (_, i) => top(t0 + ((t1 - t0) * i) / 12));
  const arcOf = (a0: number, a1: number): Pt[] => Array.from({ length: 9 }, (_, i) => front(a0 + ((a1 - a0) * i) / 8));
  if (shadow) s.shadowEllipse(x + rx * 0.28, y + ry * 0.5, rx * 1.02, ry * 1.25);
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
  return () => s.add(polygon(silhouette), null, s.ink, outline);
}

/**
 * A rounded grassy mound: lit body, a shaded side and a deeper core to the lower right, a highlight cap on
 * the upper left and a few grass tufts. Blended: like a peak, its outline follows only the sides and its
 * base thins out into the ground over stacked translucent bands, with tufts along it and a soft shadow.
 * Outlined: the whole silhouette is inked, on a hard shadow.
 */
export function mound(s: Scene, spec: Mound, shadow = true, look: IsoLook = 'blended'): void {
  const { x, y, w, h, tone = ISO_GRASS } = spec;
  const rx = w / 2;
  const outline = Math.max(0.8, Math.min(1.1, w * 0.03));
  const finish = (look === 'outlined' ? outlinedMoundBody : blendedMoundBody)(s, spec, shadow, outline);
  const hx = x - rx * 0.35, hy = y - h * (1 - 0.35 ** 2) ** 0.62;
  s.add(ellipseCap(hx + rx * 0.02, hy + h * 0.2, rx * 0.34, h * 0.15), tone.top, null, 1, 0.85);
  // Grass tufts on the lit side.
  if (!spec.snowy) s.add(([[-0.55, 0.45], [-0.15, 0.62], [-0.68, 0.18]] as const).flatMap(([t, f]) => tuft(w, [x + rx * t, y - h * f * 0.7])), null, tone.shade, 0.55, 0.9);
  finish();
}

function ellipseCap(cx: number, cy: number, rx: number, ry: number): ReturnType<typeof polygon> {
  return polygon(Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    const x = rx * Math.cos(a), y = ry * Math.sin(a), rot = -0.3;
    return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)] as Pt;
  }));
}

function isoPeak(ink: string, look: IsoLook): SymbolArt {
  const s = scene(ink);
  peak(s, { x: 30, y: 52, w: 58, h: 40, seed: 3 }, true, look);
  return s.art({ width: 56, height: 54, bottom: 59 });
}

function isoSnowyPeak(ink: string, look: IsoLook): SymbolArt {
  const s = scene(ink);
  peak(s, { x: 30, y: 52, w: 56, h: 44, seed: 7, snow: 0.46, lean: -0.02 }, true, look);
  return s.art({ width: 56, height: 56, bottom: 59 });
}

function isoRange(ink: string, look: IsoLook): SymbolArt {
  const s = scene(ink);
  peak(s, { x: 17, y: 40, w: 30, h: 24, seed: 11, tone: ISO_ROCK_FAR, detail: false }, true, look);
  peak(s, { x: 41, y: 37, w: 36, h: 33, seed: 5, tone: ISO_ROCK_FAR, snow: 0.34, detail: false }, true, look);
  peak(s, { x: 26, y: 53, w: 38, h: 31, seed: 2 }, true, look);
  peak(s, { x: 50, y: 55, w: 26, h: 19, seed: 8 }, true, look);
  return s.art({ width: 60, height: 54, bottom: 59 });
}

function isoHill(ink: string, look: IsoLook, snowy = false): SymbolArt {
  const s = scene(ink);
  mound(s, { x: 31, y: 50, w: 54, h: 19, snowy, tone: snowy ? ISO_SNOW : ISO_GRASS }, true, look);
  return s.art({ width: 56, height: 32, bottom: 55 });
}

function isoFoothills(ink: string, look: IsoLook, snowy = false): SymbolArt {
  const s = scene(ink);
  const farTone = snowy ? ISO_SNOW : ISO_GRASS_FAR;
  mound(s, { x: 19, y: 43, w: 30, h: 10, snowy, tone: farTone, seed: 2 }, true, look);
  mound(s, { x: 44, y: 41, w: 32, h: 12, snowy, tone: farTone, seed: 3 }, true, look);
  mound(s, { x: 30, y: 52, w: 38, h: 12, snowy, tone: snowy ? ISO_SNOW : ISO_GRASS, seed: 4 }, true, look);
  return s.art({ width: 58, height: 34, bottom: 55 });
}

export type IsoTerrainKind =
  | 'iso-peak' | 'iso-peak-outlined'
  | 'iso-snowy-peak' | 'iso-snowy-peak-outlined'
  | 'iso-range' | 'iso-range-outlined'
  | 'iso-hill' | 'iso-hill-outlined'
  | 'iso-foothills' | 'iso-foothills-outlined'
  | 'iso-snowy-hill' | 'iso-snowy-foothills';

export function createIsoTerrainArt(ink: string): Readonly<Record<IsoTerrainKind, SymbolArt>> {
  return {
    'iso-peak': isoPeak(ink, 'blended'),
    'iso-peak-outlined': isoPeak(ink, 'outlined'),
    'iso-snowy-peak': isoSnowyPeak(ink, 'blended'),
    'iso-snowy-peak-outlined': isoSnowyPeak(ink, 'outlined'),
    'iso-range': isoRange(ink, 'blended'),
    'iso-range-outlined': isoRange(ink, 'outlined'),
    'iso-hill': isoHill(ink, 'blended'),
    'iso-hill-outlined': isoHill(ink, 'outlined'),
    'iso-foothills': isoFoothills(ink, 'blended'),
    'iso-foothills-outlined': isoFoothills(ink, 'outlined'),
    'iso-snowy-hill': isoHill(ink, 'blended', true),
    'iso-snowy-foothills': isoFoothills(ink, 'blended', true),
  };
}
