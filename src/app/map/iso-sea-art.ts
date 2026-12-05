import type { SymbolArt } from './symbol-art';
import {
  arc,
  ellipse,
  ellipsePoint,
  GLASS,
  ISO_ROOF,
  ISO_TIMBER,
  L,
  M,
  polygon,
  polyline,
  Q,
  SAIL,
  SAIL_SHADE,
  scene,
  TRUNK_LIT,
  TRUNK_SHADE,
  WATER_LIGHT,
  Z,
  type IsoTone,
  type Pt,
  type Scene,
} from './iso-symbol-art';

/**
 * The 3D ships and cloud. A ship's "ground shadow" is its darker reflection on the water, to the lower
 * right; the cloud's is a faint shadow on the ground well below it.
 */

export const ISO_CLOUD: IsoTone = { top: '#ffffff', lit: '#eef2f6', shade: '#c8d1dc', core: '#a7b3c3' };
const SAIL_LIGHT = '#fffaf0';
const SAIL_CORE = '#b4a481';
const FLAG = '#c4473a';

/** A pennant streaming to the right from the top of a mast. */
function pennant(s: Scene, x: number, y: number, length: number): void {
  s.inked([[x, y], [x + length, y + 1.1], [x, y + 2.4]], FLAG, 0.6);
  s.flat([[x + length * 0.5, y + 0.55], [x + length, y + 1.1], [x + length * 0.5, y + 1.75]], ISO_ROOF.shade);
}

/** A mast from the deck at (x, deck) up to `top`: lit left half, shaded right half. */
function mast(s: Scene, x: number, deck: number, top: number, half = 0.7): void {
  s.inked([[x - half, deck], [x + half, deck], [x + half * 0.7, top], [x - half * 0.7, top]], TRUNK_LIT, 0.6);
  s.flat([[x + 0.05, deck - 0.3], [x + half - 0.25, deck - 0.3], [x + half * 0.7 - 0.2, top + 0.3], [x + 0.05, top + 0.3]], TRUNK_SHADE);
}

/**
 * A square sail on a yard, bellied forward (to the right): a highlight on the left, the lit cloth, and
 * the shaded and deepest folds on the right where the cloth curves away from the light.
 */
function squareSail(s: Scene, cx: number, top: number, bottom: number, half: number): void {
  const rise = half * 0.1, belly = half * 0.28;
  const tl: Pt = [cx - half, top + rise], tr: Pt = [cx + half, top - rise];
  const bl: Pt = [cx - half * 0.92, bottom + rise], br: Pt = [cx + half * 0.92, bottom - rise];
  const mid = (top + bottom) / 2;
  s.add([M(tl), L(tr), Q([cx + half + belly, mid], br), Q([cx + belly * 0.4, bottom + belly * 0.5], bl), Q([cx - half + belly * 0.6, mid], tl), Z], SAIL, s.ink, 0.8);
  const t0: Pt = [cx + half * 0.3, top - rise * 0.3], b0: Pt = [cx + half * 0.3, bottom + belly * 0.28];
  s.add([M(t0), L(tr), Q([cx + half + belly, mid], br), Q([cx + half * 0.6, bottom + belly * 0.4], b0), Q([cx + half * 0.3 + belly * 0.9, mid], t0), Z], SAIL_SHADE, null);
  const t1: Pt = [cx + half * 0.72, top - rise * 0.7];
  s.add([M(t1), L(tr), Q([cx + half + belly, mid], br), Q([cx + half * 0.72 + belly * 0.9, mid], t1), Z], SAIL_CORE, null);
  const h0: Pt = [cx - half * 0.72, top + rise * 0.9], h1: Pt = [cx - half * 0.45, top + rise * 0.7];
  s.add([M(h0), Q([cx - half * 0.72 + belly * 0.7, mid], [cx - half * 0.62, bottom]), L([cx - half * 0.38, bottom]), Q([cx - half * 0.45 + belly * 0.8, mid], h1), Z], SAIL_LIGHT, null, 1, 0.9);
  s.add([M(tl), L(tr), Q([cx + half + belly, mid], br), Q([cx + belly * 0.4, bottom + belly * 0.5], bl), Q([cx - half + belly * 0.6, mid], tl), Z], null, s.ink, 0.8);
  s.inked([[tl[0] - 1, tl[1] + 0.6], [tr[0] + 1, tr[1] + 0.4], [tr[0] + 1, tr[1] - 0.6], [tl[0] - 1, tl[1] - 0.4]], TRUNK_SHADE, 0.5);
}

interface Hull {
  readonly stern: number;
  readonly bow: number;
  /** The gunwale's height at the stern, its lowest point and at the bow. */
  readonly sternY: number;
  readonly waistY: number;
  readonly bowY: number;
  readonly waterline: number;
}

/** A hull seen from its lit side: deck, planked side, the shaded turn of the bilge and the shaded bow. */
function hull(s: Scene, { stern, bow, sternY, waistY, bowY, waterline }: Hull, tone: IsoTone = ISO_TIMBER): void {
  const midX = (stern + bow) / 2, length = bow - stern;
  const s0: Pt = [stern, sternY], b0: Pt = [bow, bowY];
  const sheer: Pt = [midX, waistY + (waistY - (sternY + bowY) / 2)];
  const foot: Pt = [bow - length * 0.13, waterline], heel: Pt = [stern + length * 0.09, waterline];
  const keel: Pt = [midX, waterline + 2.4];
  // The reflection: the hull's darker image on the water, drifting to the lower right.
  s.shadowPolygon([[heel[0] + 1, waterline], [foot[0], waterline], [foot[0] + length * 0.2, waterline + 2.5], [foot[0] + length * 0.05, waterline + 5], [heel[0] + length * 0.15, waterline + 5.4]]);
  const deckBack = (p: Pt, k = 1): Pt => [p[0] + 0.8 * k, p[1] - 2.8 * k];
  s.inked([deckBack(s0), ...bezierPts(deckBack(s0), deckBack(sheer), [bow - 1, bowY - 0.4]), b0, ...bezierPts(b0, sheer, s0)], tone.top, 0.7);
  const side = [M(s0), Q(sheer, b0), Q([bow - 0.5, waterline - 2], foot), Q(keel, heel), Q([stern - 1.2, (sternY + waterline) / 2], s0), Z];
  s.add(side, tone.lit, s.ink, 1);
  // The turn of the bilge and the bow curve away from the light.
  const bilge0: Pt = [stern + length * 0.06, waterline - (waterline - sternY) * 0.38], bilge1: Pt = [bow - length * 0.1, waterline - (waterline - bowY) * 0.34];
  s.add([M(bilge0), Q([midX, waterline - 1], bilge1), L(foot), Q(keel, heel), Z], tone.shade, null);
  s.add([M([bow - length * 0.2, bowY + 1.6]), L(b0), Q([bow - 0.5, waterline - 2], foot), Q([bow - length * 0.16, (bowY + waterline) / 2], [bow - length * 0.2, bowY + 1.6]), Z], tone.shade, null, 1, 0.8);
  s.add([M([heel[0] + 2, waterline - 0.4]), Q(keel, [foot[0] - 1, waterline - 0.4]), Q([midX, waterline + 1.6], [heel[0] + 2, waterline - 0.4]), Z], tone.core, null);
  // Planking and the rail.
  const wale = (k: number): Pt[] => bezierPts([stern + 0.6, sternY + (waterline - sternY) * k], [midX, sheer[1] + (waterline - sheer[1]) * k], [bow - length * 0.06 * k * 2, bowY + (waterline - bowY) * k * 0.9]);
  s.add([...polyline(wale(0.3)), ...polyline(wale(0.55))], null, tone.core, 0.55, 0.8);
  s.add([M(s0), Q(sheer, b0)], null, tone.top, 0.7);
  s.add(side, null, s.ink, 1);
}

function bezierPts(a: Pt, c: Pt, b: Pt, steps = 8): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return [(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
  });
}

/** A raised stern castle: lit side, shaded aft-facing end and the top, with lit windows. */
function sternCastle(s: Scene, x0: number, x1: number, deck: number, height: number): void {
  const slope = 0.12, depth = 1.6;
  const y0 = deck, y1 = deck + (x1 - x0) * slope;
  s.inked([[x0, y0], [x1, y1], [x1, y1 - height], [x0, y0 - height]], ISO_TIMBER.lit, 0.7);
  s.inked([[x1, y1], [x1 + depth, y1 - depth * 1.2], [x1 + depth, y1 - height - depth * 1.2], [x1, y1 - height]], ISO_TIMBER.shade, 0.7);
  s.inked([[x0, y0 - height], [x1, y1 - height], [x1 + depth, y1 - height - depth * 1.2], [x0 + depth, y0 - height - depth * 1.2]], ISO_TIMBER.top, 0.7);
  const count = Math.max(2, Math.round((x1 - x0) / 3));
  const windows = Array.from({ length: count }, (_, i) => {
    const x = x0 + ((x1 - x0) * (i + 0.5)) / count, y = y0 + (x - x0) * slope - height * 0.45;
    return polygon([[x - 0.6, y], [x + 0.6, y + 0.15], [x + 0.6, y - 1.5], [x - 0.6, y - 1.65]]);
  });
  s.add(windows.flat(), GLASS, null);
}

function wake(s: Scene, points: readonly (readonly [number, number, number])[]): void {
  s.add(points.flatMap(([x, y, w]) => polyline([[x, y], [x + w, y - 0.3]])), null, WATER_LIGHT, 0.9);
}

function isoShip(ink: string): SymbolArt {
  const s = scene(ink);
  hull(s, { stern: 10, bow: 55, sternY: 36, waistY: 39, bowY: 31, waterline: 46 });
  sternCastle(s, 10.5, 19, 36.4, 5);
  mast(s, 33, 38.6, 5);
  squareSail(s, 33, 10, 30, 11);
  pennant(s, 33, 4.4, 6);
  wake(s, [[51, 47.6, 6], [54, 49.4, 5], [6, 47.2, 4]]);
  return s.art({ width: 58, height: 56, bottom: 59 });
}

function isoSailingShip(ink: string): SymbolArt {
  const s = scene(ink);
  // The bowsprit and the jib, behind the foremast's sails.
  s.add(polyline([[47, 30], [62, 24]]), null, TRUNK_SHADE, 1.3);
  s.inked([[45, 7], [60.5, 24.6], [50.5, 27.5]], SAIL, 0.7);
  s.flat([[53, 16], [60.5, 24.6], [54.5, 27]], SAIL_SHADE);
  hull(s, { stern: 5, bow: 54, sternY: 31, waistY: 36, bowY: 29, waterline: 44 });
  sternCastle(s, 5.5, 16, 31.4, 6);
  for (const [x, deck, top, half, course, topsail] of [[14, 33, 7, 5.6, [20, 31], [10, 18.5]], [29.5, 36, 2, 7.6, [18, 33], [5, 16.5]], [44, 34.6, 6, 6, [19.5, 31.5], [9, 18]]] as const) {
    mast(s, x, deck, top, 0.65);
    squareSail(s, x, topsail[0], topsail[1], half * 0.78);
    squareSail(s, x, course[0], course[1], half);
    pennant(s, x, top - 0.6, 5);
  }
  wake(s, [[50, 45.6, 7], [53, 47.6, 6], [2, 45.2, 4]]);
  return s.art({ width: 60, height: 58, bottom: 60 });
}

interface Puff {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** Cloud puffs relative to the cloud's centre, back to front. */
const PUFFS: readonly (Puff & { readonly back: boolean })[] = [
  { x: -9, y: -8, r: 9, back: true },
  { x: 5, y: -12.5, r: 11, back: true },
  { x: 17, y: -4, r: 8, back: true },
  { x: -19, y: 0.5, r: 7, back: false },
  { x: -6, y: 1, r: 8.5, back: false },
  { x: 9, y: 1.5, r: 8.5, back: false },
  { x: 21, y: 2.5, r: 6.5, back: false },
];

function isoCloud(ink: string): SymbolArt {
  const s = scene(ink);
  const cx = 31, cy = 34, floor = cy + 8;
  s.shadowEllipse(cx + 9, floor + 12, 21, 3.4);
  const puffs = PUFFS.map((p) => ({ ...p, x: cx + p.x, y: cy + p.y }));
  // Wound like the puffs, so the union has no holes.
  const base = [M([cx - 22, floor - 6]), L([cx + 26, floor - 6]), L([cx + 26, floor - 2.5]), Q([cx + 26, floor], [cx + 23, floor]), L([cx - 19, floor]), Q([cx - 23, floor], [cx - 23, floor - 2.5]), Z];
  const silhouette = [...puffs.flatMap((p) => ellipse(p.x, p.y, p.r, p.r * 0.9)), ...base];
  s.add(silhouette, ISO_CLOUD.lit, s.ink, 1);
  // The base's body hides the inner outlines; each puff's body then hides the ones it covers.
  s.add([M([cx - 22.5, floor - 6]), L([cx + 25.5, floor - 6]), L([cx + 25.5, floor - 2.5]), Q([cx + 25.5, floor - 0.5], [cx + 23, floor - 0.5]), L([cx - 19, floor - 0.5]), Q([cx - 22.5, floor - 0.5], [cx - 22.5, floor - 2.5]), Z], ISO_CLOUD.lit, null);
  for (const { x, y, r, back } of puffs) {
    const inner = r - 0.5;
    s.add(ellipse(x, y, inner, inner * 0.9), ISO_CLOUD.lit, null);
    if (back) {
      // Back puffs sink into shade where they pass behind the front ones.
      const a0 = -0.2, a1 = Math.PI * 0.9;
      const p0 = ellipsePoint(x, y, inner, inner * 0.9, a0);
      s.add([M(p0), ...arc(x, y, inner, inner * 0.9, a0, a1), Q([x + r * 0.1, y + r * 0.1], p0), Z], ISO_CLOUD.shade, null, 1, 0.8);
    }
    s.add(ellipse(x - r * 0.26, y - r * 0.3, r * 0.52, r * 0.34, -0.45), ISO_CLOUD.top, null);
  }
  // The flat underside in soft shade, deepest to the lower right.
  s.add([M([cx - 22.4, floor - 3]), Q([cx - 22, floor - 0.5], [cx - 19, floor - 0.5]), L([cx + 23, floor - 0.5]), Q([cx + 25.4, floor - 0.6], [cx + 25.4, floor - 3.4]), Q([cx + 2, floor - 7], [cx - 22.4, floor - 3]), Z], ISO_CLOUD.shade, null);
  s.add([M([cx - 4, floor - 0.5]), L([cx + 23, floor - 0.5]), Q([cx + 25.4, floor - 0.6], [cx + 25.4, floor - 3.4]), Q([cx + 10, floor - 3.6], [cx - 4, floor - 0.5]), Z], ISO_CLOUD.core, null, 1, 0.7);
  const contours = puffs.filter((p) => !p.back).flatMap(({ x, y, r }) => [M(ellipsePoint(x, y, r * 0.96, r * 0.86, Math.PI * 1.1)), ...arc(x, y, r * 0.96, r * 0.86, Math.PI * 1.1, Math.PI * 1.55)]);
  s.add(contours, null, s.ink, 0.6, 0.45);
  return s.art({ width: 60, height: 44, bottom: 56 });
}

export type IsoSeaKind = 'iso-ship' | 'iso-sailing-ship' | 'iso-cloud';

export function createIsoSeaArt(ink: string): Readonly<Record<IsoSeaKind, SymbolArt>> {
  return {
    'iso-ship': isoShip(ink),
    'iso-sailing-ship': isoSailingShip(ink),
    'iso-cloud': isoCloud(ink),
  };
}
