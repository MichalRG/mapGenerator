import { TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { MAX_PATH_POINTS } from './paths';
import { hash2 } from './prng';
import { WORLD_MOUNTAIN_MIN } from './world-relief';
import type { WorldRiverGrid } from './world-rivers';
import type { WorldRiverLandIndex } from './world-river-land-index';

export interface ShapedWorldRiverCourse {
  points: Point[];
  length: number;
  finalLength: number;
  stations: Point[];
}

export function shapeWorldRiverCourse(
  seed: number,
  grid: WorldRiverGrid,
  route: readonly number[],
  end: Point,
  accepts?: (points: readonly Point[]) => boolean,
  landIndex?: WorldRiverLandIndex,
): ShapedWorldRiverCourse | null {
  if (route.length < 2) return null;
  const centers = route.map((cell) => {
    const x = (cell % grid.columns) * grid.cellSize;
    const y = Math.floor(cell / grid.columns) * grid.cellSize;
    return {
      x: (x + Math.min(grid.width, x + grid.cellSize)) / 2,
      y: (y + Math.min(grid.height, y + grid.cellSize)) / 2,
    };
  });
  const arc = [0];
  for (let i = 1; i < route.length; i++) {
    const dx = (route[i] % grid.columns) - (route[i - 1] % grid.columns);
    const dy =
      Math.floor(route[i] / grid.columns) -
      Math.floor(route[i - 1] / grid.columns);
    if (
      Math.max(Math.abs(dx), Math.abs(dy)) !== 1 ||
      grid.terrain[route[i - 1]] !== TerrainCode.Land
    )
      return null;
    if (
      dx &&
      dy &&
      (grid.terrain[route[i]] !== TerrainCode.Land ||
        grid.terrain[route[i - 1] + dx] !== TerrainCode.Land ||
        grid.terrain[route[i - 1] + dy * grid.columns] !== TerrainCode.Land)
    )
      return null;
    arc.push(arc[i - 1] + distance(centers[i - 1], centers[i]));
  }
  const last = route.length - 1;
  const wet = grid.terrain[route[last]] !== TerrainCode.Land;
  if (!inside(grid, end) || (wet && cellAt(grid, end) !== route[last]))
    return null;
  const shorter = Math.min(grid.width, grid.height);
  const length = arc[last];
  const dryLength = wet ? arc[last - 1] : length;
  if (!dryLength) return null;
  const mouthSegments = wet && length - dryLength > 0.04 * shorter ? 3 : 1;
  const count = Math.min(
    MAX_PATH_POINTS - 1 - (wet ? mouthSegments : 0),
    Math.ceil(dryLength / (0.009 * shorter)),
  );
  let spacing = dryLength / count;
  let positions = Array.from(
    { length: count + 1 },
    (_, i) => (dryLength * i) / count,
  );
  if (wet) {
    for (let i = 1; i <= mouthSegments; i++)
      positions.push(dryLength + ((length - dryLength) * i) / mouthSegments);
  }
  const sample = (s: number): Point => {
    const i = stationAt(arc, s);
    return interpolate(
      centers[i],
      centers[i + 1],
      (s - arc[i]) / (arc[i + 1] - arc[i]),
    );
  };
  let base = positions.map((s, i) => {
    if (i === 0) return centers[0];
    if (i === positions.length - 1) return end;
    if (wet && s >= dryLength) {
      const a = centers[last - 1];
      const t = (s - dryLength) / (length - dryLength);
      const p = interpolate(a, end, t);
      const offset =
        mouthSegments > 1
          ? 0.17 * grid.cellSize * Math.sin(2 * Math.PI * t)
          : 0;
      const norm = distance(a, end);
      return {
        x: p.x - ((end.y - a.y) / norm) * offset,
        y: p.y + ((end.x - a.x) / norm) * offset,
      };
    }
    const radius = Math.min(0.02 * shorter, s / 2, (dryLength - s) / 2);
    const p = sample(s);
    const a = sample(s - radius),
      b = sample(s + radius);
    return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
  });
  const phase = (hash2(seed, route[0], route[last]) / 4294967296) * 2 * Math.PI;
  for (const template of [1, 0.8, 0.6, 0.4, 0.25, 'terrain'] as const) {
    const constrained = template === 'terrain';
    const scale = constrained ? 1 : template;
    const lateral: { normal: Point; shift: number; width: number }[] = [];
    if (constrained) {
      const samples = Math.min(
        MAX_PATH_POINTS - 1 - (wet ? mouthSegments : 0),
        Math.ceil(dryLength / (0.002 * shorter)),
      );
      spacing = dryLength / samples;
      positions = Array.from(
        { length: samples + 1 },
        (_, i) => (dryLength * i) / samples,
      );
      if (wet)
        for (let i = 1; i <= mouthSegments; i++)
          positions.push(
            dryLength + ((length - dryLength) * i) / mouthSegments,
          );
      base = positions.map((s, i) =>
        i === positions.length - 1 ? end : sample(s),
      );
      for (let i = 0; i < base.length; i++) {
        const s = Math.min(dryLength, positions[i]);
        const radius = Math.min(grid.cellSize * 2, s, dryLength - s);
        const a = sample(s - radius),
          b = sample(s + radius);
        const norm = distance(a, b);
        const normal = norm
          ? { x: -(b.y - a.y) / norm, y: (b.x - a.x) / norm }
          : { x: 0, y: 0 };
        const extent = (direction: number) => {
          let low = 0,
            high = 0.03 * shorter;
          for (let step = 0; step < 12; step++) {
            const middle = (low + high) / 2;
            const p = {
              x: base[i].x + normal.x * middle * direction,
              y: base[i].y + normal.y * middle * direction,
            };
            if (inside(grid, p) && drySegment(grid, base[i], p, -1, landIndex))
              low = middle;
            else high = middle;
          }
          return low;
        };
        const positive = extent(1),
          negative = extent(-1);
        lateral.push({
          normal,
          shift: (positive - negative) / 2,
          width: positive + negative,
        });
      }
    }
    let wave = phase + ((1 - scale) * Math.PI) / 2;
    const points = base.map((p, i) => {
      const s = positions[i];
      const station = Math.min(last - 1, stationAt(arc, s));
      const mountain =
        grid.elevation[route[station]] >= WORLD_MOUNTAIN_MIN ? 0.55 : 1;
      const wavelength = constrained
        ? Math.max(spacing * 8, lateral[i].width * 1.6 * mountain)
        : Math.max(
            spacing * 6,
            shorter *
              0.03 *
              mountain *
              scale *
              (0.9 + (0.2 * hash2(seed, route[0], 71)) / 4294967296),
          );
      if (i) wave += ((s - positions[i - 1]) * 2 * Math.PI) / wavelength;
      if (i === 0 || i === base.length - 1 || (wet && s >= dryLength))
        return { ...p };
      if (constrained) {
        const { normal, shift, width } = lateral[i];
        const taper = Math.min(
          1,
          s / (0.02 * shorter),
          (dryLength - s) / (0.02 * shorter),
        );
        const offset =
          taper *
          (shift +
            0.39 *
              width *
              mountain *
              (0.65 + (0.35 * s) / length) *
              Math.sin(wave));
        return { x: p.x + normal.x * offset, y: p.y + normal.y * offset };
      }
      const a = base[Math.max(0, i - 2)],
        b = base[Math.min(base.length - 1, i + 2)];
      const norm = distance(a, b);
      if (!norm) return { ...p };
      const ux = p.x - a.x,
        uy = p.y - a.y;
      const vx = b.x - p.x,
        vy = b.y - p.y;
      const product = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      const bendTaper = product
        ? Math.max(0, (ux * vx + uy * vy) / product) ** 4
        : 0;
      const taper = Math.min(
        1,
        s / (0.02 * shorter),
        (dryLength - s) / (0.02 * shorter),
      );
      const offset =
        Math.max(
          0.012 * shorter * scale * mountain,
          wavelength * (mountain < 1 ? 0.32 : 0.28) * mountain,
        ) *
        (0.4 + (0.8 * s) / length) *
        taper *
        bendTaper *
        Math.sin(wave);
      return {
        x: p.x - ((b.y - a.y) / norm) * offset,
        y: p.y + ((b.x - a.x) / norm) * offset,
      };
    });
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 1; i < points.length - (wet ? 2 : 1); i++) {
        if (wet && positions[i] >= dryLength) continue;
        const a = points[i - 1],
          p = points[i],
          b = points[i + 1];
        const ux = p.x - a.x,
          uy = p.y - a.y;
        const vx = b.x - p.x,
          vy = b.y - p.y;
        const turn = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
        if (Math.abs(turn) <= Math.PI / 3) continue;
        points[i] = {
          x: (a.x + 2 * p.x + b.x) / 4,
          y: (a.y + 2 * p.y + b.y) / 4,
        };
      }
    }
    let safe = true;
    for (let i = 0; i < points.length; i++) {
      if (
        !inside(grid, points[i]) ||
        !drySegment(
          grid,
          sample(positions[i]),
          points[i],
          wet && positions[i] > dryLength ? route[last] : -1,
          landIndex,
        )
      ) {
        safe = false;
        break;
      }
      if (
        i &&
        !drySegment(
          grid,
          points[i - 1],
          points[i],
          wet && positions[i] > dryLength ? route[last] : -1,
          landIndex,
        )
      ) {
        safe = false;
        break;
      }
    }
    if (!safe || (accepts && !accepts(points))) continue;
    let finalLength = validShape(points, shorter);
    if (finalLength === null) continue;
    const knots = [0];
    for (let i = 1; i < points.length - 1; i++) {
      const a = points[knots[knots.length - 1]],
        p = points[i],
        b = points[i + 1];
      const span = distance(a, b);
      const deviation = span
        ? Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / span
        : Infinity;
      if (
        (wet && positions[i] >= dryLength) ||
        deviation > grid.cellSize / 8 ||
        !drySegment(grid, a, b, -1, landIndex)
      )
        knots.push(i);
    }
    knots.push(points.length - 1);
    let savedPoints = points,
      savedPositions = positions;
    if (knots.length < points.length) {
      const compact = knots.map((i) => points[i]);
      const compactLength = validShape(compact, shorter);
      if (compactLength !== null && (!accepts || accepts(compact))) {
        savedPoints = compact;
        savedPositions = knots.map((i) => positions[i]);
        finalLength = compactLength;
      }
    }
    const stations = arc.map((s) => {
      const i = stationAt(savedPositions, s);
      return interpolate(
        savedPoints[i],
        savedPoints[i + 1],
        (s - savedPositions[i]) / (savedPositions[i + 1] - savedPositions[i]),
      );
    });
    stations[0] = savedPoints[0];
    stations[last] = savedPoints[savedPoints.length - 1];
    return { points: savedPoints, stations, length, finalLength };
  }
  return null;
}

function validShape(points: readonly Point[], shorter: number): number | null {
  let length = 0,
    run = 0,
    longest = 0,
    previous: Point | null = null;
  let sign = 0,
    alternates = false;
  for (let i = 1; i < points.length; i++) {
    const v = {
      x: points[i].x - points[i - 1].x,
      y: points[i].y - points[i - 1].y,
    };
    const size = Math.hypot(v.x, v.y);
    if (!size) continue;
    if (previous) {
      const turn = Math.atan2(
        previous.x * v.y - previous.y * v.x,
        previous.x * v.x + previous.y * v.y,
      );
      if (Math.abs(turn) >= Math.PI / 36) {
        longest = Math.max(longest, run);
        run = 0;
        if (sign && sign !== Math.sign(turn)) alternates = true;
        sign = Math.sign(turn);
      }
    }
    length += size;
    run += size;
    previous = v;
    for (let j = 1; j < i - 1; j++)
      if (crosses(points[j - 1], points[j], points[i - 1], points[i]))
        return null;
  }
  const chord = distance(points[0], points[points.length - 1]);
  if (!chord || length < 0.08 * shorter) return null;
  if (
    length > 0.08 * shorter &&
    (length < 1.15 * chord ||
      Math.max(longest, run) > 0.04 * shorter ||
      !alternates)
  )
    return null;
  return length;
}

function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  if (
    (a.x < c.x && a.x < d.x && b.x < c.x && b.x < d.x) ||
    (a.x > c.x && a.x > d.x && b.x > c.x && b.x > d.x) ||
    (a.y < c.y && a.y < d.y && b.y < c.y && b.y < d.y) ||
    (a.y > c.y && a.y > d.y && b.y > c.y && b.y > d.y)
  )
    return false;
  const ux = b.x - a.x,
    uy = b.y - a.y;
  const vx = d.x - c.x,
    vy = d.y - c.y;
  const cross = ux * vy - uy * vx;
  if (Math.abs(cross) < 1e-10) {
    if (Math.abs((c.x - a.x) * uy - (c.y - a.y) * ux) > 1e-8) return false;
    const square = ux * ux + uy * uy;
    if (!square) return distance(a, c) < 1e-8;
    const start = ((c.x - a.x) * ux + (c.y - a.y) * uy) / square;
    const end = ((d.x - a.x) * ux + (d.y - a.y) * uy) / square;
    return (
      Math.min(1, Math.max(start, end)) >= Math.max(0, Math.min(start, end))
    );
  }
  const t = ((c.x - a.x) * vy - (c.y - a.y) * vx) / cross;
  const u = ((c.x - a.x) * uy - (c.y - a.y) * ux) / cross;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

function drySegment(
  grid: WorldRiverGrid,
  a: Point,
  b: Point,
  outlet: number,
  landIndex?: WorldRiverLandIndex,
): boolean {
  if (landIndex?.contains(a, b)) return true;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  let column = Math.floor(a.x / grid.cellSize),
    row = Math.floor(a.y / grid.cellSize);
  const sx = Math.sign(dx),
    sy = Math.sign(dy);
  let tx = dx
    ? ((column + (sx > 0 ? 1 : 0)) * grid.cellSize - a.x) / dx
    : Infinity;
  let ty = dy
    ? ((row + (sy > 0 ? 1 : 0)) * grid.cellSize - a.y) / dy
    : Infinity;
  const stepX = dx ? grid.cellSize / Math.abs(dx) : Infinity;
  const stepY = dy ? grid.cellSize / Math.abs(dy) : Infinity;
  let entered = false;
  const legal = (c: number, r: number) => {
    if (c < 0 || r < 0 || c >= grid.columns || r >= grid.rows) return false;
    const cell = r * grid.columns + c;
    if (grid.terrain[cell] === TerrainCode.Land) return !entered;
    if (cell !== outlet) return false;
    entered = true;
    return true;
  };
  if (!legal(column, row)) return false;
  while (Math.min(tx, ty) < 1 - 1e-12) {
    const corner = Math.abs(tx - ty) < 1e-12;
    if (corner) {
      if (!legal(column + sx, row) || !legal(column, row + sy)) return false;
      column += sx;
      row += sy;
      tx += stepX;
      ty += stepY;
    } else if (tx < ty) {
      column += sx;
      tx += stepX;
    } else {
      row += sy;
      ty += stepY;
    }
    if (!legal(column, row)) return false;
  }
  return legal(
    Math.floor(b.x / grid.cellSize),
    Math.floor(b.y / grid.cellSize),
  );
}

function inside(grid: WorldRiverGrid, p: Point): boolean {
  return (
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    p.x >= 0 &&
    p.y >= 0 &&
    p.x < grid.width &&
    p.y < grid.height
  );
}

function cellAt(grid: WorldRiverGrid, p: Point): number {
  return (
    Math.floor(p.y / grid.cellSize) * grid.columns +
    Math.floor(p.x / grid.cellSize)
  );
}

function stationAt(arc: readonly number[], s: number): number {
  let low = 0,
    high = arc.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (arc[middle] <= s) low = middle;
    else high = middle;
  }
  return low;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function interpolate(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
