import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';

/**
 * The 3D symbols: isometric (2:1) settlements and sculpted trees, all lit from the upper left. Every
 * volume has a lit face, a shaded face and a darker core, and each symbol starts with one translucent
 * ground shadow cast to the lower right. Pure TypeScript vector data in the 64 x 64 design box.
 */

export type Pt = readonly [number, number];

/** A lit face, a shaded face and a darker core (and the top, for flat-topped volumes). */
export interface IsoTone {
  readonly top: string;
  readonly lit: string;
  readonly shade: string;
  readonly core: string;
}

export const ISO_WALL: IsoTone = { top: '#f7eed6', lit: '#f0e2c0', shade: '#bea782', core: '#8c7656' };
export const ISO_STONE: IsoTone = { top: '#ece7dc', lit: '#d6cfbf', shade: '#9c9384', core: '#6e665a' };
export const ISO_ROOF: IsoTone = { top: '#e08a5e', lit: '#cc6a43', shade: '#8f3e27', core: '#62281a' };
export const ISO_SLATE: IsoTone = { top: '#a3b2c4', lit: '#8494aa', shade: '#535f72', core: '#363f4d' };
export const ISO_TIMBER: IsoTone = { top: '#c49a68', lit: '#a97b4b', shade: '#714f2f', core: '#4a321d' };
export const ISO_BRICK: IsoTone = { top: '#3a2f27', lit: '#b8684b', shade: '#7c412d', core: '#55291b' };
/** Sculpted foliage: highlight cap, body, underside and the deep core between crowns. */
export const ISO_LEAF: IsoTone = { top: '#a9d25e', lit: '#5f9a3a', shade: '#3c7330', core: '#2a5625' };
/** Lobes on the crown's far (right) side sit a step deeper in the shade. */
const ISO_LEAF_FAR: IsoTone = { top: '#93c055', lit: '#548e35', shade: '#356a2c', core: '#264f22' };
export const ISO_NEEDLE: IsoTone = { top: '#86c27a', lit: '#4f9050', shade: '#2f6239', core: '#22482b' };
export const TRUNK_LIT = '#8a6440';
export const TRUNK_SHADE = '#5a3e25';
const ISO_QUAY: IsoTone = { top: '#cdc2aa', lit: '#b7aa90', shade: '#857a66', core: '#5e5547' };
const ISO_LIGHTHOUSE: IsoTone = { top: '#ffffff', lit: '#f4efe4', shade: '#bdb5a6', core: '#8d8578' };
const LANTERN_SHADE = '#c9a24e';
export const WINDOW = '#3a2f27';
export const GLASS = '#f3d27a';
const PAVING = '#d8c9a6';
export const WATER = '#7d9bb0';
export const WATER_LIGHT = '#b9d0dc';
export const SAIL = '#f3ead6';
export const SAIL_SHADE = '#cdbf9f';
/** The ground shadow's alpha; one path per symbol, so overlapping shadows never darken each other. */
export const ISO_SHADOW_OPACITY = 0.24;
/**
 * The stacked layers of a soft ground shadow (the 3D terrain), widest and faintest first; together at most
 * about 0.22, so the shadow reads as shading on the ground. Each layer is one path, like the hard shadow.
 */
export const ISO_SOFT_SHADOW_OPACITIES = [0.07, 0.08, 0.09] as const;
/** Translucent ink for ambient occlusion under eaves and between volumes. */
const OCCLUSION_OPACITY = 0.2;

export const HEIGHT_SCALE = 1.4;
export const round = (n: number): number => Math.round(n * 100) / 100;
export const M = (p: Pt): PathCommand => ['M', round(p[0]), round(p[1])];
export const L = (p: Pt): PathCommand => ['L', round(p[0]), round(p[1])];
export const Q = (c: Pt, p: Pt): PathCommand => ['Q', round(c[0]), round(c[1]), round(p[0]), round(p[1])];
export const Z: PathCommand = ['Z'];
export const down = (p: Pt, t: number): Pt => [p[0], p[1] + t];

export function polygon(points: readonly Pt[]): PathCommand[] {
  return [M(points[0]), ...points.slice(1).map(L), Z];
}

export function polyline(points: readonly Pt[]): PathCommand[] {
  return [M(points[0]), ...points.slice(1).map(L)];
}

function signedArea(points: readonly Pt[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i], [x1, y1] = points[(i + 1) % points.length];
    area += x0 * y1 - x1 * y0;
  }
  return area / 2;
}

/** Points of an ellipse arc from angle a0 to a1 (radians, y down), rotated by rot about its centre. */
export function ellipsePoint(cx: number, cy: number, rx: number, ry: number, a: number, rot = 0): Pt {
  const x = rx * Math.cos(a), y = ry * Math.sin(a);
  return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)];
}

/** Quadratic segments along an ellipse arc (each at most 45 degrees), starting after the arc's first point. */
export function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, rot = 0): PathCommand[] {
  const steps = Math.max(1, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 4)));
  const step = (a1 - a0) / steps;
  const k = 1 / Math.cos(step / 2);
  const commands: PathCommand[] = [];
  for (let i = 0; i < steps; i++) {
    const mid = a0 + step * (i + 0.5);
    commands.push(Q(ellipsePoint(cx, cy, rx * k, ry * k, mid, rot), ellipsePoint(cx, cy, rx, ry, a0 + step * (i + 1), rot)));
  }
  return commands;
}

export function ellipse(cx: number, cy: number, rx: number, ry: number, rot = 0): PathCommand[] {
  return [M(ellipsePoint(cx, cy, rx, ry, 0, rot)), ...arc(cx, cy, rx, ry, 0, Math.PI * 2, rot), Z];
}

/** Collects one symbol's shapes and ground shadows; the shadows become its first shape. */
export class Scene {
  private readonly shadows: PathCommand[] = [];
  private readonly softShadows: PathCommand[][] = ISO_SOFT_SHADOW_OPACITIES.map(() => []);
  readonly shapes: SymbolShape[] = [];

  constructor(readonly ink: string, private readonly ox = 32, private readonly oy = 30) {}

  /**
   * Projects ground coordinates (u to the lower right, v to the lower left) and height h; heights are
   * drawn a little taller than true isometric, like a tabletop model seen from a low angle.
   */
  p(u: number, v: number, h = 0): Pt {
    return [this.ox + u - v, this.oy + (u + v) / 2 - h * HEIGHT_SCALE];
  }

  add(path: PathCommand[], fill: string | null, stroke: string | null, width = 1, opacity?: number): void {
    const shape: SymbolShape = { path, fill, stroke, width };
    this.shapes.push(opacity === undefined ? shape : { ...shape, opacity });
  }

  /** A shape outlined in ink. */
  inked(points: readonly Pt[], fill: string, width = 0.9): void {
    this.add(polygon(points), fill, this.ink, width);
  }

  /** An unstroked fill. */
  flat(points: readonly Pt[], fill: string, opacity?: number): void {
    this.add(polygon(points), fill, null, 1, opacity);
  }

  /** Translucent ink: occlusion under eaves and in creases. */
  occlude(paths: PathCommand[]): void {
    if (paths.length) this.add(paths, this.ink, null, 1, OCCLUSION_OPACITY);
  }

  shadowPolygon(points: readonly Pt[]): void {
    this.shadows.push(...polygon(signedArea(points) < 0 ? [...points].reverse() : points));
  }

  /** A soft ground shadow: one polygon per layer of ISO_SOFT_SHADOW_OPACITIES, widest first. */
  softShadow(layers: readonly (readonly Pt[])[]): void {
    layers.forEach((points, k) => this.softShadows[k].push(...polygon(signedArea(points) < 0 ? [...points].reverse() : points)));
  }

  /** A ground shadow, or on a raised surface (drawn after it) a translucent occlusion. */
  castShadow(points: readonly Pt[], raised: boolean): void {
    if (raised) this.occlude(polygon(points));
    else this.shadowPolygon(points);
  }

  shadowEllipse(cx: number, cy: number, rx: number, ry: number): void {
    this.shadows.push(...ellipse(cx, cy, rx, ry));
  }

  /**
   * The art, shadows first: the hard shadow (left out when only soft shadows were cast), then the soft
   * shadow layers. With a fit, the drawing is scaled uniformly (line widths kept) to fill at most
   * width x height, centred across the box and standing on y = bottom.
   */
  art(fit?: { readonly width: number; readonly height: number; readonly bottom: number }): SymbolArt {
    const soft = this.softShadows.flatMap((path, k): SymbolShape[] => path.length ? [{ path, fill: this.ink, stroke: null, opacity: ISO_SOFT_SHADOW_OPACITIES[k] }] : []);
    const hard: SymbolShape[] = this.shadows.length || !soft.length ? [{ path: this.shadows, fill: this.ink, stroke: null, opacity: ISO_SHADOW_OPACITY }] : [];
    const art: SymbolShape[] = [...hard, ...soft, ...this.shapes];
    if (!fit) return art;
    const xs: number[] = [], ys: number[] = [];
    for (const item of art) for (const command of item.path) for (let i = 1; i + 1 < command.length; i += 2) {
      xs.push(command[i] as number);
      ys.push(command[i + 1] as number);
    }
    const minX = Math.min(...xs), maxX = Math.max(...xs), maxY = Math.max(...ys);
    const k = Math.min(fit.width / (maxX - minX), fit.height / (maxY - Math.min(...ys)));
    const mid = (minX + maxX) / 2;
    const move = (command: PathCommand): PathCommand => command.map((value, i) => typeof value === 'number'
      ? round(i % 2 === 1 ? 32 + (value - mid) * k : fit.bottom - (maxY - value) * k) : value) as unknown as PathCommand;
    return art.map((item) => ({ ...item, path: item.path.map(move) }));
  }
}

/** Ground shadow of a block standing on (u0..u1, v0..v1), cast to the lower right by its height. */
export function blockShadow(s: Scene, u0: number, v0: number, u1: number, v1: number, height: number, base = 0): void {
  const e = height * HEIGHT_SCALE * 0.5;
  s.castShadow([s.p(u0, v0, base), s.p(u1 + e, v0 - e * 0.15, base), s.p(u1 + e, v1 - e * 0.15, base), s.p(u1, v1, base), s.p(u0, v1, base)], base > 0);
}

export interface Block {
  readonly u: number;
  readonly v: number;
  readonly w: number;
  readonly d: number;
  readonly h: number;
  readonly base?: number;
}

/** A flat-topped prism: top, lit +v face and shaded +u face. */
export function prism(s: Scene, b: Block, tone: IsoTone, shadow = true, width = 0.9): void {
  const { u, v, w, d, h } = b, base = b.base ?? 0, u1 = u + w, v1 = v + d, top = base + h;
  if (shadow) blockShadow(s, u, v, u1, v1, h, base);
  s.inked([s.p(u, v1, base), s.p(u1, v1, base), s.p(u1, v1, top), s.p(u, v1, top)], tone.lit, width);
  s.inked([s.p(u1, v1, base), s.p(u1, v, base), s.p(u1, v, top), s.p(u1, v1, top)], tone.shade, width);
  s.inked([s.p(u, v, top), s.p(u1, v, top), s.p(u1, v1, top), s.p(u, v1, top)], tone.top, width);
}

/** Crenellations along the top of a wall prism: merlons as small prisms. */
export function merlons(s: Scene, b: Block, along: 'u' | 'v', tone: IsoTone): void {
  const top = (b.base ?? 0) + b.h;
  const length = along === 'u' ? b.w : b.d;
  const count = Math.max(2, Math.round(length / 2.6));
  const size = length / (count * 2 - 1);
  const items: Block[] = [];
  for (let i = 0; i < count; i++) {
    const at = i * size * 2;
    items.push(along === 'u'
      ? { u: b.u + at, v: b.v, w: size, d: b.d, h: 1.4, base: top }
      : { u: b.u, v: b.v + at, w: b.w, d: size, h: 1.4, base: top });
  }
  for (const item of items) prism(s, item, tone, false, 0.7);
}

interface House extends Block {
  readonly rise: number;
  readonly ridge: 'u' | 'v';
  readonly roof: 'gable' | 'hip';
  readonly wall?: IsoTone;
  readonly tiles?: IsoTone;
  readonly windows?: number;
  readonly door?: boolean;
  readonly chimney?: boolean;
  readonly lit?: boolean;
}

/** Window and door insets on a wall plane: along u at v = const, or along v at u = const. */
function insets(s: Scene, wall: 'lit' | 'shade', b: Block, count: number, door: boolean, glow: boolean): PathCommand[] {
  const { u, v, w, d, h } = b, base = b.base ?? 0;
  const length = wall === 'lit' ? w : d;
  const at = (t: number, height: number): Pt => wall === 'lit' ? s.p(u + t, v + d, base + height) : s.p(u + w, v + d - t, base + height);
  const paths: PathCommand[] = [];
  const glass: PathCommand[] = [];
  const size = Math.min(1.3, length / (count * 2.2 + 0.5));
  const sill = Math.max(1.2, Math.min(h * 0.42, h - 2.6));
  for (let i = 0; i < count; i++) {
    if (door && wall === 'lit' && i === Math.floor(count / 2)) continue;
    const t = (length * (i + 0.5)) / count - size / 2;
    const window = [at(t, sill), at(t + size, sill), at(t + size, sill + size * 1.35), at(t, sill + size * 1.35)];
    paths.push(...polygon(window));
    if (glow && i % 2 === 0) glass.push(...polygon([at(t + size * 0.15, sill + 0.15), at(t + size * 0.5, sill + 0.15), at(t + size * 0.5, sill + size * 0.75), at(t + size * 0.15, sill + size * 0.75)]));
  }
  if (door && wall === 'lit') {
    const t = (length * (Math.floor(count / 2) + 0.5)) / count - 0.8;
    paths.push(...polygon([at(t, 0), at(t + 1.6, 0), at(t + 1.6, Math.min(2.6, h - 1.2)), at(t + 0.8, Math.min(3, h - 0.9)), at(t, Math.min(2.6, h - 1.2))]));
  }
  if (paths.length) s.add(paths, WINDOW, null);
  return glass;
}

/** A house: walls, eave occlusion, windows, a gable or hipped roof with its edge, and a chimney. */
function house(s: Scene, b: House): void {
  const wall = b.wall ?? ISO_WALL, tiles = b.tiles ?? ISO_ROOF;
  const { u, v, w, d, h, rise } = b, base = b.base ?? 0;
  const u1 = u + w, v1 = v + d, top = base + h, hr = top + rise;
  const o = 0.7, t = 0.8;
  blockShadow(s, u, v, u1, v1, h + rise * 0.75, base);
  const gableU = b.ridge === 'u' && b.roof === 'gable';
  const gableV = b.ridge === 'v' && b.roof === 'gable';
  // Walls: the +v face is lit, the +u face shaded; a gable end rises on the face across the ridge.
  s.inked([s.p(u, v1, base), s.p(u1, v1, base), s.p(u1, v1, top), ...(gableV ? [s.p(u + w / 2, v1, hr)] : []), s.p(u, v1, top)], wall.lit);
  s.inked([s.p(u1, v1, base), s.p(u1, v, base), s.p(u1, v, top), ...(gableU ? [s.p(u1, v + d / 2, hr)] : []), s.p(u1, v1, top)], wall.shade);
  const band = Math.min(1.1, h * 0.25);
  s.occlude([
    ...polygon([s.p(u, v1, top), s.p(u1, v1, top), s.p(u1, v1, top - band), s.p(u, v1, top - band)]),
    ...polygon([s.p(u1, v1, top), s.p(u1, v, top), s.p(u1, v, top - band), s.p(u1, v1, top - band)]),
  ]);
  const glass = [
    ...insets(s, 'lit', b, b.windows ?? Math.max(1, Math.round(w / 3.2)), b.door ?? true, b.lit ?? false),
    ...insets(s, 'shade', b, Math.max(1, Math.round(d / 4)), false, false),
  ];
  if (glass.length) s.add(glass, GLASS, null);
  if (b.ridge === 'u') {
    const vm = v + d / 2, slope = rise / (d / 2), he = top - o * slope;
    const ue0 = u - o, ue1 = u1 + o, ve0 = v - o, ve1 = v1 + o;
    const e0 = s.p(ue0, ve1, he), e1 = s.p(ue1, ve1, he), back = s.p(ue1, ve0, he);
    const inset = b.roof === 'hip' ? d / 2 + o : 0;
    const r0 = s.p(ue0 + inset, vm, hr), r1 = s.p(ue1 - inset, vm, hr);
    // Roof edge: the boards' thickness along the eave and up the end, in the shaded tone.
    s.inked(b.roof === 'gable'
      ? [e0, e1, r1, back, down(back, t), down(r1, t), down(e1, t), down(e0, t)]
      : [e0, e1, back, down(back, t), down(e1, t), down(e0, t)], tiles.core, 0.8);
    if (b.roof === 'hip') s.inked([e1, back, r1], tiles.shade);
    s.inked([e0, e1, r1, r0], tiles.lit);
    tileCourses(s, (k) => [s.p(ue0 + inset * k, vm + (ve1 - vm) * (1 - k), hr - rise * (1 - k)), s.p(ue1 - inset * k, vm + (ve1 - vm) * (1 - k), hr - rise * (1 - k))], tiles);
    s.add(polyline([r0, r1]), null, tiles.top, 0.9);
    if (b.chimney) chimney(s, u + w * 0.68, vm, hr, slope, 'u');
  } else {
    const um = u + w / 2, slope = rise / (w / 2), he = top - o * slope;
    const ue0 = u - o, ue1 = u1 + o, ve0 = v - o, ve1 = v1 + o;
    const e0 = s.p(ue0, ve1, he), e1 = s.p(ue1, ve1, he), back = s.p(ue1, ve0, he);
    const inset = b.roof === 'hip' ? w / 2 + o : 0;
    const r0 = s.p(um, ve0 + inset, hr), r1 = s.p(um, ve1 - inset, hr);
    s.inked(b.roof === 'gable'
      ? [e0, r1, e1, back, down(back, t), down(e1, t), down(r1, t), down(e0, t)]
      : [e0, e1, back, down(back, t), down(e1, t), down(e0, t)], tiles.core, 0.8);
    if (b.roof === 'hip') s.inked([e0, e1, r1], tiles.lit);
    s.inked([e1, back, r0, r1], tiles.shade);
    tileCourses(s, (k) => [s.p(um + (ue1 - um) * (1 - k), ve1 - inset * k, hr - rise * (1 - k)), s.p(um + (ue1 - um) * (1 - k), ve0 + inset * k, hr - rise * (1 - k))], tiles, true);
    s.add(polyline([r0, r1]), null, tiles.top, 0.9);
    if (b.chimney) chimney(s, um, v + d * 0.3, hr, slope, 'v');
  }
}

/** Faint tile courses across a roof plane, parallel to its eave. */
function tileCourses(s: Scene, course: (k: number) => [Pt, Pt], tiles: IsoTone, shaded = false): void {
  const lines: PathCommand[] = [];
  for (const k of [0.38, 0.7]) lines.push(...polyline(course(k)));
  s.add(lines, null, shaded ? tiles.core : tiles.shade, 0.55, 0.7);
}

/** A chimney straddling the ridge at (cu, cv); its faces stand on the two roof planes. */
function chimney(s: Scene, cu: number, cv: number, hr: number, slope: number, ridge: 'u' | 'v'): void {
  const half = 0.75, u0 = cu - half, u1 = cu + half, v0 = cv - half, v1 = cv + half, top = hr + 2.2;
  const foot = hr - half * slope;
  const litFoot = ridge === 'u' ? [s.p(u0, v1, foot), s.p(u1, v1, foot)] : [s.p(u0, v1, foot), s.p(cu, v1, hr), s.p(u1, v1, foot)];
  const shadeFoot = ridge === 'u' ? [s.p(u1, v1, foot), s.p(u1, cv, hr), s.p(u1, v0, foot)] : [s.p(u1, v1, foot), s.p(u1, v0, foot)];
  s.inked([...litFoot, s.p(u1, v1, top), s.p(u0, v1, top)], ISO_BRICK.lit, 0.8);
  s.inked([...shadeFoot, s.p(u1, v0, top), s.p(u1, v1, top)], ISO_BRICK.shade, 0.8);
  s.inked([s.p(u0, v0, top), s.p(u1, v0, top), s.p(u1, v1, top), s.p(u0, v1, top)], ISO_BRICK.top, 0.8);
}

/** A round tower: lit and shaded body with a darker core, optional slit windows and a conical roof. */
export function roundTower(s: Scene, u: number, v: number, r: number, h: number, wallTone: IsoTone, roof: IsoTone | null, cone: number, base = 0): void {
  const [cx, cy] = s.p(u, v, base);
  const rx = r * Math.SQRT2, ry = rx / 2, topY = s.p(u, v, base + h)[1];
  const e = (h * HEIGHT_SCALE + cone * 0.6) * 0.5;
  s.castShadow([[cx - rx, cy], [cx + e - rx * 0.2, cy + e / 2 - ry], [cx + e + rx, cy + e / 2], [cx + e, cy + e / 2 + ry], [cx, cy + ry]], base > 0);
  const bodyPath = (x0: number, x1: number): Pt[] => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 12; i++) {
      const x = x0 + ((x1 - x0) * i) / 12;
      pts.push([x, topY + ry * Math.sqrt(Math.max(0, 1 - ((x - cx) / rx) ** 2))]);
    }
    for (let i = 12; i >= 0; i--) {
      const x = x0 + ((x1 - x0) * i) / 12;
      pts.push([x, cy + ry * Math.sqrt(Math.max(0, 1 - ((x - cx) / rx) ** 2))]);
    }
    return pts.reverse();
  };
  s.flat(bodyPath(cx - rx, cx + rx), wallTone.lit);
  s.flat(bodyPath(cx + rx * 0.12, cx + rx), wallTone.shade);
  s.flat(bodyPath(cx + rx * 0.5, cx + rx * 0.9), wallTone.core, 0.55);
  s.flat(bodyPath(cx - rx * 0.72, cx - rx * 0.4), wallTone.top, 0.8);
  s.add(polygon(bodyPath(cx - rx, cx + rx)), null, s.ink, 0.9);
  const slit = Math.min(2.2, h * 0.22);
  s.add([...polygon([[cx - rx * 0.3, topY + h * 0.45], [cx - rx * 0.3 + 0.9, topY + h * 0.45], [cx - rx * 0.3 + 0.9, topY + h * 0.45 + slit], [cx - rx * 0.3, topY + h * 0.45 + slit]])], WINDOW, null);
  if (roof) coneRoof(s, cx, topY, rx + 0.9, cone, roof);
}

/** A cone over the ellipse centred at (cx, cy): lit left, shaded right, a darker core and a highlight. */
export function coneRoof(s: Scene, cx: number, cy: number, rx: number, height: number, tone: IsoTone): void {
  const ry = rx / 2, apex: Pt = [cx, cy - height];
  const at = (f: number): Pt => [cx + rx * f, cy + ry * Math.sqrt(Math.max(0, 1 - f * f))];
  const rim = (f0: number, f1: number): Pt[] => Array.from({ length: 9 }, (_, i) => at(f0 + ((f1 - f0) * i) / 8));
  s.flat([apex, ...rim(-1, 1)], tone.lit);
  s.flat([apex, ...rim(0.1, 1)], tone.shade);
  s.flat([apex, ...rim(0.55, 0.92)], tone.core, 0.6);
  s.flat([apex, ...rim(-0.75, -0.45)], tone.top, 0.85);
  s.add(polygon([apex, ...rim(-1, 1)]), null, s.ink, 0.9);
}

/** A pyramid roof over a square: lit +v triangle and shaded +u triangle. */
function pyramidRoof(s: Scene, u: number, v: number, w: number, d: number, base: number, height: number, tone: IsoTone): void {
  const o = 0.6, u0 = u - o, v0 = v - o, u1 = u + w + o, v1 = v + d + o;
  const apex = s.p(u + w / 2, v + d / 2, base + height);
  s.inked([s.p(u1, v1, base), s.p(u1, v0, base), apex], tone.shade);
  s.inked([s.p(u0, v1, base), s.p(u1, v1, base), apex], tone.lit);
  s.occlude(polygon([s.p(u0, v1, base), s.p(u1, v1, base), s.p(u1, v1, base - 0.8), s.p(u0, v1, base - 0.8)]));
}

/** A square tower: prism walls with a window and a pyramid roof or spire. */
function squareTower(s: Scene, b: Block, spire: number, wallTone: IsoTone, roof: IsoTone): void {
  const top = (b.base ?? 0) + b.h;
  blockShadow(s, b.u, b.v, b.u + b.w, b.v + b.d, b.h + spire * 0.5, b.base ?? 0);
  s.inked([s.p(b.u, b.v + b.d, b.base ?? 0), s.p(b.u + b.w, b.v + b.d, b.base ?? 0), s.p(b.u + b.w, b.v + b.d, top), s.p(b.u, b.v + b.d, top)], wallTone.lit);
  s.inked([s.p(b.u + b.w, b.v + b.d, b.base ?? 0), s.p(b.u + b.w, b.v, b.base ?? 0), s.p(b.u + b.w, b.v, top), s.p(b.u + b.w, b.v + b.d, top)], wallTone.shade);
  const m = b.w / 2;
  s.add([
    ...polygon([s.p(b.u + m - 0.5, b.v + b.d, top - 3.2), s.p(b.u + m + 0.5, b.v + b.d, top - 3.2), s.p(b.u + m + 0.5, b.v + b.d, top - 1.4), s.p(b.u + m, b.v + b.d, top - 1), s.p(b.u + m - 0.5, b.v + b.d, top - 1.4)]),
    ...polygon([s.p(b.u + b.w, b.v + b.d / 2 + 0.5, top - 3.2), s.p(b.u + b.w, b.v + b.d / 2 - 0.5, top - 3.2), s.p(b.u + b.w, b.v + b.d / 2 - 0.5, top - 1.4), s.p(b.u + b.w, b.v + b.d / 2 + 0.5, top - 1.4)]),
  ], WINDOW, null);
  pyramidRoof(s, b.u, b.v, b.w, b.d, top, spire, roof);
}

/** A paved patch of ground (square or quay surface) without a shadow. */
function paving(s: Scene, u0: number, v0: number, u1: number, v1: number, fill = PAVING, opacity = 0.85): void {
  s.add(polygon([s.p(u0, v0), s.p(u1, v0), s.p(u1, v1), s.p(u0, v1)]), fill, null, 1, opacity);
}

function well(s: Scene, u: number, v: number): void {
  roundTower(s, u, v, 1.3, 1.6, ISO_STONE, null, 0);
  const [cx, cy] = s.p(u, v, 1.6);
  s.add(ellipse(cx, cy, 1.84, 0.92), WATER, s.ink, 0.7);
  s.add(polyline([[cx - 1.5, cy], [cx - 1.5, cy - 3.2]]), null, ISO_TIMBER.shade, 0.8);
  s.add(polyline([[cx + 1.5, cy], [cx + 1.5, cy - 3.2]]), null, ISO_TIMBER.shade, 0.8);
  s.inked([[cx - 2.4, cy - 3], [cx, cy - 4.6], [cx + 2.4, cy - 3], [cx, cy - 2.2]], ISO_ROOF.lit, 0.7);
  s.flat([[cx, cy - 4.6], [cx + 2.4, cy - 3], [cx, cy - 2.2]], ISO_ROOF.shade);
}

// ---------------------------------------------------------------------------------------------- trees

interface Lobe {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/**
 * One sculpted lobe on top of the crown's silhouette: body, underside crescent with its deeper core,
 * and a highlight cap with a glint. Its body is inset by half the outline, so the silhouette's ink stays.
 */
function lobe(s: Scene, { x, y, r }: Lobe, leaf: IsoTone, outline: number): void {
  const inner = r - outline / 2, ry = 0.94;
  s.add(ellipse(x, y, inner, inner * ry), leaf.lit, null);
  const crescent = (a0: number, a1: number, depth: number, fill: string): void => {
    const p0 = ellipsePoint(x, y, inner, inner * ry, a0), p1 = ellipsePoint(x, y, inner, inner * ry, a1);
    // The terminator bows towards the light, through a point `depth` of the radius from the centre.
    const mid: Pt = [x + r * depth * 0.72, y + r * depth * 0.62];
    const control: Pt = [2 * mid[0] - (p0[0] + p1[0]) / 2, 2 * mid[1] - (p0[1] + p1[1]) / 2];
    s.add([M(p0), ...arc(x, y, inner, inner * ry, a0, a1), Q(control, p0), Z], fill, null);
  };
  crescent(-0.75, Math.PI * 0.92, 0.02, leaf.shade);
  crescent(0.05, Math.PI * 0.68, 0.5, leaf.core);
  s.add([
    ...ellipse(x - r * 0.3, y - r * 0.34, r * 0.48, r * 0.32, -0.55),
  ], leaf.top, null);
  s.add(ellipse(x - r * 0.42, y - r * 0.48, r * 0.17, r * 0.1, -0.55), GLINT, null, 1, 0.9);
}

const GLINT = '#eef6c4';

export function trunk(s: Scene, x: number, top: number, ground: number, width: number): void {
  s.inked([[x - width / 2, top], [x + width / 2, top], [x + width * 0.62, ground], [x - width * 0.62, ground]], TRUNK_LIT, 0.8);
  s.flat([[x + width * 0.08, top + 0.4], [x + width / 2 - 0.3, top + 0.4], [x + width * 0.62 - 0.4, ground - 0.4], [x + width * 0.08, ground - 0.4]], TRUNK_SHADE);
}

/**
 * A rounded broadleaf tree standing at (gx, gy), scaled by k: one inked silhouette of all its lobes, then
 * each lobe sculpted back to front, then fine contours where the front lobes swell over the ones behind.
 */
function deciduousTree(s: Scene, gx: number, gy: number, k: number, lobes: readonly Lobe[] = DECIDUOUS_LOBES): void {
  const outline = 1.1;
  s.shadowEllipse(gx + 7.5 * k, gy + 0.4 * k, 11.5 * k, 3.4 * k);
  trunk(s, gx, gy - 12 * k, gy, 4.4 * k);
  const placed = lobes.map((item) => ({ x: gx + item.x * k, y: gy + item.y * k, r: item.r * k, far: item.x > 3 }));
  s.add(placed.flatMap((item) => ellipse(item.x, item.y, item.r, item.r * 0.94)), ISO_LEAF.lit, s.ink, outline);
  for (const item of placed) lobe(s, item, item.far ? ISO_LEAF_FAR : ISO_LEAF, outline);
  const contours: PathCommand[] = [];
  for (const item of placed.slice(-3)) {
    const start = ellipsePoint(item.x, item.y, item.r * 0.97, item.r * 0.91, Math.PI * 1.08);
    contours.push(M(start), ...arc(item.x, item.y, item.r * 0.97, item.r * 0.91, Math.PI * 1.08, Math.PI * 1.62));
  }
  s.add(contours, null, s.ink, 0.7, 0.75);
}

/** Crown lobes relative to the trunk foot, back to front. */
const DECIDUOUS_LOBES: readonly Lobe[] = [
  { x: -4.5, y: -34, r: 8.5 },
  { x: 6, y: -34.5, r: 8.5 },
  { x: -11, y: -25, r: 8.5 },
  { x: 11.5, y: -25, r: 8.5 },
  { x: 0, y: -26, r: 9.5 },
  { x: -6, y: -17, r: 8.5 },
  { x: 7, y: -17, r: 8.5 },
];

const SMALL_LOBES: readonly Lobe[] = [
  { x: -1, y: -32, r: 9 },
  { x: -8.5, y: -23, r: 8.5 },
  { x: 8.5, y: -24, r: 9 },
  { x: 0, y: -17, r: 8.5 },
];

/** A conifer at (gx, gy) scaled by k: stacked cones each split into a lit and a shaded half. */
function coniferTree(s: Scene, gx: number, gy: number, k: number): void {
  s.shadowEllipse(gx + 8 * k, gy + 0.4 * k, 10 * k, 3 * k);
  trunk(s, gx, gy - 7 * k, gy, 3.6 * k);
  const tiers = [
    { w: 13.5, yb: -5, h: 20 },
    { w: 10.5, yb: -17, h: 18 },
    { w: 7.5, yb: -28, h: 16 },
  ];
  tiers.forEach((tier, i) => cone(s, gx, gy + tier.yb * k, tier.w * k, [gx, gy + (tier.yb - tier.h) * k], i > 0));
}

function cone(s: Scene, cx: number, yb: number, w: number, apex: Pt, overlaps: boolean): void {
  const ry = w * 0.34;
  const at = (f: number): Pt => [cx + w * f, yb + ry * Math.sqrt(Math.max(0, 1 - f * f))];
  // A gently scalloped hem of drooping branches.
  const hem = (f0: number, f1: number, lift = 0): Pt[] => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 16; i++) {
      const f = f0 + ((f1 - f0) * i) / 16;
      const [x, y] = at(f);
      pts.push([x, y - lift + Math.abs(Math.sin(f * Math.PI * 2.5)) * w * 0.07]);
    }
    return pts;
  };
  if (overlaps) s.occlude(polygon([[cx - w * 0.75, yb], ...hem(-0.75, 0.75).map((p) => down(p, w * 0.14)), [cx + w * 0.75, yb]]));
  s.add(polygon([apex, ...hem(-1, 1)]), ISO_NEEDLE.lit, s.ink, 1);
  s.flat([apex, ...hem(0.06, 0.96, 0.45)], ISO_NEEDLE.shade);
  s.flat([apex, ...hem(0.45, 0.9, 0.45)], ISO_NEEDLE.core);
  s.flat([apex, [cx - w * 0.8, yb + ry * 0.35], [cx - w * 0.52, yb + ry * 0.78], [cx - w * 0.3, yb + ry * 0.9]], ISO_NEEDLE.top, 0.8);
}

// ------------------------------------------------------------------------------------------ symbols

export function scene(ink: string, ox = 32, oy = 30): Scene {
  return new Scene(ink, ox, oy);
}

function isoHamlet(ink: string): SymbolArt {
  const s = scene(ink, 31, 31);
  house(s, { u: 12, v: 1, w: 6, d: 8, h: 5, rise: 4, ridge: 'v', roof: 'gable', windows: 1, chimney: true });
  house(s, { u: 1, v: 10, w: 10, d: 6, h: 5.5, rise: 4, ridge: 'u', roof: 'gable', windows: 3, chimney: true, lit: true });
  deciduousTree(s, 52, 47, 0.42, SMALL_LOBES);
  return s.art({ width: 50, height: 48, bottom: 58 });
}

function isoVillage(ink: string): SymbolArt {
  const s = scene(ink, 32, 25);
  paving(s, 9, 10, 18, 19);
  house(s, { u: 2, v: 1, w: 9, d: 6, h: 5, rise: 3.6, ridge: 'u', roof: 'gable', windows: 2, chimney: true });
  house(s, { u: 14, v: 0, w: 6, d: 8, h: 5, rise: 3.6, ridge: 'v', roof: 'hip', windows: 1 });
  house(s, { u: 0, v: 11, w: 6, d: 9, h: 4.6, rise: 3.6, ridge: 'v', roof: 'gable', windows: 1, tiles: ISO_SLATE });
  well(s, 13.5, 14.5);
  house(s, { u: 19.5, v: 9, w: 6, d: 8, h: 5.4, rise: 3.6, ridge: 'v', roof: 'gable', windows: 1, chimney: true, tiles: ISO_SLATE });
  house(s, { u: 9, v: 20.5, w: 10, d: 6, h: 5, rise: 3.8, ridge: 'u', roof: 'hip', windows: 3, lit: true });
  return s.art({ width: 56, height: 50, bottom: 59 });
}

function isoTown(ink: string): SymbolArt {
  const s = scene(ink, 31, 23);
  // Back row.
  house(s, { u: 1, v: 1, w: 7, d: 5, h: 6, rise: 3.4, ridge: 'u', roof: 'gable', windows: 2, tiles: ISO_SLATE });
  house(s, { u: 9.5, v: 0, w: 5, d: 7, h: 7.5, rise: 3.2, ridge: 'v', roof: 'gable', windows: 1 });
  // Church: nave with a west tower and spire.
  house(s, { u: 16, v: 1.5, w: 10, d: 6, h: 7, rise: 4.4, ridge: 'u', roof: 'gable', windows: 3, door: false, wall: ISO_STONE, tiles: ISO_SLATE });
  house(s, { u: 0, v: 8.5, w: 5, d: 6.5, h: 5, rise: 3.2, ridge: 'v', roof: 'hip', windows: 1 });
  squareTower(s, { u: 26, v: 2, w: 4.5, d: 4.5, h: 13 }, 10, ISO_STONE, ISO_SLATE);
  house(s, { u: 7, v: 9, w: 7, d: 5, h: 8.5, rise: 3.4, ridge: 'u', roof: 'gable', windows: 2, chimney: true });
  house(s, { u: 16, v: 9.5, w: 6, d: 5, h: 6, rise: 3.2, ridge: 'u', roof: 'hip', windows: 2 });
  house(s, { u: 23.5, v: 9, w: 5, d: 6.5, h: 5, rise: 3, ridge: 'v', roof: 'gable', windows: 1, tiles: ISO_SLATE });
  // Front row.
  house(s, { u: 1.5, v: 17, w: 5, d: 6.5, h: 6.5, rise: 3.2, ridge: 'v', roof: 'gable', windows: 1, chimney: true, tiles: ISO_SLATE });
  house(s, { u: 9, v: 16.5, w: 8, d: 5, h: 5.5, rise: 3.4, ridge: 'u', roof: 'gable', windows: 3, lit: true });
  house(s, { u: 19, v: 16, w: 6, d: 6, h: 7, rise: 3.2, ridge: 'u', roof: 'hip', windows: 2 });
  return s.art({ width: 58, height: 56, bottom: 59 });
}

function isoCity(ink: string): SymbolArt {
  const s = scene(ink, 31, 20);
  // Cathedral at the back: nave, two west towers.
  house(s, { u: 3, v: 1, w: 15, d: 6, h: 10, rise: 5, ridge: 'u', roof: 'gable', windows: 4, door: false, wall: ISO_STONE, tiles: ISO_SLATE });
  squareTower(s, { u: 18, v: 0, w: 4.5, d: 4.5, h: 17 }, 9, ISO_STONE, ISO_SLATE);
  squareTower(s, { u: 18, v: 4.5, w: 4.5, d: 4.5, h: 17 }, 9, ISO_STONE, ISO_SLATE);
  house(s, { u: 25, v: 1, w: 5, d: 6, h: 9, rise: 3, ridge: 'v', roof: 'gable', windows: 1 });
  house(s, { u: 0, v: 10, w: 5, d: 6, h: 10, rise: 3, ridge: 'v', roof: 'gable', windows: 1, tiles: ISO_SLATE });
  house(s, { u: 7, v: 10, w: 6, d: 5, h: 12, rise: 3.4, ridge: 'u', roof: 'gable', windows: 2, chimney: true });
  house(s, { u: 15, v: 11, w: 5, d: 5, h: 9, rise: 3, ridge: 'u', roof: 'hip', windows: 2, tiles: ISO_SLATE });
  house(s, { u: 23, v: 10, w: 7, d: 5, h: 11, rise: 3.2, ridge: 'u', roof: 'gable', windows: 2 });
  house(s, { u: 1, v: 18, w: 7, d: 5, h: 8, rise: 3.2, ridge: 'u', roof: 'gable', windows: 2, tiles: ISO_SLATE });
  house(s, { u: 10, v: 17, w: 5, d: 6, h: 10, rise: 3, ridge: 'v', roof: 'gable', windows: 1, chimney: true });
  house(s, { u: 17, v: 18, w: 6, d: 5, h: 8.5, rise: 3.2, ridge: 'u', roof: 'hip', windows: 2, lit: true });
  house(s, { u: 25, v: 17, w: 5, d: 6, h: 7.5, rise: 3, ridge: 'v', roof: 'gable', windows: 1, tiles: ISO_SLATE });
  // The walled front edge with a gate tower.
  const wall: Block = { u: -1, v: 25, w: 33, d: 2, h: 6 };
  prism(s, wall, ISO_STONE);
  merlons(s, wall, 'u', ISO_STONE);
  roundTower(s, -1, 26, 2.6, 9, ISO_STONE, ISO_ROOF, 6);
  s.add(polygon([s.p(14, 27, 0), s.p(17, 27, 0), s.p(17, 27, 3.6), s.p(15.5, 27, 4.6), s.p(14, 27, 3.6)]), WINDOW, null);
  roundTower(s, 32, 26, 2.6, 9, ISO_STONE, ISO_ROOF, 6);
  return s.art({ width: 60, height: 58, bottom: 60 });
}

function isoCastle(ink: string): SymbolArt {
  const s = scene(ink, 32, 23);
  const lo = 3, hi = 25, t = 2.2, h = 6.5, r = 3, th = 10.5, cone = 7;
  paving(s, lo, lo, hi, hi, ISO_STONE.top, 0.75);
  roundTower(s, lo, lo, r, th, ISO_STONE, ISO_ROOF, cone);
  const backU: Block = { u: lo, v: lo - t / 2, w: hi - lo, d: t, h };
  const backV: Block = { u: lo - t / 2, v: lo, w: t, d: hi - lo, h };
  prism(s, backV, ISO_STONE);
  merlons(s, backV, 'v', ISO_STONE);
  prism(s, backU, ISO_STONE);
  merlons(s, backU, 'u', ISO_STONE);
  // The keep: a tall block with a crenellated top and a turret.
  const keep: Block = { u: 10, v: 10, w: 8, d: 8, h: 15 };
  prism(s, keep, ISO_STONE);
  merlons(s, { ...keep, v: keep.v + keep.d - 1.2, d: 1.2 }, 'u', ISO_STONE);
  merlons(s, { ...keep, u: keep.u + keep.w - 1.2, w: 1.2 }, 'v', ISO_STONE);
  s.add([
    ...polygon([s.p(12.5, 18, 8), s.p(13.6, 18, 8), s.p(13.6, 18, 10.4), s.p(12.5, 18, 10.4)]),
    ...polygon([s.p(15, 18, 8), s.p(16.1, 18, 8), s.p(16.1, 18, 10.4), s.p(15, 18, 10.4)]),
    ...polygon([s.p(18, 15, 8), s.p(18, 13.9, 8), s.p(18, 13.9, 10.4), s.p(18, 15, 10.4)]),
  ], WINDOW, null);
  roundTower(s, 11.5, 11.5, 1.6, 4, ISO_STONE, ISO_ROOF, 4.5, 15);
  roundTower(s, hi, lo, r, th, ISO_STONE, ISO_ROOF, cone);
  roundTower(s, lo, hi, r, th, ISO_STONE, ISO_ROOF, cone);
  const frontV: Block = { u: hi - t / 2, v: lo, w: t, d: hi - lo, h };
  const frontU: Block = { u: lo, v: hi - t / 2, w: hi - lo, d: t, h };
  prism(s, frontV, ISO_STONE);
  merlons(s, frontV, 'v', ISO_STONE);
  prism(s, frontU, ISO_STONE);
  merlons(s, frontU, 'u', ISO_STONE);
  s.add(polygon([s.p(12, hi + t / 2, 0), s.p(16, hi + t / 2, 0), s.p(16, hi + t / 2, 3.8), s.p(14, hi + t / 2, 5), s.p(12, hi + t / 2, 3.8)]), WINDOW, null);
  s.add(polyline([s.p(12.7, hi + t / 2, 0.2), s.p(12.7, hi + t / 2, 3.9), s.p(13.6, hi + t / 2, 4.5), s.p(13.6, hi + t / 2, 0.2), s.p(14.5, hi + t / 2, 0.2), s.p(14.5, hi + t / 2, 4.6), s.p(15.3, hi + t / 2, 4.2), s.p(15.3, hi + t / 2, 0.2)]), null, ISO_TIMBER.shade, 0.5);
  roundTower(s, hi, hi, r, th, ISO_STONE, ISO_ROOF, cone);
  return s.art({ width: 58, height: 56, bottom: 59 });
}

function isoPort(ink: string): SymbolArt {
  const s = scene(ink, 26, 24);
  // Harbour water along the quay, with ripples.
  s.add(polygon([s.p(14, 2), s.p(33, 2), s.p(33, 24), s.p(14, 24)]), WATER, null, 1, 0.5);
  s.add([...polyline([s.p(27, 4), s.p(30, 4)]), ...polyline([s.p(31, 9), s.p(33, 9)]), ...polyline([s.p(17, 22), s.p(20, 22)]), ...polyline([s.p(30, 19), s.p(32, 19)])], null, WATER_LIGHT, 0.8);
  // The quay: a long stone platform with a row of houses and the lighthouse at its far end.
  prism(s, { u: -1, v: -1, w: 15, d: 22, h: 1.8 }, ISO_QUAY);
  house(s, { u: 1, v: 0.5, w: 6.5, d: 5, h: 6, rise: 3.4, ridge: 'u', roof: 'gable', windows: 2, base: 1.8, chimney: true });
  roundTower(s, 10.5, 2.5, 2.2, 15, ISO_LIGHTHOUSE, null, 0, 1.8);
  lighthouseTop(s, 10.5, 2.5, 1.8 + 15);
  house(s, { u: 1.5, v: 7.5, w: 5, d: 6, h: 7, rise: 3, ridge: 'v', roof: 'gable', windows: 1, base: 1.8, tiles: ISO_SLATE });
  house(s, { u: 1, v: 15, w: 7, d: 4.5, h: 5.5, rise: 3.2, ridge: 'u', roof: 'hip', windows: 3, base: 1.8, lit: true });
  // Bollards on the quay's edge.
  s.add([5, 9.5, 18].flatMap((pv) => polyline([s.p(13.2, pv, 1.8), s.p(13.2, pv, 2.9)])), null, s.ink, 1.4);
  // The pier on posts, running out over the water.
  const posts: PathCommand[] = [];
  for (const pu of [16, 20, 24, 28]) for (const pv of [10.5, 13.5]) posts.push(...polyline([s.p(pu, pv, -0.8), s.p(pu, pv, 1.2)]));
  s.add(posts, null, ISO_TIMBER.core, 1.1);
  s.shadowPolygon([s.p(14, 10.5), s.p(30.5, 10.5), s.p(31, 14), s.p(14, 14)]);
  prism(s, { u: 14, v: 10, w: 15, d: 4, h: 0.6, base: 1.2 }, ISO_TIMBER, false, 0.8);
  s.add([16.5, 19, 21.5, 24, 26.5].flatMap((pu) => polyline([s.p(pu, 10.1, 1.8), s.p(pu, 13.9, 1.8)])), null, ISO_TIMBER.shade, 0.5);
  // A moored boat beside the pier.
  boat(s, 23, 18);
  return s.art({ width: 60, height: 56, bottom: 59 });
}

/** The lantern room and its cap on top of the lighthouse shaft. */
function lighthouseTop(s: Scene, u: number, v: number, top: number): void {
  const [lx, ly] = s.p(u, v, top);
  s.add(polygon([[lx - 3.6, ly + 0.4], [lx + 3.6, ly + 0.4], [lx + 3.6, ly - 0.8], [lx - 3.6, ly - 0.8]]), ISO_LIGHTHOUSE.shade, s.ink, 0.7);
  s.add(polygon([[lx - 2.2, ly - 0.8], [lx + 2.2, ly - 0.8], [lx + 2.2, ly - 3.6], [lx - 2.2, ly - 3.6]]), GLASS, s.ink, 0.7);
  s.flat([[lx + 0.6, ly - 0.9], [lx + 2.1, ly - 0.9], [lx + 2.1, ly - 3.5], [lx + 0.6, ly - 3.5]], LANTERN_SHADE);
  s.add(polyline([[lx - 0.8, ly - 0.8], [lx - 0.8, ly - 3.6]]), null, s.ink, 0.6);
  coneRoof(s, lx, ly - 3.6, 3.2, 3.8, ISO_ROOF);
  // Red bands around the white shaft.
  for (const band of [0.3, 0.62]) {
    const [bx, by] = s.p(u, v, top - 15 + 15 * band);
    const rx = 2.2 * Math.SQRT2, t = 1.7;
    s.add([M([bx - rx, by]), Q([bx, by + rx], [bx + rx, by]), L([bx + rx, by - t]), Q([bx, by - t + rx], [bx - rx, by - t]), Z], ISO_ROOF.lit, null, 1, 0.85);
  }
}

function boat(s: Scene, u: number, v: number): void {
  const bow = s.p(u + 6, v), stern = s.p(u - 3, v);
  const [bx, by] = bow, [sx, sy] = stern;
  s.shadowEllipse((bx + sx) / 2 + 2, (by + sy) / 2 + 1.4, 6, 1.8);
  s.inked([[sx, sy - 1.6], [bx + 1.4, by - 2.6], [bx - 1, by + 0.4], [sx + 1.4, sy + 1.4]], ISO_TIMBER.lit, 0.8);
  s.flat([[sx + 1, sy + 0.6], [bx - 0.6, by - 0.4], [bx - 1, by + 0.4], [sx + 1.4, sy + 1.4]], ISO_TIMBER.core);
  const [mx, my] = s.p(u + 1.5, v);
  s.add(polyline([[mx, my - 1], [mx, my - 12]]), null, s.ink, 0.9);
  s.inked([[mx + 0.5, my - 11.5], [mx + 5.5, my - 3], [mx + 0.5, my - 2.6]], SAIL, 0.7);
  s.flat([[mx + 2.6, my - 7.6], [mx + 5.5, my - 3], [mx + 2.6, my - 2.8]], SAIL_SHADE);
}

function isoDeciduous(ink: string): SymbolArt {
  const s = scene(ink);
  deciduousTree(s, 31, 57, 1.15);
  return s.art();
}

function isoDeciduousGroup(ink: string): SymbolArt {
  const s = scene(ink);
  deciduousTree(s, 15, 45, 0.7, SMALL_LOBES);
  deciduousTree(s, 48, 43, 0.72, SMALL_LOBES);
  deciduousTree(s, 31, 59, 0.88);
  return s.art();
}

function isoConifer(ink: string): SymbolArt {
  const s = scene(ink);
  coniferTree(s, 31, 57, 1.08);
  return s.art();
}

function isoConiferGroup(ink: string): SymbolArt {
  const s = scene(ink);
  coniferTree(s, 16, 46, 0.72);
  coniferTree(s, 47, 44, 0.76);
  coniferTree(s, 31, 58, 0.9);
  return s.art();
}

/** The 3D settlements and trees; the other 3D kinds have their art in their own files. */
export type IsoKind = 'iso-hamlet' | 'iso-village' | 'iso-town' | 'iso-city' | 'iso-castle' | 'iso-port' | 'iso-deciduous' | 'iso-deciduous-group' | 'iso-conifer' | 'iso-conifer-group';

/** Artwork for every 3D kind, outlined in the given ink. */
export function createIsoArt(ink: string): Readonly<Record<IsoKind, SymbolArt>> {
  return {
    'iso-hamlet': isoHamlet(ink),
    'iso-village': isoVillage(ink),
    'iso-town': isoTown(ink),
    'iso-city': isoCity(ink),
    'iso-castle': isoCastle(ink),
    'iso-port': isoPort(ink),
    'iso-deciduous': isoDeciduous(ink),
    'iso-deciduous-group': isoDeciduousGroup(ink),
    'iso-conifer': isoConifer(ink),
    'iso-conifer-group': isoConiferGroup(ink),
  };
}
