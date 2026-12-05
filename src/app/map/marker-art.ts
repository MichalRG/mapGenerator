import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';
import { PICTOGRAM_MARKER_KIND_IDS } from './symbol-categories';

/**
 * Pictogram marker artwork (Markers category): compact bold map pictograms (crossed swords, skull,
 * tools, treasure, quest signs …) centred in the 64-unit symbol design box with about the footprint
 * of the Star circle marker, so they read at 100% zoom and fit the Markers palette preview. The ink
 * colour is passed in (like the settlement markers), so this module needs no runtime import of
 * symbol-art.ts. Authored for this app; not traced from any third-party asset.
 */

export type PictogramMarkerKind = (typeof PICTOGRAM_MARKER_KIND_IDS)[number];

export const PICTOGRAM_MARKER_LABELS: Readonly<Record<PictogramMarkerKind, string>> = {
  'marker-battle': 'Battle',
  'marker-skull': 'Skull',
  'marker-pickaxe': 'Pickaxe',
  'marker-axe': 'Axe',
  'marker-scythe': 'Scythe',
  'marker-hammer': 'Hammer',
  'marker-bow': 'Bow',
  'marker-shield': 'Shield',
  'marker-flag': 'Flag',
  'marker-treasure': 'Treasure',
  'marker-x': 'X marks the spot',
  'marker-campfire': 'Campfire',
  'marker-quest': 'Quest',
  'marker-unknown': 'Unknown',
};

/** Half the side of the square every pictogram's painted art fits in, around the design-box centre. */
export const PICTOGRAM_MARKER_HALF = 14;

export function isPictogramMarkerKind(kind: unknown): kind is PictogramMarkerKind {
  return PICTOGRAM_MARKER_KIND_IDS.some((id) => id === kind);
}

/**
 * Coordinates and edge tolerance are local map units relative to the design-box centre.
 * Undefined identifies other kinds; a pictogram is hit on its square footprint.
 */
export function pictogramMarkerContainsPoint(kind: string, x: number, y: number, tolerance: number): boolean | undefined {
  if (!isPictogramMarkerKind(kind)) return undefined;
  return Math.abs(x) <= PICTOGRAM_MARKER_HALF + tolerance && Math.abs(y) <= PICTOGRAM_MARKER_HALF + tolerance;
}

type Pt = readonly [number, number];

const M = (x: number, y: number): PathCommand => ['M', x, y];
const L = (x: number, y: number): PathCommand => ['L', x, y];
const Q = (cx: number, cy: number, x: number, y: number): PathCommand => ['Q', cx, cy, x, y];
const C = (x1: number, y1: number, x2: number, y2: number, x: number, y: number): PathCommand => ['C', x1, y1, x2, y2, x, y];
const Z: PathCommand = ['Z'];

function shape(path: PathCommand[], fill: string | null, stroke: string | null, width?: number): SymbolShape {
  return width === undefined ? { path, fill, stroke } : { path, fill, stroke, width };
}

function polygon(points: readonly Pt[]): PathCommand[] {
  return [...points.map(([x, y], i) => (i === 0 ? M(x, y) : L(x, y))), Z];
}

/** A closed ellipse of four cubic arcs. */
function ellipse(cx: number, cy: number, rx: number, ry = rx): PathCommand[] {
  const kx = rx * 0.5523, ky = ry * 0.5523;
  return [
    M(cx + rx, cy),
    C(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry),
    C(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy),
    C(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry),
    C(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy),
    Z,
  ];
}

/** A bar of the given half width along a segment, as a closed quadrilateral. */
function bar(x1: number, y1: number, x2: number, y2: number, half: number, endHalf = half): PathCommand[] {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const nx = -(y2 - y1) / length, ny = (x2 - x1) / length;
  return polygon([
    [x1 + nx * half, y1 + ny * half],
    [x2 + nx * endHalf, y2 + ny * endHalf],
    [x2 - nx * endHalf, y2 - ny * endHalf],
    [x1 - nx * half, y1 - ny * half],
  ]);
}

interface Placement {
  /** Clockwise rotation in degrees about the local origin. */
  readonly rotate?: number;
  readonly scale?: number;
  readonly dx?: number;
  readonly dy?: number;
}

/** Maps a path drawn around a local origin into the design box (origin at its centre, then offset). */
function place(path: readonly PathCommand[], { rotate = 0, scale = 1, dx = 0, dy = 0 }: Placement): PathCommand[] {
  const angle = (rotate * Math.PI) / 180;
  const cos = Math.cos(angle) * scale, sin = Math.sin(angle) * scale;
  const round = (n: number) => Math.round(n * 100) / 100;
  const point = (x: number, y: number): [number, number] =>
    [round(32 + dx + x * cos - y * sin), round(32 + dy + x * sin + y * cos)];
  return path.map((command): PathCommand => {
    switch (command[0]) {
      case 'M': return ['M', ...point(command[1], command[2])];
      case 'L': return ['L', ...point(command[1], command[2])];
      case 'Q': return ['Q', ...point(command[1], command[2]), ...point(command[3], command[4])];
      case 'C': return ['C', ...point(command[1], command[2]), ...point(command[3], command[4]), ...point(command[5], command[6])];
      default: return command;
    }
  });
}

function placed(shapes: readonly SymbolShape[], placement: Placement): SymbolShape[] {
  return shapes.map((item) => ({ ...item, path: place(item.path, placement) }));
}

const STEEL = '#c3cad0';
const STEEL_SHADE = '#7f8a94';
const IRON = '#6f7880';
const WOOD = '#9a6334';
const WOOD_DARK = '#6b4426';
const WOOD_END = '#d9b07a';
const GOLD = '#e3b23c';
const GOLD_SHADE = '#a9781f';
const RED = '#c0392b';
const RED_DARK = '#8e2a20';
const BONE = '#efe6d0';
const FLAME = '#e8772e';
const FLAME_CORE = '#f8cf4a';
const QUEST = '#f2c14e';
const UNKNOWN = '#9fc0dc';

export function createPictogramMarkerArt(ink: string): Readonly<Record<PictogramMarkerKind, SymbolArt>> {
  /** A sword pointing up from the local origin's hilt end; drawn around the origin. */
  const sword = (): SymbolShape[] => [
    shape([M(-2.4, 5), L(-2.4, -14), L(0, -18.2), L(2.4, -14), L(2.4, 5), Z], STEEL, ink, 1.3),
    shape([M(0, 4), L(0, -13.5)], null, STEEL_SHADE, 0.8),
    shape([M(-6.5, 4.3), Q(-7.5, 5.8, -6.5, 7.2), L(6.5, 7.2), Q(7.5, 5.8, 6.5, 4.3), Z], GOLD, ink, 1.2),
    shape(bar(0, 7.2, 0, 12.6, 1.3), WOOD_DARK, ink, 1.1),
    shape(ellipse(0, 14.2, 2), GOLD, ink, 1.1),
  ];
  const battle: SymbolArt = [
    ...placed(placed(sword(), { dx: -32, dy: -28 }), { rotate: -45, scale: 0.92, dy: -2 }),
    ...placed(placed(sword(), { dx: -32, dy: -28 }), { rotate: 45, scale: 0.92, dy: -2 }),
  ];

  const bone = (x1: number, y1: number, x2: number, y2: number): SymbolShape[] => {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const nx = (-(y2 - y1) / length) * 1.5, ny = ((x2 - x1) / length) * 1.5;
    return [
      shape([
        ...ellipse(x1 + nx, y1 + ny, 2), ...ellipse(x1 - nx, y1 - ny, 2),
        ...ellipse(x2 + nx, y2 + ny, 2), ...ellipse(x2 - nx, y2 - ny, 2),
      ], BONE, ink, 1.1),
      shape(bar(x1, y1, x2, y2, 1.5), BONE, null),
      shape([M(x1 + nx, y1 + ny), L(x2 + nx, y2 + ny), M(x1 - nx, y1 - ny), L(x2 - nx, y2 - ny)], null, ink, 1.1),
    ];
  };
  const skull: SymbolArt = [
    ...bone(22, 22.5, 42, 42.5),
    ...bone(42, 22.5, 22, 42.5),
    shape([
      M(23.2, 29.5), C(23.2, 22.6, 27.2, 18.8, 32, 18.8), C(36.8, 18.8, 40.8, 22.6, 40.8, 29.5),
      C(40.8, 33, 39, 34.6, 37.6, 35.6), L(37.6, 39.4), Q(37.6, 41.2, 35.8, 41.2), L(28.2, 41.2),
      Q(26.4, 41.2, 26.4, 39.4), L(26.4, 35.6), C(25, 34.6, 23.2, 33, 23.2, 29.5), Z,
    ], BONE, ink, 1.5),
    shape([...ellipse(28.3, 29.6, 2.7, 2.9), ...ellipse(35.7, 29.6, 2.7, 2.9)], ink, null),
    shape(polygon([[32, 32.6], [30.5, 35.6], [33.5, 35.6]]), ink, null),
    shape([M(26.6, 37.6), L(37.4, 37.6), M(29.6, 37.6), L(29.6, 41), M(32, 37.6), L(32, 41), M(34.4, 37.6), L(34.4, 41)], null, ink, 0.9),
  ];

  const pickaxe: SymbolArt = placed([
    shape(bar(0, 16, 0, -10, 1.6, 1.4), WOOD, ink, 1.3),
    shape([M(-0.4, 14), L(-0.4, -8)], null, WOOD_DARK, 0.7),
    shape([M(-15, -4.5), Q(0, -21, 15, -4.5), Q(0, -12, -15, -4.5), Z], STEEL, ink, 1.4),
    shape([M(-11, -8), Q(0, -16.8, 11, -8)], null, '#eef1f3', 0.9),
    shape(polygon([[-2.6, -13.2], [2.6, -13.2], [2.6, -8], [-2.6, -8]]), IRON, ink, 1.2),
  ], { rotate: 45, scale: 0.86, dx: -1.6, dy: 1.6 });

  const axe: SymbolArt = placed([
    shape(bar(0, 17, 0, -15, 1.7, 1.5), WOOD, ink, 1.3),
    shape([M(-0.5, 15), L(-0.5, -13)], null, WOOD_DARK, 0.7),
    shape([
      M(1.4, -13.5), L(6, -12.5), Q(9, -15.5, 11.5, -17.5), Q(17.5, -9, 11.5, -0.5),
      Q(9, -2.5, 6, -5.5), L(1.4, -5), Z,
    ], STEEL, ink, 1.4),
    shape([M(11.9, -15), Q(15.6, -9, 11.9, -3)], null, '#eef1f3', 1.1),
    shape(polygon([[-1.6, -14], [-5.2, -13], [-5.2, -6], [-1.6, -5]]), IRON, ink, 1.2),
  ], { rotate: 28, scale: 0.8, dx: -2.4, dy: 1 });

  const scythe: SymbolArt = placed([
    shape([M(6, 15.3), Q(1.8, 2, 4.4, -14.5), L(1.2, -14.8), Q(-1.8, 2, 2.4, 15.5), Z], WOOD, ink, 1.3),
    shape(bar(-3.6, 1.5, 3.2, 0, 1.2), WOOD_DARK, ink, 1.1),
    shape([M(4.6, -15.8), Q(-6, -20, -18, -7), Q(-6, -11, 2.4, -11), Z], STEEL, ink, 1.4),
    shape([M(-14.5, -9), Q(-6, -16.2, 1.5, -14.2)], null, '#eef1f3', 0.9),
    shape(polygon([[1, -16.2], [5.2, -16.2], [5, -12.6], [1.2, -12.6]]), IRON, ink, 1.1),
  ], { scale: 0.78, dx: 4.6, dy: 1.7 });

  const hammer: SymbolArt = placed([
    shape(bar(0, 17, 0, -7.5, 1.7, 1.5), WOOD, ink, 1.3),
    shape([M(-0.5, 15), L(-0.5, -6)], null, WOOD_DARK, 0.7),
    shape([M(-11.5, -15.5), L(-3, -14.5), L(5.5, -14), L(12, -12), L(12, -8.5), L(5.5, -6.5), L(-3, -6), L(-11.5, -5), Z], IRON, ink, 1.4),
    shape([M(-11.5, -15.5), L(-3, -14.5), L(5.5, -14), L(12, -12), L(5.5, -11.6), L(-3, -11.8), L(-11.5, -12.2), Z], STEEL, null),
    shape([M(-11.5, -15.5), L(-11.5, -5), M(-7.5, -15), L(-7.5, -5.5)], null, ink, 1.1),
    shape([M(-3, -14.5), L(-3, -6)], null, ink, 0.9),
  ], { rotate: -38, scale: 0.82, dx: 1.5, dy: 0.5 });

  const bow: SymbolArt = placed([
    shape([M(2.4, 4), L(2.4, -15), M(2.4, -4), L(2.4, 15)], null, ink, 0.9),
    shape([M(3.2, -15.5), Q(-18.5, 0, 3.2, 15.5), L(1, 13.2), Q(-8, 0, 1, -13.2), Z], WOOD, ink, 1.4),
    shape(bar(-5.2, -3.2, -5.2, 3.2, 2.7), WOOD_DARK, ink, 1),
    shape(bar(-11.5, 0, 6.5, 0, 1.1), WOOD_END, ink, 1),
    shape(polygon([[-17, 0], [-10.8, -3.6], [-11.8, 0], [-10.8, 3.6]]), STEEL, ink, 1.2),
    shape([M(2.5, -0.8), L(5.5, -4.2), L(8.5, -4.2), L(6.5, -0.8), Z, M(2.5, 0.8), L(5.5, 4.2), L(8.5, 4.2), L(6.5, 0.8), Z], RED, ink, 1),
  ], { rotate: 45, scale: 0.88, dx: 1.8, dy: 1.2 });

  const shield: SymbolArt = [
    shape([M(20, 19), L(44, 19), L(44, 29), C(44, 37.8, 38.6, 42.6, 32, 46), C(25.4, 42.6, 20, 37.8, 20, 29), Z], STEEL, ink, 1.6),
    shape([M(22.4, 21.4), L(32, 21.4), L(32, 43.2), C(26.8, 40.3, 22.4, 36.2, 22.4, 29), Z], RED, null),
    shape([M(32, 21.4), L(41.6, 21.4), L(41.6, 29), C(41.6, 36.2, 37.2, 40.3, 32, 43.2), Z], GOLD, null),
    shape([M(22.4, 21.4), L(41.6, 21.4), L(41.6, 29), C(41.6, 36.2, 37.2, 40.3, 32, 43.2), C(26.8, 40.3, 22.4, 36.2, 22.4, 29), Z, M(32, 21.4), L(32, 43.2)], null, ink, 1),
    shape(ellipse(32, 29.5, 3), STEEL, ink, 1.1),
    shape([M(30.8, 28.4), L(31.6, 28.4)], null, '#ffffff', 0.8),
  ];

  const flag: SymbolArt = placed(placed([
    shape([M(17.5, 46), Q(23, 42.5, 28.5, 46), Z], '#7a8b4e', ink, 1.1),
    shape(bar(23, 19.5, 23, 45, 1.2), WOOD, ink, 1.2),
    shape([M(24.2, 20.5), Q(30, 17.5, 35, 20.5), Q(40, 23.5, 46, 20.5), L(42.5, 27), L(46, 33.5), Q(40, 36.5, 35, 33.5), Q(30, 30.5, 24.2, 33.5), Z], RED, ink, 1.4),
    shape([M(24.2, 31.4), Q(30, 28.4, 35, 31.4), Q(40, 34.4, 44.8, 31.4), L(46, 33.5), Q(40, 36.5, 35, 33.5), Q(30, 30.5, 24.2, 33.5), Z], RED_DARK, null),
    shape(polygon([[32.5, 22.6], [33.6, 25.4], [36.4, 25.4], [34.1, 27.1], [35, 29.9], [32.5, 28.2], [30, 29.9], [30.9, 27.1], [28.6, 25.4], [31.4, 25.4]]), GOLD, ink, 0.8),
    shape(ellipse(23, 18.4, 2), GOLD, ink, 1.1),
  ], { dx: -64, dy: -64 }), { scale: 0.93, dy: 0.6 });

  const coin = (x: number, y: number): PathCommand[] => ellipse(x, y, 2.1, 1.6);
  const treasure: SymbolArt = [
    shape([M(20.5, 29), L(22, 21.5), Q(32, 18, 42, 21.5), L(43.5, 29), Z], WOOD_DARK, ink, 1.3),
    shape([M(24.3, 20.2), L(23.2, 28.5), M(39.7, 20.2), L(40.8, 28.5)], null, GOLD_SHADE, 1.6),
    shape([M(20.5, 32), Q(22.5, 26, 26.5, 27.2), Q(29.5, 23.6, 33, 26), Q(37, 23.8, 39.5, 27.2), Q(42.5, 26.5, 43.5, 32), Z], GOLD, ink, 1.2),
    shape([...coin(26.5, 29.5), ...coin(32.5, 27.6), ...coin(38, 29.6)], GOLD, GOLD_SHADE, 0.8),
    shape([M(30, 23.2), L(30.6, 24.6), L(32, 25), L(30.6, 25.4), L(30, 26.8), L(29.4, 25.4), L(28, 25), L(29.4, 24.6), Z], '#fff6d2', null),
    shape(polygon([[19.5, 31], [44.5, 31], [44.5, 45.5], [19.5, 45.5]]), WOOD, ink, 1.5),
    shape([M(20, 37.4), L(44, 37.4)], null, WOOD_DARK, 0.9),
    shape([...polygon([[23.2, 31], [26.2, 31], [26.2, 45.5], [23.2, 45.5]]), ...polygon([[37.8, 31], [40.8, 31], [40.8, 45.5], [37.8, 45.5]])], GOLD, ink, 1),
    shape(polygon([[29.6, 33], [34.4, 33], [34.4, 39.2], [32, 40.8], [29.6, 39.2]]), GOLD, ink, 1.1),
    shape([...ellipse(32, 35.4, 0.9), M(31.6, 35.8), L(31.4, 38), L(32.6, 38), L(32.4, 35.8), Z], ink, null),
  ];

  const stroke = (x1: number, y1: number, x2: number, y2: number): PathCommand[] => {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const ux = (x2 - x1) / length, uy = (y2 - y1) / length;
    const nx = -uy, ny = ux;
    const at = (t: number, side: number, half: number): Pt => [x1 + ux * t + nx * side * half, y1 + uy * t + ny * side * half];
    // A brushed stroke: narrow, slightly slanted ends and a fuller middle.
    return polygon([at(0, 1, 2.2), at(length * 0.5, 1, 3.3), at(length, 1, 2.6), at(length + 0.8, -1, 2.6), at(length * 0.5, -1, 3.3), at(0.8, -1, 2.2)]);
  };
  const x: SymbolArt = [
    shape(stroke(21, 21.5, 42.5, 43), RED, ink, 1.5),
    shape(stroke(43, 21, 21.5, 42.5), RED, ink, 1.5),
    shape([M(23.2, 22.8), L(31, 30.6), M(40.8, 22.8), L(37, 26.6)], null, '#e57a6c', 0.9),
  ];

  const log = (x1: number, y1: number, x2: number, y2: number): SymbolShape[] => [
    shape(bar(x1, y1, x2, y2, 2.4), WOOD, ink, 1.3),
    shape(ellipse(x2, y2, 1.5, 2.4), WOOD_END, ink, 1),
  ];
  const campfire: SymbolArt = placed(placed([
    shape([
      M(32, 18.6), C(33.8, 23.8, 40.6, 26.2, 40.2, 33.4), C(39.9, 38.3, 36.2, 41, 32, 41), C(27.8, 41, 24.1, 38.3, 23.8, 33.4),
      C(23.5, 29, 26.3, 26.4, 27.4, 23.2), C(28.5, 25.8, 29.6, 27.2, 30.6, 27.6), C(30.4, 24.8, 30.9, 21.8, 32, 18.6), Z,
    ], FLAME, ink, 1.4),
    shape([
      M(32.6, 26), C(33.6, 29.6, 36.8, 31.8, 36.4, 35.4), C(36.1, 38, 34.3, 39.6, 32, 39.6), C(29.7, 39.6, 27.9, 38, 27.6, 35.4),
      C(27.4, 33.4, 28.6, 32, 29.6, 31), C(30, 32.4, 30.6, 33, 31.2, 33.2), C(31.2, 30.6, 31.6, 28.4, 32.6, 26), Z,
    ], FLAME_CORE, null),
    ...log(44, 45.5, 20.5, 38.5),
    ...log(20, 45.5, 43.5, 38.5),
    shape([M(41, 18.6), L(41.6, 20), M(22.6, 21), L(23.4, 22.2)], null, FLAME, 1.2),
  ], { dx: -64, dy: -64 }), { scale: 0.94, dy: -1 });

  const sign = (fill: string): SymbolShape[] => [
    shape(ellipse(32, 32, 12.8), fill, ink, 1.7),
    shape(ellipse(32, 32, 10.8), null, '#ffffff', 0.8),
  ];
  const quest: SymbolArt = [
    ...sign(QUEST),
    shape([M(29.7, 22.2), Q(32, 21, 34.3, 22.2), L(33.2, 35.4), L(30.8, 35.4), Z], ink, null),
    shape(ellipse(32, 39.6, 2.1), ink, null),
  ];
  const unknown: SymbolArt = [
    ...sign(UNKNOWN),
    shape([M(27.6, 27.2), C(27.6, 23.8, 29.6, 22.2, 32.2, 22.2), C(35, 22.2, 36.9, 24.1, 36.9, 26.6), C(36.9, 29.4, 34.6, 30.3, 33.3, 31.4), C(32.3, 32.3, 32.1, 33.2, 32.1, 35)], null, ink, 3.4),
    shape(ellipse(32.1, 39.6, 2.1), ink, null),
  ];

  return {
    'marker-battle': battle,
    'marker-skull': skull,
    'marker-pickaxe': pickaxe,
    'marker-axe': axe,
    'marker-scythe': scythe,
    'marker-hammer': hammer,
    'marker-bow': bow,
    'marker-shield': shield,
    'marker-flag': flag,
    'marker-treasure': treasure,
    'marker-x': x,
    'marker-campfire': campfire,
    'marker-quest': quest,
    'marker-unknown': unknown,
  };
}
