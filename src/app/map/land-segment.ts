import { TerrainCode } from './catalog';
import type { Point } from './coordinates';

export interface LandSegmentGrid {
  width: number;
  height: number;
  columns: number;
  rows: number;
  cellSize: number;
  terrain: Uint8Array;
}

/** Strict supercover: a segment touching a water edge or corner is not a Land segment. */
export function isLandSegment(
  grid: LandSegmentGrid,
  a: Point,
  b: Point,
  accepts?: (cell: number) => boolean,
): boolean {
  const inside = (p: Point): boolean =>
    p.x >= 0 && p.y >= 0 && p.x < grid.width && p.y < grid.height;
  if (!inside(a) || !inside(b)) return false;
  const size = grid.cellSize;
  function check(x: number, y: number): boolean {
    const c = Math.floor(x / size),
      r = Math.floor(y / size);
    const onX = Math.abs(x / size - Math.round(x / size)) < 1e-9;
    const onY = Math.abs(y / size - Math.round(y / size)) < 1e-9;
    for (let dr = onY ? -1 : 0; dr <= 0; dr++)
      for (let dc = onX ? -1 : 0; dc <= 0; dc++) {
        const column = c + dc,
          row = r + dr;
        if (column < 0 || row < 0 || column >= grid.columns || row >= grid.rows)
          continue;
        const i = row * grid.columns + column;
        if (grid.terrain[i] !== TerrainCode.Land || (accepts && !accepts(i)))
          return false;
      }
    return true;
  }
  if (!check(a.x, a.y) || !check(b.x, b.y)) return false;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const stepX = Math.sign(dx),
    stepY = Math.sign(dy);
  let boundaryX = (Math.floor(a.x / size) + (stepX > 0 ? 1 : 0)) * size;
  let boundaryY = (Math.floor(a.y / size) + (stepY > 0 ? 1 : 0)) * size;
  let tx = dx ? (boundaryX - a.x) / dx : Infinity;
  let ty = dy ? (boundaryY - a.y) / dy : Infinity;
  if (tx <= 1e-12) {
    boundaryX += stepX * size;
    tx = (boundaryX - a.x) / dx;
  }
  if (ty <= 1e-12) {
    boundaryY += stepY * size;
    ty = (boundaryY - a.y) / dy;
  }
  let previous = 0;
  while (Math.min(tx, ty) < 1) {
    const t = Math.min(tx, ty);
    const mid = (previous + t) / 2;
    if (
      !check(a.x + dx * mid, a.y + dy * mid) ||
      !check(a.x + dx * t, a.y + dy * t)
    )
      return false;
    previous = t;
    if (tx <= t + 1e-12) {
      boundaryX += stepX * size;
      tx = (boundaryX - a.x) / dx;
    }
    if (ty <= t + 1e-12) {
      boundaryY += stepY * size;
      ty = (boundaryY - a.y) / dy;
    }
  }
  return check(
    a.x + (dx * (previous + 1)) / 2,
    a.y + (dy * (previous + 1)) / 2,
  );
}
