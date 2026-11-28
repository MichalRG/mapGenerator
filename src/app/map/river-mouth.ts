import type { Point } from './coordinates';
import type { MapProject } from './map-project';
import { TerrainCode } from './catalog';

export type RiverMouthTerrain = Readonly<
  Pick<MapProject, 'width' | 'height' | 'columns' | 'cellSize' | 'terrain'>
>;

export interface RiverShorelineCrossing {
  readonly segmentIndex: number;
  readonly fraction: number;
  readonly point: Point;
  readonly face: 'x' | 'y';
  readonly receiving: typeof TerrainCode.Sea | typeof TerrainCode.Water;
}

/**
 * Backward grid traversal: O(S + C), with one read per positive-length cell interval.
 * C includes revisits; simultaneous face crossings skip corner-only contacts.
 */
export function findRiverShorelineCrossing(
  terrain: RiverMouthTerrain,
  points: readonly Point[],
): RiverShorelineCrossing | null {
  if (points.length < 2 || !(terrain.cellSize > 0)) return null;
  let next =
    terrain.terrain[riverMouthCell(terrain, points[points.length - 1])];
  if (!isWater(next)) return null;
  for (let i = points.length - 2; i >= 0; i--) {
    const b = points[i + 1],
      a = points[i];
    const dx = a.x - b.x,
      dy = a.y - b.y;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
    if (dx === 0 && dy === 0) continue;
    const step = (value: number, delta: number): number => {
      if (delta === 0) return Infinity;
      const cell = value / terrain.cellSize;
      const edge = delta > 0 ? Math.floor(cell) + 1 : Math.ceil(cell) - 1;
      return (edge * terrain.cellSize - value) / delta;
    };
    let tx = step(b.x, dx),
      ty = step(b.y, dy),
      t = 0;
    const sx = dx === 0 ? Infinity : terrain.cellSize / Math.abs(dx);
    const sy = dy === 0 ? Infinity : terrain.cellSize / Math.abs(dy);
    const frameCrossing = (
      edge: number,
      value: number,
      delta: number,
    ): number => {
      const fraction = (edge - value) / delta;
      return fraction > 0 && fraction < 1 ? fraction : Infinity;
    };
    let frameX = frameCrossing(terrain.width, b.x, dx);
    let frameY = frameCrossing(terrain.height, b.y, dy);
    while (t < 1) {
      const end = Math.min(1, tx, ty, frameX, frameY);
      const middle = (t + end) / 2;
      const code =
        terrain.terrain[
          riverMouthCell(terrain, {
            x: b.x + dx * middle,
            y: b.y + dy * middle,
          })
        ];
      if (end > t && code === TerrainCode.Land && isWater(next)) {
        const point = { x: b.x + dx * t, y: b.y + dy * t };
        return {
          segmentIndex: i,
          fraction: 1 - t,
          point,
          face:
            Math.abs(
              point.x / terrain.cellSize -
                Math.round(point.x / terrain.cellSize),
            ) < 1e-8
              ? 'x'
              : 'y',
          receiving: next,
        };
      }
      if (end > t) next = code;
      t = end;
      if (tx <= end + 1e-12) tx += sx;
      if (ty <= end + 1e-12) ty += sy;
      if (frameX <= end + 1e-12) frameX = Infinity;
      if (frameY <= end + 1e-12) frameY = Infinity;
    }
  }
  return null;
}

function isWater(
  code: number,
): code is typeof TerrainCode.Sea | typeof TerrainCode.Water {
  return code === TerrainCode.Sea || code === TerrainCode.Water;
}

/** Saved endpoints may lie exactly on either map edge, including partial cells. */
export function riverMouthCell(
  grid: Pick<RiverMouthTerrain, 'width' | 'height' | 'columns' | 'cellSize'>,
  point: Point,
): number {
  const { x, y } = point;
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x < 0 ||
    y < 0 ||
    x > grid.width ||
    y > grid.height
  )
    return -1;
  const col =
    x === grid.width
      ? Math.ceil(grid.width / grid.cellSize) - 1
      : Math.floor(x / grid.cellSize);
  const row =
    y === grid.height
      ? Math.ceil(grid.height / grid.cellSize) - 1
      : Math.floor(y / grid.cellSize);
  return row * grid.columns + col;
}
