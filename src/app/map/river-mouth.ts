import type { Point } from './coordinates';
import type { MapProject } from './map-project';

export type RiverMouthTerrain = Readonly<
  Pick<MapProject, 'width' | 'height' | 'columns' | 'cellSize' | 'terrain'>
>;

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
