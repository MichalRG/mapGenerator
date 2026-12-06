import type { PathCommand, SymbolShape } from './symbol-art';
import type { BeastSpecies } from './beast-species';
import {
  C, CREAM, GOLD, GOLD_SHADE, L, M, Q, RED, RED_DARK, STEEL, STEEL_SHADE, STRAW, Z, ellipse, polygon, r2, shape,
  type Pt,
} from './people-art';

/**
 * Beastfolk heads, paws and tails per species (beastfolk-art.ts composes them with the bodies). A head is
 * authored around its cranium centre (0, 0), facing right like the People, and drawn at a per-body head
 * anchor and scale with the body's headgear: helmets, hats, scarves and hoods cover the cranium with the
 * ears poking out, crowns and circlets sit in front of the ears. Authored for this app; not traced.
 */

export interface SpeciesLook {
  /** Fur or scales of the head, paws and tail. */
  readonly fur: string;
  readonly shade: string;
  /** Muzzle, cheeks, chest or belly. */
  readonly light: string;
  /** Nose, stripes, ear tips. */
  readonly dark: string;
  readonly eye: string;
  readonly innerEar: string;
  /** The throat, when not the light colour. */
  readonly throat?: string;
}

export const BEAST_LOOKS: Readonly<Record<BeastSpecies, SpeciesLook>> = {
  wolf: { fur: '#8f949a', shade: '#62676e', light: '#e3e1da', dark: '#2b2a2a', eye: '#e8b53c', innerEar: '#4e4b4b' },
  bear: { fur: '#7b4e2c', shade: '#55361d', light: '#c49a68', dark: '#24180f', eye: '#24180f', innerEar: '#4a2f1a' },
  fox: { fur: '#d86f24', shade: '#a6501a', light: '#f6f0e4', dark: '#2a1e18', eye: '#e3a62c', innerEar: '#f6f0e4' },
  boar: { fur: '#5b4234', shade: '#3a2a20', light: '#c98e80', dark: '#21160f', eye: '#21160f', innerEar: '#8a5c50', throat: '#76594a' },
  cat: { fur: '#d0a45a', shade: '#a77c3a', light: '#f3e6c8', dark: '#6d4526', eye: '#9cc23c', innerEar: '#e3a29a' },
  lizard: { fur: '#6f9c45', shade: '#4b7230', light: '#dcd98e', dark: '#2c4420', eye: '#f0cf3a', innerEar: '#d0602e' },
};

export type Headgear = 'none' | 'straw-hat' | 'headscarf' | 'nasal-helm' | 'open-cap' | 'round-helm' | 'hood' | 'crown' | 'circlet';

/** Where a head sits on its body: the cranium centre and scale, with the body's headgear. */
export interface HeadAnchor {
  readonly x: number;
  readonly y: number;
  readonly s: number;
  readonly gear: Headgear;
  /** Scarf, hood or cap trim colour. */
  readonly gearColor?: string;
  readonly female?: boolean;
}

/** Path commands authored in a head's or tail's own units, placed at (x, y) and scaled by s. */
class Frame {
  constructor(readonly x: number, readonly y: number, readonly s: number) {}
  private X = (u: number): number => this.x + u * this.s;
  private Y = (v: number): number => this.y + v * this.s;
  M = (u: number, v: number): PathCommand => M(this.X(u), this.Y(v));
  L = (u: number, v: number): PathCommand => L(this.X(u), this.Y(v));
  Q = (a: number, b: number, u: number, v: number): PathCommand => Q(this.X(a), this.Y(b), this.X(u), this.Y(v));
  C = (a: number, b: number, c: number, d: number, u: number, v: number): PathCommand =>
    C(this.X(a), this.Y(b), this.X(c), this.Y(d), this.X(u), this.Y(v));
  ellipse = (u: number, v: number, rx: number, ry = rx): PathCommand[] => ellipse(this.X(u), this.Y(v), rx * this.s, ry * this.s);
  poly = (points: readonly Pt[]): PathCommand[] => polygon(points.map(([u, v]): Pt => [this.X(u), this.Y(v)]));
  w = (width: number): number => r2(width * Math.min(1, 0.4 + 0.6 * this.s));
  /** A closed outline through the points, curved through each midpoint. */
  blob = (points: readonly Pt[]): PathCommand[] => {
    const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const start = mid(points[points.length - 1], points[0]);
    const path: PathCommand[] = [this.M(...start)];
    points.forEach((point, i) => path.push(this.Q(point[0], point[1], ...mid(point, points[(i + 1) % points.length]))));
    path.push(Z);
    return path;
  };
}

interface HeadParts {
  /** Behind everything: the far ear, a crest. */
  readonly back: SymbolShape[];
  readonly head: SymbolShape[];
  /** The near ear, drawn after covering headgear so it pokes out of it. */
  readonly ears: SymbolShape[];
  /** Ears moved up to clear covering headgear, when the usual ones would sit flat on it. */
  readonly covered?: { readonly back: SymbolShape[]; readonly ears: SymbolShape[] };
}

function ear(ink: string, p: Frame, look: SpeciesLook, base1: Pt, tip: Pt, base2: Pt, tipColor?: string, far = false): SymbolShape[] {
  const inset = (a: Pt, t = 0.3): Pt => [a[0] + (tip[0] - a[0]) * t + (base1[0] + base2[0] - 2 * a[0]) * 0.18, a[1] + (tip[1] - a[1]) * t + 0.2];
  const i1 = inset(base1), i2 = inset(base2);
  const innerTip: Pt = [tip[0] + (base1[0] + base2[0] - 2 * tip[0]) * 0.22, tip[1] + (base1[1] + base2[1] - 2 * tip[1]) * 0.22];
  const shapes = [
    shape([p.M(...base1), p.Q((base1[0] + tip[0]) / 2 - 0.3, (base1[1] + tip[1]) / 2, ...tip), p.Q((base2[0] + tip[0]) / 2 + 0.4, (base2[1] + tip[1]) / 2, ...base2), Z], far ? look.shade : look.fur, ink, p.w(1)),
    shape([p.M(...i1), p.L(...innerTip), p.L(...i2), Z], look.innerEar, null),
  ];
  if (tipColor) {
    const t1: Pt = [tip[0] + (base1[0] - tip[0]) * 0.3, tip[1] + (base1[1] - tip[1]) * 0.3];
    const t2: Pt = [tip[0] + (base2[0] - tip[0]) * 0.3, tip[1] + (base2[1] - tip[1]) * 0.3];
    shapes.push(shape([p.M(...t1), p.L(...tip), p.L(...t2), p.Q((t1[0] + t2[0]) / 2, (t1[1] + t2[1]) / 2 + 0.5, ...t1), Z], tipColor, ink, p.w(0.6)));
  }
  return shapes;
}

function eye(ink: string, p: Frame, look: SpeciesLook, u: number, v: number, female: boolean, size = 1, slit = false): SymbolShape[] {
  const shapes = [
    shape([p.M(u - 0.95 * size, v + 0.15), p.Q(u - 0.1, v - 0.75 * size, u + 0.95 * size, v - 0.25), p.Q(u + 0.1, v + 0.75 * size, u - 0.95 * size, v + 0.15), Z], look.eye, ink, p.w(0.5)),
    shape(slit ? [p.M(u + 0.05, v - 0.55 * size), p.Q(u + 0.35, v - 0.05, u + 0.05, v + 0.5 * size), p.Q(u - 0.2, v - 0.05, u + 0.05, v - 0.55 * size), Z] : p.ellipse(u + 0.1, v - 0.03, 0.42 * size, 0.48 * size), ink, null),
    shape(p.ellipse(u - 0.2, v - 0.25, 0.18 * size), '#ffffff', null),
  ];
  if (female) shapes.push(shape([p.M(u + 0.7 * size, v - 0.35), p.L(u + 1.5 * size, v - 0.95), p.M(u + 0.3 * size, v - 0.55), p.L(u + 0.9 * size, v - 1.3)], null, ink, p.w(0.5)));
  return shapes;
}

/** The neck from under the head down to the shoulders, with a lighter throat. */
function neck(ink: string, p: Frame, look: SpeciesLook, wide = 0): SymbolShape[] {
  return [
    shape([p.M(-3.4 - wide, 1.4), p.L(-3.6 - wide, 8.2), p.Q(-0.2, 9.4, 3 + wide, 8), p.L(2.6 + wide, 2.2), Z], look.fur, ink, p.w(1)),
    shape([p.M(0.4, 3.6), p.Q(2.4, 4.6, 2.8 + wide, 7.8), p.Q(1, 8.6, -0.4, 8.2), p.Q(-0.6, 5.6, 0.4, 3.6), Z], look.throat ?? look.light, null),
  ];
}

function wolfHead(ink: string, p: Frame, look: SpeciesLook, female: boolean): HeadParts {
  return {
    back: ear(ink, p, look, [-4.2, -1.6], [-3.9, -9.6], [-1.4, -3.9], look.dark, true),
    head: [
      // Skull and long muzzle, with a ragged cheek ruff behind the jaw.
      shape([
        p.M(-4.6, 2.2), p.Q(-5.4, -2.8, -1.4, -4.4), p.Q(2.4, -5.2, 3.4, -2.6), p.L(8.4, -0.6), p.Q(9.8, -0.2, 9.4, 1.2),
        p.L(8.6, 1.8), p.Q(6.8, 2.4, 5.2, 2.9), p.L(3.6, 3.8), p.L(3.2, 5), p.L(1.8, 4.4), p.L(0.8, 6), p.L(-0.4, 4.7),
        p.L(-1.8, 6), p.L(-2.4, 4.4), p.L(-4.2, 4.8), Z,
      ], look.fur, ink, p.w(1.2)),
      shape([p.M(3.2, 0.6), p.Q(6, 0.3, 8.6, 1.4), p.L(8.6, 1.8), p.Q(6.8, 2.4, 5.2, 2.9), p.L(3.6, 3.8), p.L(3.2, 5), p.L(1.8, 4.4), p.Q(1.4, 1.8, 3.2, 0.6), Z], look.light, null),
      shape([p.M(-0.6, -3.4), p.Q(1, -3.2, 2.2, -2.2), p.M(-3.6, -0.8), p.Q(-3, 1.2, -1.6, 2)], null, look.shade, p.w(0.7)),
      shape([p.M(8.7, 1.9), p.Q(6.8, 2.6, 5, 2.4)], null, ink, p.w(0.6)),
      shape(p.ellipse(8.85, 0.25, 0.95, 0.75), look.dark, ink, p.w(0.4)),
      shape([p.M(0.9, -2.6), p.Q(2.2, -3.2, 3.3, -2.1)], null, ink, p.w(0.7)),
      ...eye(ink, p, look, 2.2, -1.3, female),
    ],
    ears: ear(ink, p, look, [-1.1, -3.9], [0.4, -10.2], [2.1, -3], look.dark),
  };
}

function foxHead(ink: string, p: Frame, look: SpeciesLook, female: boolean): HeadParts {
  return {
    back: ear(ink, p, look, [-4.6, -1.4], [-5, -10.6], [-1.6, -3.9], look.dark, true),
    head: [
      // Narrow pointed muzzle; white cheeks fanning back below the eye.
      shape([
        p.M(-4.4, 2.4), p.Q(-5.2, -2.6, -1.4, -4.2), p.Q(2.2, -5, 3.2, -2.4), p.L(9.4, 0.4), p.Q(10.4, 0.8, 9.6, 1.5),
        p.Q(6.6, 2.4, 3.8, 3), p.L(3.2, 4.6), p.L(1.6, 3.8), p.L(0.6, 5.4), p.L(-0.6, 4), p.L(-2.4, 4.6), Z,
      ], look.fur, ink, p.w(1.2)),
      shape([p.M(-0.4, 0.6), p.Q(2, -0.4, 4.4, 0.6), p.Q(7, 1, 9.6, 1.5), p.Q(6.6, 2.4, 3.8, 3), p.L(3.2, 4.6), p.L(1.6, 3.8), p.L(0.6, 5.4), p.L(-0.6, 4), p.Q(-1.2, 2, -0.4, 0.6), Z], look.light, ink, p.w(0.5)),
      shape([p.M(9.6, 1.5), p.Q(7.2, 1.9, 5.6, 1.7)], null, ink, p.w(0.5)),
      shape(p.ellipse(9.6, 0.75, 0.75, 0.6), look.dark, ink, p.w(0.4)),
      shape([p.M(0.8, -2.4), p.Q(2, -3, 3.2, -2)], null, ink, p.w(0.6)),
      ...eye(ink, p, look, 2.1, -1.2, female, 1, true),
    ],
    ears: ear(ink, p, look, [-1.2, -3.9], [0.2, -11.2], [2.4, -2.8], look.dark),
  };
}

function bearHead(ink: string, p: Frame, look: SpeciesLook, female: boolean): HeadParts {
  const roundEar = (u: number, v: number, far: boolean): SymbolShape[] => [
    shape(p.ellipse(u, v, 2, 1.9), far ? look.shade : look.fur, ink, p.w(1)),
    shape(p.ellipse(u + 0.2, v + 0.3, 1, 0.95), look.innerEar, null),
  ];
  return {
    back: roundEar(-3.4, -4.4, true),
    head: [
      // Big round head, short broad muzzle.
      shape([
        p.M(-4.6, 3), p.Q(-6, -1, -3.4, -3.8), p.Q(-0.6, -5.8, 2.4, -4), p.Q(3.8, -2.8, 4, -1.8), p.L(7.4, -1.2),
        p.Q(8.8, -0.8, 8.8, 1), p.Q(8.8, 2.8, 7, 3), p.Q(5.4, 3.8, 3.6, 4.2), p.Q(0, 5.8, -4.6, 3), Z,
      ], look.fur, ink, p.w(1.2)),
      shape([p.M(3.4, -0.8), p.Q(5.4, -1.6, 7.4, -1.2), p.Q(8.8, -0.8, 8.8, 1), p.Q(8.8, 2.8, 7, 3), p.Q(5.4, 3.8, 3.6, 4.2), p.Q(2.2, 1.6, 3.4, -0.8), Z], look.light, ink, p.w(0.5)),
      shape(p.blob([[7.2, -0.6], [8.9, -0.6], [8.9, 0.9], [7.6, 1.1]]), look.dark, ink, p.w(0.4)),
      shape([p.M(8.3, 1.2), p.L(8.1, 2.1), p.Q(6.8, 3, 5.6, 2.6)], null, ink, p.w(0.6)),
      shape([p.M(-2.6, -2.6), p.Q(-1, -3.6, 0.6, -3.2)], null, look.shade, p.w(0.7)),
      shape([p.M(1.4, -2.4), p.Q(2.4, -2.8, 3.2, -2.2)], null, ink, p.w(0.6)),
      ...eye(ink, p, { ...look, eye: '#6b4528' }, 2.3, -1.2, female, 0.8),
    ],
    ears: roundEar(0.6, -4.8, false),
    // Under a helmet, hat or hood the round ears peek out from behind it.
    covered: { back: [...roundEar(-4.2, -6.6, true), ...roundEar(2.4, -7.4, false)], ears: [] },
  };
}

function boarHead(ink: string, p: Frame, look: SpeciesLook, female: boolean): HeadParts {
  return {
    back: [
      // A bristly mane from the crown down the nape.
      shape([p.M(-0.6, -4.2), p.L(-1.4, -6.4), p.L(-2.2, -4.4), p.L(-3.6, -6), p.L(-3.8, -3.4), p.L(-5.6, -4.2), p.L(-5, -1.6), p.L(-6.8, -1.2), p.L(-5.4, 1), p.L(-6.8, 2.2), p.L(-5, 3.2), p.L(-6, 5), p.L(-3.6, 5), Z], look.dark, ink, p.w(0.8)),
      ...ear(ink, p, look, [-3.8, -2.4], [-5.8, -8.2], [-1.8, -3.8], undefined, true),
    ],
    head: [
      // Heavy wedge head ending in a broad flat snout, with an upturned tusk.
      shape([
        p.M(-4.6, 3), p.Q(-5.8, -1.6, -2.8, -3.8), p.Q(0.6, -5.2, 3, -3.4), p.L(7.4, -1.4), p.L(7.6, 2.8),
        p.Q(6.2, 3.8, 4.6, 4), p.Q(2.6, 5.8, -0.6, 5.4), p.Q(-3.4, 5.2, -4.6, 3), Z,
      ], look.fur, ink, p.w(1.2)),
      shape([p.M(-2.4, -3.2), p.L(-1.8, -2.2), p.M(-0.6, -3.8), p.L(-0.2, -2.6), p.M(1.4, -3.6), p.L(1.6, -2.6), p.M(-3.8, 1.4), p.L(-2.8, 1.8)], null, look.shade, p.w(0.6)),
      shape(p.ellipse(7.7, 0.7, 1.35, 2.1), look.light, ink, p.w(0.8)),
      shape([...p.ellipse(7.8, -0.1, 0.32, 0.45), ...p.ellipse(7.95, 1.4, 0.32, 0.45)], ink, null),
      shape([p.M(6.4, 3.2), p.Q(5.4, 3.9, 4.2, 3.6)], null, ink, p.w(0.5)),
      shape([p.M(4, 3.8), p.Q(8, 4.8, 7.6, -0.6), p.Q(6.8, 2.8, 4, 2.4), Z], '#f3ecd8', ink, p.w(0.7)),
      shape([p.M(0.6, -2.8), p.Q(1.8, -3.6, 3, -2.4)], null, ink, p.w(0.8)),
      ...eye(ink, p, { ...look, eye: '#c0392b' }, 2, -1.4, female, 0.75),
    ],
    ears: ear(ink, p, look, [-1.2, -3.9], [-0.8, -9.4], [1.2, -3.6]),
  };
}

function catHead(ink: string, p: Frame, look: SpeciesLook, female: boolean): HeadParts {
  return {
    back: ear(ink, p, look, [-4.4, -1.6], [-4.2, -8.8], [-1.4, -4], undefined, true),
    head: [
      // Round head, short muzzle, fluffy cheeks.
      shape([
        p.M(-4.4, 2.4), p.Q(-5.4, -3, -1, -4.4), p.Q(3.2, -5, 4.2, -1.8), p.Q(5.6, -1.2, 6.4, 0.2), p.Q(7, 1.2, 6.2, 2.2),
        p.Q(5, 3.4, 3.6, 3.4), p.L(3.2, 4.6), p.L(2, 3.9), p.L(1.2, 5.2), p.L(0, 4.1), p.L(-1.4, 5), p.L(-2.2, 3.8), p.L(-3.8, 4.2), Z,
      ], look.fur, ink, p.w(1.2)),
      shape([p.M(3.4, 0.6), p.Q(5.2, -0.6, 6.4, 0.2), p.Q(7, 1.2, 6.2, 2.2), p.Q(5, 3.4, 3.6, 3.4), p.L(3.2, 4.6), p.L(2, 3.9), p.Q(2, 1.6, 3.4, 0.6), Z], look.light, null),
      // Tabby stripes on the brow and cheek.
      shape([p.M(-1.4, -4.2), p.L(-0.8, -2.8), p.M(0.2, -4.4), p.L(0.4, -3), p.M(-3.2, -3.2), p.L(-2.4, -2.2), p.M(-4.2, 0), p.L(-2.6, 0.2), p.M(-4, 1.6), p.L(-2.6, 1.4)], null, look.dark, p.w(0.8)),
      shape([p.M(5.8, -0.2), p.L(6.7, -0.1), p.L(6.3, 0.7), Z], '#c4706a', ink, p.w(0.35)),
      shape([p.M(6.3, 0.8), p.Q(6, 1.8, 5.2, 1.8), p.M(6.3, 0.8), p.Q(6.6, 1.6, 6.9, 1.4)], null, ink, p.w(0.5)),
      shape([p.M(5.4, 1.1), p.L(9.8, 0.2), p.M(5.4, 1.5), p.L(9.8, 1.7), p.M(5.2, 1.9), p.L(9.2, 3.2)], null, ink, p.w(0.35)),
      ...eye(ink, p, look, 2.6, -1.2, female, 1.15, true),
    ],
    ears: ear(ink, p, look, [-0.6, -4.2], [1.6, -9.4], [3.4, -2.6]),
  };
}

function lizardHead(ink: string, p: Frame, look: SpeciesLook, female: boolean): HeadParts {
  const crest = look.innerEar;
  return {
    back: [
      // A spiny crest from the brow down the back of the neck.
      shape([
        p.M(1.6, -3.6), p.L(0.6, -7.2), p.L(-0.6, -4.2), p.L(-2.2, -7.4), p.L(-2.8, -3.6), p.L(-4.8, -6), p.L(-4.6, -2), p.L(-7, -2.6),
        p.L(-5.2, 0.8), p.L(-7.4, 1.4), p.L(-5.2, 3.6), p.L(-7, 5.2), p.L(-4, 6.4), Z,
      ], crest, ink, p.w(0.8)),
    ],
    head: [
      // Long flat head with a rounded snout, a brow ridge and a long grin.
      shape([
        p.M(-4.4, 3), p.Q(-5.4, -2, -2, -3.6), p.Q(0.8, -4.6, 3, -2.8), p.L(8.6, -1.2), p.Q(10.6, -0.8, 10.2, 0.8),
        p.Q(9.8, 2, 8, 2.4), p.L(4.4, 3.2), p.Q(0.6, 5.4, -4.4, 3), Z,
      ], look.fur, ink, p.w(1.2)),
      shape([p.M(10, 1.2), p.Q(9.6, 2.1, 8, 2.4), p.L(4.4, 3.2), p.Q(1.2, 4.8, -1.2, 4.4), p.Q(2, 2.4, 5, 2), p.Q(8, 1.6, 10, 1.2), Z], look.light, null),
      shape([p.M(10.1, 1.1), p.Q(7.2, 1.9, 3.8, 1.4), p.Q(3, 1.3, 2.6, 0.6)], null, ink, p.w(0.6)),
      shape([...p.ellipse(-2.2, -1, 0.45), ...p.ellipse(-3.2, 1.2, 0.4), ...p.ellipse(-1, 1.4, 0.4), ...p.ellipse(5.4, -0.9, 0.35), ...p.ellipse(4.2, -1.6, 0.3), ...p.ellipse(-0.6, -2.6, 0.4)], look.shade, null),
      shape(p.ellipse(9.2, -0.5, 0.3, 0.25), ink, null),
      shape([p.M(0.8, -2.8), p.Q(2.4, -4, 3.8, -2.4)], look.shade, ink, p.w(0.6)),
      ...eye(ink, p, look, 2.3, -1.6, female, 1.05, true),
    ],
    ears: [],
  };
}

// How much thicker than the slimmest neck each species' neck is.
const NECK_WIDTH: Readonly<Record<BeastSpecies, number>> = { wolf: 0.6, bear: 1.2, fox: 0.2, boar: 1, cat: 0.2, lizard: 0.4 };

const HEADS: Readonly<Record<BeastSpecies, (ink: string, p: Frame, look: SpeciesLook, female: boolean) => HeadParts>> = {
  wolf: wolfHead, bear: bearHead, fox: foxHead, boar: boarHead, cat: catHead, lizard: lizardHead,
};

/** Covering headgear: painted over the head, with the ears poking out after it. */
function covering(ink: string, p: Frame, gear: Headgear, color: string): { under: SymbolShape[]; over: SymbolShape[]; top?: SymbolShape[] } {
  // Helmets sit high on the skull, their rim above the eye, slanting down towards the nape.
  const dome = (top: number): PathCommand[] =>
    [p.M(-5.4, -1.2), p.Q(-5.8, top + 1.4, -0.6, top), p.Q(4.8, top + 1, 4.6, -3), p.Q(-0.4, -3.8, -5.4, -1.2), Z];
  const rim = (fill: string): SymbolShape =>
    shape([p.M(-5.4, -1.2), p.Q(-0.4, -3.8, 4.6, -3), p.L(4.6, -4.3), p.Q(-0.4, -5.2, -5.4, -2.6), Z], fill, ink, p.w(0.8));
  const shine = (top: number): SymbolShape => shape([p.M(-3.6, -3.4), p.Q(-3, top + 2.2, -0.9, top + 1)], null, '#f2f2ec', p.w(0.8));
  switch (gear) {
    case 'straw-hat':
      return {
        under: [],
        over: [
          shape(p.ellipse(-0.2, -4.2, 7.8, 1.8), STRAW, ink, p.w(1.1)),
          shape([p.M(-3.4, -4.4), p.Q(-3.6, -9.4, 0, -9.6), p.Q(3.4, -9.4, 3.2, -4.2), p.Q(-0.2, -3.2, -3.4, -4.4), Z], STRAW, ink, p.w(1.1)),
          shape([p.M(-3.45, -5.8), p.Q(-0.2, -4.8, 3.2, -5.6), p.L(3.2, -4.2), p.Q(-0.2, -3.2, -3.4, -4.4), Z], RED_DARK, ink, p.w(0.7)),
          shape([p.M(-2, -7.6), p.Q(-1.2, -8.6, 0, -8.7)], null, CREAM, p.w(0.7)),
        ],
      };
    case 'headscarf':
      return {
        under: [shape([
          p.M(-4, 1.6), p.Q(-6.2, 4.6, -7.4, 8.2), p.L(-5.2, 8), p.Q(-4.4, 5.6, -2.8, 3.2), Z,
          p.M(-3.6, 2.2), p.Q(-4.2, 5.6, -4, 8.8), p.L(-2.4, 8.4), p.Q(-2.6, 5.4, -2.4, 2.8), Z,
        ], color, ink, p.w(0.9))],
        over: [
          shape([p.M(-5.2, 1.2), p.Q(-6, -5.4, -0.6, -5.6), p.Q(3.8, -5.4, 4.4, -2.8), p.Q(1.6, -3.4, 0, -2.6), p.Q(-1.6, -1, -2, 2.4), p.Q(-4, 2.8, -5.2, 1.2), Z], color, ink, p.w(1)),
          shape(p.ellipse(-4.4, 1.8, 1.4, 1.2), color, ink, p.w(0.9)),
          shape([...p.ellipse(-2.6, -3.8, 0.45), ...p.ellipse(0.8, -4.6, 0.45), ...p.ellipse(-4.2, -1.2, 0.45), ...p.ellipse(3, -3.6, 0.4)], CREAM, null),
        ],
      };
    case 'nasal-helm':
      return {
        under: [],
        over: [
          shape(dome(-8.8), STEEL, ink, p.w(1.1)),
          rim(STEEL_SHADE),
          shape([p.M(3.6, -3.6), p.L(4.8, -3.6), p.L(5.4, -0.2), p.L(4.4, 0), Z], STEEL_SHADE, ink, p.w(0.7)),
          shine(-8.8),
        ],
      };
    case 'open-cap':
      return { under: [], over: [shape(dome(-7.4), STEEL, ink, p.w(1.1)), rim(color), shine(-7.4)] };
    case 'round-helm':
      return {
        under: [],
        over: [
          shape(dome(-7.8), STEEL, ink, p.w(1.1)),
          shape([p.M(-0.6, -7.8), p.Q(-0.2, -5.6, -0.4, -4)], null, STEEL_SHADE, p.w(0.9)),
          rim(STEEL_SHADE),
          shine(-7.8),
        ],
      };
    case 'crown':
      // A low crown on the brow, in front of the ears, which stand up behind it.
      return {
        under: [],
        over: [],
        top: [
          shape([p.M(-4.4, -2.4), p.L(-4.8, -7), p.L(-2.6, -5.4), p.L(-0.6, -8), p.L(1.4, -5.6), p.L(3.8, -7.2), p.L(3.8, -3.4), p.Q(-0.4, -4, -4.4, -2.4), Z], GOLD, ink, p.w(1)),
          shape([p.M(-4.4, -2.4), p.Q(-0.4, -4, 3.8, -3.4), p.L(3.8, -4.6), p.Q(-0.4, -5.2, -4.5, -3.7), Z], GOLD_SHADE, ink, p.w(0.8)),
          shape([...p.ellipse(-0.8, -4, 0.75, 0.55), ...p.ellipse(2, -4.1, 0.6, 0.48)], RED, null),
          shape([...p.ellipse(-4.8, -7.2, 0.7), ...p.ellipse(-0.6, -8.2, 0.75), ...p.ellipse(3.8, -7.4, 0.7)], color, ink, p.w(0.6)),
        ],
      };
    case 'hood':
      return {
        under: [
          shape([p.M(-6.4, 9.8), p.Q(-6, 5.6, 0, 5.6), p.Q(6.6, 5.6, 7.6, 9.8), p.Q(4.6, 13.4, 0.6, 13.4), p.Q(-4, 13.2, -6.4, 9.8), Z], color, ink, p.w(1.2)),
        ],
        over: [
          shape([
            p.M(-4.6, 6), p.Q(-7, 0.4, -5.2, -3.8), p.Q(-2.6, -7.6, 1.4, -6.8), p.Q(4.8, -5.8, 4.8, -2.8), p.Q(2, -4, 0.2, -2.8),
            p.Q(-1.6, -0.6, -1.4, 4.4), p.Q(-2.8, 6.6, -4.6, 6), Z,
          ], color, ink, p.w(1.1)),
          shape([p.M(-4.4, -2.6), p.Q(-2.8, -5.4, 0, -5.8)], null, '#87a35f', p.w(0.9)),
        ],
      };
    default:
      return { under: [], over: [] };
  }
}

/** Circlets: painted after the ears, around the brow. */
function crowning(ink: string, p: Frame, gear: Headgear, color: string): SymbolShape[] {
  if (gear === 'circlet') {
    return [
      shape([p.M(-4.9, -2.4), p.Q(-0.6, -5.6, 4.2, -3.8), p.L(4.2, -2.4), p.Q(-0.6, -4.1, -4.7, -0.8), Z], GOLD, ink, p.w(0.8)),
      shape([p.M(1.8, -6.6), p.L(3, -4.6), p.L(1.8, -2.8), p.L(0.6, -4.6), Z], color, ink, p.w(0.6)),
      shape([p.M(1.4, -5.2), p.L(1.8, -5.9)], null, '#ffffff', p.w(0.5)),
    ];
  }
  return [];
}

/** The head at its anchor with the body's headgear. */
export function beastHead(ink: string, species: BeastSpecies, anchor: HeadAnchor): SymbolShape[] {
  const p = new Frame(anchor.x, anchor.y, anchor.s);
  const look = BEAST_LOOKS[species];
  const parts = HEADS[species](ink, p, look, anchor.female === true);
  const gear = covering(ink, p, anchor.gear, anchor.gearColor ?? STEEL_SHADE);
  const ears = (gear.over.length > 0 || gear.top) && parts.covered ? parts.covered : parts;
  return [
    ...ears.back,
    ...neck(ink, p, look, NECK_WIDTH[species]),
    ...gear.under,
    ...parts.head,
    ...gear.over,
    ...ears.ears,
    ...(gear.top ?? []),
    ...crowning(ink, p, anchor.gear, anchor.gearColor ?? GOLD),
  ];
}

/** A paw or clawed hand in the species' colour. */
export function beastPaw(ink: string, species: BeastSpecies, x: number, y: number, r = 1.75): SymbolShape[] {
  const look = BEAST_LOOKS[species];
  return [
    shape(ellipse(x, y, r * 1.06, r * 1.1), look.fur, ink, 0.9),
    shape([M(x + r * 0.2, y + r * 0.95), L(x + r * 0.3, y + r * 1.45), M(x + r * 0.75, y + r * 0.6), L(x + r * 1.1, y + r * 1.05), M(x - r * 0.4, y + r * 0.95), L(x - r * 0.5, y + r * 1.4)], null, ink, 0.6),
  ];
}

/** A bare foot on its toes (the heel raised), toes pointing right, or left with dir = -1. */
export function beastFoot(ink: string, species: BeastSpecies, x: number, dir: 1 | -1, ground = 57, s = 1): SymbolShape[] {
  const look = BEAST_LOOKS[species];
  const X = (u: number) => x + u * dir * s, Y = (v: number) => ground - v * s;
  return [
    shape([M(X(-1.4), Y(5.2)), L(X(1.4), Y(5.2)), Q(X(1.6), Y(2.4), X(3.6), Y(1.4)), Q(X(4.8), Y(0.8), X(4.4), Y(0)), L(X(-0.6), Y(0)), Q(X(-1.8), Y(1.6), X(-1.4), Y(5.2)), Z], look.fur, ink, 1),
    shape([M(X(4.4), Y(0)), L(X(5.2), Y(-0.1)), M(X(3.4), Y(0)), L(X(4.1), Y(-0.2)), M(X(2.3), Y(0.05)), L(X(2.9), Y(-0.15))], null, ink, 0.7),
  ];
}

/** The tail behind the body, from its root at (x, y) (the small of the back). */
export function beastTail(ink: string, species: BeastSpecies, x: number, y: number, s = 1): SymbolShape[] {
  const look = BEAST_LOOKS[species];
  const p = new Frame(x, y, s);
  switch (species) {
    case 'wolf':
      return [
        shape([p.M(0.6, -1), p.Q(-5.4, -0.4, -8.2, 6.4), p.Q(-9.6, 11.2, -8.4, 13.6), p.Q(-6.6, 11.4, -5, 8.6), p.Q(-2.6, 4.6, 0.8, 3), Z], look.fur, ink, p.w(1.1)),
        shape([p.M(-8.8, 9.8), p.Q(-9.6, 11.8, -8.4, 13.6), p.Q(-7.2, 12, -6.6, 10.8), Z], look.dark, ink, p.w(0.6)),
        shape([p.M(-2.6, 1.2), p.Q(-5.6, 3, -6.8, 7)], null, look.shade, p.w(0.7)),
      ];
    case 'fox':
      return [
        shape([p.M(0.6, -1), p.Q(-6.6, -1.6, -10, 5.4), p.Q(-12, 10.6, -10.4, 14.4), p.Q(-6.6, 13.2, -5, 8.4), p.Q(-3, 4, 0.8, 3.2), Z], look.fur, ink, p.w(1.1)),
        shape([p.M(-11.4, 9.4), p.Q(-12, 12, -10.4, 14.4), p.Q(-8.2, 13.6, -7.2, 11.4), p.Q(-9.2, 11.4, -11.4, 9.4), Z], look.light, ink, p.w(0.7)),
        shape([p.M(-3, 1), p.Q(-6.8, 2.6, -8.4, 7.6)], null, look.shade, p.w(0.7)),
      ];
    case 'bear':
      return [shape(p.blob([[0.4, -0.8], [-2.6, -0.6], [-2.8, 1.8], [-0.2, 2.6]]), look.fur, ink, p.w(1))];
    case 'boar':
      return [
        shape([p.M(0.4, 0.6), p.Q(-3, 0.2, -3.2, 2.6), p.Q(-3.2, 4.4, -1.6, 4), p.Q(-0.6, 3.4, -1.6, 2.6), p.Q(-2.4, 2.6, -2.4, 4), p.Q(-3, 6.4, -4.6, 7)], null, ink, p.w(1.9)),
        shape([p.M(0.4, 0.6), p.Q(-3, 0.2, -3.2, 2.6), p.Q(-3.2, 4.4, -1.6, 4), p.Q(-0.6, 3.4, -1.6, 2.6), p.Q(-2.4, 2.6, -2.4, 4), p.Q(-3, 6.4, -4.6, 7)], null, look.fur, p.w(0.9)),
        shape([p.M(-4.4, 6.6), p.L(-5.8, 6.4), p.M(-4.6, 7), p.L(-5.6, 8), p.M(-4.6, 7), p.L(-4.4, 8.4)], null, look.dark, p.w(0.8)),
      ];
    case 'cat': {
      const curve: PathCommand[] = [p.M(0.6, 1), p.Q(-5.4, 2.2, -6.6, 8), p.Q(-7.6, 12.6, -10.4, 11.4), p.Q(-12.8, 10, -11.2, 5.6), p.Q(-10.4, 3.6, -11.6, 2.2)];
      return [
        shape(curve, null, ink, p.w(3.4)),
        shape(curve, null, look.fur, p.w(2)),
        shape([p.M(-3.2, 1.2), p.L(-2.6, 3.2), p.M(-5.8, 3.8), p.L(-4.4, 4.8), p.M(-7.6, 9), p.L(-6, 8.8), p.M(-9.4, 12.2), p.L(-9, 10.4), p.M(-12, 8.4), p.L(-10.4, 8.4), p.M(-11.8, 4.2), p.L(-10.4, 4.8)], null, look.dark, p.w(0.9)),
      ];
    }
    case 'lizard':
      return [
        shape([p.M(0.8, -1.4), p.Q(-4.4, 0.4, -8, 8), p.Q(-10.2, 12.6, -14.6, 15.4), p.Q(-9.2, 15.6, -5.8, 13), p.Q(-1.6, 9.4, 1, 4.6), Z], look.fur, ink, p.w(1.1)),
        shape([p.M(-2.4, 0.2), p.L(-2.8, -1.6), p.L(-3.6, 1.2), p.L(-4.8, -0.2), p.L(-5, 3), p.L(-6.6, 2.4), p.L(-6.4, 5.4), p.L(-8.2, 5.4), p.L(-7.6, 8)], look.innerEar, ink, p.w(0.6)),
        shape([p.M(-1.4, 3.4), p.Q(-3.4, 6.4, -5.2, 10.2), p.M(-3.6, 2.4), p.L(-2.6, 4.2), p.M(-5.6, 5.6), p.L(-4.4, 7.2), p.M(-8.2, 10), p.L(-6.6, 11.2)], null, look.shade, p.w(0.7)),
      ];
  }
}
