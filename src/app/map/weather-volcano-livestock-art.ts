import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';

/**
 * Storm cloud and Tornado (Weather), Volcano (Landmarks), Sheep and Cow (Creatures): illustrated ink-outline
 * artwork in the 64-unit design box, matching the Cloud, the Cave and Mine hillsides and the side-view land
 * creatures. The ink colour is passed in, so this module needs no runtime import of symbol-art.ts.
 * Authored for this app; not traced from any third-party asset.
 */

export type WeatherVolcanoLivestockKind = 'storm-cloud' | 'tornado' | 'volcano' | 'sheep' | 'cow';

type Pt = readonly [number, number];

const r2 = (n: number): number => Math.round(n * 100) / 100;
const M = (x: number, y: number): PathCommand => ['M', r2(x), r2(y)];
const L = (x: number, y: number): PathCommand => ['L', r2(x), r2(y)];
const Q = (cx: number, cy: number, x: number, y: number): PathCommand => ['Q', r2(cx), r2(cy), r2(x), r2(y)];
const Z: PathCommand = ['Z'];

function shape(path: PathCommand[], fill: string | null, stroke: string | null, width?: number): SymbolShape {
  return width === undefined ? { path, fill, stroke } : { path, fill, stroke, width };
}

const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** A closed curve through the midpoints of the polygon's edges, its corners as control points. */
function smoothClosed(points: readonly Pt[]): PathCommand[] {
  const start = mid(points[points.length - 1], points[0]);
  const path: PathCommand[] = [M(...start)];
  points.forEach((point, i) => path.push(Q(point[0], point[1], ...mid(point, points[(i + 1) % points.length]))));
  return [...path, Z];
}

/** An open curve from the first to the last point, the inner points as control points. */
function smoothOpen(points: readonly Pt[]): PathCommand[] {
  const path: PathCommand[] = [M(...points[0])];
  for (let i = 1; i < points.length - 1; i++) path.push(Q(points[i][0], points[i][1], ...mid(points[i], points[i + 1])));
  path.push(L(...points[points.length - 1]));
  return path;
}

/** A tapered band along a centreline, `from` wide at the start and `to` wide at the end. */
function ribbon(centre: readonly Pt[], from: number, to: number): PathCommand[] {
  const side = (sign: number): Pt[] => centre.map(([x, y], i): Pt => {
    const [ax, ay] = centre[Math.max(0, i - 1)], [bx, by] = centre[Math.min(centre.length - 1, i + 1)];
    const length = Math.hypot(bx - ax, by - ay);
    const half = (from + ((to - from) * i) / (centre.length - 1)) / 2;
    return [x + (sign * -(by - ay) / length) * half, y + (sign * (bx - ax) / length) * half];
  });
  const right = smoothOpen(side(1)), left = smoothOpen(side(-1).reverse());
  return [...right, L(left[0][1] as number, left[0][2] as number), ...left.slice(1), Z];
}

function ellipse(cx: number, cy: number, rx: number, ry: number): PathCommand[] {
  return [M(cx - rx, cy), Q(cx - rx, cy - ry, cx, cy - ry), Q(cx + rx, cy - ry, cx + rx, cy), Q(cx + rx, cy + ry, cx, cy + ry), Q(cx - rx, cy + ry, cx - rx, cy), Z];
}

/** A scalloped outline of `count` round bumps around an ellipse, like a cloud or a fleece. */
function scallops(cx: number, cy: number, rx: number, ry: number, count: number, bulge: number, turn = 0): PathCommand[] {
  const at = (i: number, out = 0): Pt => {
    const a = turn + (i / count) * Math.PI * 2;
    return [cx + Math.cos(a) * (rx + out), cy + Math.sin(a) * (ry + out)];
  };
  const path: PathCommand[] = [M(...at(0))];
  for (let i = 0; i < count; i++) path.push(Q(...at(i + 0.5, bulge), ...at(i + 1)));
  return [...path, Z];
}

const SNOW = '#f4efe4';
const STORM = '#858c94';
const STORM_SHADE = '#646b74';
const BOLT = '#f3c63f';
const RAIN = '#6a8aa2';
const FUNNEL = '#aeb2b3';
const FUNNEL_SHADE = '#8a9093';
const DUST = '#b59c76';
const DUST_SHADE = '#927b5a';
const DEBRIS = '#6b4a2b';
const ROCK = '#7d7064';
const ROCK_SHADE = '#4f453d';
const CRATER = '#3a2e26';
const LAVA = '#e0602a';
const LAVA_GLOW = '#f7b03c';
const SMOKE = '#9b9993';
const SMOKE_LIGHT = '#c2c0b9';
const WOOL = '#f2ede1';
const WOOL_SHADE = '#d9d1c0';
const SHEEP_FACE = '#3b3330';
const COW = '#f3eee3';
const COW_SHADE = '#d6cebf';
const COW_PATCH = '#2f2925';
const MUZZLE = '#e2ad9c';
const HORN = '#e9dcbc';

export function createWeatherVolcanoLivestockArt(ink: string): Readonly<Record<WeatherVolcanoLivestockKind, SymbolArt>> {
  const stormCloud: SymbolArt = [
    shape([M(12, 40), L(8, 49), M(19, 42), L(15, 51), M(45, 42), L(41, 51), M(52, 40), L(48, 49), M(24, 47), L(22, 52), M(56, 46), L(54, 51)], null, RAIN, 1.4),
    shape([M(11, 38), Q(0, 35, 4, 24), Q(7, 15, 17, 17), Q(15, 4, 29, 4), Q(40, 0, 45, 13), Q(57, 10, 59, 23), Q(64, 33, 55, 38), Q(33, 44, 11, 38), Z], STORM, ink, 1.8),
    shape([M(5.5, 30), Q(14, 36, 24, 33), Q(36, 39, 48, 33), Q(55, 34, 61, 30), Q(61, 36, 55, 38), Q(33, 44, 11, 38), Q(6, 36, 5.5, 30), Z], STORM_SHADE, null),
    shape([M(11, 31), Q(19, 37, 27, 33), Q(39, 39, 51, 32), M(17, 17), Q(23, 17, 24, 23), M(38, 13), Q(43, 11, 46, 17)], null, ink, 1.2),
    shape([M(31, 36), L(40, 36), L(35, 45), L(41, 45), L(27, 62), L(31, 49), L(25, 49), Z], BOLT, ink, 1.3),
  ];

  // The funnel bends right then back left as it narrows; each band is a swirl seen from the front.
  const centre = (t: number): number => 32 + 7 * Math.sin(Math.PI * t) - 6 * t;
  const halfWidth = (t: number): number => 1.6 + 23 * (1 - t) ** 1.5;
  const height = (t: number): number => 10 + 40 * t;
  const steps = [0, 0.12, 0.25, 0.38, 0.5, 0.62, 0.74, 0.86, 1];
  const left = steps.map((t): Pt => [centre(t) - halfWidth(t), height(t)]);
  const right = steps.map((t): Pt => [centre(t) + halfWidth(t), height(t)]);
  const funnel = [...left, ...[...right].reverse()];
  const shadeEdge = steps.map((t): Pt => [centre(t) + halfWidth(t) * 0.35, height(t)]);
  const bands = [0.14, 0.3, 0.45, 0.6, 0.73, 0.85].flatMap((t): PathCommand[] => {
    const x = centre(t), w = halfWidth(t), y = height(t);
    return [M(x - w + 0.4, y - w * 0.06), Q(x, y + w * 0.3 + 0.8, x + w - 0.4, y - w * 0.12)];
  });
  const tornado: SymbolArt = [
    shape([M(...left[0]), ...smoothOpen(left).slice(1), L(...right[right.length - 1]), ...smoothOpen([...right].reverse()).slice(1), Z], FUNNEL, ink, 1.6),
    shape([...smoothOpen(shadeEdge), ...smoothOpen([...right].reverse()).map((c, i) => (i === 0 ? L(c[1] as number, c[2] as number) : c)), Z], FUNNEL_SHADE, null),
    shape(bands, null, ink, 1),
    shape([M(5, 14), Q(1, 8, 9, 7), Q(12, 1, 22, 4), Q(30, 0, 38, 4), Q(48, 1, 52, 7), Q(62, 7, 59, 14), Q(32, 19, 5, 14), Z], STORM, ink, 1.6),
    shape([M(14, 11), Q(22, 15, 31, 12), Q(40, 15, 49, 11)], null, ink, 1.1),
    shape(smoothClosed([[13, 57], [12, 52], [17, 50], [20, 46], [26, 47], [31, 44], [36, 47], [41, 47], [44, 52], [43, 57]]), DUST, ink, 1.4),
    shape([M(17, 55), Q(22, 52, 27, 54), Q(33, 51, 38, 54), Q(41, 53, 42, 56), L(42, 57), L(14, 57), Q(14, 56, 17, 55), Z], DUST_SHADE, null),
    shape([M(8, 50), Q(12, 44, 21, 43), M(36, 42), Q(46, 41, 51, 47), M(47, 53), Q(51, 51, 54, 53)], null, ink, 1),
    shape([M(9, 44), L(11, 43), L(11.5, 45), Z, M(52, 42), L(54.5, 43), L(52.5, 44.5), Z, M(6, 54), L(8, 53), L(8.5, 55), Z, M(55, 48), L(57, 48.5), L(55.5, 50), Z], DEBRIS, ink, 0.8),
    shape([M(8, 57.5), L(56, 57.5)], null, ink, 1.4),
  ];

  const volcano: SymbolArt = [
    shape([
      M(28, 25), Q(24.5, 21.5, 27.5, 18.5), Q(24, 15, 27, 12), Q(25, 7, 30, 6.5), Q(31, 2, 36, 3), Q(39, 0, 43, 2.5), Q(47, 0.5, 50, 3),
      Q(55, 2, 56, 6), Q(58, 10.5, 53, 11), Q(50, 14, 46, 12), Q(43, 14.5, 40, 12.5), Q(36.5, 14, 36.5, 17.5), Q(39, 21, 36.5, 25), Z,
    ], SMOKE, ink, 1.3),
    shape([M(28.5, 12.5), Q(32, 11, 34, 13.5), M(29.5, 18.5), Q(33, 17.5, 35, 20), M(39.5, 6.5), Q(43, 5.5, 44, 8.5), M(48, 5.5), Q(51.5, 5, 52.5, 8)], null, ink, 0.9),
    shape([M(28, 10), Q(29, 8, 31.5, 8), M(33.5, 5.5), Q(35, 4, 37.5, 4.5), M(46, 3.5), Q(48, 2.5, 50, 3.5)], null, SMOKE_LIGHT, 1.2),
    shape([M(3, 57), Q(13, 47, 19, 34), L(23, 24), Q(32, 26, 41, 24), L(45, 34), Q(51, 47, 61, 57), Z], ROCK, ink, 2),
    shape([M(41, 24), L(45, 34), Q(51, 47, 61, 57), L(37, 57), Q(42, 40, 35, 25.5), Z], ROCK_SHADE, null),
    shape(ellipse(32, 24, 9, 2.6), CRATER, ink, 1.5),
    shape(ellipse(32.5, 24.6, 6, 1.3), LAVA, null),
    shape(ribbon([[38, 24.5], [40.5, 31], [39.5, 37], [42.5, 43], [44, 50], [46, 56.4]], 5, 3), LAVA, ink, 1.1),
    shape(ribbon([[40.8, 30], [45, 34.5], [48.5, 40], [52, 47.5]], 3.4, 2), LAVA, ink, 1),
    shape([...smoothOpen([[38.4, 26], [40.3, 31], [39.4, 37], [42.4, 43], [44, 50]]), ...smoothOpen([[42, 31.4], [45, 34.6], [48.3, 40.2]])], null, LAVA_GLOW, 1),
    shape([...ellipse(24, 19.5, 1.1, 1.1), ...ellipse(41.5, 18.5, 1, 1)], LAVA_GLOW, ink, 0.7),
    shape([M(13, 47), L(16, 44), M(20, 38), L(23, 35), M(8, 54), L(11, 52), M(54, 49), L(57, 52)], null, ink, 1.2),
    shape([M(2, 57.5), L(62, 57.5)], null, ink, 1.4),
  ];

  const sheep: SymbolArt = [
    shape([M(20.5, 44), L(23.3, 44), L(23, 56), L(20.6, 56), Z, M(38.5, 44), L(41.3, 44), L(41, 56), L(38.6, 56), Z], SHEEP_FACE, ink, 1.1),
    shape(scallops(10.5, 33, 3.2, 2.6, 5, 1.4), WOOL, ink, 1.2),
    shape(scallops(29, 35, 18, 11, 14, 3, 0.2), WOOL, ink, 1.7),
    shape([M(14, 40), Q(29, 48, 45, 40), Q(44, 45, 37, 46), Q(29, 49, 21, 46), Q(15, 45, 14, 40), Z], WOOL_SHADE, null),
    shape([M(15.2, 44), L(18.4, 44), L(17.9, 57), L(15, 57), Z, M(33.2, 44), L(36.4, 44), L(35.9, 57), L(33, 57), Z], SHEEP_FACE, ink, 1.2),
    shape([M(20, 30), Q(22, 27, 25, 29), M(30, 26), Q(32, 23, 35, 25), M(25, 37), Q(27, 34, 30, 36), M(36, 33), Q(38, 30, 41, 32), M(17, 37), Q(19, 34, 21, 36)], null, ink, 1),
    shape([M(47.5, 26), Q(43, 23, 40.5, 24.5), Q(42.5, 28, 47.5, 29), Z], SHEEP_FACE, ink, 1.1),
    shape([M(45, 26), Q(50, 21, 55, 24), L(60, 32), Q(61, 37, 57, 37.5), Q(52, 38, 48, 33), Q(45, 30, 45, 26), Z], SHEEP_FACE, ink, 1.4),
    shape(scallops(49, 24.6, 3.2, 1.9, 5, 1), WOOL, ink, 1.1),
    shape([M(52.5, 28.5), L(53.6, 28.5), M(58.6, 34.6), L(59.4, 34.3)], null, WOOL, 1.2),
    shape([M(13, 57), L(19, 57), M(31, 57), L(37, 57)], null, ink, 1.1),
  ];

  const cow: SymbolArt = [
    shape([M(19, 41), L(23, 41), L(23, 56), L(19, 56), Z, M(37, 41), L(41, 41), L(41, 56), L(37, 56), Z], COW_SHADE, ink, 1.2),
    shape([M(10, 26), Q(6, 33, 7, 43)], null, ink, 1.4),
    shape([M(7, 42), Q(4, 46, 7, 48), Q(9, 46, 8.5, 42), Z], COW_PATCH, ink, 0.9),
    shape([M(12, 23), Q(28, 19, 45, 22), Q(50, 31, 47, 41), Q(30, 46, 14, 43), Q(7, 40, 8, 30), Q(8, 24, 12, 23), Z], COW, ink, 1.8),
    shape([M(19, 22.4), Q(25, 21.4, 28, 22), Q(31, 28, 27, 32), Q(21, 33, 18, 28), Q(17, 24, 19, 22.4), Z, M(35, 29), Q(41, 27, 43, 32), Q(43, 38, 37, 38), Q(32, 36, 35, 29), Z, M(8.3, 31), Q(12, 30, 13, 35), Q(12, 39, 9, 39), Q(7.6, 35, 8.3, 31), Z], COW_PATCH, null),
    shape([M(14, 41), Q(30, 45, 46, 39), Q(46, 41, 47, 41), Q(30, 46, 14, 43), Z], COW_SHADE, null),
    shape([M(29, 44), Q(31, 49, 34, 44), Z], MUZZLE, ink, 1),
    shape([M(14, 42), L(18.5, 42), L(18, 57), L(13.5, 57), Z, M(41, 41), L(45.5, 40), L(45, 57), L(40.5, 57), Z], COW, ink, 1.3),
    shape([M(13.6, 54.5), L(18.1, 54.5), L(18, 57), L(13.5, 57), Z, M(40.6, 54.5), L(45.1, 54.5), L(45, 57), L(40.5, 57), Z], COW_PATCH, null),
    shape([M(48.5, 21.5), Q(45, 16, 48.5, 13), Q(48, 17, 51, 20.5), Z, M(54, 20.5), Q(56, 15, 60, 14.5), Q(57, 17, 56, 21.5), Z], HORN, ink, 1),
    shape([M(47, 24), L(41, 23), Q(43, 27, 47, 28), Z], COW_PATCH, ink, 1.1),
    shape([M(46, 23), Q(51, 18.5, 57, 21), Q(60, 26, 61, 31), Q(62, 36, 58, 37), Q(53, 38, 51, 34), Q(47, 30, 46, 23), Z], COW, ink, 1.5),
    shape([M(47, 22.6), Q(51, 19, 55, 20.5), Q(53, 25, 49, 28), Q(47, 26, 47, 22.6), Z], COW_PATCH, null),
    shape(ellipse(57.5, 34, 4, 3), MUZZLE, ink, 1),
    shape([M(53, 25), L(54, 25), M(56.5, 34), L(57, 34), M(59, 33.5), L(59.5, 33.5), M(12, 57), L(19, 57), M(39, 57), L(46, 57)], null, ink, 1.2),
  ];

  return { 'storm-cloud': stormCloud, tornado, volcano, sheep, cow };
}
