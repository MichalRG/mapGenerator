import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';

/**
 * The art side of the per-item symbol attributes (symbol-attributes.ts): recolouring art by a colour
 * map, swapping in prepared variants, and painting stripes. Every derived art is cached per source art
 * and value, so drawing thousands of symbols derives each art once and theme caches keyed by art keep
 * working. Pure TypeScript: no DOM, Angular or Konva.
 */

export function isOneOf<V extends string>(values: readonly V[], value: unknown): value is V {
  return values.some((item) => item === value);
}

/** Caches one derived art per source art and value; `derive` returning the source means "unchanged". */
export class DerivedArtCache<V> {
  private readonly cache = new WeakMap<SymbolArt, Map<V, SymbolArt>>();

  get(art: SymbolArt, value: V, derive: () => SymbolArt): SymbolArt {
    let byValue = this.cache.get(art);
    if (!byValue) this.cache.set(art, (byValue = new Map()));
    let result = byValue.get(value);
    if (!result) byValue.set(value, (result = derive()));
    return result;
  }
}

/**
 * The art with every fill and stroke the map names replaced. Art in which nothing changes is returned
 * as is, so default looks stay the very same art.
 */
export function recolouredArt(art: SymbolArt, colours: ReadonlyMap<string, string>): SymbolArt {
  let changed = false;
  const result = art.map((shape): SymbolShape => {
    const fill = shape.fill === null ? null : colours.get(shape.fill) ?? shape.fill;
    const stroke = shape.stroke === null ? null : colours.get(shape.stroke) ?? shape.stroke;
    if (fill === shape.fill && stroke === shape.stroke) return shape;
    changed = true;
    return { ...shape, fill, stroke };
  });
  return changed ? result : art;
}

/**
 * Prepared art variants of the kinds whose attribute changes their shapes (beast species, fruit): the
 * art module registers every variant of a kind and the catalogue keeps the default one.
 */
export class ArtVariants<V extends string> {
  private readonly byDefaultArt = new WeakMap<SymbolArt, Readonly<Record<V, SymbolArt>>>();

  constructor(private readonly values: readonly V[], private readonly defaultValue: V) {}

  /** Records the variants and returns the default one, the kind's catalogue art. */
  register(variants: Readonly<Record<V, SymbolArt>>): SymbolArt {
    this.byDefaultArt.set(variants[this.defaultValue], variants);
    return variants[this.defaultValue];
  }

  /** The variant of a registered catalogue art (absent or unknown value: the default); other art as is. */
  variant(art: SymbolArt, value: unknown): SymbolArt {
    const variants = this.byDefaultArt.get(art);
    if (!variants) return art;
    return variants[isOneOf(this.values, value) ? value : this.defaultValue];
  }
}

// ------------------------------------------------------------------------------------------- colours

export interface Hsl {
  readonly h: number;
  readonly s: number;
  readonly l: number;
}

export function hexToHsl(hex: string): Hsl {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}

export function hslToHex({ h, s, l }: Hsl): string {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, '0')).join('');
}

/**
 * The colour in the hue and saturation of `base`, keeping its lightness relative to `reference`: a
 * colour `reference` light becomes `base`, lighter and darker steps stay as many times lighter or darker.
 */
export function relativeTone(colour: string, base: Hsl, reference: number): string {
  const l = Math.min(0.96, Math.max(0.05, base.l * (hexToHsl(colour).l / reference)));
  return hslToHex({ h: base.h, s: base.s, l });
}

/** Maps every colour of `colours` to its relative tone of `base`. */
export function toneMap(colours: readonly string[], base: Hsl, reference: number): ReadonlyMap<string, string> {
  return new Map(colours.map((colour) => [colour, relativeTone(colour, base, reference)]));
}

// ------------------------------------------------------------------------------------------- stripes

type Point = readonly [number, number];

/** The path as closed polygons, curves flattened. */
function polygons(path: readonly PathCommand[]): Point[][] {
  const result: Point[][] = [];
  let current: Point[] = [];
  let at: Point = [0, 0];
  const flush = () => {
    if (current.length > 2) result.push(current);
    current = [];
  };
  for (const command of path) {
    switch (command[0]) {
      case 'M':
        flush();
        at = [command[1], command[2]];
        current.push(at);
        break;
      case 'L':
        at = [command[1], command[2]];
        current.push(at);
        break;
      case 'Q': {
        const [, cx, cy, x, y] = command, [x0, y0] = at;
        for (let i = 1; i <= 8; i++) {
          const t = i / 8, u = 1 - t;
          current.push([u * u * x0 + 2 * u * t * cx + t * t * x, u * u * y0 + 2 * u * t * cy + t * t * y]);
        }
        at = [x, y];
        break;
      }
      case 'C': {
        const [, c1x, c1y, c2x, c2y, x, y] = command, [x0, y0] = at;
        for (let i = 1; i <= 10; i++) {
          const t = i / 10, u = 1 - t;
          current.push([
            u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x,
            u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y,
          ]);
        }
        at = [x, y];
        break;
      }
      case 'Z':
        flush();
        break;
    }
  }
  flush();
  return result;
}

/** Sutherland-Hodgman against the vertical slab from x0 to x1. */
function clipToSlab(polygon: readonly Point[], x0: number, x1: number): Point[] {
  const clip = (points: readonly Point[], inside: (p: Point) => boolean, edge: number): Point[] => {
    const out: Point[] = [];
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length];
      const pIn = inside(p), qIn = inside(q);
      if (pIn) out.push(p);
      if (pIn !== qIn) out.push([edge, p[1] + ((q[1] - p[1]) * (edge - p[0])) / (q[0] - p[0])]);
    });
    return out;
  };
  return clip(clip(polygon, (p) => p[0] >= x0, x0), (p) => p[0] <= x1, x1);
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Vertical stripes over the shapes `striped` picks: after each such shape come its stripes (every other
 * band from `from`, `width` wide, in the colour `stripe` gives for the shape's fill) and, for a shape
 * with an outline, the outline again so the stripes stay inside it.
 */
export function stripedArt(art: SymbolArt, striped: (shape: SymbolShape) => boolean, stripe: (fill: string) => string, from: number, width: number): SymbolArt {
  const result: SymbolShape[] = [];
  for (const shape of art) {
    result.push(shape);
    if (shape.fill === null || !striped(shape)) continue;
    const outline = polygons(shape.path);
    const xs = outline.flat().map(([x]) => x);
    const path: PathCommand[] = [];
    for (let x0 = from; x0 < Math.max(...xs); x0 += 2 * width) {
      if (x0 + width < Math.min(...xs)) continue;
      for (const polygon of outline) {
        const piece = clipToSlab(polygon, x0, x0 + width);
        if (piece.length < 3) continue;
        piece.forEach(([x, y], i) => path.push([i === 0 ? 'M' : 'L', round2(x), round2(y)]));
        path.push(['Z']);
      }
    }
    if (path.length) {
      const { opacity } = shape;
      result.push({ path, fill: stripe(shape.fill), stroke: null, ...(opacity === undefined ? {} : { opacity }) });
    }
    if (shape.stroke !== null) result.push({ ...shape, fill: null });
  }
  return result;
}

/** The smallest x and the width of the shapes `pick` selects, or null when there are none. */
export function shapesExtent(art: SymbolArt, pick: (shape: SymbolShape) => boolean): { x: number; width: number } | null {
  const xs = art.filter(pick).flatMap((shape) => polygons(shape.path).flat().map(([x]) => x));
  if (!xs.length) return null;
  const min = Math.min(...xs);
  return { x: min, width: Math.max(...xs) - min };
}
