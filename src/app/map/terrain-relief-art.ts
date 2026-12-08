import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';
import { INK } from './symbol-ink';

type TerrainMound = 'grass' | 'sand' | 'dune';

const palettes = {
  grass: ['#a4a45d', '#777f48', '#c4be79', '#697344'],
  sand: ['#dcb87c', '#b28b56', '#f0d296', '#9c794e'],
  dune: ['#e7c181', '#bd935b', '#f4d8a1', '#a88150'],
} as const;

const M = (x: number, y: number): PathCommand => ['M', x, y];
const L = (x: number, y: number): PathCommand => ['L', x, y];
const Q = (x: number, y: number, endX: number, endY: number): PathCommand =>
  ['Q', x, y, endX, endY];
const C = (x: number, y: number, x2: number, y2: number, endX: number, endY: number): PathCommand =>
  ['C', x, y, x2, y2, endX, endY];
const Z: PathCommand = ['Z'];
const fill = (path: PathCommand[], color: string): SymbolShape => ({ path, fill: color, stroke: null });
const line = (path: PathCommand[], color: string, width: number): SymbolShape =>
  ({ path, fill: null, stroke: color, width });

/** Reposition a set of design-space shapes while keeping their ink widths in proportion. */
function place(art: SymbolArt, x: number, y: number, width: number, height: number, flip = false): SymbolArt {
  const round = (value: number) => Math.round(value * 100) / 100;
  const sx = (value: number) => round(x + (flip ? 1 - value / 64 : value / 64) * width);
  const sy = (value: number) => round(y + value * height / 64);
  const transform = (command: PathCommand): PathCommand => {
    switch (command[0]) {
      case 'M': return M(sx(command[1]), sy(command[2]));
      case 'L': return L(sx(command[1]), sy(command[2]));
      case 'Q': return Q(sx(command[1]), sy(command[2]), sx(command[3]), sy(command[4]));
      case 'C': return C(sx(command[1]), sy(command[2]), sx(command[3]), sy(command[4]), sx(command[5]), sy(command[6]));
      case 'Z': return Z;
    }
  };
  return art.map((shape) => ({
    ...shape,
    path: shape.path.map(transform),
    ...(shape.width !== undefined ? { width: shape.width * Math.sqrt(width / 64) } : {}),
  }));
}

function mound(kind: TerrainMound): SymbolArt {
  const [base, shadow, light, detail] = palettes[kind];
  if (kind === 'dune') {
    const crest = [M(1, 50), C(16, 43, 26, 19, 38, 17), C(46, 16, 52, 33, 63, 47)];
    return [
      fill([...crest, C(49, 55, 16, 59, 1, 50), Z], base),
      fill([M(38, 17), C(46, 16, 52, 33, 63, 47), C(53, 49, 42, 44, 27, 49),
        C(39, 38, 45, 28, 38, 17), Z], shadow),
      fill([M(5, 50), C(21, 42, 29, 21, 38, 17), C(42, 26, 30, 43, 23, 45),
        Q(13, 51, 5, 50), Z], light),
      line(crest, INK, 1.8),
      line([M(38, 18), C(44, 25, 38, 39, 27, 49)], INK, 0.9),
      line([M(13, 49), L(13.5, 49), M(19, 51), L(19.5, 51), M(22, 46), L(22.5, 46),
        M(34, 51), L(34.5, 51), M(44, 49), L(44.5, 49), M(50, 45), L(50.5, 45)], detail, 0.9),
    ];
  }
  const crest = [M(1, 51), C(13, 43, 20, 20, 32, 19), C(43, 17, 52, 40, 63, 51)];
  return [
    fill([...crest, C(51, 56, 16, 57, 1, 51), Z], base),
    fill([M(32, 19), C(44, 18, 53, 42, 63, 51), C(50, 54, 41, 52, 29, 55),
      C(34, 47, 42, 41, 38, 34), Q(36, 24, 32, 19), Z], shadow),
    fill([M(6, 50), C(17, 40, 23, 22, 32, 20), Q(22, 33, 17, 45), Q(12, 49, 6, 50), Z], light),
    line(crest, INK, 1.75),
    line([M(14, 48), L(19, 41), M(20, 47), L(24, 41), M(29, 42), L(32, 37),
      M(43, 39), L(47, 45), M(48, 42), L(53, 49)], detail, 0.9),
  ];
}

const peak: SymbolArt = [
  fill([M(2, 55), L(18, 29), L(23, 30), L(36, 8), L(60, 55), Q(34, 62, 2, 55), Z], '#b1a38c'),
  fill([M(36, 8), L(60, 55), Q(45, 58, 34, 57), L(40, 40), L(35, 29), Z], '#787160'),
  fill([M(25, 28), L(36, 8), L(46, 27), L(40, 25), L(37, 31), L(33, 24), L(29, 30), Z], '#f3eadc'),
  line([M(2, 55), L(18, 29), L(23, 30), L(36, 8), L(60, 55)], INK, 2),
  line([M(12, 51), L(20, 40), M(24, 47), L(33, 33), M(47, 43), L(50, 48)], '#837664', 1),
];

const hill = mound('grass');
const sand = mound('sand');
const dune = mound('dune');

/** Terrain variants adapted from the owner's cartography reference sheet. */
export const TERRAIN_RELIEF_ART = {
  'hill-pair': [...place(hill, 1, 15, 44, 43), ...place(hill, 22, 26, 41, 38, true)],
  'hill-range': [...place(hill, 13, 7, 37, 45), ...place(hill, 0, 20, 39, 38),
    ...place(hill, 26, 19, 38, 39, true), ...place(hill, 16, 33, 37, 33)],
  'desert-hill': place(sand, 0, 11, 64, 51),
  dune: place(dune, 0, 10, 64, 50),
  'dune-pair': [...place(dune, 0, 15, 47, 43, true), ...place(dune, 19, 26, 45, 39)],
  'dune-field': [...place(dune, 2, 11, 42, 46), ...place(dune, 28, 19, 36, 39, true),
    ...place(dune, 0, 33, 37, 33, true), ...place(dune, 21, 35, 42, 31)],
  'mountain-hills': [...place(peak, 0, 6, 40, 50), ...place(peak, 24, 0, 39, 55, true),
    ...place(hill, 2, 25, 44, 41), ...place(hill, 26, 35, 38, 32, true)],
  'mountain-dunes': [...place(peak, 0, 8, 41, 48, true), ...place(peak, 24, 1, 40, 53),
    ...place(dune, 1, 27, 42, 39, true), ...place(dune, 21, 32, 43, 34)],
} satisfies Readonly<Record<string, SymbolArt>>;
