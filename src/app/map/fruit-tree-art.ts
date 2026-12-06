import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';
import { FRUIT_TREE_KIND_IDS } from './symbol-categories';
import { TREE_FRUITS, registerFruitArt, type TreeFruit } from './tree-fruit';

/**
 * Fruit trees: a single round-crowned tree and an orchard of three, in the ink-outline style of the
 * deciduous trees, with small fruits dotted in the crown. Every fruit of each kind is prepared here and
 * registered (tree-fruit.ts); the catalogue keeps the apple tree. Takes the ink as a parameter so it
 * needs no runtime import of symbol-art.ts. Authored for this app; not traced from any third-party asset.
 */

// As in symbol-art.ts.
const FOLIAGE = '#6f8f4e';
const TRUNK = '#6b4a2b';

interface FruitLook {
  readonly fill: string;
  readonly highlight: string;
}

export const FRUIT_LOOKS: Readonly<Record<TreeFruit, FruitLook>> = {
  apple: { fill: '#c8342a', highlight: '#ec8a78' },
  pear: { fill: '#b7c447', highlight: '#e2e89a' },
  citrus: { fill: '#e8871d', highlight: '#f8bf6a' },
  lemon: { fill: '#f1d63c', highlight: '#fbf0a6' },
  cherry: { fill: '#8c1826', highlight: '#d2606a' },
  plum: { fill: '#673879', highlight: '#a97cba' },
};

export const FRUIT_TREE_LABELS: Readonly<Record<(typeof FRUIT_TREE_KIND_IDS)[number], string>> = {
  'fruit-tree': 'Fruit tree',
  'fruit-trees': 'Orchard',
};

const r2 = (n: number): number => Math.round(n * 100) / 100;

/** An ellipse as eight quadratic arcs. */
function ellipse(cx: number, cy: number, rx: number, ry: number): PathCommand[] {
  const k = 1 / Math.cos(Math.PI / 8);
  const at = (i: number, scale = 1): [number, number] =>
    [r2(cx + rx * scale * Math.cos((i * Math.PI) / 4)), r2(cy + ry * scale * Math.sin((i * Math.PI) / 4))];
  const path: PathCommand[] = [['M', ...at(0)]];
  for (let i = 0; i < 8; i++) {
    const c = [r2(cx + rx * k * Math.cos(((i + 0.5) * Math.PI) / 4)), r2(cy + ry * k * Math.sin(((i + 0.5) * Math.PI) / 4))] as const;
    path.push(['Q', c[0], c[1], ...at(i + 1)]);
  }
  path.push(['Z']);
  return path;
}

/** Scales a path drawn around the origin by k and moves it to (x, y). */
function at(path: readonly PathCommand[], x: number, y: number, k: number): PathCommand[] {
  return path.map((command): PathCommand => {
    switch (command[0]) {
      case 'M': return ['M', r2(x + command[1] * k), r2(y + command[2] * k)];
      case 'L': return ['L', r2(x + command[1] * k), r2(y + command[2] * k)];
      case 'Q': return ['Q', r2(x + command[1] * k), r2(y + command[2] * k), r2(x + command[3] * k), r2(y + command[4] * k)];
      case 'C': return ['C', r2(x + command[1] * k), r2(y + command[2] * k), r2(x + command[3] * k), r2(y + command[4] * k), r2(x + command[5] * k), r2(y + command[6] * k)];
      default: return command;
    }
  });
}

interface FruitParts {
  readonly body: PathCommand[];
  readonly highlight: PathCommand[];
  readonly stem: PathCommand[];
}

/** One fruit around the origin, about 5 units across. */
function fruitParts(fruit: TreeFruit): FruitParts {
  switch (fruit) {
    case 'pear':
      return {
        body: [['M', 0, -3.1], ['Q', 1.3, -3, 1.1, -1.1], ['Q', 2.5, 0.3, 2.2, 1.7], ['Q', 1.7, 3.1, 0, 3.1], ['Q', -1.7, 3.1, -2.2, 1.7], ['Q', -2.5, 0.3, -1.1, -1.1], ['Q', -1.3, -3, 0, -3.1], ['Z']],
        highlight: ellipse(-0.9, 1, 0.55, 0.8),
        stem: [['M', 0, -3.1], ['L', 0.5, -4.2]],
      };
    case 'lemon':
      return {
        body: [['M', -3, 0.2], ['Q', -2.3, -2, 0, -2], ['Q', 2.3, -2, 3, -0.2], ['Q', 2.3, 2, 0, 2], ['Q', -2.3, 2, -3, 0.2], ['Z']],
        highlight: ellipse(-0.9, -0.7, 0.9, 0.5),
        stem: [],
      };
    case 'cherry':
      return {
        body: [...ellipse(-1.4, 1.3, 1.45, 1.45), ...ellipse(1.5, 1.7, 1.45, 1.45)],
        highlight: [...ellipse(-1.9, 0.8, 0.45, 0.45), ...ellipse(1, 1.2, 0.45, 0.45)],
        stem: [['M', -1.2, -0.1], ['Q', -0.6, -2.2, 0.4, -3], ['M', 1.5, 0.3], ['Q', 1, -1.8, 0.4, -3]],
      };
    case 'plum':
      return { body: ellipse(0, 0, 2, 2.5), highlight: ellipse(-0.7, -0.9, 0.5, 0.75), stem: [] };
    case 'apple':
      // Dimpled at the stem and the base.
      return {
        body: [['M', 0, -1.6], ['Q', 1.2, -2.7, 2.2, -1.5], ['Q', 3, 0.3, 1.9, 1.8], ['Q', 1, 2.7, 0, 2.1], ['Q', -1, 2.7, -1.9, 1.8], ['Q', -3, 0.3, -2.2, -1.5], ['Q', -1.2, -2.7, 0, -1.6], ['Z']],
        highlight: ellipse(-1, -0.6, 0.6, 0.7),
        stem: [['M', 0, -1.6], ['L', 0.4, -3]],
      };
    default:
      return { body: ellipse(0, 0, 2.5, 2.5), highlight: ellipse(-0.9, -0.9, 0.7, 0.6), stem: [] };
  }
}

// Where the fruits hang in the crown of a tree at design scale.
const FRUIT_SPOTS: readonly (readonly [number, number])[] = [[20, 22], [29, 14.5], [39, 15], [45, 25], [25, 31], [35, 25], [42, 34], [31, 37.5], [17, 32]];

/** A round-crowned fruit tree at design scale, placed at (x, y) and scaled by s. */
function fruitTreeFigure(ink: string, fruit: TreeFruit, x: number, y: number, s: number, fruitScale: number, ground: boolean): SymbolShape[] {
  const w = (width: number) => Math.max(0.6, r2(width * s));
  const parts = fruitParts(fruit), look = FRUIT_LOOKS[fruit], k = s * fruitScale;
  const each = (path: readonly PathCommand[]) => FRUIT_SPOTS.flatMap(([fx, fy]) => at(path, x + fx * s, y + fy * s, k));
  const shapes: SymbolShape[] = [
    { path: at([['M', 28.5, 40], ['L', 27, 58], ['L', 37, 58], ['L', 35.5, 40], ['Z']], x, y, s), fill: TRUNK, stroke: ink, width: w(1.5) },
    {
      path: at([['M', 13, 27], ['Q', 10, 13, 22, 8], ['Q', 32, 2, 42, 8], ['Q', 55, 13, 51, 28], ['Q', 49, 41, 38, 42], ['Q', 32, 46, 26, 42], ['Q', 14, 41, 13, 27], ['Z']], x, y, s),
      fill: FOLIAGE, stroke: ink, width: w(2),
    },
    { path: at([['M', 18, 36], ['Q', 25, 41, 32, 38], ['Q', 40, 41, 46, 35], ['M', 30, 41], ['L', 31, 46], ['M', 34, 41], ['L', 33.5, 45]], x, y, s), fill: null, stroke: ink, width: w(1.2) },
  ];
  if (ground) shapes.push({ path: at([['M', 14, 58], ['L', 50, 58]], x, y, s), fill: null, stroke: ink, width: w(1.5) });
  if (parts.stem.length) shapes.push({ path: each(parts.stem), fill: null, stroke: ink, width: w(0.8) });
  shapes.push({ path: each(parts.body), fill: look.fill, stroke: ink, width: w(0.7) });
  shapes.push({ path: each(parts.highlight), fill: look.highlight, stroke: null });
  return shapes;
}

function fruitTree(ink: string, fruit: TreeFruit): SymbolArt {
  return fruitTreeFigure(ink, fruit, 0, 0, 1, 1.15, true);
}

function orchard(ink: string, fruit: TreeFruit): SymbolArt {
  return [
    // Only the front tree stands on a drawn ground line, so the back trees' feet stay uncluttered.
    ...fruitTreeFigure(ink, fruit, -2, 6, 0.56, 1.3, false),
    ...fruitTreeFigure(ink, fruit, 30, 4, 0.56, 1.3, false),
    ...fruitTreeFigure(ink, fruit, 13, 24, 0.6, 1.25, true),
  ];
}

/** One fruit filling a 16 x 16 box, for the Fruit row's swatches. */
export function fruitSwatchArt(ink: string, fruit: TreeFruit): SymbolArt {
  const parts = fruitParts(fruit), look = FRUIT_LOOKS[fruit];
  const shapes: SymbolShape[] = [];
  if (parts.stem.length) shapes.push({ path: at(parts.stem, 8, 8.6, 2.1), fill: null, stroke: ink, width: 1.1 });
  shapes.push({ path: at(parts.body, 8, 8.6, 2.1), fill: look.fill, stroke: ink, width: 0.9 });
  shapes.push({ path: at(parts.highlight, 8, 8.6, 2.1), fill: look.highlight, stroke: null });
  return shapes;
}

/** Artwork for the fruit tree kinds: the apple tree, every fruit registered. */
export function createFruitTreeArt(ink: string): Readonly<Record<(typeof FRUIT_TREE_KIND_IDS)[number], SymbolArt>> {
  const variants = (draw: (ink: string, fruit: TreeFruit) => SymbolArt) =>
    registerFruitArt(Object.fromEntries(TREE_FRUITS.map((fruit) => [fruit, draw(ink, fruit)])) as Record<TreeFruit, SymbolArt>);
  return { 'fruit-tree': variants(fruitTree), 'fruit-trees': variants(orchard) };
}
