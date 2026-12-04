import type { Point } from './coordinates';
import { compactConsecutivePoints, sampleStyledPath } from './path-geometry';
import type { PlacedPath } from './paths';
import { createPrng, hash2, type Prng } from './prng';

/**
 * Cliffs: an irregular escarpment edge in ink, a shaded drop face of varying depth on the drop side
 * (darker near the edge), irregular crag ticks from the edge into the face and a broken foot line.
 * Shared by the canvas and the image and SVG exports. Pure TypeScript: no DOM globals, no Path2D and
 * nothing asynchronous. All variation is seeded from the path's points, so a cliff always draws the same.
 */

/** The subset of CanvasRenderingContext2D that cliff drawing uses. */
export type CliffContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'stroke'
  | 'fill'
  | 'fillStyle'
  | 'closePath'
  | 'setLineDash'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineJoin'
  | 'lineCap'
>;

export interface CliffTick {
  readonly from: Point;
  readonly to: Point;
  readonly width: number;
}

export interface CliffShade {
  /** A closed band from the edge toward the foot. */
  readonly ring: readonly Point[];
  readonly alpha: number;
}

export interface CliffGeometry {
  /** The irregular cliff top, in drawing direction. */
  readonly edge: readonly Point[];
  /** The foot of the face: each edge point moved its local face depth to the drop side. */
  readonly foot: readonly Point[];
  /** The local face depth at each edge point. */
  readonly depth: readonly number[];
  /** The closed drop face: the edge, then the foot reversed. */
  readonly face: readonly Point[];
  /** Stacked fills, the full face first, then narrower bands nearer the edge. */
  readonly shades: readonly CliffShade[];
  readonly crags: readonly CliffTick[];
  /** The broken foot line. */
  readonly footDashes: readonly (readonly Point[])[];
  readonly edgeWidth: number;
}

/** Fraction of the face depth and alpha of each stacked shade; together about 0.6 alpha at the edge. */
const CLIFF_SHADES: readonly { readonly reach: number; readonly alpha: number }[] = [
  { reach: 1, alpha: 0.24 },
  { reach: 0.6, alpha: 0.22 },
  { reach: 0.28, alpha: 0.24 },
];
const CLIFF_FOOT_ALPHA = 0.55;
const MAX_CLIFF_SAMPLES = 4096;
const MAX_CLIFF_CRAGS = 4096;
const MAX_CLIFF_DASHES = 2048;
const CLIFF_SEED = 0x0c11ff;

/** Smooth 1D value noise in [-1, 1] with knots `spacing` apart over [0, total]. */
function smoothNoise(random: Prng, total: number, spacing: number): (at: number) => number {
  const knots = Array.from({ length: Math.ceil(total / spacing) + 2 }, () => random.next() * 2 - 1);
  return (at) => {
    const u = Math.max(0, at) / spacing;
    const k = Math.min(knots.length - 2, Math.floor(u));
    const f = Math.min(1, u - k);
    return knots[k] + (knots[k + 1] - knots[k]) * f * f * (3 - 2 * f);
  };
}

const between = (random: Prng, low: number, high: number): number => low + random.next() * (high - low);

/** The cliff's outline geometry, or null when it has no length. */
export function cliffGeometry(path: PlacedPath): CliffGeometry | null {
  const width = Number.isFinite(path.width) ? Math.max(1, path.width) : 1;
  const line = sampleStyledPath(path);
  if (line.length < 2) return null;
  const lengths = [0];
  for (let i = 1; i < line.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y));
  }
  const total = lengths[lengths.length - 1];
  if (!(total > 0)) return null;

  const count = Math.max(1, Math.min(MAX_CLIFF_SAMPLES, Math.ceil(total / Math.max(0.5, width * 0.2))));
  const arc = (i: number): number => (total * i) / count;
  const centre: Point[] = [];
  for (let i = 0, k = 1; i <= count; i++) {
    const at = arc(i);
    while (k < line.length - 1 && lengths[k] < at) k++;
    const span = lengths[k] - lengths[k - 1];
    const t = span > 0 ? Math.min(1, Math.max(0, (at - lengths[k - 1]) / span)) : 0;
    centre.push({ x: line[k - 1].x + (line[k].x - line[k - 1].x) * t, y: line[k - 1].y + (line[k].y - line[k - 1].y) * t });
  }

  const side = path.cliffSide === 'left' ? -1 : 1;
  const normals = centre.map((_, i) => {
    const a = centre[Math.max(0, i - 1)];
    const b = centre[Math.min(centre.length - 1, i + 1)];
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let length = Math.hypot(dx, dy);
    if (!(length > 0)) {
      dx = line[line.length - 1].x - line[0].x;
      dy = line[line.length - 1].y - line[0].y;
      length = Math.hypot(dx, dy) || 1;
    }
    // With y down, (-dy, dx) is on the right of the drawing direction.
    return { x: (-dy / length) * side, y: (dx / length) * side };
  });

  // Seeded from the shape alone (point offsets from the first point), so moving a cliff keeps its look.
  const controls = compactConsecutivePoints(path.points);
  let seed = CLIFF_SEED ^ controls.length;
  for (const p of controls) {
    seed = hash2(seed, Math.round((p.x - controls[0].x) * 8), Math.round((p.y - controls[0].y) * 8));
  }
  const random = createPrng(seed);
  const cap = total / MAX_CLIFF_SAMPLES;
  // Face depth 0.6–1.3 × width over features about 3–6 widths long (two octaves).
  const broad = smoothNoise(random, total, Math.max(width * 4.5, cap));
  const fine = smoothNoise(random, total, Math.max(width * 2, cap));
  const depthAt = (at: number): number =>
    width * (0.95 + 0.35 * Math.max(-1, Math.min(1, 0.75 * broad(at) + 0.25 * fine(at))));
  // Edge: a smooth wobble of up to 0.2 × width plus occasional short notches and steps of up to 0.12 × width.
  const wobble = smoothNoise(random, total, Math.max(width * 1.4, cap));
  const notches: { start: number; end: number; offset: number }[] = [];
  for (let at = between(random, 0.3, 1.5) * width; at < total && notches.length < MAX_CLIFF_SAMPLES;) {
    const span = between(random, 0.3, 0.9) * width;
    if (random.next() < 0.45) notches.push({ start: at, end: at + span, offset: between(random, -0.12, 0.12) * width });
    at += span + Math.max(between(random, 0.6, 2.4) * width, cap);
  }
  // Notches are sorted and disjoint, so one walk alongside the samples finds each one.
  const offsets: number[] = [];
  for (let i = 0, n = 0; i <= count; i++) {
    const at = arc(i);
    while (n < notches.length && notches[n].end <= at) n++;
    const notch = notches[n];
    offsets.push(wobble(at) * 0.2 * width + (notch && at >= notch.start ? notch.offset : 0));
  }

  const depth = centre.map((_, i) => depthAt(arc(i)));
  const edge = centre.map((p, i) => ({ x: p.x + normals[i].x * offsets[i], y: p.y + normals[i].y * offsets[i] }));
  const along = (reach: number): Point[] =>
    edge.map((p, i) => ({ x: p.x + normals[i].x * depth[i] * reach, y: p.y + normals[i].y * depth[i] * reach }));
  const foot = along(1);
  const shades = CLIFF_SHADES.map(({ reach, alpha }) => ({
    ring: [...edge, ...[...(reach === 1 ? foot : along(reach))].reverse()],
    alpha,
  }));
  const edgeWidth = Math.min(3.2, Math.max(1.2, width * 0.2));
  const indexAt = (at: number): number => Math.min(count, Math.max(0, Math.round((at / total) * count)));

  const crags: CliffTick[] = [];
  const tick = (at: number, reach: number, lineWidth: number, spread: number): void => {
    if (crags.length >= MAX_CLIFF_CRAGS) return;
    const i = indexAt(at);
    const n = normals[i];
    const angle = (random.next() * 2 - 1) * spread;
    const length = reach * depth[i];
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const from = edge[i];
    crags.push({
      from,
      to: { x: from.x + (n.x * cos - n.y * sin) * length, y: from.y + (n.x * sin + n.y * cos) * length },
      width: lineWidth,
    });
  };
  const minimumSpacing = Math.max(width * 0.5, total / MAX_CLIFF_CRAGS);
  let untilLong = 2 + Math.floor(random.next() * 3);
  for (let at = between(random, 0.2, 0.8) * width; at < total; at += Math.max(minimumSpacing, between(random, 0.5, 1.3) * width)) {
    if (--untilLong <= 0) {
      tick(at, between(random, 0.85, 0.95), edgeWidth * 0.55, 0.12);
      untilLong = 3 + Math.floor(random.next() * 3);
    } else {
      tick(at, between(random, 0.4, 1), edgeWidth * 0.75, 0.3);
    }
    if (random.next() < 0.25) tick(Math.min(total, at + between(random, 0.15, 0.35) * width), between(random, 0.4, 0.6), edgeWidth * 0.45, 0.3);
  }

  const footDashes: Point[][] = [];
  const dashCap = total / MAX_CLIFF_DASHES;
  for (let at = between(random, 0, 0.8) * width; at < total && footDashes.length < MAX_CLIFF_DASHES;) {
    const end = Math.min(total, at + Math.max(between(random, 0.5, 2.5) * width, dashCap));
    const from = indexAt(at);
    const to = Math.max(from + 1, indexAt(end));
    if (to <= count) footDashes.push(foot.slice(from, to + 1));
    at = end + Math.max(between(random, 0.3, 1.5) * width, dashCap);
  }

  return { edge, foot, depth, face: shades[0].ring, shades, crags, footDashes, edgeWidth };
}

/** Draws one cliff: the shaded face and broken foot in `faceColor`, then the crags and edge in `ink`. */
export function drawCliff(ctx: CliffContext, path: PlacedPath, ink: string, faceColor: string): void {
  const cliff = cliffGeometry(path);
  if (!cliff) return;
  ctx.setLineDash([]);
  const alpha = Reflect.get(ctx, 'globalAlpha');
  const fade = (factor: number): void => {
    if (typeof alpha === 'number') Reflect.set(ctx, 'globalAlpha', alpha * factor);
  };
  try {
    ctx.fillStyle = faceColor;
    for (const shade of cliff.shades) {
      fade(shade.alpha);
      tracePolyline(ctx, shade.ring);
      ctx.closePath();
      ctx.fill();
    }
    if (cliff.footDashes.length > 0) {
      fade(CLIFF_FOOT_ALPHA);
      ctx.strokeStyle = faceColor;
      ctx.lineWidth = Math.max(0.5, cliff.edgeWidth * 0.4);
      ctx.beginPath();
      for (const dash of cliff.footDashes) {
        ctx.moveTo(dash[0].x, dash[0].y);
        for (let i = 1; i < dash.length; i++) ctx.lineTo(dash[i].x, dash[i].y);
      }
      ctx.stroke();
    }
  } finally {
    if (typeof alpha === 'number') Reflect.set(ctx, 'globalAlpha', alpha);
  }
  ctx.strokeStyle = ink;
  for (const tickWidth of new Set(cliff.crags.map((c) => c.width))) {
    ctx.lineWidth = tickWidth;
    ctx.beginPath();
    for (const crag of cliff.crags) {
      if (crag.width !== tickWidth) continue;
      ctx.moveTo(crag.from.x, crag.from.y);
      ctx.lineTo(crag.to.x, crag.to.y);
    }
    ctx.stroke();
  }
  ctx.lineWidth = cliff.edgeWidth;
  tracePolyline(ctx, cliff.edge);
  ctx.stroke();
}

function tracePolyline(ctx: Pick<CliffContext, 'beginPath' | 'moveTo' | 'lineTo'>, points: readonly Point[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
}
