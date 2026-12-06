import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';
import type { ResourceKind } from './resources';

/**
 * Resource badge artwork (Resources layer): a round light token with an ink ring and a small
 * pictogram inside, centred in the 64-unit symbol design box, so the badges read as markers and not as
 * terrain symbols. The ink colour is passed in (like the settlement markers), so this module needs no
 * runtime import of symbol-art.ts. Authored for this app; not traced from any third-party asset.
 */

const CX = 32;
const CY = 32;
const TOKEN = '#f5edd8';
const TOKEN_RIM = '#d9c9a3';

const M = (x: number, y: number): PathCommand => ['M', x, y];
const L = (x: number, y: number): PathCommand => ['L', x, y];
const Q = (cx: number, cy: number, x: number, y: number): PathCommand => ['Q', cx, cy, x, y];
const C = (x1: number, y1: number, x2: number, y2: number, x: number, y: number): PathCommand => ['C', x1, y1, x2, y2, x, y];
const Z: PathCommand = ['Z'];

function shape(path: PathCommand[], fill: string | null, stroke: string | null, width?: number): SymbolShape {
  return width === undefined ? { path, fill, stroke } : { path, fill, stroke, width };
}

/** A closed circle of four cubic arcs. */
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

function ellipse(cx: number, cy: number, rx: number, ry: number): PathCommand[] {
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

function polygon(points: readonly (readonly [number, number])[]): PathCommand[] {
  return [...points.map(([x, y], i) => (i === 0 ? M(x, y) : L(x, y))), Z];
}

/** A small four-point sparkle. */
function sparkle(x: number, y: number, r: number): PathCommand[] {
  const w = r * 0.28;
  return [M(x, y - r), Q(x + w, y - w, x + r, y), Q(x + w, y + w, x, y + r), Q(x - w, y + w, x - r, y), Q(x - w, y - w, x, y - r), Z];
}

export function createResourceArt(ink: string): Readonly<Record<ResourceKind, SymbolArt>> {
  const token: SymbolShape[] = [
    shape(circle(CX, CY, 12.4), TOKEN, ink, 1.6),
    shape(circle(CX, CY, 10.9), null, TOKEN_RIM, 0.7),
  ];
  const badge = (...picture: SymbolShape[]): SymbolArt => [...token, ...picture];

  const BARK = '#7c4f28';
  const LOG_FACE = '#dcae6c';
  const LOG_RING = '#a26c36';
  const log = (x: number, y: number): SymbolShape[] => [
    shape(circle(x, y, 4.5), BARK, ink, 1),
    shape(circle(x, y, 3.2), LOG_FACE, null),
    shape(circle(x, y, 1.7), null, LOG_RING, 0.6),
    shape(circle(x, y, 0.45), LOG_RING, null),
  ];

  const STONE = '#b7b0a3';
  const STONE_TOP = '#d9d4c9';
  const STONE_CRACK = '#857d70';
  const block = (x0: number, y0: number, x1: number, y1: number): SymbolShape[] => [
    shape(polygon([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]), STONE, ink, 1),
    shape(polygon([[x0 + 0.5, y0 + 0.5], [x1 - 0.5, y0 + 0.5], [x1 - 0.5, y0 + 2], [x0 + 0.5, y0 + 2]]), STONE_TOP, null),
  ];

  const GOLD_TOP = '#f6d873';
  const GOLD_FRONT = '#d6a127';
  const bar = (x: number, y: number, w: number): SymbolShape[] => [
    shape(polygon([[x + 1.6, y], [x + w - 1.6, y], [x + w, y + 2.6], [x, y + 2.6]]), GOLD_TOP, ink, 0.9),
    shape(polygon([[x, y + 2.6], [x + w, y + 2.6], [x + w, y + 6], [x, y + 6]]), GOLD_FRONT, ink, 0.9),
  ];

  const COAL = '#323236';
  const COAL_SHINE = '#8d8d96';
  const ANVIL = '#6b7a89';
  const ANVIL_LIGHT = '#aebbc7';
  const ANVIL_DARK = '#46515c';

  const GEM = '#c4eef5';
  const GEM_SHADE = '#8cd0df';
  const GEM_LINE = '#3d7d8e';

  const WHEAT = '#dcaa3e';
  const STALK = '#b08626';
  const ear = (x0: number, y0: number, x1: number, y1: number): SymbolShape[] => {
    // A spindle from (x0, y0) (tip) to (x1, y1) (base), with chevron grain marks.
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;
    const mid = (t: number, side: number, w: number): [number, number] =>
      [x0 + dx * t + nx * side * w, y0 + dy * t + ny * side * w];
    const [lx, ly] = mid(0.5, 1, 2.6);
    const [rx, ry] = mid(0.5, -1, 2.6);
    const marks: PathCommand[] = [];
    for (const t of [0.3, 0.52, 0.74]) {
      const [ax, ay] = mid(t, 1, 1.8);
      const [bx, by] = mid(t - 0.1, 0, 0);
      const [cx, cy] = mid(t, -1, 1.8);
      marks.push(M(ax, ay), L(bx, by), L(cx, cy));
    }
    return [
      shape([M(x0, y0), Q(lx + nx * 0.6, ly + ny * 0.6, x1, y1), Q(rx - nx * 0.6, ry - ny * 0.6, x0, y0), Z], WHEAT, ink, 0.9),
      shape(marks, null, '#8a6516', 0.55),
    ];
  };

  const RICE = '#fbf8ee';
  const BOWL = '#4f7fae';
  const BOWL_BAND = '#e9eef3';

  const FISH = '#6e9cc0';
  const FISH_BELLY = '#cfe0ea';

  const SALT_TOP = '#ffffff';
  const SALT_LEFT = '#e1e5ea';
  const SALT_RIGHT = '#c3c9d1';
  const cube = (cx: number, cy: number, s: number): SymbolShape[] => {
    const h = s * 0.87;
    return [
      shape(polygon([[cx - h, cy - s / 2], [cx, cy], [cx, cy + s], [cx - h, cy + s / 2]]), SALT_LEFT, ink, 0.9),
      shape(polygon([[cx, cy], [cx + h, cy - s / 2], [cx + h, cy + s / 2], [cx, cy + s]]), SALT_RIGHT, ink, 0.9),
      shape(polygon([[cx, cy - s], [cx + h, cy - s / 2], [cx, cy], [cx - h, cy - s / 2]]), SALT_TOP, ink, 0.9),
    ];
  };

  const GRAPE = '#74398a';
  const GRAPE_SHINE = '#b98acb';
  const LEAF = '#5f8a3e';
  const STEM = '#6b4a2b';
  const grape = (x: number, y: number): SymbolShape[] => [
    shape(circle(x, y, 2.55), GRAPE, ink, 0.8),
    shape(circle(x - 0.9, y - 0.9, 0.6), GRAPE_SHINE, null),
  ];

  const HORSE = '#9b6a3f';
  const MANE = '#3f2a1c';

  const leg = (x: number, y0: number, y1: number, fill: string, hoof?: string): SymbolShape[] => [
    shape(polygon([[x, y0], [x + 1.6, y0], [x + 1.6, y1], [x, y1]]), fill, ink, 0.7),
    ...(hoof ? [shape(polygon([[x + 0.35, y1 - 1.1], [x + 1.25, y1 - 1.1], [x + 1.25, y1 - 0.35], [x + 0.35, y1 - 0.35]]), hoof, null)] : []),
  ];

  const PIG = '#f2a9b6';
  const PIG_SNOUT = '#de8497';

  const COW = '#fbf8f1';
  const COW_PATCH = '#2f2a27';
  const MUZZLE = '#efb7ae';
  const HORN = '#e6dcc4';

  const WOOL = '#fdfcf6';
  const WOOL_CURL = '#c9c2b0';
  const SHEEP_FACE = '#3b342e';
  const woolBalls: readonly (readonly [number, number, number])[] = [
    [29.2, 30.6, 3.4], [33, 28.6, 3.6], [37, 29.8, 3.4], [39.2, 33.2, 2.7], [35.2, 34.2, 3.2], [31, 34.2, 3.2], [27.6, 33.4, 2.6],
  ];

  return {
    'resource-wood': badge(...log(27.3, 35.6), ...log(36.7, 35.6), ...log(32, 27.6)),
    'resource-stone': badge(
      ...block(23.6, 33.2, 31.8, 39.6),
      ...block(32.2, 33.2, 40.4, 39.6),
      ...block(27.4, 25.4, 36.6, 32.8),
      shape([M(26.5, 35.8), L(28, 37.6), M(37.5, 35.5), L(36.4, 37.3), M(31, 28.5), L(32.6, 30.6)], null, STONE_CRACK, 0.6),
    ),
    'resource-iron': badge(
      shape([
        M(22.2, 28), Q(24, 26.6, 27, 26.6), L(41, 26.6), L(41, 30.4), Q(37.6, 30.8, 36, 32.6), L(36, 35.6),
        L(39, 36.2), L(39.6, 38.6), L(24.4, 38.6), L(25, 36.2), L(28, 35.6), L(28, 32.6),
        Q(26.4, 30.8, 23.6, 30.2), Q(22.4, 29.6, 22.2, 28), Z,
      ], ANVIL, ink, 1),
      shape(polygon([[27.4, 27.4], [40.2, 27.4], [40.2, 28.6], [27.4, 28.6]]), ANVIL_LIGHT, null),
      shape([M(23.6, 28.2), Q(25, 27.4, 27, 27.4)], null, ANVIL_LIGHT, 0.9),
      shape(polygon([[25.6, 36.6], [38.4, 36.6], [38.8, 38], [25.2, 38]]), ANVIL_DARK, null),
      shape([M(29.4, 32.4), L(29.4, 35), M(34.6, 32.4), L(34.6, 35)], null, ANVIL_DARK, 0.7),
    ),
    'resource-gold': badge(
      ...bar(22.8, 32.4, 9),
      ...bar(32.2, 32.4, 9),
      ...bar(27.5, 26.2, 9),
      shape(sparkle(38.6, 25.2, 2.8), '#fff4c2', ink, 0.6),
    ),
    'resource-coal': badge(
      shape([M(22.8, 36.6), L(23.6, 33), Q(25.6, 31.2, 28.2, 31.6), L(31.4, 33.8), Q(32.4, 37.6, 29.8, 39.4), L(25.2, 39.8), Q(23, 38.8, 22.8, 36.6), Z], COAL, ink, 0.9),
      shape([M(32.6, 35.4), Q(33, 32.2, 35.8, 31.8), L(39.4, 32.2), Q(41.6, 34.2, 41.2, 37), L(38.8, 39.6), Q(35, 40, 33.4, 38.4), Z], COAL, ink, 0.9),
      shape([M(26.8, 28.8), L(27.8, 25.4), Q(30.4, 23.6, 33.4, 24), L(36.4, 26), Q(37.4, 29.6, 35.6, 31.6), L(31.2, 32.6), Q(27.6, 31.8, 26.8, 28.8), Z], COAL, ink, 0.9),
      shape([
        M(24.8, 33.6), Q(25.8, 32.6, 27.4, 32.6), M(34.2, 33.6), Q(35.2, 32.8, 36.8, 32.9), M(28.8, 26.2), Q(30.2, 25.1, 32, 25.2),
      ], null, COAL_SHINE, 0.9),
      shape(circle(29.6, 36.6, 0.55), COAL_SHINE, null),
      shape(circle(38.6, 36.2, 0.55), COAL_SHINE, null),
      shape(circle(34, 29.4, 0.55), COAL_SHINE, null),
    ),
    'resource-diamond': badge(
      shape(polygon([[27.2, 25], [36.8, 25], [41.6, 30.2], [32, 41], [22.4, 30.2]]), GEM, ink, 1),
      shape(polygon([[34.6, 30.2], [41.6, 30.2], [32, 41]]), GEM_SHADE, null),
      shape(polygon([[36.8, 25], [41.6, 30.2], [34.6, 30.2]]), GEM_SHADE, null),
      shape([
        M(22.4, 30.2), L(41.6, 30.2), M(27.2, 25), L(29.4, 30.2), L(32, 25), L(34.6, 30.2), L(36.8, 25),
        M(29.4, 30.2), L(32, 41), L(34.6, 30.2),
      ], null, GEM_LINE, 0.65),
      shape(polygon([[27.2, 25], [36.8, 25], [41.6, 30.2], [32, 41], [22.4, 30.2]]), null, ink, 1),
      shape(sparkle(25.6, 25.2, 2.2), '#ffffff', ink, 0.5),
    ),
    'resource-wheat': badge(
      shape([M(32, 41), L(32, 30), M(31.2, 41), Q(29.4, 34, 27.2, 30.6), M(32.8, 41), Q(34.6, 34, 36.8, 30.6)], null, STALK, 1.1),
      ...ear(24.6, 23.6, 27.6, 31.6),
      ...ear(39.4, 23.6, 36.4, 31.6),
      ...ear(32, 21.4, 32, 31.8),
      shape(polygon([[29.6, 35.2], [34.4, 35.2], [34.6, 37.2], [29.4, 37.2]]), '#9a5a2a', ink, 0.8),
    ),
    'resource-rice': badge(
      shape([M(23.4, 33), Q(32, 21.6, 40.6, 33), Z], RICE, ink, 0.9),
      shape([
        M(27.4, 30.4), L(28.6, 29.8), M(30.6, 27.6), L(31.8, 27.4), M(34.2, 28.6), L(35.4, 29.2),
        M(29.8, 31), L(31, 30.8), M(33, 31.2), L(34.2, 31.4), M(32.2, 25.6), L(33.2, 26),
      ], null, '#b9b09a', 0.75),
      shape([M(22, 33), L(42, 33), Q(41, 40.2, 32, 40.4), Q(23, 40.2, 22, 33), Z], BOWL, ink, 1),
      shape([M(22.6, 35), L(41.4, 35)], null, BOWL_BAND, 1.1),
      shape(polygon([[28.6, 40.2], [35.4, 40.2], [34.6, 42], [29.4, 42]]), BOWL, ink, 0.9),
    ),
    'resource-fish': badge(
      shape([M(36.6, 32), L(42.2, 26.8), Q(40.6, 32, 42.2, 37.2), Z], FISH, ink, 1),
      shape([M(29, 26.6), Q(31.6, 23.6, 34.4, 27.4), Z], FISH, ink, 0.8),
      shape([M(21.6, 32.2), Q(28.4, 23.8, 37.6, 32), Q(28.4, 40.4, 21.6, 32.2), Z], FISH, ink, 1),
      shape([M(23.4, 33.6), Q(29.4, 38.2, 35.6, 33.4), Q(29.4, 35.6, 23.4, 33.6), Z], FISH_BELLY, null),
      shape([M(27.4, 28.4), Q(29.2, 32, 27.4, 35.6)], null, ink, 0.8),
      shape([M(31.4, 30.6), Q(32.6, 32, 31.4, 33.4), M(34, 30.8), Q(35.1, 32, 34, 33.2)], null, '#3f6884', 0.6),
      shape(circle(25.2, 31, 0.85), ink, null),
    ),
    'resource-salt': badge(
      shape([M(22.6, 39.4), Q(32, 34, 41.4, 39.4), Z], '#eceff2', ink, 0.8),
      ...cube(27.6, 33, 4.6),
      ...cube(36.4, 33.6, 4.2),
      ...cube(32, 26.4, 4.4),
    ),
    'resource-grapes': badge(
      shape([M(32.4, 26.6), Q(32.2, 24, 34, 22.4)], null, STEM, 1.2),
      shape([M(33.4, 24), Q(37.4, 20.6, 40.6, 23.4), Q(37.6, 27.2, 33.4, 24), Z], LEAF, ink, 0.8),
      shape([M(34.4, 24.2), L(39, 23.4)], null, '#3f5f28', 0.5),
      ...grape(27.2, 28.8), ...grape(32.2, 28.4), ...grape(37, 29),
      ...grape(29.6, 33.2), ...grape(34.6, 33.4),
      ...grape(32.1, 37.6),
    ),
    'resource-horses': badge(
      shape([
        M(35.6, 22.4), L(34.2, 25.6), Q(28.4, 27.2, 23.6, 32.8), Q(22.4, 35.4, 24.8, 36.6), Q(27.6, 37.6, 29.8, 35.6),
        Q(31.4, 34.8, 32.6, 36.4), L(33.8, 40.4), L(39.6, 39.6), Q(41.6, 31.4, 37.6, 25.4), Z,
      ], HORSE, ink, 1),
      shape([M(37, 24.6), Q(42.4, 30.6, 40.4, 39.6), L(38.2, 39.8), Q(39.6, 31.4, 35.8, 26.4), Z], MANE, ink, 0.7),
      shape([M(37.2, 24.4), L(38.4, 22), L(36.6, 23.8)], MANE, ink, 0.7),
      shape(circle(30.6, 28.8, 0.8), ink, null),
      shape([M(24.4, 34.4), Q(25.2, 34, 25.6, 34.8)], null, ink, 0.7),
      shape([M(26.8, 36.6), Q(28.6, 33.6, 29.8, 35.6)], null, '#6d4628', 0.6),
    ),
    'resource-pigs': badge(
      ...leg(28.6, 35, 39.4, PIG), ...leg(31.2, 35, 39.6, PIG), ...leg(35.6, 35, 39.6, PIG), ...leg(38.2, 35, 39.2, PIG),
      shape([M(40.4, 31.6), Q(42.6, 30.8, 41.8, 29), Q(40.8, 28.2, 40.6, 29.6)], null, ink, 0.8),
      shape(ellipse(34.2, 32.6, 6.8, 4.9), PIG, ink, 1),
      shape(circle(27, 31, 4.1), PIG, ink, 1),
      shape(polygon([[26.4, 27.6], [29.6, 26], [29.2, 29.6]]), PIG_SNOUT, ink, 0.8),
      shape(ellipse(23.4, 32.2, 1.5, 1.9), PIG_SNOUT, ink, 0.9),
      shape(circle(23.1, 31.5, 0.38), ink, null),
      shape(circle(23.1, 32.9, 0.38), ink, null),
      shape(circle(26.4, 29.6, 0.7), ink, null),
      shape([M(31.4, 30.4), Q(33.8, 28.8, 37, 29.4)], null, '#fbd6dd', 0.9),
    ),
    'resource-cattle': badge(
      ...leg(29.4, 34.6, 39, COW, COW_PATCH), ...leg(31.8, 34.6, 39.2, COW, COW_PATCH),
      ...leg(36, 34.6, 39.2, COW, COW_PATCH), ...leg(38.4, 34.6, 38.8, COW, COW_PATCH),
      shape([M(41, 29.2), Q(42.4, 32, 41.6, 35.2)], null, ink, 0.8),
      shape(polygon([[40.8, 34.6], [42.4, 34.8], [41.8, 36.6]]), COW_PATCH, null),
      shape([M(29.6, 28), L(39.6, 28), Q(41.2, 28, 41.2, 29.6), L(41.2, 34), Q(41.2, 35.6, 39.6, 35.6), L(29.6, 35.6), Q(28, 35.6, 28, 34), L(28, 29.6), Q(28, 28, 29.6, 28), Z], COW, ink, 1),
      shape([M(32.2, 28.4), Q(35.4, 28, 36.2, 30.4), Q(35.8, 32.8, 33, 32.2), Q(31.2, 30.8, 32.2, 28.4), Z], COW_PATCH, null),
      shape([M(38.2, 30.4), Q(41, 30, 40.8, 32.4), Q(40.6, 34.6, 38.4, 34.2), Q(37, 32.4, 38.2, 30.4), Z], COW_PATCH, null),
      shape(ellipse(33, 35.2, 1.6, 0.9), MUZZLE, ink, 0.6),
      shape([M(23.4, 28.6), Q(21.6, 27.8, 22.2, 26), M(28, 28.6), Q(29.8, 27.8, 29.2, 26)], null, ink, 1.6),
      shape([M(23.4, 28.6), Q(21.6, 27.8, 22.2, 26), M(28, 28.6), Q(29.8, 27.8, 29.2, 26)], null, HORN, 0.8),
      shape([M(23.2, 28.4), Q(25.7, 27.4, 28.2, 28.4), Q(28.8, 31, 27.8, 33.4), L(23.6, 33.4), Q(22.6, 31, 23.2, 28.4), Z], COW, ink, 1),
      shape([M(23.8, 28.2), Q(25.7, 27.6, 27.6, 28.2), L(26.8, 30.4), Q(25.7, 30.8, 24.6, 30.4), Z], COW_PATCH, null),
      shape(ellipse(25.7, 33.4, 2.6, 1.6), MUZZLE, ink, 0.9),
      shape(circle(24.8, 33.3, 0.35), ink, null),
      shape(circle(26.6, 33.3, 0.35), ink, null),
      shape(circle(24.4, 31.2, 0.55), ink, null),
      shape(circle(27, 31.2, 0.55), ink, null),
    ),
    'resource-sheep': badge(
      ...leg(28.2, 34.6, 39.4, SHEEP_FACE), ...leg(31, 34.6, 39.6, SHEEP_FACE),
      ...leg(35, 34.6, 39.6, SHEEP_FACE), ...leg(37.8, 34.6, 39.2, SHEEP_FACE),
      ...woolBalls.map(([x, y, r]) => shape(circle(x, y, r), WOOL, ink, 1)),
      ...woolBalls.map(([x, y, r]) => shape(circle(x, y, r - 0.55), WOOL, null)),
      shape(ellipse(33.6, 31.8, 5.8, 3.4), WOOL, null),
      shape([
        M(30.4, 29.6), Q(31.4, 28.8, 32.2, 29.8), M(34.6, 28.2), Q(35.6, 27.4, 36.4, 28.4), M(36.2, 32.6), Q(37.2, 31.8, 38, 32.8),
        M(31.6, 33.4), Q(32.6, 32.6, 33.4, 33.6),
      ], null, WOOL_CURL, 0.7),
      shape(ellipse(23.2, 29.6, 1.6, 0.85), SHEEP_FACE, ink, 0.7),
      shape(ellipse(24.6, 31.6, 2.7, 3.5), SHEEP_FACE, ink, 1),
      shape([M(23.2, 28.6), Q(24.6, 27, 26.6, 28.4), Q(25.2, 29.4, 23.2, 28.6), Z], WOOL, ink, 0.6),
      shape(circle(23.8, 30.8, 0.6), '#f5edd8', null),
    ),
  };
}
