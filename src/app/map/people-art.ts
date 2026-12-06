import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';
import { PEOPLE_KIND_IDS } from './symbol-categories';
import { SKIN_PLACEHOLDER } from './person-skin';

/**
 * People artwork (People category): full-body standing figures in three-quarter view facing right, and a
 * wooden siege engine, in the illustrated ink-outline style of the creature symbols and about the height
 * of the deer. Skin (faces, necks, hands, bare arms and legs) is painted in SKIN_PLACEHOLDER, which drawing
 * replaces with the item's skin tone (person-skin.ts). The ink colour is passed in, so this module needs no
 * runtime import of symbol-art.ts. Authored for this app; not traced from any third-party asset.
 */

export type PeopleKind = (typeof PEOPLE_KIND_IDS)[number];

export const PEOPLE_LABELS: Readonly<Record<PeopleKind, string>> = {
  'person-farmer-man': 'Farmer (man)',
  'person-farmer-woman': 'Farmer (woman)',
  'person-farmer-child': 'Farmer (child)',
  'person-warrior-man': 'Warrior (man)',
  'person-warrior-woman': 'Warrior (woman)',
  'person-shield-warrior-man': 'Shield warrior (man)',
  'person-shield-warrior-woman': 'Shield warrior (woman)',
  'person-archer-man': 'Bowman',
  'person-archer-woman': 'Bowwoman',
  'person-lord': 'Lord',
  'person-lady': 'Lady',
  'siege-engine': 'Siege engine',
};

export type Pt = readonly [number, number];

export const r2 = (n: number): number => Math.round(n * 100) / 100;
export const M = (x: number, y: number): PathCommand => ['M', r2(x), r2(y)];
export const L = (x: number, y: number): PathCommand => ['L', r2(x), r2(y)];
export const Q = (cx: number, cy: number, x: number, y: number): PathCommand => ['Q', r2(cx), r2(cy), r2(x), r2(y)];
export const C = (x1: number, y1: number, x2: number, y2: number, x: number, y: number): PathCommand =>
  ['C', r2(x1), r2(y1), r2(x2), r2(y2), r2(x), r2(y)];
export const Z: PathCommand = ['Z'];

export function shape(path: PathCommand[], fill: string | null, stroke: string | null, width?: number): SymbolShape {
  return width === undefined ? { path, fill, stroke } : { path, fill, stroke, width };
}

export function ellipse(cx: number, cy: number, rx: number, ry = rx): PathCommand[] {
  const k = 0.5523;
  return [
    M(cx - rx, cy), C(cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry), C(cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy),
    C(cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry), C(cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy), Z,
  ];
}

export function polygon(points: readonly Pt[]): PathCommand[] {
  return [...points.map(([x, y], i) => (i === 0 ? M(x, y) : L(x, y))), Z];
}

/** A straight rod of the given width from one point to another, as a closed outline. */
export function rod(x1: number, y1: number, x2: number, y2: number, width: number): PathCommand[] {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const nx = (-(y2 - y1) / length) * (width / 2), ny = ((x2 - x1) / length) * (width / 2);
  return polygon([[x1 + nx, y1 + ny], [x2 + nx, y2 + ny], [x2 - nx, y2 - ny], [x1 - nx, y1 - ny]]);
}

/** Moves and scales a path drawn around the standard adult figure (head top at 31, 8). */
export function place(path: readonly PathCommand[], dx: number, dy: number, s = 1, ox = 31, oy = 8): PathCommand[] {
  const x = (value: number) => r2(ox + dx + (value - ox) * s);
  const y = (value: number) => r2(oy + dy + (value - oy) * s);
  return path.map((command): PathCommand => {
    switch (command[0]) {
      case 'M': return ['M', x(command[1]), y(command[2])];
      case 'L': return ['L', x(command[1]), y(command[2])];
      case 'Q': return ['Q', x(command[1]), y(command[2]), x(command[3]), y(command[4])];
      case 'C': return ['C', x(command[1]), y(command[2]), x(command[3]), y(command[4]), x(command[5]), y(command[6])];
      default: return command;
    }
  });
}

const SKIN = SKIN_PLACEHOLDER;
export const LINEN = '#e9dcc0';
export const CREAM = '#f2e9d4';
export const TAN = '#b48a52';
export const TAN_SHADE = '#8f6a3c';
export const LEATHER = '#6b4a2b';
export const LEATHER_DARK = '#4a3424';
export const BOOT = '#3d2c20';
export const STRAW = '#dcbb63';
export const STRAW_SHADE = '#b8953f';
export const GRAIN = '#e0b54a';
export const WICKER = '#b4874e';
export const WOOD = '#a6774a';
export const WOOD_DARK = '#7a5232';
export const STEEL = '#c3c4c0';
export const STEEL_SHADE = '#8d8f8d';
export const MAIL = '#9c9d9a';
export const RED = '#a8432f';
export const RED_DARK = '#7d2f24';
export const BLUE = '#4a6a9a';
export const BLUE_DARK = '#33496c';
export const GREEN = '#5f7f3e';
export const GREEN_DARK = '#435c2b';
export const GOLD = '#e0b13c';
export const GOLD_SHADE = '#b8862a';
export const CRIMSON = '#8f2b3a';
export const CRIMSON_DARK = '#651e2a';
export const PLUM = '#6f4a8a';
export const SLATE = '#6f7f8f';
export const HAIR_BROWN = '#5c3a22';
export const HAIR_DARK = '#2f221a';
export const HAIR_BLONDE = '#d0a24e';
export const HAIR_AUBURN = '#9a4a28';
export const HAIR_GREY = '#9a948a';
export const STONE = '#9a958c';

/** The head in three-quarter view facing right: top at (31, 8), chin near y = 17.6. */
const HEAD: PathCommand[] = [
  M(31, 8), C(33.9, 8, 35.5, 9.8, 35.5, 11.7), L(36.7, 13.7), L(35.4, 14.1), Q(35.6, 15.8, 34.4, 16.9),
  Q(32.6, 18, 30.5, 17.6), Q(26.8, 16.9, 26.6, 12.6), Q(26.6, 8.1, 31, 8), Z,
];

interface HeadOptions {
  readonly dx?: number;
  readonly dy?: number;
  readonly s?: number;
  /** Shapes between the head and its eye (hair, beard). */
  readonly over?: readonly PathCommand[][];
  readonly hair?: string;
}

/** Neck, head, ear and eye; `over` shapes (hair, beard) are painted in `hair` above the face. */
function head(ink: string, { dx = 0, dy = 0, s = 1, over = [], hair = HAIR_BROWN }: HeadOptions = {}): SymbolShape[] {
  const at = (path: PathCommand[]) => place(path, dx, dy, s);
  return [
    shape(at([M(29.2, 15), L(29.4, 20.2), Q(31.2, 21, 33.2, 20.2), L(33, 16.2), Z]), SKIN, ink, 1),
    shape(at(HEAD), SKIN, ink, 1.2),
    shape(at([M(29.9, 12.3), Q(28.5, 12.1, 28.6, 13.5), Q(28.7, 14.9, 29.9, 14.8)]), SKIN, ink, 0.7),
    ...over.map((path) => shape(at(path), hair, ink, 0.9)),
    shape(at(ellipse(33.8, 12.4, 0.7, 0.8)), ink, null),
    shape(at([M(33, 11.1), Q(33.9, 10.6, 34.7, 11.1)]), null, ink, 0.6),
  ];
}

export function hand(ink: string, x: number, y: number, r = 1.75, color: string = SKIN): SymbolShape {
  return shape(ellipse(x, y, r, r * 1.08), color, ink, 0.9);
}

const SHORT_HAIR: PathCommand[] = [M(26.7, 14), Q(25.8, 8.4, 30.8, 7.8), Q(34.8, 7.8, 35.6, 10.8), Q(33, 9.6, 30.6, 10.6), Q(29.6, 12.4, 28.6, 15.2), Z];
const SHORT_BEARD: PathCommand[] = [M(29.6, 14.4), Q(29.8, 17.6, 32, 18.4), Q(34.8, 18.6, 35.3, 15.4), Q(33.6, 16.4, 32.2, 15.7), Q(30.8, 15.2, 29.6, 14.4), Z];
const FULL_BEARD: PathCommand[] = [M(29.4, 14), Q(29.2, 19.4, 32.4, 20.2), Q(35.6, 20, 35.4, 15.2), Q(33.6, 16.4, 32.2, 15.6), Q(30.6, 15, 29.4, 14), Z];

/** Two legs from the hem down to boots planted on the ground (y = 57). */
export function legs(ink: string, hose: string, boot: string, top: number, spread = 0): SymbolShape[] {
  return [
    shape([M(27 - spread, top), L(30.2 - spread * 0.4, top), L(29.8 - spread * 0.6, 52.5), L(26.8 - spread, 52.5), Z], hose, ink, 1.1),
    shape([M(26.6 - spread, 52), L(30 - spread * 0.6, 52), L(30.2 - spread * 0.6, 57), L(24.6 - spread, 57), Q(24.4 - spread, 54.6, 26.6 - spread, 54.2), Z], boot, ink, 1),
    shape([M(31.6 + spread * 0.4, top), L(34.8 + spread, top), L(35.4 + spread, 52.5), L(32.2 + spread * 0.6, 52.5), Z], hose, ink, 1.1),
    shape([M(32 + spread * 0.6, 52), L(35.4 + spread, 52), Q(35.6 + spread, 54.2, 37.6 + spread, 54.6), Q(38.8 + spread, 55.6, 38.4 + spread, 57), L(32 + spread * 0.6, 57), Z], boot, ink, 1),
  ];
}

/** A belted knee-length tunic over the shoulders (y = 20.5 to its hem). */
export function tunic(ink: string, fill: string, hem = 45, flare = 1.6, belt: string | null = LEATHER_DARK): SymbolShape[] {
  return [
    shape([
      M(26, 20.5), Q(31.2, 18.8, 36.4, 20.5), Q(38.6, 21.4, 38.4, 24.6), L(37.6, 33), L(38 + flare, hem),
      Q(31.4, hem + 1.6, 24.4 - flare, hem), L(25, 33), L(24.2, 24.6), Q(24.2, 21.4, 26, 20.5), Z,
    ], fill, ink, 1.3),
    shape([M(29.4, 20), Q(31.2, 22.6, 33.2, 20)], null, ink, 0.8),
    ...(belt ? [shape([M(24.95, 32.3), Q(31.3, 33.5, 37.62, 32.3), L(37.76, 34.4), Q(31.3, 35.6, 24.82, 34.4), Z], belt, ink, 0.9)] : []),
  ];
}

/** The back (far) arm hanging at the left side, ending in a hand. */
export function backArm(ink: string, sleeve: string, handY = 37.6, handColor: string = SKIN): SymbolShape[] {
  return [
    shape([M(26.6, 21.2), Q(23.6, 21.4, 23.2, 25), L(22.8, handY - 2), L(25.6, handY - 1.6), L(26.2, 26), Z], sleeve, ink, 1.1),
    hand(ink, 24.2, handY, 1.75, handColor),
  ];
}

// A sword in the front hand, raised forward at the ready.
export const sword = (ink: string, hx: number, hy: number): SymbolShape[] => [
  shape([M(hx + 0.6, hy - 1.6), L(hx + 9.6, hy - 19.4), L(hx + 10.4, hy - 21.8), L(hx + 10.2, hy - 19), L(hx + 2.4, hy - 0.8), Z], '#e4e4dc', ink, 1),
  shape([M(hx + 1.6, hy - 2.4), L(hx + 9.6, hy - 18.6)], null, STEEL_SHADE, 0.6),
  shape(rod(hx - 2.2, hy - 3.2, hx + 4.4, hy + 0.2, 1.4), GOLD_SHADE, ink, 0.9),
  shape(rod(hx + 1, hy - 1, hx - 1.4, hy + 3.6, 1.3), LEATHER_DARK, ink, 0.8),
  shape(ellipse(hx - 1.8, hy + 4.2, 1, 1), GOLD_SHADE, ink, 0.8),
];

export const braid = (ink: string, color: string, x = 26.8, y = 14.4, length = 16): SymbolShape[] => {
  const path: PathCommand[] = [];
  for (let i = 0; i < 4; i++) path.push(...ellipse(x - 0.5 - i * 0.25, y + 2 + i * (length / 4.4), 1.5 - i * 0.12, length / 7.2));
  return [
    shape(path, color, ink, 0.8),
    shape(ellipse(x - 1.6, y + length + 0.6, 0.9, 1.3), color, ink, 0.7),
    shape(rod(x - 1.6, y + length - 1.4, x - 1.6, y + length - 0.2, 1.8), RED_DARK, ink, 0.6),
  ];
};

// A spear held upright in the front hand, beside the shield.
export const spear = (ink: string, x: number): SymbolShape[] => [
  shape(rod(x, 57, x, 9, 1.5), WOOD, ink, 0.9),
  shape([M(x, 1.6), Q(x + 2.2, 5, x + 1.3, 9.4), L(x - 1.3, 9.4), Q(x - 2.2, 5, x, 1.6), Z], '#e4e4dc', ink, 1),
  shape([M(x, 3.4), L(x, 8.8)], null, STEEL_SHADE, 0.6),
  shape(rod(x, 9.2, x, 11, 2.2), LEATHER_DARK, ink, 0.7),
];

export const roundShield = (ink: string): SymbolShape[] => [
  shape(ellipse(31.6, 35.4, 11.2, 11.6), STEEL_SHADE, ink, 1.4),
  shape(ellipse(31.6, 35.4, 9.6, 10), CREAM, ink, 0.8),
  shape([M(31.6, 35.4), L(31.6, 25.4), C(36.9, 25.4, 41.2, 29.9, 41.2, 35.4), Z, M(31.6, 35.4), L(31.6, 45.4), C(26.3, 45.4, 22, 40.9, 22, 35.4), Z], RED, null),
  shape([M(31.6, 25.4), L(31.6, 45.4), M(22, 35.4), L(41.2, 35.4)], null, ink, 0.8),
  shape(ellipse(31.6, 35.4, 2.8, 2.9), STEEL, ink, 1),
  shape([M(30.4, 34.4), Q(30.8, 33.6, 31.6, 33.4)], null, '#ffffff', 0.7),
  shape([M(25.4, 27.6), Q(23.2, 30.6, 22.8, 33.6)], null, '#f2f2ec', 0.8),
];

export const kiteShield = (ink: string): SymbolShape[] => [
  shape([M(22.4, 26.4), Q(31.2, 22.6, 40.4, 26.4), Q(40.8, 42, 31.4, 51.6), Q(22, 42, 22.4, 26.4), Z], BLUE, ink, 1.4),
  shape([M(23.9, 27.6), Q(31.2, 24.4, 38.9, 27.6), Q(39.2, 41, 31.4, 49.4), Q(23.6, 41, 23.9, 27.6), Z], null, GOLD, 0.9),
  shape([M(30.3, 25.2), L(32.5, 25.2), L(32.5, 49.6), Q(31.4, 50.8, 30.3, 49.6), Z, M(23.8, 33.2), Q(31.4, 32, 39, 33.2), L(38.9, 35.4), Q(31.4, 34.2, 23.9, 35.4), Z], GOLD, ink, 0.8),
  shape([M(25.2, 29), Q(24.8, 36, 27, 41.6)], null, '#8fa8cc', 0.9),
];

// A longbow held upright at arm's length, its string towards the archer.
export const longbow = (ink: string): SymbolShape[] => [
  shape([M(44.4, 7.4), L(44.4, 54.6)], null, CREAM, 0.6),
  shape([M(44.4, 7.4), Q(51.6, 19, 51.4, 31), Q(51.6, 43, 44.4, 54.6)], null, ink, 2.6),
  shape([M(44.4, 7.4), Q(51.6, 19, 51.4, 31), Q(51.6, 43, 44.4, 54.6)], null, WOOD, 1.2),
  shape(rod(51.4, 29, 51.4, 33, 2.2), LEATHER_DARK, ink, 0.7),
];

export const quiver = (ink: string, strap: string): SymbolShape[] => [
  shape([M(22.2, 14.4), L(24.4, 13.4), L(25.8, 16.4), L(23.6, 17.4), Z, M(24.8, 13.2), L(27, 12.6), L(27.8, 15.8), L(25.6, 16.4), Z], CREAM, ink, 0.8),
  shape([M(22.4, 15.6), L(26.8, 14.2), L(29.4, 34.6), L(25.2, 35.6), Z], LEATHER, ink, 1.1),
  shape([M(23, 18.2), L(27.2, 17), M(24.6, 31.6), L(28.8, 30.6)], null, LEATHER_DARK, 1),
  shape([M(25.4, 20.6), L(37, 32.6)], null, strap, 1.2),
];

export function createPeopleArt(ink: string): Readonly<Record<PeopleKind, SymbolArt>> {
  const farmerMan: SymbolArt = [
    ...backArm(ink, TAN_SHADE),
    ...legs(ink, LEATHER, BOOT, 43),
    ...tunic(ink, TAN, 45),
    ...head(ink, { over: [SHORT_BEARD], hair: HAIR_BROWN }),
    // Straw hat: brim, crown and band.
    shape(ellipse(31.2, 10.2, 8.8, 2.1), STRAW, ink, 1.1),
    shape([M(26.8, 10), Q(26.8, 4.6, 31.2, 4.3), Q(35.6, 4.6, 35.6, 10), Q(31.2, 11, 26.8, 10), Z], STRAW, ink, 1.1),
    shape([M(26.85, 8.4), Q(31.2, 9.3, 35.55, 8.4), L(35.6, 10), Q(31.2, 11, 26.8, 10), Z], RED_DARK, ink, 0.7),
    shape([M(28.4, 6.4), Q(29.4, 5.4, 30.6, 5.2)], null, CREAM, 0.7),
    // Pitchfork: shaft, cross-piece and tines.
    shape(rod(41.4, 57, 41.4, 11.6, 1.7), WOOD, ink, 0.9),
    shape([M(37.4, 4), L(37.6, 9.6), Q(37.8, 12, 41.4, 12), Q(45, 12, 45.2, 9.6), L(45.4, 4), M(41.4, 12), L(41.4, 3.4)], null, ink, 1.5),
    shape([M(37.4, 4), L(37.6, 9.6), Q(37.8, 12, 41.4, 12), Q(45, 12, 45.2, 9.6), L(45.4, 4), M(41.4, 12), L(41.4, 3.4)], null, STEEL, 0.6),
    // Front arm gripping the shaft, sleeve rolled up.
    shape([M(35.4, 21), Q(38.6, 21, 39.2, 24.6), L(39.4, 26.4), L(36.4, 27), Z], TAN, ink, 1.1),
    shape([M(36.6, 26.6), L(39.4, 26), L(41.8, 30.4), L(39.6, 32), Z], SKIN, ink, 1),
    hand(ink, 41.3, 31.4),
    shape([M(33.6, 37), L(35.4, 42.6), M(27.6, 37.4), L(26.6, 42.4)], null, ink, 0.7),
  ];

  const farmerWoman: SymbolArt = [
    ...backArm(ink, SLATE, 36.8),
    // Long dress, apron and its tie.
    shape([
      M(27, 20.6), Q(31.2, 19.2, 35.8, 20.6), Q(37.6, 21.6, 37.2, 25), Q(36.6, 28.4, 35.8, 31), L(40.8, 54.8),
      Q(31.5, 57.2, 22.2, 54.8), L(27.2, 31), Q(26.2, 28.4, 25.8, 25), Q(25.4, 21.6, 27, 20.6), Z,
    ], SLATE, ink, 1.3),
    shape([M(29.4, 31.4), L(36, 31.2), L(38.8, 51.6), Q(33.4, 53.2, 27.6, 51.8), Z], CREAM, ink, 1),
    shape([M(27.2, 31), Q(31.6, 32.2, 35.8, 31), M(29.6, 31.6), L(28.2, 35.4), M(30.2, 31.7), L(30.6, 35.6)], null, ink, 0.8),
    shape([M(31.4, 37), L(32.2, 49.6), M(26, 40), L(24.6, 52)], null, ink, 0.6),
    shape([...ellipse(28.8, 56, 2.1, 1.1), ...ellipse(35.2, 56.2, 2.3, 1.1)], BOOT, ink, 0.8),
    ...head(ink, {
      hair: RED,
      over: [
        // Headscarf over the hair, knotted at the nape, with a lock of hair at the brow.
        [M(26.2, 14), Q(25.6, 7.4, 31, 7.2), Q(35.6, 7.4, 36, 11.2), Q(33, 9.9, 30.8, 10.9), Q(29.4, 13.6, 29.8, 16.8), Q(27.2, 16.6, 26.2, 14), Z],
        [M(27, 15), Q(25.2, 17.4, 23.4, 20.6), L(25.6, 20.4), Q(26.4, 18.4, 27.8, 16.8), Z],
        [M(27.4, 15.6), Q(26.6, 18.6, 26.6, 21.6), L(28.4, 20.8), Q(28.2, 18.4, 28.6, 16.4), Z],
        ellipse(27.4, 15.6, 1.4, 1.2),
      ],
    }),
    shape([...ellipse(28.6, 9.4, 0.5), ...ellipse(31.6, 8.6, 0.5), ...ellipse(27.4, 12.4, 0.5), ...ellipse(34.4, 9.6, 0.45), ...ellipse(24.8, 19.4, 0.4)], CREAM, null),
    shape([M(31, 10.9), Q(33.2, 10.1, 35.8, 11.3), Q(33.6, 11.1, 31.4, 12), Z], HAIR_BROWN, ink, 0.6),
    // Basket of grain on the hip.
    shape([M(37.2, 29.6), Q(38.4, 24.2, 39.6, 29.4), M(40.4, 29.2), Q(41.2, 23, 42.6, 29), M(43.2, 29.4), Q(45, 24.6, 45.6, 29.8)], null, ink, 1.3),
    shape([
      ...ellipse(38.4, 26.4, 1, 2), ...ellipse(41.4, 25, 1.05, 2.2), ...ellipse(44.6, 26.4, 1, 2),
    ], GRAIN, ink, 0.7),
    shape([M(35.8, 30.4), L(47.2, 30.4), Q(46.8, 38.6, 41.6, 39), Q(36.4, 38.6, 35.8, 30.4), Z], WICKER, ink, 1.1),
    shape([M(37, 33.4), Q(41.6, 34.6, 46.2, 33.4), M(37.8, 36.2), Q(41.6, 37.2, 45.4, 36.2), M(39.4, 30.6), L(39.8, 38.4), M(43.6, 30.6), L(43.2, 38.4)], null, LEATHER, 0.7),
    shape(ellipse(41.5, 30.4, 5.7, 1.3), GRAIN, ink, 0.9),
    // Front arm curled round the basket.
    shape([M(35.2, 21), Q(38.2, 21.2, 38.4, 25), L(38.2, 29.6), L(35.6, 30), L(35.4, 26), Z], SLATE, ink, 1.1),
    hand(ink, 37, 31),
  ];

  const child = { dx: 0.6, dy: 16.6, s: 0.86 };
  const at = (path: PathCommand[]) => place(path, child.dx, child.dy, child.s);
  const farmerChild: SymbolArt = [
    shape(at([M(26.6, 21.6), Q(23.8, 22, 23.6, 25.4), L(23.6, 33.6), L(26.2, 33.8), L(26.6, 26), Z]), LINEN, ink, 1),
    hand(ink, 25.3, 46.2, 1.45),
    // Bare legs and shoes.
    shape([M(28.4, 46), L(30.4, 46), L(30.2, 54.4), L(28.2, 54.4), Z, M(32.6, 46), L(34.6, 46), L(35, 54.4), L(33, 54.4), Z], SKIN, ink, 0.9),
    shape([M(27.8, 54), L(30.6, 54), L(30.6, 57), L(26.2, 57), Q(26, 55, 27.8, 54), Z, M(32.8, 54), L(35.4, 54), Q(37.6, 54.6, 37.8, 57), L(32.8, 57), Z], LEATHER_DARK, ink, 0.9),
    shape([
      M(28, 34), Q(31.6, 32.6, 35.2, 34), Q(37, 34.8, 36.8, 37.6), L(36.6, 40.6), L(37.8, 47.2),
      Q(31.6, 48.6, 25.4, 47.2), L(26.4, 40.6), L(26.2, 37.6), Q(26.2, 34.8, 28, 34), Z,
    ], LINEN, ink, 1.2),
    shape([M(26.3, 41.2), Q(31.6, 42.2, 36.7, 41.2)], null, LEATHER, 1.1),
    shape([M(30.2, 33.8), Q(31.6, 35.6, 33.2, 33.8)], null, ink, 0.7),
    ...head(ink, {
      ...child,
      hair: HAIR_BLONDE,
      // A bowl cut.
      over: [[M(26.5, 15.2), Q(25.4, 7.8, 31, 7.4), Q(35.8, 7.6, 36, 11.4), Q(33, 11.2, 31.4, 11.2), Q(29.8, 12, 29.4, 14.8), Q(28, 15.8, 26.5, 15.2), Z]],
    }),
    // A sheaf of wheat held up in the front arm.
    shape([M(37.2, 51), L(40.6, 33.4), M(38.6, 51.2), L(41, 33.6), M(40.2, 51), L(41.6, 33.6), M(41.6, 50.6), L(42.2, 33.8)], null, ink, 1.6),
    shape([M(37.2, 51), L(40.6, 33.4), M(38.6, 51.2), L(41, 33.6), M(40.2, 51), L(41.6, 33.6), M(41.6, 50.6), L(42.2, 33.8)], null, STRAW_SHADE, 0.7),
    shape([
      ...ellipse(39.4, 31.6, 1, 2.3), ...ellipse(41.6, 30.4, 1, 2.4), ...ellipse(43.8, 31.6, 1, 2.3), ...ellipse(40.4, 34.4, 0.9, 2), ...ellipse(43, 34.2, 0.9, 2),
    ], GRAIN, ink, 0.7),
    shape([M(38.4, 43.4), Q(40.4, 44.6, 42.6, 43.6), L(42.4, 45.6), Q(40.2, 46.6, 38, 45.4), Z], RED, ink, 0.8),
    shape([M(34.6, 34.6), Q(37.2, 35, 37.6, 37.8), L(39.4, 42.4), L(37.4, 43.6), L(35.4, 39), Z], LINEN, ink, 1),
    hand(ink, 39.4, 44.2, 1.45),
  ];


  const nasalHelm: PathCommand[][] = [
    [M(26.2, 12.2), Q(26.2, 5.6, 31.1, 3.6), Q(35.8, 5.6, 35.9, 12), Q(31.2, 10.6, 26.2, 12.2), Z],
  ];

  const warriorMan: SymbolArt = [
    ...backArm(ink, MAIL, 37),
    ...legs(ink, LEATHER, BOOT, 44, 1.6),
    // Mail shirt under a red surcoat.
    shape([M(24.2, 24), L(38.4, 24), L(39.6, 46.6), Q(31.4, 48, 23.2, 46.6), Z], MAIL, ink, 1.1),
    shape([M(25.4, 46.2), L(25.8, 44.6), M(28.6, 46.8), L(28.8, 45.2), M(31.8, 47), L(31.8, 45.4), M(35, 46.8), L(34.8, 45.2), M(38, 46.4), L(37.6, 44.8)], null, ink, 0.6),
    ...tunic(ink, RED, 44.4, 0.8),
    shape([M(31.3, 24.4), L(31.3, 31), M(28.6, 27.2), L(34, 27.2)], null, GOLD, 1.2),
    ...head(ink, { over: [SHORT_BEARD], hair: HAIR_DARK }),
    shape(nasalHelm[0], STEEL, ink, 1.1),
    shape([M(26.2, 12.2), Q(31.2, 10.6, 35.9, 12), L(35.9, 10.6), Q(31.2, 9.2, 26.4, 10.8), Z], STEEL_SHADE, ink, 0.8),
    shape([M(35.1, 11.6), L(36.5, 11.6), L(36.6, 15), L(35.6, 15.2), Z], STEEL_SHADE, ink, 0.7),
    shape([M(28.2, 8.8), Q(29.4, 6.2, 31, 5)], null, '#f2f2ec', 0.8),
    // Front arm raised with the sword.
    shape([M(35.2, 21), Q(38.8, 21, 39.4, 24.6), L(40.8, 28.2), L(38.2, 29.8), L(36.2, 26.6), Z], MAIL, ink, 1.1),
    ...sword(ink, 41.4, 29),
    hand(ink, 40.4, 29.2),
  ];


  const warriorWoman: SymbolArt = [
    ...braid(ink, HAIR_BLONDE, 27.2, 13.8, 17),
    ...backArm(ink, MAIL, 36.6),
    ...legs(ink, LEATHER, BOOT, 43, 1.4),
    // Leather skirt of strips over a red tunic, and a fitted breastplate.
    shape([M(25, 32), Q(31.3, 33.4, 37.6, 32), L(39.6, 44.6), Q(31.4, 46.2, 23.2, 44.6), Z], RED, ink, 1.1),
    shape([M(25.4, 33.2), L(24.2, 44.6), L(27.6, 45.2), L(28.2, 33.6), Z, M(30.2, 33.8), L(29.8, 45.6), L(33.2, 45.6), L(33, 33.8), Z, M(35, 33.6), L(35.8, 45.2), L(39, 44.6), L(37.4, 33.2), Z], LEATHER, ink, 0.8),
    shape([
      M(26.6, 20.6), Q(31.2, 19.6, 36, 20.6), Q(38.2, 21.6, 37.8, 25.2), Q(37.6, 28.4, 36.6, 30.4), L(37.2, 33.4),
      Q(31.2, 34.8, 25.4, 33.4), L(26, 30.4), Q(25, 28, 24.8, 25), Q(24.8, 21.6, 26.6, 20.6), Z,
    ], STEEL, ink, 1.3),
    shape([M(30.2, 24.2), Q(32.4, 27.8, 35.4, 25.4), M(31, 30), Q(32.6, 31, 35.6, 30.2)], null, STEEL_SHADE, 0.9),
    shape([M(27.4, 23.4), Q(27.6, 27.6, 29.2, 30.6)], null, '#f2f2ec', 0.8),
    shape([M(25.3, 32.4), Q(31.2, 33.8, 37, 32.4), L(37.2, 34.2), Q(31.2, 35.6, 25.1, 34.2), Z], LEATHER_DARK, ink, 0.8),
    ...head(ink, {
      hair: HAIR_BLONDE,
      over: [[M(31.2, 10.9), Q(33.6, 10.4, 35.8, 11.6), Q(33.4, 11.6, 31.4, 12.6), Z]],
    }),
    // Open steel cap.
    shape([M(26.2, 12), Q(26, 6.2, 31, 5.2), Q(35.6, 5.6, 35.8, 11.2), Q(31.2, 9.8, 26.2, 12), Z], STEEL, ink, 1.1),
    shape([M(26.2, 12), Q(31.2, 9.8, 35.8, 11.2), L(35.8, 9.8), Q(31.2, 8.4, 26.4, 10.6), Z], GOLD_SHADE, ink, 0.8),
    shape([M(28.2, 8.4), Q(29.4, 6.8, 31, 6.4)], null, '#f2f2ec', 0.8),
    shape([M(34.6, 15.6), Q(35.2, 15.9, 35.6, 15.5)], null, RED, 0.7),
    // Front arm raised with the sword.
    shape([M(35.2, 21), Q(38.6, 21, 39.2, 24.6), L(40.6, 28.2), L(38.2, 29.6), L(36.2, 26.6), Z], MAIL, ink, 1.1),
    ...sword(ink, 41.2, 29),
    hand(ink, 40.2, 29.2),
  ];



  const roundHelm: SymbolShape[] = [
    shape([M(26.2, 12.4), Q(25.8, 4.4, 31.1, 4.2), Q(36.2, 4.4, 35.9, 12), Q(31.2, 10.6, 26.2, 12.4), Z], STEEL, ink, 1.1),
    shape([M(31.1, 4.2), L(31, 11)], null, STEEL_SHADE, 0.9),
    shape([M(26.2, 12.4), Q(31.2, 10.6, 35.9, 12), L(35.9, 10.6), Q(31.2, 9.2, 26.4, 11), Z], STEEL_SHADE, ink, 0.8),
    shape([M(35.1, 11.6), L(36.5, 11.6), L(36.6, 15), L(35.6, 15.2), Z], STEEL_SHADE, ink, 0.7),
    shape([M(28, 8.6), Q(28.8, 6.4, 30.2, 5.6)], null, '#f2f2ec', 0.8),
  ];

  const shieldWarriorMan: SymbolArt = [
    ...legs(ink, LEATHER, BOOT, 44, 1.4),
    shape([M(24.2, 30), L(38.4, 30), L(39.6, 46.6), Q(31.4, 48, 23.2, 46.6), Z], MAIL, ink, 1.1),
    ...tunic(ink, BLUE, 44.6, 0.8, null),
    shape([M(26, 20.6), Q(31.2, 18.8, 36.4, 20.6), L(36.6, 24), Q(31.2, 22.6, 25.8, 24), Z], MAIL, ink, 0.9),
    ...head(ink, { over: [FULL_BEARD], hair: HAIR_AUBURN }),
    ...roundHelm,
    ...spear(ink, 44.2),
    shape([M(36.4, 21.2), Q(39.6, 21.6, 40.4, 25.6), L(43.6, 28.8), L(41.8, 31.2), L(38, 28.4), Z], BLUE, ink, 1.1),
    hand(ink, 44, 30.2),
    ...roundShield(ink),
  ];


  const shieldWarriorWoman: SymbolArt = [
    // A long braid swinging out behind the shield.
    shape([
      M(27.2, 12.6), Q(23.6, 15, 22.4, 19.4), Q(21.6, 23, 20.8, 26.4), L(22.4, 26.8), Q(23.4, 23.4, 24.2, 20.2), Q(25.2, 16.6, 28, 14.6), Z,
    ], HAIR_AUBURN, ink, 0.9),
    shape([M(25.8, 14.4), L(24.6, 16.8), M(24, 17.4), L(23.2, 20), M(22.8, 20.8), L(22.2, 23.4)], null, '#6e3219', 0.8),
    shape(rod(20.6, 27.6, 22.8, 28.2, 1.8), RED_DARK, ink, 0.6),
    shape([M(20.8, 28.4), Q(20.4, 30.4, 21, 31.6), L(22, 31.6), Q(22.2, 30.2, 22.4, 28.8), Z], HAIR_AUBURN, ink, 0.7),
    ...legs(ink, LEATHER, BOOT, 44, 1.2),
    shape([M(24.4, 30), L(38.2, 30), L(39.4, 46.4), Q(31.4, 47.8, 23.4, 46.4), Z], RED, ink, 1.1),
    shape([
      M(26.6, 20.6), Q(31.2, 19.6, 36, 20.6), Q(38.2, 21.6, 37.8, 25.2), Q(37.6, 28.4, 36.6, 30.4), L(37.2, 33.4),
      Q(31.2, 34.8, 25.4, 33.4), L(26, 30.4), Q(25, 28, 24.8, 25), Q(24.8, 21.6, 26.6, 20.6), Z,
    ], STEEL, ink, 1.3),
    ...head(ink, {
      hair: HAIR_AUBURN,
      over: [[M(31.2, 10.9), Q(33.6, 10.4, 35.8, 11.6), Q(33.4, 11.6, 31.4, 12.6), Z]],
    }),
    shape([M(26.2, 12), Q(26, 6.2, 31, 5.2), Q(35.6, 5.6, 35.8, 11.2), Q(31.2, 9.8, 26.2, 12), Z], STEEL, ink, 1.1),
    shape([M(26.2, 12), Q(31.2, 9.8, 35.8, 11.2), L(35.8, 9.8), Q(31.2, 8.4, 26.4, 10.6), Z], STEEL_SHADE, ink, 0.8),
    shape([M(28.2, 8.4), Q(29.4, 6.8, 31, 6.4)], null, '#f2f2ec', 0.8),
    shape([M(34.6, 15.6), Q(35.2, 15.9, 35.6, 15.5)], null, RED, 0.7),
    ...spear(ink, 43.6),
    shape([M(36.2, 21.2), Q(39.4, 21.6, 40, 25.6), L(43, 28.8), L(41.2, 31.2), L(37.6, 28.4), Z], RED, ink, 1.1),
    hand(ink, 43.4, 30.2),
    ...kiteShield(ink),
  ];



  const hood = (color: string, shade: string): SymbolShape[] => [
    // Cowl over the shoulders, then the hood framing the face.
    shape([M(24.6, 22.6), Q(25.4, 18.4, 31, 18.6), Q(37, 18.6, 38.2, 22.8), Q(35.4, 26.8, 31.2, 26.8), Q(26.8, 26.6, 24.6, 22.6), Z], color, ink, 1.2),
    shape([
      M(25.6, 19.4), Q(24.6, 13.2, 26.6, 9.4), Q(29, 4.6, 32.6, 5.4), Q(36.8, 6.4, 37, 11.6), Q(34.6, 9.6, 31.4, 10.4),
      Q(29.6, 13, 29.8, 18), Q(28, 20.2, 25.6, 19.4), Z,
    ], color, ink, 1.1),
    shape([M(27, 9.8), Q(28.6, 7.2, 31, 6.8)], null, shade, 0.9),
    shape([M(24.2, 9.2), Q(25, 7.6, 26.6, 9.2)], color, ink, 0.9),
  ];

  const bowman: SymbolArt = [
    ...quiver(ink, LEATHER_DARK),
    ...backArm(ink, GREEN_DARK, 37.2),
    ...legs(ink, TAN_SHADE, BOOT, 43, 0.8),
    ...tunic(ink, GREEN, 45, 1.4),
    ...head(ink, { over: [SHORT_BEARD], hair: HAIR_BROWN }),
    ...hood(GREEN, '#87a35f'),
    ...longbow(ink),
    shape([M(35.2, 26.2), Q(38.6, 25, 42, 28.6), L(50.4, 29.4), L(50.2, 32.6), L(41.4, 32.2), Q(37.6, 31.6, 35.6, 30), Z], GREEN_DARK, ink, 1.1),
    hand(ink, 51.2, 31),
  ];

  const bowwoman: SymbolArt = [
    ...quiver(ink, LEATHER_DARK),
    ...backArm(ink, PLUM, 36.6),
    ...legs(ink, TAN_SHADE, BOOT, 43, 0.6),
    // A fitted knee-length tunic-dress, flared below the belt.
    shape([
      M(26.6, 20.6), Q(31.2, 19.4, 36, 20.6), Q(38, 21.6, 37.6, 25), Q(37, 28.6, 36.4, 31.6), L(40.6, 45.4),
      Q(31.4, 47.8, 22.4, 45.4), L(26.4, 31.6), Q(25.4, 28.6, 25, 25), Q(24.8, 21.6, 26.6, 20.6), Z,
    ], PLUM, ink, 1.3),
    shape([M(26.4, 31.2), Q(31.4, 32.4, 36.4, 31.2), L(36.6, 33.2), Q(31.4, 34.4, 26.2, 33.2), Z], LEATHER_DARK, ink, 0.8),
    shape([M(29, 34.6), L(27.4, 45.4), M(34, 34.6), L(35.6, 45.8)], null, ink, 0.6),
    ...head(ink, { hair: HAIR_AUBURN }),
    ...hood(GREEN, '#87a35f'),
    // Long hair falling from the hood over the front shoulder.
    shape([M(30.4, 10.6), Q(34, 9.6, 36.2, 12), Q(33, 11.4, 31.2, 13.2), Q(30.6, 18, 33.6, 22.4), Q(35.6, 26, 33.6, 29.4), Q(31.6, 26.6, 30.2, 23.4), Q(28.6, 17, 30.4, 10.6), Z], HAIR_AUBURN, ink, 0.9),
    shape([M(31.6, 16), Q(32, 21, 33.4, 26)], null, '#c46a3c', 0.7),
    shape([M(34.6, 15.6), Q(35.2, 15.9, 35.6, 15.5)], null, RED, 0.7),
    ...longbow(ink),
    shape([M(35.2, 26.2), Q(38.6, 25, 42, 28.6), L(50.4, 29.4), L(50.2, 32.6), L(41.4, 32.2), Q(37.6, 31.6, 35.6, 30), Z], PLUM, ink, 1.1),
    hand(ink, 51.2, 31),
  ];

  const crown: SymbolShape[] = [
    shape([
      M(26.4, 10.6), L(26, 4.4), L(28.4, 7.4), L(30.6, 3.2), L(32.6, 7), L(35, 4), L(35.6, 10.2), Q(31, 9.2, 26.4, 10.6), Z,
    ], GOLD, ink, 1),
    shape([M(26.4, 10.6), Q(31, 9.2, 35.6, 10.2), L(35.6, 11.6), Q(31, 10.6, 26.4, 12), Z], GOLD_SHADE, ink, 0.8),
    shape([...ellipse(30.8, 10.6, 0.8, 0.7), ...ellipse(33.8, 10.5, 0.7, 0.6)], RED, null),
    shape([...ellipse(26, 4.2, 0.7), ...ellipse(30.6, 3, 0.75), ...ellipse(35, 3.8, 0.7)], GOLD, ink, 0.6),
  ];

  const ermine = (path: PathCommand[]): SymbolShape[] => [shape(path, CREAM, ink, 1)];
  const spots = (points: readonly Pt[]): SymbolShape =>
    shape(points.flatMap(([x, y]) => [M(x, y - 0.8), L(x + 0.5, y + 0.6), L(x - 0.5, y + 0.6), Z]), ink, null);

  const lord: SymbolArt = [
    // A crimson cloak to the ground behind him.
    shape([M(25.2, 21.4), Q(19.4, 34, 15.8, 56.4), Q(31.4, 58.8, 47, 56.4), Q(43.4, 34, 37.4, 21.4), Z], CRIMSON, ink, 1.4),
    shape([M(19.8, 37), Q(18.6, 46, 18.4, 55.6), M(43.2, 37), Q(44.4, 46, 44.6, 55.6)], null, CRIMSON_DARK, 1.1),
    // Blue robe to the ankles, with a gold hem.
    shape([M(26.4, 21.4), L(36.4, 21.4), L(39.4, 55.6), Q(31.6, 57.2, 24, 55.6), Z], BLUE, ink, 1.2),
    shape([M(24.2, 53.4), Q(31.6, 55, 39.2, 53.4)], null, GOLD, 1.2),
    shape([M(25.6, 32.4), Q(31.4, 33.6, 37.4, 32.4), L(37.6, 34.4), Q(31.4, 35.6, 25.4, 34.4), Z], GOLD_SHADE, ink, 0.8),
    shape([M(31.4, 21.4), L(31.6, 54.8)], null, BLUE_DARK, 0.8),
    // Ermine edges of the cloak and the shoulder cape.
    ...ermine([M(25.2, 22), L(27.6, 22.4), Q(24.6, 38, 23.4, 56.4), L(20.8, 56.2), Q(22.4, 38, 25.2, 22), Z]),
    ...ermine([M(37.2, 22), L(35.2, 22.4), Q(38.6, 38, 39.8, 56.2), L(42.6, 56), Q(40.8, 38, 37.2, 22), Z]),
    ...ermine([M(24.4, 25.4), Q(23.6, 20, 31.2, 19.2), Q(38.8, 20, 38.2, 25.4), Q(34.8, 28.6, 31.2, 28.2), Q(27.4, 28.6, 24.4, 25.4), Z]),
    spots([[26.8, 24.4], [30, 26], [33.4, 25.8], [36.4, 24], [23.6, 34], [22.6, 44], [22, 53], [38.6, 34], [40, 44], [41.2, 53]]),
    ...backArm(ink, CRIMSON, 36.4).slice(1),
    ...head(ink, { over: [SHORT_HAIR, FULL_BEARD], hair: HAIR_GREY }),
    ...crown,
    // A sceptre in the front hand.
    shape(rod(41.4, 46, 41.4, 22.4, 1.5), GOLD, ink, 0.9),
    shape(ellipse(41.4, 20.6, 2.1), GOLD, ink, 1),
    shape([M(41.4, 16.2), L(41.4, 18.6), M(40.2, 17.2), L(42.6, 17.2)], null, ink, 1),
    shape([M(40.6, 19.8), Q(41, 19.2, 41.6, 19.2)], null, CREAM, 0.6),
    shape([M(35.6, 24), Q(38.6, 24, 39.4, 27.4), L(40.4, 31.6), L(37.8, 32.4), L(36.4, 28.6), Z], CRIMSON, ink, 1.1),
    hand(ink, 41.4, 32.4),
  ];

  const lady: SymbolArt = [
    // Long hair down the back, under a cloak.
    shape([M(27, 12), Q(24.2, 18, 24.8, 28.4), Q(26.6, 30, 29.4, 28.6), Q(28.4, 20, 29.8, 14), Z], HAIR_DARK, ink, 1),
    shape([M(25.6, 21.6), Q(21.4, 36, 19.6, 56.6), Q(31.4, 58, 43.4, 56.6), Q(41.4, 36, 37, 21.6), Z], CRIMSON, ink, 1.4),
    shape([M(22.6, 36), Q(21.4, 46, 21.2, 55.4)], null, CRIMSON_DARK, 1.1),
    // Gown with a fitted bodice and a full skirt trailing on the ground.
    shape([
      M(27.4, 21.2), Q(31.2, 20.4, 35.4, 21.2), Q(36.8, 25, 35.8, 31.2), Q(39.8, 42, 44.6, 55.6), Q(42, 57.6, 31.4, 57.4),
      Q(23.2, 57.4, 21.6, 56), Q(24.6, 42, 27, 31.2), Q(26, 25, 27.4, 21.2), Z,
    ], BLUE, ink, 1.3),
    shape([M(27, 31.2), Q(31.4, 32.4, 35.8, 31.2)], null, GOLD, 1.3),
    shape([M(31.4, 33), Q(32.6, 44, 34.6, 56.6), M(28.6, 33.4), Q(27, 44, 26.4, 56.6)], null, BLUE_DARK, 0.8),
    shape([M(27.6, 21.4), Q(31.4, 25, 35.2, 21.4)], CREAM, ink, 0.8),
    // Bell sleeves meeting at the waist, hands clasped.
    shape([M(27.6, 21.8), Q(24.6, 23.6, 25.8, 30.2), L(30.8, 33.6), L(31.6, 31.4), L(28.6, 27.6), Z], BLUE, ink, 1.1),
    shape([M(34.6, 21.6), Q(37.8, 23.4, 36.6, 29.4), L(33.2, 33.8), L(31.2, 32), L(34, 28), Z], BLUE, ink, 1.1),
    hand(ink, 31.8, 33.2, 1.6),
    ...head(ink, {
      hair: HAIR_DARK,
      over: [[M(26.6, 13.4), Q(25.6, 7.8, 31, 7.6), Q(35, 7.6, 35.8, 11), Q(33, 9.8, 31, 10.6), Q(29.6, 12, 29.4, 14.8), Q(27.6, 15.2, 26.6, 13.4), Z]],
    }),
    shape([M(34.6, 15.6), Q(35.2, 15.9, 35.6, 15.5)], null, RED, 0.7),
    // Circlet with a gem.
    shape([M(26.4, 10.4), Q(31, 8.4, 35.8, 9.8), L(35.8, 11), Q(31, 9.8, 26.6, 11.6), Z], GOLD, ink, 0.8),
    shape(ellipse(33.6, 9.6, 0.9, 1), '#3f7fb0', ink, 0.6),
    shape(ellipse(31.4, 22.6, 0.8), GOLD, ink, 0.5),
  ];

  const wheel = (cx: number, cy: number, r: number): SymbolShape[] => [
    shape(ellipse(cx, cy, r), WOOD, ink, 1.4),
    shape([M(cx - r * 0.72, cy), L(cx + r * 0.72, cy), M(cx, cy - r * 0.72), L(cx, cy + r * 0.72), M(cx - r * 0.5, cy - r * 0.5), L(cx + r * 0.5, cy + r * 0.5), M(cx - r * 0.5, cy + r * 0.5), L(cx + r * 0.5, cy - r * 0.5)], null, WOOD_DARK, 0.9),
    shape(ellipse(cx, cy, r * 0.28), STEEL_SHADE, ink, 0.8),
  ];

  const siegeEngine: SymbolArt = [
    // The far A-frame, the base frame and the wheels.
    shape([...rod(22, 47, 33.6, 21.6, 2.4), ...rod(45.4, 47, 33.6, 21.6, 2.4)], WOOD_DARK, ink, 1),
    shape(polygon([[8.6, 44.4], [56.4, 44.4], [56.4, 49], [8.6, 49]]), WOOD, ink, 1.4),
    shape([M(14, 46.7), L(51, 46.7)], null, WOOD_DARK, 0.8),
    ...wheel(15.6, 51.4, 5.4),
    ...wheel(48.6, 51.4, 5.4),
    // Throwing arm on its axle: counterweight at the short end, sling and stone at the long end.
    shape(rod(16.8, 33.4, 57.6, 7.4, 2.6), WOOD, ink, 1.1),
    shape([M(18.6, 33), L(17.8, 36.4), M(22, 31), L(23, 35)], null, ink, 1.1),
    shape(polygon([[12.4, 35.6], [26.4, 35.6], [25.4, 44], [13.4, 44]]), WOOD_DARK, ink, 1.3),
    shape([M(12.8, 38.4), L(26.1, 38.4), M(13.1, 41.4), L(25.7, 41.4), M(17.6, 35.6), L(17.8, 44), M(21.4, 35.6), L(21.2, 44)], null, STEEL_SHADE, 1),
    shape([M(57.4, 7.6), Q(60.4, 12.4, 58.6, 17.4), M(56.4, 8.4), Q(54, 13, 56, 17.6)], null, '#c9a46a', 1),
    shape(ellipse(57.4, 18.8, 3, 2.6), STONE, ink, 1.1),
    // The near A-frame and axle.
    shape([...rod(24, 47.4, 32.2, 22.4, 2.8), ...rod(41.4, 47.4, 32.2, 22.4, 2.8)], WOOD, ink, 1.1),
    shape(rod(27.6, 36.4, 37.8, 36.4, 2), WOOD, ink, 0.9),
    shape(ellipse(32.2, 22.4, 2.2), STEEL_SHADE, ink, 1),
    shape([M(8.6, 57.4), L(56.4, 57.4)], null, ink, 1.1),
  ];

  return {
    'person-farmer-man': farmerMan,
    'person-farmer-woman': farmerWoman,
    'person-farmer-child': farmerChild,
    'person-warrior-man': warriorMan,
    'person-warrior-woman': warriorWoman,
    'person-shield-warrior-man': shieldWarriorMan,
    'person-shield-warrior-woman': shieldWarriorWoman,
    'person-archer-man': bowman,
    'person-archer-woman': bowwoman,
    'person-lord': lord,
    'person-lady': lady,
    'siege-engine': siegeEngine,
  };
}
