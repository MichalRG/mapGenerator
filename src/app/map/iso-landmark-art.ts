import type { PathCommand, SymbolArt } from './symbol-art';
import {
  coneRoof,
  ellipse,
  ellipsePoint,
  GLASS,
  HEIGHT_SCALE,
  ISO_LEAF,
  ISO_ROOF,
  ISO_STONE,
  ISO_TIMBER,
  L,
  M,
  polygon,
  polyline,
  prism,
  Q,
  scene,
  TRUNK_LIT,
  TRUNK_SHADE,
  WATER,
  WATER_LIGHT,
  WINDOW,
  Z,
  type IsoTone,
  type Pt,
  type Scene,
} from './iso-symbol-art';
import { crenels, cylinder, extrude, groundAt } from './iso-solid';
import { ISO_ROCK, peak, type IsoLook, type PeakShape } from './iso-terrain-art';

/**
 * The 3D fortifications and landmarks: towers, bastions, ruins, temples, caves, mines, bridges and
 * oases, built from the solids of iso-solid.ts and the rock of iso-terrain-art.ts.
 */

export const ISO_MARBLE: IsoTone = { top: '#fbf7ee', lit: '#ebe3d1', shade: '#b8ad97', core: '#8a806f' };
export const ISO_SAND: IsoTone = { top: '#f3e3b6', lit: '#e6cf94', shade: '#c6a76c', core: '#a2844f' };
const DEEP = '#2a2119';
const ORE = '#8b8f96';
const GOLD = '#e2b64a';
const WATER_DEEP = '#5f7f96';
const FLAG = '#c4473a';

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

function bezier(a: Pt, c: Pt, b: Pt, steps = 8): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return [(1 - t) ** 2 * a[0] + 2 * (1 - t) * t * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * c[1] + t * t * b[1]];
  });
}

/** A small flag on a pole standing at (x, y). */
function flag(s: Scene, x: number, y: number, height: number): void {
  s.add(polyline([[x, y], [x, y - height]]), null, s.ink, 0.8);
  s.inked([[x + 0.3, y - height], [x + 5, y - height + 1.2], [x + 0.3, y - height + 2.8]], FLAG, 0.6);
  s.flat([[x + 2.6, y - height + 0.7], [x + 5, y - height + 1.2], [x + 2.6, y - height + 2.1]], ISO_ROOF.shade);
}

/** A boulder: a rounded rock with a lit left and a shaded right. */
function boulder(s: Scene, x: number, y: number, r: number, tone: IsoTone = ISO_ROCK): void {
  const outline: Pt[] = [[x - r, y], [x - r * 0.8, y - r * 0.6], [x - r * 0.2, y - r * 0.95], [x + r * 0.55, y - r * 0.75], [x + r, y - r * 0.1], [x + r * 0.7, y + r * 0.35], [x - r * 0.6, y + r * 0.4]];
  s.shadowEllipse(x + r * 0.6, y + r * 0.3, r * 1.1, r * 0.45);
  s.inked(outline, tone.lit, 0.7);
  s.flat([[x + r * 0.05, y - r * 0.9], [x + r * 0.55, y - r * 0.75], [x + r, y - r * 0.1], [x + r * 0.7, y + r * 0.35], [x + r * 0.1, y + r * 0.38], [x + r * 0.25, y - r * 0.2]], tone.shade);
  s.flat([[x - r * 0.75, y - r * 0.55], [x - r * 0.2, y - r * 0.9], [x - r * 0.1, y - r * 0.4], [x - r * 0.6, y - r * 0.15]], tone.top);
  s.add(polygon(outline), null, s.ink, 0.7);
}

function isoTower(ink: string): SymbolArt {
  const s = scene(ink, 32, 40);
  cylinder(s, 0, 0, 5.6, 2.2, ISO_STONE, { top: true });
  const body = cylinder(s, 0, 0, 4.3, 19, ISO_STONE, { base: 2.2 });
  // Courses of stone and the openings on the lit side.
  const course = (h: number): Pt[] => Array.from({ length: 9 }, (_, i) => {
    const x = body.cx - body.rx + (body.rx * 2 * i) / 8;
    return [x, s.p(0, 0, h)[1] + body.ry * Math.sqrt(Math.max(0, 1 - ((x - body.cx) / body.rx) ** 2))];
  });
  s.add([8, 14].flatMap((h) => polyline(course(h))), null, ISO_STONE.core, 0.5, 0.6);
  const front = (dx: number, h: number): Pt => [body.cx + dx, s.p(0, 0, h)[1] + body.ry * Math.sqrt(Math.max(0, 1 - (dx / body.rx) ** 2))];
  const [dl, db] = front(-3.2, 2.2), [dr] = front(-0.6, 2.2);
  s.add([M([dl, db + 0.2]), L([dl, db - 3.4]), Q([(dl + dr) / 2, db - 5.6], [dr, db - 3.4]), L([dr, db + 0.8]), Z], WINDOW, s.ink, 0.6);
  const slit = (dx: number, h: number, glow: boolean): void => {
    const [x, y] = front(dx, h);
    s.add(polygon([[x - 0.45, y], [x + 0.45, y], [x + 0.45, y - 2.4], [x, y - 2.9], [x - 0.45, y - 2.4]]), glow ? GLASS : WINDOW, null);
  };
  slit(-2.2, 10, false);
  slit(-1.4, 16.5, true);
  // The corbelled parapet and the cone roof.
  const ring = cylinder(s, 0, 0, 5.1, 1.8, ISO_STONE, { base: 21.2 });
  s.add(Array.from({ length: 7 }, (_, i) => {
    const x = ring.cx - ring.rx * 0.85 + (ring.rx * 1.7 * i) / 6;
    const y = ring.cy + ring.ry * Math.sqrt(Math.max(0, 1 - ((x - ring.cx) / ring.rx) ** 2));
    return polyline([[x, y], [x, y + 1.1]]);
  }).flat(), null, s.ink, 0.6);
  coneRoof(s, ring.cx, ring.topY, ring.rx + 0.7, 12, ISO_ROOF);
  flag(s, ring.cx, ring.topY - 12, 5);
  return s.art({ width: 40, height: 58, bottom: 60 });
}

/** (u, v) of a point d along the bastion's axis and n across it. */
const axis = (d: number, n: number): Pt => [(d + n) * Math.SQRT1_2, (d - n) * Math.SQRT1_2];

function isoBastion(ink: string): SymbolArt {
  const s = scene(ink, 32, 22);
  const h = 8, batter = 1;
  const inwardOf = (a: Pt, b: Pt, c: Pt): Pt => {
    let nu = b[1] - a[1], nv = a[0] - b[0];
    const length = Math.hypot(nu, nv);
    nu /= length; nv /= length;
    return nu * (c[0] - a[0]) + nv * (c[1] - a[1]) > 0 ? [nu, nv] : [-nu, -nv];
  };
  const wall = (foot: Pt[], edges: [number, number][]): void => {
    const head = extrude(s, foot, h, ISO_STONE, { batter });
    const c: Pt = [head.reduce((sum, p) => sum + p[0], 0) / head.length, head.reduce((sum, p) => sum + p[1], 0) / head.length];
    for (const [i, j] of edges) crenels(s, head[i], head[j], inwardOf(head[i], head[j], c), h, ISO_STONE);
  };
  // The curtain walls running back from the gorge on either side, then the arrow-headed bastion before them.
  const [gl, gr] = [axis(0, -8), axis(0, 8)];
  wall([[gl[0] - 14, gl[1] - 3], [gl[0] + 1, gl[1] - 3], [gl[0] + 1, gl[1]], [gl[0] - 14, gl[1]]], [[0, 1], [2, 3], [3, 0]]);
  wall([[gr[0] - 3, gr[1] - 14], [gr[0], gr[1] - 14], [gr[0], gr[1] + 1], [gr[0] - 3, gr[1] + 1]], [[0, 1], [1, 2], [3, 0]]);
  const foot = [axis(0, -8), axis(8, -8), axis(19, 0), axis(8, 8), axis(0, 8)];
  const head = extrude(s, foot, h, ISO_STONE, { batter });
  // A cordon of dressed stone around the faces, below the parapet.
  s.add(polyline([1, 2, 3].map((i) => s.p(...lerp(foot[i], head[i], 0.85), h - 1.4))), null, ISO_STONE.top, 0.9);
  s.add(polyline([1, 2, 3].map((i) => s.p(...lerp(foot[i], head[i], 0.85), h - 1.4))), null, ISO_STONE.core, 0.45, 0.8);
  const c: Pt = [(head[0][0] + head[2][0]) / 2, (head[0][1] + head[2][1]) / 2];
  for (const [i, j] of [[0, 1], [4, 0], [1, 2], [3, 4], [2, 3]] as const) crenels(s, head[i], head[j], inwardOf(head[i], head[j], c), h, ISO_STONE);
  // An embrasure in each face and a sentry turret at the salient.
  for (const [a, b] of [[foot[1], foot[2]], [foot[2], foot[3]]] as const) {
    const m = lerp(a, b, 0.45);
    const along = [(b[0] - a[0]) * 0.05, (b[1] - a[1]) * 0.05];
    s.add(polygon([s.p(m[0] - along[0], m[1] - along[1], 3.2), s.p(m[0] + along[0], m[1] + along[1], 3.2), s.p(m[0] + along[0], m[1] + along[1], 4.4), s.p(m[0] - along[0], m[1] - along[1], 4.4)]), WINDOW, null);
  }
  const salient = lerp(head[2], c, 0.12);
  const turret = cylinder(s, salient[0], salient[1], 1.5, 3.4, ISO_STONE, { base: h });
  coneRoof(s, turret.cx, turret.topY, turret.rx + 0.6, 4, ISO_ROOF);
  flag(s, s.p(...axis(3, 0), h)[0], s.p(...axis(3, 0), h)[1], 9);
  return s.art({ width: 60, height: 54, bottom: 59 });
}

/** A wall broken into steps of different heights along u (or v), each a small prism. */
function brokenWall(s: Scene, u: number, v: number, along: 'u' | 'v', heights: readonly number[], step: number, thick: number): void {
  heights.forEach((h, i) => {
    const block = along === 'u' ? { u: u + i * step, v, w: step, d: thick, h } : { u, v: v + i * step, w: thick, d: step, h };
    prism(s, block, ISO_STONE, true, 0.8);
  });
}

function isoRuins(ink: string): SymbolArt {
  const s = scene(ink, 30, 22);
  brokenWall(s, 0, 0, 'u', [5, 8.5, 10.5, 7, 3.4], 3, 2.4);
  // An arched window in the tallest stretch of the back wall.
  s.add([M(s.p(6.7, 2.4, 4.6)), L(s.p(8.3, 2.4, 4.6)), L(s.p(8.3, 2.4, 7.4)), Q(s.p(7.5, 2.4, 8.9), s.p(6.7, 2.4, 7.4)), Z], WINDOW, s.ink, 0.6);
  brokenWall(s, 12.6, 2.4, 'v', [6.2, 4, 1.8], 3.2, 2.4);
  // Column stubs and a toppled drum.
  for (const [u, v, h] of [[2, 6, 5.6], [2, 10.5, 2.6], [6.5, 6.5, 3.8], [7, 11.5, 1.4]] as const) {
    cylinder(s, u, v, 1.3, h, ISO_STONE, { top: true, width: 0.8 });
  }
  extrude(s, [[9, 14], [14, 14], [14, 16.6], [9, 16.6]], 2.4, ISO_STONE, { width: 0.8 });
  s.add(ellipse(...s.p(14, 15.3, 1.2), 1.05, 1.75, -0.45), ISO_STONE.top, s.ink, 0.7);
  for (const [u, v, r] of [[17.5, 14, 1.5], [18, 2, 1.3], [4, 15, 1.1]] as const) boulder(s, ...s.p(u, v), r, ISO_STONE);
  // Cracks and creeping grass.
  s.add([...polyline([s.p(9.4, 2.4, 10.2), s.p(10, 2.4, 8.4), s.p(9.6, 2.4, 6.8)]), ...polyline([s.p(15, 6, 3.8), s.p(15, 6.8, 2.2)])], null, s.ink, 0.5, 0.8);
  s.add([[4, 2.4], [10, 2.4], [15, 11]].flatMap(([u, v]) => {
    const [x, y] = s.p(u, v, 0);
    return [...polyline([[x - 1, y - 1.3], [x, y], [x + 0.3, y - 1.7]]), ...polyline([[x, y], [x + 1.2, y - 1.1]])];
  }), null, ISO_LEAF.lit, 0.7);
  return s.art({ width: 56, height: 52, bottom: 59 });
}

function isoTemple(ink: string): SymbolArt {
  const s = scene(ink, 30, 20);
  // The stepped base.
  prism(s, { u: -2, v: -2, w: 17, d: 23, h: 1 }, ISO_MARBLE);
  prism(s, { u: -1, v: -1, w: 15, d: 21, h: 1, base: 1 }, ISO_MARBLE, false, 0.8);
  prism(s, { u: 0, v: 0, w: 13, d: 19, h: 1, base: 2 }, ISO_MARBLE, false, 0.8);
  // The cella behind the colonnade, in its shade, with the dark doorway.
  prism(s, { u: 2.5, v: 2.5, w: 8, d: 13.5, h: 9, base: 3 }, { ...ISO_MARBLE, lit: ISO_MARBLE.shade, shade: ISO_MARBLE.core }, false, 0.8);
  s.add(polygon([s.p(5, 16, 3), s.p(8, 16, 3), s.p(8, 16, 9), s.p(5, 16, 9)]), DEEP, null);
  const columns: Pt[] = [];
  for (const u of [1, 4.67, 8.33, 12]) columns.push([u, 18]);
  for (const v of [1, 4.4, 7.8, 11.2, 14.6]) columns.push([12, v]);
  columns.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
  for (const [u, v] of columns) {
    const col = cylinder(s, u, v, 0.95, 9, ISO_MARBLE, { base: 3, shadow: false, width: 0.75 });
    s.add(polygon([[col.cx - col.rx - 0.35, col.topY + 0.6], [col.cx + col.rx + 0.35, col.topY + 0.6], [col.cx + col.rx + 0.35, col.topY - 0.3], [col.cx - col.rx - 0.35, col.topY - 0.3]]), ISO_MARBLE.top, s.ink, 0.6);
  }
  // Entablature, then the pediment on the lit front and the tiled roof plane on the shaded side.
  const eu0 = -0.4, eu1 = 13.4, ev0 = -0.4, ev1 = 19.4, eb = 12, et = 13.8;
  prism(s, { u: eu0, v: ev0, w: eu1 - eu0, d: ev1 - ev0, h: et - eb, base: eb }, ISO_MARBLE, false, 0.8);
  s.add([1.5, 4.5, 7.5, 10.5].flatMap((u) => polyline([s.p(u, ev1, eb + 0.3), s.p(u, ev1, et - 0.5)])), null, ISO_MARBLE.core, 0.6);
  const um = (eu0 + eu1) / 2, rise = 4.4, o = 0.5;
  const ridge0 = s.p(um, ev0 - o, et + rise), ridge1 = s.p(um, ev1 + o, et + rise);
  const eave0 = s.p(eu1 + o, ev0 - o, et - 0.3), eave1 = s.p(eu1 + o, ev1 + o, et - 0.3);
  s.inked([eave1, eave0, [eave0[0], eave0[1] + 0.8], [eave1[0], eave1[1] + 0.8]], ISO_ROOF.core, 0.7);
  s.inked([ridge1, eave1, eave0, ridge0], ISO_ROOF.shade);
  s.add([0.35, 0.7].flatMap((k) => polyline([lerp(ridge1, eave1, k), lerp(ridge0, eave0, k)])), null, ISO_ROOF.core, 0.55, 0.7);
  const pedL = s.p(eu0 - o, ev1 + o, et), pedR = s.p(eu1 + o, ev1 + o, et);
  s.inked([pedL, pedR, ridge1], ISO_MARBLE.lit);
  s.inked([lerp(pedL, ridge1, 0.16), lerp(pedR, ridge1, 0.16), lerp(ridge1, lerp(pedL, pedR, 0.5), 0.24)], ISO_MARBLE.shade, 0.6);
  s.add(polyline([pedL, ridge1, pedR]), null, ISO_MARBLE.top, 0.9);
  s.add(polygon([pedL, pedR, ridge1]), null, s.ink, 0.9);
  return s.art({ width: 56, height: 58, bottom: 60 });
}

/** A low rock mound for the cave and the mine. */
function rockMound(s: Scene, seed: number, look: IsoLook): PeakShape {
  return peak(s, { x: 32, y: 48, w: 56, h: 26, seed, lean: 0.04 }, true, look);
}

/** An opening's outline: blended, open along the sill so it meets the ground without an ink line. */
function sill(s: Scene, look: IsoLook, points: readonly Pt[], fill: string, width: number): void {
  if (look === 'outlined') s.inked(points, fill, width);
  else s.add(polyline(points), fill, s.ink, width);
}

/** An arched opening on the mound's front-left facet, from `s0` to `s1` across it and up to drop `d`. */
function opening(shape: PeakShape, s0: number, s1: number, d: number): { readonly outline: Pt[]; readonly left: Pt; readonly right: Pt; readonly top: Pt } {
  const left = shape.facet(1, 0.97, s0), right = shape.facet(1, 0.97, s1);
  const top = shape.facet(1, d, (s0 + s1) / 2);
  const shoulderL = shape.facet(1, (d + 0.97) / 2 + 0.05, s0 - 0.03), shoulderR = shape.facet(1, (d + 0.97) / 2 + 0.05, s1 + 0.03);
  const outline = [left, ...bezier(shoulderL, [shoulderL[0], top[1]], top, 4), ...bezier(top, [shoulderR[0], top[1]], shoulderR, 4).slice(1), right];
  return { outline, left, right, top };
}

function isoCave(ink: string, look: IsoLook): SymbolArt {
  const s = scene(ink);
  const shape = rockMound(s, 4, look);
  const mouth = opening(shape, 0.12, 0.88, 0.42);
  const centreX = (mouth.left[0] + mouth.right[0]) / 2, base = (mouth.left[1] + mouth.right[1]) / 2;
  const grow = (p: Pt, k: number): Pt => [centreX + (p[0] - centreX) * k, base + (p[1] - base) * k];
  sill(s, look, mouth.outline.map((p) => grow(p, 1.14)), ISO_ROCK.shade, 0.8);
  sill(s, look, mouth.outline, DEEP, 0.8);
  // The far jamb catches a little light; the depth beyond is ink-dark.
  s.flat([...mouth.outline.slice(-5).map((p) => grow(p, 0.98)), ...mouth.outline.slice(-5).reverse().map((p) => [p[0] - 1.6, p[1] + 0.3] as Pt)], ISO_ROCK.core, 0.9);
  s.flat(mouth.outline.map((p) => grow(p, 0.62)), s.ink);
  // Rock teeth hanging from the lip.
  const teeth: PathCommand[] = [];
  for (const t of [0.3, 0.5, 0.68]) {
    const [x, y] = lerp(mouth.outline[4], mouth.outline[8], t);
    teeth.push(...polygon([[x - 0.9, y - 0.4], [x + 0.9, y - 0.4], [x, y + 2]]));
  }
  s.add(teeth, ISO_ROCK.shade, s.ink, 0.5);
  boulder(s, mouth.left[0] - 4, mouth.left[1] + 2, 2.6);
  boulder(s, mouth.right[0] + 3, mouth.right[1] + 3, 1.8);
  return s.art({ width: 58, height: 40, bottom: 57 });
}

function isoMine(ink: string, look: IsoLook): SymbolArt {
  const s = scene(ink);
  const shape = rockMound(s, 9, look);
  const mouth = opening(shape, 0.22, 0.8, 0.45);
  const [l, r, t] = [mouth.left, mouth.right, mouth.top];
  const frame: Pt[] = [l, [l[0] + 0.6, t[1] + 1.2], [r[0] - 0.6, t[1] + 1.2], r];
  sill(s, look, frame, DEEP, 0.7);
  s.flat([[l[0] + 1.4, l[1]], [l[0] + 1.8, t[1] + 2.6], [r[0] - 1.8, t[1] + 2.6], [r[0] - 1.4, r[1]]], s.ink);
  // Timber posts and a lintel, lit on their left faces.
  for (const [x0, x1, top] of [[l[0] - 0.4, l[0] + 1.3, t[1] + 1.2], [r[0] - 1.3, r[0] + 0.4, t[1] + 1.2]] as const) {
    const bottom = x0 < (l[0] + r[0]) / 2 ? l[1] : r[1];
    s.inked([[x0, bottom], [x1, bottom], [x1, top], [x0, top]], TRUNK_LIT, 0.7);
    s.flat([[x0 + (x1 - x0) * 0.55, bottom - 0.3], [x1 - 0.3, bottom - 0.3], [x1 - 0.3, top + 0.3], [x0 + (x1 - x0) * 0.55, top + 0.3]], TRUNK_SHADE);
  }
  s.inked([[l[0] - 1.6, t[1] + 1.6], [r[0] + 1.6, t[1] + 1.6], [r[0] + 1.2, t[1] - 0.6], [l[0] - 1.2, t[1] - 0.6]], ISO_TIMBER.lit, 0.7);
  s.flat([[l[0] - 1.4, t[1] + 1.4], [r[0] + 1.4, t[1] + 1.4], [r[0] + 1.3, t[1] + 0.5], [l[0] - 1.3, t[1] + 0.5]], ISO_TIMBER.shade);
  // Rails running out of the adit, and an ore cart on them.
  const [mu, mv] = groundAt(s, (l[0] + r[0]) / 2, (l[1] + r[1]) / 2);
  const rail = (offset: number): Pt[] => [s.p(mu + offset, mv - 0.5, 0), s.p(mu + offset, mv + 19, 0)];
  s.add([2, 5.5, 9, 12.5, 16, 18.5].flatMap((n) => polyline([s.p(mu - 1, mv + n, 0), s.p(mu + 5.4, mv + n, 0)])), null, ISO_TIMBER.shade, 1.3);
  s.add([...polyline(rail(0.5)), ...polyline(rail(3.9))], null, s.ink, 0.9);
  const cart = { u: mu - 0.9, v: mv + 9, w: 6.2, d: 7, h: 4 };
  prism(s, cart, ISO_TIMBER, true, 0.7);
  s.add([cart.u + 1.5, cart.u + cart.w - 1.5].flatMap((u) => ellipse(...s.p(u, cart.v + cart.d + 0.1, 1.2), 1.5, 1.3)), WINDOW, s.ink, 0.5);
  s.add(polyline([s.p(cart.u, cart.v + cart.d, 1.6), s.p(cart.u + cart.w, cart.v + cart.d, 1.6)]), null, ISO_TIMBER.core, 0.6);
  const [ox, oy] = s.p(cart.u + cart.w / 2, cart.v + cart.d / 2, cart.h);
  const heap = (dx: number, dy: number): Pt => [ox + dx * 1.5, oy + dy * 1.5];
  s.inked([heap(-3.4, 0.9), heap(-2.2, -1.6), heap(-0.3, -2.5), heap(1.8, -1.5), heap(3.4, 0.9), heap(0, 2.4)], ORE, 0.6);
  s.flat([heap(0.2, -2.2), heap(1.8, -1.5), heap(3.3, 0.8), heap(0.6, 1.8)], '#686c73');
  s.add([...ellipse(...heap(-1.2, -0.8), 1.1, 0.8), ...ellipse(...heap(1.2, 0.2), 0.9, 0.65)], GOLD, null);
  return s.art({ width: 58, height: 40, bottom: 58 });
}

function isoBridge(ink: string): SymbolArt {
  const s = scene(ink, 18, 24);
  const length = 30, width = 6, span0 = 9.5, span1 = 20.5, crown = 5.6;
  const deck = (u: number): number => 4 + 4 * Math.sin((Math.PI * u) / length);
  const arch = (u: number): number => crown * Math.sqrt(Math.max(0, 1 - ((u - 15) / ((span1 - span0) / 2)) ** 2));
  // The river running under the arch, its surface rippled.
  s.add([M(s.p(span0 - 1.5, -5)), Q(s.p(15, -7), s.p(span1 + 1.5, -5)), L(s.p(span1 + 1.5, 13)), Q(s.p(15, 15), s.p(span0 - 1.5, 13)), Z], WATER, null, 1, 0.85);
  s.add([[11.5, 10.5], [16, 12], [13, -3.5], [17, -4.5]].flatMap(([u, v]) => polyline([s.p(u, v), s.p(u + 2.5, v)])), null, WATER_LIGHT, 0.8);
  const us = Array.from({ length: 13 }, (_, i) => span0 + ((span1 - span0) * i) / 12);
  // The arch's reflection, then the shadowed soffit seen through the arch.
  s.flat([s.p(span0, width, 0), ...us.map((u) => s.p(u, width, -arch(u) * 0.55)), s.p(span1, width, 0)], s.ink, 0.14);
  s.flat([...us.map((u) => s.p(u, width, arch(u))), ...[...us].reverse().map((u) => s.p(u, 0, arch(u)))], ISO_STONE.core);
  const e = 8 * HEIGHT_SCALE * 0.5;
  s.shadowPolygon([s.p(0, width), s.p(length, width), s.p(length + e, width - e * 0.15), s.p(length + e, -e * 0.15), s.p(length, 0)]);
  const along = Array.from({ length: 16 }, (_, i) => (length * i) / 15);
  const parapet = 1.1;
  // The end face, the road and the far parapet.
  s.inked([s.p(length, width, 0), s.p(length, 0, 0), s.p(length, 0, deck(length) + parapet), s.p(length, width, deck(length) + parapet)], ISO_STONE.shade, 0.9);
  s.inked([...along.map((u) => s.p(u, 0.8, deck(u))), ...[...along].reverse().map((u) => s.p(u, width, deck(u)))], ISO_STONE.top, 0.8);
  s.inked([...along.map((u) => s.p(u, 0.8, deck(u))), ...[...along].reverse().map((u) => s.p(u, 0.8, deck(u) + parapet))], ISO_STONE.lit, 0.7);
  s.inked([...along.map((u) => s.p(u, 0, deck(u) + parapet)), ...[...along].reverse().map((u) => s.p(u, 0.8, deck(u) + parapet))], ISO_STONE.top, 0.6);
  // The lit face with the arch cut out of it.
  s.inked([
    s.p(0, width, 0), s.p(span0, width, 0), ...us.map((u) => s.p(u, width, arch(u))), s.p(span1, width, 0), s.p(length, width, 0),
    ...[...along].reverse().map((u) => s.p(u, width, deck(u) + parapet)),
  ], ISO_STONE.lit, 0.9);
  s.inked([...along.map((u) => s.p(u, width - 0.8, deck(u) + parapet)), ...[...along].reverse().map((u) => s.p(u, width, deck(u) + parapet))], ISO_STONE.top, 0.6);
  // The deck's edge: a string course of dressed stone along the face.
  s.inked([...along.map((u) => s.p(u, width + 0.25, deck(u) - 0.1)), ...[...along].reverse().map((u) => s.p(u, width + 0.25, deck(u) - 0.9))], ISO_STONE.top, 0.6);
  // Voussoirs round the arch and a keystone.
  const ring: PathCommand[] = [];
  const radius = (span1 - span0) / 2;
  for (let i = 1; i < 10; i++) {
    const a = (Math.PI * i) / 10;
    const at = (k: number): Pt => s.p(15 - Math.cos(a) * radius * k, width, Math.sin(a) * crown * k);
    ring.push(...polyline([at(1), at(1.28)]));
  }
  ring.push(...polyline(Array.from({ length: 13 }, (_, i) => s.p(15 - Math.cos((Math.PI * i) / 12) * radius * 1.28, width, Math.sin((Math.PI * i) / 12) * crown * 1.28))));
  s.add(ring, null, ISO_STONE.core, 0.5, 0.85);
  s.inked([s.p(14.3, width, crown - 0.1), s.p(15.7, width, crown - 0.1), s.p(16, width, crown + 1.7), s.p(14, width, crown + 1.7)], ISO_STONE.top, 0.6);
  return s.art({ width: 60, height: 44, bottom: 56 });
}

/** A palm at the design-box point (x, y): a curved ringed trunk and a crown of drooping fronds. */
function palm(s: Scene, x: number, y: number, k: number, lean: number): void {
  const height = 26 * k;
  const crown: Pt = [x + lean * k, y - height];
  s.shadowEllipse(x + 9 * k, y + 0.6 * k, 10 * k, 2.6 * k);
  const control: Pt = [x + lean * k * 0.1, y - height * 0.55];
  const spine = bezier([x, y], control, crown, 8);
  const half = (i: number): number => (1.5 - (0.7 * i) / 8) * k;
  s.inked([...spine.map(([px, py], i): Pt => [px - half(i), py]), ...[...spine].reverse().map(([px, py], i): Pt => [px + half(8 - i), py])], TRUNK_LIT, 0.7);
  s.flat([...spine.map(([px, py]): Pt => [px + 0.15 * k, py]), ...[...spine].reverse().map(([px, py], i): Pt => [px + half(8 - i) - 0.25 * k, py])], TRUNK_SHADE);
  s.add(spine.slice(1, -1).flatMap(([px, py], i) => polyline([[px - half(i + 1), py + 0.4 * k], [px + half(i + 1), py - 0.4 * k]])), null, ISO_TIMBER.core, 0.45, 0.8);
  const frond = (angle: number, length: number, droop: number, tone: readonly [string, string]): void => {
    const tip: Pt = [crown[0] + Math.cos(angle) * length * k * 1.12, crown[1] + Math.sin(angle) * length * k * 0.66 + droop * k];
    const mid: Pt = [(crown[0] + tip[0]) / 2, (crown[1] + tip[1]) / 2 - Math.abs(Math.cos(angle)) * 3.4 * k];
    const nx = -(tip[1] - crown[1]), ny = tip[0] - crown[0], n = Math.hypot(nx, ny) || 1;
    const wide = 3.8 * k;
    const upper: Pt = [mid[0] + (nx / n) * wide, mid[1] + (ny / n) * wide], lower: Pt = [mid[0] - (nx / n) * wide * 0.5, mid[1] - (ny / n) * wide * 0.5];
    s.add([M(crown), Q(upper, tip), Q(lower, crown), Z], tone[0], s.ink, 0.6);
    s.add([M(crown), Q(mid, tip), Q(lower, crown), Z], tone[1], null);
  };
  const back: readonly [string, string] = [ISO_LEAF.shade, ISO_LEAF.core];
  const lit: readonly [string, string] = [ISO_LEAF.top, ISO_LEAF.lit];
  const side: readonly [string, string] = [ISO_LEAF.lit, ISO_LEAF.shade];
  frond(-Math.PI * 0.72, 9.5, 0, back);
  frond(-Math.PI * 0.5, 8.5, -0.5, back);
  frond(-Math.PI * 0.26, 10, 0, back);
  frond(-Math.PI * 0.94, 12, 4.5, lit);
  frond(-Math.PI * 0.04, 12, 5, side);
  frond(Math.PI * 0.78, 11, 7, lit);
  frond(Math.PI * 0.5, 7, 7.5, lit);
  frond(Math.PI * 0.2, 11, 7.5, side);
  s.add([...ellipse(crown[0] - 0.8 * k, crown[1] + 1.2 * k, 0.9 * k, 0.9 * k), ...ellipse(crown[0] + 0.9 * k, crown[1] + 1.4 * k, 0.9 * k, 0.9 * k)], TRUNK_SHADE, s.ink, 0.5);
}

function isoOasis(ink: string): SymbolArt {
  const s = scene(ink, 32, 44);
  const cx = 32, cy = 46;
  // The sand rim: a low disc with its lit edge, and the pool sunk into it.
  s.shadowEllipse(cx + 3, cy + 2.6, 28, 11);
  s.add(ellipse(cx, cy + 1.5, 27, 11), ISO_SAND.shade, s.ink, 0.9);
  s.add(ellipse(cx, cy, 27, 11), ISO_SAND.lit, s.ink, 0.9);
  s.add(ellipse(cx - 8, cy - 4.2, 12, 3.2, -0.08), ISO_SAND.top, null, 1, 0.8);
  s.add(ellipse(cx + 2, cy + 1, 19, 7.4), ISO_SAND.core, null, 1, 0.55);
  s.add(ellipse(cx + 2, cy + 1.4, 18.4, 7), WATER, s.ink, 0.8);
  // The far bank shades the water near it.
  s.add([M(ellipsePoint(cx + 2, cy + 1.4, 18.4, 7, Math.PI)), Q([cx + 2, cy - 10.2], ellipsePoint(cx + 2, cy + 1.4, 18.4, 7, 0)), Q([cx + 2, cy - 1.6], ellipsePoint(cx + 2, cy + 1.4, 18.4, 7, Math.PI)), Z], WATER_DEEP, null);
  s.add([...polyline([[cx - 6, cy + 3], [cx + 1, cy + 3]]), ...polyline([[cx + 5, cy + 4.4], [cx + 10, cy + 4.4]]), ...polyline([[cx + 7, cy + 0.6], [cx + 11, cy + 0.6]])], null, WATER_LIGHT, 0.8);
  // Reeds at the water's edge.
  s.add([[cx - 15, cy + 2.6], [cx + 18, cy + 3.4], [cx - 12, cy + 5.6]].flatMap(([x, y]) => [...polyline([[x, y], [x - 0.8, y - 3]]), ...polyline([[x + 0.6, y], [x + 0.9, y - 3.6]]), ...polyline([[x + 1.2, y], [x + 2.1, y - 2.6]])]), null, ISO_LEAF.shade, 0.8);
  palm(s, cx + 14, cy - 5.5, 1.1, 3.5);
  palm(s, cx - 15, cy - 3.5, 1.25, -4);
  palm(s, cx - 9, cy + 8, 0.9, 2.5);
  return s.art({ width: 60, height: 60, bottom: 61 });
}

export type IsoLandmarkKind = 'iso-tower' | 'iso-bastion' | 'iso-ruins' | 'iso-temple' | 'iso-cave' | 'iso-cave-outlined' | 'iso-mine' | 'iso-mine-outlined' | 'iso-bridge' | 'iso-oasis';

export function createIsoLandmarkArt(ink: string): Readonly<Record<IsoLandmarkKind, SymbolArt>> {
  return {
    'iso-tower': isoTower(ink),
    'iso-bastion': isoBastion(ink),
    'iso-ruins': isoRuins(ink),
    'iso-temple': isoTemple(ink),
    'iso-cave': isoCave(ink, 'blended'),
    'iso-cave-outlined': isoCave(ink, 'outlined'),
    'iso-mine': isoMine(ink, 'blended'),
    'iso-mine-outlined': isoMine(ink, 'outlined'),
    'iso-bridge': isoBridge(ink),
    'iso-oasis': isoOasis(ink),
  };
}
